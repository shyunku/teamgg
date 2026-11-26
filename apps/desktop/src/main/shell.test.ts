import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { defaultSettings } from "../shared/ipc";
import type { LcuGameflowSession } from "../shared/lcu";
import { createChampSelectWatcher } from "./champSelect";
import { sanitizeSettings, SettingsStore } from "./settings";

const session = (phase: string): LcuGameflowSession => ({
  phase,
  isCustomGame: false,
  queueId: null,
  queueDescription: "",
  mapId: null,
  mapName: "",
  gameModeName: "",
});

describe("sanitizeSettings", () => {
  it("keeps known boolean fields and drops everything else", () => {
    expect(sanitizeSettings({ closeToTray: false, showOnChampSelect: "yes", extra: true })).toEqual({
      ...defaultSettings,
      closeToTray: false,
    });
  });

  it("falls back to the base for non-objects", () => {
    expect(sanitizeSettings(null)).toEqual(defaultSettings);
    expect(sanitizeSettings("closeToTray", { closeToTray: false, showOnChampSelect: false, firstRunDone: true })).toEqual({
      closeToTray: false,
      showOnChampSelect: false,
      firstRunDone: true,
    });
  });
});

describe("SettingsStore", () => {
  let dir: string | null = null;
  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
    dir = null;
  });

  it("uses defaults without a file, then saves and reloads updates", () => {
    dir = mkdtempSync(join(tmpdir(), "teamgg-settings-"));
    const file = join(dir, "nested", "settings.json");
    const store = new SettingsStore(file);
    expect(store.get()).toEqual(defaultSettings);
    expect(store.update({ closeToTray: false })).toEqual({ ...defaultSettings, closeToTray: false });
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({ ...defaultSettings, closeToTray: false });
    expect(new SettingsStore(file).get()).toEqual({ ...defaultSettings, closeToTray: false });
  });

  it("keeps settings in memory without a file", () => {
    const store = new SettingsStore(null);
    expect(store.update({ firstRunDone: true })).toEqual({ ...defaultSettings, firstRunDone: true });
    expect(new SettingsStore(null).get()).toEqual(defaultSettings);
  });

  it("ignores a broken file", () => {
    dir = mkdtempSync(join(tmpdir(), "teamgg-settings-"));
    const file = join(dir, "settings.json");
    writeFileSync(file, "{not json", "utf8");
    expect(new SettingsStore(file).get()).toEqual(defaultSettings);
  });
});

describe("createChampSelectWatcher", () => {
  it("brings the window forward once per champion select start", () => {
    const bringForward = vi.fn();
    const onGameflow = createChampSelectWatcher(() => true, bringForward);
    onGameflow(session("Lobby"));
    onGameflow(session("ChampSelect"));
    onGameflow(session("ChampSelect"));
    expect(bringForward).toHaveBeenCalledTimes(1);
    onGameflow(session("Lobby"));
    onGameflow(session("ChampSelect"));
    expect(bringForward).toHaveBeenCalledTimes(2);
  });

  it("does nothing while the setting is off", () => {
    const bringForward = vi.fn();
    let enabled = false;
    const onGameflow = createChampSelectWatcher(() => enabled, bringForward);
    onGameflow(session("ChampSelect"));
    expect(bringForward).not.toHaveBeenCalled();
    enabled = true;
    onGameflow(session("ChampSelect"));
    expect(bringForward).not.toHaveBeenCalled();
    onGameflow(null);
    onGameflow(session("ChampSelect"));
    expect(bringForward).toHaveBeenCalledTimes(1);
  });
});
