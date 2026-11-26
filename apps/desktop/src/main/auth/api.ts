// team.gg backend calls used for signing in. Every request names the client as
// "desktop" so the server keeps this login session apart from web and mobile ones.

export const defaultApiBase = "https://api.teamgg.kr/v1";
const requestTimeoutMs = 15_000;

/** The server answered with an error status. message is the server's error text when it sent one. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

/** The server could not be reached (offline, DNS, timeout, TLS). */
export class NetworkError extends Error {
  constructor(cause: unknown) {
    super(cause instanceof Error ? cause.message : String(cause));
    this.name = "NetworkError";
  }
}

export interface LoginResponse {
  uid: string;
  userId: string;
  accessToken: string;
  refreshToken: string;
  /** Access token expiry as unix seconds (the server names it expiresIn). */
  expiresIn: number;
}

export interface RefreshResponse {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
}

export interface MeResponse {
  userId: string;
  displayName: string;
  riot?: { connected?: boolean; profileIconId?: number };
}

export interface RsoStartResponse {
  flowId: string;
  authorizeUrl: string;
}

export type RsoStatusResponse =
  | { status: "pending" }
  | { status: "error"; error?: string }
  | { status: "action_required"; setupToken: string; riotDisplayName?: string }
  | { status: "complete"; login: LoginResponse };

/** The backend calls the sign-in flow needs (the real API or demo data). */
export interface AuthApi {
  login(userId: string, encryptedPassword: string): Promise<LoginResponse>;
  refresh(refreshToken: string): Promise<RefreshResponse>;
  logout(refreshToken: string, accessToken: string): Promise<void>;
  me(accessToken: string): Promise<MeResponse>;
  rsoStart(): Promise<RsoStartResponse>;
  rsoStatus(flowId: string): Promise<RsoStatusResponse>;
  /** Creates a team.gg account for a Riot account used for the first time and signs it in. */
  rsoCompleteNew(setupToken: string): Promise<LoginResponse>;
}

export type Fetch = (url: string, init: RequestInit) => Promise<Response>;

interface RequestOptions {
  body?: unknown;
  accessToken?: string;
  query?: Record<string, string>;
}

export class TeamggApi implements AuthApi {
  constructor(
    private readonly fetchImpl: Fetch,
    private readonly base: string = defaultApiBase,
  ) {}

  login(userId: string, encryptedPassword: string): Promise<LoginResponse> {
    return this.request("POST", "/auth/login", { body: { userId, encryptedPassword } });
  }

  refresh(refreshToken: string): Promise<RefreshResponse> {
    return this.request("POST", "/auth/refresh", { body: { refreshToken } });
  }

  async logout(refreshToken: string, accessToken: string): Promise<void> {
    await this.request("POST", "/auth/logout", { body: { refreshToken }, accessToken });
  }

  me(accessToken: string): Promise<MeResponse> {
    return this.request("GET", "/auth/me", { accessToken });
  }

  rsoStart(): Promise<RsoStartResponse> {
    return this.request("POST", "/auth/rso/start");
  }

  rsoStatus(flowId: string): Promise<RsoStatusResponse> {
    return this.request("GET", "/auth/rso/status", { query: { flowId } });
  }

  rsoCompleteNew(setupToken: string): Promise<LoginResponse> {
    return this.request("POST", "/auth/rso/complete/new", { body: { setupToken } });
  }

  private async request<T>(method: string, path: string, options: RequestOptions = {}): Promise<T> {
    const url = new URL(this.base + path);
    for (const [key, value] of Object.entries(options.query ?? {})) url.searchParams.set(key, value);
    const headers: Record<string, string> = { Accept: "application/json", "X-Teamgg-Client": "desktop" };
    if (options.body !== undefined) headers["Content-Type"] = "application/json";
    if (options.accessToken) headers.Authorization = `Bearer ${options.accessToken}`;

    let response: Response;
    try {
      response = await this.fetchImpl(url.toString(), {
        method,
        headers,
        body: options.body === undefined ? undefined : JSON.stringify(options.body),
        signal: AbortSignal.timeout(requestTimeoutMs),
      });
    } catch (error) {
      throw new NetworkError(error);
    }

    const text = await response.text().catch(() => "");
    const data = parseJson(text);
    if (!response.ok) {
      const serverMessage = typeof data === "object" && data !== null && typeof (data as { error?: unknown }).error === "string" ? (data as { error: string }).error : "";
      throw new ApiError(response.status, serverMessage);
    }
    return data as T;
  }
}

function parseJson(text: string): unknown {
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** Only Riot's own sign-in page may be opened from an RSO start response. */
export function isRiotAuthorizeUrl(raw: string): boolean {
  try {
    const url = new URL(raw);
    return url.protocol === "https:" && url.hostname === "auth.riotgames.com";
  } catch {
    return false;
  }
}
