package auth

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"os"
	"strings"
	"time"

	"github.com/google/uuid"
	"team.gg-server/libs/db"
)

// Login sessions. Every login (a web browser, the desktop app, a mobile app)
// gets its own session id, and that session's refresh token is stored on its
// own, so refreshing or logging out on one client never signs out another.
//
//	auth:session:{uid}:{sid} -> sessionRecord (expires with the refresh token)
//	auth:sessions:{uid}      -> list of the user's session ids, oldest first

const (
	ClientWeb     = "web"
	ClientDesktop = "desktop"
	ClientMobile  = "mobile"

	// ClientHeader names the client kind on login, RSO start and refresh requests.
	// Requests without it count as web.
	ClientHeader = "X-Teamgg-Client"

	// MaxSessionsPerUser caps live sessions per user; a new login ends the oldest.
	MaxSessionsPerUser = 20

	sessionKeyPrefix  = "auth:session:"
	sessionListPrefix = "auth:sessions:"
)

var (
	// ErrSessionInvalid means the refresh token is not the current token of a live session.
	ErrSessionInvalid = errors.New("login session is invalid or expired")
)

type sessionRecord struct {
	Client      string `json:"client"`
	TokenHash   string `json:"tokenHash"`
	CreatedAt   int64  `json:"createdAt"`
	RefreshedAt int64  `json:"refreshedAt"`
}

// NormalizeClient maps a client header value to a known client kind.
func NormalizeClient(raw string) string {
	switch strings.ToLower(strings.TrimSpace(raw)) {
	case ClientDesktop:
		return ClientDesktop
	case ClientMobile:
		return ClientMobile
	default:
		return ClientWeb
	}
}

func sessionKey(uid, sid string) string { return sessionKeyPrefix + uid + ":" + sid }
func sessionListKey(uid string) string  { return sessionListPrefix + uid }

func hashToken(token string) string {
	sum := sha256.Sum256([]byte(token))
	return hex.EncodeToString(sum[:])
}

// StartSession creates a new login session for uid and returns its tokens.
func StartSession(uid, client string) (*AuthTokenBundle, error) {
	sid := uuid.NewString()
	bundle, err := CreateAuthToken(uid, sid)
	if err != nil {
		return nil, err
	}
	now := time.Now().Unix()
	record := sessionRecord{Client: NormalizeClient(client), TokenHash: hashToken(bundle.RefreshToken.Token), CreatedAt: now, RefreshedAt: now}
	if err := saveSession(uid, sid, record, bundle.RefreshToken.ExpiresAt); err != nil {
		return nil, err
	}
	if err := trackSession(uid, sid, bundle.RefreshToken.ExpiresAt); err != nil {
		_ = db.InMemoryDB.Del(sessionKey(uid, sid))
		return nil, err
	}
	return bundle, nil
}

// RefreshSession exchanges a refresh token for new tokens in the same session
// and returns them with the user's uid. The old refresh token stops working.
// A token issued before sessions existed is accepted once if it is still the
// user's stored token, and is moved into a new session.
func RefreshSession(refreshToken, client string) (*AuthTokenBundle, string, error) {
	claims, err := ParseToken(refreshToken, os.Getenv("JWT_REFRESH_SECRET"))
	if err != nil {
		return nil, "", ErrSessionInvalid
	}
	if claims.Sid == "" {
		bundle, err := migrateLegacySession(claims.Uid, refreshToken, client)
		return bundle, claims.Uid, err
	}

	record, err := loadSession(claims.Uid, claims.Sid)
	if err != nil {
		return nil, "", err
	}
	if record.TokenHash != hashToken(refreshToken) {
		return nil, "", ErrSessionInvalid
	}
	bundle, err := CreateAuthToken(claims.Uid, claims.Sid)
	if err != nil {
		return nil, "", err
	}
	record.TokenHash = hashToken(bundle.RefreshToken.Token)
	record.RefreshedAt = time.Now().Unix()
	if err := saveSession(claims.Uid, claims.Sid, *record, bundle.RefreshToken.ExpiresAt); err != nil {
		return nil, "", err
	}
	_ = db.InMemoryDB.Expire(sessionListKey(claims.Uid), time.Until(time.Unix(bundle.RefreshToken.ExpiresAt, 0)))
	return bundle, claims.Uid, nil
}

