package models

import (
	"reflect"
	"strings"
	"testing"

	"team.gg-server/types"
)

func TestMatchParticipantRuneColumnsMatchTheStruct(t *testing.T) {
	tagged := make(map[string]bool)
	daoType := reflect.TypeOf(MatchParticipantRuneDAO{})
	for index := 0; index < daoType.NumField(); index++ {
		tagged[daoType.Field(index).Tag.Get("db")] = true
	}
	columns := MatchParticipantRuneColumns()
	if len(columns) != 29 || len(tagged) != len(columns)+1 || !tagged["match_participant_fk"] {
		t.Fatalf("columns=%d tagged fields=%d", len(columns), len(tagged))
	}
	for _, column := range columns {
		if !tagged[column] {
			t.Fatalf("column %s has no struct field", column)
		}
	}
	if !strings.Contains(upsertMatchParticipantRunesByParticipantIdQuery, "sub_perk1_var3 = VALUES(sub_perk1_var3)") {
		t.Fatal("the upsert does not update every column")
	}
}

func TestMatchParticipantRuneColumnValuesFollowTheColumns(t *testing.T) {
	// Give every field a distinct value and check each column gets its own field's value.
	var runes MatchParticipantRuneDAO
	value := reflect.ValueOf(&runes).Elem()
	byColumn := make(map[string]int)
	for index := 0; index < value.NumField(); index++ {
		value.Field(index).SetInt(int64(index + 1))
		byColumn[value.Type().Field(index).Tag.Get("db")] = index + 1
	}
	values := runes.ColumnValues()
	columns := MatchParticipantRuneColumns()
	if len(values) != len(columns) {
		t.Fatalf("values=%d columns=%d", len(values), len(columns))
	}
	for index, column := range columns {
		if values[index] != byColumn[column] {
			t.Fatalf("column %s got %v, want %d", column, values[index], byColumn[column])
		}
	}
}

func TestNewMatchParticipantRuneDAOKeepsTheReportedOrder(t *testing.T) {
	runes := NewMatchParticipantRuneDAO(5001, 5008, 5005, []RuneStyleInput{
		{Description: types.PerkStyleDescriptionTypeSub, Style: 8400, Selections: []RunePickInput{
			{Perk: 8444, Var1: 100}, {Perk: 8451, Var1: 200, Var3: 3},
		}},
		{Description: types.PerkStyleDescriptionTypePrimary, Style: 8000, Selections: []RunePickInput{
			{Perk: 8010, Var1: -2147483648, Var2: 7}, {Perk: 9111, Var1: 1}, {Perk: 9104, Var2: 2}, {Perk: 8299, Var3: 4},
			{Perk: 9999}, // more picks than slots: ignored
		}},
	})
	want := MatchParticipantRuneDAO{
		PrimaryStyle: 8000, PrimaryPerk0: 8010, PrimaryPerk1: 9111, PrimaryPerk2: 9104, PrimaryPerk3: 8299,
		SubStyle: 8400, SubPerk0: 8444, SubPerk1: 8451,
		StatPerkDefense: 5001, StatPerkFlex: 5008, StatPerkOffense: 5005,
		PrimaryPerk0Var1: -2147483648, PrimaryPerk0Var2: 7, PrimaryPerk1Var1: 1, PrimaryPerk2Var2: 2, PrimaryPerk3Var3: 4,
		SubPerk0Var1: 100, SubPerk1Var1: 200, SubPerk1Var3: 3,
	}
	if runes != want {
		t.Fatalf("got  %+v\nwant %+v", runes, want)
	}
}

func TestNewMatchParticipantRuneDAOKeepsZerosWithoutRunes(t *testing.T) {
	runes := NewMatchParticipantRuneDAO(0, 0, 0, []RuneStyleInput{
		{Description: types.PerkStyleDescriptionTypePrimary, Selections: []RunePickInput{{}, {}, {}, {}}},
		{Description: types.PerkStyleDescriptionTypeSub, Selections: []RunePickInput{{}}},
		{Description: "unknownStyle", Style: 9000, Selections: []RunePickInput{{Perk: 1}}},
	})
	if runes != (MatchParticipantRuneDAO{}) {
		t.Fatalf("expected all zero, got %+v", runes)
	}
}
