// League Client data as the renderer sees it. The main process maps raw LCU
// responses into these shapes and drops everything else (for example custom
// lobby passwords), so the renderer only gets what the UI needs.

export type LcuConnectionState = "searching" | "connecting" | "connected" | "error";

export interface LcuStatus {
  state: LcuConnectionState;
  /** Set for "error": why the last connection attempt failed. */
  message?: string;
}

export interface LcuSummoner {
  puuid: string;
  gameName: string;
  tagLine: string;
  profileIconId: number;
  summonerLevel: number;
}

/** Known LCU gameflow phases; the client may add others. */
export type LcuGameflowPhase =
  | "None"
  | "Lobby"
  | "Matchmaking"
  | "CheckedIntoTournament"
  | "ReadyCheck"
  | "ChampSelect"
  | "GameStart"
  | "FailedToLaunch"
  | "InProgress"
  | "Reconnect"
  | "WaitingForStats"
  | "PreEndOfGame"
  | "EndOfGame"
  | (string & {});

export interface LcuGameflowSession {
  phase: LcuGameflowPhase;
  isCustomGame: boolean;
  queueId: number | null;
  queueDescription: string;
  mapId: number | null;
  mapName: string;
  gameModeName: string;
}

export interface LcuChampSelectPlayer {
  cellId: number;
  team: number;
  championId: number;
  championPickIntent: number;
  /** "top" | "jungle" | "middle" | "bottom" | "utility" | "" */
  assignedPosition: string;
}

export interface LcuChampSelectSession {
  localPlayerCellId: number;
  isCustomGame: boolean;
  myTeam: LcuChampSelectPlayer[];
  theirTeam: LcuChampSelectPlayer[];
  timerPhase: string;
  timeLeftMs: number;
}
