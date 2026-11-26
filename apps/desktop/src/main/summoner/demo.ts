import { ApiError } from "../api/http";
import type { RawMatch, RawParticipant, RawServerInfo, RawSummary, RawSummonerResponse, SummonerApi } from "./api";

// Synthetic summoner profiles for screen captures (same names as the #85.4 design).
// Never real player data, and nothing here reaches the team.gg server.

interface DemoGame {
  champion: [number, string];
  win: boolean;
  queueId: number;
  minutes: number;
  hoursAgo: number;
  kda: [number, number, number];
  cs: number;
  damage: number;
  position: string;
  spells: [number, number];
  runes: [number, number, number];
  items: number[];
  multi?: "triple" | "penta";
  best?: boolean;
  topVision?: boolean;
}

const games: DemoGame[] = [
  { champion: [517, "Sylas"], win: true, queueId: 420, minutes: 28.2, hoursAgo: 2, kda: [11, 3, 9], cs: 214, damage: 31200, position: "MIDDLE", spells: [4, 14], runes: [8000, 8010, 8400], items: [3152, 3157, 4645, 3020, 3135, 0, 3364], multi: "triple", best: true },
  { champion: [103, "Ahri"], win: false, queueId: 420, minutes: 31, hoursAgo: 3, kda: [4, 6, 7], cs: 241, damage: 19800, position: "MIDDLE", spells: [4, 14], runes: [8100, 8112, 8300], items: [6655, 3020, 4645, 3089, 0, 0, 3340], topVision: true },
  { champion: [61, "Orianna"], win: true, queueId: 440, minutes: 24.7, hoursAgo: 20, kda: [6, 1, 14], cs: 198, damage: 24500, position: "MIDDLE", spells: [4, 12], runes: [8200, 8214, 8300], items: [6655, 3020, 3089, 3157, 3165, 3102, 3363] },
  { champion: [157, "Yasuo"], win: true, queueId: 420, minutes: 33.8, hoursAgo: 26, kda: [9, 5, 6], cs: 276, damage: 27900, position: "MIDDLE", spells: [4, 14], runes: [8000, 8008, 8400], items: [6672, 3031, 3006, 3046, 3036, 3072, 3363] },
  { champion: [238, "Zed"], win: false, queueId: 450, minutes: 19.4, hoursAgo: 50, kda: [13, 9, 8], cs: 61, damage: 35600, position: "", spells: [4, 32], runes: [8100, 8112, 8000], items: [6692, 3142, 3158, 6694, 3814, 0, 3340] },
  { champion: [517, "Sylas"], win: true, queueId: 420, minutes: 30.1, hoursAgo: 52, kda: [8, 2, 11], cs: 230, damage: 28800, position: "MIDDLE", spells: [4, 14], runes: [8000, 8010, 8400], items: [3152, 3157, 4645, 3020, 3135, 3089, 3364] },
];

const allies: [string, string, number, string][] = [
  ["강철나비", "KR1", 266, "Aatrox"],
  ["밤하늘별", "KR1", 234, "Viego"],
  ["소금빵", "KR2", 222, "Jinx"],
  ["초록바람", "KR1", 412, "Thresh"],
];
const enemies: [string, string, number, string][] = [
  ["하얀고래", "KR1", 58, "Renekton"],
  ["새벽세시", "KR3", 64, "LeeSin"],
  ["달빛여우", "KR1", 103, "Ahri"],
  ["노을빛", "KR1", 51, "Caitlyn"],
  ["둥근돌", "KR1", 111, "Nautilus"],
];

function participant(base: Partial<RawParticipant>): RawParticipant {
  return {
    puuid: "",
    riotIdName: "",
    riotIdTagLine: "KR1",
    summonerName: "",
    profileIcon: 29,
    teamId: 100,
    win: true,
    championId: 266,
    championName: "Aatrox",
    kills: 3,
    deaths: 4,
    assists: 6,
    totalMinionsKilled: 150,
    neutralMinionsKilled: 10,
    totalDamageDealtToChampions: 15000,
    visionScore: 20,
    item0: 0,
    item1: 0,
    item2: 0,
    item3: 0,
    item4: 0,
    item5: 0,
    item6: 0,
    summoner1Id: 4,
    summoner2Id: 14,
    doubleKills: 0,
    tripleKills: 0,
    quadraKills: 0,
    pentaKills: 0,
    teamPosition: "",
    gameEndedInEarlySurrender: false,
    ggScore: 50,
    primaryPerkStyle: 8000,
    subPerkStyle: 8400,
    keystonePerk: 8010,
    ...base,
  };
}

