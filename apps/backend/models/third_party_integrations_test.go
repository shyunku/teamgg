package models

import (
	"database/sql"
	"strings"
	"testing"
)

type recordingContext struct {
	queries []string
	args    [][]interface{}
}

func (r *recordingContext) Exec(query string, args ...interface{}) (sql.Result, error) {
	r.queries = append(r.queries, strings.Join(strings.Fields(query), " "))
	r.args = append(r.args, args)
	return nil, nil
}
func (r *recordingContext) Get(interface{}, string, ...interface{}) error    { return nil }
func (r *recordingContext) Select(interface{}, string, ...interface{}) error { return nil }
func (r *recordingContext) Rebind(query string) string                       { return query }

func TestLinkThirdPartyIntegrationReplacesPreviousOwnerOfRiotAccount(t *testing.T) {
	recorder := &recordingContext{}
	if err := LinkThirdPartyIntegrationDAO(recorder, "discord", "123456789012345678", "summoner-puuid"); err != nil {
		t.Fatal(err)
	}
	if len(recorder.queries) != 2 {
		t.Fatalf("queries: %+v", recorder.queries)
	}
	if recorder.queries[0] != "DELETE FROM third_party_integrations WHERE platform = ? AND puuid = ?" {
		t.Fatalf("first query: %s", recorder.queries[0])
	}
	if recorder.args[0][0] != "discord" || recorder.args[0][1] != "summoner-puuid" {
		t.Fatalf("delete args: %+v", recorder.args[0])
	}
	if !strings.HasPrefix(recorder.queries[1], "INSERT INTO third_party_integrations") {
		t.Fatalf("second query: %s", recorder.queries[1])
	}
	if recorder.args[1][0] != "summoner-puuid" || recorder.args[1][1] != "discord" || recorder.args[1][2] != "123456789012345678" {
		t.Fatalf("insert args: %+v", recorder.args[1])
	}
}
