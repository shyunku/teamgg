// One recent game on the home screen (#85.4 design: win/loss tint, champion art
// on the left, three info lines, build, both teams).

import type { MatchCardView } from "../../../shared/summoner";
import { duration, kda, kdaOf, percent, thousands, timeAgo } from "../format";

const resultLabel = { win: "승리", loss: "패배", remake: "다시하기" } as const;

function Icon({ url, className }: { url: string | null; className: string }) {
  return url ? <img className={className} src={url} alt="" loading="lazy" /> : <span className={`${className} empty`} />;
}

export default function MatchCard({ match, now }: { match: MatchCardView; now: number }) {
  const minutes = match.durationSec / 60;
  return (
    <div className={`mc ${match.result}`}>
      <div className="art-bg" style={{ backgroundImage: `url(${match.championTileUrl})` }} />
      <div className="info">
        <div className="l1">
          <b className="rs">{resultLabel[match.result]}</b>
          <span>
            {match.queueName} · {duration(match.durationSec)} · {timeAgo(match.endedAt, now)}
          </span>
        </div>
        <div className="l2">
          <b>
            {match.kills} <em>/</em> <span className="dd">{match.deaths}</span> <em>/</em> {match.assists}
          </b>
          <span className="kr">{kda(kdaOf(match))} KDA</span>
          <span>
            CS {match.cs} ({minutes > 0 ? (match.cs / minutes).toFixed(1) : "0"})
          </span>
          {match.killParticipation !== null && <span>킬관여 {percent(match.killParticipation)}</span>}
        </div>
        <div className="l3">
          <div className="dl">
            <span>피해량 {thousands(match.damage)}</span>
            <i>
              <s style={{ width: percent(match.damageRatio) }} />
            </i>
          </div>
          {match.badges.length > 0 && (
            <div className="tg">
              {match.badges.map((badge) => (
                <span key={badge.label} className={`tag ${badge.kind}`}>
                  {badge.label}
                </span>
              ))}
            </div>
          )}
        </div>
      </div>
      <div className="build">
        <Icon url={match.spellIconUrls[0] ?? null} className="tiny spell1" />
        <Icon url={match.spellIconUrls[1] ?? null} className="tiny spell2" />
        <Icon url={match.keystoneIconUrl} className="tiny round rune1" />
        <Icon url={match.subStyleIconUrl} className="tiny round rune2" />
        {match.itemIconUrls.map((url, slot) => (
          <Icon key={slot} url={url} className={`sq item${slot}`} />
        ))}
        <Icon url={match.trinketIconUrl} className="sq ward" />
      </div>
      <div className="players">
        {match.blue.map((blue, index) => {
          const red = match.red[index];
          return [blue, red].map((player, side) =>
            player ? (
              <div key={`${index}-${side}`} className={player.me ? "me" : undefined}>
                <img className="tiny" src={player.championIconUrl} alt="" loading="lazy" />
                <span>{player.name}</span>
              </div>
            ) : (
              <div key={`${index}-${side}`} />
            ),
          );
        })}
      </div>
    </div>
  );
}
