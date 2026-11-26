package auth

import (
	"errors"
	"fmt"
	"github.com/golang-jwt/jwt"
	"github.com/google/uuid"
	"net/http"
	"os"
	"strings"
	"team.gg-server/libs/crypto"
	"team.gg-server/libs/db"
	"team.gg-server/util"
	"time"
)

type authToken struct {
	Token     string `json:"token"`
	ExpiresAt int64  `json:"expires_at"`
}

type AuthTokenBundle struct {
	AccessToken  authToken `json:"access_token"`
	RefreshToken authToken `json:"refresh_token"`
}

func GetAccessTokenExpireDuration() (time.Duration, error) {
	jwtAccessExpireTimeRaw := os.Getenv("JWT_ACCESS_EXPIRE")
	jwtAccessExpireTime, err := util.ParseDuration(jwtAccessExpireTimeRaw)
	if err != nil {
		return 0, err
	}
	return jwtAccessExpireTime, nil
}

func GetRefreshTokenExpireDuration() (time.Duration, error) {
	jwtRefreshExpireTimeRaw := os.Getenv("JWT_REFRESH_EXPIRE")
	jwtRefreshExpireTime, err := util.ParseDuration(jwtRefreshExpireTimeRaw)
	if err != nil {
		return 0, err
	}
	return jwtRefreshExpireTime, nil
}

// TokenClaims are the identity claims shared by access and refresh tokens.
// Sid is the login session id; tokens issued before sessions existed have none.
type TokenClaims struct {
	Uid string
	Sid string
}

// CreateAuthToken signs an access and a refresh token for uid in login session
// sid. Session tokens should be issued through StartSession or RefreshSession,
// which also store the refresh token.
func CreateAuthToken(uid string, sid string) (*AuthTokenBundle, error) {
	var err error
	atd := &AuthTokenBundle{}

	if uid == "" {
		return nil, errors.New("uid empty")
	}

	// load jwt secret from env
	jwtAccessSecretKey := crypto.JwtAccessSecretKey
	jwtRefreshSecretKey := os.Getenv("JWT_REFRESH_SECRET")

	jwtAccessExpireTime, err := GetAccessTokenExpireDuration()
	if err != nil {
		return nil, err
	}
	jwtRefreshExpireTime, err := GetRefreshTokenExpireDuration()
	if err != nil {
		return nil, err
	}

	// set access token
	atd.AccessToken.ExpiresAt = time.Now().Add(jwtAccessExpireTime).Unix() // 3 hours expiration
	accessTokenClaims := jwt.MapClaims{}
	accessTokenClaims["uid"] = uid
	if sid != "" {
		accessTokenClaims["sid"] = sid
	}
	accessTokenClaims["exp"] = atd.AccessToken.ExpiresAt
	accessTokenClaims["authorized"] = true
	signedAccessClaims := jwt.NewWithClaims(jwt.SigningMethodHS256, accessTokenClaims)
	atd.AccessToken.Token, err = signedAccessClaims.SignedString([]byte(jwtAccessSecretKey))
	if err != nil {
		return nil, err
	}

	// set refresh token
	atd.RefreshToken.ExpiresAt = time.Now().Add(jwtRefreshExpireTime).Unix() // 7 days expiration
	refreshTokenClaims := jwt.MapClaims{}
	refreshTokenClaims["uid"] = uid
	if sid != "" {
		refreshTokenClaims["sid"] = sid
	}
	// A unique id keeps every rotated refresh token distinct, even within one second.
	refreshTokenClaims["jti"] = uuid.NewString()
	refreshTokenClaims["exp"] = atd.RefreshToken.ExpiresAt
	signedRefreshClaims := jwt.NewWithClaims(jwt.SigningMethodHS256, refreshTokenClaims)
	atd.RefreshToken.Token, err = signedRefreshClaims.SignedString([]byte(jwtRefreshSecretKey))
	if err != nil {
		return nil, err
	}

	return atd, nil
}

func ValidateToken(rawToken string, secret string) (string, error) {
	claims, err := ParseToken(rawToken, secret)
	return claims.Uid, err
}

// ParseToken verifies rawToken with secret. For a correctly signed token that
// has only expired it returns the claims together with the expiry error (see
// IsTokenExpired); any other failure returns empty claims.
func ParseToken(rawToken string, secret string) (TokenClaims, error) {
	token, _, err := new(jwt.Parser).ParseUnverified(rawToken, jwt.MapClaims{})
	if err != nil {
		return TokenClaims{}, err
	}

	claims, ok := token.Claims.(jwt.MapClaims)
	if !ok {
		return TokenClaims{}, errors.New("cannot parse claims")
	}

	userId, ok := claims["uid"].(string)
	if !ok || len(userId) == 0 {
		return TokenClaims{}, errors.New("uid is empty or invalid")
	}
	sessionId, _ := claims["sid"].(string)
	parsed := TokenClaims{Uid: userId, Sid: sessionId}

	_, err = jwt.Parse(rawToken, func(token *jwt.Token) (interface{}, error) {
		if _, ok := token.Method.(*jwt.SigningMethodHMAC); !ok {
			return nil, fmt.Errorf("unexpected signing method: %v", token.Header["alg"])
		}
		return []byte(secret), nil
	})
	if err != nil {
		var ve *jwt.ValidationError
		ok := errors.As(err, &ve)
		if ok && ve.Errors == jwt.ValidationErrorExpired {
			return parsed, ve
		}
		return TokenClaims{}, err
	}

	return parsed, nil
}

// IsTokenExpired reports whether err from ParseToken or ValidateToken means a
// correctly signed token that has only expired.
func IsTokenExpired(err error) bool {
	var ve *jwt.ValidationError
	return errors.As(err, &ve) && ve.Errors == jwt.ValidationErrorExpired
}

// SaveRefreshToken, LoadRefreshToken and DeleteRefreshToken handle the single
// per-user refresh token used before login sessions. They remain only so that
// tokens issued before the session change keep working until RefreshSession
// moves them into a session.
func SaveRefreshToken(uid string, refreshToken authToken) error {
	refreshTokenExpiresUnix := time.Unix(refreshToken.ExpiresAt, 0)
	now := time.Now()

	if err := db.InMemoryDB.SetExp(uid, refreshToken.Token, refreshTokenExpiresUnix.Sub(now)); err != nil {
		return err
	}
	return nil
}

func LoadRefreshToken(uid string) (string, error) {
	refreshToken, err := db.InMemoryDB.Get(uid)
	if err != nil {
		return "", err
	}
	return refreshToken, nil
}

func DeleteRefreshToken(uid string) error {
	if err := db.InMemoryDB.Del(uid); err != nil {
		return err
	}
	return nil
}

func ExtractAuthToken(req *http.Request) (string, error) {
	bearer := req.Header.Get("Authorization")
	token := strings.Split(bearer, " ")
	if len(bearer) == 0 {
		return "", errors.New("token not found in header")
	}
	if len(token) != 2 {
		return "", fmt.Errorf("invalid token: %s", bearer)
	}
	authToken := token[1]
	if len(authToken) == 0 {
		return "", errors.New("token empty")
	}
	return authToken, nil
}
