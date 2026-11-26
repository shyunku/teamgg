// team.gg backend calls used for signing in. Requests name the client as "desktop"
// (see ../api/http.ts) so the server keeps this login session apart from web and mobile ones.

import { TeamggHttp, type Fetch } from "../api/http";

export { ApiError, defaultApiBase, NetworkError, type Fetch } from "../api/http";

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

export class TeamggApi implements AuthApi {
  private readonly http: TeamggHttp;

  constructor(fetchImpl: Fetch, base?: string) {
    this.http = new TeamggHttp(fetchImpl, base);
  }

  login(userId: string, encryptedPassword: string): Promise<LoginResponse> {
    return this.http.request("POST", "/auth/login", { body: { userId, encryptedPassword } });
  }

  refresh(refreshToken: string): Promise<RefreshResponse> {
    return this.http.request("POST", "/auth/refresh", { body: { refreshToken } });
  }

  async logout(refreshToken: string, accessToken: string): Promise<void> {
    await this.http.request("POST", "/auth/logout", { body: { refreshToken }, accessToken });
  }

  me(accessToken: string): Promise<MeResponse> {
    return this.http.request("GET", "/auth/me", { accessToken });
  }

  rsoStart(): Promise<RsoStartResponse> {
    return this.http.request("POST", "/auth/rso/start");
  }

  rsoStatus(flowId: string): Promise<RsoStatusResponse> {
    return this.http.request("GET", "/auth/rso/status", { query: { flowId } });
  }

  rsoCompleteNew(setupToken: string): Promise<LoginResponse> {
    return this.http.request("POST", "/auth/rso/complete/new", { body: { setupToken } });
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
