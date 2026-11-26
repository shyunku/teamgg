import { describe, expect, it, vi } from "vitest";
import { ApiError, NetworkError } from "../api/http";
import type { RawMatch, RawParticipant, SummonerApi } from "./api";
import { loadDataDragon, type DataDragon } from "./ddragon";
import { DemoSummonerApi } from "./demo";
import { LastAccountStore, parseRiotId } from "./lastAccount";
import { championRecords, homeData, matchCard, queueName, recentSummary, teammateRecords } from "./mapper";
import { SummonerService } from "./service";

const dd: DataDragon = {
  version: "1.0",
  profileIcon: (id) => `profile/${id}`,
  championIcon: (key) => `champion/${key}`,
  championTile: (key) => `tile/${key}`,
  championKey: (id, fallback) => (id === 62 ? "MonkeyKing" : fallback),
  championName: (id, fallback) => ({ 517: "사일러스", 62: "오공" })[id] ?? fallback,
  item: (id) => (id > 0 ? `item/${id}` : null),
  spell: (id) => (id === 4 ? "spell/Flash" : null),
  rune: (id) => ([8000, 8010, 8400].includes(id) ? `rune/${id}` : null),
};

function player(overrides: Partial<RawParticipant>): RawParticipant {
  return {
    puuid: "p",
    riotIdName: "이름",
    riotIdTagLine: "KR1",
    summonerName: "",
    profileIcon: 1,
    teamId: 100,
    win: true,
    championId: 517,
    championName: "Sylas",
    kills: 0,
    deaths: 0,
    assists: 0,
    totalMinionsKilled: 0,
    neutralMinionsKilled: 0,
    totalDamageDealtToChampions: 0,
    visionScore: 0,
    item0: 0,
    item1: 0,
    item2: 0,
    item3: 0,
    item4: 0,
    item5: 0,
    item6: 0,
    summoner1Id: 4,
    summoner2Id: 7,
    doubleKills: 0,
    tripleKills: 0,
    quadraKills: 0,
    pentaKills: 0,
    teamPosition: "MIDDLE",
    gameEndedInEarlySurrender: false,
    ggScore: 10,
    primaryPerkStyle: 8000,
    subPerkStyle: 8400,
    keystonePerk: 8010,
    ...overrides,
  };
}

/** A 5v5 game where "me" is on blue; mates and foes fill the rest. */
function game(id: string, me: Partial<RawParticipant>, options: { mates?: Partial<RawParticipant>[]; foes?: Partial<RawParticipant>[]; end?: number; queueId?: number } = {}): RawMatch {
  const mine = player({ puuid: "me", ...me });
  const mates = [0, 1, 2, 3].map((slot) => player({ puuid: `mate-${slot}`, riotIdName: `팀원${slot}`, win: mine.win, ...(options.mates?.[slot] ?? {}) }));
  const foes = [0, 1, 2, 3, 4].map((slot) => player({ puuid: `foe-${id}-${slot}`, teamId: 200, win: !mine.win, ...(options.foes?.[slot] ?? {}) }));
  return {
    matchId: id,
    gameStartTimestamp: (options.end ?? 1_000_000) - 1_800_000,
    gameEndTimestamp: options.end ?? 1_000_000,
    gameDuration: 1800,
    queueId: options.queueId ?? 420,
    myStat: mine,
    team1: [mine, ...mates],
    team2: foes,
  };
}

