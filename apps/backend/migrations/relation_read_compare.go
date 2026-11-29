package migrations

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"sort"
	"strings"
	"time"

	"github.com/jmoiron/sqlx"
	"team.gg-server/libs/db"
	"team.gg-server/models"
	"team.gg-server/models/mixed"
	"team.gg-server/models/mixed/statistics_models"
)

// compare-relation-reads (#72.3) runs every converted read once with the legacy
// string joins and once with the numeric-key joins on real samples, and reports
// whether the results are equal and how long each side took. Read-only.

const (
	defaultRelationCompareSummoners  = 20
	defaultRelationCompareMatches    = 20
	defaultRelationCompareIterations = 3
	relationCompareStatementTimeout  = 60 * time.Second
)

type RelationReadCompareOptions struct {
	SummonerSamples int
	MatchSamples    int
	Iterations      int
}

func RelationReadCompareOptionsFromEnvironment() RelationReadCompareOptions {
	return RelationReadCompareOptions{
		SummonerSamples: boundedMasteryBenchmarkOption(os.Getenv("RELATION_COMPARE_SUMMONERS"), defaultRelationCompareSummoners, 1, 200),
		MatchSamples:    boundedMasteryBenchmarkOption(os.Getenv("RELATION_COMPARE_MATCHES"), defaultRelationCompareMatches, 1, 200),
		Iterations:      boundedMasteryBenchmarkOption(os.Getenv("RELATION_COMPARE_ITERATIONS"), defaultRelationCompareIterations, 1, 20),
	}
}

type relationReadTiming struct {
	P50Ms float64 `json:"p50Ms"`
	P95Ms float64 `json:"p95Ms"`
}

type RelationReadComparison struct {
	Read       string             `json:"read"`
	Samples    int                `json:"samples"`
	Mismatches int                `json:"mismatches"`
	Legacy     relationReadTiming `json:"legacy"`
	Numeric    relationReadTiming `json:"numeric"`
	// FirstMismatch names the sample of the first differing result.
	FirstMismatch string `json:"firstMismatch,omitempty"`
}

type RelationReadCompareResult struct {
	SummonerSamples int                      `json:"summonerSamples"`
	MatchSamples    int                      `json:"matchSamples"`
	Iterations      int                      `json:"iterations"`
	ResultsEqual    bool                     `json:"resultsEqual"`
	Reads           []RelationReadComparison `json:"reads"`
}

func (r RelationReadCompareResult) String() string {
	encoded, err := json.Marshal(r)
	if err != nil {
		return fmt.Sprintf("marshal comparison: %v", err)
	}
	return string(encoded)
}

// relationRead is one read to compare: run returns a value that is compared as JSON.
type relationRead struct {
	name    string
	samples []string
	run     func(sample string) (interface{}, error)
	// unordered compares row sets instead of row order.
	unordered bool
}

