package migrations

import (
	"context"
	"database/sql"
	"fmt"
	"os"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/jmoiron/sqlx"
	"team.gg-server/models"
	"team.gg-server/types"
)

// RuneSlotIndexes maps a rune tree to the slot of each of its runes
// (0 = keystone row), as CommunityDragon perkstyles lists them.
type RuneSlotIndexes map[int]map[int]int

// ParticipantRuneBackfillOptions controls backfill-participant-runes (#65.3).
type ParticipantRuneBackfillOptions struct {
	BatchSize int
	WorkLimit time.Duration
	// Pause is slept after every batch to leave I/O for the service.
	Pause time.Duration
	// StartAfterPk skips participants up to this numeric key.
	StartAfterPk int64
	// Verify compares every participant's row with the legacy rune tables
	// instead of writing missing rows.
	Verify   bool
	Slots    RuneSlotIndexes
	Progress func(ParticipantRuneBackfillResult)
}

// ParticipantRuneBackfillResult counts one run.
type ParticipantRuneBackfillResult struct {
	// Participants read: without a row (backfill) or all of them (verify).
	Scanned int64
	Written int64
	// Participants with neither a legacy perks row nor a rune tree; no row is written.
	WithoutLegacy int64
	// Trees put in slot order that were read in another order.
	Reordered int64
	// Trees with a rune missing from the slot data, kept in read order.
	ReadOrder int64
	// Trees with more picks than slots, or a duplicate or unknown description.
	Irregular int64
	// Verify: participants with legacy runes but no row, and rows that differ.
	Missing         int64
	Mismatched      int64
	FirstMismatchPk int64
	Cursor          int64
	EndPk           int64
	Completed       bool
}

func (r ParticipantRuneBackfillResult) String() string {
	return fmt.Sprintf(
		"scanned=%d written=%d withoutLegacy=%d reordered=%d readOrder=%d irregular=%d missing=%d mismatched=%d firstMismatchPk=%d cursor=%d end=%d completed=%t",
		r.Scanned, r.Written, r.WithoutLegacy, r.Reordered, r.ReadOrder, r.Irregular,
		r.Missing, r.Mismatched, r.FirstMismatchPk, r.Cursor, r.EndPk, r.Completed,
	)
}

func ParticipantRuneBackfillOptionsFromEnvironment() ParticipantRuneBackfillOptions {
	options := ParticipantRuneBackfillOptions{
		BatchSize: 500,
		WorkLimit: 10 * time.Minute,
		Verify:    strings.EqualFold(strings.TrimSpace(os.Getenv("PARTICIPANT_RUNE_BACKFILL_MODE")), "verify"),
	}
	if parsed, err := strconv.Atoi(strings.TrimSpace(os.Getenv("PARTICIPANT_RUNE_BACKFILL_BATCH_SIZE"))); err == nil && parsed >= 10 && parsed <= 2000 {
		options.BatchSize = parsed
	}
	if parsed, err := time.ParseDuration(strings.TrimSpace(os.Getenv("PARTICIPANT_RUNE_BACKFILL_WORK_LIMIT"))); err == nil && parsed >= time.Second && parsed <= 6*time.Hour {
		options.WorkLimit = parsed
	}
	if parsed, err := time.ParseDuration(strings.TrimSpace(os.Getenv("PARTICIPANT_RUNE_BACKFILL_PAUSE"))); err == nil && parsed >= 0 && parsed <= 10*time.Second {
		options.Pause = parsed
	}
	if parsed, err := strconv.ParseInt(strings.TrimSpace(os.Getenv("PARTICIPANT_RUNE_BACKFILL_START_AFTER_PK")), 10, 64); err == nil && parsed > 0 {
		options.StartAfterPk = parsed
	}
	return options
}

type legacyRunePick struct {
	Perk, Var1, Var2, Var3 int
}

type legacyRuneTree struct {
	Description string
	Style       int
	Picks       []legacyRunePick // in read order
}

type legacyParticipantRunes struct {
	HasPerks                           bool
	StatDefense, StatFlex, StatOffense int
	Trees                              []legacyRuneTree
}

