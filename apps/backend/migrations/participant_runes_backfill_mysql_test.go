package migrations

import (
	"context"
	"fmt"
	"testing"
	"time"

	"github.com/jmoiron/sqlx"
	"team.gg-server/models"
)

var participantRuneBackfillTestSlots = RuneSlotIndexes{
	8000: {8010: 0, 8005: 0, 9111: 1, 9104: 2, 8299: 3},
	8400: {8437: 0, 8444: 1, 8451: 2},
}

type participantRuneFixtureTree struct {
	description string
	style       int
	picks       [][4]int // perk, var1, var2, var3 in insertion order
}

func insertParticipantRuneFixture(t *testing.T, database *sqlx.DB, pk int64, stats *[3]int, trees ...participantRuneFixtureTree) {
	t.Helper()
	participantID := fmt.Sprintf("participant-%d", pk)
	exec := func(query string, args ...interface{}) {
		t.Helper()
		if _, err := database.Exec(query, args...); err != nil {
			t.Fatal(err)
		}
	}
	exec(`INSERT INTO match_participants (match_participant_id, match_participant_pk) VALUES (?, ?)`, participantID, pk)
	if stats != nil {
		exec(`INSERT INTO match_participant_perks VALUES (?, ?, ?, ?)`, participantID, stats[0], stats[1], stats[2])
	}
	for index, tree := range trees {
		styleID := fmt.Sprintf("%s-style-%d", participantID, index)
		exec(`INSERT INTO match_participant_perk_styles VALUES (?, ?, ?, ?)`, participantID, styleID, tree.description, tree.style)
		for _, pick := range tree.picks {
			exec(`INSERT INTO match_participant_perk_style_selections VALUES (?, ?, ?, ?, ?)`, styleID, pick[0], pick[1], pick[2], pick[3])
		}
	}
}

