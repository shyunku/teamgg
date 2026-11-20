package api

type GetSummonerPuuidRequestDto struct {
	GameName string  `form:"gameName" binding:"required"`
	TagLine  *string `form:"tagLine" binding:"required"`
}

type SetSummonerLineFavorRequestDto struct {
	UserId    string `json:"userId" binding:"required"`
	Strengths []int  `json:"strengths" binding:"required"`
}

type SetSummonerLineMasteryRequestDto struct {
	UserId    string `json:"userId" binding:"required"`
	Masteries []int  `json:"masteries" binding:"required"`
}

type GetSummonerLinesRequestDto struct {
	UserId string `form:"userId" binding:"required"`
}

// SummonerLinesAccountDto holds one linked Riot account's default line
// values in top, jungle, mid, adc, support order.
type SummonerLinesAccountDto struct {
	Puuid     string `json:"puuid"`
	RiotId    string `json:"riotId"`
	Favors    []int  `json:"favors"`
	Masteries []int  `json:"masteries"`
}

type GetSummonerLinesResponseDto struct {
	Accounts []SummonerLinesAccountDto `json:"accounts"`
}

type GetDiscordIntegrationsRequestDto struct {
	Token string `form:"token" binding:"required"`
}
