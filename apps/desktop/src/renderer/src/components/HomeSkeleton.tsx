// Home loading state (#85.13, docs/designs/pc-0.12.0-desktop-home-loading-mock.html):
// card titles with thick shimmering bars inside, and whatever is already known about
// the summoner (name, and icon and level when available) shown right away.

/** What is known before the profile arrives. */
export interface KnownSummoner {
  gameName: string;
  tagLine: string;
  iconUrl: string | null;
  level: number | null;
  source: "client" | "last" | null;
}

function Bar({ height, width = "100%" }: { height: number; width?: string }) {
  return <span className="sk" style={{ height, width }} />;
}

/** Thick bars, every other one a little shorter. */
function Bars({ count, height }: { count: number; height: number }) {
  return (
    <div className="sk-rows">
      {Array.from({ length: count }, (_, index) => (
        <Bar key={index} height={height} width={index % 2 ? "82%" : "100%"} />
      ))}
    </div>
  );
}

function Header({ known }: { known: KnownSummoner }) {
  return (
    <div className="prof">
      <div className="face">
        {known.iconUrl ? <img className="round" src={known.iconUrl} alt="" /> : <span className="sk face-sk" />}
        {known.level !== null && <div className="lv">{known.level}</div>}
      </div>
      <div>
        <h1>
          {known.gameName} <em>#{known.tagLine}</em>
        </h1>
        <div className="sub">
          {known.source === "client" && <span className="pill acc">클라이언트 계정</span>}
          {known.source === "last" && <span className="pill">마지막 연결 계정 · 클라이언트 꺼짐</span>}
          <Bar height={22} width="132px" />
          <Bar height={14} width="104px" />
        </div>
      </div>
    </div>
  );
}

export default function HomeSkeleton({ known }: { known: KnownSummoner }) {
  return (
    <div className="home-skeleton" aria-busy="true" aria-label={`${known.gameName}#${known.tagLine} 전적을 불러오는 중`}>
      <Header known={known} />
      <div className="cols">
        <div className="stack">
          <div className="card">
            <div className="card-h">랭크</div>
            <Bars count={2} height={52} />
          </div>
          <div className="card">
            <div className="card-h">챔피언 성적</div>
            <Bars count={5} height={32} />
          </div>
          <div className="card">
            <div className="card-h">최근 함께한 소환사</div>
            <Bars count={4} height={30} />
          </div>
        </div>
        <div>
          <div className="card summary">
            <span className="sk ring" />
            <div className="sk-lines">
              <Bar height={16} width="46%" />
              <Bar height={12} width="30%" />
            </div>
          </div>
          {Array.from({ length: 5 }, (_, index) => (
            <div key={index} className="mc-skeleton">
              <span className="sk art" />
              <div className="sk-lines">
                <Bar height={18} width="38%" />
                <Bar height={14} width="72%" />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
