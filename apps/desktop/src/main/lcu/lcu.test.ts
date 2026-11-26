import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PeerCertificate } from "node:tls";
import { checkLcuServerIdentity, parseWampEvent, toEventName, type LcuClient } from "./client";
import { LcuConnector, LcuPath } from "./connector";
import { defaultInstallDirectories, parseLockfile, readCommandLineArgument, type LcuCredentials } from "./discovery";
import { toChampSelectSession, toGameflowSession, toSummoner } from "./mappers";

describe("discovery", () => {
  it("parses a lockfile", () => {
    expect(parseLockfile("LeagueClient:1234:54321:secret-pass:https")).toEqual({ port: 54321, password: "secret-pass", pid: 1234 });
  });

  it("rejects malformed lockfiles", () => {
    for (const content of ["", "LeagueClient:1:2:3", "LeagueClient:1:notaport:pw:https", "LeagueClient:1:70000:pw:https", "LeagueClient:1:5000::https", "LeagueClient:1:5000:pw:http"]) {
      expect(parseLockfile(content)).toBeNull();
    }
  });

  it("reads quoted and unquoted command line arguments", () => {
    const line = '"C:/Riot Games/League of Legends/LeagueClientUx.exe" "--install-directory=C:\\Riot Games\\League of Legends" --app-port=5555 --remoting-auth-token=abc';
    expect(readCommandLineArgument(line, "install-directory")).toBe("C:\\Riot Games\\League of Legends");
    expect(readCommandLineArgument(line, "app-port")).toBe("5555");
    expect(readCommandLineArgument('--install-directory="D:\\Games\\LoL" --x=1', "install-directory")).toBe("D:\\Games\\LoL");
    expect(readCommandLineArgument(line, "missing")).toBeNull();
  });

  it("lists the default Windows install directory first", () => {
    const directories = defaultInstallDirectories("win32", { ProgramFiles: "C:\\Program Files", SystemDrive: "D:" });
    expect(directories[0]).toBe("C:\\Riot Games\\League of Legends");
    expect(directories).toContain("D:\\Riot Games\\League of Legends");
    expect(defaultInstallDirectories("linux", {})).toEqual([]);
  });
});

describe("client helpers", () => {
  it("builds WAMP event names", () => {
    expect(toEventName("/lol-gameflow/v1/session")).toBe("OnJsonApiEvent_lol-gameflow_v1_session");
  });

  it("parses only WAMP event frames", () => {
    expect(parseWampEvent(JSON.stringify([8, "OnJsonApiEvent_x", { uri: "/x", eventType: "Update", data: { a: 1 } }]))).toEqual({
      uri: "/x",
      eventType: "Update",
      data: { a: 1 },
    });
    expect(parseWampEvent(JSON.stringify([5, "OnJsonApiEvent_x"]))).toBeNull();
    expect(parseWampEvent("not json")).toBeNull();
    expect(parseWampEvent(JSON.stringify([8, "x", { eventType: "Update" }]))).toBeNull();
  });

  it("accepts only certificates issued for 127.0.0.1", () => {
    const cert = (cn: string, alt?: string) => ({ subject: { CN: cn }, subjectaltname: alt }) as unknown as PeerCertificate;
    expect(checkLcuServerIdentity("127.0.0.1", cert("127.0.0.1"))).toBeUndefined();
    expect(checkLcuServerIdentity("127.0.0.1", cert("riot", "DNS:localhost, IP Address:127.0.0.1"))).toBeUndefined();
    expect(checkLcuServerIdentity("127.0.0.1", cert("evil.example", "DNS:evil.example"))).toBeInstanceOf(Error);
  });
});

