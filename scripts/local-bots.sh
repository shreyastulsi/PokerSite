#!/bin/bash
# Session-only macOS jobs. Do not take ownership of a separately started crew.
set -euo pipefail
cd "$(dirname "$0")/.."
if [[ $(uname) != Darwin ]]; then
  echo "On other systems use npm run bots and npm run bots:floor in separate terminals." >&2
  exit 1
fi

action=${1:-start}
port=${BOTS_PORT:-8899}
[[ $port =~ ^[0-9]{1,5}$ ]] && ((port > 0 && port <= 65535)) || { echo 'Invalid BOTS_PORT' >&2; exit 1; }
url="http://127.0.0.1:$port"
logs="$HOME/Library/Logs/PolarPoker"
if [[ $action == start ]]; then
  node --input-type=module - "$url" <<'JS'
const url = process.argv[2];
try {
  const res = await fetch(url + '/config', { redirect: 'error', signal: AbortSignal.timeout(5000) });
  const config = await res.json();
  if (!res.ok || config.realMoney !== false || !config.stakes?.length) throw Error();
} catch {
  console.error('Start the local play-money server at ' + url + ' first.');
  process.exit(1);
}
JS
  loader=$(node --input-type=module -e "console.log(import.meta.resolve('tsx'))")
  mkdir -p "$logs"
fi

for crew in main floor; do
  label="local.polarpoker.bots.$port.$crew"
  log="$logs/$crew-$port.log"
  if [[ $action == stop ]]; then
    if launchctl list "$label" >/dev/null 2>&1; then
      launchctl remove "$label"
      echo "Stopping $crew."
    fi
    continue
  fi
  if [[ $action != start && $action != status ]]; then
    echo 'Use start, status or stop.' >&2
    exit 1
  fi
  if launchctl list "$label" >/dev/null 2>&1; then
    echo "$crew managed by launchd. Log at $log"
    tail -n 2 "$log" 2>/dev/null || true
    if [[ -s "$logs/$crew-$port.err" ]]; then tail -n 1 "$logs/$crew-$port.err"; fi
    continue
  fi
  set --
  pattern='[ /]src/play\.ts$'
  if [[ $crew == floor ]]; then
    set -- --floor
    pattern='[ /]src/play\.ts --floor'
  fi
  if pgrep -u "$(id -u)" -f "$pattern" >/dev/null; then
    echo "$crew already started separately. Leaving it alone."
    continue
  fi
  if [[ $action == status ]]; then echo "$crew stopped."; continue; fi
  launchctl submit -l "$label" -o "$log" -e "$logs/$crew-$port.err" -- \
    /usr/bin/env "BOTS_URL=$url" "$(command -v node)" --import "$loader" \
    "$PWD/apps/bots/src/play.ts" "$@"
  echo "Starting $crew on $url. Log at $log"
done
