package migrations

import (
	"context"
	"testing"

	"team.gg-server/libs/db"
)

// relationCompareFixture builds the tables the converted reads use, with string
// keys and matching numeric keys, on a disposable MySQL (TEAMGG_NUMERIC_KEY_MYSQL_TEST_DSN).
func relationCompareFixture(t *testing.T) *db.Database {
	t.Helper()
	database := openNumericKeyTestDatabase(t)
	previousRoot := db.Root
	t.Cleanup(func() { db.Root = previousRoot })
	db.Root = &db.Database{DB: database}

	statements := []string{
		`CREATE TABLE summoners (puuid VARCHAR(255) NOT NULL PRIMARY KEY, summoner_pk BIGINT UNSIGNED NULL,
			game_name VARCHAR(255) NOT NULL, tag_line VARCHAR(255) NOT NULL, profile_icon_id INT NOT NULL)`,
		`CREATE TABLE summoner_numeric_keys (summoner_id BIGINT UNSIGNED NOT NULL PRIMARY KEY,
			puuid VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin NOT NULL, UNIQUE KEY (puuid))`,
		`CREATE TABLE matches (match_id VARCHAR(255) NOT NULL PRIMARY KEY, match_pk BIGINT UNSIGNED NULL,
			game_version VARCHAR(255) NOT NULL, game_duration BIGINT NOT NULL, game_end_timestamp BIGINT NOT NULL, queue_id INT NOT NULL,
			KEY matches_game_end_timestamp_index (game_end_timestamp), UNIQUE KEY matches_match_pk_uindex (match_pk))`,
		`CREATE TABLE match_participants (match_id VARCHAR(255) NOT NULL, participant_id INT NOT NULL,
			match_participant_id VARCHAR(255) NOT NULL, puuid VARCHAR(255) NOT NULL,
			match_participant_pk BIGINT UNSIGNED NULL, match_fk BIGINT UNSIGNED NULL, summoner_fk BIGINT UNSIGNED NULL,
			champion_id INT NOT NULL, champion_name VARCHAR(255) NOT NULL, team_position VARCHAR(32) NOT NULL,
			kills INT NOT NULL, deaths INT NOT NULL, assists INT NOT NULL, team_id INT NOT NULL,
			summoner1_id INT NOT NULL, summoner2_id INT NOT NULL,
			item0 INT NOT NULL, item1 INT NOT NULL, item2 INT NOT NULL, item3 INT NOT NULL, item4 INT NOT NULL, item5 INT NOT NULL, item6 INT NOT NULL,
			win TINYINT(1) NOT NULL, total_minions_killed INT NOT NULL, gold_earned INT NOT NULL,
			total_damage_dealt_to_champions INT NOT NULL, total_damage_taken INT NOT NULL, total_heal INT NOT NULL,
			vision_score INT NOT NULL, total_time_cc_dealt INT NOT NULL,
			PRIMARY KEY (match_id, participant_id), KEY (match_participant_id), KEY (puuid),
			KEY (match_fk, participant_id), KEY (summoner_fk), UNIQUE KEY (match_participant_pk))`,
		`CREATE TABLE match_participant_details (match_participant_id VARCHAR(255) NOT NULL PRIMARY KEY, match_id VARCHAR(255) NOT NULL,
			match_participant_fk BIGINT UNSIGNED NULL, match_fk BIGINT UNSIGNED NULL,
			damage_self_mitigated INT NOT NULL, damage_dealt_to_buildings INT NOT NULL,
			damage_dealt_to_objectives INT NOT NULL, damage_dealt_to_turrets INT NOT NULL, UNIQUE KEY (match_participant_fk))`,
		`CREATE TABLE summoner_matches (puuid VARCHAR(255) NOT NULL, match_id VARCHAR(255) NOT NULL,
			summoner_fk BIGINT UNSIGNED NULL, match_fk BIGINT UNSIGNED NULL, PRIMARY KEY (puuid, match_id), UNIQUE KEY (summoner_fk, match_fk))`,
		`CREATE TABLE leagues (puuid VARCHAR(255) NOT NULL, league_id VARCHAR(255) NOT NULL, queue_type VARCHAR(255) NOT NULL,
			summoner_fk BIGINT UNSIGNED NULL, updated_at DATETIME NULL, tier VARCHAR(32) NOT NULL, league_rank VARCHAR(8) NOT NULL,
			league_points INT NOT NULL, wins INT NOT NULL, losses INT NOT NULL,
			PRIMARY KEY (puuid, league_id, queue_type), KEY (summoner_fk, queue_type))`,
		`CREATE TABLE match_team_bans (match_id VARCHAR(255) NOT NULL, team_id INT NOT NULL, champion_id INT NOT NULL, pick_turn INT NOT NULL,
			match_fk BIGINT UNSIGNED NULL, KEY (match_fk))`,
		`CREATE TABLE match_participant_perk_styles (match_participant_id VARCHAR(255) NOT NULL, style_id VARCHAR(255) PRIMARY KEY,
			description VARCHAR(255) NOT NULL, style INT NOT NULL, KEY (match_participant_id))`,
		`CREATE TABLE match_participant_perk_style_selections (style_id VARCHAR(255) NOT NULL, perk INT NOT NULL, KEY (style_id))`,
		`CREATE TABLE match_participant_perks (match_participant_id VARCHAR(255) PRIMARY KEY,
			stat_perk_defense INT NOT NULL, stat_perk_flex INT NOT NULL, stat_perk_offense INT NOT NULL)`,
		`CREATE TABLE static_items (id INT PRIMARY KEY, name VARCHAR(255) NOT NULL, gold_total INT NOT NULL, depth INT NOT NULL,
			required_ally VARCHAR(255) NULL, gold_purchasable TINYINT(1) NOT NULL)`,
		`CREATE TABLE masteries_numeric_v2 (summoner_fk BIGINT UNSIGNED NOT NULL, champion_id BIGINT NOT NULL, champion_points INT NOT NULL,
			champion_level INT NOT NULL, PRIMARY KEY (summoner_fk, champion_id),
			KEY masteries_numeric_champion_points_level_covering_index (champion_id, champion_points DESC, champion_level))`,
		`CREATE TABLE mastery_statistics_aggregates (champion_id BIGINT NOT NULL PRIMARY KEY)`,

		`INSERT INTO summoners VALUES ('p1', 1, '푸른새벽', 'KR1', 29), ('p2', 2, '소금빵', 'KR2', 4568)`,
		`INSERT INTO summoner_numeric_keys VALUES (1, 'p1'), (2, 'p2')`,
		`INSERT INTO matches VALUES ('KR_1', 11, '16.23.1', 1800, 3000, 420), ('KR_2', 12, '16.23.1', 1700, 2000, 440), ('KR_3', 13, '16.22.1', 1600, 1000, 420)`,
		`INSERT INTO match_participants VALUES
			('KR_1', 1, 'mp-11', 'p1', 101, 11, 1, 517, 'Sylas', 'MIDDLE', 11, 3, 9, 100, 4, 14, 1001, 1002, 1003, 0, 0, 0, 3364, 1, 214, 12000, 31200, 15000, 900, 25, 10),
			('KR_1', 2, 'mp-12', 'p2', 102, 11, 2, 103, 'Ahri', 'MIDDLE', 4, 6, 7, 200, 4, 14, 1001, 1002, 0, 0, 0, 0, 3340, 0, 241, 10000, 19800, 20000, 500, 15, 5),
			('KR_2', 1, 'mp-21', 'p1', 103, 12, 1, 61, 'Orianna', 'MIDDLE', 6, 1, 14, 100, 4, 12, 1001, 0, 0, 0, 0, 0, 3363, 1, 198, 11000, 24500, 9000, 400, 20, 8),
			('KR_2', 2, 'mp-22', 'p2', 104, 12, 2, 157, 'Yasuo', 'MIDDLE', 9, 5, 6, 200, 4, 14, 1002, 1003, 0, 0, 0, 0, 3363, 0, 276, 13000, 27900, 18000, 300, 18, 6),
			('KR_3', 1, 'mp-31', 'p1', 105, 13, 1, 238, 'Zed', 'MIDDLE', 13, 9, 8, 100, 4, 32, 1003, 0, 0, 0, 0, 0, 3340, 0, 61, 9000, 35600, 21000, 200, 10, 3),
			('KR_3', 2, 'mp-32', 'p2', 106, 13, 2, 517, 'Sylas', 'MIDDLE', 8, 2, 11, 200, 4, 14, 1001, 1002, 1003, 0, 0, 0, 3364, 1, 230, 12500, 28800, 14000, 600, 22, 9)`,
		`INSERT INTO match_participant_details VALUES
			('mp-11', 'KR_1', 101, 11, 10000, 1000, 2000, 800), ('mp-12', 'KR_1', 102, 11, 9000, 500, 1000, 400),
			('mp-21', 'KR_2', 103, 12, 8000, 400, 900, 300), ('mp-22', 'KR_2', 104, 12, 7000, 300, 800, 200),
			('mp-31', 'KR_3', 105, 13, 6000, 200, 700, 100), ('mp-32', 'KR_3', 106, 13, 5000, 100, 600, 50)`,
		`INSERT INTO summoner_matches VALUES ('p1', 'KR_1', 1, 11), ('p1', 'KR_2', 1, 12), ('p1', 'KR_3', 1, 13),
			('p2', 'KR_1', 2, 11), ('p2', 'KR_2', 2, 12), ('p2', 'KR_3', 2, 13)`,
		`INSERT INTO leagues VALUES ('p1', 'l-solo', 'RANKED_SOLO_5x5', 1, NOW(), 'EMERALD', 'II', 64, 142, 121),
			('p1', 'l-flex', 'RANKED_FLEX_SR', 1, NOW(), 'PLATINUM', 'I', 22, 38, 36),
			('p2', 'l-solo2', 'RANKED_SOLO_5x5', 2, NOW(), 'PLATINUM', 'III', 12, 88, 80)`,
		`INSERT INTO match_team_bans VALUES ('KR_1', 100, 1, 1, 11), ('KR_1', 200, 2, 1, 11), ('KR_2', 100, 3, 1, 12)`,
		`INSERT INTO match_participant_perk_styles VALUES
			('mp-11', 's11p', 'primaryStyle', 8000), ('mp-11', 's11s', 'subStyle', 8400),
			('mp-12', 's12p', 'primaryStyle', 8100), ('mp-12', 's12s', 'subStyle', 8300)`,
		`INSERT INTO match_participant_perk_style_selections VALUES
			('s11p', 8010), ('s11p', 9111), ('s11p', 9104), ('s11p', 8299), ('s11s', 8444), ('s11s', 8451),
			('s12p', 8112), ('s12p', 8139), ('s12p', 8138), ('s12p', 8135), ('s12s', 8345), ('s12s', 8347)`,
		`INSERT INTO match_participant_perks VALUES ('mp-11', 5001, 5008, 5005), ('mp-12', 5001, 5008, 5005)`,
		`INSERT INTO static_items VALUES (1001, 'Item 1', 3000, 3, NULL, 1), (1002, 'Item 2', 3100, 3, NULL, 1), (1003, 'Item 3', 3200, 3, NULL, 1)`,
		`INSERT INTO masteries_numeric_v2 VALUES (1, 517, 250000, 12), (2, 517, 90000, 8), (2, 103, 40000, 6)`,
		`INSERT INTO mastery_statistics_aggregates VALUES (103), (517)`,
	}
	for _, statement := range statements {
		if _, err := database.Exec(statement); err != nil {
			t.Fatalf("%v\n%s", err, statement)
		}
	}
	return db.Root
}

