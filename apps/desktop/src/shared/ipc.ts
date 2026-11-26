// Contract between the main process and the renderer. The preload script
// exposes exactly this API on window.teamgg; the renderer has no Node access.

export const IpcChannel = {
  appGetInfo: "app:get-info",
} as const;

export interface AppInfo {
  version: string;
  platform: NodeJS.Platform;
  electron: string;
}

export interface TeamggDesktopApi {
  app: {
    getInfo(): Promise<AppInfo>;
  };
}
