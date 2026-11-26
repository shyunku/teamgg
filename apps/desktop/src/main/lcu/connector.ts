import { EventEmitter } from "node:events";
import type { LcuChampSelectSession, LcuGameflowSession, LcuStatus, LcuSummoner } from "../../shared/lcu";
import { isStartupConnectionError, LcuClient } from "./client";
import { defaultInstallDirectories, findInstallDirectoryFromProcess, readLockfile, type LcuCredentials } from "./discovery";
import { toChampSelectSession, toGameflowSession, toSummoner } from "./mappers";

export const LcuPath = {
  summoner: "/lol-summoner/v1/current-summoner",
  gameflow: "/lol-gameflow/v1/session",
  champSelect: "/lol-champ-select/v1/session",
} as const;

export interface LcuConnectorEvents {
  status: [LcuStatus];
  summoner: [LcuSummoner | null];
  gameflow: [LcuGameflowSession | null];
  champSelect: [LcuChampSelectSession | null];
}

export interface LcuConnectorOptions {
  platform?: NodeJS.Platform;
  env?: NodeJS.ProcessEnv;
  /** A directory found earlier (e.g. remembered from the last run). */
  knownInstallDirectory?: string | null;
  onInstallDirectoryFound?: (directory: string) => void;
  /** Lockfile check interval while the client is not running. */
  pollIntervalMs?: number;
  /** Minimum gap between the slower process command-line lookups. */
  processLookupIntervalMs?: number;
  /**
   * How long refused connections count as the client still starting (status
   * "connecting") before they are reported as "error".
   */
  startupGraceMs?: number;
  // Injectable for tests.
  readLockfile?: typeof readLockfile;
  findInstallDirectoryFromProcess?: typeof findInstallDirectoryFromProcess;
  createClient?: (credentials: LcuCredentials) => LcuClient;
}

/**
 * Finds the running League Client, keeps one connection to it and reconnects
 * after the client restarts. Emits typed, sanitized data for the renderer.
 */
export class LcuConnector extends EventEmitter<LcuConnectorEvents> {
  private status: LcuStatus = { state: "searching" };
  private client: LcuClient | null = null;
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  private lastProcessLookup = 0;
  private failingSince: number | null = null;
  /** Last value sent per data event, serialized, so unchanged LCU updates are not re-sent. */
  private readonly lastSent = new Map<"summoner" | "gameflow" | "champSelect", string>();
  private installDirectory: string | null;
  private readonly options: Required<Omit<LcuConnectorOptions, "knownInstallDirectory" | "onInstallDirectoryFound">> &
    Pick<LcuConnectorOptions, "onInstallDirectoryFound">;

  constructor(options: LcuConnectorOptions = {}) {
    super();
    this.installDirectory = options.knownInstallDirectory ?? null;
    this.options = {
      platform: options.platform ?? process.platform,
      env: options.env ?? process.env,
      pollIntervalMs: options.pollIntervalMs ?? 2000,
      processLookupIntervalMs: options.processLookupIntervalMs ?? 10000,
      startupGraceMs: options.startupGraceMs ?? 30000,
      readLockfile: options.readLockfile ?? readLockfile,
      findInstallDirectoryFromProcess: options.findInstallDirectoryFromProcess ?? findInstallDirectoryFromProcess,
      createClient: options.createClient ?? ((credentials) => new LcuClient(credentials)),
      onInstallDirectoryFound: options.onInstallDirectoryFound,
    };
  }

  getStatus(): LcuStatus {
    return this.status;
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.schedule(0);
  }

  stop(): void {
    this.running = false;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.client?.dispose();
    this.client = null;
  }

  async getSummoner(): Promise<LcuSummoner | null> {
    return toSummoner(await this.requireClient().getOptional(LcuPath.summoner));
  }

  async getGameflowSession(): Promise<LcuGameflowSession | null> {
    return toGameflowSession(await this.requireClient().getOptional(LcuPath.gameflow));
  }

  async getChampSelectSession(): Promise<LcuChampSelectSession | null> {
    return toChampSelectSession(await this.requireClient().getOptional(LcuPath.champSelect));
  }

