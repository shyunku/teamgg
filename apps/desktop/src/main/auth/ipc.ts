import { ipcMain, type BrowserWindow, type IpcMainInvokeEvent } from "electron";
import { IpcChannel } from "../../shared/ipc";
import { parseLoginInput, type AuthManager } from "./manager";

/** Answers the renderer's login requests and pushes login state changes to the window. */
export function setupAuthIpc(
  manager: AuthManager,
  getWindow: () => BrowserWindow | null,
  assertTrustedSender: (event: IpcMainInvokeEvent) => void,
): void {
  manager.on("state", (state) => {
    const window = getWindow();
    if (window && !window.isDestroyed()) window.webContents.send(IpcChannel.authState, state);
  });

  const handle = (channel: string, run: (arg: unknown) => unknown) =>
    ipcMain.handle(channel, (event, arg: unknown) => {
      assertTrustedSender(event);
      return run(arg);
    });
  handle(IpcChannel.authGetState, () => manager.getState());
  handle(IpcChannel.authLogin, (arg) => {
    const input = parseLoginInput(arg);
    if (!input) return { ok: false, error: "invalid", message: "아이디와 비밀번호를 확인해 주세요." };
    return manager.login(input.userId, input.password);
  });
  handle(IpcChannel.authRiotStart, () => manager.startRiot());
  handle(IpcChannel.authRiotReopen, () => manager.reopenRiot());
  handle(IpcChannel.authRiotCancel, () => manager.cancelRiot());
  handle(IpcChannel.authLogout, () => manager.logout());
}
