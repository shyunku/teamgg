import { createHash } from "node:crypto";
import { EventEmitter } from "node:events";
import type { AuthState, AuthUser, LoginResult } from "../../shared/auth";
import { ApiError, isRiotAuthorizeUrl, NetworkError, type AuthApi, type LoginResponse, type MeResponse, type RsoStatusResponse } from "./api";
import type { SessionStore, StoredSession, TokenSet } from "./store";

const messages = {
  empty: "아이디와 비밀번호를 입력해 주세요.",
  invalid: "아이디 또는 비밀번호가 맞지 않습니다.",
  network: "team.gg 서버에 연결하지 못했습니다. 인터넷 연결을 확인해 주세요.",
  loginFailed: "로그인하지 못했습니다. 잠시 후 다시 시도해 주세요.",
  riotFailed: "Riot 계정으로 로그인하지 못했습니다. 다시 시도해 주세요.",
  riotTimeout: "Riot 로그인 시간이 지났습니다. 다시 시도해 주세요.",
};

/** Same password hash the web sends: sha256 hex of id + password. */
export function hashPassword(userId: string, password: string): string {
  return createHash("sha256").update(userId + password, "utf8").digest("hex");
}

/** Checks the renderer's login input: two strings of sane length. */
export function parseLoginInput(value: unknown): { userId: string; password: string } | null {
  if (typeof value !== "object" || value === null) return null;
  const { userId, password } = value as Record<string, unknown>;
  if (typeof userId !== "string" || typeof password !== "string") return null;
  if (userId.length > 100 || password.length > 200) return null;
  return { userId, password };
}

/** The server no longer accepts the saved login (revoked or expired); the app is signed out. */
export class SessionEndedError extends Error {
  constructor() {
    super("The login session has ended");
    this.name = "SessionEndedError";
  }
}

export class NotSignedInError extends Error {
  constructor() {
    super("Not signed in");
    this.name = "NotSignedInError";
  }
}

export interface AuthManagerOptions {
  api: AuthApi;
  store: SessionStore;
  /** Opens Riot's sign-in page in the default browser. */
  openBrowser: (url: string) => void;
  pollIntervalMs?: number;
  /** Riot sign-in polls before giving up (150 × 2 s = 5 minutes, like the web). */
  maxPolls?: number;
  now?: () => number;
}

interface RiotFlow {
  cancelled: boolean;
  authorizeUrl: string | null;
  abort: AbortController;
}

/**
 * Owns the team.gg login of the desktop app. Tokens stay in the main process;
 * listeners get the AuthState only.
 */
export class AuthManager extends EventEmitter<{ state: [AuthState] }> {
  private state: AuthState = { status: "loading" };
  private session: StoredSession | null = null;
  /** Bumped on every sign-in and sign-out so late results of an older login are dropped. */
  private generation = 0;
  private refreshing: Promise<TokenSet> | null = null;
  private riotFlow: RiotFlow | null = null;
  private readonly pollIntervalMs: number;
  private readonly maxPolls: number;
  private readonly now: () => number;

  constructor(private readonly options: AuthManagerOptions) {
    super();
    this.pollIntervalMs = options.pollIntervalMs ?? 2000;
    this.maxPolls = options.maxPolls ?? 150;
    this.now = options.now ?? Date.now;
  }

  getState(): AuthState {
    return this.state;
  }

  /** Loads the saved login, shows its account right away and then checks it with the server. */
  async restore(): Promise<void> {
    const stored = this.options.store.load();
    if (!stored) {
      this.setState({ status: "signedOut" });
      return;
    }
    const generation = this.generation;
    this.session = stored;
    if (stored.user) this.setState({ status: "signedIn", user: stored.user });
    try {
      const user = await this.loadUser();
      if (generation === this.generation) this.setUser(user);
    } catch (error) {
      if (generation !== this.generation || error instanceof SessionEndedError) return;
      // Offline or server trouble: keep the saved login and try again on the next start.
      console.warn("[auth] could not check the saved login", error instanceof Error ? error.name : error);
      if (!stored.user) this.setState({ status: "signedIn", user: { displayName: "team.gg 계정", profileIconId: null } });
    }
  }

