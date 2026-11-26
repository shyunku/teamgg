// team.gg account state shared by the main process and the renderer. Tokens
// never leave the main process; the renderer only sees who is signed in.

export interface AuthUser {
  /** Primary Riot ID (name#tag) when a Riot account is linked, otherwise the team.gg id. */
  displayName: string;
  /** Profile icon of the primary Riot account, when known. */
  profileIconId: number | null;
}

export type AuthState =
  /** Reading the saved login at startup. */
  | { status: "loading" }
  | { status: "signedOut" }
  | { status: "signedIn"; user: AuthUser };

export type LoginErrorCode =
  /** Wrong id or password. */
  | "invalid"
  /** The server could not be reached. */
  | "network"
  /** The server or Riot sign-in reported an error. */
  | "server"
  /** Riot sign-in was not finished in time. */
  | "timeout"
  /** The user cancelled Riot sign-in (or started another one). */
  | "cancelled";

export type LoginResult = { ok: true } | { ok: false; error: LoginErrorCode; message: string };
