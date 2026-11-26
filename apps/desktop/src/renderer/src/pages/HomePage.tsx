import type { LcuStatus, LcuSummoner } from "../../../shared/lcu";
import { renewCooldownMs, type RiotId } from "../../../shared/summoner";
import { ChampionCard, ProfileHeader, RankCard, SummaryCard, TeammatesCard } from "../components/HomeCards";
import HomeSkeleton, { type KnownSummoner } from "../components/HomeSkeleton";
import type { SummonerHint } from "../components/SearchBox";
import { profileIconUrl } from "../ddragon";
import MatchCard from "../components/MatchCard";
import { useHome, useLastAccount, useNow } from "../hooks";

interface HomePageProps {
  status: LcuStatus;
  summoner: LcuSummoner | null;
  /** A summoner opened from the search box; null shows my own profile. */
  searched: SummonerHint | null;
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
  const target: RiotId | null = searched ? { gameName: searched.gameName, tagLine: searched.tagLine } : mine;
  const { state, reload, renew } = useHome(target);
  const ready = state.status === "ready" ? state : null;
  const lastUpdatedAt = ready?.data.profile.lastUpdatedAt ?? null;
  // Tick every second while the renew cooldown runs (for the time-left tooltip).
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
    // Show what is already known: the client's icon and level, or a suggestion's.
    const known: KnownSummoner = searched
      ? { ...target, iconUrl: searched.profileIconUrl ?? null, level: searched.level ?? null, source: null }
      : connected
        ? { ...target, iconUrl: profileIconUrl(summoner.profileIconId), level: summoner.summonerLevel, source: "client" }
        : { ...target, iconUrl: null, level: null, source: "last" };
    return (
      <div className="wrap">
        {back}
        <HomeSkeleton known={known} />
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
