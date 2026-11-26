import { app, BrowserWindow, ipcMain, net, safeStorage, session, shell, type IpcMainInvokeEvent, type Tray } from "electron";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import windowIconPath from "../../resources/icon.png?asset";
import { IpcChannel, type AppInfo, type WindowState } from "../shared/ipc";
import { TeamggHttp } from "./api/http";
import { TeamggApi } from "./auth/api";
import { DemoAuthApi, demoCredentials } from "./auth/demo";
import { setupAuthIpc } from "./auth/ipc";
import { AuthManager } from "./auth/manager";
import { EncryptedSessionStore, MemorySessionStore } from "./auth/store";
import { createChampSelectWatcher } from "./champSelect";
import { DemoLcuConnector } from "./lcu/demo";
import { setupLcu } from "./lcu/ipc";
import { SettingsStore } from "./settings";
import { TeamggSummonerApi } from "./summoner/api";
import { DemoSummonerApi } from "./summoner/demo";
import { setupSummonerIpc } from "./summoner/ipc";
import { LastAccountStore } from "./summoner/lastAccount";
import { SummonerService } from "./summoner/service";
import { createTray } from "./tray";

const currentDir = fileURLToPath(new URL(".", import.meta.url));
const rendererDevUrl = process.env.ELECTRON_RENDERER_URL;
const rendererFile = join(currentDir, "../renderer/index.html");

let mainWindow: BrowserWindow | null = null;
/** Held for the app's lifetime so the tray icon is not garbage-collected. */
let tray: Tray | null = null;
let settings: SettingsStore;
/** Set once the app is really quitting, so closing the window no longer hides it to the tray. */
let quitting = false;