describe("matchCard", () => {
  it("maps one game with badges, kill participation and damage share", () => {
    const match = game(
      "m1",
      { kills: 10, deaths: 2, assists: 5, totalMinionsKilled: 180, neutralMinionsKilled: 20, totalDamageDealtToChampions: 30000, ggScore: 90, tripleKills: 1, doubleKills: 2, visionScore: 40, item0: 3152, item6: 3364 },
      { mates: [{ kills: 5 }, { kills: 5 }], foes: [{ totalDamageDealtToChampions: 40000, visionScore: 10 }] },
    );
    const card = matchCard(match, "me", dd);
    expect(card).toMatchObject({
      queueName: "솔로 랭크",
      result: "win",
      championTileUrl: "tile/Sylas",
      cs: 200,
      killParticipation: 15 / 20,
      damageRatio: 0.75,
      spellIconUrls: ["spell/Flash", null],
      keystoneIconUrl: "rune/8010",
      subStyleIconUrl: "rune/8400",
      trinketIconUrl: "item/3364",
      badges: [
        { kind: "mvp", label: "MVP" },
        { kind: "plain", label: "트리플킬" },
        { kind: "plain", label: "시야 1위" },
      ],
    });
    expect(card.itemIconUrls).toEqual(["item/3152", null, null, null, null, null]);
    expect(card.blue[0]).toEqual({ name: "이름", championIconUrl: "champion/Sylas", me: true });
    expect(card.red).toHaveLength(5);
  });

  it("marks the best player of a lost game ACE, falls back to the rune tree and shows remakes without badges", () => {
    const lost = matchCard(game("m2", { win: false, ggScore: 80, keystonePerk: 0 }), "me", dd);
    expect(lost.result).toBe("loss");
    expect(lost.badges).toEqual([{ kind: "ace", label: "ACE" }]);
    expect(lost.keystoneIconUrl).toBe("rune/8000");
    const remake = matchCard(game("m3", { gameEndedInEarlySurrender: true, ggScore: 80 }), "me", dd);
    expect(remake.result).toBe("remake");
    expect(remake.badges).toEqual([]);
    expect(matchCard(game("m4", { ggScore: 5 }, { foes: [{ ggScore: 60 }] }), "me", dd).badges).toEqual([]);
  });

  it("names unknown queues", () => {
    expect(queueName(450)).toBe("칼바람 나락");
    expect(queueName(9999)).toBe("기타");
  });
});

describe("summaries", () => {
  const matches = [
    game("a", { win: true, kills: 4, deaths: 2, assists: 6, championId: 517, championName: "Sylas", teamPosition: "MIDDLE" }, { mates: [{ kills: 6 }], end: 3 }),
    game("b", { win: false, kills: 2, deaths: 4, assists: 2, championId: 62, championName: "MonkeyKing", teamPosition: "JUNGLE" }, { mates: [{ kills: 2 }], end: 2 }),
    game("c", { win: true, kills: 6, deaths: 0, assists: 4, championId: 517, championName: "Sylas", teamPosition: "MIDDLE" }, { end: 1 }),
    game("d", { win: false, gameEndedInEarlySurrender: true, kills: 0, deaths: 9, championId: 62, championName: "MonkeyKing" }, { end: 0 }),
  ];

  it("summarizes recent games without remakes", () => {
    const summary = recentSummary(matches, "me");
    expect(summary).toMatchObject({ games: 3, wins: 2, losses: 1, avgKills: 4, avgDeaths: 2, avgAssists: 4 });
    expect(summary.kda).toBeCloseTo(24 / 6);
    expect(summary.positions).toEqual([
      { position: "top", games: 0 },
      { position: "jungle", games: 1 },
      { position: "middle", games: 2 },
      { position: "bottom", games: 0 },
      { position: "utility", games: 0 },
    ]);
    // Every counted game: (kills + assists) covers all team kills; capped at 1.
    expect(summary.killParticipation).toBe(1);
  });

  it("lists champions by games with Korean names", () => {
    expect(championRecords(matches, "me", dd)).toEqual([
      { championName: "사일러스", iconUrl: "champion/Sylas", games: 2, wins: 2, kda: 10 },
      { championName: "오공", iconUrl: "champion/MonkeyKing", games: 1, wins: 0, kda: 1 },
    ]);
  });

  it("counts only teammates seen in two or more games", () => {
    const withStranger = [...matches, game("e", { win: true }, { mates: [{ puuid: "stranger" }] })];
    const mates = teammateRecords(withStranger, "me", dd);
    expect(mates.map((mate) => mate.gameName)).toEqual(["팀원1", "팀원2", "팀원3", "팀원0"]);
    expect(mates[0]).toMatchObject({ games: 4, wins: 3, iconUrl: "profile/1" });
    expect(mates.find((mate) => mate.gameName.startsWith("foe"))).toBeUndefined();
  });
});

describe("homeData", () => {
  it("builds the home screen from demo data, newest game first", async () => {
    const api = new DemoSummonerApi();
    const summoner = await api.getSummoner("푸른새벽", "KR1");
    const matches = (await api.getMatches("demo-puuid")).reverse();
    const data = homeData({ ...summoner, flexRank: { tier: "master", rank: "I", lp: 120, wins: 10, losses: 5 } }, matches, dd);
    expect(data.profile).toMatchObject({ gameName: "푸른새벽", tagLine: "KR1", level: 312, solo: { tier: "EMERALD", division: "II", lp: 64 }, flex: { tier: "MASTER", division: "" } });
    expect(data.profile.lastUpdatedAt).toBeGreaterThan(0);
    expect(data.matches.map((match) => match.matchId)).toEqual(["KR_DEMO_0", "KR_DEMO_1", "KR_DEMO_2", "KR_DEMO_3", "KR_DEMO_4", "KR_DEMO_5"]);
    expect(data.teammates[0]).toMatchObject({ gameName: "강철나비", games: 6 });
  });

  it("treats Go's zero time as never refreshed", async () => {
    const summoner = await new DemoSummonerApi().getSummoner("소금빵", "KR2");
    const data = homeData({ ...summoner, summary: { ...summoner.summary, lastUpdatedAt: "0001-01-01T00:00:00Z" } }, [], dd);
    expect(data.profile.lastUpdatedAt).toBeNull();
    expect(data.summary).toMatchObject({ games: 0, kda: null, killParticipation: null });
  });
});