  private requireClient(): LcuClient {
    if (!this.client || this.status.state !== "connected") throw new Error("League Client is not connected");
    return this.client;
  }

  private setStatus(status: LcuStatus): void {
    if (this.status.state === status.state && this.status.message === status.message) return;
    this.status = status;
    this.emit("status", status);
  }

  private schedule(delayMs: number): void {
    if (!this.running) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.tick(), delayMs);
  }

  private async tick(): Promise<void> {
    this.timer = null;
    if (!this.running || this.client) return;
    const credentials = await this.findCredentials();
    if (!this.running) return;
    if (!credentials) {
      this.failingSince = null;
      this.setStatus({ state: "searching" });
      return this.schedule(this.options.pollIntervalMs);
    }
    await this.connect(credentials);
  }

  private async findCredentials(): Promise<LcuCredentials | null> {
    const directories = [
      ...(this.installDirectory ? [this.installDirectory] : []),
      ...defaultInstallDirectories(this.options.platform, this.options.env),
    ];
    for (const directory of new Set(directories)) {
      const credentials = await this.options.readLockfile(directory);
      if (credentials) return credentials;
    }
    // The lockfile is not in a known place: ask the OS where the client runs from.
    const now = Date.now();
    if (now - this.lastProcessLookup < this.options.processLookupIntervalMs) return null;
    this.lastProcessLookup = now;
    const directory = await this.options.findInstallDirectoryFromProcess(this.options.platform);
    if (!directory || directory === this.installDirectory) return null;
    this.installDirectory = directory;
    this.options.onInstallDirectoryFound?.(directory);
    return this.options.readLockfile(directory);
  }

  private async connect(credentials: LcuCredentials): Promise<void> {
    this.setStatus({ state: "connecting" });
    const client = this.options.createClient(credentials);
    this.client = client;
    try {
      await client.connect(
        [LcuPath.summoner, LcuPath.gameflow, LcuPath.champSelect],
        (event) => this.onEvent(event),
        () => this.onDisconnect(client),
      );
    } catch (error) {
      client.dispose();
      if (this.client === client) this.client = null;
      // The lockfile appears seconds before the port accepts connections, so refused
      // connections stay "connecting" for a while; anything else is an error at once.
      const now = Date.now();
      this.failingSince ??= now;
      const stillStarting = isStartupConnectionError(error) && now - this.failingSince < this.options.startupGraceMs;
      this.setStatus(
        stillStarting ? { state: "connecting" } : { state: "error", message: error instanceof Error ? error.message : String(error) },
      );
      return this.schedule(this.options.pollIntervalMs);
    }
    if (!this.running || this.client !== client) return client.dispose();
    this.failingSince = null;
    this.setStatus({ state: "connected" });
  }

  private onDisconnect(client: LcuClient): void {
    if (this.client !== client) return;
    client.dispose();
    this.client = null;
    this.setStatus({ state: "searching" });
    this.emitIfChanged("summoner", null);
    this.emitIfChanged("gameflow", null);
    this.emitIfChanged("champSelect", null);
    this.schedule(this.options.pollIntervalMs);
  }

  private onEvent(event: { uri: string; eventType: string; data: unknown }): void {
    const data = event.eventType === "Delete" ? null : (event.data as Record<string, unknown> | null);
    if (event.uri === LcuPath.summoner) this.emitIfChanged("summoner", toSummoner(data));
    else if (event.uri === LcuPath.gameflow) this.emitIfChanged("gameflow", toGameflowSession(data));
    else if (event.uri === LcuPath.champSelect) this.emitIfChanged("champSelect", toChampSelectSession(data));
  }

  // The LCU repeats identical updates (e.g. five Lobby events when a lobby opens).
  private emitIfChanged<K extends "summoner" | "gameflow" | "champSelect">(name: K, value: LcuConnectorEvents[K][0]): void {
    const serialized = JSON.stringify(value);
    if (this.lastSent.get(name) === serialized) return;
    this.lastSent.set(name, serialized);
    (this.emit as (event: K, payload: LcuConnectorEvents[K][0]) => boolean)(name, value);
  }
}
