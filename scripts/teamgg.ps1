<#
.SYNOPSIS
  team.gg production operations CLI.

.DESCRIPTION
  Runs Docker Compose commands on the production host over SSH.
  logs, ps and health are read-only. restart asks for confirmation first.

  Environment variables:
    TEAMGG_SSH_HOST    SSH host or ~/.ssh/config alias (default: shyunku-main-2026)
    TEAMGG_REMOTE_DIR  repository path on the host (default: /home/ec2-user/workspace/teamgg)
#>

$ErrorActionPreference = 'Stop'

$SshHost = if ($env:TEAMGG_SSH_HOST) { $env:TEAMGG_SSH_HOST } else { 'shyunku-main-2026' }
$RemoteDir = if ($env:TEAMGG_REMOTE_DIR) { $env:TEAMGG_REMOTE_DIR } else { '/home/ec2-user/workspace/teamgg' }
$Services = @('backend', 'replay-analyzer', 'admin')

function Show-Usage {
    @'
Usage: teamgg <command> [options]

Commands
  logs [service] [-f] [-n N] [--since T] [--grep PATTERN]
                     Show container logs (default service: backend, last 200 lines).
                       -f, --follow      stream new lines (Ctrl+C to stop)
                       -n, --tail N      lines from the end, or "all"
                       --since T         e.g. 30m, 2h, 1d, 2026-11-20T14:00 (local time)
                       -g, --grep P      case-insensitive extended regex filter
                                         (avoid double quotes; Windows drops them)
  ps                 Container state, image build time and repository HEAD.
  health             Endpoint health, disk, memory, retention timer, recent errors.
  restart <service> [--recreate] [-y]
                     Restart a service and wait until it is healthy.
                       --recreate        always recreate the container (reloads env
                                         files; uses the currently built image)
                       -y, --yes         skip the confirmation prompt
  help               Show this help.

Services: backend, replay-analyzer, admin
Host: TEAMGG_SSH_HOST (default shyunku-main-2026), TEAMGG_REMOTE_DIR for the repository path
'@ | Write-Host
}

# Exit code of the last remote command. Functions never return values so that
# remote output is written straight to the console (live for logs -f).
$script:RemoteExit = 0

function Quote-Remote([string]$value) {
    # Single-quote a value for the remote bash shell.
    return "'" + ($value -replace "'", "'\''") + "'"
}

function Assert-Service([string]$service) {
    if ($Services -cnotcontains $service) {
        throw "Unknown service '$service'. Use one of: $($Services -join ', ')"
    }
}

function Invoke-Remote([string]$script, [switch]$Tty) {
    # The script travels base64-encoded so Windows PowerShell 5.1 argument
    # passing cannot mangle quotes in it.
    $body = "set -o pipefail`ncd $(Quote-Remote $RemoteDir) || exit 1`n" + $script
    $bytes = [Text.Encoding]::UTF8.GetBytes(($body -replace "`r", ''))
    $encoded = [Convert]::ToBase64String($bytes)
    # -q hides banners and "Connection closed"; connection errors still print.
    $sshArgs = @('-q', '-o', 'ConnectTimeout=15', '-o', 'ServerAliveInterval=30')
    # Force a remote pseudo-terminal so the remote process gets SIGHUP and
    # stops when the local session ends (Ctrl+C or a closed window).
    if ($Tty) { $sshArgs += '-tt' }
    # The host's ~/.bashrc sets an EXIT trap that calls tput; clear it so a
    # session without TERM does not print a tput warning.
    & ssh @sshArgs $SshHost "trap - EXIT; echo $encoded | base64 -d | bash"
    $script:RemoteExit = $LASTEXITCODE
    if ($script:RemoteExit -eq 255) {
        Write-Host "teamgg: SSH to '$SshHost' failed or was dropped (exit 255). Check the host, network and 'ssh $SshHost'. A restart that already started keeps running; check 'teamgg ps'." -ForegroundColor Red
    }
}

function Read-Value([string[]]$arguments, [int]$index, [string]$name) {
    if ($index -ge $arguments.Count) { throw "$name needs a value" }
    return $arguments[$index]
}

