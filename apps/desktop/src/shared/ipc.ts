// Contract between the main process and the renderer. The preload script
// exposes exactly this API on window.teamgg; the renderer has no Node access.

import type { LcuChampSelectSession, LcuGameflowSession, LcuStatus, LcuSummoner } from "./lcu";

export const IpcChannel = {
  appGetInfo: "app:get-info",
  lcuGetStatus: "lcu:get-status",
  lcuGetSummoner: "lcu:get-summoner",
  lcuGetGameflow: "lcu:get-gameflow",
  lcuGetChampSelect: "lcu:get-champ-select",
  // main -> renderer pushes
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

export type Unsubscribe = () => void;

export interface TeamggDesktopApi {
  app: {
    getInfo(): Promise<AppInfo>;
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
