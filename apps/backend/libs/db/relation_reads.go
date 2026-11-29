package db

import (
	"fmt"
	"strings"
	"sync/atomic"
)

// RelationReadSourceEnv selects how reads join summoners, matches, participants
// and their child tables (#72): "legacy" joins on the PUUID / Riot match id /
// participant UUID strings, "numeric" on the backfilled numeric keys. Switching
// back to "legacy" and restarting is the rollback.
const RelationReadSourceEnv = "RELATION_READ_SOURCE"

var numericRelationReads atomic.Bool

// ConfigureRelationReads applies a RELATION_READ_SOURCE value; empty means legacy.
func ConfigureRelationReads(source string) error {
	switch strings.ToLower(strings.TrimSpace(source)) {
	case "", "legacy":
		numericRelationReads.Store(false)
	case "numeric":
		numericRelationReads.Store(true)
	default:
		return fmt.Errorf("%s must be legacy or numeric, got %q", RelationReadSourceEnv, source)
	}
	return nil
}

// NumericRelationReads reports whether reads use the numeric-key joins.
func NumericRelationReads() bool {
	return numericRelationReads.Load()
}

// SetNumericRelationReads switches the read source; for tests and the read comparison command.
func SetNumericRelationReads(enabled bool) {
	numericRelationReads.Store(enabled)
}

// RelationQuery returns the query for the configured read source.
func RelationQuery(legacy, numeric string) string {
	if numericRelationReads.Load() {
		return numeric
	}
	return legacy
}

// RelationReadSourceName names the configured read source for logs.
func RelationReadSourceName() string {
	if numericRelationReads.Load() {
		return "numeric"
	}
	return "legacy"
}
