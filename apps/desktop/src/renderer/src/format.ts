// Korean labels and number formats shared by the screens.

import type { RankEntry } from "../../shared/summoner";

const tierNames: Record<string, string> = {
  IRON: "아이언",
  BRONZE: "브론즈",
  SILVER: "실버",
  GOLD: "골드",
  PLATINUM: "플래티넘",
  EMERALD: "에메랄드",
  DIAMOND: "다이아몬드",
  MASTER: "마스터",
  GRANDMASTER: "그랜드마스터",
  CHALLENGER: "챌린저",
};
const divisions: Record<string, string> = { I: "1", II: "2", III: "3", IV: "4" };

/** "에메랄드 2", "마스터" */
export function rankLabel(rank: RankEntry): string {
  const tier = tierNames[rank.tier] ?? rank.tier;
  const division = divisions[rank.division];
  return division ? `${tier} ${division}` : tier;
}

/** "3분 전", "어제", "2일 전" */
export function timeAgo(time: number, now: number): string {
  const seconds = Math.max(0, (now - time) / 1000);
  if (seconds < 60) return "방금 전";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}분 전`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}시간 전`;
  if (hours < 48) return "어제";
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}일 전`;
  return `${Math.floor(days / 30)}개월 전`;
}

/** "28:14" */
export function duration(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  return `${minutes}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
}

/** "1분 32초", "45초" */
export function remaining(ms: number): string {
  const seconds = Math.ceil(ms / 1000);
  const minutes = Math.floor(seconds / 60);
  return minutes > 0 ? `${minutes}분 ${seconds % 60}초` : `${seconds}초`;
}

/** "3.12" or "Perfect" for a record without deaths. */
export function kda(ratio: number | null): string {
  return ratio === null ? "Perfect" : ratio.toFixed(2);
}

export function percent(ratio: number): string {
  return `${Math.round(ratio * 100)}%`;
}

/** "31.2k" */
export function thousands(value: number): string {
  return value >= 1000 ? `${(value / 1000).toFixed(1)}k` : String(value);
}

/** KDA ratio of one record; null when there were no deaths. */
export function kdaOf(stats: { kills: number; deaths: number; assists: number }): number | null {
  return stats.deaths === 0 ? null : (stats.kills + stats.assists) / stats.deaths;
}
