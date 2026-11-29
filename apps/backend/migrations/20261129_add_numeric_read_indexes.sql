-- Task #72.2: indexes on the backfilled numeric keys so reads can join by
-- number instead of PUUID / Riot match id / participant UUID strings.
-- Applied by migrations/numeric_read_indexes.go one table at a time with
-- ALGORITHM=INPLACE, LOCK=NONE and a short metadata lock wait, so the backend
-- keeps serving. Only missing indexes are added; a rerun resumes.
-- UNIQUE indexes double as an integrity check: a duplicate numeric key fails
-- the statement instead of being indexed. Foreign keys and NOT NULL come with
-- the primary key switch in #75.

ALTER TABLE summoners
    ADD UNIQUE INDEX summoners_summoner_pk_uindex (summoner_pk),
    ALGORITHM=INPLACE, LOCK=NONE;

ALTER TABLE matches
    ADD UNIQUE INDEX matches_match_pk_uindex (match_pk),
    ALGORITHM=INPLACE, LOCK=NONE;

ALTER TABLE match_participants
    ADD UNIQUE INDEX match_participants_match_participant_pk_uindex (match_participant_pk),
    ADD INDEX match_participants_match_fk_participant_index (match_fk, participant_id),
    ADD INDEX match_participants_summoner_fk_index (summoner_fk),
    ALGORITHM=INPLACE, LOCK=NONE;

ALTER TABLE match_participant_details
    ADD UNIQUE INDEX match_participant_details_match_participant_fk_uindex (match_participant_fk),
    ALGORITHM=INPLACE, LOCK=NONE;

ALTER TABLE summoner_matches
    ADD UNIQUE INDEX summoner_matches_summoner_fk_match_fk_uindex (summoner_fk, match_fk),
    ALGORITHM=INPLACE, LOCK=NONE;

ALTER TABLE leagues
    ADD INDEX leagues_summoner_fk_queue_type_index (summoner_fk, queue_type),
    ALGORITHM=INPLACE, LOCK=NONE;

ALTER TABLE match_team_bans
    ADD INDEX match_team_bans_match_fk_index (match_fk),
    ALGORITHM=INPLACE, LOCK=NONE;
