import { request, Agent } from "node:https";
import type { PeerCertificate } from "node:tls";
import WebSocket from "ws";
import type { LcuCredentials } from "./discovery";
import riotRootCertificate from "./riotgames.pem?raw";

// Riot's public LCU root certificate (https://static.developer.riotgames.com/docs/lol/riotgames.pem).
// The LCU only listens on 127.0.0.1 with a certificate issued for "127.0.0.1".

/**
 * The chain is still verified against the Riot root above; this only replaces
 * Node's IP host check, which ignores the certificate's CN when it has no IP SAN.
 */
export function checkLcuServerIdentity(_host: string, certificate: PeerCertificate): Error | undefined {
  const altNames = certificate.subjectaltname ?? "";
  if (certificate.subject?.CN === "127.0.0.1" || altNames.split(", ").includes("IP Address:127.0.0.1")) return undefined;
  return new Error("League Client certificate is not issued for 127.0.0.1");
}

export class LcuRequestError extends Error {
  constructor(
    readonly method: string,
    readonly path: string,
    readonly status: number,
  ) {
    super(`LCU ${method} ${path} failed with status ${status}`);
  }
}

export type LcuEventHandler = (event: { uri: string; eventType: string; data: unknown }) => void;

const WAMP_SUBSCRIBE = 5;
const WAMP_EVENT = 8;

export class LcuClient {
  private readonly agent: Agent;
  private readonly authorization: string;
  private socket: WebSocket | null = null;

  constructor(private readonly credentials: LcuCredentials) {
    this.agent = new Agent({ ca: riotRootCertificate, checkServerIdentity: checkLcuServerIdentity, keepAlive: true });
    this.authorization = `Basic ${Buffer.from(`riot:${credentials.password}`).toString("base64")}`;
  }

  /** GET a JSON resource. Returns null for an empty body; throws LcuRequestError for non-2xx. */
  get<T = unknown>(path: string): Promise<T | null> {
    return new Promise((resolve, reject) => {
      const req = request(
        {
          host: "127.0.0.1",
          port: this.credentials.port,
          path,
          method: "GET",
          agent: this.agent,
          headers: { Authorization: this.authorization, Accept: "application/json" },
          timeout: 5000,
        },
        (res) => {
          const chunks: Buffer[] = [];
          res.on("data", (chunk: Buffer) => chunks.push(chunk));
          res.on("end", () => {
            const status = res.statusCode ?? 0;
            if (status < 200 || status >= 300) return reject(new LcuRequestError("GET", path, status));
            const text = Buffer.concat(chunks).toString("utf8");
            try {
              resolve(text ? (JSON.parse(text) as T) : null);
            } catch (error) {
              reject(error);
            }
          });
        },
      );
      req.on("timeout", () => req.destroy(new Error(`LCU GET ${path} timed out`)));
      req.on("error", reject);
      req.end();
    });
  }

  /** GET that maps 404 (resource not active, e.g. no champion select) to null. */
  async getOptional<T = unknown>(path: string): Promise<T | null> {
    try {
      return await this.get<T>(path);
    } catch (error) {
      if (error instanceof LcuRequestError && error.status === 404) return null;
      throw error;
    }
  }

  /**
   * Opens the LCU WebSocket and subscribes to JSON API events for the given URI
   * paths. Resolves once open; onClose fires exactly once when it closes or fails.
   */
  connect(uris: string[], onEvent: LcuEventHandler, onClose: (reason: string) => void): Promise<void> {
    return new Promise((resolve, reject) => {
      const socket = new WebSocket(`wss://127.0.0.1:${this.credentials.port}`, "wamp", {
        ca: riotRootCertificate,
        // ws hands this to tls.connect, which expects Error | undefined; @types/ws declares it as boolean.
        checkServerIdentity: checkLcuServerIdentity as unknown as WebSocket.ClientOptions["checkServerIdentity"],
        headers: { Authorization: this.authorization },
        handshakeTimeout: 5000,
      });
      this.socket = socket;
      let opened = false;
      let closed = false;
      // Rejects with the original error (keeping its code) when the socket never opened.
      const close = (error: Error) => {
        if (closed) return;
        closed = true;
        if (opened) onClose(error.message);
        else reject(error);
      };
      socket.on("open", () => {
        opened = true;
        for (const uri of uris) socket.send(JSON.stringify([WAMP_SUBSCRIBE, toEventName(uri)]));
        resolve();
      });
      socket.on("message", (raw) => {
        const event = parseWampEvent(raw.toString());
        if (event && uris.includes(event.uri)) onEvent(event);
      });
      socket.on("error", (error) => close(error));
      socket.on("close", (code) => close(new Error(`closed (${code})`)));
    });
  }

  dispose(): void {
    this.socket?.removeAllListeners("close");
    this.socket?.terminate();
    this.socket = null;
    this.agent.destroy();
  }
}

const STARTUP_ERROR_CODES = new Set(["ECONNREFUSED", "ECONNRESET", "EPIPE"]);

/**
 * True for failures expected while the client is still starting: the lockfile
 * exists before the port accepts connections. Certificate errors are not.
 */
export function isStartupConnectionError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const code = (error as NodeJS.ErrnoException).code;
  if (code && STARTUP_ERROR_CODES.has(code)) return true;
  return /ECONNREFUSED|ECONNRESET|socket hang up|handshake has timed out|Unexpected server response: 5\d\d/.test(error.message);
}

/** "/lol-gameflow/v1/session" -> "OnJsonApiEvent_lol-gameflow_v1_session" */
export function toEventName(uri: string): string {
  return `OnJsonApiEvent${uri.replace(/\//g, "_")}`;
}

/** Parses a WAMP event frame: [8, "OnJsonApiEvent_...", { uri, eventType, data }]. */
export function parseWampEvent(text: string): { uri: string; eventType: string; data: unknown } | null {
  try {
    const frame: unknown = JSON.parse(text);
    if (!Array.isArray(frame) || frame[0] !== WAMP_EVENT) return null;
    const payload = frame[2] as { uri?: unknown; eventType?: unknown; data?: unknown } | undefined;
    if (!payload || typeof payload.uri !== "string") return null;
    return { uri: payload.uri, eventType: typeof payload.eventType === "string" ? payload.eventType : "", data: payload.data ?? null };
  } catch {
    return null;
  }
}