func CompareRelationReads(ctx context.Context, database *sqlx.DB, root db.Context, options RelationReadCompareOptions) (RelationReadCompareResult, error) {
	original := db.NumericRelationReads()
	defer db.SetNumericRelationReads(original)

	matchIds, puuids, err := relationCompareSamples(ctx, database, options)
	if err != nil {
		return RelationReadCompareResult{}, err
	}
	if len(matchIds) == 0 || len(puuids) == 0 {
		return RelationReadCompareResult{}, fmt.Errorf("no sample matches or summoners found")
	}
	beforeTimestamp, err := relationCompareMedianEnd(ctx, database, matchIds)
	if err != nil {
		return RelationReadCompareResult{}, err
	}
	version, batch, err := relationCompareChampionDetailBatch(ctx, database)
	if err != nil {
		return RelationReadCompareResult{}, err
	}
	global := []string{"all"}

	reads := []relationRead{
		{name: "summonerMatches", samples: puuids, run: func(puuid string) (interface{}, error) {
			return models.GetMatchDAOs_byPuuid(root, puuid, 20)
		}},
		{name: "summonerMatchesBefore", samples: puuids, run: func(puuid string) (interface{}, error) {
			return models.GetMatchDAOs_byPuuid_before(root, puuid, beforeTimestamp, 10)
		}},
		{name: "summonerMatchesByQueue", samples: puuids, run: func(puuid string) (interface{}, error) {
			return models.GetMatchDAOs_byQueueId(root, puuid, 420, 20)
		}},
		{name: "summonerMatchesByQueueBefore", samples: puuids, run: func(puuid string) (interface{}, error) {
			return models.GetMatchDAOs_byQueueId_before(root, puuid, 420, beforeTimestamp, 10)
		}},
		{name: "latestSummonerMatch", samples: puuids, run: func(puuid string) (interface{}, error) {
			match, _, err := models.GetOldestSummonerMatchDAO(root, puuid)
			return match, err
		}},
		{name: "recentParticipations", samples: puuids, run: func(puuid string) (interface{}, error) {
			return mixed.GetMatchParticipantExtraMXDAOs_byQueueId(puuid, 0, 30)
		}},
		{name: "soloLeague", samples: puuids, run: func(puuid string) (interface{}, error) {
			league, _, err := models.GetLeagueDAO(root, puuid, "RANKED_SOLO_5x5")
			return league, err
		}},
		{name: "flexLeague", samples: puuids, run: func(puuid string) (interface{}, error) {
			league, _, err := models.GetLeagueDAO(root, puuid, "RANKED_FLEX_SR")
			return league, err
		}},
		{name: "matchParticipants", samples: matchIds, run: func(matchId string) (interface{}, error) {
			return mixed.GetMatchParticipantExtraMXDAOs_byMatchId(matchId)
		}},
		{name: "tierCounts", samples: global, unordered: true, run: func(string) (interface{}, error) {
			return statistics_models.GetTierStatisticsTierCountMXDAOs(root)
		}},
		{name: "tierTopRankers", samples: global, run: func(string) (interface{}, error) {
			return statistics_models.GetTierStatisticsTopRankersMXDAOs(root, 30)
		}},
		{name: "masteryTopRankers", samples: global, run: func(string) (interface{}, error) {
			return statistics_models.GetMasteryStatisticsTopRankersMXDAOs(root, 30)
		}},
		{name: "championDetailParticipants", samples: global, unordered: true, run: func(string) (interface{}, error) {
			return statistics_models.SelectChampionDetailParticipantBatch(database, version, batch)
		}},
		{name: "championDetailBans", samples: global, unordered: true, run: func(string) (interface{}, error) {
			return statistics_models.SelectChampionDetailBanBatch(database, version, batch)
		}},
	}

	result := RelationReadCompareResult{
		SummonerSamples: len(puuids), MatchSamples: len(matchIds), Iterations: options.Iterations, ResultsEqual: true,
	}
	for _, read := range reads {
		comparison, err := compareRelationRead(ctx, read, options.Iterations)
		if err != nil {
			return result, fmt.Errorf("%s: %w", read.name, err)
		}
		if comparison.Mismatches > 0 {
			result.ResultsEqual = false
		}
		result.Reads = append(result.Reads, comparison)
	}
	return result, nil
}

func compareRelationRead(ctx context.Context, read relationRead, iterations int) (RelationReadComparison, error) {
	comparison := RelationReadComparison{Read: read.name, Samples: len(read.samples)}
	legacyDurations := make([]time.Duration, 0)
	numericDurations := make([]time.Duration, 0)
	for _, sample := range read.samples {
		var legacyJSON, numericJSON string
		for iteration := 0; iteration < iterations; iteration++ {
			if err := ctx.Err(); err != nil {
				return comparison, err
			}
			// Alternate which side runs first so caching does not favor one.
			order := []bool{false, true}
			if iteration%2 == 1 {
				order = []bool{true, false}
			}
			for _, numeric := range order {
				db.SetNumericRelationReads(numeric)
				started := time.Now()
				value, err := read.run(sample)
				elapsed := time.Since(started)
				if err != nil {
					return comparison, fmt.Errorf("numeric=%t sample=%s: %w", numeric, sample, err)
				}
				encoded, err := relationReadJSON(value, read.unordered)
				if err != nil {
					return comparison, err
				}
				if numeric {
					numericDurations = append(numericDurations, elapsed)
					numericJSON = encoded
				} else {
					legacyDurations = append(legacyDurations, elapsed)
					legacyJSON = encoded
				}
			}
		}
		if legacyJSON != numericJSON {
			comparison.Mismatches++
			if comparison.FirstMismatch == "" {
				comparison.FirstMismatch = relationCompareSampleLabel(sample)
			}
		}
	}
	comparison.Legacy = relationReadPercentiles(legacyDurations)
	comparison.Numeric = relationReadPercentiles(numericDurations)
	return comparison, nil
}

