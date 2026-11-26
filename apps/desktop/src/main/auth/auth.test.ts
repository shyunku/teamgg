import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AuthState } from "../../shared/auth";
import { ApiError, isRiotAuthorizeUrl, NetworkError, TeamggApi, type AuthApi, type LoginResponse, type RsoStatusResponse } from "./api";
import { AuthManager, hashPassword, parseLoginInput } from "./manager";
import { EncryptedSessionStore, MemorySessionStore, parseStoredSession, type StringCipher } from "./store";

const nowSeconds = () => Math.floor(Date.now() / 1000);

let issued = 0;
function loginResponse(userId = "bluedawn"): LoginResponse {
  issued += 1;
  return { uid: "uid-1", userId, accessToken: `access-${issued}`, refreshToken: `refresh-${issued}`, expiresIn: nowSeconds() + 3600 };
}

function fakeApi(overrides: Partial<AuthApi> = {}) {
  const api = {
    login: vi.fn(async () => loginResponse()),
    refresh: vi.fn(async () => {
      issued += 1;
      return { accessToken: `access-${issued}`, refreshToken: `refresh-${issued}`, expiresIn: nowSeconds() + 3600 };
    }),
    logout: vi.fn(async () => {}),
    me: vi.fn(async () => ({ userId: "bluedawn", displayName: "푸른새벽#KR1", riot: { connected: true, profileIconId: 29 } })),
    rsoStart: vi.fn(async () => ({ flowId: "flow-1", authorizeUrl: "https://auth.riotgames.com/authorize?state=x" })),
    rsoStatus: vi.fn(async (): Promise<RsoStatusResponse> => ({ status: "pending" })),
    rsoCompleteNew: vi.fn(async () => loginResponse("riot_abc")),
    ...overrides,
  };
  return api;
}

function setup(apiOverrides: Partial<AuthApi> = {}, store = new MemorySessionStore()) {
  const api = fakeApi(apiOverrides);
  const openBrowser = vi.fn();
  const manager = new AuthManager({ api, store, openBrowser, pollIntervalMs: 1, maxPolls: 20 });
  const states: AuthState[] = [];
  manager.on("state", (state) => states.push(state));
  return { api, store, openBrowser, manager, states };
}

const signedIn = { status: "signedIn", user: { displayName: "푸른새벽#KR1", profileIconId: 29 } };

describe("TeamggApi", () => {
  it("sends JSON with the desktop client header and the access token", async () => {
    const fetch = vi.fn(async () => new Response(JSON.stringify({ ok: 1 }), { status: 200 }));
    const api = new TeamggApi(fetch, "https://api.example.test/v1");
    await api.logout("refresh-token", "access-token");
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.example.test/v1/auth/logout");
    expect(init.method).toBe("POST");
    expect(init.headers).toMatchObject({ "X-Teamgg-Client": "desktop", "Content-Type": "application/json", Authorization: "Bearer access-token" });
    expect(JSON.parse(String(init.body))).toEqual({ refreshToken: "refresh-token" });

    await api.rsoStatus("a b");
    expect((fetch.mock.calls[1] as unknown as [string])[0]).toBe("https://api.example.test/v1/auth/rso/status?flowId=a+b");
  });

  it("turns error statuses and unreachable servers into typed errors", async () => {
    const refused = new TeamggApi(async () => new Response(JSON.stringify({ error: "Riot 계정 설정이 만료되었습니다." }), { status: 410 }));
    await expect(refused.rsoCompleteNew("t")).rejects.toMatchObject({ name: "ApiError", status: 410, message: "Riot 계정 설정이 만료되었습니다." });
    const empty = new TeamggApi(async () => new Response("", { status: 401 }));
    await expect(empty.refresh("r")).rejects.toMatchObject({ status: 401, message: "" });
    const offline = new TeamggApi(async () => {
      throw new TypeError("fetch failed");
    });
    await expect(offline.me("a")).rejects.toBeInstanceOf(NetworkError);
  });

  it("accepts only Riot's https sign-in page", () => {
    expect(isRiotAuthorizeUrl("https://auth.riotgames.com/authorize?client_id=x")).toBe(true);
    expect(isRiotAuthorizeUrl("http://auth.riotgames.com/authorize")).toBe(false);
    expect(isRiotAuthorizeUrl("https://auth.riotgames.com.evil.test/authorize")).toBe(false);
    expect(isRiotAuthorizeUrl("file:///C:/Windows/System32/calc.exe")).toBe(false);
    expect(isRiotAuthorizeUrl("not a url")).toBe(false);
  });
});

