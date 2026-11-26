// team.gg backend calls for summoner profiles (the same ones the web's 전적 page uses).
// Only the fields the app reads are typed.

import type { TeamggHttp } from "../api/http";

export interface RawRank {
  tier: string;
  rank: string;
  lp: number;
  wins: number;
  losses: number;
}

export interface RawSummary {
  puuid: string;
  gameName: string;
  tagLine: string;
  profileIconId: number;
  summonerLevel: number;
  /** RFC 3339 time of the last refresh from Riot. */
  lastUpdatedAt: string;
}

export interface RawParticipant {
  puuid: string;
  riotIdName: string;
  riotIdTagLine: string;
  summonerName: string;
  profileIcon: number;
  teamId: number;
  win: boolean;
  championId: number;
  /** Data Dragon champion id such as "MonkeyKing". */
  championName: string;
  kills: number;
  deaths: number;
  assists: number;
  totalMinionsKilled: number;
  neutralMinionsKilled: number;
  totalDamageDealtToChampions: number;
  visionScore: number;
  item0: number;
  item1: number;
  item2: number;
  item3: number;
  item4: number;
  item5: number;
  item6: number;
  summoner1Id: number;
  summoner2Id: number;
  doubleKills: number;
  tripleKills: number;
  quadraKills: number;
  pentaKills: number;
  teamPosition: string;
  gameEndedInEarlySurrender: boolean;
  ggScore: number;
  primaryPerkStyle: number;
  subPerkStyle: number;
  /** Added in #85.12; 0 when unknown. */
  keystonePerk?: number;
}

export interface RawMatch {
  matchId: string;
  gameStartTimestamp: number;
  gameEndTimestamp: number;
  /** Seconds. */
  gameDuration: number;
  queueId: number;
  myStat: RawParticipant;
  team1: RawParticipant[];
  team2: RawParticipant[];
}

export interface RawSummonerResponse {
  summary: RawSummary;
  soloRank: RawRank | null;
  flexRank: RawRank | null;
  matches: RawMatch[] | null;
}

export interface RawServerInfo {
  dataDragonVersion?: string;
}

export interface SummonerApi {
  /** Looks the summoner up by Riot ID; the server fetches an unknown one from Riot first. */
  getSummoner(gameName: string, tagLine: string): Promise<RawSummonerResponse>;
  /** The most recent games of all queues (20 on the production server). */
  getMatches(puuid: string): Promise<RawMatch[]>;
  /** Refreshes the summoner from Riot on the server. */
  renew(puuid: string): Promise<void>;
  /** Summoners stored on team.gg whose name matches (up to 5). */
  quickSearch(keyword: string): Promise<RawSummary[]>;
  serverInfo(): Promise<RawServerInfo>;
}

// First lookups and refreshes wait for Riot on the server.
const slowCallMs = 90_000;

export class TeamggSummonerApi implements SummonerApi {
  constructor(private readonly http: TeamggHttp) {}

  getSummoner(gameName: string, tagLine: string): Promise<RawSummonerResponse> {
    return this.http.request("GET", "/summoner", { query: { gameName, tagLine }, timeoutMs: slowCallMs });
  }

  async getMatches(puuid: string): Promise<RawMatch[]> {
    return (await this.http.request<RawMatch[] | null>("GET", "/matches", { query: { puuid, queueId: "0" }, timeoutMs: slowCallMs })) ?? [];
  }

  async renew(puuid: string): Promise<void> {
    await this.http.request("POST", "/renewSummoner", { body: { puuid }, timeoutMs: slowCallMs });
  }

  async quickSearch(keyword: string): Promise<RawSummary[]> {
    return (await this.http.request<RawSummary[] | null>("GET", "/quickSearch", { query: { keyword } })) ?? [];
  }

  serverInfo(): Promise<RawServerInfo> {
    // The server root (outside /v1) reports the Data Dragon version its data uses.
    return this.http.request("GET", new URL("/", this.http.base).toString());
  }
}
