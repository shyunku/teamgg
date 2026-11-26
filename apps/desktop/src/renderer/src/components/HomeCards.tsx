// Home screen pieces (#85.4 shell design, changes from docs/designs/pc-0.12.0-desktop-home-mock.html):
// profile header with the renew icon, rank, champion records, teammates and the recent summary.

import type { ChampionRecordView, Position, RankEntry, RecentSummary, SummonerProfileView, TeammateRecordView } from "../../../shared/summoner";
import { renewCooldownMs } from "../../../shared/summoner";
import { kda, percent, rankLabel, remaining, timeAgo } from "../format";
import { RenewIcon } from "./icons";
import bottomIcon from "../assets/positions/bottom.png";
import jungleIcon from "../assets/positions/jungle.png";
import middleIcon from "../assets/positions/middle.png";
import topIcon from "../assets/positions/top.png";
import utilityIcon from "../assets/positions/utility.png";

const tierImages = import.meta.glob<string>("../assets/tier/*.png", { eager: true, import: "default" });
const positionIcons: Record<Position, string> = { top: topIcon, jungle: jungleIcon, middle: middleIcon, bottom: bottomIcon, utility: utilityIcon };

function tierImage(tier: string): string | undefined {
  return tierImages[`../assets/tier/${tier.toLowerCase()}.png`];
}

/** "에메랄드 2 · 솔로 랭크", falling back to flex, or "언랭크". */
function rankPill(profile: SummonerProfileView): string {
  if (profile.solo) return `${rankLabel(profile.solo)} · 솔로 랭크`;
  if (profile.flex) return `${rankLabel(profile.flex)} · 자유 랭크`;
  return "언랭크";
}

interface ProfileHeaderProps {
  profile: SummonerProfileView;
  /** "client" for the running client's account, "last" while the client is closed, null for a searched summoner. */
  source: "client" | "last" | null;
  renewing: boolean;
  now: number;
  onRenew: () => void;
}

export function ProfileHeader({ profile, source, renewing, now, onRenew }: ProfileHeaderProps) {
  const coolingUntil = profile.lastUpdatedAt === null ? 0 : profile.lastUpdatedAt + renewCooldownMs;
  const cooling = !renewing && coolingUntil > now;
  const updated = renewing ? "갱신하는 중…" : profile.lastUpdatedAt === null ? "갱신 기록 없음" : `마지막 갱신 ${timeAgo(profile.lastUpdatedAt, now)}`;
  return (
    <div className="prof">
      <div className="face">
        <img className="round" src={profile.profileIconUrl} alt="" />
        <div className="lv">{profile.level}</div>
      </div>
      <div>
        <h1>
          {profile.gameName} <em>#{profile.tagLine}</em>
        </h1>
        <div className="sub">
          {source === "client" && <span className="pill acc">클라이언트 계정</span>}
          {source === "last" && <span className="pill">마지막 연결 계정 · 클라이언트 꺼짐</span>}
          <span className="pill">{rankPill(profile)}</span>
          <span className="muted updated">
            {updated}
            <button
              type="button"
              className={`renew${renewing ? " spin" : ""}${cooling ? " faded" : ""}`}
              aria-label="전적 갱신"
              // Cooling down stays hoverable (no disabled) so the time-left tooltip shows.
              aria-disabled={renewing || cooling}
              disabled={renewing}
              onClick={() => {
                if (!cooling) onRenew();
              }}
            >
              <RenewIcon />
              {cooling && <span className="cool-tip">{remaining(coolingUntil - now)} 뒤 갱신 가능</span>}
            </button>
          </span>
        </div>
      </div>
    </div>
  );
}

