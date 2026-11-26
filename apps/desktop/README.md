# team.gg Desktop

Electron desktop app for team.gg. It signs in to team.gg and connects to the running League of Legends client (LCU). Match history, statistics and custom game team building stay in the web client.

## Stack

- Electron (main and preload, TypeScript)
- Vite + React (renderer, TypeScript)
- electron-vite builds all three parts; pnpm manages dependencies

## Layout

```text
src/main/       Electron main process: window, IPC handlers, League Client connection
src/preload/    Exposes the typed window.teamgg API through contextBridge
src/shared/     IPC channel names and types shared by main, preload and renderer
src/renderer/   React UI
```

## Security defaults

- Windows run with `contextIsolation`, `sandbox` and no `nodeIntegration`; the renderer reaches the main process only through `window.teamgg`.
- IPC handlers accept calls only from the app's own top-level page.
- Navigation away from the app and new windows open in the default browser instead; only `https://` links are opened.
- Web permission requests are denied, and the renderer page has a Content Security Policy.

## Development

```powershell
pnpm install
pnpm dev        # Vite dev server + Electron
pnpm typecheck
pnpm build      # outputs to out/
```

`TEAMGG_DESKTOP_SMOKE=1` loads the app in a hidden window, checks the preload bridge, prints one `TEAMGG_DESKTOP_SMOKE {...}` line and exits with code 0 on success:

```powershell
pnpm build
$env:TEAMGG_DESKTOP_SMOKE = "1"; pnpm exec electron .
```
