import type { HomeResult, RiotId, SummonerSuggestion } from "../../shared/summoner";
import { ApiError, NetworkError } from "../api/http";
import type { SummonerApi } from "./api";
import { loadDataDragon, type DataDragon, type FetchJson } from "./ddragon";
import { homeData, suggestionView } from "./mapper";

const fallbackDataDragonVersion = "16.23.1";
const suggestionLimit = 5;

/** Loads summoner profiles for the home screen and answers search suggestions. */
export class SummonerService {
  private dataDragon: Promise<DataDragon> | null = null;

  constructor(
    private readonly api: SummonerApi,
    private readonly fetchJson: FetchJson,
  ) {}

  async getHome(id: RiotId): Promise<HomeResult> {
    const gameName = id.gameName.trim();
    const tagLine = id.tagLine.trim();
    if (!gameName || !tagLine) return { ok: false, error: "notFound", message: "소환사 이름과 태그를 확인해 주세요." };
    try {
      const summoner = await this.api.getSummoner(gameName, tagLine);
      // /matches fills up to 20 games from Riot when the server has fewer stored.
      const matches = await this.api.getMatches(summoner.summary.puuid).catch(() => summoner.matches ?? []);
      return { ok: true, data: homeData(summoner, matches, await this.assets()) };
    } catch (error) {
      return failure(error);
    }
  }

  /** Refreshes the summoner from Riot on the server and returns the new profile. */
  async renew(puuid: string, id: RiotId): Promise<HomeResult> {
    try {
      await this.api.renew(puuid);
    } catch (error) {
      return failure(error);
    }
    return this.getHome(id);
  }

  async search(keyword: string): Promise<SummonerSuggestion[]> {
    const text = keyword.trim();
    if (!text) return [];
    try {
      const [found, dd] = await Promise.all([this.api.quickSearch(text), this.assets()]);
      return found.slice(0, suggestionLimit).map((summary) => suggestionView(summary, dd));
    } catch {
      return [];
    }
  }

  private assets(): Promise<DataDragon> {
    if (!this.dataDragon) {
      this.dataDragon = (async () => {
        const info = await this.api.serverInfo().catch(() => null);
        return loadDataDragon(info?.dataDragonVersion || fallbackDataDragonVersion, this.fetchJson);
      })();
      // Try again on the next call if loading failed.
      this.dataDragon.catch(() => {
        this.dataDragon = null;
      });
    }
    return this.dataDragon;
  }
}

function failure(error: unknown): HomeResult {
  if (error instanceof ApiError && error.status === 404) return { ok: false, error: "notFound", message: "소환사를 찾을 수 없습니다. 이름과 태그를 확인해 주세요." };
  if (error instanceof NetworkError) return { ok: false, error: "network", message: "team.gg 서버에 연결하지 못했습니다. 인터넷 연결을 확인해 주세요." };
  console.warn("[summoner] request failed", error instanceof ApiError ? `status ${error.status}` : error instanceof Error ? error.name : error);
  return { ok: false, error: "server", message: "전적을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요." };
}
