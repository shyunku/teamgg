import { useCallback, useEffect, useState } from "react";
import type { AuthState } from "../../shared/auth";
import type { AppInfo, AppSettings, WindowState } from "../../shared/ipc";
import type { LcuGameflowSession, LcuStatus, LcuSummoner } from "../../shared/lcu";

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
