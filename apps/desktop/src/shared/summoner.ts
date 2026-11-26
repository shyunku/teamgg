// Summoner profile data for the home screen (#85.8). The main process fetches it
// from the team.gg backend, computes the summaries and builds the Data Dragon
// image URLs, so the renderer only draws what it gets.

export interface RiotId {
  gameName: string;
  tagLine: string;
}

export interface RankEntry {
  /** Riot tier such as "EMERALD". */
  tier: string;
  /** "I" to "IV"; empty for Master and above. */
  division: string;
  lp: number;
  wins: number;
  losses: number;
}

export interface SummonerProfileView {
  puuid: string;
  gameName: string;
  tagLine: string;
  profileIconUrl: string;
  level: number;
  /** When the server last refreshed this summoner from Riot (ms since epoch). */
  lastUpdatedAt: number | null;
  solo: RankEntry | null;
  flex: RankEntry | null;
}

export type Position = "top" | "jungle" | "middle" | "bottom" | "utility";

export interface RecentSummary {
  /** Games counted (remakes are left out). */
  games: number;
  wins: number;
  losses: number;
  avgKills: number;
  avgDeaths: number;
  avgAssists: number;
  /** (kills + assists) / deaths; null when there were no deaths (perfect). */
  kda: number | null;
  /** Average share of the team's kills the player took part in (0..1). */
  killParticipation: number | null;
  positions: { position: Position; games: number }[];
}

export interface ChampionRecordView {
  championName: string;
  iconUrl: string;
  games: number;
  wins: number;
  kda: number | null;
}

export interface TeammateRecordView {
  gameName: string;
  tagLine: string;
  iconUrl: string;
  games: number;
  wins: number;
}

export interface MatchPlayerView {
  name: string;
  championIconUrl: string;
  me: boolean;
}

export interface MatchBadge {
  kind: "mvp" | "ace" | "plain";
  label: string;
}

export interface MatchCardView {
  matchId: string;
  queueName: string;
  /** Game end (ms since epoch). */
  endedAt: number;
  durationSec: number;
  result: "win" | "loss" | "remake";
  championTileUrl: string;
  kills: number;
  deaths: number;
  assists: number;
  cs: number;
  /** Share of the team's kills (0..1); null when the team had no kills. */
  killParticipation: number | null;
  damage: number;
  /** Damage relative to the top damage of the game (0..1). */
  damageRatio: number;
  spellIconUrls: (string | null)[];
  keystoneIconUrl: string | null;
  subStyleIconUrl: string | null;
  /** Six item slots; null for an empty slot. */
  itemIconUrls: (string | null)[];
  trinketIconUrl: string | null;
  badges: MatchBadge[];
  blue: MatchPlayerView[];
  red: MatchPlayerView[];
}

export interface HomeData {
  profile: SummonerProfileView;
  summary: RecentSummary;
  champions: ChampionRecordView[];
  teammates: TeammateRecordView[];
  matches: MatchCardView[];
}

export type HomeErrorCode =
  /** No summoner with this Riot ID. */
  | "notFound"
  | "network"
  | "server";

export type HomeResult = { ok: true; data: HomeData } | { ok: false; error: HomeErrorCode; message: string };

export interface SummonerSuggestion {
  gameName: string;
  tagLine: string;
  profileIconUrl: string;
  level: number;
}

/** How long after a refresh the summoner can be refreshed again (same rule as the web). */
export const renewCooldownMs = 120_000;