// BackfillParticipantRunes copies the legacy rune tables into
// match_participant_runes for participants that have no row yet, walking the
// numeric participant key upwards in batches. Participants saved after the run
// starts are written by the match save itself. Rows already there are kept, so
// a run can stop at any batch and the next run continues by skipping them.
// With Verify it writes nothing and compares every row with the legacy tables.
func BackfillParticipantRunes(ctx context.Context, database *sqlx.DB, options ParticipantRuneBackfillOptions) (ParticipantRuneBackfillResult, error) {
	result := ParticipantRuneBackfillResult{Cursor: options.StartAfterPk}
	if options.BatchSize < 10 || options.BatchSize > 2000 {
		options.BatchSize = 500
	}
	if len(options.Slots) == 0 {
		return result, fmt.Errorf("rune slot data is empty")
	}
	if err := database.GetContext(ctx, &result.EndPk, `SELECT COALESCE(MAX(match_participant_pk), 0) FROM match_participants`); err != nil {
		return result, err
	}
	deadline := time.Now().Add(options.WorkLimit)
	for time.Now().Before(deadline) {
		if err := ctx.Err(); err != nil {
			return result, err
		}
		pks, err := selectParticipantRuneBatch(ctx, database, result.Cursor, result.EndPk, options.BatchSize, !options.Verify)
		if err != nil {
			return result, err
		}
		if len(pks) == 0 {
			result.Completed = true
			break
		}
		legacy, err := loadLegacyParticipantRunes(ctx, database, pks)
		if err != nil {
			return result, err
		}
		result.Scanned += int64(len(pks))
		if options.Verify {
			if err := verifyParticipantRuneBatch(ctx, database, pks, legacy, options.Slots, &result); err != nil {
				return result, err
			}
		} else {
			rows := make([]models.MatchParticipantRuneDAO, 0, len(pks))
			for _, pk := range pks {
				participant, ok := legacy[pk]
				if !ok || (!participant.HasPerks && len(participant.Trees) == 0) {
					result.WithoutLegacy++
					continue
				}
				runes := flattenLegacyParticipantRunes(participant, options.Slots, &result)
				runes.MatchParticipantFk = pk
				rows = append(rows, runes)
			}
			written, err := insertParticipantRuneRows(ctx, database, rows)
			if err != nil {
				return result, err
			}
			result.Written += written
		}
		result.Cursor = pks[len(pks)-1]
		if options.Progress != nil {
			options.Progress(result)
		}
		if options.Pause > 0 {
			select {
			case <-ctx.Done():
				return result, ctx.Err()
			case <-time.After(options.Pause):
			}
		}
	}
	return result, nil
}

// selectParticipantRuneBatch reads the next numeric participant keys after the
// cursor through the key's unique index; the backfill skips participants that
// already have a row.
func selectParticipantRuneBatch(ctx context.Context, database *sqlx.DB, after, end int64, limit int, onlyWithoutRow bool) ([]int64, error) {
	query := `SELECT participant.match_participant_pk
		FROM match_participants participant
		WHERE participant.match_participant_pk > ? AND participant.match_participant_pk <= ?
		ORDER BY participant.match_participant_pk
		LIMIT ?`
	if onlyWithoutRow {
		query = `SELECT participant.match_participant_pk
		FROM match_participants participant
		LEFT JOIN match_participant_runes rune_row ON rune_row.match_participant_fk = participant.match_participant_pk
		WHERE participant.match_participant_pk > ? AND participant.match_participant_pk <= ?
			AND rune_row.match_participant_fk IS NULL
		ORDER BY participant.match_participant_pk
		LIMIT ?`
	}
	var pks []int64
	err := database.SelectContext(ctx, &pks, query, after, end, limit)
	return pks, err
}

