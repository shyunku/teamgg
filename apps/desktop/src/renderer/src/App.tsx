import { useState } from "react";
import MenuBar, { type PageId } from "./components/MenuBar";
import TitleBar from "./components/TitleBar";
import { useAppInfo, useLcu, useSettings } from "./hooks";
import HomePage from "./pages/HomePage";
import LivePage from "./pages/LivePage";
import PendingPage from "./pages/PendingPage";
import SettingsPage from "./pages/SettingsPage";

export default function App() {
  const info = useAppInfo();
  const lcu = useLcu();
  const [settings, updateSettings] = useSettings();
  const [page, setPage] = useState<PageId>("home");

  return (
    <div className="app">
      <TitleBar version={info?.version ?? null} status={lcu.status} onOpenSettings={() => setPage("settings")} />
      <MenuBar page={page} connected={lcu.status.state === "connected"} onSelect={setPage} />
      <main className="page">
        {page === "home" && <HomePage status={lcu.status} summoner={lcu.summoner} />}
        {page === "live" && <LivePage status={lcu.status} gameflow={lcu.gameflow} />}
        {page === "custom" && <PendingPage title="내전" description="내가 만든 내전 구성" />}
        {page === "stats" && <PendingPage title="챔피언 통계" description="라인·티어별 챔피언 승률·픽률·밴률" />}
        {page === "settings" && <SettingsPage settings={settings} onChange={updateSettings} />}
      </main>
    </div>
  );
}
