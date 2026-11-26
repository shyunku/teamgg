import { useEffect, useRef } from "react";
import type { LcuStatus } from "../../../shared/lcu";
import appLogo from "../assets/app_logo.png";
import { useWindowState } from "../hooks";
import { CloseGlyph, GearIcon, MaximizeGlyph, MinimizeGlyph, RestoreGlyph, SearchIcon, UserIcon } from "./icons";

const statusLabel: Record<LcuStatus["state"], string> = {
  connected: "클라이언트 연결됨",
  connecting: "클라이언트 연결 중",
  searching: "클라이언트 찾는 중",
  error: "클라이언트 연결 오류",
};

interface TitleBarProps {
  version: string | null;
  status: LcuStatus;
  onOpenSettings: () => void;
}

/** App top bar merged with the window title bar: drag area, status, search, account and window buttons. */
export default function TitleBar({ version, status, onOpenSettings }: TitleBarProps) {
  const { maximized } = useWindowState();
  const searchRef = useRef<HTMLInputElement>(null);

  // Ctrl+K focuses the search box from anywhere in the app.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey && !event.shiftKey && !event.altKey && event.key.toLowerCase() === "k") {
        event.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  return (
    <header className="titlebar">
      <div className="brand">
        <img src={appLogo} alt="team.gg" />
        {version && <small>{version}</small>}
      </div>
      <div className={`status-pill is-${status.state}`} title={status.state === "error" ? status.message : undefined}>
        <span className="dot" />
        {statusLabel[status.state]}
      </div>
      <label className="search">
        <SearchIcon />
        <input
          ref={searchRef}
          type="search"
          placeholder="소환사#태그, 챔피언 검색"
          spellCheck={false}
          onKeyDown={(event) => {
            if (event.key === "Escape") event.currentTarget.blur();
          }}
        />
        <kbd>Ctrl K</kbd>
      </label>
      <div className="tb-right">
        <button type="button" className="login-btn">
          <UserIcon />
          로그인
        </button>
        <button type="button" className="icon-btn" title="설정" aria-label="설정" data-page="settings" onClick={onOpenSettings}>
          <GearIcon />
        </button>
      </div>
      <div className="caption">
        <button type="button" title="최소화" aria-label="최소화" onClick={() => void window.teamgg.window.minimize()}>
          <MinimizeGlyph />
        </button>
        <button
          type="button"
          title={maximized ? "이전 크기로 복원" : "최대화"}
          aria-label={maximized ? "이전 크기로 복원" : "최대화"}
          onClick={() => void window.teamgg.window.toggleMaximize()}
        >
          {maximized ? <RestoreGlyph /> : <MaximizeGlyph />}
        </button>
        <button type="button" className="close" title="닫기" aria-label="닫기" onClick={() => void window.teamgg.window.close()}>
          <CloseGlyph />
        </button>
      </div>
    </header>
  );
}
