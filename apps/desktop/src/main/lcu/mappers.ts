import type {
  LcuChampSelectPlayer,
  LcuChampSelectSession,
  LcuGameflowSession,
  LcuSummoner,
} from "../../shared/lcu";

type Raw = Record<string, unknown> | null | undefined;

const str = (value: unknown): string => (typeof value === "string" ? value : "");
const num = (value: unknown, fallback = 0): number => (typeof value === "number" && Number.isFinite(value) ? value : fallback);
const obj = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};

export function toSummoner(raw: Raw): LcuSummoner | null {
  if (!raw || !str(raw.puuid)) return null;
  return {
    puuid: str(raw.puuid),
    gameName: str(raw.gameName),
    tagLine: str(raw.tagLine),
    profileIconId: num(raw.profileIconId),
    summonerLevel: num(raw.summonerLevel),
  };
}

export function toGameflowSession(raw: Raw): LcuGameflowSession | null {
  if (!raw) return null;
  const gameData = obj(raw.gameData);
  const queue = obj(gameData.queue);
  const map = obj(raw.map);
  return {
    phase: str(raw.phase) || "None",
    isCustomGame: gameData.isCustomGame === true,
    queueId: typeof queue.id === "number" ? queue.id : null,
    queueDescription: str(queue.detailedDescription) || str(queue.description),
    mapId: typeof map.id === "number" ? map.id : null,
    mapName: str(map.name),
    gameModeName: str(map.gameModeName),
  };
}

function toChampSelectPlayer(raw: unknown): LcuChampSelectPlayer {
  const player = obj(raw);
  return {
    cellId: num(player.cellId, -1),
    team: num(player.team),
    championId: num(player.championId),
    championPickIntent: num(player.championPickIntent),
    assignedPosition: str(player.assignedPosition),
  };
}

export function toChampSelectSession(raw: Raw): LcuChampSelectSession | null {
  if (!raw) return null;
  const timer = obj(raw.timer);
  const team = (value: unknown) => (Array.isArray(value) ? value.map(toChampSelectPlayer) : []);
  return {
    localPlayerCellId: num(raw.localPlayerCellId, -1),
    isCustomGame: raw.isCustomGame === true,
    myTeam: team(raw.myTeam),
    theirTeam: team(raw.theirTeam),
    timerPhase: str(timer.phase),
    timeLeftMs: num(timer.adjustedTimeLeftInPhase),
  };
}