  async login(userId: string, password: string): Promise<LoginResult> {
    if (!userId.trim() || !password) return { ok: false, error: "invalid", message: messages.empty };
    try {
      await this.signIn(await this.options.api.login(userId, hashPassword(userId, password)));
      return { ok: true };
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) return { ok: false, error: "invalid", message: messages.invalid };
      return failure(error, messages.loginFailed);
    }
  }

  /**
   * Opens Riot's sign-in page in the browser and waits for the result. A Riot
   * account used with team.gg for the first time gets a new account right away.
   */
  async startRiot(): Promise<LoginResult> {
    this.cancelRiot();
    const flow: RiotFlow = { cancelled: false, authorizeUrl: null, abort: new AbortController() };
    this.riotFlow = flow;
    const cancelled: LoginResult = { ok: false, error: "cancelled", message: "" };
    try {
      const started = await this.options.api.rsoStart();
      if (flow.cancelled) return cancelled;
      if (!started.flowId || !isRiotAuthorizeUrl(started.authorizeUrl)) return { ok: false, error: "server", message: messages.riotFailed };
      flow.authorizeUrl = started.authorizeUrl;
      this.options.openBrowser(started.authorizeUrl);

      let networkFailures = 0;
      for (let poll = 0; poll < this.maxPolls; poll++) {
        await delay(this.pollIntervalMs, flow.abort.signal);
        if (flow.cancelled) return cancelled;
        let status: RsoStatusResponse;
        try {
          status = await this.options.api.rsoStatus(started.flowId);
          networkFailures = 0;
        } catch (error) {
          if (error instanceof NetworkError && ++networkFailures < 5) continue;
          // The server forgets a flow once it expires.
          if (error instanceof ApiError && error.status === 404) return { ok: false, error: "timeout", message: messages.riotTimeout };
          throw error;
        }
        if (flow.cancelled) return cancelled;
        if (status.status === "pending") continue;
        if (status.status === "error") return { ok: false, error: "server", message: koreanOr(status.error, messages.riotFailed) };
        if (status.status === "action_required" && status.setupToken) {
          await this.signIn(await this.options.api.rsoCompleteNew(status.setupToken));
          return { ok: true };
        }
        if (status.status === "complete" && status.login) {
          await this.signIn(status.login);
          return { ok: true };
        }
        return { ok: false, error: "server", message: messages.riotFailed };
      }
      return { ok: false, error: "timeout", message: messages.riotTimeout };
    } catch (error) {
      return failure(error, messages.riotFailed);
    } finally {
      if (this.riotFlow === flow) this.riotFlow = null;
    }
  }

  /** Opens the Riot sign-in page of the running flow again. */
  reopenRiot(): void {
    if (this.riotFlow?.authorizeUrl) this.options.openBrowser(this.riotFlow.authorizeUrl);
  }

  /** Stops waiting for Riot sign-in; the pending startRiot resolves as cancelled. */
  cancelRiot(): void {
    const flow = this.riotFlow;
    if (!flow) return;
    flow.cancelled = true;
    flow.abort.abort();
    this.riotFlow = null;
  }

  /** Signs out here and ends this login session on the server; other clients stay signed in. */
  async logout(): Promise<void> {
    const session = this.session;
    this.endSession();
    if (!session) return;
    try {
      await this.options.api.logout(session.tokens.refreshToken, session.tokens.accessToken);
    } catch (error) {
      console.warn("[auth] the server did not confirm the logout", error instanceof Error ? error.name : error);
    }
  }

  /**
   * Runs an API call with the current access token. The token is refreshed when
   * it is about to expire or the server answers 401; a refused refresh signs out.
   */
  async authorized<T>(run: (accessToken: string) => Promise<T>): Promise<T> {
    if (!this.session) throw new NotSignedInError();
    let tokens = this.session.tokens;
    if (tokens.accessExpiresAt * 1000 - this.now() < 30_000) tokens = await this.refreshTokens();
    try {
      return await run(tokens.accessToken);
    } catch (error) {
      if (!(error instanceof ApiError && error.status === 401)) throw error;
      const current = this.session?.tokens;
      // Another call may have refreshed the tokens in the meantime.
      tokens = current && current.accessToken !== tokens.accessToken ? current : await this.refreshTokens();
      return run(tokens.accessToken);
    }
  }

  private refreshTokens(): Promise<TokenSet> {
    if (this.refreshing) return this.refreshing;
    const session = this.session;
    if (!session) return Promise.reject(new NotSignedInError());
    // One refresh at a time: the server rotates the refresh token, so a second
    // concurrent refresh with the old token would be refused and sign the app out.
    const refreshing: Promise<TokenSet> = this.refreshSession(session, this.generation).finally(() => {
      if (this.refreshing === refreshing) this.refreshing = null;
    });
    this.refreshing = refreshing;
    return refreshing;
  }

  private async refreshSession(session: StoredSession, generation: number): Promise<TokenSet> {
    try {
      const next = await this.options.api.refresh(session.tokens.refreshToken);
      if (generation !== this.generation || !this.session) throw new NotSignedInError();
      const tokens: TokenSet = { accessToken: next.accessToken, refreshToken: next.refreshToken, accessExpiresAt: next.expiresIn };
      this.session = { ...this.session, tokens };
      this.options.store.save(this.session);
      return tokens;
    } catch (error) {
      if (error instanceof ApiError && error.status === 401 && generation === this.generation) {
        this.endSession();
        throw new SessionEndedError();
      }
      throw error;
    }
  }

  private async loadUser(): Promise<AuthUser> {
    return toUser(await this.authorized((accessToken) => this.options.api.me(accessToken)));
  }

  private async signIn(login: LoginResponse): Promise<void> {
    const generation = ++this.generation;
    const tokens: TokenSet = { accessToken: login.accessToken, refreshToken: login.refreshToken, accessExpiresAt: login.expiresIn };
    this.session = { tokens, user: null };
    let user: AuthUser;
    try {
      user = toUser(await this.options.api.me(tokens.accessToken));
    } catch {
      user = { displayName: login.userId, profileIconId: null };
    }
    if (generation !== this.generation || !this.session) return;
    this.setUser(user);
  }

  private setUser(user: AuthUser): void {
    if (!this.session) return;
    this.session = { ...this.session, user };
    this.options.store.save(this.session);
    this.setState({ status: "signedIn", user });
  }

  private endSession(): void {
    this.generation++;
    this.session = null;
    this.options.store.clear();
    this.setState({ status: "signedOut" });
  }

  private setState(state: AuthState): void {
    this.state = state;
    this.emit("state", state);
  }
}

function toUser(me: MeResponse): AuthUser {
  const iconId = me.riot?.profileIconId;
  return { displayName: me.displayName || me.userId, profileIconId: typeof iconId === "number" ? iconId : null };
}

function failure(error: unknown, fallback: string): LoginResult {
  if (error instanceof NetworkError) return { ok: false, error: "network", message: messages.network };
  if (error instanceof ApiError) return { ok: false, error: "server", message: koreanOr(error.message, fallback) };
  console.warn("[auth] unexpected sign-in error", error instanceof Error ? error.name : error);
  return { ok: false, error: "server", message: fallback };
}

/** Server messages are shown only when they are written for users (Korean); English ones are internal. */
function koreanOr(message: string | undefined, fallback: string): string {
  return message && /[가-힣]/.test(message) ? message : fallback;
}

function delay(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve();
      return;
    }
    const done = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal.addEventListener("abort", done, { once: true });
  });
}