function RankRow({ label, rank }: { label: string; rank: RankEntry | null }) {
  const games = rank ? rank.wins + rank.losses : 0;
  const image = rank ? tierImage(rank.tier) : undefined;
  return (
    <div className="rank">
      {image ? <img src={image} alt="" /> : <span className="emblem-empty" />}
      <div>
        <div className="q">{label}</div>
        <div className="t">{rank ? rankLabel(rank) : "언랭크"}</div>
        {rank && <div className="lp">{rank.lp} LP</div>}
      </div>
      {rank && games > 0 && (
        <div className="wr">
          <b className={rank.wins / games >= 0.5 ? undefined : "lo"}>{percent(rank.wins / games)}</b>
          {rank.wins}승 {rank.losses}패
        </div>
      )}
    </div>
  );
}

export function RankCard({ profile }: { profile: SummonerProfileView }) {
  return (
    <div className="card">
      <div className="card-h">
        랭크<small>시즌 {new Date().getFullYear()}</small>
      </div>
      <RankRow label="솔로 랭크" rank={profile.solo} />
      <RankRow label="자유 랭크" rank={profile.flex} />
    </div>
  );
}

export function ChampionCard({ champions, games }: { champions: ChampionRecordView[]; games: number }) {
  return (
    <div className="card">
      <div className="card-h">
        챔피언 성적<small>최근 {games}게임</small>
      </div>
      {champions.length === 0 && <div className="card-empty">최근 게임이 없습니다.</div>}
      {champions.map((champion) => (
        <div key={champion.championName} className="row">
          <img className="sq" src={champion.iconUrl} alt="" />
          <div className="n">
            <b>{champion.championName}</b>
            {kda(champion.kda)} KDA
          </div>
          <div className="r">
            <b className={champion.wins / champion.games >= 0.5 ? "hi" : "lo"}>{percent(champion.wins / champion.games)}</b>
            {champion.games}게임
          </div>
        </div>
      ))}
      <div className="card-pad" />
    </div>
  );
}

export function TeammatesCard({ teammates, games }: { teammates: TeammateRecordView[]; games: number }) {
  return (
    <div className="card">
      <div className="card-h">
        최근 함께한 소환사<small>최근 {games}게임</small>
      </div>
      {teammates.length === 0 && <div className="card-empty">두 번 이상 같은 팀이었던 소환사가 없습니다.</div>}
      {teammates.map((mate) => (
        <div key={`${mate.gameName}#${mate.tagLine}`} className="row">
          <img className="sq mate" src={mate.iconUrl} alt="" />
          <div className="n">
            <b>
              {mate.gameName}#{mate.tagLine}
            </b>
            {mate.wins}승 {mate.games - mate.wins}패
          </div>
          <div className="r">
            <b className={mate.wins / mate.games >= 0.5 ? "hi" : "lo"}>{percent(mate.wins / mate.games)}</b>
          </div>
        </div>
      ))}
      <div className="card-pad" />
    </div>
  );
}

export function SummaryCard({ summary }: { summary: RecentSummary }) {
  const rate = summary.games ? summary.wins / summary.games : 0;
  const most = Math.max(1, ...summary.positions.map((position) => position.games));
  return (
    <div className="card summary">
      <div className="winring" style={{ background: `conic-gradient(var(--win) 0 ${rate * 100}%, var(--loss) ${rate * 100}% 100%)` }}>
        <span>{summary.games ? percent(rate) : "-"}</span>
      </div>
      <div className="k">
        <b>
          {summary.wins}승 {summary.losses}패
        </b>
        <br />
        최근 {summary.games}게임
      </div>
      <div className="k">
        <b>{kda(summary.kda)}</b> KDA
        <br />
        {summary.avgKills.toFixed(1)} / {summary.avgDeaths.toFixed(1)} / {summary.avgAssists.toFixed(1)}
      </div>
      <div className="k">
        <b>{summary.killParticipation === null ? "-" : percent(summary.killParticipation)}</b>
        <br />킬 관여
      </div>
      <div className="pos">
        {summary.positions.map(({ position, games }) => (
          <div key={position}>
            <i style={{ height: `${Math.max(3, Math.round((games / most) * 42))}px` }} />
            <img src={positionIcons[position]} alt="" />
          </div>
        ))}
      </div>
    </div>
  );
}