describe("mappers", () => {
  it("keeps only the summoner fields the UI uses", () => {
    expect(toSummoner({ puuid: "p", gameName: "푸른새벽", tagLine: "KR1", profileIconId: 29, summonerLevel: 300, accountId: 9, xpSinceLastLevel: 1 })).toEqual({
      puuid: "p",
      gameName: "푸른새벽",
      tagLine: "KR1",
      profileIconId: 29,
      summonerLevel: 300,
    });
    expect(toSummoner({})).toBeNull();
    expect(toSummoner(null)).toBeNull();
  });

  it("drops custom lobby secrets from the gameflow session", () => {
    const session = toGameflowSession({
      phase: "Lobby",
      gameData: { isCustomGame: true, password: "lobby-secret", queue: { id: 0, description: "사용자 설정" } },
      map: { id: 11, name: "소환사의 협곡", gameModeName: "소환사의 협곡" },
    });
    expect(session).toEqual({
      phase: "Lobby",
      isCustomGame: true,
      queueId: 0,
      queueDescription: "사용자 설정",
      mapId: 11,
      mapName: "소환사의 협곡",
      gameModeName: "소환사의 협곡",
    });
    expect(JSON.stringify(session)).not.toContain("lobby-secret");
    expect(toGameflowSession({})?.phase).toBe("None");
  });

  it("maps champion select players without identities", () => {
    const session = toChampSelectSession({
      localPlayerCellId: 2,
      isCustomGame: false,
      myTeam: [{ cellId: 2, team: 1, championId: 517, championPickIntent: 0, assignedPosition: "middle", puuid: "secret-puuid", summonerId: 5 }],
      theirTeam: [{ cellId: 7, team: 2, championId: 103, assignedPosition: "" }],
      timer: { phase: "BAN_PICK", adjustedTimeLeftInPhase: 25000 },
    });
    expect(session?.myTeam[0]).toEqual({ cellId: 2, team: 1, championId: 517, championPickIntent: 0, assignedPosition: "middle" });
    expect(session?.theirTeam[0].championId).toBe(103);
    expect(session?.timerPhase).toBe("BAN_PICK");
    expect(JSON.stringify(session)).not.toContain("secret-puuid");
  });
});

// A stand-in for LcuClient that the test drives by hand.
class FakeClient {
  onEvent: ((event: { uri: string; eventType: string; data: unknown }) => void) | null = null;
  onClose: ((reason: string) => void) | null = null;
  disposed = false;
  subscribed: string[] = [];
  constructor(
    readonly credentials: LcuCredentials,
    private readonly failure: Error | null,
  ) {}
  connect(uris: string[], onEvent: FakeClient["onEvent"], onClose: FakeClient["onClose"]): Promise<void> {
    this.subscribed = uris;
    this.onEvent = onEvent;
    this.onClose = onClose;
    return this.failure ? Promise.reject(this.failure) : Promise.resolve();
  }
  async getOptional(path: string): Promise<unknown> {
    if (path === LcuPath.summoner) return { puuid: "p", gameName: "푸른새벽", tagLine: "KR1", profileIconId: 1, summonerLevel: 2 };
    return null;
  }
  dispose(): void {
    this.disposed = true;
  }
}

