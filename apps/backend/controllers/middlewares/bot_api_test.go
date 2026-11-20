package middlewares

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"
)

func TestBotApiKeyMiddleware(t *testing.T) {
	gin.SetMode(gin.TestMode)
	cases := []struct {
		name          string
		configured    string
		authorization string
		want          int
	}{
		{name: "valid key", configured: "bot-secret", authorization: "Bearer bot-secret", want: http.StatusOK},
		{name: "case-insensitive scheme", configured: "bot-secret", authorization: "bearer bot-secret", want: http.StatusOK},
		{name: "missing header", configured: "bot-secret", authorization: "", want: http.StatusUnauthorized},
		{name: "wrong key", configured: "bot-secret", authorization: "Bearer other", want: http.StatusUnauthorized},
		{name: "wrong scheme", configured: "bot-secret", authorization: "Basic bot-secret", want: http.StatusUnauthorized},
		{name: "raw key without scheme", configured: "bot-secret", authorization: "bot-secret", want: http.StatusUnauthorized},
		{name: "server key not configured", configured: "", authorization: "Bearer ", want: http.StatusUnauthorized},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			t.Setenv(BotApiKeyEnv, tc.configured)
			router := gin.New()
			router.GET("/bot", BotApiKeyMiddleware, func(c *gin.Context) { c.Status(http.StatusOK) })

			request := httptest.NewRequest(http.MethodGet, "/bot", nil)
			if tc.authorization != "" {
				request.Header.Set("Authorization", tc.authorization)
			}
			recorder := httptest.NewRecorder()
			router.ServeHTTP(recorder, request)
			if recorder.Code != tc.want {
				t.Fatalf("status: got %d, want %d", recorder.Code, tc.want)
			}
		})
	}
}
