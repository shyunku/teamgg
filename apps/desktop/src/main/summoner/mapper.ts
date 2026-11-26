// Turns backend summoner data into the home screen's view model. The backend
// sends raw games only, so the recent summary, champion records, teammates and
// match badges are computed here (the web computes the same in the browser).

import type {
  ChampionRecordView,
  HomeData,
  MatchBadge,
  MatchCardView,
  MatchPlayerView,
  Position,
  RankEntry,
  RecentSummary,
  SummonerProfileView,
  SummonerSuggestion,
  TeammateRecordView,
} from "../../shared/summoner";
import type { RawMatch, RawParticipant, RawRank, RawSummary, RawSummonerResponse } from "./api";
import type { DataDragon } from "./ddragon";

const queueNames: Record<number, string> = {
  400: "일반",
  420: "솔로 랭크",
  430: "일반",
  440: "자유 랭크",
  450: "칼바람 나락",
  480: "빠른 대전",
  490: "빠른 대전",
  700: "격전",
  720: "칼바람 격전",
  900: "U.R.F.",
  1010: "U.R.F.",
  1020: "단일 모드",
  1300: "돌격 넥서스",
  1700: "아레나",
  1710: "아레나",
  1900: "U.R.F.",
};

export function queueName(queueId: number): string {
  return queueNames[queueId] ?? "기타";
}

const positions: Position[] = ["top", "jungle", "middle", "bottom", "utility"];
const championRows = 5;
const teammateRows = 5;

function rankEntry(rank: RawRank | null): RankEntry | null {
  if (!rank || !rank.tier) return null;
  const apex = ["MASTER", "GRANDMASTER", "CHALLENGER"].includes(rank.tier.toUpperCase());
  return { tier: rank.tier.toUpperCase(), division: apex ? "" : rank.rank, lp: rank.lp, wins: rank.wins, losses: rank.losses };
}

function parseTime(value: string): number | null {
  const time = Date.parse(value);
  // Go's zero time (0001-01-01) means "never refreshed".
  return Number.isFinite(time) && time > 0 ? time : null;
}

export function profileView(summary: RawSummary, solo: RawRank | null, flex: RawRank | null, dd: DataDragon): SummonerProfileView {
  return {
    puuid: summary.puuid,
    gameName: summary.gameName,
    tagLine: summary.tagLine,
    profileIconUrl: dd.profileIcon(summary.profileIconId),
    level: summary.summonerLevel,
    lastUpdatedAt: parseTime(summary.lastUpdatedAt),
    solo: rankEntry(solo),
    flex: rankEntry(flex),
  };
}

export function suggestionView(summary: RawSummary, dd: DataDragon): SummonerSuggestion {
  return { gameName: summary.gameName, tagLine: summary.tagLine, profileIconUrl: dd.profileIcon(summary.profileIconId), level: summary.summonerLevel };
}

/** (kills + assists) / deaths, or null for a perfect record without deaths. */
export function kdaRatio(kills: number, deaths: number, assists: number): number | null {
  return deaths === 0 ? null : (kills + assists) / deaths;
}

function players(match: RawMatch): RawParticipant[] {
  return [...match.team1, ...match.team2];
}

function me(match: RawMatch, puuid: string): RawParticipant {
  return players(match).find((player) => player.puuid === puuid) ?? match.myStat;
}

function isRemake(match: RawMatch, puuid: string): boolean {
  return me(match, puuid).gameEndedInEarlySurrender;
}

function teamKills(match: RawMatch, teamId: number): number {
  return players(match)
    .filter((player) => player.teamId === teamId)
    .reduce((sum, player) => sum + player.kills, 0);
}

function killParticipation(match: RawMatch, player: RawParticipant): number | null {
  const kills = teamKills(match, player.teamId);
  return kills > 0 ? Math.min(1, (player.kills + player.assists) / kills) : null;
}

function badges(match: RawMatch, player: RawParticipant): MatchBadge[] {
  const result: MatchBadge[] = [];
  const everyone = players(match);
  // Like the web: the best score of all ten players is the MVP (won) or the ACE (lost).
  const best = everyone.reduce((top, other) => (other.ggScore > top.ggScore ? other : top), everyone[0] ?? player);
  if (best && best.puuid === player.puuid && player.ggScore > 0) result.push(player.win ? { kind: "mvp", label: "MVP" } : { kind: "ace", label: "ACE" });
  const multi = player.pentaKills > 0 ? "펜타킬" : player.quadraKills > 0 ? "쿼드라킬" : player.tripleKills > 0 ? "트리플킬" : player.doubleKills > 0 ? "더블킬" : null;
  if (multi) result.push({ kind: "plain", label: multi });
  const topVision = Math.max(...everyone.map((other) => other.visionScore));
  if (player.visionScore > 0 && player.visionScore === topVision) result.push({ kind: "plain", label: "시야 1위" });
  return result;
}

function playerView(player: RawParticipant, puuid: string, dd: DataDragon): MatchPlayerView {
  return {
    name: player.riotIdName || player.summonerName,
    championIconUrl: dd.championIcon(dd.championKey(player.championId, player.championName)),
    me: player.puuid === puuid,
  };
}

