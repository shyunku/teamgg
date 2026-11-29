package migrations

import (
	"context"
	"errors"
	"strings"
	"testing"

	mysqlDriver "github.com/go-sql-driver/mysql"
)

func TestNumericReadIndexDefinitions(t *testing.T) {
	names := make(map[string]struct{})
	for _, index := range numericReadIndexes() {
		if _, exists := names[index.name]; exists {
			t.Fatalf("duplicate index name %s", index.name)
		}
		names[index.name] = struct{}{}
		if !strings.HasPrefix(index.name, index.table+"_") {
			t.Fatalf("index %s does not start with its table %s", index.name, index.table)
		}
		if len(index.columns) == 0 {
			t.Fatalf("index %s has no columns", index.name)
		}
		for _, column := range index.columns {
			if !strings.HasSuffix(column, "_pk") && !strings.HasSuffix(column, "_fk") && column != "participant_id" && column != "queue_type" {
				t.Fatalf("index %s leads with a legacy column %s", index.name, column)
			}
		}
	}
	tables := numericReadIndexTables()
	if strings.Join(tables, ",") != "summoners,matches,match_participants,match_participant_details,summoner_matches,leagues,match_team_bans" {
		t.Fatalf("table order %v", tables)
	}
}

func TestMetadataLockTimeoutIsOnlyError1205(t *testing.T) {
	if !isMetadataLockTimeout(&mysqlDriver.MySQLError{Number: 1205}) {
		t.Fatal("1205 should be a metadata lock timeout")
	}
	if isMetadataLockTimeout(&mysqlDriver.MySQLError{Number: 1062}) {
		t.Fatal("a duplicate key is not a lock timeout")
	}
	if isMetadataLockTimeout(context.Canceled) {
		t.Fatal("other errors are not lock timeouts")
	}
}

// TestNumericReadIndexesMySQL runs against a disposable MySQL (TEAMGG_NUMERIC_KEY_MYSQL_TEST_DSN).
func TestNumericReadIndexesMySQL(t *testing.T) {
	database := openNumericKeyTestDatabase(t)
	ctx := context.Background()
	for _, statement := range []string{
		`CREATE TABLE summoners (puuid VARCHAR(255) NOT NULL PRIMARY KEY, summoner_pk BIGINT UNSIGNED NULL)`,
		`CREATE TABLE matches (match_id VARCHAR(255) NOT NULL PRIMARY KEY, match_pk BIGINT UNSIGNED NULL)`,
		`CREATE TABLE match_participants (match_id VARCHAR(255) NOT NULL, participant_id INT NOT NULL, match_participant_id VARCHAR(255) NOT NULL,
			puuid VARCHAR(255) NOT NULL, match_participant_pk BIGINT UNSIGNED NULL, match_fk BIGINT UNSIGNED NULL, summoner_fk BIGINT UNSIGNED NULL,
			PRIMARY KEY (match_id, participant_id))`,
		`CREATE TABLE match_participant_details (match_participant_id VARCHAR(255) NOT NULL PRIMARY KEY, match_participant_fk BIGINT UNSIGNED NULL)`,
		`CREATE TABLE summoner_matches (puuid VARCHAR(255) NOT NULL, match_id VARCHAR(255) NOT NULL, summoner_fk BIGINT UNSIGNED NULL, match_fk BIGINT UNSIGNED NULL,
			PRIMARY KEY (puuid, match_id))`,
		`CREATE TABLE leagues (puuid VARCHAR(255) NOT NULL, league_id VARCHAR(255) NOT NULL, queue_type VARCHAR(255) NOT NULL, summoner_fk BIGINT UNSIGNED NULL,
			PRIMARY KEY (puuid, league_id, queue_type))`,
		`CREATE TABLE match_team_bans (match_id VARCHAR(255) NOT NULL, team_id INT NOT NULL, match_fk BIGINT UNSIGNED NULL)`,
		`INSERT INTO summoners VALUES ('p1', 1), ('p2', 2)`,
		`INSERT INTO matches VALUES ('KR_1', 10)`,
		`INSERT INTO match_participants VALUES ('KR_1', 1, 'mp-1', 'p1', 100, 10, 1), ('KR_1', 2, 'mp-2', 'p2', 101, 10, 2)`,
		`INSERT INTO match_participant_details VALUES ('mp-1', 100), ('mp-2', 101)`,
		`INSERT INTO summoner_matches VALUES ('p1', 'KR_1', 1, 10), ('p2', 'KR_1', 2, 10)`,
		`INSERT INTO leagues VALUES ('p1', 'l1', 'RANKED_SOLO_5x5', 1)`,
		`INSERT INTO match_team_bans VALUES ('KR_1', 100, 10)`,
	} {
		if _, err := database.ExecContext(ctx, statement); err != nil {
			t.Fatalf("%s: %v", statement, err)
		}
	}

	if valid, err := validateNumericReadIndexes(ctx, database); err != nil || valid {
		t.Fatalf("before apply: valid=%v err=%v", valid, err)
	}
	if err := applyNumericReadIndexes(ctx, database); err != nil {
		t.Fatal(err)
	}
	if valid, err := validateNumericReadIndexes(ctx, database); err != nil || !valid {
		t.Fatalf("after apply: valid=%v err=%v", valid, err)
	}
	// A rerun adds nothing.
	if err := applyNumericReadIndexes(ctx, database); err != nil {
		t.Fatalf("rerun: %v", err)
	}

	// A unique index turned into a plain one is drift, and an index with the
	// right name but other columns is refused instead of being replaced.
	if _, err := database.ExecContext(ctx, "ALTER TABLE summoners DROP INDEX summoners_summoner_pk_uindex, ADD INDEX summoners_summoner_pk_uindex (summoner_pk)"); err != nil {
		t.Fatal(err)
	}
	if valid, err := validateNumericReadIndexes(ctx, database); err != nil || valid {
		t.Fatalf("non-unique summoner_pk index should fail validation: valid=%v err=%v", valid, err)
	}
	if err := applyNumericReadIndexes(ctx, database); err == nil || !strings.Contains(err.Error(), "another definition") {
		t.Fatalf("mismatched index: want refusal, got %v", err)
	}
}

// TestNumericReadIndexesRefuseDuplicateKeysMySQL checks that a duplicate numeric
// key stops the migration instead of being indexed.
func TestNumericReadIndexesRefuseDuplicateKeysMySQL(t *testing.T) {
	database := openNumericKeyTestDatabase(t)
	ctx := context.Background()
	for _, statement := range []string{
		`CREATE TABLE summoners (puuid VARCHAR(255) NOT NULL PRIMARY KEY, summoner_pk BIGINT UNSIGNED NULL)`,
		`INSERT INTO summoners VALUES ('p1', 7), ('p2', 7)`,
	} {
		if _, err := database.ExecContext(ctx, statement); err != nil {
			t.Fatal(err)
		}
	}
	err := applyNumericReadIndexes(ctx, database)
	var mysqlErr *mysqlDriver.MySQLError
	if err == nil || !errors.As(err, &mysqlErr) || mysqlErr.Number != 1062 {
		t.Fatalf("duplicate summoner_pk: want MySQL 1062, got %v", err)
	}
}