function demoMatches(puuid: string, now: number): RawMatch[] {
  return games.map((game, index) => {
    const end = now - game.hoursAgo * 3_600_000;
    const me = participant({
      puuid,
      riotIdName: puuid === "demo-puuid" ? "푸른새벽" : "소금빵",
      riotIdTagLine: puuid === "demo-puuid" ? "KR1" : "KR2",
      win: game.win,
      championId: game.champion[0],
      championName: game.champion[1],
      kills: game.kda[0],
      deaths: game.kda[1],
      assists: game.kda[2],
      totalMinionsKilled: game.cs,
      neutralMinionsKilled: 0,
      totalDamageDealtToChampions: game.damage,
      visionScore: game.topVision ? 48 : 18,
      item0: game.items[0],
      item1: game.items[1],
      item2: game.items[2],
      item3: game.items[3],
      item4: game.items[4],
      item5: game.items[5],
      item6: game.items[6],
      summoner1Id: game.spells[0],
      summoner2Id: game.spells[1],
      tripleKills: game.multi === "triple" ? 1 : 0,
      pentaKills: game.multi === "penta" ? 1 : 0,
      doubleKills: game.multi ? 2 : 0,
      teamPosition: game.position,
      ggScore: game.best ? 92 : 61,
      primaryPerkStyle: game.runes[0],
      keystonePerk: game.runes[1],
      subPerkStyle: game.runes[2],
    });
    const team = allies.map(([name, tag, championId, key], slot) =>
      participant({ puuid: `ally-${slot}`, riotIdName: name, riotIdTagLine: tag, championId, championName: key, win: game.win, kills: 2 + slot, assists: 5 + slot, totalDamageDealtToChampions: 12000 + slot * 2500, profileIcon: 4568 + slot }),
    );
    const others = enemies.map(([name, tag, championId, key], slot) =>
      participant({ puuid: `enemy-${index}-${slot}`, riotIdName: name, riotIdTagLine: tag, championId, championName: key, teamId: 200, win: !game.win, kills: 3 + slot, totalDamageDealtToChampions: 14000 + slot * 2000 }),
    );
    const blue = [team[0], team[1], me, team[2], team[3]];
    return {
      matchId: `KR_DEMO_${index}`,
      gameStartTimestamp: end - game.minutes * 60_000,
      gameEndTimestamp: end,
      gameDuration: Math.round(game.minutes * 60),
      queueId: game.queueId,
      myStat: me,
      team1: blue,
      team2: others,
    };
  });
}

const demoSummaries: Record<string, RawSummary & { solo: [string, string, number, number, number] | null }> = {
  "푸른새벽#KR1": { puuid: "demo-puuid", gameName: "푸른새벽", tagLine: "KR1", profileIconId: 29, summonerLevel: 312, lastUpdatedAt: "", solo: ["EMERALD", "II", 64, 142, 121] },
  "소금빵#KR2": { puuid: "demo-puuid-2", gameName: "소금빵", tagLine: "KR2", profileIconId: 4568, summonerLevel: 145, lastUpdatedAt: "", solo: ["PLATINUM", "III", 12, 88, 80] },
};

export class DemoSummonerApi implements SummonerApi {
  private readonly renewedAt = new Map<string, number>();

  /** delayMs makes profile lookups slow enough to capture the loading screen. */
  constructor(private readonly delayMs = 0) {}

  async getSummoner(gameName: string, tagLine: string): Promise<RawSummonerResponse> {
    if (this.delayMs) await new Promise((resolve) => setTimeout(resolve, this.delayMs));
    const found = demoSummaries[`${gameName}#${tagLine}`];
    if (!found) throw new ApiError(404, "summoner not found");
    const { solo, ...summary } = found;
    return {
      summary: { ...summary, lastUpdatedAt: new Date(this.renewedAt.get(summary.puuid) ?? Date.now() - 3 * 60_000).toISOString() },
      soloRank: solo ? { tier: solo[0], rank: solo[1], lp: solo[2], wins: solo[3], losses: solo[4] } : null,
      flexRank: { tier: "PLATINUM", rank: "I", lp: 22, wins: 38, losses: 36 },
      matches: null,
    };
  }

  async getMatches(puuid: string): Promise<RawMatch[]> {
    return demoMatches(puuid, Date.now());
  }

  async renew(puuid: string): Promise<void> {
    this.renewedAt.set(puuid, Date.now());
  }

  async quickSearch(keyword: string): Promise<RawSummary[]> {
    const names: [string, string, number, number][] = [
      ["소금빵", "KR2", 4568, 145],
      ["소금빵맛", "KR1", 588, 87],
      ["소금빵이좋아", "0101", 29, 233],
    ];
    return names
      .filter(([name]) => name.includes(keyword.split("#")[0]))
      .map(([gameName, tagLine, profileIconId, summonerLevel]) => ({ puuid: "", gameName, tagLine, profileIconId, summonerLevel, lastUpdatedAt: "" }));
  }

  async serverInfo(): Promise<RawServerInfo> {
    return { dataDragonVersion: "16.23.1" };
  }
}
