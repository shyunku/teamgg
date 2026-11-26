// team.gg web pages the app links to. They open in the default browser (the
// main process sends every new window there).
const webBase = "https://teamgg.kr";

export function openWeb(hashPath: string): void {
  window.open(`${webBase}/${hashPath}`, "_blank");
}