function createMainWindow(): BrowserWindow {
  const window = new BrowserWindow({
    width: 1440,
    height: 960,
    minWidth: 1100,
    minHeight: 640,
    show: false,
    title: "team.gg",
    icon: windowIconPath,
    backgroundColor: "#050816",
    // The app draws its own title bar with the window buttons (#85.4 design).
    frame: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(currentDir, "../preload/index.cjs"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
      // The smoke test window stays hidden; keep it rendering so captures see every change.
      backgroundThrottling: !isSmokeTest,
    },
  });

  window.once("ready-to-show", () => {
    if (!isSmokeTest) window.show();
  });

  const pushState = () => {
    if (!window.isDestroyed()) window.webContents.send(IpcChannel.windowState, windowState(window));
  };
  window.on("maximize", pushState);
  window.on("unmaximize", pushState);

  // Windows sign-out or shutdown: let the window close instead of hiding it.
  window.on("session-end", () => {
    quitting = true;
  });
  window.on("close", (event) => {
    if (quitting || isSmokeTest || !settings.get().closeToTray) return;
    event.preventDefault();
    window.hide();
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

function windowState(window: BrowserWindow): WindowState {
  return { maximized: window.isMaximized() };
}

function showMainWindow(): void {
  if (!mainWindow || mainWindow.isDestroyed()) mainWindow = createMainWindow();
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

// Champion select starts while the player may be typing in the League Client,
// so the window comes to the front without taking keyboard focus.
function bringForwardWithoutFocus(): void {
  const window = mainWindow;
  if (!window || window.isDestroyed()) return;
  if (lcuTrace) console.log(`[lcu-trace] ${new Date().toISOString()} window bring-forward visible=${window.isVisible()} minimized=${window.isMinimized()}`);
  if (!window.isVisible() || window.isMinimized()) window.showInactive();
  // Windows ignores HWND_TOP (moveTop) from an app that is not in the foreground,
  // which is the case while the player is in the League Client. Briefly making the
  // window topmost puts it above the client; turning that off again leaves it on top
  // of the other normal windows. Neither call activates the window.
  window.setAlwaysOnTop(true);
  window.setAlwaysOnTop(false);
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
  const handle = (channel: string, run: (event: IpcMainInvokeEvent, arg: unknown) => unknown) =>
    ipcMain.handle(channel, (event, arg: unknown) => {
      assertTrustedSender(event);
      return run(event, arg);
    });
  const senderWindow = (event: IpcMainInvokeEvent) => BrowserWindow.fromWebContents(event.sender);

  handle(IpcChannel.appGetInfo, (): AppInfo => ({ version: app.getVersion(), platform: process.platform, electron: process.versions.electron }));
  handle(IpcChannel.settingsGet, () => settings.get());
  handle(IpcChannel.settingsUpdate, (_event, patch) => settings.update(patch));
  handle(IpcChannel.windowMinimize, (event) => senderWindow(event)?.minimize());
  handle(IpcChannel.windowToggleMaximize, (event) => {
    const window = senderWindow(event);
    if (!window) return;
    if (window.isMaximized()) window.unmaximize();
    else window.maximize();
  });
  handle(IpcChannel.windowClose, (event) => senderWindow(event)?.close());
  handle(IpcChannel.windowGetState, (event) => {
    const window = senderWindow(event);
    return window ? windowState(window) : { maximized: false };
  });
}

// TEAMGG_DESKTOP_SMOKE=1 loads the app hidden, checks the preload bridge, prints
// one JSON line and exits. It verifies a build without showing a window.
// With TEAMGG_DESKTOP_CAPTURE=<dir> it also saves a PNG of every page there.
const isSmokeTest = process.env.TEAMGG_DESKTOP_SMOKE === "1";
const captureDir = process.env.TEAMGG_DESKTOP_CAPTURE;
// TEAMGG_DESKTOP_DEMO_LCU=1 (or a gameflow phase such as ChampSelect) shows synthetic
// League Client data instead of connecting. Unpackaged builds only.
const demoLcuPhase = app.isPackaged ? undefined : process.env.TEAMGG_DESKTOP_DEMO_LCU;
const lcuTrace = process.env.TEAMGG_DESKTOP_LCU_TRACE === "1";
const pages = ["home", "live", "custom", "stats", "settings"];

// Walks through the login screens and every page with synthetic data and saves a PNG of each.
async function capturePages(window: BrowserWindow, dir: string): Promise<void> {
  mkdirSync(dir, { recursive: true });
  const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
  const run = (script: string) => window.webContents.executeJavaScript(script);
  const click = (selector: string) => run(`document.querySelector(${JSON.stringify(selector)})?.click()`);
  // React reads typed text from input events, so set the value through the native setter.
  const fill = (selector: string, value: string) =>
    run(`(() => {
      const input = document.querySelector(${JSON.stringify(selector)});
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, ${JSON.stringify(value)});
      input.dispatchEvent(new Event("input", { bubbles: true }));
    })()`);
  const capture = async (name: string, settleMs = 600) => {
    await wait(settleMs);
    // A hidden window can hand back its previous frame once; the second capture is current.
    await window.webContents.capturePage(undefined, { stayHidden: true });
    await wait(200);
    const image = await window.webContents.capturePage(undefined, { stayHidden: true });
    writeFileSync(join(dir, `${name}.png`), image.toPNG());
  };

  // First launch: full-window login, waiting for Riot, wrong password.
  await capture("login-first", 1500);
  await click(".riot-login");
  await capture("login-first-riot");
  await click(".riot-cancel");
  await wait(300);
  await fill('input[name="userId"]', demoCredentials.userId);
  await fill('input[name="password"]', "wrong-password");
  await click(".login-submit");
  await capture("login-first-error");
  await click(".skip-login");
  for (const page of pages) {
    await click(`[data-page="${page}"]`);
    // The home screen loads profile data and Data Dragon lists first.
    await capture(page, page === "home" ? 3000 : 600);
  }
  // Home: search suggestions, a searched summoner, then my profile right after a refresh.
  await click('[data-page="home"]');
  await run(`document.querySelector(".search input")?.focus()`);
  await fill(".search input", "소금");
  await capture("home-search", 1200);
  await run(`document.querySelector(".suggest .it")?.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }))`);
  // Demo profiles take 1.2 s, so the loading skeleton shows first.
  await capture("home-searched-loading", 300);
  await capture("home-searched", 1500);
  await click(".backbtn");
  await wait(600);
  await click(".renew");
  await capture("home-renewed", 1500);
  // Later logins use the popup; signing in shows the account in the title bar.
  await click('[data-page="home"]');
  await click(".login-btn");
  await capture("login-popup", 1500);
  await click(".riot-login");
  await capture("login-popup-riot");
  await click(".riot-cancel");
  await wait(300);
  await fill('input[name="userId"]', demoCredentials.userId);
  await fill('input[name="password"]', demoCredentials.password);
  await click(".login-submit");
  await wait(800);
  await click(".account-btn");
  await capture("account-menu");
}

async function runSmokeTest(window: BrowserWindow): Promise<void> {
  const errors: string[] = [];
  window.webContents.on("console-message", (details) => {
    if (details.level === "error") errors.push(details.message);
  });
  await new Promise<void>((resolve) => window.webContents.once("did-finish-load", () => resolve()));
  await new Promise((resolve) => setTimeout(resolve, 1500));
  const result = await window.webContents.executeJavaScript(`(async () => ({
    hasBridge: typeof window.teamgg?.app?.getInfo === "function" && typeof window.teamgg?.window?.close === "function" && typeof window.teamgg?.auth?.login === "function",
    hasNode: typeof window.require !== "undefined" || typeof window.process !== "undefined",
    info: await window.teamgg?.app?.getInfo(),
    settings: await window.teamgg?.settings?.get(),
    windowState: await window.teamgg?.window?.getState(),
    fonts: [...document.fonts].filter((font) => font.status === "loaded").map((font) => font.family).filter((family, index, all) => all.indexOf(family) === index),
    auth: await window.teamgg?.auth?.getState(),
    lcu: await (async () => {
      const status = await window.teamgg?.lcu?.getStatus();
      if (status?.state !== "connected") return { status };
      const summoner = await window.teamgg.lcu.getSummoner().catch((error) => String(error));
      const gameflow = await window.teamgg.lcu.getGameflow().catch((error) => String(error));
      // No names: only whether data arrived and the current phase.
      return { status, hasSummoner: typeof summoner?.puuid === "string", phase: gameflow?.phase ?? gameflow };
    })(),
  }))()`);
  if (captureDir) {
    await capturePages(window, captureDir).catch((error: unknown) => {
      errors.push(`capture failed: ${error instanceof Error ? error.message : String(error)}`);
    });
  }
  console.log(`TEAMGG_DESKTOP_SMOKE ${JSON.stringify({ ...result, errors })}`);
  app.exit(result.hasBridge && !result.hasNode && errors.length === 0 ? 0 : 1);
}

// A smoke test may run while the app is open: it gets its own profile folder and
// skips the single-instance lock, so it neither quits nor pops up the open window.
if (isSmokeTest) app.setPath("userData", join(app.getPath("temp"), "teamgg-desktop-smoke"));

if (!isSmokeTest && !app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => showMainWindow());

  app.whenReady().then(() => {
    // The app needs no camera, microphone, notifications or other web permissions.
    session.defaultSession.setPermissionRequestHandler((_webContents, _permission, callback) => callback(false));
    // Smoke tests keep settings and the login in memory and never touch the user's files.
    settings = new SettingsStore(isSmokeTest ? null : join(app.getPath("userData"), "settings.json"));
    registerIpc();
    const auth = new AuthManager({
      // Captures use a synthetic account and never reach the server.
      api: isSmokeTest && captureDir ? new DemoAuthApi() : new TeamggApi((url, init) => net.fetch(url, init)),
      store: isSmokeTest ? new MemorySessionStore() : new EncryptedSessionStore(join(app.getPath("userData"), "login.bin"), safeStorage),
      openBrowser: (url) => {
        if (!isSmokeTest) void shell.openExternal(url);
      },
    });
    setupAuthIpc(auth, () => mainWindow, assertTrustedSender);
    void auth.restore();
    const fetchJson = async (url: string) => {
      const response = await net.fetch(url, { signal: AbortSignal.timeout(15_000) });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return response.json();
    };
    const summoners = new SummonerService(
      // Captures use synthetic profiles and never reach the server.
      isSmokeTest && captureDir ? new DemoSummonerApi(1200) : new TeamggSummonerApi(new TeamggHttp((url, init) => net.fetch(url, init))),
      fetchJson,
    );
    const lastAccount = new LastAccountStore(isSmokeTest ? null : join(app.getPath("userData"), "last-client-account.json"));
    setupSummonerIpc(summoners, lastAccount, assertTrustedSender);
    const useDemo = Boolean(demoLcuPhase) || (isSmokeTest && Boolean(captureDir) && !app.isPackaged);
    const lcu = setupLcu(
      () => mainWindow,
      assertTrustedSender,
      useDemo ? new DemoLcuConnector(demoLcuPhase && demoLcuPhase !== "1" ? demoLcuPhase : "None") : undefined,
    );
    // The smoke test window stays hidden, so it never comes forward.
    lcu.on("summoner", (summoner) => {
      if (summoner) lastAccount.remember({ gameName: summoner.gameName, tagLine: summoner.tagLine });
    });
    if (!isSmokeTest) lcu.on("gameflow", createChampSelectWatcher(() => settings.get().showOnChampSelect, bringForwardWithoutFocus));
    mainWindow = createMainWindow();
    if (isSmokeTest) void runSmokeTest(mainWindow);
    else tray = createTray(showMainWindow, () => app.quit());

    app.on("activate", () => showMainWindow());
  });

  app.on("before-quit", () => {
    quitting = true;
  });

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });
}

