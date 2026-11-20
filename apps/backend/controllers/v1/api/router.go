package api

import (
	"github.com/gin-gonic/gin"
	log "github.com/shyunku-libraries/go-logger"
	"net/http"
	"team.gg-server/controllers/middlewares"
	"team.gg-server/controllers/socket"
	"team.gg-server/libs/db"
	"team.gg-server/models"
	"team.gg-server/service"
	"team.gg-server/third_party/riot/api"
	"team.gg-server/util"
	"time"
)

func UseApiRouter(r *gin.RouterGroup) {
	g := r.Group("/api")

	g.GET("/summonerPuuid", getSummonerPuuid)
	g.POST("/summonerLineFavor", middlewares.BotApiKeyMiddleware, setSummonerLineFavor)
	g.POST("/summonerLineMastery", middlewares.BotApiKeyMiddleware, setSummonerLineMastery)
	g.GET("/discordIntegrations", middlewares.BotApiKeyMiddleware, getDiscordIntegrations)
}

func getSummonerPuuid(c *gin.Context) {
	var req GetSummonerPuuidRequestDto
	if err := c.ShouldBindQuery(&req); err != nil {
		log.Error(err)
		util.AbortWithStrJson(c, http.StatusBadRequest, "invalid request")
		return
	}

	tagLine := "KR1"
	if req.TagLine != nil {
		tagLine = *req.TagLine
	}

	if req.GameName == "" {
		util.AbortWithStrJson(c, http.StatusBadRequest, "invalid game name")
		return
	}

	var puuid string
	summonerDAO, exists, err := models.GetSummonerDAO_byNameTag(db.Root, req.GameName, tagLine)
	if err != nil {
		log.Error(err)
		util.AbortWithStrJson(c, http.StatusInternalServerError, "internal server error")
		return
	}
	if !exists {
		account, status, err := api.GetAccountByRiotId(req.GameName, tagLine)
		if err != nil {
			if status == http.StatusNotFound {
				util.AbortWithStrJson(c, http.StatusNotFound, "summoner not found")
			} else {
				log.Error(err)
				util.AbortWithStrJson(c, http.StatusInternalServerError, "internal server error")
			}
			return
		}
		puuid = account.Puuid
	} else {
		puuid = summonerDAO.Puuid
	}

	c.JSON(http.StatusOK, puuid)
}

// lineValueKind selects which per-line value a bot request changes.
type lineValueKind int

const (
	lineFlavor  lineValueKind = iota // preference: -1 (avoid) to 2 (strong)
	lineMastery                      // skill level: 0 to 5
)

func (kind lineValueKind) validValues(values []int) bool {
	if len(values) != 5 {
		return false
	}
	minimum, maximum := -1, 2
	if kind == lineMastery {
		minimum, maximum = 0, 5
	}
	for _, value := range values {
		if value < minimum || value > maximum {
			return false
		}
	}
	return true
}

// applyToCandidate sets the five line values in top, jungle, mid, adc,
// support order.
func (kind lineValueKind) applyToCandidate(candidate *models.CustomGameCandidateDAO, values []int) {
	if kind == lineMastery {
		candidate.MasteryTop, candidate.MasteryJungle, candidate.MasteryMid, candidate.MasteryAdc, candidate.MasterySupport =
			values[0], values[1], values[2], values[3], values[4]
		return
	}
	candidate.FlavorTop, candidate.FlavorJungle, candidate.FlavorMid, candidate.FlavorAdc, candidate.FlavorSupport =
		values[0], values[1], values[2], values[3], values[4]
}

// defaultPreference returns the Riot account default with only this kind's
// values replaced; the other kind keeps its saved value (0 when none).
func (kind lineValueKind) defaultPreference(existing *models.RiotCustomGamePreferenceDAO, puuid string, values []int, now time.Time) models.RiotCustomGamePreferenceDAO {
	preference := models.RiotCustomGamePreferenceDAO{Puuid: puuid}
	if existing != nil {
		preference = *existing
	}
	if kind == lineMastery {
		preference.MasteryTop, preference.MasteryJungle, preference.MasteryMid, preference.MasteryAdc, preference.MasterySupport =
			values[0], values[1], values[2], values[3], values[4]
	} else {
		preference.FlavorTop, preference.FlavorJungle, preference.FlavorMid, preference.FlavorAdc, preference.FlavorSupport =
			values[0], values[1], values[2], values[3], values[4]
	}
	preference.UpdatedAt = now
	return preference
}

func setSummonerLineFavor(c *gin.Context) {
	var req SetSummonerLineFavorRequestDto
	if err := c.ShouldBindJSON(&req); err != nil {
		log.Error(err)
		util.AbortWithStrJson(c, http.StatusBadRequest, "invalid request")
		return
	}
	if !lineFlavor.validValues(req.Strengths) {
		util.AbortWithStrJson(c, http.StatusBadRequest, "strengths must be 5 values from -1 to 2")
		return
	}
	applyBotLineValues(c, req.UserId, lineFlavor, req.Strengths)
}

