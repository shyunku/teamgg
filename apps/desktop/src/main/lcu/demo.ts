import { EventEmitter } from "node:events";
import type { LcuChampSelectSession, LcuGameflowPhase, LcuGameflowSession, LcuStatus, LcuSummoner } from "../../shared/lcu";
import type { LcuConnectorEvents } from "./connector";

// Synthetic League Client data for screenshots and UI work without a running
// client (TEAMGG_DESKTOP_DEMO_LCU, unpackaged builds only). Never real player data.
// The phase "offline" stands for a client that is not running.
export const demoSummoner: LcuSummoner = {
  puuid: "demo-puuid",
  gameName: "푸른새벽",
  tagLine: "KR1",
  profileIconId: 29,
  summonerLevel: 312,
};

export class DemoLcuConnector extends EventEmitter<LcuConnectorEvents> {
  private readonly status: LcuStatus;

  constructor(private readonly phase: LcuGameflowPhase | "offline" = "None") {
    super();
    this.status = { state: phase === "offline" ? "searching" : "connected" };
  }

  private get online(): boolean {
    return this.phase !== "offline";
  }

  getStatus(): LcuStatus {
    return this.status;
  }

  async getSummoner(): Promise<LcuSummoner | null> {
    if (!this.online) throw new Error("League Client is not connected");
    return demoSummoner;
  }

  async getGameflowSession(): Promise<LcuGameflowSession | null> {
    if (!this.online) throw new Error("League Client is not connected");
    return this.session();
  }

  async getChampSelectSession(): Promise<LcuChampSelectSession | null> {
    return null;
  }

  start(): void {
    setTimeout(() => {
      this.emit("status", this.status);
      if (!this.online) return;
      this.emit("summoner", demoSummoner);
      this.emit("gameflow", this.session());
    }, 0);
  }

  stop(): void {}

  private session(): LcuGameflowSession {
    return { phase: this.phase, isCustomGame: false, queueId: null, queueDescription: "", mapId: null, mapName: "", gameModeName: "" };
  }
}
