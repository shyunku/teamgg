import { app, BrowserWindow, ipcMain, session, shell, type IpcMainInvokeEvent } from "electron";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { IpcChannel, type AppInfo } from "../shared/ipc";
import { setupLcu } from "./lcu/ipc";

const currentDir = fileURLToPath(new URL(".", import.meta.url));
const rendererDevUrl = process.env.ELECTRON_RENDERER_URL;
const rendererFile = join(currentDir, "../renderer/index.html");

let mainWindow: BrowserWindow | null = null;

function createMainWindow(): BrowserWindow {
  const window = new BrowserWindow({
    width: 1440,
    height: 960,
    minWidth: 900,
    minHeight: 600,
    show: false,
    title: "team.gg",
    backgroundColor: "#050816",
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(currentDir, "../preload/index.cjs"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
    },
  });

  window.once("ready-to-show", () => {
    if (!isSmokeTest) window.show();
  });

  // The app window never leaves the app; other pages open in the default browser.
  window.webContents.setWindowOpenHandler(({ url }) => {
    openExternal(url);
    return { action: "deny" };
  });
  window.webContents.on("will-navigate", (event, url) => {
    if (!isAppUrl(url)) {
      event.preventDefault();
      openExternal(url);
    }
  });

  if (rendererDevUrl) void window.loadURL(rendererDevUrl);
  else void window.loadFile(rendererFile);
  return window;
}

function isAppUrl(url: string): boolean {
  if (rendererDevUrl) return url.startsWith(rendererDevUrl);
  return url.startsWith("file://");
}

function openExternal(url: string): void {
  if (url.startsWith("https://")) void shell.openExternal(url);
}

// IPC is accepted only from the app's own top-level page.
function assertTrustedSender(event: IpcMainInvokeEvent): void {
  const frame = event.senderFrame;
  if (!frame || frame.parent !== null || !isAppUrl(frame.url)) {
    throw new Error("Rejected IPC from an untrusted frame");
  }
}

function registerIpc(): void {
  ipcMain.handle(IpcChannel.appGetInfo, (event): AppInfo => {
    assertTrustedSender(event);
    return { version: app.getVersion(), platform: process.platform, electron: process.versions.electron };
  });
}

// TEAMGG_DESKTOP_SMOKE=1 loads the app hidden, checks the preload bridge, prints
// one JSON line and exits. It verifies a build without showing a window.
const isSmokeTest = process.env.TEAMGG_DESKTOP_SMOKE === "1";

async function runSmokeTest(window: BrowserWindow): Promise<void> {
  const errors: string[] = [];
  window.webContents.on("console-message", (details) => {
    if (details.level === "error") errors.push(details.message);
  });
  await new Promise<void>((resolve) => window.webContents.once("did-finish-load", () => resolve()));
  await new Promise((resolve) => setTimeout(resolve, 1500));
  const result = await window.webContents.executeJavaScript(`(async () => ({
    hasBridge: typeof window.teamgg?.app?.getInfo === "function",
    hasNode: typeof window.require !== "undefined" || typeof window.process !== "undefined",
    info: await window.teamgg?.app?.getInfo(),
    lcu: await (async () => {
      const status = await window.teamgg?.lcu?.getStatus();
      if (status?.state !== "connected") return { status };
      const summoner = await window.teamgg.lcu.getSummoner().catch((error) => String(error));
      const gameflow = await window.teamgg.lcu.getGameflow().catch((error) => String(error));
      // No names: only whether data arrived and the current phase.
      return { status, hasSummoner: typeof summoner?.puuid === "string", phase: gameflow?.phase ?? gameflow };
    })(),
    text: document.body.innerText.slice(0, 200),
  }))()`);
  console.log(`TEAMGG_DESKTOP_SMOKE ${JSON.stringify({ ...result, errors })}`);
  app.exit(result.hasBridge && !result.hasNode && errors.length === 0 ? 0 : 1);
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });

  app.whenReady().then(() => {
    // The app needs no camera, microphone, notifications or other web permissions.
    session.defaultSession.setPermissionRequestHandler((_webContents, _permission, callback) => callback(false));
    registerIpc();
    setupLcu(() => mainWindow, assertTrustedSender);
    mainWindow = createMainWindow();
    if (isSmokeTest) void runSmokeTest(mainWindow);

    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) mainWindow = createMainWindow();
    });
  });

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });
}
