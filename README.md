# team.gg

This monorepo contains the team.gg League of Legends match history, custom-game team builder, statistics, and ROFL replay analysis services.

## Repository structure

```text
apps/frontend/             Svelte web client
apps/desktop/              Electron + React desktop app (League Client integration)
apps/backend/              Go API server
apps/lol-replay-analyzer/  Node.js/TypeScript ROFL analysis server
apps/admin/                Go administrator operations API
```

## Development

Create the environment files for each service, then start all three services with Docker Compose.

```powershell
Copy-Item .env.example .env
Copy-Item apps/backend/.env.docker.example apps/backend/.env.docker
Copy-Item apps/lol-replay-analyzer/.env.docker.example apps/lol-replay-analyzer/.env.docker
Copy-Item apps/admin/.env.docker.example apps/admin/.env.docker
docker compose --profile development up --build
```

See [DOCKER.md](./DOCKER.md) for detailed Docker and deployment instructions.

## Production

When the frontend is hosted on Amazon S3, start the three server services.

```powershell
docker compose up -d --build backend replay-analyzer admin
```

## Operations CLI

`scripts/teamgg.ps1` runs read-only status and log commands, and confirmed restarts, on the production host over SSH. Add `scripts/bin` to `PATH` to use it as `teamgg` from PowerShell, cmd or Git Bash.

```powershell
teamgg logs -f                      # follow backend logs (Ctrl+C to stop)
teamgg logs replay-analyzer --since 2h --grep error
teamgg ps                           # container state and image build time
teamgg health                       # endpoints, disk, memory, retention timer
teamgg restart backend              # asks you to type the service name first
teamgg restart backend --recreate   # recreate to reload env files
```

The SSH host defaults to the `shyunku-main-2026` alias in `~/.ssh/config`. Override it with `TEAMGG_SSH_HOST`, and the repository path on the host with `TEAMGG_REMOTE_DIR`.

## License

team.gg is licensed under the [GNU General Public License v3.0](./LICENSE) (`GPL-3.0-only`).