func TestCompareRelationReadsMySQL(t *testing.T) {
	root := relationCompareFixture(t)
	ctx := context.Background()
	options := RelationReadCompareOptions{SummonerSamples: 5, MatchSamples: 5, Iterations: 2}

	result, err := CompareRelationReads(ctx, root.DB, root, options)
	if err != nil {
		t.Fatal(err)
	}
	if !result.ResultsEqual || len(result.Reads) != 14 {
		t.Fatalf("legacy and numeric reads differ: %s", result.String())
	}
	if result.SummonerSamples != 2 || result.MatchSamples != 3 {
		t.Fatalf("samples: %s", result.String())
	}
	if db.NumericRelationReads() {
		t.Fatal("the comparison left numeric reads switched on")
	}

	// A numeric key that points at the wrong match must show up as a mismatch.
	if _, err := root.Exec(`DELETE FROM summoner_matches WHERE puuid = 'p1' AND match_id = 'KR_3'`); err != nil {
		t.Fatal(err)
	}
	if _, err := root.Exec(`UPDATE summoner_matches SET match_fk = 13 WHERE puuid = 'p1' AND match_id = 'KR_1'`); err != nil {
		t.Fatal(err)
	}
	broken, err := CompareRelationReads(ctx, root.DB, root, options)
	if err != nil {
		t.Fatal(err)
	}
	if broken.ResultsEqual {
		t.Fatalf("a wrong numeric key was not detected: %s", broken.String())
	}
	for _, read := range broken.Reads {
		if read.Read == "summonerMatches" && read.Mismatches == 0 {
			t.Fatalf("summonerMatches should differ: %+v", read)
		}
	}
}
