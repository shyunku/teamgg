package v1

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
	"team.gg-server/core"
	"team.gg-server/libs/db"
)

const testDiscordId = "123456789012345678"

func setupRsoDiscordTest(t *testing.T) {
	t.Helper()
	gin.SetMode(gin.TestMode)
	previousMemory := db.InMemoryDB
	previousClientId := core.RsoClientId
	previousClientSecret := core.RsoClientSecret
	previousCallback := core.RsoClientCallbackUri
	previousExchange := exchangeRsoAccountFunc
	previousResolve := resolveRsoSummonerFunc
	previousSave := saveDiscordIntegrationFunc
	t.Cleanup(func() {
		db.InMemoryDB = previousMemory
		core.RsoClientId = previousClientId
		core.RsoClientSecret = previousClientSecret
		core.RsoClientCallbackUri = previousCallback
		exchangeRsoAccountFunc = previousExchange
		resolveRsoSummonerFunc = previousResolve
		saveDiscordIntegrationFunc = previousSave
	})
	db.InMemoryDB = &rsoTestMemory{values: make(map[string]string)}
	core.RsoClientId = "test-client"
	core.RsoClientSecret = "test-secret"
	core.RsoClientCallbackUri = "https://example.com/v1/auth/rsoLogin"
}

func startDiscordRso(t *testing.T, body string) *httptest.ResponseRecorder {
	t.Helper()
	recorder := httptest.NewRecorder()
	context, _ := gin.CreateTestContext(recorder)
	context.Request = httptest.NewRequest(http.MethodPost, "/v1/auth/rso/discord/start", strings.NewReader(body))
	context.Request.Header.Set("Content-Type", "application/json")
	RsoDiscordStart(context)
	return recorder
}

func discordStateFromResponse(t *testing.T, recorder *httptest.ResponseRecorder) (string, string) {
	t.Helper()
	if recorder.Code != http.StatusOK {
		t.Fatalf("status: got %d, want %d (%s)", recorder.Code, http.StatusOK, recorder.Body.String())
	}
	var response struct {
		FlowId       string `json:"flowId"`
		AuthorizeUrl string `json:"authorizeUrl"`
		ExpiresIn    int    `json:"expiresIn"`
	}
	if err := json.Unmarshal(recorder.Body.Bytes(), &response); err != nil {
		t.Fatal(err)
	}
	parsed, err := url.Parse(response.AuthorizeUrl)
	if err != nil {
		t.Fatal(err)
	}
	if parsed.Host != "auth.riotgames.com" || parsed.Query().Get("prompt") != "login" {
		t.Fatalf("discord authorize URL must force Riot login: %s", response.AuthorizeUrl)
	}
	if response.ExpiresIn != 600 {
		t.Fatalf("expiresIn: got %d, want 600", response.ExpiresIn)
	}
	return parsed.Query().Get("state"), response.FlowId
}

func callRsoLogin(state string) *httptest.ResponseRecorder {
	recorder := httptest.NewRecorder()
	context, _ := gin.CreateTestContext(recorder)
	query := url.Values{"state": {state}, "code": {"riot-code"}, "iss": {"https://auth.riotgames.com"}}
	context.Request = httptest.NewRequest(http.MethodGet, "/v1/auth/rsoLogin?"+query.Encode(), nil)
	RsoLogin(context)
	return recorder
}

func readRsoFlow(t *testing.T, flowId string) rsoFlowResult {
	t.Helper()
	raw, err := db.InMemoryDB.Get(rsoFlowKeyPrefix + flowId)
	if err != nil {
		t.Fatal(err)
	}
	var flow rsoFlowResult
	if err := json.Unmarshal([]byte(raw), &flow); err != nil {
		t.Fatal(err)
	}
	return flow
}

func TestRsoDiscordStartStoresServerIssuedState(t *testing.T) {
	setupRsoDiscordTest(t)

	state, flowId := discordStateFromResponse(t, startDiscordRso(t, `{"discordId":"`+testDiscordId+`"}`))
	if strings.Contains(state, testDiscordId) {
		t.Fatal("state must not be derived from the Discord ID")
	}
	stateRaw, err := db.InMemoryDB.Get(rsoStateKeyPrefix + state)
	if err != nil {
		t.Fatal(err)
	}
	var stateValue rsoState
	if err := json.Unmarshal([]byte(stateRaw), &stateValue); err != nil {
		t.Fatal(err)
	}
	if stateValue.Mode != rsoModeDiscord || stateValue.DiscordId != testDiscordId || stateValue.FlowId != flowId || stateValue.Uid != "" {
		t.Fatalf("unexpected discord state: %+v", stateValue)
	}
	if flow := readRsoFlow(t, flowId); flow.Status != rsoFlowPending {
		t.Fatalf("flow status: got %s, want %s", flow.Status, rsoFlowPending)
	}
}