export function matchCard(match: RawMatch, puuid: string, dd: DataDragon): MatchCardView {
  const player = me(match, puuid);
  const championKey = dd.championKey(player.championId, player.championName);
  const topDamage = Math.max(1, ...players(match).map((other) => other.totalDamageDealtToChampions));
  const items = [player.item0, player.item1, player.item2, player.item3, player.item4, player.item5];
  return {
    matchId: match.matchId,
    queueName: queueName(match.queueId),
    endedAt: match.gameEndTimestamp || match.gameStartTimestamp + match.gameDuration * 1000,
    durationSec: match.gameDuration,
    result: player.gameEndedInEarlySurrender ? "remake" : player.win ? "win" : "loss",
    championTileUrl: dd.championTile(championKey),
    kills: player.kills,
    deaths: player.deaths,
    assists: player.assists,
    cs: player.totalMinionsKilled + player.neutralMinionsKilled,
    killParticipation: killParticipation(match, player),
    damage: player.totalDamageDealtToChampions,
    damageRatio: player.totalDamageDealtToChampions / topDamage,
    spellIconUrls: [dd.spell(player.summoner1Id), dd.spell(player.summoner2Id)],
    keystoneIconUrl: (player.keystonePerk ? dd.rune(player.keystonePerk) : null) ?? dd.rune(player.primaryPerkStyle),
    subStyleIconUrl: dd.rune(player.subPerkStyle),
    itemIconUrls: items.map((item) => dd.item(item)),
    trinketIconUrl: dd.item(player.item6),
    badges: player.gameEndedInEarlySurrender ? [] : badges(match, player),
    blue: match.team1.map((other) => playerView(other, puuid, dd)),
    red: match.team2.map((other) => playerView(other, puuid, dd)),
  };
}

export function recentSummary(matches: RawMatch[], puuid: string): RecentSummary {
  const counted = matches.filter((match) => !isRemake(match, puuid));
  const stats = counted.map((match) => ({ match, player: me(match, puuid) }));
  const games = stats.length;
  const wins = stats.filter(({ player }) => player.win).length;
  const total = (pick: (player: RawParticipant) => number) => stats.reduce((sum, { player }) => sum + pick(player), 0);
  const kills = total((player) => player.kills);
  const deaths = total((player) => player.deaths);
  const assists = total((player) => player.assists);
  const shares = stats.map(({ match, player }) => killParticipation(match, player)).filter((share): share is number => share !== null);
  return {
    games,
    wins,
    losses: games - wins,
    avgKills: games ? kills / games : 0,
    avgDeaths: games ? deaths / games : 0,
    avgAssists: games ? assists / games : 0,
    kda: kdaRatio(kills, deaths, assists),
    killParticipation: shares.length ? shares.reduce((sum, share) => sum + share, 0) / shares.length : null,
    positions: positions.map((position) => ({
      position,
      games: stats.filter(({ player }) => player.teamPosition.toLowerCase() === position).length,
    })),
  };
}

export function championRecords(matches: RawMatch[], puuid: string, dd: DataDragon): ChampionRecordView[] {
  const records = new Map<number, { key: string; games: number; wins: number; kills: number; deaths: number; assists: number }>();
  for (const match of matches) {
    if (isRemake(match, puuid)) continue;
    const player = me(match, puuid);
    const record = records.get(player.championId) ?? { key: player.championName, games: 0, wins: 0, kills: 0, deaths: 0, assists: 0 };
    record.games += 1;
    record.wins += player.win ? 1 : 0;
    record.kills += player.kills;
    record.deaths += player.deaths;
    record.assists += player.assists;
    records.set(player.championId, record);
  }
  return [...records.entries()]
    .sort(([, a], [, b]) => b.games - a.games || b.wins / b.games - a.wins / a.games)
    .slice(0, championRows)
    .map(([championId, record]) => ({
      championName: dd.championName(championId, record.key),
      iconUrl: dd.championIcon(dd.championKey(championId, record.key)),
      games: record.games,
      wins: record.wins,
      kda: kdaRatio(record.kills, record.deaths, record.assists),
    }));
}

/** Players who were on the summoner's team in at least two of the games. */
export function teammateRecords(matches: RawMatch[], puuid: string, dd: DataDragon): TeammateRecordView[] {
  const mates = new Map<string, { gameName: string; tagLine: string; icon: number; games: number; wins: number }>();
  for (const match of matches) {
    if (isRemake(match, puuid)) continue;
    const player = me(match, puuid);
    for (const other of players(match)) {
      if (other.puuid === puuid || other.teamId !== player.teamId || !other.puuid) continue;
      const mate = mates.get(other.puuid) ?? { gameName: other.riotIdName || other.summonerName, tagLine: other.riotIdTagLine, icon: other.profileIcon, games: 0, wins: 0 };
      mate.games += 1;
      mate.wins += player.win ? 1 : 0;
      mates.set(other.puuid, mate);
    }
  }
  return [...mates.values()]
    .filter((mate) => mate.games >= 2)
    .sort((a, b) => b.games - a.games || b.wins - a.wins)
    .slice(0, teammateRows)
    .map((mate) => ({ gameName: mate.gameName, tagLine: mate.tagLine, iconUrl: dd.profileIcon(mate.icon), games: mate.games, wins: mate.wins }));
}

export function homeData(summoner: RawSummonerResponse, matches: RawMatch[], dd: DataDragon): HomeData {
  const puuid = summoner.summary.puuid;
  const recent = [...matches].sort((a, b) => b.gameEndTimestamp - a.gameEndTimestamp);
  return {
    profile: profileView(summoner.summary, summoner.soloRank, summoner.flexRank, dd),
    summary: recentSummary(recent, puuid),
    champions: championRecords(recent, puuid, dd),
    teammates: teammateRecords(recent, puuid, dd),
    matches: recent.map((match) => matchCard(match, puuid, dd)),
  };
}
