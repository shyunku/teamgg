import { useEffect, useState } from "react";
import type { AppInfo } from "../../shared/ipc";

// Placeholder until the desktop shell design (#85.4) is confirmed.
export default function App() {
  const [info, setInfo] = useState<AppInfo | null>(null);

  useEffect(() => {
    void window.teamgg.app.getInfo().then(setInfo);
  }, []);

  return (
    <main className="placeholder">
      <h1>team.gg</h1>
      <p>데스크톱 앱 준비 중</p>
      {info && (
        <p className="meta">
          v{info.version} · Electron {info.electron} · {info.platform}
        </p>
      )}
    </main>
  );
}
