import type { LcuGameflowSession, LcuStatus } from "../../../shared/lcu";

type LiveStep = "idle" | "lobby" | "champSelect" | "inGame" | "endOfGame";

const steps: { id: LiveStep; label: string }[] = [
  { id: "idle", label: "대기 상태" },
  { id: "lobby", label: "게임 로비" },
  { id: "champSelect", label: "챔피언 선택" },
  { id: "inGame", label: "게임 중" },
  { id: "endOfGame", label: "게임 종료" },
];

export function liveStep(session: LcuGameflowSession | null): LiveStep {
  switch (session?.phase) {
    case "Lobby":
    case "Matchmaking":
    case "CheckedIntoTournament":
    case "ReadyCheck":
      return "lobby";
    case "ChampSelect":
      return "champSelect";
    case "GameStart":
    case "FailedToLaunch":
    case "InProgress":
    case "Reconnect":
      return "inGame";
    case "WaitingForStats":
    case "PreEndOfGame":
    case "EndOfGame":
      return "endOfGame";
    default:
      return "idle";
  }
}

interface LivePageProps {
  status: LcuStatus;
  gameflow: LcuGameflowSession | null;
}

// Lobby, champion select and in-game screens come with #84.
export default function LivePage({ status, gameflow }: LivePageProps) {
  if (status.state !== "connected") {
    return (
      <div className="wrap">
        <div className="h2">LIVE</div>
        <div className="waiting">
          <div>
            <div className="spinner" />
            리그 오브 레전드 클라이언트를 찾는 중입니다.
            <br />
            클라이언트를 켜면 자동으로 연결됩니다.
          </div>
        </div>
      </div>
    );
  }

  const current = liveStep(gameflow);
  return (
    <div className="wrap">
      <div className="h2">LIVE</div>
      <div className="phases">
        {steps.map((step) => (
          <span key={step.id} className={step.id === current ? "cur" : undefined}>
            {step.label}
          </span>
        ))}
      </div>
      <div className="waiting">
        {current === "idle" ? (
          <div>
            게임을 기다리는 중입니다.
            <br />
            로비에 들어가면 인원·추천이 여기에 나타납니다.
          </div>
        ) : (
          <div>{steps.find((step) => step.id === current)?.label} 화면을 준비하고 있습니다.</div>
        )}
      </div>
    </div>
  );
}
