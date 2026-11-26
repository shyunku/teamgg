# team.gg Desktop

Electron desktop app for team.gg. It connects to the running League of Legends client (LCU), signs in to team.gg and shows the home (profile), LIVE, custom game and champion statistics screens from the #85.4 design (`docs/designs/pc-0.12.0-desktop-shell-mock.html`).

## Stack

- Electron (main and preload, TypeScript)
- Vite + React (renderer, TypeScript)
- electron-vite builds all three parts; pnpm manages dependencies

## Layout

```text
src/main/       Electron main process: window, IPC handlers, team.gg login, summoner data, League Client connection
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

## team.gg login

`src/main/auth/` signs in to the team.gg API (`https://api.teamgg.kr/v1`) from the main process. Requests carry `X-Teamgg-Client: desktop`, so the server keeps the app's login session apart from web and mobile ones; refreshing or logging out here never signs out another client.

- The first launch shows a full-window login with "use without signing in"; after that the title bar opens a login popup. Signing in shows the account (Riot profile icon and name) with a menu: team.gg account page on the web, settings, logout.
- Id login sends the same `sha256(id + password)` as the web.
- Riot login opens Riot's sign-in page (only `https://auth.riotgames.com`) in the default browser and polls the server every 2 seconds for up to 5 minutes. A Riot account used with team.gg for the first time gets a new team.gg account right away.
- Tokens never reach the renderer, which only learns who is signed in. The login is saved as `login.bin` in the app data folder, encrypted with the OS (`safeStorage`, DPAPI on Windows); without OS encryption it is kept in memory only.
- The access token is refreshed before it expires or when the server answers 401, one refresh at a time (the server rotates refresh tokens). A refused refresh signs the app out. Offline starts keep the saved login.
- Logout ends this session on the server and deletes the saved login.

## Home (summoner profile)

`src/main/summoner/` loads summoner profiles from the team.gg backend for the home screen, the same data as the web's 전적 page (`/v1/summoner`, `/v1/matches`, `/v1/renewSummoner`, `/v1/quickSearch`). The backend only allows the web origin for browser calls, so these requests are made by the main process too.

- Home shows the League Client account; while the client is closed it shows the last client account (remembered as `last-client-account.json` in the app data folder).
- The title bar search opens another summoner (`name#tag`, tag KR1 when left out) and suggests up to 5 summoners stored on team.gg while typing. The home tab or "내 프로필로 돌아가기" returns to my profile.
- The recent summary, champion records, teammates (players on the same team in two or more of the recent games) and match badges are computed from the recent games in `mapper.ts`, as the web does in the browser.
- Images come from Data Dragon (the only image host the page allows). The main process loads the champion, summoner spell and rune lists of the backend's Data Dragon version and sends finished image URLs. Rank emblems and position icons are bundled from the web app.
- Refreshing (전적 갱신) is allowed 2 minutes after the last refresh, like the web.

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

Smoke tests keep settings and the login in memory and use their own profile folder in the temp directory, so they never read or change the user's saved files and can run while the app is open.

With `TEAMGG_DESKTOP_CAPTURE=<folder>` the smoke test also walks through the login screens (first launch, waiting for Riot, wrong password, popup, signed-in account menu) and every page, saving a PNG of each. Capturing uses synthetic League Client data, a synthetic team.gg account and synthetic summoner profiles that never reach the team.gg server, so screenshots never show a real account. It also captures the home search suggestions, a searched summoner while loading (skeleton) and loaded, and the profile right after a refresh.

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
