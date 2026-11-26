import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { AuthUser } from "../../shared/auth";

export interface TokenSet {
  accessToken: string;
  refreshToken: string;
  /** Access token expiry as unix seconds. */
  accessExpiresAt: number;
}

/** A saved login: its tokens and the account shown in the title bar. */
export interface StoredSession {
  tokens: TokenSet;
  user: AuthUser | null;
}

export interface SessionStore {
  load(): StoredSession | null;
  save(session: StoredSession): void;
  clear(): void;
}

/** The part of Electron's safeStorage the store uses (Windows DPAPI on Windows). */
export interface StringCipher {
  isEncryptionAvailable(): boolean;
  encryptString(plainText: string): Buffer;
  decryptString(encrypted: Buffer): string;
}

/** Checks a decoded session and returns it, or null when anything is missing or of the wrong type. */
export function parseStoredSession(value: unknown): StoredSession | null {
  if (typeof value !== "object" || value === null) return null;
  const { tokens, user } = value as { tokens?: unknown; user?: unknown };
  if (typeof tokens !== "object" || tokens === null) return null;
  const { accessToken, refreshToken, accessExpiresAt } = tokens as Record<string, unknown>;
  if (typeof accessToken !== "string" || typeof refreshToken !== "string" || typeof accessExpiresAt !== "number") return null;
  if (!accessToken || !refreshToken) return null;
  let parsedUser: AuthUser | null = null;
  if (typeof user === "object" && user !== null) {
    const { displayName, profileIconId } = user as Record<string, unknown>;
    if (typeof displayName === "string") {
      parsedUser = { displayName, profileIconId: typeof profileIconId === "number" ? profileIconId : null };
    }
  }
  return { tokens: { accessToken, refreshToken, accessExpiresAt }, user: parsedUser };
}

/**
 * Keeps the login in one file encrypted with the OS (safeStorage). When the OS
 * offers no encryption the login is kept in memory only and never written in plain text.
 */
export class EncryptedSessionStore implements SessionStore {
  private memory: StoredSession | null = null;

  constructor(
    private readonly file: string,
    private readonly cipher: StringCipher,
  ) {}

  load(): StoredSession | null {
    if (!this.cipher.isEncryptionAvailable()) return this.memory;
    try {
      return parseStoredSession(JSON.parse(this.cipher.decryptString(readFileSync(this.file))));
    } catch {
      return null;
    }
  }

  save(session: StoredSession): void {
    if (!this.cipher.isEncryptionAvailable()) {
      console.warn("[auth] OS encryption is unavailable; the login is kept until the app quits");
      this.memory = session;
      return;
    }
    try {
      mkdirSync(dirname(this.file), { recursive: true });
      writeFileSync(this.file, this.cipher.encryptString(JSON.stringify(session)));
    } catch (error) {
      console.warn("[auth] could not save the login", error instanceof Error ? error.message : error);
    }
  }

  clear(): void {
    this.memory = null;
    try {
      rmSync(this.file, { force: true });
    } catch (error) {
      console.warn("[auth] could not remove the saved login", error instanceof Error ? error.message : error);
    }
  }
}

/** Keeps the login for this run only (smoke tests). */
export class MemorySessionStore implements SessionStore {
  private session: StoredSession | null = null;

  load(): StoredSession | null {
    return this.session;
  }

  save(session: StoredSession): void {
    this.session = session;
  }

  clear(): void {
    this.session = null;
  }
}
