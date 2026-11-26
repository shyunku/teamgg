// Contract between the main process and the renderer. The preload script
// exposes exactly this API on window.teamgg; the renderer has no Node access.

import type { AuthState, LoginResult } from "./auth";
import type { LcuChampSelectSession, LcuGameflowSession, LcuStatus, LcuSummoner } from "./lcu";
import type { HomeResult, RiotId, SummonerSuggestion } from "./summoner";

export const IpcChannel = {
  appGetInfo: "app:get-info",
  settingsGet: "settings:get",
  settingsUpdate: "settings:update",
  windowMinimize: "window:minimize",
  windowToggleMaximize: "window:toggle-maximize",
  windowClose: "window:close",
  windowGetState: "window:get-state",
  authGetState: "auth:get-state",
  authLogin: "auth:login",
  authRiotStart: "auth:riot-start",
  authRiotReopen: "auth:riot-reopen",
  authRiotCancel: "auth:riot-cancel",
  authLogout: "auth:logout",
  summonerGetHome: "summoner:get-home",
  summonerRenew: "summoner:renew",
  summonerSearch: "summoner:search",
  summonerGetLastAccount: "summoner:get-last-account",
  lcuGetStatus: "lcu:get-status",
  lcuGetSummoner: "lcu:get-summoner",
  lcuGetGameflow: "lcu:get-gameflow",
  lcuGetChampSelect: "lcu:get-champ-select",
  // main -> renderer pushes
  windowState: "window:state",
  authState: "auth:state",
  lcuStatus: "lcu:status",
  lcuSummoner: "lcu:summoner",
  lcuGameflow: "lcu:gameflow",
  lcuChampSelect: "lcu:champ-select",
} as const;

export interface AppInfo {
  version: string;
  platform: NodeJS.Platform;
  electron: string;
}

export interface AppSettings {
  /** Closing the window hides it to the tray instead of quitting. */
  closeToTray: boolean;
  /** Bring the window forward (without taking focus) when champion select starts. */
  showOnChampSelect: boolean;
  /** The full-window login of the first launch is done (skipped or signed in); later logins use the popup. */
  firstRunDone: boolean;
}

export const defaultSettings: AppSettings = {
  closeToTray: true,
  showOnChampSelect: true,
  firstRunDone: false,
};

export interface WindowState {
  maximized: boolean;
}

export type Unsubscribe = () => void;

export interface TeamggDesktopApi {
  app: {
    getInfo(): Promise<AppInfo>;
  };
  settings: {
    get(): Promise<AppSettings>;
    /** Applies the given fields and resolves with the saved settings. */
    update(patch: Partial<AppSettings>): Promise<AppSettings>;
  };
  /** The app draws its own title bar, so the window buttons go through here. */
  window: {
    minimize(): Promise<void>;
    toggleMaximize(): Promise<void>;
    /** Closes the window; it hides to the tray when closeToTray is on. */
    close(): Promise<void>;
    getState(): Promise<WindowState>;
    onState(listener: (state: WindowState) => void): Unsubscribe;
  };
  /** team.gg account. Tokens stay in the main process; the page only learns who is signed in. */
  auth: {
    getState(): Promise<AuthState>;
    onState(listener: (state: AuthState) => void): Unsubscribe;
    login(userId: string, password: string): Promise<LoginResult>;
    /** Opens Riot sign-in in the default browser and resolves when it finishes, fails or is cancelled. */
    riotStart(): Promise<LoginResult>;
    /** Opens the Riot sign-in page of the running attempt again. */
    riotReopen(): Promise<void>;
    riotCancel(): Promise<void>;
    logout(): Promise<void>;
  };
  /** Summoner profiles from the team.gg backend for the home screen. */
  summoner: {
    getHome(id: RiotId): Promise<HomeResult>;
    /** Refreshes the summoner from Riot and resolves with the new profile. */
    renew(puuid: string, id: RiotId): Promise<HomeResult>;
    /** Up to 5 summoners stored on team.gg whose name matches. */
    search(keyword: string): Promise<SummonerSuggestion[]>;
    /** Riot ID of the last League Client account, shown while the client is closed. */
    getLastAccount(): Promise<RiotId | null>;
  };
  /** League Client data. Getters reject while the client is not connected. */
  lcu: {
    getStatus(): Promise<LcuStatus>;
    getSummoner(): Promise<LcuSummoner | null>;
    getGameflow(): Promise<LcuGameflowSession | null>;
    getChampSelect(): Promise<LcuChampSelectSession | null>;
    onStatus(listener: (status: LcuStatus) => void): Unsubscribe;
    onSummoner(listener: (summoner: LcuSummoner | null) => void): Unsubscribe;
    onGameflow(listener: (session: LcuGameflowSession | null) => void): Unsubscribe;
    onChampSelect(listener: (session: LcuChampSelectSession | null) => void): Unsubscribe;
  };
}