func loadLegacyParticipantRunes(ctx context.Context, database *sqlx.DB, pks []int64) (map[int64]*legacyParticipantRunes, error) {
	var participants []struct {
		Pk int64  `db:"match_participant_pk"`
		Id string `db:"match_participant_id"`
	}
	if err := selectIn(ctx, database, &participants, `SELECT match_participant_pk, match_participant_id FROM match_participants WHERE match_participant_pk IN (?)`, pks); err != nil {
		return nil, err
	}
	byId := make(map[string]*legacyParticipantRunes, len(participants))
	byPk := make(map[int64]*legacyParticipantRunes, len(participants))
	ids := make([]string, 0, len(participants))
	for _, participant := range participants {
		runes := &legacyParticipantRunes{}
		byId[participant.Id] = runes
		byPk[participant.Pk] = runes
		ids = append(ids, participant.Id)
	}
	if len(ids) == 0 {
		return byPk, nil
	}

	var perks []struct {
		Id      string        `db:"match_participant_id"`
		Defense sql.NullInt64 `db:"stat_perk_defense"`
		Flex    sql.NullInt64 `db:"stat_perk_flex"`
		Offense sql.NullInt64 `db:"stat_perk_offense"`
	}
	if err := selectIn(ctx, database, &perks, `SELECT match_participant_id, stat_perk_defense, stat_perk_flex, stat_perk_offense FROM match_participant_perks WHERE match_participant_id IN (?)`, ids); err != nil {
		return nil, err
	}
	for _, perk := range perks {
		if runes, ok := byId[perk.Id]; ok {
			runes.HasPerks = true
			runes.StatDefense, runes.StatFlex, runes.StatOffense = int(perk.Defense.Int64), int(perk.Flex.Int64), int(perk.Offense.Int64)
		}
	}

	var styles []struct {
		Id          string         `db:"match_participant_id"`
		StyleId     string         `db:"style_id"`
		Description sql.NullString `db:"description"`
		Style       sql.NullInt64  `db:"style"`
	}
	if err := selectIn(ctx, database, &styles, `SELECT match_participant_id, style_id, description, style FROM match_participant_perk_styles WHERE match_participant_id IN (?)`, ids); err != nil {
		return nil, err
	}
	type treeRef struct {
		runes *legacyParticipantRunes
		index int
	}
	trees := make(map[string]treeRef, len(styles))
	styleIds := make([]string, 0, len(styles))
	for _, style := range styles {
		runes, ok := byId[style.Id]
		if !ok {
			continue
		}
		runes.Trees = append(runes.Trees, legacyRuneTree{Description: style.Description.String, Style: int(style.Style.Int64)})
		trees[style.StyleId] = treeRef{runes: runes, index: len(runes.Trees) - 1}
		styleIds = append(styleIds, style.StyleId)
	}
	if len(styleIds) == 0 {
		return byPk, nil
	}

	// The selections table has no order column. Read through its style_id index,
	// the picks of one tree come in insertion order, which is the order Riot
	// reported them in.
	var selections []struct {
		StyleId string        `db:"style_id"`
		Perk    sql.NullInt64 `db:"perk"`
		Var1    sql.NullInt64 `db:"var1"`
		Var2    sql.NullInt64 `db:"var2"`
		Var3    sql.NullInt64 `db:"var3"`
	}
	if err := selectIn(ctx, database, &selections, `SELECT style_id, perk, var1, var2, var3 FROM match_participant_perk_style_selections WHERE style_id IN (?)`, styleIds); err != nil {
		return nil, err
	}
	for _, selection := range selections {
		ref, ok := trees[selection.StyleId]
		if !ok {
			continue
		}
		tree := &ref.runes.Trees[ref.index]
		tree.Picks = append(tree.Picks, legacyRunePick{
			Perk: int(selection.Perk.Int64), Var1: int(selection.Var1.Int64), Var2: int(selection.Var2.Int64), Var3: int(selection.Var3.Int64),
		})
	}
	return byPk, nil
}

func selectIn(ctx context.Context, database *sqlx.DB, destination interface{}, query string, values interface{}) error {
	query, args, err := sqlx.In(query, values)
	if err != nil {
		return err
	}
	return database.SelectContext(ctx, destination, database.Rebind(query), args...)
}

