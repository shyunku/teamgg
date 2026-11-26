import type { TeamggDesktopApi } from "../../shared/ipc";

declare global {
  interface Window {
    teamgg: TeamggDesktopApi;
  }
}

export {};
