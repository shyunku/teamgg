package v1

import (
	"errors"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	log "github.com/shyunku-libraries/go-logger"
	"net/http"
	"team.gg-server/controllers/middlewares"
	util2 "team.gg-server/controllers/util"
	"team.gg-server/libs/auth"
	"team.gg-server/libs/crypto"
	"team.gg-server/libs/db"
	"team.gg-server/models"
	"team.gg-server/util"
)

func UseAuthRouter(r *gin.RouterGroup) {
	g := r.Group("/auth")

	g.POST("/login", Login)
	g.POST("/signup", Signup)
	g.POST("/refresh", Refresh)
	g.POST("/logout", Logout)
	g.POST("/rso/start", RsoStart)
	g.POST("/rso/link/start", RsoLinkStart)
	g.POST("/rso/discord/start", middlewares.BotApiKeyMiddleware, RsoDiscordStart)
	g.GET("/rso/status", RsoStatus)
	g.POST("/rso/complete/existing", RsoCompleteExisting)
	g.POST("/rso/complete/new", RsoCompleteNew)
	g.GET("/rsoLogin", RsoLogin)
	g.GET("/rsoLogout", RsoLogout)
	g.GET("/me", GetMyAccount)
	g.DELETE("/me/riot", UnlinkRiotAccount)
	g.PUT("/me/riot/primary", SetPrimaryRiotAccount)
}

func Login(c *gin.Context) {
	var req LoginRequestDto
	if err := c.ShouldBindJSON(&req); err != nil {
		log.Error(err)
		util.AbortWithStrJson(c, http.StatusBadRequest, "invalid request")
		return
	}

	comparablePw := util.Sha256(req.UserId + req.EncryptedPassword)
	userDAO, exists, err := models.GetUserDAO_byUserId_withPassword(db.Root, req.UserId, comparablePw)
	if err != nil {
		log.Error(err)
		util.AbortWithStrJson(c, http.StatusInternalServerError, "internal server error")
		return
	}
	if !exists {
		util.AbortWithStrJson(c, http.StatusUnauthorized, "user not found")
		return
	}

	resp, err := createLoginResponse(userDAO, userDAO.UserId, requestClient(c))
	if err != nil {
		log.Error(err)
		util.AbortWithStrJson(c, http.StatusInternalServerError, "failed to create auth token")
		return
	}
	c.JSON(http.StatusOK, resp)
}

func Signup(c *gin.Context) {
	var req SignupRequestDto
	if err := c.ShouldBindJSON(&req); err != nil {
		log.Error(err)
		util.AbortWithStrJson(c, http.StatusBadRequest, "invalid request")
		return
	}
	if len(req.UserId) < 4 {
		util.AbortWithStrJson(c, http.StatusBadRequest, "user id length must be greater than 4")
		return
	}

	_, exists, err := models.GetUserDAO_byUserId(db.Root, req.UserId)
	if err != nil {
		log.Error(err)
		util.AbortWithStrJson(c, http.StatusInternalServerError, "internal server error")
		return
	}
	if exists {
		util.AbortWithStrJson(c, http.StatusConflict, "user already exists")
		return
	}

	userDAO := models.UserDAO{
		Uid:               uuid.New().String(),
		UserId:            req.UserId,
		EncryptedPassword: util.Sha256(req.UserId + req.EncryptedPassword),
	}
	if err := userDAO.Upsert(db.Root); err != nil {
		log.Error(err)
		util.AbortWithStrJson(c, http.StatusInternalServerError, "internal server error")
		return
	}
	c.JSON(http.StatusOK, nil)
}

// createLoginResponse starts a new login session for the user on the given client.
func createLoginResponse(userDAO *models.UserDAO, displayUserId string, client string) (*LoginResponseDto, error) {
	authTokenBundle, err := auth.StartSession(userDAO.Uid, client)
	if err != nil {
		return nil, err
	}
	return &LoginResponseDto{
		Uid:          userDAO.Uid,
		UserId:       displayUserId,
		AccessToken:  authTokenBundle.AccessToken.Token,
		RefreshToken: authTokenBundle.RefreshToken.Token,
		ExpiresIn:    int(authTokenBundle.AccessToken.ExpiresAt),
	}, nil
}

func Refresh(c *gin.Context) {
	var req struct {
		RefreshToken string `json:"refreshToken"`
	}
	if err := c.ShouldBindJSON(&req); err != nil || req.RefreshToken == "" {
		c.AbortWithStatus(http.StatusBadRequest)
		return
	}

	bundle, _, err := auth.RefreshSession(req.RefreshToken, requestClient(c))
	if err != nil {
		if errors.Is(err, auth.ErrSessionInvalid) {
			c.AbortWithStatus(http.StatusUnauthorized)
			return
		}
		log.Error(err)
		c.AbortWithStatus(http.StatusInternalServerError)
		return
	}
	c.JSON(http.StatusOK, gin.H{
		"accessToken":  bundle.AccessToken.Token,
		"refreshToken": bundle.RefreshToken.Token,
		"expiresIn":    int(bundle.AccessToken.ExpiresAt),
	})
}

// Logout ends the caller's login session only; the user's other clients stay
// signed in. The session is taken from the refresh token in the body or, when
// absent, from the Authorization access token (an expired one is accepted).
func Logout(c *gin.Context) {
	var req struct {
		RefreshToken string `json:"refreshToken"`
	}
	_ = c.ShouldBindJSON(&req)

	var claims auth.TokenClaims
	if req.RefreshToken != "" {
		parsed, err := auth.ParseToken(req.RefreshToken, crypto.JwtRefreshSecretKey)
		if err == nil || auth.IsTokenExpired(err) {
			claims = parsed
		}
	} else if accessToken, err := auth.ExtractAuthToken(c.Request); err == nil {
		parsed, err := auth.ParseToken(accessToken, crypto.JwtAccessSecretKey)
		if err == nil || auth.IsTokenExpired(err) {
			claims = parsed
		}
	}
	if err := auth.RevokeSession(claims); err != nil {
		log.Error(err)
	}

	util2.DeleteAccessTokenCookie(c)
	c.JSON(http.StatusOK, nil)
}

// requestClient is the client kind (web, desktop, mobile) a request declares.
func requestClient(c *gin.Context) string {
	return auth.NormalizeClient(c.GetHeader(auth.ClientHeader))
}

func RsoLogout(c *gin.Context) {
	c.JSON(http.StatusOK, "ok")
}