// orderLegacyRunePicks puts a tree's picks in slot order when every pick is in
// the slot data for that tree, and otherwise keeps the read order (runes that
// were removed from the game, or 0 in modes without runes).
func orderLegacyRunePicks(tree legacyRuneTree, slots RuneSlotIndexes) (picks []legacyRunePick, reordered, known bool) {
	picks = append([]legacyRunePick(nil), tree.Picks...)
	treeSlots, ok := slots[tree.Style]
	if !ok {
		return picks, false, false
	}
	for _, pick := range picks {
		if _, ok := treeSlots[pick.Perk]; !ok {
			return picks, false, false
		}
	}
	sort.SliceStable(picks, func(i, j int) bool { return treeSlots[picks[i].Perk] < treeSlots[picks[j].Perk] })
	for index := range picks {
		if picks[index] != tree.Picks[index] {
			return picks, true, true
		}
	}
	return picks, false, true
}

func flattenLegacyParticipantRunes(participant *legacyParticipantRunes, slots RuneSlotIndexes, result *ParticipantRuneBackfillResult) models.MatchParticipantRuneDAO {
	styles := make([]models.RuneStyleInput, 0, len(participant.Trees))
	seen := make(map[string]bool, 2)
	for _, tree := range participant.Trees {
		limit := 0
		switch tree.Description {
		case types.PerkStyleDescriptionTypePrimary:
			limit = 4
		case types.PerkStyleDescriptionTypeSub:
			limit = 2
		}
		if limit == 0 || seen[tree.Description] || len(tree.Picks) > limit {
			result.Irregular++
		}
		seen[tree.Description] = true
		picks, reordered, known := orderLegacyRunePicks(tree, slots)
		if reordered {
			result.Reordered++
		}
		if !known && hasNonZeroPerk(tree.Picks) {
			result.ReadOrder++
		}
		inputs := make([]models.RunePickInput, 0, len(picks))
		for _, pick := range picks {
			inputs = append(inputs, models.RunePickInput{Perk: pick.Perk, Var1: pick.Var1, Var2: pick.Var2, Var3: pick.Var3})
		}
		styles = append(styles, models.RuneStyleInput{Description: tree.Description, Style: tree.Style, Selections: inputs})
	}
	return models.NewMatchParticipantRuneDAO(participant.StatDefense, participant.StatFlex, participant.StatOffense, styles)
}

func hasNonZeroPerk(picks []legacyRunePick) bool {
	for _, pick := range picks {
		if pick.Perk != 0 {
			return true
		}
	}
	return false
}

// insertParticipantRuneRows writes the rows in one statement. A row the match
// save wrote in the meantime is kept as it is.
func insertParticipantRuneRows(ctx context.Context, database *sqlx.DB, rows []models.MatchParticipantRuneDAO) (int64, error) {
	if len(rows) == 0 {
		return 0, nil
	}
	columns := append([]string{"match_participant_fk"}, models.MatchParticipantRuneColumns()...)
	placeholder := "(" + strings.TrimSuffix(strings.Repeat("?, ", len(columns)), ", ") + ")"
	placeholders := make([]string, len(rows))
	args := make([]interface{}, 0, len(rows)*len(columns))
	for index, row := range rows {
		placeholders[index] = placeholder
		args = append(args, row.MatchParticipantFk)
		args = append(args, row.ColumnValues()...)
	}
	outcome, err := database.ExecContext(ctx, `INSERT INTO match_participant_runes (`+strings.Join(columns, ", ")+`)
		VALUES `+strings.Join(placeholders, ", ")+`
		ON DUPLICATE KEY UPDATE match_participant_fk = match_participant_fk`, args...)
	if err != nil {
		return 0, err
	}
	// Rows kept as they were count 0.
	return outcome.RowsAffected()
}

// verifyParticipantRuneBatch compares rows with the legacy tables without
// relying on the pick order: each tree's style, its picks with their effect
// values as a set (padded with empty picks to the slot count), the stat
// shards, and that the keystone (a slot-0 rune) is primary_perk0.
func verifyParticipantRuneBatch(ctx context.Context, database *sqlx.DB, pks []int64, legacy map[int64]*legacyParticipantRunes, slots RuneSlotIndexes, result *ParticipantRuneBackfillResult) error {
	var rows []models.MatchParticipantRuneDAO
	if err := selectIn(ctx, database, &rows, `SELECT * FROM match_participant_runes WHERE match_participant_fk IN (?)`, pks); err != nil {
		return err
	}
	stored := make(map[int64]models.MatchParticipantRuneDAO, len(rows))
	for _, row := range rows {
		stored[row.MatchParticipantFk] = row
	}
	for _, pk := range pks {
		participant, hasLegacy := legacy[pk]
		hasLegacy = hasLegacy && (participant.HasPerks || len(participant.Trees) > 0)
		row, hasRow := stored[pk]
		switch {
		case !hasLegacy && !hasRow:
			result.WithoutLegacy++
		case !hasRow:
			result.Missing++
		case !hasLegacy || !participantRunesMatch(participant, row, slots):
			result.Mismatched++
			if result.FirstMismatchPk == 0 {
				result.FirstMismatchPk = pk
			}
		}
	}
	return nil
}