describe("LcuConnector", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const credentials: LcuCredentials = { port: 5555, password: "pw", pid: 1 };

  const refused = () => Object.assign(new Error("connect ECONNREFUSED 127.0.0.1:5555"), { code: "ECONNREFUSED" });
  const badCertificate = () => Object.assign(new Error("unable to verify the first certificate"), { code: "UNABLE_TO_VERIFY_LEAF_SIGNATURE" });

  function setup(options: { lockfile?: () => LcuCredentials | null; failConnect?: () => Error | null; processDirectory?: () => string | null } = {}) {
    const clients: FakeClient[] = [];
    const statuses: string[] = [];
    const found: string[] = [];
    const processLookups: number[] = [];
    const connector = new LcuConnector({
      platform: "win32",
      env: {},
      pollIntervalMs: 1000,
      processLookupIntervalMs: 5000,
      startupGraceMs: 3000,
      readLockfile: async () => (options.lockfile ? options.lockfile() : null),
      findInstallDirectoryFromProcess: async () => {
        processLookups.push(Date.now());
        return options.processDirectory ? options.processDirectory() : null;
      },
      onInstallDirectoryFound: (directory) => found.push(directory),
      createClient: (creds) => {
        const client = new FakeClient(creds, options.failConnect?.() ?? null);
        clients.push(client);
        return client as unknown as LcuClient;
      },
    });
    connector.on("status", (status) => statuses.push(status.state));
    return { connector, clients, statuses, found, processLookups };
  }

  it("connects when a lockfile appears and subscribes to the three resources", async () => {
    let lockfile: LcuCredentials | null = null;
    const { connector, clients, statuses } = setup({ lockfile: () => lockfile });
    connector.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(connector.getStatus().state).toBe("searching");
    lockfile = credentials;
    await vi.advanceTimersByTimeAsync(1000);
    expect(statuses).toEqual(["connecting", "connected"]);
    expect(clients).toHaveLength(1);
    expect(clients[0].subscribed).toEqual([LcuPath.summoner, LcuPath.gameflow, LcuPath.champSelect]);
    expect(await connector.getSummoner()).toMatchObject({ gameName: "푸른새벽" });
    connector.stop();
  });

  it("emits sanitized events and maps Delete to null", async () => {
    const { connector, clients } = setup({ lockfile: () => credentials });
    const gameflow: unknown[] = [];
    const champSelect: unknown[] = [];
    connector.on("gameflow", (session) => gameflow.push(session));
    connector.on("champSelect", (session) => champSelect.push(session));
    connector.start();
    await vi.advanceTimersByTimeAsync(0);
    clients[0].onEvent?.({ uri: LcuPath.gameflow, eventType: "Update", data: { phase: "ChampSelect", gameData: { password: "x" } } });
    clients[0].onEvent?.({ uri: LcuPath.champSelect, eventType: "Delete", data: { localPlayerCellId: 1 } });
    expect(gameflow[0]).toMatchObject({ phase: "ChampSelect" });
    expect(JSON.stringify(gameflow[0])).not.toContain('"x"');
    expect(champSelect).toEqual([null]);
    connector.stop();
  });

  it("returns to searching, clears data and reconnects after the client closes", async () => {
    let lockfile: LcuCredentials | null = credentials;
    const { connector, clients, statuses } = setup({ lockfile: () => lockfile });
    const summoners: unknown[] = [];
    connector.on("summoner", (summoner) => summoners.push(summoner));
    connector.start();
    await vi.advanceTimersByTimeAsync(0);
    lockfile = null;
    clients[0].onClose?.("closed (1006)");
    expect(clients[0].disposed).toBe(true);
    expect(connector.getStatus().state).toBe("searching");
    expect(summoners).toEqual([null]);
    await expect(connector.getSummoner()).rejects.toThrow("not connected");
    lockfile = credentials;
    await vi.advanceTimersByTimeAsync(1000);
    expect(clients).toHaveLength(2);
    expect(statuses).toEqual(["connecting", "connected", "searching", "connecting", "connected"]);
    connector.stop();
  });

  it("stays connecting while a starting client refuses connections, then connects", async () => {
    let failure: (() => Error) | null = refused;
    const { connector, clients, statuses } = setup({ lockfile: () => credentials, failConnect: () => failure?.() ?? null });
    connector.start();
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(2000);
    expect(clients.length).toBeGreaterThanOrEqual(3);
    expect(clients.every((client) => client.disposed)).toBe(true);
    expect(connector.getStatus()).toEqual({ state: "connecting" });
    failure = null;
    await vi.advanceTimersByTimeAsync(1000);
    expect(statuses).toEqual(["connecting", "connected"]);
    connector.stop();
  });

  it("reports an error when refusals outlast the startup grace period", async () => {
    const { connector } = setup({ lockfile: () => credentials, failConnect: refused });
    connector.start();
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(3000);
    expect(connector.getStatus()).toEqual({ state: "error", message: "connect ECONNREFUSED 127.0.0.1:5555" });
    connector.stop();
  });

  it("reports certificate failures at once", async () => {
    const { connector } = setup({ lockfile: () => credentials, failConnect: badCertificate });
    connector.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(connector.getStatus()).toEqual({ state: "error", message: "unable to verify the first certificate" });
    connector.stop();
  });

  it("does not resend unchanged updates", async () => {
    const { connector, clients } = setup({ lockfile: () => credentials });
    const phases: unknown[] = [];
    connector.on("gameflow", (session) => phases.push(session?.phase));
    connector.start();
    await vi.advanceTimersByTimeAsync(0);
    const lobby = { phase: "Lobby", gameData: { isCustomGame: true }, map: { id: 11 } };
    for (let i = 0; i < 5; i++) clients[0].onEvent?.({ uri: LcuPath.gameflow, eventType: "Update", data: lobby });
    clients[0].onEvent?.({ uri: LcuPath.gameflow, eventType: "Update", data: { ...lobby, phase: "ChampSelect" } });
    expect(phases).toEqual(["Lobby", "ChampSelect"]);
    connector.stop();
  });

  it("throttles process lookups and remembers a found install directory", async () => {
    let lockfile: LcuCredentials | null = null;
    const { connector, found, processLookups } = setup({ lockfile: () => lockfile, processDirectory: () => "D:\\Games\\LoL" });
    connector.start();
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(3000);
    expect(processLookups).toHaveLength(1);
    expect(found).toEqual(["D:\\Games\\LoL"]);
    await vi.advanceTimersByTimeAsync(5000);
    // Same directory found again: no duplicate notification.
    expect(found).toEqual(["D:\\Games\\LoL"]);
    expect(processLookups.length).toBeGreaterThanOrEqual(2);
    lockfile = credentials;
    await vi.advanceTimersByTimeAsync(1000);
    expect(connector.getStatus().state).toBe("connected");
    connector.stop();
  });
});
