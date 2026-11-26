package models

import (
	"database/sql"
	"team.gg-server/libs/db"
)

type MatchParticipantPerkStyleDAO struct {
	MatchParticipantId string        `db:"match_participant_id" json:"matchParticipantId"`
	MatchParticipantFk sql.NullInt64 `db:"match_participant_fk" json:"-"`

	StyleId     string `db:"style_id" json:"styleId"`
	Description string `db:"description" json:"description"`
	Style       int    `db:"style" json:"style"`
}

func (m *MatchParticipantPerkStyleDAO) Insert(db db.Context) error {
	if _, err := db.Exec(`
		INSERT INTO match_participant_perk_styles
		    (match_participant_id, style_id, description, style) 
		VALUES (?, ?, ?, ?)`,
		m.MatchParticipantId, m.StyleId, m.Description, m.Style,
	); err != nil {
		return err
	}
	return nil
}

// MatchParticipantPerkSelectionRow is one rune a participant picked, with the
// rune tree (style) it belongs to. Perk is NULL for a tree without saved picks.
type MatchParticipantPerkSelectionRow struct {
	Description string        `db:"description"`
	Style       int           `db:"style"`
	Perk        sql.NullInt64 `db:"perk"`
}

// GetMatchParticipantPerkSelections returns the participant's rune trees and picked runes in one query.
func GetMatchParticipantPerkSelections(db db.Context, matchParticipantId string) ([]MatchParticipantPerkSelectionRow, error) {
	var rows []MatchParticipantPerkSelectionRow
	if err := db.Select(&rows, `
		SELECT style.description, style.style, selection.perk
		FROM match_participant_perk_styles style
		LEFT JOIN match_participant_perk_style_selections selection
			ON selection.style_id = style.style_id
		WHERE style.match_participant_id = ?
	`, matchParticipantId); err != nil {
		return nil, err
	}
	return rows, nil
}

func GetMatchParticipantPerkStyleDAOs(db db.Context, matchParticipantId string) ([]*MatchParticipantPerkStyleDAO, error) {
	var matchParticipantPerkStyles []*MatchParticipantPerkStyleDAO
	if err := db.Select(&matchParticipantPerkStyles, `
		SELECT * FROM match_participant_perk_styles WHERE match_participant_id = ?
	`, matchParticipantId); err != nil {
		return nil, err
	}
	return matchParticipantPerkStyles, nil
}
