import { ApiError, type AuthApi, type LoginResponse, type MeResponse, type RefreshResponse, type RsoStartResponse, type RsoStatusResponse } from "./api";
import { hashPassword } from "./manager";

/** Synthetic account for screen captures: id "bluedawn", password "demo". */
export const demoCredentials = { userId: "bluedawn", password: "demo" };

/**
 * Stand-in for the team.gg API in screen captures. It never touches the network:
 * the demo id/password signs in, anything else is refused, and Riot sign-in stays pending.
 */
export class DemoAuthApi implements AuthApi {
  private issued = 0;

  async login(userId: string, encryptedPassword: string): Promise<LoginResponse> {
    if (userId !== demoCredentials.userId || encryptedPassword !== hashPassword(demoCredentials.userId, demoCredentials.password)) {
      throw new ApiError(401, "user not found");
    }
    return { uid: "demo-uid", userId, ...this.tokens() };
  }

  async refresh(): Promise<RefreshResponse> {
    return this.tokens();
  }

  async logout(): Promise<void> {}

  async me(): Promise<MeResponse> {
    return { userId: demoCredentials.userId, displayName: "푸른새벽#KR1", riot: { connected: true, profileIconId: 29 } };
  }

  async rsoStart(): Promise<RsoStartResponse> {
    return { flowId: "demo-flow", authorizeUrl: "https://auth.riotgames.com/authorize?client_id=demo" };
  }

  async rsoStatus(): Promise<RsoStatusResponse> {
    return { status: "pending" };
  }

  async rsoCompleteNew(): Promise<LoginResponse> {
    throw new ApiError(410, "Riot 계정 설정이 만료되었습니다. 다시 인증해주세요");
  }

  private tokens() {
    this.issued += 1;
    return { accessToken: `demo-access-${this.issued}`, refreshToken: `demo-refresh-${this.issued}`, expiresIn: Math.floor(Date.now() / 1000) + 3600 };
  }
}
