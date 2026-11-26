import { useEffect, useRef, useState } from "react";
import type { AuthState, AuthUser } from "../../../shared/auth";
import type { LcuStatus } from "../../../shared/lcu";
import appLogo from "../assets/app_logo.png";
import { profileIconUrl } from "../ddragon";
import { useWindowState } from "../hooks";
import { openWeb } from "../web";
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
  auth: AuthState;
  /** First-launch login: only the brand, the client status and the window buttons. */
  minimal: boolean;
  onLogin: () => void;
  onOpenSettings: () => void;
}

/** Signed-in account with its menu (my team.gg account on the web, settings, logout). */
function AccountMenu({ user, onOpenSettings }: { user: AuthUser; onOpenSettings: () => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (!ref.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const choose = (action: () => void) => () => {
    setOpen(false);
    action();
  };
  return (
    <div className="account" ref={ref}>
      <button type="button" className="account-btn" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        {user.profileIconId !== null ? (
          <span className="avatar" style={{ backgroundImage: `url(${profileIconUrl(user.profileIconId)})` }} />
        ) : (
          <span className="avatar empty">
            <UserIcon />
          </span>
        )}
        <span className="name">{user.displayName}</span>▾
      </button>
      {open && (
        <div className="account-menu" role="menu">
          <button type="button" role="menuitem" onClick={choose(() => openWeb("#/account"))}>
            내 team.gg 계정
          </button>
          <button type="button" role="menuitem" onClick={choose(onOpenSettings)}>
            설정
          </button>
          <button type="button" role="menuitem" onClick={choose(() => void window.teamgg.auth.logout())}>
            로그아웃
          </button>
        </div>
      )}
    </div>
  );
}

/** App top bar merged with the window title bar: drag area, status, search, account and window buttons. */
export default function TitleBar({ version, status, auth, minimal, onLogin, onOpenSettings }: TitleBarProps) {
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
      {minimal ? (
        <div className="spacer" />
      ) : (
        <>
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
            {auth.status === "signedIn" && <AccountMenu user={auth.user} onOpenSettings={onOpenSettings} />}
            {auth.status === "signedOut" && (
              <button type="button" className="login-btn" onClick={onLogin}>
                <UserIcon />
                로그인
              </button>
            )}
            <button type="button" className="icon-btn" title="설정" aria-label="설정" data-page="settings" onClick={onOpenSettings}>
              <GearIcon />
            </button>
          </div>
        </>
      )}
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
