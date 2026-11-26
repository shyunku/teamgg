package v1

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"testing"

	"github.com/gin-gonic/gin"
	"team.gg-server/core"
	"team.gg-server/libs/auth"
	"team.gg-server/libs/crypto"
	"team.gg-server/libs/db"
)

func setupSessionTest(t *testing.T) {
	t.Helper()
	gin.SetMode(gin.TestMode)
	t.Setenv("JWT_ACCESS_EXPIRE", "1h")
	t.Setenv("JWT_REFRESH_EXPIRE", "7d")
	t.Setenv("JWT_REFRESH_SECRET", "refresh-secret")
	previousMemory, previousAccess, previousRefresh := db.InMemoryDB, crypto.JwtAccessSecretKey, crypto.JwtRefreshSecretKey
	t.Cleanup(func() {
		db.InMemoryDB, crypto.JwtAccessSecretKey, crypto.JwtRefreshSecretKey = previousMemory, previousAccess, previousRefresh
	})
	crypto.JwtAccessSecretKey = "access-secret"
	crypto.JwtRefreshSecretKey = "refresh-secret"
	db.InMemoryDB = &rsoTestMemory{values: make(map[string]string), lists: make(map[string][]string)}
}

func postJSON(handler gin.HandlerFunc, path string, body any, headers map[string]string) *httptest.ResponseRecorder {
	raw, _ := json.Marshal(body)
	recorder := httptest.NewRecorder()
	context, _ := gin.CreateTestContext(recorder)
	context.Request = httptest.NewRequest(http.MethodPost, path, bytes.NewReader(raw))
	context.Request.Header.Set("Content-Type", "application/json")
	for key, value := range headers {
		context.Request.Header.Set(key, value)
	}
	handler(context)
	return recorder
}

func TestRefreshKeepsOtherClientsSignedIn(t *testing.T) {
	setupSessionTest(t)
	web, _ := auth.StartSession("user-1", auth.ClientWeb)
	desktop, _ := auth.StartSession("user-1", auth.ClientDesktop)

	response := postJSON(Refresh, "/v1/auth/refresh", map[string]string{"refreshToken": web.RefreshToken.Token}, nil)
	if response.Code != http.StatusOK {
		t.Fatalf("web refresh status = %d", response.Code)
	}
	var tokens struct {
		AccessToken  string `json:"accessToken"`
		RefreshToken string `json:"refreshToken"`
	}
	if err := json.Unmarshal(response.Body.Bytes(), &tokens); err != nil || tokens.AccessToken == "" || tokens.RefreshToken == "" {
		t.Fatalf("refresh response %s err=%v", response.Body.String(), err)
	}

	desktopResponse := postJSON(Refresh, "/v1/auth/refresh", map[string]string{"refreshToken": desktop.RefreshToken.Token}, map[string]string{auth.ClientHeader: "desktop"})
	if desktopResponse.Code != http.StatusOK {
		t.Fatalf("desktop refresh after web refresh status = %d", desktopResponse.Code)
	}
	reused := postJSON(Refresh, "/v1/auth/refresh", map[string]string{"refreshToken": web.RefreshToken.Token}, nil)
	if reused.Code != http.StatusUnauthorized {
		t.Fatalf("reused web refresh token status = %d, want 401", reused.Code)
	}
}

func TestLogoutEndsOnlyTheCallersSession(t *testing.T) {
	setupSessionTest(t)
	web, _ := auth.StartSession("user-1", auth.ClientWeb)
	desktop, _ := auth.StartSession("user-1", auth.ClientDesktop)

	// The web client logs out with its access token; the desktop client with its refresh token.
	if response := postJSON(Logout, "/v1/auth/logout", nil, map[string]string{"Authorization": "Bearer " + web.AccessToken.Token}); response.Code != http.StatusOK {
		t.Fatalf("logout status = %d", response.Code)
	}
	if response := postJSON(Refresh, "/v1/auth/refresh", map[string]string{"refreshToken": web.RefreshToken.Token}, nil); response.Code != http.StatusUnauthorized {
		t.Fatalf("logged out web session refresh status = %d, want 401", response.Code)
	}
	if response := postJSON(Refresh, "/v1/auth/refresh", map[string]string{"refreshToken": desktop.RefreshToken.Token}, nil); response.Code != http.StatusOK {
		t.Fatalf("desktop session refresh after web logout status = %d", response.Code)
	}

	other, _ := auth.StartSession("user-1", auth.ClientMobile)
	if response := postJSON(Logout, "/v1/auth/logout", map[string]string{"refreshToken": other.RefreshToken.Token}, nil); response.Code != http.StatusOK {
		t.Fatalf("logout with refresh token status = %d", response.Code)
	}
	if response := postJSON(Refresh, "/v1/auth/refresh", map[string]string{"refreshToken": other.RefreshToken.Token}, nil); response.Code != http.StatusUnauthorized {
		t.Fatalf("logged out mobile session refresh status = %d, want 401", response.Code)
	}
}

func TestRsoStartRemembersTheClient(t *testing.T) {
	setupSessionTest(t)
	previousClientId, previousClientSecret, previousCallback := core.RsoClientId, core.RsoClientSecret, core.RsoClientCallbackUri
	t.Cleanup(func() {
		core.RsoClientId, core.RsoClientSecret, core.RsoClientCallbackUri = previousClientId, previousClientSecret, previousCallback
	})
	core.RsoClientId, core.RsoClientSecret, core.RsoClientCallbackUri = "test-client", "test-secret", "https://example.com/v1/auth/rsoLogin"

	response := postJSON(RsoStart, "/v1/auth/rso/start", nil, map[string]string{auth.ClientHeader: "desktop"})
	if response.Code != http.StatusOK {
		t.Fatalf("status = %d", response.Code)
	}
	var started struct {
		AuthorizeUrl string `json:"authorizeUrl"`
	}
	_ = json.Unmarshal(response.Body.Bytes(), &started)
	parsed, _ := url.Parse(started.AuthorizeUrl)
	raw, err := db.InMemoryDB.Get(rsoStateKeyPrefix + parsed.Query().Get("state"))
	if err != nil {
		t.Fatal(err)
	}
	var state rsoState
	if err := json.Unmarshal([]byte(raw), &state); err != nil || state.Client != auth.ClientDesktop {
		t.Fatalf("stored state %s err=%v", raw, err)
	}
}
