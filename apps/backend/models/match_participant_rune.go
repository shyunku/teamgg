package models

import (
	"fmt"
	"strings"

	"github.com/jmoiron/sqlx"
	"team.gg-server/libs/db"
	"team.gg-server/types"
)

// MatchParticipantRuneDAO keeps one participant's runes in one row (#65),
// keyed by the participant's numeric key: the primary and secondary rune
// trees, their picks in the order Riot reports them (PrimaryPerk0 is the
// keystone; secondary picks follow the order the player chose them, which is
// not always slot order), the stat shards, and each pick's effect values
// (var1..var3).
// It replaces match_participant_perks, _perk_styles and _perk_style_selections.
type MatchParticipantRuneDAO struct {
	MatchParticipantFk int64 `db:"match_participant_fk" json:"-"`

	PrimaryStyle int `db:"primary_style" json:"primaryStyle"`
	PrimaryPerk0 int `db:"primary_perk0" json:"primaryPerk0"`
	PrimaryPerk1 int `db:"primary_perk1" json:"primaryPerk1"`
	PrimaryPerk2 int `db:"primary_perk2" json:"primaryPerk2"`
	PrimaryPerk3 int `db:"primary_perk3" json:"primaryPerk3"`
	SubStyle     int `db:"sub_style" json:"subStyle"`
	SubPerk0     int `db:"sub_perk0" json:"subPerk0"`
	SubPerk1     int `db:"sub_perk1" json:"subPerk1"`

	StatPerkDefense int `db:"stat_perk_defense" json:"statPerkDefense"`
	StatPerkFlex    int `db:"stat_perk_flex" json:"statPerkFlex"`
	StatPerkOffense int `db:"stat_perk_offense" json:"statPerkOffense"`

	PrimaryPerk0Var1 int `db:"primary_perk0_var1" json:"primaryPerk0Var1"`
	PrimaryPerk0Var2 int `db:"primary_perk0_var2" json:"primaryPerk0Var2"`
	PrimaryPerk0Var3 int `db:"primary_perk0_var3" json:"primaryPerk0Var3"`
	PrimaryPerk1Var1 int `db:"primary_perk1_var1" json:"primaryPerk1Var1"`
	PrimaryPerk1Var2 int `db:"primary_perk1_var2" json:"primaryPerk1Var2"`
	PrimaryPerk1Var3 int `db:"primary_perk1_var3" json:"primaryPerk1Var3"`
	PrimaryPerk2Var1 int `db:"primary_perk2_var1" json:"primaryPerk2Var1"`
	PrimaryPerk2Var2 int `db:"primary_perk2_var2" json:"primaryPerk2Var2"`
	PrimaryPerk2Var3 int `db:"primary_perk2_var3" json:"primaryPerk2Var3"`
	PrimaryPerk3Var1 int `db:"primary_perk3_var1" json:"primaryPerk3Var1"`
	PrimaryPerk3Var2 int `db:"primary_perk3_var2" json:"primaryPerk3Var2"`
	PrimaryPerk3Var3 int `db:"primary_perk3_var3" json:"primaryPerk3Var3"`
	SubPerk0Var1     int `db:"sub_perk0_var1" json:"subPerk0Var1"`
	SubPerk0Var2     int `db:"sub_perk0_var2" json:"subPerk0Var2"`
	SubPerk0Var3     int `db:"sub_perk0_var3" json:"subPerk0Var3"`
	SubPerk1Var1     int `db:"sub_perk1_var1" json:"subPerk1Var1"`
	SubPerk1Var2     int `db:"sub_perk1_var2" json:"subPerk1Var2"`
	SubPerk1Var3     int `db:"sub_perk1_var3" json:"subPerk1Var3"`
}

// MatchParticipantRuneColumns lists the rune columns after the key, in table order.
func MatchParticipantRuneColumns() []string {
	columns := []string{
		"primary_style", "primary_perk0", "primary_perk1", "primary_perk2", "primary_perk3",
		"sub_style", "sub_perk0", "sub_perk1",
		"stat_perk_defense", "stat_perk_flex", "stat_perk_offense",
	}
	for _, pick := range []string{"primary_perk0", "primary_perk1", "primary_perk2", "primary_perk3", "sub_perk0", "sub_perk1"} {
		for _, value := range []string{"var1", "var2", "var3"} {
			columns = append(columns, pick+"_"+value)
		}
	}
	return columns
}

// ColumnValues returns the rune values in MatchParticipantRuneColumns order.
func (r MatchParticipantRuneDAO) ColumnValues() []interface{} {
	return []interface{}{
		r.PrimaryStyle, r.PrimaryPerk0, r.PrimaryPerk1, r.PrimaryPerk2, r.PrimaryPerk3,
		r.SubStyle, r.SubPerk0, r.SubPerk1,
		r.StatPerkDefense, r.StatPerkFlex, r.StatPerkOffense,
		r.PrimaryPerk0Var1, r.PrimaryPerk0Var2, r.PrimaryPerk0Var3,
		r.PrimaryPerk1Var1, r.PrimaryPerk1Var2, r.PrimaryPerk1Var3,
		r.PrimaryPerk2Var1, r.PrimaryPerk2Var2, r.PrimaryPerk2Var3,
		r.PrimaryPerk3Var1, r.PrimaryPerk3Var2, r.PrimaryPerk3Var3,
		r.SubPerk0Var1, r.SubPerk0Var2, r.SubPerk0Var3,
		r.SubPerk1Var1, r.SubPerk1Var2, r.SubPerk1Var3,
	}
}

