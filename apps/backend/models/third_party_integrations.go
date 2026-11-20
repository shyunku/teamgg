package models

import (
	"database/sql"
	"errors"
	"team.gg-server/libs/db"
)

type ThirdPartyIntegrationDAO struct {
	Puuid    string `db:"puuid" json:"puuid"`
	Platform string `db:"platform" json:"platform"`
	Token    string `db:"token" json:"token"`
}

// EnsureThirdPartyIntegrationTable creates the external account link table.
// A Riot account (puuid) has at most one link per platform; token is the
// external account ID, such as a Discord user ID.
func EnsureThirdPartyIntegrationTable(database db.Context) error {
	_, err := database.Exec(`
		CREATE TABLE IF NOT EXISTS third_party_integrations (
			puuid VARCHAR(255) NOT NULL,
			platform VARCHAR(32) NOT NULL,
			token VARCHAR(64) NOT NULL,
			PRIMARY KEY (platform, puuid),
			INDEX third_party_integrations_platform_token_index (platform, token)
		)
	`)
	return err
}

func (t *ThirdPartyIntegrationDAO) Upsert(db db.Context) error {
	if _, err := db.Exec(`
		INSERT INTO third_party_integrations
		    (puuid, platform, token)
		VALUE
		    (?, ?, ?)
		ON DUPLICATE KEY UPDATE
			puuid = VALUES(puuid),
			platform = VALUES(platform),
			token = VALUES(token)
		`,
		t.Puuid, t.Platform, t.Token,
	); err != nil {
		return err
	}
	return nil
}

// LinkThirdPartyIntegrationDAO links a Riot account to one external account per
// platform. A previous link of the same Riot account on that platform is
// replaced, so only the latest verified owner keeps the account.
func LinkThirdPartyIntegrationDAO(db db.Context, platform, token, puuid string) error {
	if _, err := db.Exec(`DELETE FROM third_party_integrations WHERE platform = ? AND puuid = ?`, platform, puuid); err != nil {
		return err
	}
	return (&ThirdPartyIntegrationDAO{Puuid: puuid, Platform: platform, Token: token}).Upsert(db)
}

func GetThirdPartyIntegrationDAOs_byPuuid(db db.Context, puuid string) ([]ThirdPartyIntegrationDAO, bool, error) {
	var integrations []ThirdPartyIntegrationDAO
	if err := db.Select(&integrations, "SELECT * FROM third_party_integrations WHERE puuid = ?", puuid); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, false, nil
		}
		return nil, false, err
	}
	return integrations, true, nil
}

func GetThirdPartyIntegrationDAOs_byPlatformAndToken(db db.Context, platform, token string) ([]ThirdPartyIntegrationDAO, error) {
	var integrations []ThirdPartyIntegrationDAO
	if err := db.Select(&integrations, "SELECT * FROM third_party_integrations WHERE platform = ? AND token = ?", platform, token); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return []ThirdPartyIntegrationDAO{}, nil
		}
		return nil, err
	}
	return integrations, nil
}
