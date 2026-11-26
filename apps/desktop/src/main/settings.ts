import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { defaultSettings, type AppSettings } from "../shared/ipc";

/**
 * Copies the known boolean fields from value over base. Anything else (unknown
 * keys, wrong types from an old or hand-edited file, renderer input) is ignored.
 */
export function sanitizeSettings(value: unknown, base: AppSettings = defaultSettings): AppSettings {
  const source = typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
  const result: AppSettings = { ...base };
  for (const key of Object.keys(defaultSettings) as (keyof AppSettings)[]) {
    const field = source[key];
    if (typeof field === "boolean") result[key] = field;
  }
  return result;
}

/** App settings kept as JSON in the user data folder (or in memory only when file is null). */
export class SettingsStore {
  private current: AppSettings;

  constructor(private readonly file: string | null) {
    this.current = this.load();
  }

  get(): AppSettings {
    return { ...this.current };
  }

  update(patch: unknown): AppSettings {
    this.current = sanitizeSettings(patch, this.current);
    this.save();
    return this.get();
  }

  private load(): AppSettings {
    if (!this.file) return { ...defaultSettings };
    try {
      return sanitizeSettings(JSON.parse(readFileSync(this.file, "utf8")));
    } catch {
      return { ...defaultSettings };
    }
  }

  private save(): void {
    if (!this.file) return;
    try {
      mkdirSync(dirname(this.file), { recursive: true });
      writeFileSync(this.file, JSON.stringify(this.current, null, 2), "utf8");
    } catch (error) {
      console.warn("[settings] could not save settings", error);
    }
  }
}