// EnsureMatchParticipantRunesTable creates the table (migration 20261203_001).
func EnsureMatchParticipantRunesTable(database db.Context) error {
	definitions := make([]string, 0, len(MatchParticipantRuneColumns())+2)
	definitions = append(definitions, "match_participant_fk BIGINT UNSIGNED NOT NULL")
	for _, column := range MatchParticipantRuneColumns() {
		definitions = append(definitions, column+" INT NOT NULL")
	}
	definitions = append(definitions, "PRIMARY KEY (match_participant_fk)")
	_, err := database.Exec("CREATE TABLE IF NOT EXISTS match_participant_runes (\n\t" +
		strings.Join(definitions, ",\n\t") + "\n) ENGINE=InnoDB")
	return err
}

// RuneStyleInput is one rune tree as Riot reports it: the tree, whether it is
// the primary or secondary one, and the picks in the reported order.
type RuneStyleInput struct {
	Description string
	Style       int
	Selections  []RunePickInput
}

// RunePickInput is one picked rune and its effect values.
type RunePickInput struct {
	Perk int
	Var1 int
	Var2 int
	Var3 int
}

// NewMatchParticipantRuneDAO flattens a participant's rune trees. Picks beyond
// the tree's slots (4 primary, 2 secondary) are ignored and missing ones stay
// 0, as do trees of modes without runes.
func NewMatchParticipantRuneDAO(statDefense, statFlex, statOffense int, styles []RuneStyleInput) MatchParticipantRuneDAO {
	runes := MatchParticipantRuneDAO{StatPerkDefense: statDefense, StatPerkFlex: statFlex, StatPerkOffense: statOffense}
	for _, style := range styles {
		switch style.Description {
		case types.PerkStyleDescriptionTypePrimary:
			runes.PrimaryStyle = style.Style
			picks := []struct{ perk, var1, var2, var3 *int }{
				{&runes.PrimaryPerk0, &runes.PrimaryPerk0Var1, &runes.PrimaryPerk0Var2, &runes.PrimaryPerk0Var3},
				{&runes.PrimaryPerk1, &runes.PrimaryPerk1Var1, &runes.PrimaryPerk1Var2, &runes.PrimaryPerk1Var3},
				{&runes.PrimaryPerk2, &runes.PrimaryPerk2Var1, &runes.PrimaryPerk2Var2, &runes.PrimaryPerk2Var3},
				{&runes.PrimaryPerk3, &runes.PrimaryPerk3Var1, &runes.PrimaryPerk3Var2, &runes.PrimaryPerk3Var3},
			}
			for index := 0; index < len(picks) && index < len(style.Selections); index++ {
				pick := style.Selections[index]
				*picks[index].perk, *picks[index].var1, *picks[index].var2, *picks[index].var3 = pick.Perk, pick.Var1, pick.Var2, pick.Var3
			}
		case types.PerkStyleDescriptionTypeSub:
			runes.SubStyle = style.Style
			picks := []struct{ perk, var1, var2, var3 *int }{
				{&runes.SubPerk0, &runes.SubPerk0Var1, &runes.SubPerk0Var2, &runes.SubPerk0Var3},
				{&runes.SubPerk1, &runes.SubPerk1Var1, &runes.SubPerk1Var2, &runes.SubPerk1Var3},
			}
			for index := 0; index < len(picks) && index < len(style.Selections); index++ {
				pick := style.Selections[index]
				*picks[index].perk, *picks[index].var1, *picks[index].var2, *picks[index].var3 = pick.Perk, pick.Var1, pick.Var2, pick.Var3
			}
		}
	}
	return runes
}

var upsertMatchParticipantRunesByParticipantIdQuery = func() string {
	columns := MatchParticipantRuneColumns()
	values := make([]string, len(columns))
	updates := make([]string, len(columns))
	for index, column := range columns {
		values[index] = ":" + column
		updates[index] = fmt.Sprintf("%s = VALUES(%s)", column, column)
	}
	return `INSERT INTO match_participant_runes (match_participant_fk, ` + strings.Join(columns, ", ") + `)
		SELECT participant.match_participant_pk, ` + strings.Join(values, ", ") + `
		FROM match_participants participant
		WHERE participant.match_participant_id = :match_participant_id
			AND participant.match_participant_pk IS NOT NULL
		ON DUPLICATE KEY UPDATE ` + strings.Join(updates, ", ")
}()

// UpsertForParticipant writes the runes of the participant saved under the
// participant UUID. Its numeric key is read from match_participants in the same
// statement (the insert trigger assigns it), and saving the same participant
// again overwrites the row.
func (r *MatchParticipantRuneDAO) UpsertForParticipant(database db.Context, matchParticipantId string) error {
	arguments := struct {
		MatchParticipantRuneDAO
		MatchParticipantId string `db:"match_participant_id"`
	}{*r, matchParticipantId}
	query, args, err := sqlx.Named(upsertMatchParticipantRunesByParticipantIdQuery, arguments)
	if err != nil {
		return err
	}
	_, err = database.Exec(database.Rebind(query), args...)
	return err
}