// relationReadJSON encodes a result; unordered results are compared as sorted row sets.
func relationReadJSON(value interface{}, unordered bool) (string, error) {
	if !unordered {
		encoded, err := json.Marshal(value)
		return string(encoded), err
	}
	encoded, err := json.Marshal(value)
	if err != nil {
		return "", err
	}
	var rows []json.RawMessage
	if err := json.Unmarshal(encoded, &rows); err != nil {
		return string(encoded), nil
	}
	sorted := make([]string, len(rows))
	for index, row := range rows {
		sorted[index] = string(row)
	}
	sort.Strings(sorted)
	return strings.Join(sorted, "\n"), nil
}

// relationCompareSampleLabel keeps identifiers out of logs: only a short prefix.
func relationCompareSampleLabel(sample string) string {
	if len(sample) > 8 {
		return sample[:8] + "…"
	}
	return sample
}

func relationReadPercentiles(durations []time.Duration) relationReadTiming {
	if len(durations) == 0 {
		return relationReadTiming{}
	}
	sorted := append([]time.Duration(nil), durations...)
	sort.Slice(sorted, func(i, j int) bool { return sorted[i] < sorted[j] })
	at := func(percent float64) float64 {
		index := int(float64(len(sorted)-1) * percent)
		return float64(sorted[index].Microseconds()) / 1000
	}
	return relationReadTiming{P50Ms: at(0.5), P95Ms: at(0.95)}
}

// relationCompareSamples takes the most recent matches and the summoners who
// played in them, so both sides read data that users actually open.
func relationCompareSamples(ctx context.Context, database *sqlx.DB, options RelationReadCompareOptions) ([]string, []string, error) {
	timeout, cancel := context.WithTimeout(ctx, relationCompareStatementTimeout)
	defer cancel()
	matchIds := make([]string, 0)
	if err := database.SelectContext(timeout, &matchIds, `
		SELECT match_id FROM matches FORCE INDEX (matches_game_end_timestamp_index)
		ORDER BY game_end_timestamp DESC LIMIT ?
	`, options.MatchSamples); err != nil {
		return nil, nil, err
	}
	if len(matchIds) == 0 {
		return matchIds, nil, nil
	}
	query, args, err := sqlx.In(`SELECT puuid FROM match_participants WHERE match_id IN (?) ORDER BY match_id, participant_id`, matchIds)
	if err != nil {
		return nil, nil, err
	}
	participants := make([]string, 0)
	if err := database.SelectContext(timeout, &participants, database.Rebind(query), args...); err != nil {
		return nil, nil, err
	}
	puuids := make([]string, 0, options.SummonerSamples)
	seen := make(map[string]struct{})
	for _, puuid := range participants {
		if _, exists := seen[puuid]; exists || puuid == "" {
			continue
		}
		seen[puuid] = struct{}{}
		puuids = append(puuids, puuid)
		if len(puuids) >= options.SummonerSamples {
			break
		}
	}
	return matchIds, puuids, nil
}

func relationCompareMedianEnd(ctx context.Context, database *sqlx.DB, matchIds []string) (int64, error) {
	query, args, err := sqlx.In(`SELECT game_end_timestamp FROM matches WHERE match_id IN (?) ORDER BY game_end_timestamp`, matchIds)
	if err != nil {
		return 0, err
	}
	ends := make([]int64, 0)
	if err := database.SelectContext(ctx, &ends, database.Rebind(query), args...); err != nil {
		return 0, err
	}
	if len(ends) == 0 {
		return 0, nil
	}
	return ends[len(ends)/2], nil
}

// relationCompareChampionDetailBatch picks the newest game version and ten of its matches.
func relationCompareChampionDetailBatch(ctx context.Context, database *sqlx.DB) (string, []string, error) {
	var version string
	if err := database.GetContext(ctx, &version, `
		SELECT game_version FROM matches FORCE INDEX (matches_game_end_timestamp_index)
		WHERE game_version != '' ORDER BY game_end_timestamp DESC LIMIT 1
	`); err != nil {
		return "", nil, err
	}
	matchIds := make([]string, 0)
	if err := database.SelectContext(ctx, &matchIds, `
		SELECT match_id FROM matches WHERE game_version = ? ORDER BY match_id LIMIT 10
	`, version); err != nil {
		return "", nil, err
	}
	return version, matchIds, nil
}
