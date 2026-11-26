import type { LcuStatus, LcuSummoner } from "../../../shared/lcu";
import { renewCooldownMs, type RiotId } from "../../../shared/summoner";
import { ChampionCard, ProfileHeader, RankCard, SummaryCard, TeammatesCard } from "../components/HomeCards";
import MatchCard from "../components/MatchCard";
import { useHome, useLastAccount, useNow } from "../hooks";

interface HomePageProps {
  status: LcuStatus;
  summoner: LcuSummoner | null;
  /** A summoner opened from the search box; null shows my own profile. */
  searched: RiotId | null;
  onBackToMe: () => void;
}

/**
 * My profile (the League Client account, or the last one while the client is
 * closed) or a searched summoner, with backend data (#85.8).
 */
export default function HomePage({ status, summoner, searched, onBackToMe }: HomePageProps) {
  const connected = status.state === "connected" && summoner !== null;
  const lastAccount = useLastAccount(connected ? `${summoner.gameName}#${summoner.tagLine}` : "offline");
  const mine: RiotId | null = connected ? { gameName: summoner.gameName, tagLine: summoner.tagLine } : lastAccount;
  const target = searched ?? mine;
  const { state, reload, renew } = useHome(target);
  const ready = state.status === "ready" ? state : null;
  const lastUpdatedAt = ready?.data.profile.lastUpdatedAt ?? null;
  // Tick every second while the renew cooldown runs, otherwise once a minute is plenty.
  const now = useNow(lastUpdatedAt !== null && Date.now() < lastUpdatedAt + renewCooldownMs);

  if (!target) {
    return (
      <div className="wrap">
        <div className="waiting">
          <div>
            <div className="spinner" />
            리그 오브 레전드 클라이언트를 찾는 중입니다.
            <br />
            클라이언트를 켜면 내 프로필이 여기에 나타납니다.
          </div>
        </div>
      </div>
    );
  }

  const back = searched && (
    <div className="backrow">
      <button type="button" className="backbtn" onClick={onBackToMe}>
        ← 내 프로필로 돌아가기
      </button>
    </div>
  );

  if (state.status === "loading") {
    return (
      <div className="wrap">
        {back}
        <div className="waiting">
          <div>
            <div className="spinner" />
            {target.gameName}#{target.tagLine} 전적을 불러오는 중입니다.
          </div>
        </div>
      </div>
    );
  }

  if (state.status === "error") {
    return (
      <div className="wrap">
        {back}
        <div className="waiting">
          <div>
            {state.message}
            <br />
            <button type="button" className="btn retry" onClick={reload}>
              다시 시도
            </button>
          </div>
        </div>
      </div>
    );
  }

  const { data, renewing } = state;
  const source = searched ? null : connected ? "client" : "last";
  return (
    <div className="wrap">
      {back}
      <ProfileHeader profile={data.profile} source={source} renewing={renewing} now={now} onRenew={renew} />
      <div className="cols">
        <div className="stack">
          <RankCard profile={data.profile} />
          <ChampionCard champions={data.champions} games={data.summary.games} />
          <TeammatesCard teammates={data.teammates} games={data.summary.games} />
        </div>
        <div>
          <SummaryCard summary={data.summary} />
          {data.matches.length === 0 && <div className="card card-empty matches-empty">최근 게임이 없습니다.</div>}
          {data.matches.map((match) => (
            <MatchCard key={match.matchId} match={match} now={now} />
          ))}
        </div>
      </div>
    </div>
  );
}
