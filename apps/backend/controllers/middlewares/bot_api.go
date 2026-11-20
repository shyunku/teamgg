package middlewares

import (
	"crypto/hmac"
	"net/http"
	"os"
	"strings"

	"github.com/gin-gonic/gin"
	"team.gg-server/util"
)

const BotApiKeyEnv = "TEAMGG_BOT_API_KEY"

// BotApiKeyMiddleware restricts server-to-server endpoints used by the
// Discord bot. Requests must send "Authorization: Bearer <TEAMGG_BOT_API_KEY>".
// When the key is not configured every request is rejected.
func BotApiKeyMiddleware(c *gin.Context) {
	if !validBotApiKey(c.GetHeader("Authorization")) {
		util.AbortWithStrJson(c, http.StatusUnauthorized, "invalid bot credentials")
		return
	}
	c.Next()
}

func validBotApiKey(authorization string) bool {
	expected := strings.TrimSpace(os.Getenv(BotApiKeyEnv))
	if expected == "" {
		return false
	}
	scheme, provided, found := strings.Cut(strings.TrimSpace(authorization), " ")
	if !found || !strings.EqualFold(scheme, "Bearer") {
		return false
	}
	return hmac.Equal([]byte(expected), []byte(strings.TrimSpace(provided)))
}
