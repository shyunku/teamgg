package migrations

import (
	"context"
	"testing"

	"team.gg-server/models"
	"team.gg-server/types"
)

// TestParticipantRunesMySQL creates match_participant_runes on the numeric-key
// schema and writes runes the way a match save does (#65.2): in the same
// transaction as the participant insert, whose trigger assigns the numeric key.
func TestParticipantRunesMySQL(t *testing.T) {
	ctx := context.Background()
	database := openNumericKeyTestDatabase(t)
	statements := append(append([]string{}, numericKeyFixtureSchema...),
		`INSERT INTO match_participants (match_id, participant_id, match_participant_id, puuid)
		 VALUES ('KR_legacy', 1, 'legacy-participant', 'legacy-puuid')`,
	)
	for _, statement := range statements {
		if _, err := database.ExecContext(ctx, statement); err != nil {
			t.Fatal(err)
		}
	}
	if err := applyNumericKeyFoundation(ctx, database); err != nil {
		t.Fatal(err)
	}

	ready, err := validateParticipantRunes(ctx, database)
	if err != nil || ready {
		t.Fatalf("validated before the migration: ready=%t err=%v", ready, err)
	}
	for attempt := 0; attempt < 2; attempt++ {
		if err := applyParticipantRunes(ctx, database); err != nil {
			t.Fatalf("apply %d: %v", attempt+1, err)
		}
	}
	ready, err = validateParticipantRunes(ctx, database)
	if err != nil || !ready {
		t.Fatalf("not ready after the migration: ready=%t err=%v", ready, err)
	}

	runes := models.NewMatchParticipantRuneDAO(5001, 5008, 5005, []models.RuneStyleInput{
		{Description: types.PerkStyleDescriptionTypePrimary, Style: 8000, Selections: []models.RunePickInput{
			{Perk: 8010, Var1: -2147483648, Var2: 2147483647, Var3: 3}, {Perk: 9111, Var1: 11}, {Perk: 9104, Var2: 12}, {Perk: 8299, Var3: 13},
		}},
		{Description: types.PerkStyleDescriptionTypeSub, Style: 8400, Selections: []models.RunePickInput{
			{Perk: 8444, Var1: 21}, {Perk: 8451, Var3: 22},
		}},
	})
	tx, err := database.Beginx()
	if err != nil {
		t.Fatal(err)
	}
	if _, err := tx.Exec(`INSERT INTO match_participants (match_id, participant_id, match_participant_id, puuid)
		VALUES ('KR_new', 1, 'new-participant', 'new-puuid')`); err != nil {
		_ = tx.Rollback()
		t.Fatal(err)
	}
	if err := runes.UpsertForParticipant(tx, "new-participant"); err != nil {
		_ = tx.Rollback()
		t.Fatal(err)
	}
	if err := tx.Commit(); err != nil {
		t.Fatal(err)
	}

	var participantPk int64
	if err := database.Get(&participantPk, `SELECT match_participant_pk FROM match_participants WHERE match_participant_id = 'new-participant'`); err != nil {
		t.Fatal(err)
	}
	assertStoredRunes := func(t *testing.T, want models.MatchParticipantRuneDAO) {
		t.Helper()
		var stored []models.MatchParticipantRuneDAO
		if err := database.Select(&stored, `SELECT * FROM match_participant_runes`); err != nil {
			t.Fatal(err)
		}
		want.MatchParticipantFk = participantPk
		if len(stored) != 1 || stored[0] != want {
			t.Fatalf("stored %+v\nwant   %+v", stored, want)
		}
	}
	assertStoredRunes(t, runes)

	// Saving the participant again overwrites its row.
	changed := runes
	changed.PrimaryPerk0, changed.PrimaryPerk0Var1, changed.SubPerk1Var3 = 8021, 0, -1
	if err := changed.UpsertForParticipant(database, "new-participant"); err != nil {
		t.Fatal(err)
	}
	assertStoredRunes(t, changed)

	// A participant without a numeric key yet, or one that was not saved, writes nothing.
	for _, participantID := range []string{"legacy-participant", "missing-participant"} {
		if err := runes.UpsertForParticipant(database, participantID); err != nil {
			t.Fatal(err)
		}
	}
	assertStoredRunes(t, changed)
}
