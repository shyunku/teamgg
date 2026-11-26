import { useCallback, useEffect, useState } from "react";
import { FirstRunLogin, LoginPopup } from "./components/Login";
import type { SummonerHint } from "./components/SearchBox";
import MenuBar, { type PageId } from "./components/MenuBar";
import TitleBar from "./components/TitleBar";
import { useAppInfo, useAuth, useLcu, useSettings } from "./hooks";
import HomePage from "./pages/HomePage";
import LivePage from "./pages/LivePage";
import PendingPage from "./pages/PendingPage";
import SettingsPage from "./pages/SettingsPage";

export default function App() {
  const info = useAppInfo();
  const lcu = useLcu();
  const auth = useAuth();
  const [settings, updateSettings] = useSettings();
  const [page, setPage] = useState<PageId>("home");
  const [loginOpen, setLoginOpen] = useState(false);
  // A summoner opened from the search box; the home tab goes back to my profile.
  const [searched, setSearched] = useState<SummonerHint | null>(null);
  const signedIn = auth.status === "signedIn";

  // Signing in ends the first launch for good and closes the login popup.
  useEffect(() => {
    if (!signedIn) return;
    setLoginOpen(false);
    if (settings && !settings.firstRunDone) updateSettings({ firstRunDone: true });
  }, [signedIn, settings, updateSettings]);

  const closeLogin = useCallback(() => setLoginOpen(false), []);
  // Wait for settings and the saved login so the first-launch login does not flash in late.
  const ready = settings !== null && auth.status !== "loading";
  const firstRun = ready && !settings.firstRunDone && auth.status === "signedOut";

  return (
    <div className="app">
      <TitleBar
        version={info?.version ?? null}
        status={lcu.status}
        auth={auth}
        minimal={firstRun}
        onLogin={() => setLoginOpen(true)}
        onOpenSettings={() => setPage("settings")}
        onOpenSummoner={(id) => {
          setSearched(id);
          setPage("home");
        }}
      />
      {ready && (
        <>
          <MenuBar
            page={page}
            connected={lcu.status.state === "connected"}
            onSelect={(next) => {
              if (next === "home") setSearched(null);
              setPage(next);
            }}
          />
          <main className="page">
            {page === "home" && <HomePage status={lcu.status} summoner={lcu.summoner} searched={searched} onBackToMe={() => setSearched(null)} />}
            {page === "live" && <LivePage status={lcu.status} gameflow={lcu.gameflow} />}
            {page === "custom" && <PendingPage title="내전" description="내가 만든 내전 구성" />}
            {page === "stats" && <PendingPage title="챔피언 통계" description="라인·티어별 챔피언 승률·픽률·밴률" />}
            {page === "settings" && <SettingsPage settings={settings} onChange={updateSettings} />}
          </main>
          {firstRun && <FirstRunLogin onSkip={() => updateSettings({ firstRunDone: true })} />}
          {!firstRun && loginOpen && auth.status === "signedOut" && <LoginPopup onClose={closeLogin} />}
        </>
      )}
    </div>
  );
}
