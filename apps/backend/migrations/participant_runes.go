package migrations

import (
	"context"

	"github.com/jmoiron/sqlx"
	"team.gg-server/models"
)

const participantRunesMigrationVersion = "20261203_001"

func applyParticipantRunes(_ context.Context, database *sqlx.DB) error {
	return models.EnsureMatchParticipantRunesTable(database)
}

func validateParticipantRunes(ctx context.Context, database *sqlx.DB) (bool, error) {
	columns := append([]string{"match_participant_fk"}, models.MatchParticipantRuneColumns()...)
	exists, err := columnsExist(ctx, database, map[string][]string{"match_participant_runes": columns})
	if err != nil || !exists {
		return false, err
	}
	return indexMatches(ctx, database, "match_participant_runes", "PRIMARY", "match_participant_fk")
}
