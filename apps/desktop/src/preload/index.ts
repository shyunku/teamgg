import { contextBridge, ipcRenderer } from "electron";
import { IpcChannel, type TeamggDesktopApi } from "../shared/ipc";

const api: TeamggDesktopApi = {
  app: {
    getInfo: () => ipcRenderer.invoke(IpcChannel.appGetInfo),
  },
};

contextBridge.exposeInMainWorld("teamgg", api);
