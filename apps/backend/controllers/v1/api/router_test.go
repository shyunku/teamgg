package api

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"team.gg-server/models"
)

func TestLineValueRanges(t *testing.T) {
	cases := []struct {
		kind   lineValueKind
		values []int
		valid  bool
	}{
		{lineFlavor, []int{-1, 0, 1, 2, 0}, true},
		{lineFlavor, []int{0, 0, 0, 0, 3}, false},
		{lineFlavor, []int{-2, 0, 0, 0, 0}, false},
		{lineFlavor, []int{0, 0, 0, 0}, false},
		{lineMastery, []int{0, 1, 2, 3, 5}, true},
		{lineMastery, []int{-1, 0, 0, 0, 0}, false},
		{lineMastery, []int{0, 0, 0, 0, 6}, false},
		{lineMastery, []int{0, 0, 0, 0, 0, 0}, false},
		{lineMastery, nil, false},
	}
	for _, tc := range cases {
		if got := tc.kind.validValues(tc.values); got != tc.valid {
			t.Fatalf("kind %d values %v: got %v, want %v", tc.kind, tc.values, got, tc.valid)
		}
	}
}

func TestLineValuesApplyOnlyTheirKind(t *testing.T) {
	candidate := models.CustomGameCandidateDAO{FlavorTop: 2, FlavorSupport: -1, MasteryTop: 4}
	lineMastery.applyToCandidate(&candidate, []int{1, 2, 3, 4, 5})
	if candidate.MasteryTop != 1 || candidate.MasteryJungle != 2 || candidate.MasteryMid != 3 || candidate.MasteryAdc != 4 || candidate.MasterySupport != 5 {
		t.Fatalf("mastery not applied in line order: %+v", candidate)
	}
	if candidate.FlavorTop != 2 || candidate.FlavorSupport != -1 {
		t.Fatalf("mastery update changed flavor: %+v", candidate)
	}

	lineFlavor.applyToCandidate(&candidate, []int{-1, 0, 1, 2, 0})
	if candidate.FlavorTop != -1 || candidate.FlavorJungle != 0 || candidate.FlavorMid != 1 || candidate.FlavorAdc != 2 || candidate.FlavorSupport != 0 {
		t.Fatalf("flavor not applied in line order: %+v", candidate)
	}
	if candidate.MasteryTop != 1 || candidate.MasterySupport != 5 {
		t.Fatalf("flavor update changed mastery: %+v", candidate)
	}
}

func TestDefaultPreferenceKeepsTheOtherKind(t *testing.T) {
	now := time.Date(2026, 11, 20, 15, 40, 0, 0, time.UTC)
	existing := &models.RiotCustomGamePreferenceDAO{Puuid: "puuid", FlavorTop: 2, FlavorMid: -1, MasteryAdc: 3}

	mastery := lineMastery.defaultPreference(existing, "puuid", []int{5, 4, 3, 2, 1}, now)
	if mastery.MasteryTop != 5 || mastery.MasterySupport != 1 || mastery.FlavorTop != 2 || mastery.FlavorMid != -1 || !mastery.UpdatedAt.Equal(now) {
		t.Fatalf("mastery default: %+v", mastery)
	}
	if existing.MasteryTop != 0 {
		t.Fatal("existing preference must not be modified in place")
	}

	created := lineFlavor.defaultPreference(nil, "new-puuid", []int{1, 1, 1, 1, 1}, now)
	if created.Puuid != "new-puuid" || created.FlavorAdc != 1 || created.MasteryAdc != 0 {
		t.Fatalf("new flavor default: %+v", created)
	}
}

func TestBotLineHandlersRejectInvalidValuesBeforeDatabaseAccess(t *testing.T) {
	gin.SetMode(gin.TestMode)
	cases := []struct {
		name    string
		handler gin.HandlerFunc
		body    string
	}{
		{"favor too few", setSummonerLineFavor, `{"userId":"123456789012345678","strengths":[0,0,0,0]}`},
		{"favor out of range", setSummonerLineFavor, `{"userId":"123456789012345678","strengths":[0,0,0,0,3]}`},
		{"mastery missing", setSummonerLineMastery, `{"userId":"123456789012345678"}`},
		{"mastery out of range", setSummonerLineMastery, `{"userId":"123456789012345678","masteries":[0,0,0,0,6]}`},
		{"mastery negative", setSummonerLineMastery, `{"userId":"123456789012345678","masteries":[-1,0,0,0,0]}`},
		{"mastery without user", setSummonerLineMastery, `{"masteries":[0,0,0,0,0]}`},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			recorder := httptest.NewRecorder()
			context, _ := gin.CreateTestContext(recorder)
			context.Request = httptest.NewRequest(http.MethodPost, "/", strings.NewReader(tc.body))
			context.Request.Header.Set("Content-Type", "application/json")
			tc.handler(context)
			if recorder.Code != http.StatusBadRequest {
				t.Fatalf("status: got %d, want %d", recorder.Code, http.StatusBadRequest)
			}
		})
	}
}

func TestSummonerLinesAccountUsesDefaultsInLineOrder(t *testing.T) {
	preference := &models.RiotCustomGamePreferenceDAO{
		FlavorTop: -1, FlavorJungle: 0, FlavorMid: 1, FlavorAdc: 2, FlavorSupport: 0,
		MasteryTop: 5, MasteryJungle: 4, MasteryMid: 3, MasteryAdc: 2, MasterySupport: 1,
	}
	account := summonerLinesAccount("puuid", "Name#KR1", preference)
	want := SummonerLinesAccountDto{Puuid: "puuid", RiotId: "Name#KR1", Favors: []int{-1, 0, 1, 2, 0}, Masteries: []int{5, 4, 3, 2, 1}}
	if fmt.Sprint(account) != fmt.Sprint(want) {
		t.Fatalf("got %+v, want %+v", account, want)
	}

	neutral := summonerLinesAccount("puuid", "", nil)
	if fmt.Sprint(neutral.Favors) != "[0 0 0 0 0]" || fmt.Sprint(neutral.Masteries) != "[0 0 0 0 0]" {
		t.Fatalf("account without a saved default must be neutral: %+v", neutral)
	}
}

func TestGetSummonerLinesRequiresUserId(t *testing.T) {
	gin.SetMode(gin.TestMode)
	recorder := httptest.NewRecorder()
	context, _ := gin.CreateTestContext(recorder)
	context.Request = httptest.NewRequest(http.MethodGet, "/v1/api/summonerLines", nil)
	getSummonerLines(context)
	if recorder.Code != http.StatusBadRequest {
		t.Fatalf("status: got %d, want %d", recorder.Code, http.StatusBadRequest)
	}
}
