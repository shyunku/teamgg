import { app, ipcMain, type BrowserWindow, type IpcMainInvokeEvent } from "electron";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { IpcChannel } from "../../shared/ipc";
import { LcuConnector } from "./connector";

const installDirectoryFile = () => join(app.getPath("userData"), "lcu-install-directory.txt");

function loadInstallDirectory(): string | null {
  try {
    return readFileSync(installDirectoryFile(), "utf8").trim() || null;
  } catch {
    return null;
  }
}

function saveInstallDirectory(directory: string): void {
  try {
    writeFileSync(installDirectoryFile(), directory, "utf8");
  } catch (error) {
    console.warn("[lcu] could not remember the install directory", error);
  }
}

/**
 * Starts the League Client connector, answers renderer queries and pushes
 * changes to the window returned by getWindow.
 */
export function setupLcu(
  getWindow: () => BrowserWindow | null,
  assertTrustedSender: (event: IpcMainInvokeEvent) => void,
): LcuConnector {
  const connector = new LcuConnector({
    knownInstallDirectory: loadInstallDirectory(),
    onInstallDirectoryFound: saveInstallDirectory,
  });

  const push = (channel: string, payload: unknown) => {
    const window = getWindow();
    if (window && !window.isDestroyed()) window.webContents.send(channel, payload);
  };
  connector.on("status", (status) => push(IpcChannel.lcuStatus, status));
  connector.on("summoner", (summoner) => push(IpcChannel.lcuSummoner, summoner));
  connector.on("gameflow", (session) => push(IpcChannel.lcuGameflow, session));
  connector.on("champSelect", (session) => push(IpcChannel.lcuChampSelect, session));

  // TEAMGG_DESKTOP_LCU_TRACE=1 logs connection and phase changes (never names or ids).
  if (process.env.TEAMGG_DESKTOP_LCU_TRACE === "1") {
    const trace = (message: string) => console.log(`[lcu-trace] ${new Date().toISOString()} ${message}`);
    connector.on("status", (status) => trace(`status=${status.state}${status.message ? ` (${status.message})` : ""}`));
    connector.on("summoner", (summoner) => trace(`summoner=${summoner ? "present" : "none"}`));
    connector.on("gameflow", (session) => trace(`gameflow phase=${session?.phase ?? "none"} custom=${session?.isCustomGame ?? "-"} map=${session?.mapId ?? "-"}`));
    connector.on("champSelect", (session) =>
      trace(session ? `champSelect timer=${session.timerPhase} myTeam=${session.myTeam.length} theirTeam=${session.theirTeam.length}` : "champSelect=none"),
    );
  }

  const handle = <T>(channel: string, read: () => T | Promise<T>) =>
    ipcMain.handle(channel, (event) => {
      assertTrustedSender(event);
      return read();
    });
  handle(IpcChannel.lcuGetStatus, () => connector.getStatus());
  handle(IpcChannel.lcuGetSummoner, () => connector.getSummoner());
  handle(IpcChannel.lcuGetGameflow, () => connector.getGameflowSession());
  handle(IpcChannel.lcuGetChampSelect, () => connector.getChampSelectSession());

  app.on("before-quit", () => connector.stop());
  connector.start();
  return connector;
}
