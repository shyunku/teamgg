import { contextBridge, ipcRenderer, type IpcRendererEvent } from "electron";
import { IpcChannel, type TeamggDesktopApi, type Unsubscribe } from "../shared/ipc";

// Wraps a main -> renderer channel so the page never sees the IpcRendererEvent.
function subscribe<T>(channel: string, listener: (payload: T) => void): Unsubscribe {
  const handler = (_event: IpcRendererEvent, payload: T) => listener(payload);
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
}

const api: TeamggDesktopApi = {
  app: {
    getInfo: () => ipcRenderer.invoke(IpcChannel.appGetInfo),
  },
  settings: {
    get: () => ipcRenderer.invoke(IpcChannel.settingsGet),
    update: (patch) => ipcRenderer.invoke(IpcChannel.settingsUpdate, patch),
  },
  window: {
    minimize: () => ipcRenderer.invoke(IpcChannel.windowMinimize),
    toggleMaximize: () => ipcRenderer.invoke(IpcChannel.windowToggleMaximize),
    close: () => ipcRenderer.invoke(IpcChannel.windowClose),
    getState: () => ipcRenderer.invoke(IpcChannel.windowGetState),
    onState: (listener) => subscribe(IpcChannel.windowState, listener),
  },
  auth: {
    getState: () => ipcRenderer.invoke(IpcChannel.authGetState),
    onState: (listener) => subscribe(IpcChannel.authState, listener),
    login: (userId, password) => ipcRenderer.invoke(IpcChannel.authLogin, { userId, password }),
    riotStart: () => ipcRenderer.invoke(IpcChannel.authRiotStart),
    riotReopen: () => ipcRenderer.invoke(IpcChannel.authRiotReopen),
    riotCancel: () => ipcRenderer.invoke(IpcChannel.authRiotCancel),
    logout: () => ipcRenderer.invoke(IpcChannel.authLogout),
  },
  summoner: {
    getHome: (id) => ipcRenderer.invoke(IpcChannel.summonerGetHome, { gameName: id.gameName, tagLine: id.tagLine }),
    renew: (puuid, id) => ipcRenderer.invoke(IpcChannel.summonerRenew, { puuid, gameName: id.gameName, tagLine: id.tagLine }),
    search: (keyword) => ipcRenderer.invoke(IpcChannel.summonerSearch, keyword),
    getLastAccount: () => ipcRenderer.invoke(IpcChannel.summonerGetLastAccount),
  },
  lcu: {
    getStatus: () => ipcRenderer.invoke(IpcChannel.lcuGetStatus),
    getSummoner: () => ipcRenderer.invoke(IpcChannel.lcuGetSummoner),
    getGameflow: () => ipcRenderer.invoke(IpcChannel.lcuGetGameflow),
    getChampSelect: () => ipcRenderer.invoke(IpcChannel.lcuGetChampSelect),
    onStatus: (listener) => subscribe(IpcChannel.lcuStatus, listener),
    onSummoner: (listener) => subscribe(IpcChannel.lcuSummoner, listener),
    onGameflow: (listener) => subscribe(IpcChannel.lcuGameflow, listener),
    onChampSelect: (listener) => subscribe(IpcChannel.lcuChampSelect, listener),
  },
};

contextBridge.exposeInMainWorld("teamgg", api);
