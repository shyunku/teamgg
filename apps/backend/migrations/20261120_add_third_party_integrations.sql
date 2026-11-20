CREATE TABLE IF NOT EXISTS third_party_integrations
(
    puuid    VARCHAR(255) NOT NULL,
    platform VARCHAR(32)  NOT NULL,
    token    VARCHAR(64)  NOT NULL,
    PRIMARY KEY (platform, puuid),
    INDEX third_party_integrations_platform_token_index (platform, token)
);
