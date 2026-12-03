package service

import (
	"database/sql"
	"encoding/json"
	"testing"

	"team.gg-server/models"
	"team.gg-server/types"
)

func testPerkStyles(t *testing.T) map[int]PerkStyleInfoVO {
	t.Helper()
	// Precision (8000) with its keystone slot and one regular slot, as in perkstyles.json.
	var precision PerkStyleInfoVO
	if err := json.Unmarshal([]byte(`{
		"id": 8000,
		"slots": [
			{"type": "kKeyStone", "perks": [8005, 8008, 8021, 8010]},
			{"type": "kMixedRegularSplashable", "perks": [9101, 9111, 8009]}
		]
	}`), &precision); err != nil {
		t.Fatal(err)
	}
	return map[int]PerkStyleInfoVO{8000: precision}
}

func pick(description string, style int, perk int64) models.MatchParticipantPerkSelectionRow {
	return models.MatchParticipantPerkSelectionRow{Description: description, Style: style, Perk: sql.NullInt64{Int64: perk, Valid: perk != 0}}
}

func TestParticipantPerkVOFindsTheKeystoneInAnyOrder(t *testing.T) {
	rows := []models.MatchParticipantPerkSelectionRow{
		pick(types.PerkStyleDescriptionTypePrimary, 8000, 9111), // Triumph has a larger id than the keystone
		pick(types.PerkStyleDescriptionTypeSub, 8400, 8444),
		pick(types.PerkStyleDescriptionTypePrimary, 8000, 8010), // Conqueror
		pick(types.PerkStyleDescriptionTypePrimary, 8000, 8009),
	}
	got := participantPerkVO(rows, testPerkStyles(t))
	want := PerkVO{PrimaryPerkStyle: 8000, SubPerkStyle: 8400, KeystonePerk: 8010}
	if got != want {
		t.Fatalf("participantPerkVO = %+v, want %+v", got, want)
	}
}

func TestParticipantPerkVOWithoutKnownKeystone(t *testing.T) {
	rows := []models.MatchParticipantPerkSelectionRow{
		pick(types.PerkStyleDescriptionTypePrimary, 8100, 8112), // tree missing from the loaded data
		pick(types.PerkStyleDescriptionTypeSub, 8000, 0),        // tree without saved picks
	}
	got := participantPerkVO(rows, testPerkStyles(t))
	want := PerkVO{PrimaryPerkStyle: 8100, SubPerkStyle: 8000}
	if got != want {
		t.Fatalf("participantPerkVO = %+v, want %+v", got, want)
	}
	if empty := participantPerkVO(nil, testPerkStyles(t)); empty != (PerkVO{}) {
		t.Fatalf("no rows: %+v", empty)
	}
}

func TestPerkSlotIndexes(t *testing.T) {
	indexes := perkSlotIndexes(testPerkStyles(t))
	if indexes[8000][8010] != 0 || indexes[8000][9111] != 1 || len(indexes[8000]) != 7 {
		t.Fatalf("unexpected slot indexes: %v", indexes)
	}
}
