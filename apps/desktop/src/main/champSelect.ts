import type { LcuGameflowSession } from "../shared/lcu";

/**
 * Returns a gameflow listener that calls bringForward once each time champion
 * select starts, while isEnabled() is true. Repeated ChampSelect updates do not
 * trigger it again.
 */
export function createChampSelectWatcher(
  isEnabled: () => boolean,
  bringForward: () => void,
): (session: LcuGameflowSession | null) => void {
  let lastPhase: string | null = null;
  return (session) => {
    const phase = session?.phase ?? null;
    if (phase === "ChampSelect" && lastPhase !== "ChampSelect" && isEnabled()) bringForward();
    lastPhase = phase;
  };
}
