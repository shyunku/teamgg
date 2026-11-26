# team.gg Desktop

Electron desktop app for team.gg. It connects to the running League of Legends client (LCU), signs in to team.gg and shows the home (profile), LIVE, custom game and champion statistics screens from the #85.4 design (`docs/designs/pc-0.12.0-desktop-shell-mock.html`).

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
resources/      Window and tray icons used by the main process
```

## Window and tray

- The window has no system frame; the app draws its own title bar with the window buttons, and the top bar is the drag area.
- Closing the window hides it to the tray while the "close to tray" setting is on (default). The tray menu reopens or quits the app.
- When champion select starts, the window comes to the front without taking keyboard focus (setting, default on).
- Settings are stored as `settings.json` in the app data folder.
- Fonts are bundled: Oxanium for Latin letters and digits, Noto Sans KR for Hangul (both SIL OFL 1.1). `src/renderer/src/fonts.css` adjusts Oxanium's size and line metrics to match Noto Sans KR.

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

With `TEAMGG_DESKTOP_CAPTURE=<folder>` the smoke test also saves a PNG of every page. Capturing uses synthetic League Client data, so screenshots never show a real account.

`TEAMGG_DESKTOP_DEMO_LCU` (unpackaged builds only) replaces the League Client with synthetic data: `1` for a connected idle client, a gameflow phase such as `ChampSelect`, or `offline` for a client that is not running.

```powershell
$env:TEAMGG_DESKTOP_SMOKE = "1"; $env:TEAMGG_DESKTOP_DEMO_LCU = "ChampSelect"; $env:TEAMGG_DESKTOP_CAPTURE = "..\..\.local\desktop"; pnpm exec electron .
```

## League Client connection

`src/main/lcu/` finds the running League Client and keeps one connection to it.

- Discovery reads the `lockfile` in known install directories every 2 seconds. If none is found, it asks the OS for the `LeagueClientUx` command line at most every 10 seconds and remembers the install directory in the app data folder.
- HTTPS and the WebSocket (WAMP subscriptions) verify the client certificate against Riot's public root (`riotgames.pem`).
- The renderer gets only the current summoner, gameflow session and champion select session, mapped to the shapes in `src/shared/lcu.ts`. Raw LCU data such as custom lobby passwords and player identities is dropped, and there is no generic LCU request channel.

`TEAMGG_DESKTOP_LCU_TRACE=1` logs connection and phase changes to the console without names or ids.

```powershell
pnpm test
$env:TEAMGG_DESKTOP_LCU_TRACE = "1"; pnpm dev
```
