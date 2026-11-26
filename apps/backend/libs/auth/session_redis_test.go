package auth

import (
	"errors"
	"os"
	"testing"

	"github.com/google/uuid"
	"team.gg-server/libs/crypto"
	"team.gg-server/libs/db"
)

// TestSessionsOnRedis runs the session flow against a real Redis. It is skipped
// unless TEAMGG_TEST_REDIS_ADDR points at a disposable Redis (it writes keys there).
func TestSessionsOnRedis(t *testing.T) {
	address := os.Getenv("TEAMGG_TEST_REDIS_ADDR")
	if address == "" {
		t.Skip("TEAMGG_TEST_REDIS_ADDR is not set")
	}
	t.Setenv("REDIS_ADDR", address)
	t.Setenv("JWT_ACCESS_EXPIRE", "1h")
	t.Setenv("JWT_REFRESH_EXPIRE", "7d")
	t.Setenv("JWT_REFRESH_SECRET", "refresh-secret")
	previousMemory, previousAccess := db.InMemoryDB, crypto.JwtAccessSecretKey
	t.Cleanup(func() { db.InMemoryDB, crypto.JwtAccessSecretKey = previousMemory, previousAccess })
	crypto.JwtAccessSecretKey = "access-secret"
	db.InMemoryDB = db.NewRedis()

	uid := "redis-test-" + uuid.NewString()
	t.Cleanup(func() { _ = RevokeAllSessions(uid) })

	legacy, err := CreateAuthToken(uid, "")
	if err != nil {
		t.Fatal(err)
	}
	if err := SaveRefreshToken(uid, legacy.RefreshToken); err != nil {
		t.Fatal(err)
	}
	migrated, _, err := RefreshSession(legacy.RefreshToken.Token, ClientWeb)
	if err != nil {
		t.Fatalf("legacy refresh: %v", err)
	}
	desktop, err := StartSession(uid, ClientDesktop)
	if err != nil {
		t.Fatal(err)
	}
	if _, _, err := RefreshSession(migrated.RefreshToken.Token, ClientWeb); err != nil {
		t.Fatalf("web refresh: %v", err)
	}
	nextDesktop, _, err := RefreshSession(desktop.RefreshToken.Token, ClientDesktop)
	if err != nil {
		t.Fatalf("desktop refresh after web refresh: %v", err)
	}
	sids, err := db.InMemoryDB.LRange(sessionListKey(uid), 0, -1)
	if err != nil || len(sids) != 2 {
		t.Fatalf("session list %v err=%v", sids, err)
	}

	desktopClaims, _ := ParseToken(nextDesktop.AccessToken.Token, crypto.JwtAccessSecretKey)
	if err := RevokeSession(desktopClaims); err != nil {
		t.Fatal(err)
	}
	if _, _, err := RefreshSession(nextDesktop.RefreshToken.Token, ClientDesktop); !errors.Is(err, ErrSessionInvalid) {
		t.Fatalf("revoked desktop session: want ErrSessionInvalid, got %v", err)
	}
	if err := RevokeAllSessions(uid); err != nil {
		t.Fatal(err)
	}
	if sids, _ := db.InMemoryDB.LRange(sessionListKey(uid), 0, -1); len(sids) != 0 {
		t.Fatalf("sessions left after revoke-all: %v", sids)
	}
}
