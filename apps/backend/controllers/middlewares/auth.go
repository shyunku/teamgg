package middlewares

import (
	"github.com/gin-gonic/gin"
	log "github.com/shyunku-libraries/go-logger"
	"net/http"
	"strings"
	"team.gg-server/libs/auth"
	"team.gg-server/libs/crypto"
	"team.gg-server/util"
)

func AuthMiddleware(c *gin.Context) {
	accessToken, err := c.Cookie("accessToken")
	if err != nil {
		log.Warn(err)
		util.AbortWithErrJson(c, http.StatusUnauthorized, err)
		return
	}

	claims, err := auth.ParseToken(accessToken, crypto.JwtAccessSecretKey)
	if err != nil {
		// An expired access token is still accepted while its login session lives
		// (#83.1 removes this). The session is not rotated here, so the user's
		// other clients stay signed in.
		if !auth.IsTokenExpired(err) || !auth.SessionActive(claims) {
			log.Warn(err)
			util.AbortWithErrJson(c, http.StatusUnauthorized, err)
			return
		}
	}
	uid := claims.Uid

	c.Set("uid", uid)
	c.Request.Header.Set("uid", uid)
	c.Next()
}

func UnsafeAuthMiddleware(c *gin.Context) {
	authz := c.GetHeader("Authorization") // "Bearer <token>"
	var accessToken string
	if strings.HasPrefix(authz, "Bearer ") {
		accessToken = strings.TrimPrefix(authz, "Bearer ")
	} else if queryToken := c.Query("accessToken"); queryToken != "" {
		// Browser WebSocket handshakes cannot attach arbitrary Authorization headers.
		accessToken = queryToken
	} else {
		// 보조: 쿠키도 시도 (파폭 데스크톱 임시 호환)
		if v, err := c.Cookie("accessToken"); err == nil {
			accessToken = v
		}
	}

	defer func() {
		c.Next()
	}()

	//log.Infof("access_token: %s", accessToken)

	if accessToken == "" {
		return
	}

	claims, err := auth.ParseToken(accessToken, crypto.JwtAccessSecretKey)
	if err != nil {
		// An expired access token is still accepted while its login session lives
		// (#83.1 removes this). The session is not rotated here, so the user's
		// other clients stay signed in.
		if !auth.IsTokenExpired(err) || !auth.SessionActive(claims) {
			return
		}
	}
	uid := claims.Uid

	log.Infof("uid: %s", uid)

	c.Set("uid", uid)
	c.Request.Header.Set("uid", uid)
}

func CORSMiddleware(allowed map[string]struct{}) gin.HandlerFunc {
	return func(c *gin.Context) {
		origin := c.GetHeader("Origin")
		if origin != "" {
			if _, ok := allowed[origin]; ok {
				c.Header("Access-Control-Allow-Origin", origin)
			}
		}

		// 캐시/프록시 안전 (사전요청 캐시 분리)
		c.Header("Vary", "Origin, Access-Control-Request-Method, Access-Control-Request-Headers")

		// 허용 메서드
		c.Header("Access-Control-Allow-Methods", "GET,POST,PUT,DELETE,PATCH,OPTIONS")

		if rh := c.GetHeader("Access-Control-Request-Headers"); rh != "" {
			c.Header("Access-Control-Allow-Headers", rh)
		} else {
			c.Header("Access-Control-Allow-Headers", "Authorization, Content-Type, X-Requested-With")
		}

		// 쿠키를 안 쓰는 구조면 아래 라인은 불필요(남겨도 무해)
		// c.Header("Access-Control-Allow-Credentials", "true")

		if c.Request.Method == http.MethodOptions {
			c.AbortWithStatus(204)
			return
		}
		c.Next()
	}
}
