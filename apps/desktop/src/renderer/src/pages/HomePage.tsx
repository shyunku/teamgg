import type { LcuStatus, LcuSummoner } from "../../../shared/lcu";
import { profileIconUrl } from "../ddragon";

interface HomePageProps {
  status: LcuStatus;
  summoner: LcuSummoner | null;
}

// The profile header comes from the League Client. Rank, champion and match
// history cards are added with backend data in #85.8.
export default function HomePage({ status, summoner }: HomePageProps) {
  if (status.state !== "connected" || !summoner) {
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

  return (
    <div className="wrap">
      <div className="prof">
        <div className="face">
          <img className="round" src={profileIconUrl(summoner.profileIconId)} alt="" />
          <div className="lv">{summoner.summonerLevel}</div>
        </div>
        <div>
          <h1>
            {summoner.gameName} <em>#{summoner.tagLine}</em>
          </h1>
          <div className="sub">
            <span className="pill acc">클라이언트 계정</span>
          </div>
        </div>
      </div>
      <div className="placeholder-box">전적 화면을 준비하고 있습니다.</div>
    </div>
  );
}