describe("hashPassword", () => {
  it("hashes id + password like the web (sha256 hex)", () => {
    expect(hashPassword("a", "bc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });
});

describe("AuthManager id login", () => {
  it("signs in, loads the account and saves the login", async () => {
    const { api, store, manager, states } = setup();
    expect(await manager.login("bluedawn", "pw")).toEqual({ ok: true });
    expect(api.login).toHaveBeenCalledWith("bluedawn", hashPassword("bluedawn", "pw"));
    expect(manager.getState()).toEqual(signedIn);
    expect(states).toEqual([signedIn]);
    expect(store.load()?.user).toEqual(signedIn.user);
  });

  it("reports a wrong password, empty input and an unreachable server", async () => {
    const wrong = setup({ login: vi.fn(async () => Promise.reject(new ApiError(401, "user not found"))) });
    expect(await wrong.manager.login("bluedawn", "x")).toEqual({ ok: false, error: "invalid", message: "아이디 또는 비밀번호가 맞지 않습니다." });
    expect(await wrong.manager.login(" ", "x")).toMatchObject({ ok: false, error: "invalid" });
    expect(wrong.api.login).toHaveBeenCalledTimes(1);

    const offline = setup({ login: vi.fn(async () => Promise.reject(new NetworkError(new Error("offline")))) });
    expect(await offline.manager.login("bluedawn", "x")).toMatchObject({ ok: false, error: "network" });
    const broken = setup({ login: vi.fn(async () => Promise.reject(new ApiError(500, "internal server error"))) });
    expect(await broken.manager.login("bluedawn", "x")).toEqual({ ok: false, error: "server", message: "로그인하지 못했습니다. 잠시 후 다시 시도해 주세요." });
  });

  it("falls back to the id when the account cannot be loaded", async () => {
    const { manager } = setup({ me: vi.fn(async () => Promise.reject(new NetworkError(new Error("offline")))) });
    await manager.login("bluedawn", "pw");
    expect(manager.getState()).toEqual({ status: "signedIn", user: { displayName: "bluedawn", profileIconId: null } });
  });
});

describe("AuthManager saved login", () => {
  const stored = (accessExpiresAt: number) => ({
    tokens: { accessToken: "old-access", refreshToken: "old-refresh", accessExpiresAt },
    user: { displayName: "예전이름#KR1", profileIconId: 1 },
  });

  it("starts signed out without a saved login", async () => {
    const { manager, states } = setup();
    await manager.restore();
    expect(states).toEqual([{ status: "signedOut" }]);
  });

  it("shows the saved account first, then refreshes an expired token and updates the account", async () => {
    const store = new MemorySessionStore();
    store.save(stored(nowSeconds() - 10));
    const { api, manager, states } = setup({}, store);
    await manager.restore();
    expect(api.refresh).toHaveBeenCalledWith("old-refresh");
    expect(states).toEqual([{ status: "signedIn", user: { displayName: "예전이름#KR1", profileIconId: 1 } }, signedIn]);
    expect(store.load()?.tokens.refreshToken).not.toBe("old-refresh");
  });

  it("signs out when the server refuses the saved login", async () => {
    const store = new MemorySessionStore();
    store.save(stored(nowSeconds() - 10));
    const { manager } = setup({ refresh: vi.fn(async () => Promise.reject(new ApiError(401, ""))) }, store);
    await manager.restore();
    expect(manager.getState()).toEqual({ status: "signedOut" });
    expect(store.load()).toBeNull();
  });

  it("keeps the saved login while offline", async () => {
    const store = new MemorySessionStore();
    store.save(stored(nowSeconds() + 3600));
    const { manager } = setup({ me: vi.fn(async () => Promise.reject(new NetworkError(new Error("offline")))) }, store);
    await manager.restore();
    expect(manager.getState()).toEqual({ status: "signedIn", user: { displayName: "예전이름#KR1", profileIconId: 1 } });
    expect(store.load()).not.toBeNull();
  });

  it("refreshes once for concurrent calls and retries a call refused with 401", async () => {
    // Signed in with an access token that has already expired.
    const { api, store, manager } = setup({ login: vi.fn(async () => ({ ...loginResponse(), expiresIn: nowSeconds() - 10 })) });
    await manager.login("bluedawn", "pw");
    await Promise.all([manager.authorized(async (token) => token), manager.authorized(async (token) => token)]);
    expect(api.refresh).toHaveBeenCalledTimes(1);

    let calls = 0;
    const result = await manager.authorized(async (token) => {
      calls += 1;
      if (calls === 1) throw new ApiError(401, "");
      return token;
    });
    expect(api.refresh).toHaveBeenCalledTimes(2);
    expect(result).toBe(store.load()?.tokens.accessToken);
  });
});

describe("AuthManager Riot login", () => {
  it("opens Riot sign-in and signs in when it completes", async () => {
    const statuses: RsoStatusResponse[] = [{ status: "pending" }, { status: "complete", login: loginResponse() }];
    const { api, openBrowser, manager } = setup({ rsoStatus: vi.fn(async (): Promise<RsoStatusResponse> => statuses.shift() ?? { status: "pending" }) });
    expect(await manager.startRiot()).toEqual({ ok: true });
    expect(openBrowser).toHaveBeenCalledWith("https://auth.riotgames.com/authorize?state=x");
    expect(api.rsoStatus).toHaveBeenCalledTimes(2);
    expect(manager.getState()).toEqual(signedIn);
  });

  it("signs a Riot account used for the first time up right away", async () => {
    const { api, manager } = setup({ rsoStatus: vi.fn(async (): Promise<RsoStatusResponse> => ({ status: "action_required", setupToken: "setup-1" })) });
    expect(await manager.startRiot()).toEqual({ ok: true });
    expect(api.rsoCompleteNew).toHaveBeenCalledWith("setup-1");
    expect(manager.getState().status).toBe("signedIn");
  });

  it("stops when cancelled and can reopen the page while waiting", async () => {
    const { openBrowser, manager } = setup();
    const pending = manager.startRiot();
    await vi.waitFor(() => expect(openBrowser).toHaveBeenCalledTimes(1));
    manager.reopenRiot();
    expect(openBrowser).toHaveBeenCalledTimes(2);
    manager.cancelRiot();
    expect(await pending).toEqual({ ok: false, error: "cancelled", message: "" });
    expect(manager.getState().status).toBe("loading");
    manager.reopenRiot();
    expect(openBrowser).toHaveBeenCalledTimes(2);
  });

  it("reports Riot errors, timeouts and refuses foreign sign-in pages", async () => {
    const failed = setup({ rsoStatus: vi.fn(async (): Promise<RsoStatusResponse> => ({ status: "error", error: "이미 다른 team.gg 계정에 연결된 Riot 계정입니다" })) });
    expect(await failed.manager.startRiot()).toEqual({ ok: false, error: "server", message: "이미 다른 team.gg 계정에 연결된 Riot 계정입니다" });

    const slow = setup();
    expect(await slow.manager.startRiot()).toMatchObject({ ok: false, error: "timeout" });
    expect(slow.api.rsoStatus).toHaveBeenCalledTimes(20);

    const expired = setup({ rsoStatus: vi.fn(async () => Promise.reject(new ApiError(404, "RSO login expired"))) });
    expect(await expired.manager.startRiot()).toMatchObject({ ok: false, error: "timeout" });

    const foreign = setup({ rsoStart: vi.fn(async () => ({ flowId: "f", authorizeUrl: "https://example.test/login" })) });
    expect(await foreign.manager.startRiot()).toMatchObject({ ok: false, error: "server" });
    expect(foreign.openBrowser).not.toHaveBeenCalled();
  });

  it("rides out a few network failures while polling", async () => {
    let calls = 0;
    const { manager } = setup({
      rsoStatus: vi.fn(async (): Promise<RsoStatusResponse> => {
        calls += 1;
        if (calls <= 3) throw new NetworkError(new Error("offline"));
        return { status: "complete", login: loginResponse() };
      }),
    });
    expect(await manager.startRiot()).toEqual({ ok: true });
  });
});

describe("AuthManager logout", () => {
  it("ends the server session and signs out even if the server fails", async () => {
    const { api, store, manager } = setup({ logout: vi.fn(async () => Promise.reject(new NetworkError(new Error("offline")))) });
    await manager.login("bluedawn", "pw");
    const tokens = store.load()!.tokens;
    await manager.logout();
    expect(api.logout).toHaveBeenCalledWith(tokens.refreshToken, tokens.accessToken);
    expect(manager.getState()).toEqual({ status: "signedOut" });
    expect(store.load()).toBeNull();
  });
});

describe("EncryptedSessionStore", () => {
  let dir: string | null = null;
  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
    dir = null;
  });
  // Stand-in cipher: reversible but not plain text.
  const cipher = (available = true): StringCipher => ({
    isEncryptionAvailable: () => available,
    encryptString: (text) => Buffer.from(Buffer.from(text, "utf8").toString("base64").split("").reverse().join(""), "utf8"),
    decryptString: (data) => Buffer.from(data.toString("utf8").split("").reverse().join(""), "base64").toString("utf8"),
  });
  const session = { tokens: { accessToken: "a", refreshToken: "secret-refresh", accessExpiresAt: 1 }, user: { displayName: "푸른새벽#KR1", profileIconId: 29 } };

  it("saves encrypted, loads back and clears", () => {
    dir = mkdtempSync(join(tmpdir(), "teamgg-login-"));
    const file = join(dir, "nested", "login.bin");
    const store = new EncryptedSessionStore(file, cipher());
    store.save(session);
    expect(readFileSync(file, "utf8")).not.toContain("secret-refresh");
    expect(new EncryptedSessionStore(file, cipher()).load()).toEqual(session);
    store.clear();
    expect(existsSync(file)).toBe(false);
  });

  it("never writes plain text when the OS cannot encrypt", () => {
    dir = mkdtempSync(join(tmpdir(), "teamgg-login-"));
    const file = join(dir, "login.bin");
    const store = new EncryptedSessionStore(file, cipher(false));
    store.save(session);
    expect(existsSync(file)).toBe(false);
    expect(store.load()).toEqual(session);
  });

  it("ignores a broken or foreign file", () => {
    dir = mkdtempSync(join(tmpdir(), "teamgg-login-"));
    const file = join(dir, "login.bin");
    writeFileSync(file, "garbage");
    expect(new EncryptedSessionStore(file, cipher()).load()).toBeNull();
    expect(parseStoredSession({ tokens: { accessToken: "a", refreshToken: 1, accessExpiresAt: 1 } })).toBeNull();
    expect(parseStoredSession({ tokens: { accessToken: "a", refreshToken: "r", accessExpiresAt: 1 }, user: { displayName: 3 } })).toEqual({
      tokens: { accessToken: "a", refreshToken: "r", accessExpiresAt: 1 },
      user: null,
    });
  });
});

describe("parseLoginInput", () => {
  it("accepts two strings of sane length only", () => {
    expect(parseLoginInput({ userId: "bluedawn", password: "pw" })).toEqual({ userId: "bluedawn", password: "pw" });
    expect(parseLoginInput({ userId: "bluedawn" })).toBeNull();
    expect(parseLoginInput({ userId: "x".repeat(101), password: "pw" })).toBeNull();
    expect(parseLoginInput("bluedawn")).toBeNull();
  });
});