func setSummonerLineMastery(c *gin.Context) {
	var req SetSummonerLineMasteryRequestDto
	if err := c.ShouldBindJSON(&req); err != nil {
		log.Error(err)
		util.AbortWithStrJson(c, http.StatusBadRequest, "invalid request")
		return
	}
	if !lineMastery.validValues(req.Masteries) {
		util.AbortWithStrJson(c, http.StatusBadRequest, "masteries must be 5 values from 0 to 5")
		return
	}
	applyBotLineValues(c, req.UserId, lineMastery, req.Masteries)
}

// applyBotLineValues updates every custom game candidate of the Discord
// user's linked Riot accounts and saves the values as each account's default
// for future custom games.
func applyBotLineValues(c *gin.Context, discordId string, kind lineValueKind, values []int) {
	discordIntegrations, err := models.GetThirdPartyIntegrationDAOs_byPlatformAndToken(db.Root, "discord", discordId)
	if err != nil {
		log.Error(err)
		util.AbortWithStrJson(c, http.StatusInternalServerError, "internal server error")
		return
	}

	tx, err := db.Root.BeginTxx(c, nil)
	if err != nil {
		log.Error(err)
		util.AbortWithStrJson(c, http.StatusInternalServerError, "internal server error")
		return
	}
	// Deferred in this order so the transaction ends before the locks are released.
	lockedConfigs := make(map[string]bool)
	defer func() {
		for configId := range lockedConfigs {
			service.EndCustomGameConfigurationMutation(configId)
		}
	}()
	defer func() { _ = tx.Rollback() }()

	now := time.Now()
	customGameConfigIdList := make([]string, 0)
	for _, discordIntegration := range discordIntegrations {
		candidateDAOs, err := models.GetCustomGameCandidateDAOs_byPuuid(tx, discordIntegration.Puuid)
		if err != nil {
			log.Error(err)
			util.AbortWithStrJson(c, http.StatusInternalServerError, "internal server error")
			return
		}

		for _, candidateDAO := range candidateDAOs {
			if !lockedConfigs[candidateDAO.CustomGameConfigId] {
				if !service.TryBeginCustomGameConfigurationMutation(candidateDAO.CustomGameConfigId) {
					util.AbortWithStrJson(c, http.StatusLocked, "최적의 조합을 계산 중이라 내전 구성을 변경할 수 없습니다.")
					return
				}
				lockedConfigs[candidateDAO.CustomGameConfigId] = true
			}
			kind.applyToCandidate(&candidateDAO, values)
			if err := candidateDAO.Upsert(tx); err != nil {
				log.Error(err)
				util.AbortWithStrJson(c, http.StatusInternalServerError, "internal server error")
				return
			}
			if err := service.RecalculateCustomGameBalance(tx, candidateDAO.CustomGameConfigId); err != nil {
				log.Error(err)
				util.AbortWithStrJson(c, http.StatusInternalServerError, "internal server error")
				return
			}
			customGameConfigIdList = append(customGameConfigIdList, candidateDAO.CustomGameConfigId)
		}

		existing, _, err := models.GetRiotCustomGamePreferenceDAO_byPuuid(tx, discordIntegration.Puuid)
		if err != nil {
			log.Error(err)
			util.AbortWithStrJson(c, http.StatusInternalServerError, "internal server error")
			return
		}
		preference := kind.defaultPreference(existing, discordIntegration.Puuid, values, now)
		if err := preference.Upsert(tx); err != nil {
			log.Error(err)
			util.AbortWithStrJson(c, http.StatusInternalServerError, "internal server error")
			return
		}
	}

	if err := tx.Commit(); err != nil {
		log.Error(err)
		util.AbortWithStrJson(c, http.StatusInternalServerError, "internal server error")
		return
	}

	for _, customGameConfigId := range customGameConfigIdList {
		socket.SocketIO.BroadcastToCustomConfigRoom(customGameConfigId, socket.EventCustomConfigUpdated, nil)
	}
	c.JSON(http.StatusOK, nil)
}

func getDiscordIntegrations(c *gin.Context) {
	var req GetDiscordIntegrationsRequestDto
	if err := c.ShouldBindQuery(&req); err != nil {
		log.Error(err)
		util.AbortWithStrJson(c, http.StatusBadRequest, "invalid request")
		return
	}

	if req.Token == "" {
		util.AbortWithStrJson(c, http.StatusBadRequest, "invalid token")
		return
	}

	discordIntegrations, err := models.GetThirdPartyIntegrationDAOs_byPlatformAndToken(db.Root, "discord", req.Token)
	if err != nil {
		log.Error(err)
		util.AbortWithStrJson(c, http.StatusInternalServerError, "internal server error")
		return
	}

	c.JSON(http.StatusOK, discordIntegrations)
}
