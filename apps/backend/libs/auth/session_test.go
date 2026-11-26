package auth

import (
	"errors"
	"sync"
	"testing"
	"time"

	"github.com/golang-jwt/jwt"
	"team.gg-server/libs/crypto"
	"team.gg-server/libs/db"
)

// memory is an in-process stand-in for Redis (values and lists, no expiry).
type memory struct {
	mutex  sync.Mutex
	values map[string]string
	lists  map[string][]string
}

func newMemory() *memory {
	return &memory{values: map[string]string{}, lists: map[string][]string{}}
}

func (m *memory) Set(key, value string) error { return m.SetExp(key, value, 0) }
func (m *memory) SetExp(key, value string, _ time.Duration) error {
	m.mutex.Lock()
	defer m.mutex.Unlock()
	m.values[key] = value
	return nil
}
func (m *memory) Get(key string) (string, error) {
	m.mutex.Lock()
	defer m.mutex.Unlock()
	value, ok := m.values[key]
	if !ok {
		return "", db.ErrValueNotFound
	}
	return value, nil
}
func (m *memory) Del(key string) error {
	m.mutex.Lock()
	defer m.mutex.Unlock()
	delete(m.values, key)
	delete(m.lists, key)
	return nil
}
func (m *memory) LPush(key, value string) error {
	m.mutex.Lock()
	defer m.mutex.Unlock()
	m.lists[key] = append([]string{value}, m.lists[key]...)
	return nil
}
func (m *memory) LPushExp(key, value string, _ time.Duration) error { return m.LPush(key, value) }
func (m *memory) LRange(key string, start, stop int64) ([]string, error) {
	m.mutex.Lock()
	defer m.mutex.Unlock()
	list := m.lists[key]
	if stop < 0 || stop >= int64(len(list)) {
		stop = int64(len(list)) - 1
	}
	if start > stop {
		return []string{}, nil
	}
	return append([]string{}, list[start:stop+1]...), nil
}
func (m *memory) RPush(key, value string) error {
	m.mutex.Lock()
	defer m.mutex.Unlock()
	m.lists[key] = append(m.lists[key], value)
	return nil
}
func (m *memory) RPushExp(key, value string, _ time.Duration) error { return m.RPush(key, value) }
func (m *memory) LLen(key string) (int64, error) {
	m.mutex.Lock()
	defer m.mutex.Unlock()
	return int64(len(m.lists[key])), nil
}
func (m *memory) LRem(key string, _ int64, value string) error {
	m.mutex.Lock()
	defer m.mutex.Unlock()
	kept := m.lists[key][:0]
	for _, item := range m.lists[key] {
		if item != value {
			kept = append(kept, item)
		}
	}
	m.lists[key] = kept
	return nil
}
func (m *memory) Expire(string, time.Duration) error { return nil }

func setupSessions(t *testing.T) *memory {
	t.Helper()
	t.Setenv("JWT_ACCESS_EXPIRE", "1h")
	t.Setenv("JWT_REFRESH_EXPIRE", "7d")
	t.Setenv("JWT_REFRESH_SECRET", "refresh-secret")
	previousMemory, previousAccess, previousRefresh := db.InMemoryDB, crypto.JwtAccessSecretKey, crypto.JwtRefreshSecretKey
	t.Cleanup(func() {
		db.InMemoryDB, crypto.JwtAccessSecretKey, crypto.JwtRefreshSecretKey = previousMemory, previousAccess, previousRefresh
	})
	crypto.JwtAccessSecretKey = "access-secret"
	crypto.JwtRefreshSecretKey = "refresh-secret"
	store := newMemory()
	db.InMemoryDB = store
	return store
}

func TestSessionsOfOneUserRefreshIndependently(t *testing.T) {
	setupSessions(t)
	web, err := StartSession("user-1", "web")
	if err != nil {
		t.Fatal(err)
	}
	desktop, err := StartSession("user-1", "desktop")
	if err != nil {
		t.Fatal(err)
	}

	// Refreshing (rotating) the web session twice must not touch the desktop session.
	next, uid, err := RefreshSession(web.RefreshToken.Token, "web")
	if err != nil || uid != "user-1" {
		t.Fatalf("web refresh: uid=%q err=%v", uid, err)
	}
	if _, _, err := RefreshSession(next.RefreshToken.Token, "web"); err != nil {
		t.Fatalf("second web refresh: %v", err)
	}
	if _, _, err := RefreshSession(desktop.RefreshToken.Token, "desktop"); err != nil {
		t.Fatalf("desktop refresh after web refreshes: %v", err)
	}
}

func TestRefreshRotatesTheToken(t *testing.T) {
	setupSessions(t)
	first, _ := StartSession("user-1", "desktop")
	second, _, err := RefreshSession(first.RefreshToken.Token, "desktop")
	if err != nil {
		t.Fatal(err)
	}
	if second.RefreshToken.Token == first.RefreshToken.Token {
		t.Fatal("refresh returned the same refresh token")
	}
	if _, _, err := RefreshSession(first.RefreshToken.Token, "desktop"); !errors.Is(err, ErrSessionInvalid) {
		t.Fatalf("old refresh token: want ErrSessionInvalid, got %v", err)
	}
	claims, err := ParseToken(second.AccessToken.Token, crypto.JwtAccessSecretKey)
	if err != nil || claims.Uid != "user-1" || claims.Sid == "" {
		t.Fatalf("access token claims %+v err=%v", claims, err)
	}
}

