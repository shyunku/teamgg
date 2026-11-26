import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { RiotId } from "../../shared/summoner";

/**
 * Remembers the Riot ID of the last League Client account, so the home screen can
 * show it while the client is closed. Without a file it is kept in memory only.
 */
export class LastAccountStore {
  private current: RiotId | null;

  constructor(private readonly file: string | null) {
    this.current = this.load();
  }

  get(): RiotId | null {
    return this.current ? { ...this.current } : null;
  }

  remember(id: RiotId): void {
    if (!id.gameName || !id.tagLine) return;
    if (this.current?.gameName === id.gameName && this.current.tagLine === id.tagLine) return;
    this.current = { gameName: id.gameName, tagLine: id.tagLine };
    if (!this.file) return;
    try {
      mkdirSync(dirname(this.file), { recursive: true });
      writeFileSync(this.file, JSON.stringify(this.current), "utf8");
    } catch (error) {
      console.warn("[summoner] could not remember the client account", error instanceof Error ? error.message : error);
    }
  }

  private load(): RiotId | null {
    if (!this.file) return null;
    try {
      return parseRiotId(JSON.parse(readFileSync(this.file, "utf8")));
    } catch {
      return null;
    }
  }
}

/** Checks a Riot ID from a file or the renderer: two non-empty strings of sane length. */
export function parseRiotId(value: unknown): RiotId | null {
  if (typeof value !== "object" || value === null) return null;
  const { gameName, tagLine } = value as Record<string, unknown>;
  if (typeof gameName !== "string" || typeof tagLine !== "string") return null;
  if (!gameName.trim() || !tagLine.trim() || gameName.length > 64 || tagLine.length > 16) return null;
  return { gameName, tagLine };
}
