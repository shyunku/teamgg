// Contract between the main process and the renderer. The preload script
// exposes exactly this API on window.teamgg; the renderer has no Node access.

import type { LcuChampSelectSession, LcuGameflowSession, LcuStatus, LcuSummoner } from "./lcu";

export const IpcChannel = {
  appGetInfo: "app:get-info",
  settingsGet: "settings:get",
  settingsUpdate: "settings:update",
  windowMinimize: "window:minimize",
  windowToggleMaximize: "window:toggle-maximize",
  windowClose: "window:close",
  windowGetState: "window:get-state",
  lcuGetStatus: "lcu:get-status",
  lcuGetSummoner: "lcu:get-summoner",
  lcuGetGameflow: "lcu:get-gameflow",
  lcuGetChampSelect: "lcu:get-champ-select",
  // main -> renderer pushes
  windowState: "window:state",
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
}

export const defaultSettings: AppSettings = {
  closeToTray: true,
  showOnChampSelect: true,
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