func migrateLegacySession(uid, refreshToken, client string) (*AuthTokenBundle, error) {
	saved, err := LoadRefreshToken(uid)
	if err != nil || saved != refreshToken {
		return nil, ErrSessionInvalid
	}
	bundle, err := StartSession(uid, client)
	if err != nil {
		return nil, err
	}
	_ = DeleteRefreshToken(uid)
	return bundle, nil
}

// SessionActive reports whether the session behind a token still exists. Tokens
// without a session id fall back to the per-user refresh token from before sessions.
func SessionActive(claims TokenClaims) bool {
	if claims.Uid == "" {
		return false
	}
	if claims.Sid == "" {
		_, err := LoadRefreshToken(claims.Uid)
		return err == nil
	}
	_, err := loadSession(claims.Uid, claims.Sid)
	return err == nil
}

// RevokeSession ends one login session (logout on one client).
func RevokeSession(claims TokenClaims) error {
	if claims.Uid == "" {
		return nil
	}
	if claims.Sid == "" {
		return DeleteRefreshToken(claims.Uid)
	}
	if err := db.InMemoryDB.Del(sessionKey(claims.Uid, claims.Sid)); err != nil {
		return err
	}
	return db.InMemoryDB.LRem(sessionListKey(claims.Uid), 0, claims.Sid)
}

// RevokeAllSessions ends every login session of uid, including the token from before sessions.
func RevokeAllSessions(uid string) error {
	sids, err := db.InMemoryDB.LRange(sessionListKey(uid), 0, -1)
	if err != nil {
		return err
	}
	for _, sid := range sids {
		if err := db.InMemoryDB.Del(sessionKey(uid, sid)); err != nil {
			return err
		}
	}
	if err := db.InMemoryDB.Del(sessionListKey(uid)); err != nil {
		return err
	}
	return DeleteRefreshToken(uid)
}

func loadSession(uid, sid string) (*sessionRecord, error) {
	raw, err := db.InMemoryDB.Get(sessionKey(uid, sid))
	if err != nil {
		if errors.Is(err, db.ErrValueNotFound) {
			return nil, ErrSessionInvalid
		}
		return nil, err
	}
	var record sessionRecord
	if err := json.Unmarshal([]byte(raw), &record); err != nil || record.TokenHash == "" {
		return nil, ErrSessionInvalid
	}
	return &record, nil
}

func saveSession(uid, sid string, record sessionRecord, expiresAt int64) error {
	raw, err := json.Marshal(record)
	if err != nil {
		return err
	}
	return db.InMemoryDB.SetExp(sessionKey(uid, sid), string(raw), time.Until(time.Unix(expiresAt, 0)))
}

// trackSession adds sid to the user's session list, drops ids whose session
// already expired and ends the oldest sessions beyond MaxSessionsPerUser.
func trackSession(uid, sid string, expiresAt int64) error {
	listKey := sessionListKey(uid)
	if err := db.InMemoryDB.RPushExp(listKey, sid, time.Until(time.Unix(expiresAt, 0))); err != nil {
		return err
	}
	sids, err := db.InMemoryDB.LRange(listKey, 0, -1)
	if err != nil {
		return err
	}
	live := make([]string, 0, len(sids))
	for _, existing := range sids {
		if _, err := db.InMemoryDB.Get(sessionKey(uid, existing)); err != nil {
			_ = db.InMemoryDB.LRem(listKey, 0, existing)
			continue
		}
		live = append(live, existing)
	}
	for len(live) > MaxSessionsPerUser {
		oldest := live[0]
		live = live[1:]
		_ = db.InMemoryDB.Del(sessionKey(uid, oldest))
		_ = db.InMemoryDB.LRem(listKey, 0, oldest)
	}
	return nil
}
