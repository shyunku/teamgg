import { useCallback, useEffect, useRef, useState } from "react";
import type { AuthState } from "../../shared/auth";
import type { AppInfo, AppSettings, WindowState } from "../../shared/ipc";
import type { LcuGameflowSession, LcuStatus, LcuSummoner } from "../../shared/lcu";
import type { HomeData, HomeErrorCode, RiotId } from "../../shared/summoner";

export interface LcuState {
  status: LcuStatus;
  summoner: LcuSummoner | null;
  gameflow: LcuGameflowSession | null;
}

/** League Client status and data, kept current from main-process pushes. */
export function useLcu(): LcuState {
  const [status, setStatus] = useState<LcuStatus>({ state: "searching" });
  const [summoner, setSummoner] = useState<LcuSummoner | null>(null);
  const [gameflow, setGameflow] = useState<LcuGameflowSession | null>(null);

  useEffect(() => {
    const { lcu } = window.teamgg;
    const unsubscribe = [lcu.onStatus(setStatus), lcu.onSummoner(setSummoner), lcu.onGameflow(setGameflow)];
    // Pushes only report changes, so read the current values once.
    void lcu.getStatus().then(async (current) => {
      setStatus(current);
      if (current.state !== "connected") return;
      const [currentSummoner, currentGameflow] = await Promise.all([
        lcu.getSummoner().catch(() => null),
        lcu.getGameflow().catch(() => null),
      ]);
      setSummoner(currentSummoner);
      setGameflow(currentGameflow);
    });
    return () => unsubscribe.forEach((stop) => stop());
  }, []);

  return { status, summoner, gameflow };
}

export function useSettings(): [AppSettings | null, (patch: Partial<AppSettings>) => void] {
  const [settings, setSettings] = useState<AppSettings | null>(null);
  useEffect(() => {
    void window.teamgg.settings.get().then(setSettings);
  }, []);
  const update = useCallback((patch: Partial<AppSettings>) => {
    void window.teamgg.settings.update(patch).then(setSettings);
  }, []);
  return [settings, update];
}

export function useWindowState(): WindowState {
  const [state, setState] = useState<WindowState>({ maximized: false });
  useEffect(() => {
    const unsubscribe = window.teamgg.window.onState(setState);
    void window.teamgg.window.getState().then(setState);
    return unsubscribe;
  }, []);
  return state;
}

export function useAppInfo(): AppInfo | null {
  const [info, setInfo] = useState<AppInfo | null>(null);
  useEffect(() => {
    void window.teamgg.app.getInfo().then(setInfo);
  }, []);
  return info;
}

/** Who is signed in to team.gg, kept current from main-process pushes. */
export function useAuth(): AuthState {
  const [state, setState] = useState<AuthState>({ status: "loading" });
  useEffect(() => {
    const unsubscribe = window.teamgg.auth.onState(setState);
    void window.teamgg.auth.getState().then(setState);
    return unsubscribe;
  }, []);
  return state;
}

export type HomeState =
  | { status: "loading" }
  | { status: "ready"; data: HomeData; renewing: boolean }
  | { status: "error"; error: HomeErrorCode; message: string };

// Profiles stay loaded while the app runs, so switching screens does not reload them.
const homeCache = new Map<string, HomeData>();
const homeKey = (id: RiotId) => `${id.gameName}#${id.tagLine}`.toLowerCase();

/** Loads a summoner's home data (cached) and refreshes it from Riot on request. */
export function useHome(id: RiotId | null): { state: HomeState; reload: () => void; renew: () => void } {
  const key = id ? homeKey(id) : "";
  // The state remembers which summoner it belongs to, so a new search never shows the previous profile.
  const [entry, setEntry] = useState<{ key: string; state: HomeState }>({ key: "", state: { status: "loading" } });
  const [attempt, setAttempt] = useState(0);
  const entryRef = useRef(entry);
  entryRef.current = entry;

  useEffect(() => {
    if (!id) return;
    const cached = homeCache.get(key);
    if (cached) {
      setEntry({ key, state: { status: "ready", data: cached, renewing: false } });
      return;
    }
    let current = true;
    setEntry({ key, state: { status: "loading" } });
    void window.teamgg.summoner.getHome(id).then((result) => {
      if (!current) return;
      if (result.ok) homeCache.set(key, result.data);
      setEntry({ key, state: result.ok ? { status: "ready", data: result.data, renewing: false } : { status: "error", error: result.error, message: result.message } });
    });
    return () => {
      current = false;
    };
  }, [key, attempt]);

  const reload = useCallback(() => {
    homeCache.delete(key);
    setAttempt((count) => count + 1);
  }, [key]);

  const renew = useCallback(() => {
    const { key: entryKey, state: previous } = entryRef.current;
    if (previous.status !== "ready" || previous.renewing) return;
    const { profile } = previous.data;
    setEntry({ key: entryKey, state: { ...previous, renewing: true } });
    void window.teamgg.summoner.renew(profile.puuid, { gameName: profile.gameName, tagLine: profile.tagLine }).then((result) => {
      if (result.ok) homeCache.set(entryKey, result.data);
      setEntry((latest) => {
        if (latest.key !== entryKey || latest.state.status !== "ready") return latest;
        // A failed refresh keeps the profile on screen; the icon can be pressed again.
        return { key: entryKey, state: result.ok ? { status: "ready", data: result.data, renewing: false } : { ...latest.state, renewing: false } };
      });
    });
  }, []);

  return { state: entry.key === key ? entry.state : { status: "loading" }, reload, renew };
}

/** Current time: every second while a countdown runs, otherwise every 30 seconds (for "3분 전"). */
export function useNow(countdown: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), countdown ? 1000 : 30_000);
    return () => window.clearInterval(timer);
  }, [countdown]);
  return now;
}

/** Riot ID of the last League Client account (for while the client is closed). */
export function useLastAccount(refreshKey: unknown): RiotId | null {
  const [account, setAccount] = useState<RiotId | null>(null);
  useEffect(() => {
    void window.teamgg.summoner.getLastAccount().then(setAccount);
  }, [refreshKey]);
  return account;
}