func participantRunesMatch(participant *legacyParticipantRunes, row models.MatchParticipantRuneDAO, slots RuneSlotIndexes) bool {
	if participant.StatDefense != row.StatPerkDefense || participant.StatFlex != row.StatPerkFlex || participant.StatOffense != row.StatPerkOffense {
		return false
	}
	flat := map[string]legacyRuneTree{
		types.PerkStyleDescriptionTypePrimary: {Style: row.PrimaryStyle, Picks: []legacyRunePick{
			{row.PrimaryPerk0, row.PrimaryPerk0Var1, row.PrimaryPerk0Var2, row.PrimaryPerk0Var3},
			{row.PrimaryPerk1, row.PrimaryPerk1Var1, row.PrimaryPerk1Var2, row.PrimaryPerk1Var3},
			{row.PrimaryPerk2, row.PrimaryPerk2Var1, row.PrimaryPerk2Var2, row.PrimaryPerk2Var3},
			{row.PrimaryPerk3, row.PrimaryPerk3Var1, row.PrimaryPerk3Var2, row.PrimaryPerk3Var3},
		}},
		types.PerkStyleDescriptionTypeSub: {Style: row.SubStyle, Picks: []legacyRunePick{
			{row.SubPerk0, row.SubPerk0Var1, row.SubPerk0Var2, row.SubPerk0Var3},
			{row.SubPerk1, row.SubPerk1Var1, row.SubPerk1Var2, row.SubPerk1Var3},
		}},
	}
	legacyTrees := make(map[string]legacyRuneTree, 2)
	for _, tree := range participant.Trees {
		_, known := flat[tree.Description]
		_, duplicate := legacyTrees[tree.Description]
		if !known || duplicate {
			return false
		}
		legacyTrees[tree.Description] = tree
	}
	for description, flatTree := range flat {
		legacyTree := legacyTrees[description] // a missing tree compares as style 0 with empty picks
		if legacyTree.Style != flatTree.Style || len(legacyTree.Picks) > len(flatTree.Picks) {
			return false
		}
		expected := append([]legacyRunePick(nil), legacyTree.Picks...)
		for len(expected) < len(flatTree.Picks) {
			expected = append(expected, legacyRunePick{})
		}
		if !sameRunePicks(expected, flatTree.Picks) {
			return false
		}
	}
	primary := legacyTrees[types.PerkStyleDescriptionTypePrimary]
	if treeSlots, ok := slots[primary.Style]; ok {
		for _, pick := range primary.Picks {
			if slot, known := treeSlots[pick.Perk]; known && slot == 0 && pick.Perk != row.PrimaryPerk0 {
				return false
			}
		}
	}
	return true
}

func sameRunePicks(left, right []legacyRunePick) bool {
	if len(left) != len(right) {
		return false
	}
	sorted := func(picks []legacyRunePick) []legacyRunePick {
		copied := append([]legacyRunePick(nil), picks...)
		sort.Slice(copied, func(i, j int) bool {
			a, b := copied[i], copied[j]
			if a.Perk != b.Perk {
				return a.Perk < b.Perk
			}
			if a.Var1 != b.Var1 {
				return a.Var1 < b.Var1
			}
			if a.Var2 != b.Var2 {
				return a.Var2 < b.Var2
			}
			return a.Var3 < b.Var3
		})
		return copied
	}
	left, right = sorted(left), sorted(right)
	for index := range left {
		if left[index] != right[index] {
			return false
		}
	}
	return true
}