describe("loadDataDragon", () => {
  it("maps champion keys, spells and runes and survives missing lists", async () => {
    const fetchJson = vi.fn(async (url: string) => {
      if (url.endsWith("champion.json")) return { data: { MonkeyKing: { id: "MonkeyKing", key: "62", name: "오공" } } };
      if (url.endsWith("summoner.json")) return { data: { SummonerFlash: { key: "4", image: { full: "SummonerFlash.png" } } } };
      throw new Error("offline");
    });
    const assets = await loadDataDragon("16.23.1", fetchJson);
    expect(assets.championKey(62, "x")).toBe("MonkeyKing");
    expect(assets.championName(62, "x")).toBe("오공");
    expect(assets.championName(1, "Annie")).toBe("Annie");
    expect(assets.spell(4)).toBe("https://ddragon.leagueoflegends.com/cdn/16.23.1/img/spell/SummonerFlash.png");
    expect(assets.rune(8010)).toBeNull();
    expect(assets.item(0)).toBeNull();
    expect(assets.championTile("Sylas")).toBe("https://ddragon.leagueoflegends.com/cdn/img/champion/tiles/Sylas_0.jpg");
  });
});

describe("SummonerService", () => {
  const fetchJson = vi.fn(async () => ({ data: {} }));

  it("reports unknown summoners, unreachable servers and server errors", async () => {
    const api = (error: Error): SummonerApi => ({ ...new DemoSummonerApi(), getSummoner: vi.fn(async () => Promise.reject(error)), serverInfo: async () => ({}) }) as unknown as SummonerApi;
    expect(await new SummonerService(api(new ApiError(404, "")), fetchJson).getHome({ gameName: "없음", tagLine: "KR1" })).toMatchObject({ ok: false, error: "notFound" });
    expect(await new SummonerService(api(new NetworkError(new Error("offline"))), fetchJson).getHome({ gameName: "a", tagLine: "KR1" })).toMatchObject({ ok: false, error: "network" });
    expect(await new SummonerService(api(new ApiError(500, "")), fetchJson).getHome({ gameName: "a", tagLine: "KR1" })).toMatchObject({ ok: false, error: "server" });
    expect(await new SummonerService(new DemoSummonerApi(), fetchJson).getHome({ gameName: " ", tagLine: "KR1" })).toMatchObject({ ok: false, error: "notFound" });
  });

  it("refreshes on the server before loading the profile again", async () => {
    const demo = new DemoSummonerApi();
    const renew = vi.spyOn(demo, "renew");
    const result = await new SummonerService(demo, fetchJson).renew("demo-puuid", { gameName: "푸른새벽", tagLine: "KR1" });
    expect(renew).toHaveBeenCalledWith("demo-puuid");
    expect(result.ok).toBe(true);
  });

  it("suggests at most five matching summoners and nothing for blank input", async () => {
    const service = new SummonerService(new DemoSummonerApi(), fetchJson);
    expect((await service.search("소금")).map((found) => `${found.gameName}#${found.tagLine}`)).toEqual(["소금빵#KR2", "소금빵맛#KR1", "소금빵이좋아#0101"]);
    expect(await service.search("  ")).toEqual([]);
  });
});

describe("LastAccountStore", () => {
  it("keeps the last client account and checks Riot IDs", () => {
    const store = new LastAccountStore(null);
    expect(store.get()).toBeNull();
    store.remember({ gameName: "푸른새벽", tagLine: "KR1" });
    expect(store.get()).toEqual({ gameName: "푸른새벽", tagLine: "KR1" });
    expect(parseRiotId({ gameName: "a", tagLine: "" })).toBeNull();
    expect(parseRiotId({ gameName: "a".repeat(65), tagLine: "KR1" })).toBeNull();
    expect(parseRiotId("푸른새벽#KR1")).toBeNull();
  });
});