function Invoke-Logs([string[]]$arguments) {
    $service = 'backend'
    $follow = $false
    $tail = '200'
    $since = ''
    $pattern = ''
    for ($i = 0; $i -lt $arguments.Count; $i++) {
        $arg = $arguments[$i]
        switch -CaseSensitive ($arg) {
            { $_ -cin '-f', '--follow' } { $follow = $true; continue }
            { $_ -cin '-n', '--tail' } { $i++; $tail = Read-Value $arguments $i $arg; continue }
            '--since' { $i++; $since = Read-Value $arguments $i $arg; continue }
            { $_ -cin '-g', '--grep' } { $i++; $pattern = Read-Value $arguments $i $arg; continue }
            default {
                if ($arg.StartsWith('-')) { throw "Unknown logs option '$arg'" }
                Assert-Service $arg
                $service = $arg
            }
        }
    }
    if ($tail -notmatch '^(\d+|all)$') { throw "Invalid --tail '$tail'" }
    if ($since -and $since -notmatch '^(\d+[smhd]?|\d{4}-\d{2}-\d{2}(T[0-9:]+)?)$') { throw "Invalid --since '$since'" }
    # docker compose accepts s/m/h durations only.
    if ($since -match '^(\d+)d$') { $since = "$([int]$Matches[1] * 24)h" }
    # The host runs in UTC; read timestamps as this machine's local time (KST).
    if ($since -match '^\d{4}-\d{2}-\d{2}') {
        $since = ([datetime]::Parse($since.Replace('T', ' '))).ToUniversalTime().ToString("yyyy-MM-dd'T'HH:mm:ss'Z'")
    }

    $command = "docker compose logs --no-log-prefix --tail $tail"
    if ($since) { $command += " --since $(Quote-Remote $since)" }
    if ($follow) { $command += ' --follow' }
    $command += " $service 2>&1"
    if ($pattern) {
        # Fail when docker fails; grep exit 1 only means nothing matched.
        $command = "$command | grep --line-buffered -i -E -- $(Quote-Remote $pattern)`nstatus=(`"`${PIPESTATUS[@]}`")`n[ `"`${status[0]}`" -eq 0 ] && [ `"`${status[1]}`" -le 1 ]"
    }
    Invoke-Remote $command -Tty:$follow
}

function Invoke-Ps {
    $script = @'
git log --format='HEAD %h %ci %s' -1
docker compose ps --format 'table {{.Service}}\t{{.State}}\t{{.Status}}'
echo
for service in backend replay-analyzer admin; do
  cid="$(docker compose ps -q "$service" 2>/dev/null)"
  [ -n "$cid" ] || { echo "$service: not running"; continue; }
  running="$(docker inspect -f '{{.Image}}' "$cid")"
  built="$(docker image inspect -f '{{.Id}}' "$(docker inspect -f '{{.Config.Image}}' "$cid")" 2>/dev/null)"
  note=""; [ -n "$built" ] && [ "$built" != "$running" ] && note=" (a newer image is built but not running)"
  echo "$service: image built $(docker inspect -f '{{.Created}}' "$running" | cut -c1-19)Z, started $(docker inspect -f '{{.State.StartedAt}}' "$cid" | cut -c1-19)Z$note"
done
'@
    Invoke-Remote $script
}

function Invoke-Health {
    $script = @'
echo "time    $(TZ=Asia/Seoul date '+%F %T') KST"
probe() {
  cid="$(docker compose ps -q "$1" 2>/dev/null)"
  if [ -z "$cid" ]; then printf '%-16s %s\n' "$1" "not running"; return; fi
  state="$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$cid")"
  http="$(curl -s -o /dev/null -w '%{http_code} %{time_total}s' --max-time 10 "$2")"
  printf '%-16s %-10s http %s\n' "$1" "$state" "$http"
}
probe backend http://127.0.0.1:7713/ping
probe replay-analyzer http://127.0.0.1:7720/health
probe admin http://127.0.0.1:7730/health
echo
df -h / | awk 'NR==2 {print "disk    " $4 " free of " $2 " (" $5 " used)"}'
free -h | awk '/^Mem:/ {print "memory  " $7 " available of " $2} /^Swap:/ {print "swap    " $3 " used of " $2}'
echo
systemctl list-timers teamgg-retention.timer --no-pager 2>/dev/null | sed -n '1,2p'
last="$(journalctl -u teamgg-retention.service --since '-30 days' --no-pager -o cat 2>/dev/null | grep '"event"' | grep -vE '"(not_due|outside_window)"' | tail -1)"
echo "retention last event: ${last:-none in 30 days}"
echo
echo "backend error/panic lines in the last hour: $(docker compose logs --since 1h backend 2>&1 | grep -ciE 'error|panic')"
'@
    Invoke-Remote $script
}