func TestBackfillParticipantRunesMySQL(t *testing.T) {
	ctx := context.Background()
	database := openNumericKeyTestDatabase(t)
	for _, statement := range []string{
		`CREATE TABLE match_participants (match_participant_id VARCHAR(64) NOT NULL PRIMARY KEY, match_participant_pk BIGINT UNSIGNED NULL,
			UNIQUE KEY match_participants_match_participant_pk_uindex (match_participant_pk)) ENGINE=InnoDB`,
		`CREATE TABLE match_participant_perks (match_participant_id VARCHAR(64) NOT NULL PRIMARY KEY,
			stat_perk_defense INT NULL, stat_perk_flex INT NULL, stat_perk_offense INT NULL) ENGINE=InnoDB`,
		`CREATE TABLE match_participant_perk_styles (match_participant_id VARCHAR(64) NULL, style_id VARCHAR(64) NOT NULL,
			description VARCHAR(32) NULL, style INT NULL,
			UNIQUE KEY match_participant_perk_styles_pk (style_id), KEY match_participant_perk_styles_id_fk (match_participant_id)) ENGINE=InnoDB`,
		`CREATE TABLE match_participant_perk_style_selections (style_id VARCHAR(64) NULL, perk INT NULL, var1 INT NULL, var2 INT NULL, var3 INT NULL,
			KEY match_participant_perk_style_selection_id_fk (style_id)) ENGINE=InnoDB`,
	} {
		if _, err := database.Exec(statement); err != nil {
			t.Fatal(err)
		}
	}
	if err := models.EnsureMatchParticipantRunesTable(database); err != nil {
		t.Fatal(err)
	}

	stats := &[3]int{5001, 5008, 5005}
	// Secondary picks in the order the player chose them, not slot order: kept as read.
	insertParticipantRuneFixture(t, database, 10, stats,
		participantRuneFixtureTree{"primaryStyle", 8000, [][4]int{{8010, -2147483648, 2147483647, 3}, {9111, 11, 0, 0}, {9104, 0, 12, 0}, {8299, 0, 0, 13}}},
		participantRuneFixtureTree{"subStyle", 8400, [][4]int{{8451, 0, 0, 22}, {8444, 21, 0, 0}}},
	)
	// A mode without runes saves trees and picks as 0.
	insertParticipantRuneFixture(t, database, 30, &[3]int{0, 0, 0},
		participantRuneFixtureTree{"primaryStyle", 0, [][4]int{{0, 0, 0, 0}, {0, 0, 0, 0}, {0, 0, 0, 0}, {0, 0, 0, 0}}},
		participantRuneFixtureTree{"subStyle", 0, [][4]int{{0, 0, 0, 0}, {0, 0, 0, 0}}},
	)
	// A keystone that is no longer in the slot data.
	insertParticipantRuneFixture(t, database, 40, stats,
		participantRuneFixtureTree{"primaryStyle", 8000, [][4]int{{8359, 1, 0, 0}, {9111, 2, 0, 0}, {9104, 3, 0, 0}, {8299, 4, 0, 0}}},
		participantRuneFixtureTree{"subStyle", 8400, [][4]int{{8444, 0, 0, 0}, {8451, 0, 0, 0}}},
	)
	// No legacy runes at all.
	insertParticipantRuneFixture(t, database, 50, nil)
	// Already written by a match save, with values the backfill must not replace.
	insertParticipantRuneFixture(t, database, 60, stats,
		participantRuneFixtureTree{"primaryStyle", 8000, [][4]int{{8005, 0, 0, 0}, {9111, 0, 0, 0}, {9104, 0, 0, 0}, {8299, 0, 0, 0}}},
		participantRuneFixtureTree{"subStyle", 8400, [][4]int{{8444, 0, 0, 0}, {8451, 0, 0, 0}}},
	)
	saved := models.MatchParticipantRuneDAO{MatchParticipantFk: 60, PrimaryStyle: 8000, PrimaryPerk0: 8010}
	if _, err := insertParticipantRuneRows(ctx, database, []models.MatchParticipantRuneDAO{saved}); err != nil {
		t.Fatal(err)
	}
	// Enough plain participants for several batches.
	for pk := int64(100); pk < 125; pk++ {
		insertParticipantRuneFixture(t, database, pk, stats,
			participantRuneFixtureTree{"primaryStyle", 8000, [][4]int{{8010, int(pk), 0, 0}, {9111, 0, 0, 0}, {9104, 0, 0, 0}, {8299, 0, 0, 0}}},
			participantRuneFixtureTree{"subStyle", 8400, [][4]int{{8444, 0, 0, 0}, {8451, 0, 0, 0}}},
		)
	}

	batches := 0
	run := func(t *testing.T, verify bool) ParticipantRuneBackfillResult {
		t.Helper()
		batches = 0
		result, err := BackfillParticipantRunes(ctx, database, ParticipantRuneBackfillOptions{
			BatchSize: 10, WorkLimit: time.Minute, Verify: verify, Slots: participantRuneBackfillTestSlots,
			Progress: func(ParticipantRuneBackfillResult) { batches++ },
		})
		if err != nil {
			t.Fatal(err)
		}
		if !result.Completed || result.EndPk != 124 {
			t.Fatalf("run did not complete: %s", result.String())
		}
		return result
	}
	stored := func(t *testing.T, pk int64) models.MatchParticipantRuneDAO {
		t.Helper()
		var row models.MatchParticipantRuneDAO
		if err := database.Get(&row, `SELECT * FROM match_participant_runes WHERE match_participant_fk = ?`, pk); err != nil {
			t.Fatalf("participant %d: %v", pk, err)
		}
		return row
	}

	first := run(t, false)
	if first.Scanned != 29 || first.Written != 28 || first.WithoutLegacy != 1 || first.NotSlotOrder != 1 || first.KeystoneNotFirst != 0 || first.Irregular != 0 || first.Cursor != 124 || batches != 3 {
		t.Fatalf("first run (batches=%d): %s", batches, first.String())
	}
	want := models.MatchParticipantRuneDAO{
		MatchParticipantFk: 10, PrimaryStyle: 8000, PrimaryPerk0: 8010, PrimaryPerk1: 9111, PrimaryPerk2: 9104, PrimaryPerk3: 8299,
		SubStyle: 8400, SubPerk0: 8451, SubPerk1: 8444, StatPerkDefense: 5001, StatPerkFlex: 5008, StatPerkOffense: 5005,
		PrimaryPerk0Var1: -2147483648, PrimaryPerk0Var2: 2147483647, PrimaryPerk0Var3: 3,
		PrimaryPerk1Var1: 11, PrimaryPerk2Var2: 12, PrimaryPerk3Var3: 13, SubPerk0Var3: 22, SubPerk1Var1: 21,
	}
	if got := stored(t, 10); got != want {
		t.Fatalf("read order\ngot  %+v\nwant %+v", got, want)
	}
	if got := stored(t, 30); got != (models.MatchParticipantRuneDAO{MatchParticipantFk: 30}) {
		t.Fatalf("mode without runes: %+v", got)
	}
	if got := stored(t, 40); got.PrimaryPerk0 != 8359 || got.PrimaryPerk1 != 9111 || got.PrimaryPerk0Var1 != 1 {
		t.Fatalf("read order: %+v", got)
	}
	if got := stored(t, 60); got != saved {
		t.Fatalf("the saved row was replaced: %+v", got)
	}
	var withoutLegacy int
	if err := database.Get(&withoutLegacy, `SELECT COUNT(*) FROM match_participant_runes WHERE match_participant_fk = 50`); err != nil || withoutLegacy != 0 {
		t.Fatalf("a row was written without legacy runes: %d %v", withoutLegacy, err)
	}

	// The saved row differs from its legacy runes, and a row with the keystone
	// moved out of primary_perk0 differs too, though its picks are the same set.
	if _, err := database.Exec(`UPDATE match_participant_runes
		SET primary_perk0 = primary_perk1, primary_perk1 = 8010,
			primary_perk0_var1 = primary_perk1_var1, primary_perk1_var1 = 100
		WHERE match_participant_fk = 100`); err != nil {
		t.Fatal(err)
	}
	if got := stored(t, 100); got.PrimaryPerk0 != 9111 || got.PrimaryPerk1 != 8010 || got.PrimaryPerk1Var1 != 100 {
		t.Fatalf("swap failed: %+v", got)
	}
	checked := run(t, true)
	if checked.Scanned != 30 || checked.Written != 0 || checked.Missing != 0 || checked.Mismatched != 2 || checked.FirstMismatchPk != 60 || checked.WithoutLegacy != 1 {
		t.Fatalf("verify did not find the two differing rows: %s", checked.String())
	}

	// Rows removed after a run are written again by the next one; the rest are skipped.
	if _, err := database.Exec(`DELETE FROM match_participant_runes WHERE match_participant_fk IN (60, 100, 101)`); err != nil {
		t.Fatal(err)
	}
	missing := run(t, true)
	if missing.Missing != 3 || missing.Mismatched != 0 {
		t.Fatalf("verify did not find the missing rows: %s", missing.String())
	}
	second := run(t, false)
	if second.Scanned != 4 || second.Written != 3 || second.WithoutLegacy != 1 {
		t.Fatalf("second run: %s", second.String())
	}
	final := run(t, true)
	if final.Scanned != 30 || final.Missing != 0 || final.Mismatched != 0 || final.WithoutLegacy != 1 {
		t.Fatalf("final verify: %s", final.String())
	}
}