func TestRsoDiscordStartRejectsInvalidDiscordId(t *testing.T) {
	setupRsoDiscordTest(t)
	bodies := []string{
		`{}`,
		`{"discordId":""}`,
		`{"discordId":"discord|` + testDiscordId + `"}`,
		`{"discordId":"12345"}`,
		`{"discordId":"0` + testDiscordId + `"}`,
	}
	for _, body := range bodies {
		if recorder := startDiscordRso(t, body); recorder.Code != http.StatusBadRequest {
			t.Fatalf("body %s: got %d, want %d", body, recorder.Code, http.StatusBadRequest)
		}
	}
}

func TestRsoLoginLinksDiscordWithSummonerPuuidOnce(t *testing.T) {
	setupRsoDiscordTest(t)
	exchangeRsoAccountFunc = func(string) (*riotAccountResponse, error) {
		return &riotAccountResponse{Puuid: "rso-subject", GameName: "<b>Name", TagLine: "KR1"}, nil
	}
	resolveRsoSummonerFunc = func(*riotAccountResponse) string { return "summoner-puuid" }
	var saved [][2]string
	saveDiscordIntegrationFunc = func(discordId, summonerPuuid string) error {
		saved = append(saved, [2]string{discordId, summonerPuuid})
		return nil
	}

	state, flowId := discordStateFromResponse(t, startDiscordRso(t, `{"discordId":"`+testDiscordId+`"}`))
	body := callRsoLogin(state).Body.String()
	if len(saved) != 1 || saved[0] != [2]string{testDiscordId, "summoner-puuid"} {
		t.Fatalf("saved integrations: %+v", saved)
	}
	if !strings.Contains(body, "Riot 인증 완료") || strings.Contains(body, "<b>Name") || !strings.Contains(body, "&lt;b&gt;Name#KR1") {
		t.Fatalf("unexpected success page: %s", body)
	}
	flow := readRsoFlow(t, flowId)
	if flow.Status != rsoFlowComplete || flow.RiotDisplayName != "<b>Name#KR1" || flow.Login != nil {
		t.Fatalf("unexpected flow: %+v", flow)
	}

	replay := callRsoLogin(state).Body.String()
	if len(saved) != 1 || !strings.Contains(replay, "Riot 인증 실패") {
		t.Fatalf("a used state must be rejected: saved=%+v body=%s", saved, replay)
	}
}

func TestRsoLoginRejectsLegacyDiscordState(t *testing.T) {
	setupRsoDiscordTest(t)
	exchangeRsoAccountFunc = func(string) (*riotAccountResponse, error) {
		t.Fatal("legacy state must be rejected before the code exchange")
		return nil, nil
	}
	saveDiscordIntegrationFunc = func(string, string) error {
		t.Fatal("legacy state must not link")
		return nil
	}
	body := callRsoLogin("discord|" + testDiscordId).Body.String()
	if !strings.Contains(body, "Riot 인증 실패") {
		t.Fatalf("unexpected page: %s", body)
	}
}

func TestRsoLoginDoesNotLinkDiscordWithoutLolSummoner(t *testing.T) {
	setupRsoDiscordTest(t)
	exchangeRsoAccountFunc = func(string) (*riotAccountResponse, error) {
		return &riotAccountResponse{Puuid: "rso-subject", GameName: "Name", TagLine: "NA1"}, nil
	}
	resolveRsoSummonerFunc = func(*riotAccountResponse) string { return "" }
	saveDiscordIntegrationFunc = func(string, string) error {
		t.Fatal("an unresolved summoner must not link")
		return nil
	}

	state, flowId := discordStateFromResponse(t, startDiscordRso(t, `{"discordId":"`+testDiscordId+`"}`))
	body := callRsoLogin(state).Body.String()
	if !strings.Contains(body, "Riot 인증 실패") {
		t.Fatalf("unexpected page: %s", body)
	}
	if flow := readRsoFlow(t, flowId); flow.Status != rsoFlowError {
		t.Fatalf("flow status: got %s, want %s", flow.Status, rsoFlowError)
	}
}
