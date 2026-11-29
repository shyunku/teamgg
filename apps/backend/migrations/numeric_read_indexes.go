package migrations

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	mysqlDriver "github.com/go-sql-driver/mysql"
	"github.com/jmoiron/sqlx"
)

const numericReadIndexesMigrationVersion = "20261129_001"

// numericReadIndex is one index on a backfilled numeric key (#72.2).
type numericReadIndex struct {
	table   string
	name    string
	unique  bool
	columns []string
}

// numericReadIndexes lists the indexes in table order. Indexes of one table are
// added by a single ALTER so the table is scanned once.
func numericReadIndexes() []numericReadIndex {
	return []numericReadIndex{
		{table: "summoners", name: "summoners_summoner_pk_uindex", unique: true, columns: []string{"summoner_pk"}},
		{table: "matches", name: "matches_match_pk_uindex", unique: true, columns: []string{"match_pk"}},
		{table: "match_participants", name: "match_participants_match_participant_pk_uindex", unique: true, columns: []string{"match_participant_pk"}},
		{table: "match_participants", name: "match_participants_match_fk_participant_index", columns: []string{"match_fk", "participant_id"}},
		{table: "match_participants", name: "match_participants_summoner_fk_index", columns: []string{"summoner_fk"}},
		{table: "match_participant_details", name: "match_participant_details_match_participant_fk_uindex", unique: true, columns: []string{"match_participant_fk"}},
		{table: "summoner_matches", name: "summoner_matches_summoner_fk_match_fk_uindex", unique: true, columns: []string{"summoner_fk", "match_fk"}},
		{table: "leagues", name: "leagues_summoner_fk_queue_type_index", columns: []string{"summoner_fk", "queue_type"}},
		{table: "match_team_bans", name: "match_team_bans_match_fk_index", columns: []string{"match_fk"}},
	}
}

// Index builds run online, but each ALTER briefly needs the table's exclusive
// metadata lock. A long statement holding the table would make the ALTER wait,
// and every new query on the table would queue behind it, so the wait is kept
// short and retried instead.
const (
	numericReadIndexLockWaitSeconds = 5
	numericReadIndexLockAttempts    = 60
	numericReadIndexLockRetryDelay  = 10 * time.Second
)

func applyNumericReadIndexes(ctx context.Context, database *sqlx.DB) error {
	connection, err := database.Connx(ctx)
	if err != nil {
		return err
	}
	defer connection.Close()
	if _, err := connection.ExecContext(ctx, fmt.Sprintf("SET SESSION lock_wait_timeout = %d", numericReadIndexLockWaitSeconds)); err != nil {
		return fmt.Errorf("limit metadata lock wait: %w", err)
	}

	for _, table := range numericReadIndexTables() {
		statement, err := numericReadIndexStatement(ctx, database, table)
		if err != nil {
			return err
		}
		if statement == "" {
			continue
		}
		if err := execWithMetadataLockRetry(ctx, connection, statement); err != nil {
			return fmt.Errorf("add numeric read indexes on %s: %w", table, err)
		}
	}
	return nil
}

// numericReadIndexStatement returns the ALTER that adds the table's missing
// indexes, or "" when all exist. An index with the expected name but another
// definition is an error rather than something to drop silently.
func numericReadIndexStatement(ctx context.Context, database *sqlx.DB, table string) (string, error) {
	clauses := make([]string, 0)
	for _, index := range numericReadIndexes() {
		if index.table != table {
			continue
		}
		valid, err := numericReadIndexMatches(ctx, database, index)
		if err != nil {
			return "", err
		}
		if valid {
			continue
		}
		existing, err := indexColumns(ctx, database, index.table, index.name)
		if err != nil {
			return "", err
		}
		if len(existing) > 0 {
			return "", fmt.Errorf("index %s.%s exists with another definition (columns %v)", index.table, index.name, existing)
		}
		kind := "INDEX"
		if index.unique {
			kind = "UNIQUE INDEX"
		}
		clauses = append(clauses, fmt.Sprintf("ADD %s `%s` (`%s`)", kind, index.name, strings.Join(index.columns, "`, `")))
	}
	if len(clauses) == 0 {
		return "", nil
	}
	return fmt.Sprintf("ALTER TABLE `%s` %s, ALGORITHM=INPLACE, LOCK=NONE", table, strings.Join(clauses, ", ")), nil
}

func execWithMetadataLockRetry(ctx context.Context, connection *sqlx.Conn, statement string) error {
	for attempt := 1; ; attempt++ {
		_, err := connection.ExecContext(ctx, statement)
		if err == nil || !isMetadataLockTimeout(err) || attempt >= numericReadIndexLockAttempts {
			return err
		}
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-time.After(numericReadIndexLockRetryDelay):
		}
	}
}

// isMetadataLockTimeout reports MySQL error 1205, which an ALTER returns when
// lock_wait_timeout passes while waiting for the table's metadata lock.
func isMetadataLockTimeout(err error) bool {
	var mysqlErr *mysqlDriver.MySQLError
	return errors.As(err, &mysqlErr) && mysqlErr.Number == 1205
}

func validateNumericReadIndexes(ctx context.Context, database *sqlx.DB) (bool, error) {
	for _, index := range numericReadIndexes() {
		valid, err := numericReadIndexMatches(ctx, database, index)
		if err != nil || !valid {
			return false, err
		}
	}
	return true, nil
}

func numericReadIndexMatches(ctx context.Context, database *sqlx.DB, index numericReadIndex) (bool, error) {
	valid, err := indexMatches(ctx, database, index.table, index.name, index.columns...)
	if err != nil || !valid {
		return false, err
	}
	var nonUnique int
	if err := database.GetContext(ctx, &nonUnique, `
		SELECT MAX(non_unique) FROM information_schema.statistics
		WHERE table_schema = DATABASE() AND table_name = ? AND index_name = ?
	`, index.table, index.name); err != nil {
		return false, err
	}
	return (nonUnique == 0) == index.unique, nil
}

func numericReadIndexTables() []string {
	tables := make([]string, 0)
	seen := make(map[string]struct{})
	for _, index := range numericReadIndexes() {
		if _, exists := seen[index.table]; exists {
			continue
		}
		seen[index.table] = struct{}{}
		tables = append(tables, index.table)
	}
	return tables
}