func TestCheckLegacyRunePickOrder(t *testing.T) {
	for _, test := range []struct {
		name                           string
		tree                           legacyRuneTree
		notSlotOrder, keystoneNotFirst bool
	}{
		{"slot order", legacyRuneTree{"primaryStyle", 8000, []legacyRunePick{{Perk: 8010}, {Perk: 9111}, {Perk: 9104}, {Perk: 8299}}}, false, false},
		{"secondary in chosen order", legacyRuneTree{"subStyle", 8400, []legacyRunePick{{Perk: 8451}, {Perk: 8444}}}, true, false},
		{"keystone not first", legacyRuneTree{"primaryStyle", 8000, []legacyRunePick{{Perk: 9111}, {Perk: 8010}, {Perk: 9104}, {Perk: 8299}}}, true, true},
		{"unknown runes are skipped", legacyRuneTree{"primaryStyle", 8000, []legacyRunePick{{Perk: 8359}, {Perk: 9111}, {Perk: 9104}, {Perk: 8299}}}, false, false},
		{"unknown tree", legacyRuneTree{"subStyle", 9999, []legacyRunePick{{Perk: 2}, {Perk: 1}}}, false, false},
	} {
		notSlotOrder, keystoneNotFirst := checkLegacyRunePickOrder(test.tree, participantRuneBackfillTestSlots)
		if notSlotOrder != test.notSlotOrder || keystoneNotFirst != test.keystoneNotFirst {
			t.Fatalf("%s: notSlotOrder=%t keystoneNotFirst=%t", test.name, notSlotOrder, keystoneNotFirst)
		}
	}
}
