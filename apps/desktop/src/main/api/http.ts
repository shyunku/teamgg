// JSON requests to the team.gg backend from the main process. Every request names
// the client as "desktop"; the renderer never calls the backend itself.

export const defaultApiBase = "https://api.teamgg.kr/v1";
const defaultTimeoutMs = 15_000;

/** The server answered with an error status. message is the server's error text when it sent one. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

/** The server could not be reached (offline, DNS, timeout, TLS). */
export class NetworkError extends Error {
  constructor(cause: unknown) {
    super(cause instanceof Error ? cause.message : String(cause));
    this.name = "NetworkError";
  }
}

export type Fetch = (url: string, init: RequestInit) => Promise<Response>;

export interface RequestOptions {
  body?: unknown;
  accessToken?: string;
  query?: Record<string, string>;
  /** Calls that make the server ask Riot (first lookups, renew) can take long. */
  timeoutMs?: number;
}

export class TeamggHttp {
  constructor(
    private readonly fetchImpl: Fetch,
    readonly base: string = defaultApiBase,
  ) {}

  /** Sends a request to base + path (or to path itself when it is an absolute URL) and parses the JSON answer. */
  async request<T>(method: string, path: string, options: RequestOptions = {}): Promise<T> {
    const url = new URL(/^https?:\/\//.test(path) ? path : this.base + path);
    for (const [key, value] of Object.entries(options.query ?? {})) url.searchParams.set(key, value);
    const headers: Record<string, string> = { Accept: "application/json", "X-Teamgg-Client": "desktop" };
    if (options.body !== undefined) headers["Content-Type"] = "application/json";
    if (options.accessToken) headers.Authorization = `Bearer ${options.accessToken}`;

    let response: Response;
    try {
      response = await this.fetchImpl(url.toString(), {
        method,
        headers,
        body: options.body === undefined ? undefined : JSON.stringify(options.body),
        signal: AbortSignal.timeout(options.timeoutMs ?? defaultTimeoutMs),
      });
    } catch (error) {
      throw new NetworkError(error);
    }

    const text = await response.text().catch(() => "");
    const data = parseJson(text);
    if (!response.ok) {
      const error = typeof data === "object" && data !== null ? (data as { error?: unknown }).error : undefined;
      throw new ApiError(response.status, typeof error === "string" ? error : "");
    }
    return data as T;
  }
}

function parseJson(text: string): unknown {
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