function Invoke-Restart([string[]]$arguments) {
    $service = ''
    $recreate = $false
    $yes = $false
    foreach ($arg in $arguments) {
        switch -CaseSensitive ($arg) {
            '--recreate' { $recreate = $true; continue }
            { $_ -cin '-y', '--yes' } { $yes = $true; continue }
            default {
                if ($arg.StartsWith('-')) { throw "Unknown restart option '$arg'" }
                Assert-Service $arg
                $service = $arg
            }
        }
    }
    if (-not $service) { throw "restart needs a service: $($Services -join ', ')" }

    $preview = @'
cid="$(docker compose ps -q __SERVICE__)"
[ -n "$cid" ] || { echo "__SERVICE__ is not running"; exit 3; }
running="$(docker inspect -f '{{.Image}}' "$cid")"
built="$(docker image inspect -f '{{.Id}}' "$(docker inspect -f '{{.Config.Image}}' "$cid")" 2>/dev/null)"
echo "current: started $(docker inspect -f '{{.State.StartedAt}}' "$cid" | cut -c1-19)Z, image ${running:7:12}"
if [ __RECREATE__ = 1 ] && [ -n "$built" ] && [ "$built" != "$running" ]; then
  echo "WARNING: --recreate will switch to the newer built image ${built:7:12} (a deployment)."
fi
'@
    $flag = if ($recreate) { '1' } else { '0' }
    Invoke-Remote ($preview.Replace('__SERVICE__', $service).Replace('__RECREATE__', $flag))
    if ($script:RemoteExit -ne 0) { return }

    $action = if ($recreate) { 'recreate' } else { 'restart' }
    if (-not $yes) {
        Write-Host "This will $action '$service' on PRODUCTION ($SshHost). The service is briefly unavailable."
        $answer = Read-Host "Type the service name to continue"
        if ($answer -cne $service) { Write-Host 'Cancelled.'; $script:RemoteExit = 1; return }
    }

    # The restart runs detached on the host and writes to a log that is
    # streamed here, so Ctrl+C or a dropped connection cannot interrupt
    # docker compose halfway through a recreate.
    $run = @'
step=/tmp/teamgg-restart-__SERVICE__.sh
log=/tmp/teamgg-restart-__SERVICE__.log
cat > "$step" <<'TEAMGG_STEP'
cd "$1" || exit 1
if [ __RECREATE__ = 1 ]; then
  docker compose up -d --no-build --no-deps --force-recreate __SERVICE__ || exit 1
else
  docker compose restart __SERVICE__ || exit 1
fi
for i in $(seq 1 24); do
  sleep 10
  status="$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$(docker compose ps -q __SERVICE__)" 2>/dev/null)"
  echo "  $((i * 10))s: ${status:-missing}"
  case "$status" in healthy|running) echo "__SERVICE__ is $status"; exit 0 ;; esac
done
echo "__SERVICE__ did not become healthy within 240s; last logs:"
docker compose logs --no-log-prefix --tail 40 __SERVICE__
exit 1
TEAMGG_STEP
: > "$log"
setsid nohup bash "$step" "$PWD" > "$log" 2>&1 < /dev/null &
pid=$!
echo "restart running on the host (pid $pid, log $log); Ctrl+C here does not stop it"
tail --pid="$pid" -n +1 -f "$log"
wait "$pid"
'@
    Invoke-Remote ($run.Replace('__SERVICE__', $service).Replace('__RECREATE__', $flag))
}

$previousEncoding = [Console]::OutputEncoding
try {
    # Remote logs are UTF-8 (Korean messages); make the console render them.
    [Console]::OutputEncoding = [Text.Encoding]::UTF8
    $command = if ($args.Count -gt 0) { [string]$args[0] } else { 'help' }
    $rest = if ($args.Count -gt 1) { [string[]]$args[1..($args.Count - 1)] } else { [string[]]@() }
    switch ($command) {
        'logs' { Invoke-Logs $rest }
        'ps' { Invoke-Ps }
        'health' { Invoke-Health }
        'restart' { Invoke-Restart $rest }
        { $_ -in 'help', '-h', '--help' } { Show-Usage }
        default { Write-Host "Unknown command '$command'."; Show-Usage; $script:RemoteExit = 1 }
    }
    exit $script:RemoteExit
}
catch {
    Write-Host "teamgg: $($_.Exception.Message)" -ForegroundColor Red
    exit 1
}
finally {
    [Console]::OutputEncoding = $previousEncoding
}
