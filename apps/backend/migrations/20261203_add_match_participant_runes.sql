-- Task #65.2: one row of runes per participant, keyed by the participant's
-- numeric key. Match saves write it next to the legacy rune tables
-- (match_participant_perks, _perk_styles, _perk_style_selections) until reads
-- move to it (#65.4) and #75 drops the legacy tables. Picks are in slot order
-- (primary_perk0 is the keystone); var1..var3 are each pick's effect values.
-- Created by models.EnsureMatchParticipantRunesTable.

CREATE TABLE IF NOT EXISTS match_participant_runes
(
    match_participant_fk BIGINT UNSIGNED NOT NULL,
    primary_style        INT NOT NULL,
    primary_perk0        INT NOT NULL,
    primary_perk1        INT NOT NULL,
    primary_perk2        INT NOT NULL,
    primary_perk3        INT NOT NULL,
    sub_style            INT NOT NULL,
    sub_perk0            INT NOT NULL,
    sub_perk1            INT NOT NULL,
    stat_perk_defense    INT NOT NULL,
    stat_perk_flex       INT NOT NULL,
    stat_perk_offense    INT NOT NULL,
    primary_perk0_var1   INT NOT NULL,
    primary_perk0_var2   INT NOT NULL,
    primary_perk0_var3   INT NOT NULL,
    primary_perk1_var1   INT NOT NULL,
    primary_perk1_var2   INT NOT NULL,
    primary_perk1_var3   INT NOT NULL,
    primary_perk2_var1   INT NOT NULL,
    primary_perk2_var2   INT NOT NULL,
    primary_perk2_var3   INT NOT NULL,
    primary_perk3_var1   INT NOT NULL,
    primary_perk3_var2   INT NOT NULL,
    primary_perk3_var3   INT NOT NULL,
    sub_perk0_var1       INT NOT NULL,
    sub_perk0_var2       INT NOT NULL,
    sub_perk0_var3       INT NOT NULL,
    sub_perk1_var1       INT NOT NULL,
    sub_perk1_var2       INT NOT NULL,
    sub_perk1_var3       INT NOT NULL,
    PRIMARY KEY (match_participant_fk)
) ENGINE = InnoDB;
