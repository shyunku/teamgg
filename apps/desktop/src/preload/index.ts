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