func TestRefreshRejectsForeignAndAccessTokens(t *testing.T) {
	setupSessions(t)
	session, _ := StartSession("user-1", "web")
	forged := jwt.NewWithClaims(jwt.SigningMethodHS256, jwt.MapClaims{"uid": "user-1", "exp": time.Now().Add(time.Hour).Unix()})
	forgedToken, _ := forged.SignedString([]byte("other-secret"))
	for name, token := range map[string]string{"forged": forgedToken, "access token": session.AccessToken.Token, "garbage": "x.y.z"} {
		if _, _, err := RefreshSession(token, "web"); !errors.Is(err, ErrSessionInvalid) {
			t.Fatalf("%s: want ErrSessionInvalid, got %v", name, err)
		}
	}
}

func TestLegacyRefreshTokenMovesIntoASessionOnce(t *testing.T) {
	store := setupSessions(t)
	legacy, err := CreateAuthToken("user-1", "")
	if err != nil {
		t.Fatal(err)
	}
	if err := SaveRefreshToken("user-1", legacy.RefreshToken); err != nil {
		t.Fatal(err)
	}

	migrated, uid, err := RefreshSession(legacy.RefreshToken.Token, "web")
	if err != nil || uid != "user-1" {
		t.Fatalf("legacy refresh: uid=%q err=%v", uid, err)
	}
	if claims, _ := ParseToken(migrated.RefreshToken.Token, "refresh-secret"); claims.Sid == "" {
		t.Fatal("migrated refresh token has no session id")
	}
	if _, ok := store.values["user-1"]; ok {
		t.Fatal("legacy per-user refresh token was not removed")
	}
	if _, _, err := RefreshSession(legacy.RefreshToken.Token, "web"); !errors.Is(err, ErrSessionInvalid) {
		t.Fatalf("legacy token reuse: want ErrSessionInvalid, got %v", err)
	}
	if _, _, err := RefreshSession(migrated.RefreshToken.Token, "web"); err != nil {
		t.Fatalf("migrated session refresh: %v", err)
	}
}

func TestRevokeSessionEndsOnlyThatSession(t *testing.T) {
	setupSessions(t)
	web, _ := StartSession("user-1", "web")
	desktop, _ := StartSession("user-1", "desktop")
	claims, _ := ParseToken(web.AccessToken.Token, crypto.JwtAccessSecretKey)
	if err := RevokeSession(claims); err != nil {
		t.Fatal(err)
	}
	if SessionActive(claims) {
		t.Fatal("revoked session is still active")
	}
	if _, _, err := RefreshSession(web.RefreshToken.Token, "web"); !errors.Is(err, ErrSessionInvalid) {
		t.Fatalf("revoked session refresh: want ErrSessionInvalid, got %v", err)
	}
	if _, _, err := RefreshSession(desktop.RefreshToken.Token, "desktop"); err != nil {
		t.Fatalf("other session refresh: %v", err)
	}
}

func TestRevokeAllSessionsIncludesTheLegacyToken(t *testing.T) {
	setupSessions(t)
	web, _ := StartSession("user-1", "web")
	other, _ := StartSession("user-2", "web")
	legacy, _ := CreateAuthToken("user-1", "")
	_ = SaveRefreshToken("user-1", legacy.RefreshToken)

	if err := RevokeAllSessions("user-1"); err != nil {
		t.Fatal(err)
	}
	if _, _, err := RefreshSession(web.RefreshToken.Token, "web"); !errors.Is(err, ErrSessionInvalid) {
		t.Fatalf("session after revoke-all: want ErrSessionInvalid, got %v", err)
	}
	if _, _, err := RefreshSession(legacy.RefreshToken.Token, "web"); !errors.Is(err, ErrSessionInvalid) {
		t.Fatalf("legacy token after revoke-all: want ErrSessionInvalid, got %v", err)
	}
	if _, _, err := RefreshSession(other.RefreshToken.Token, "web"); err != nil {
		t.Fatalf("another user's session: %v", err)
	}
}

func TestOldestSessionEndsBeyondTheLimit(t *testing.T) {
	setupSessions(t)
	first, _ := StartSession("user-1", "web")
	for i := 0; i < MaxSessionsPerUser; i++ {
		if _, err := StartSession("user-1", "mobile"); err != nil {
			t.Fatal(err)
		}
	}
	if _, _, err := RefreshSession(first.RefreshToken.Token, "web"); !errors.Is(err, ErrSessionInvalid) {
		t.Fatalf("oldest session beyond the limit: want ErrSessionInvalid, got %v", err)
	}
	sids, _ := db.InMemoryDB.LRange(sessionListKey("user-1"), 0, -1)
	if len(sids) != MaxSessionsPerUser {
		t.Fatalf("tracked sessions = %d, want %d", len(sids), MaxSessionsPerUser)
	}
}

func TestExpiredAccessTokenKeepsItsSessionClaims(t *testing.T) {
	setupSessions(t)
	session, _ := StartSession("user-1", "web")
	valid, _ := ParseToken(session.AccessToken.Token, crypto.JwtAccessSecretKey)
	expired := jwt.NewWithClaims(jwt.SigningMethodHS256, jwt.MapClaims{"uid": "user-1", "sid": valid.Sid, "exp": time.Now().Add(-time.Minute).Unix()})
	expiredToken, _ := expired.SignedString([]byte(crypto.JwtAccessSecretKey))

	claims, err := ParseToken(expiredToken, crypto.JwtAccessSecretKey)
	if !IsTokenExpired(err) || claims.Sid != valid.Sid {
		t.Fatalf("expired token: claims=%+v err=%v", claims, err)
	}
	if !SessionActive(claims) {
		t.Fatal("session of an expired access token should still be active")
	}
}

func TestNormalizeClient(t *testing.T) {
	for raw, want := range map[string]string{"desktop": "desktop", " Mobile ": "mobile", "": "web", "web": "web", "tv": "web"} {
		if got := NormalizeClient(raw); got != want {
			t.Fatalf("NormalizeClient(%q) = %q, want %q", raw, got, want)
		}
	}
}
