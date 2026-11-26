import { ipcMain, type IpcMainInvokeEvent } from "electron";
import { IpcChannel } from "../../shared/ipc";
import type { HomeResult } from "../../shared/summoner";
import { parseRiotId, type LastAccountStore } from "./lastAccount";
import type { SummonerService } from "./service";

const invalidRequest: HomeResult = { ok: false, error: "notFound", message: "소환사 이름과 태그를 확인해 주세요." };

/** Answers the home screen's summoner requests. */
export function setupSummonerIpc(service: SummonerService, lastAccount: LastAccountStore, assertTrustedSender: (event: IpcMainInvokeEvent) => void): void {
  const handle = (channel: string, run: (arg: unknown) => unknown) =>
    ipcMain.handle(channel, (event, arg: unknown) => {
      assertTrustedSender(event);
      return run(arg);
    });
  handle(IpcChannel.summonerGetHome, (arg) => {
    const id = parseRiotId(arg);
    return id ? service.getHome(id) : invalidRequest;
  });
  handle(IpcChannel.summonerRenew, (arg) => {
    const id = parseRiotId(arg);
    const puuid = typeof arg === "object" && arg !== null ? (arg as { puuid?: unknown }).puuid : undefined;
    if (!id || typeof puuid !== "string" || !puuid || puuid.length > 100) return invalidRequest;
    return service.renew(puuid, id);
  });
  handle(IpcChannel.summonerSearch, (arg) => (typeof arg === "string" && arg.length <= 64 ? service.search(arg) : []));
  handle(IpcChannel.summonerGetLastAccount, () => lastAccount.get());
}
