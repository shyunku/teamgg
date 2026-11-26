// Login screens (#85.4 shell design, sub-states from docs/designs/pc-0.12.0-desktop-login-states-mock.html):
// the full-window login of the first launch and the popup used after that.

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import appLogo from "../assets/app_logo.png";
import { openWeb } from "../web";
import { RiotMark, SliderIcon, SyncIcon, TeamIcon, XIcon } from "./icons";

const perks = [
  { icon: <TeamIcon />, title: "사설 로비 그대로 내전 팀 짜기", text: "로비 인원을 불러와 밸런스를 맞춘 두 팀으로" },
  { icon: <SliderIcon />, title: "내 라인 선호도·숙련도 저장", text: "한 번 정해 두면 다음 내전부터 바로 반영" },
  { icon: <SyncIcon />, title: "웹과 앱에서 이어서", text: "만든 내전과 설정이 계정에 남아요" },
];

function Perks() {
  return (
    <ul className="perks">
      {perks.map((perk) => (
        <li key={perk.title}>
          <i>{perk.icon}</i>
          <div>
            <b>{perk.title}</b>
            <span>{perk.text}</span>
          </div>
        </li>
      ))}
    </ul>
  );
}

interface PanelError {
  /** Where the message shows: under the Riot button or under the id form. */
  target: "riot" | "form";
  message: string;
  /** Mark the id and password fields red (wrong or missing input). */
  fields: boolean;
}

/** Riot sign-in, id login and the wait for the browser, shared by both login screens. */
function LoginPanel({ footRight }: { footRight?: ReactNode }) {
  const [waitingForRiot, setWaitingForRiot] = useState(false);
  const [userId, setUserId] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<PanelError | null>(null);
  const mounted = useRef(false);

  // Leaving the screen (closing the popup) stops waiting for Riot.
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      void window.teamgg.auth.riotCancel();
    };
  }, []);

  const startRiot = async () => {
    setError(null);
    setWaitingForRiot(true);
    const result = await window.teamgg.auth.riotStart();
    // On success the login screen closes with the sign-in.
    if (!mounted.current || result.ok) return;
    setWaitingForRiot(false);
    if (result.error !== "cancelled") setError({ target: "riot", message: result.message, fields: false });
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    if (!userId.trim() || !password) {
      setError({ target: "form", message: "아이디와 비밀번호를 입력해 주세요.", fields: true });
      return;
    }
    setBusy(true);
    setError(null);
    const result = await window.teamgg.auth.login(userId, password);
    if (!mounted.current || result.ok) return;
    setBusy(false);
    setError({ target: "form", message: result.message, fields: result.error === "invalid" });
  };

  const title = (
    <div className="lt">
      <img src={appLogo} alt="team.gg" />
      로그인
    </div>
  );

  if (waitingForRiot) {
    return (
      <>
        {title}
        <div className="riot-wait">
          <div className="orbit" aria-hidden="true">
            <div className="track" />
            <div className="arc" />
            <div className="mark">
              <RiotMark size={30} />
            </div>
          </div>
          <b>브라우저에서 Riot 로그인을 마쳐 주세요</b>
          <p>
            기본 브라우저에 Riot 로그인 창을 열었습니다.
            <br />
            로그인을 마치면 여기서 자동으로 이어집니다.
          </p>
          <div className="row2">
            <button type="button" className="wbtn" onClick={() => void window.teamgg.auth.riotReopen()}>
              브라우저 다시 열기
            </button>
            <button type="button" className="ghost riot-cancel" onClick={() => void window.teamgg.auth.riotCancel()}>
              취소
            </button>
          </div>
        </div>
      </>
    );
  }

  const bad = error?.target === "form" && error.fields;
  const onType = (set: (value: string) => void) => (event: { currentTarget: HTMLInputElement }) => {
    set(event.currentTarget.value);
    if (error?.target === "form") setError(null);
  };
  return (
    <>
      {title}
      <button type="button" className="riot-login" onClick={() => void startRiot()}>
        <RiotMark size={18} />
        Riot 계정으로 로그인
      </button>
      {error?.target === "riot" && (
        <div className="errline" role="alert">
          {error.message}
        </div>
      )}
      <div className="sep">또는 team.gg 아이디</div>
      <form onSubmit={(event) => void submit(event)} noValidate>
        <input
          name="userId"
          className={`inp${bad ? " bad" : ""}`}
          placeholder="아이디"
          autoComplete="username"
          spellCheck={false}
          autoFocus
          value={userId}
          onChange={onType(setUserId)}
        />
        <input
          name="password"
          type="password"
          className={`inp${bad ? " bad" : ""}`}
          placeholder="비밀번호"
          autoComplete="current-password"
          value={password}
          onChange={onType(setPassword)}
        />
        {error?.target === "form" && (
          <div className="errline" role="alert">
            {error.message}
          </div>
        )}
        <button type="submit" className="lbtn login-submit" disabled={busy}>
          {busy ? "로그인하는 중…" : "로그인"}
        </button>
      </form>
      <div className="lfoot">
        <span>
          계정이 없나요?{" "}
          <button type="button" className="link" onClick={() => openWeb("#/signup")}>
            회원가입
          </button>
        </span>
        {footRight}
      </div>
    </>
  );
}

/** Full-window login shown once on the first launch. */
export function FirstRunLogin({ onSkip }: { onSkip: () => void }) {
  return (
    <div className="first-login">
      <Perks />
      <div className="lform">
        <LoginPanel
          footRight={
            <button type="button" className="skip skip-login" onClick={onSkip}>
              로그인 없이 사용 →
            </button>
          }
        />
      </div>
    </div>
  );
}

/** Login popup opened from the title bar after the first launch. */
export function LoginPopup({ onClose }: { onClose: () => void }) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  return (
    <div className="login-dim">
      <div className="login-pop" role="dialog" aria-modal="true" aria-label="로그인">
        <div className="art">
          <Perks />
        </div>
        <div className="side">
          <button type="button" className="xbtn" title="닫기" aria-label="닫기" onClick={onClose}>
            <XIcon />
          </button>
          <LoginPanel />
        </div>
      </div>
    </div>
  );
}
