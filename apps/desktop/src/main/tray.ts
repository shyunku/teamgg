import { Menu, nativeImage, Tray } from "electron";
import trayIconPath from "../../resources/tray.ico?asset";

/** Tray icon that keeps the app reachable while its window is hidden. */
export function createTray(showWindow: () => void, quit: () => void): Tray {
  const tray = new Tray(nativeImage.createFromPath(trayIconPath));
  tray.setToolTip("team.gg");
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: "team.gg 열기", click: showWindow },
      { type: "separator" },
      { label: "종료", click: quit },
    ]),
  );
  tray.on("click", showWindow);
  return tray;
}
