#!/usr/bin/env bash
# AIRIS unter Linux: startet das Backend (Node) im Hintergrund und öffnet die Oberfläche als eigenes Fenster.
#
#   airis            Backend starten (falls nötig) und Fenster öffnen
#   airis start      nur das Backend starten
#   airis stop       Backend beenden
#   airis restart    neu starten
#   airis status     läuft es? welche Grafikkarten sieht AIRIS?
#   airis log        Backend-Log mitlesen
#
# Einstellungen (optional) in ~/.airis/airis.env, z. B. AIRIS_BILD_GPU=0 – siehe docs/LINUX.md.
set -euo pipefail

HIER="$(cd "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")" && pwd)"
REPO="$(cd "$HIER/../.." && pwd)"
DATA="${AIRIS_HOME:-$HOME/.airis}"
PORT="${AIRIS_PORT:-47317}"
URL="http://127.0.0.1:$PORT/"
LOG="$DATA/backend.log"
PIDFILE="$DATA/backend.pid"

laeuft()    { [ -f "$PIDFILE" ] && kill -0 "$(cat "$PIDFILE")" 2>/dev/null; }
port_offen() { (exec 3<>"/dev/tcp/127.0.0.1/$PORT") 2>/dev/null; }

starten() {
  if port_offen; then echo "AIRIS läuft schon ($URL)"; return 0; fi
  [ -d "$REPO/ui/dist" ] || { echo "Die Oberfläche ist noch nicht gebaut. Bitte zuerst ausführen: $HIER/setup.sh" >&2; exit 1; }
  [ -d "$REPO/agent-host/node_modules" ] || { echo "Abhängigkeiten fehlen. Bitte zuerst ausführen: $HIER/setup.sh --bauen" >&2; exit 1; }
  command -v node >/dev/null || { echo "Node.js fehlt (Version 22 oder neuer). Bitte $HIER/setup.sh ausführen." >&2; exit 1; }
  mkdir -p "$DATA"
  # Eigene Einstellungen (AIRIS_BILD_GPU, AIRIS_SD_ARGS, AIRIS_KONTEXT, AIRIS_OLLAMA …)
  if [ -f "$DATA/airis.env" ]; then set -a; . "$DATA/airis.env"; set +a; fi
  export AIRIS_PORT="$PORT"
  AIRIS_VERSION="$(node -p "require('$REPO/package.json').version" 2>/dev/null || echo dev)"; export AIRIS_VERSION
  cd "$REPO/agent-host"
  # setsid: eigene Prozessgruppe, damit „airis stop“ auch alle Kindprozesse (Claude Code, Bild-KI) trifft
  setsid nohup node --import tsx src/server.ts >>"$LOG" 2>&1 < /dev/null &
  echo $! > "$PIDFILE"
  for _ in $(seq 1 80); do port_offen && break; sleep 0.5; done
  if ! port_offen; then
    echo "Das Backend startet nicht. Letzte Zeilen aus $LOG:" >&2
    tail -n 20 "$LOG" >&2 || true
    exit 1
  fi
  echo "AIRIS läuft ($URL)"
}

beenden() {
  if laeuft; then
    pid="$(cat "$PIDFILE")"
    kill -TERM -- "-$pid" 2>/dev/null || kill -TERM "$pid" 2>/dev/null || true
    for _ in $(seq 1 20); do kill -0 "$pid" 2>/dev/null || break; sleep 0.25; done
    kill -KILL -- "-$pid" 2>/dev/null || true
    echo "AIRIS beendet"
  else
    echo "AIRIS läuft nicht"
  fi
  rm -f "$PIDFILE"
}

oeffnen() {
  # Chromium-Browser: eigenes Fenster ohne Adressleiste und eigenes Profil (Kamera-Freigabe bleibt gespeichert)
  for b in google-chrome google-chrome-stable chromium chromium-browser brave-browser microsoft-edge; do
    if command -v "$b" >/dev/null 2>&1; then
      nohup "$b" --app="$URL" --user-data-dir="$DATA/browser" --no-first-run >/dev/null 2>&1 &
      return 0
    fi
  done
  xdg-open "$URL" >/dev/null 2>&1 || echo "Bitte im Browser öffnen: $URL"
}

status() {
  if port_offen; then echo "Backend: läuft ($URL)"; else echo "Backend: aus"; fi
  if curl -fs --max-time 2 http://127.0.0.1:11434/api/version >/dev/null 2>&1; then
    echo "Ollama:  läuft"
    curl -fs --max-time 3 http://127.0.0.1:11434/api/ps | node -e '
      let s = ""; process.stdin.on("data", (d) => s += d).on("end", () => {
        const m = JSON.parse(s).models || [];
        if (!m.length) return console.log("         (kein Modell geladen)");
        for (const x of m) console.log(`         ${x.name}: ${(x.size_vram / 1e9).toFixed(1)} von ${(x.size / 1e9).toFixed(1)} GB im Grafikspeicher, Kontext ${x.context_length || "?"}`);
      });' 2>/dev/null || true
  else
    echo "Ollama:  nicht erreichbar (systemctl status ollama)"
  fi
  local n=0 d v
  for d in /sys/class/drm/card[0-9]/device /sys/class/drm/card[0-9][0-9]/device; do
    [ -r "$d/vendor" ] || continue
    [ "$(cat "$d/vendor")" = "0x1002" ] || continue
    v="$(cat "$d/mem_info_vram_total" 2>/dev/null || echo 0)"
    [ "$v" -ge 3000000000 ] || continue
    n=$((n + 1))
    printf 'GPU %s: AMD, %s MiB Speicher, belegt %s MiB, Auslastung %s %%\n' "$(basename "$(dirname "$d")")" "$((v / 1048576))" \
      "$(( $(cat "$d/mem_info_vram_used" 2>/dev/null || echo 0) / 1048576 ))" "$(cat "$d/gpu_busy_percent" 2>/dev/null || echo '?')"
  done
  [ "$n" -gt 0 ] || echo "GPU:     keine AMD-Karte mit amdgpu-Treiber gefunden"
}

case "${1:-open}" in
  open|"")  starten; oeffnen ;;
  start)    starten ;;
  stop)     beenden ;;
  restart)  beenden; sleep 1; starten ;;
  status)   status ;;
  log)      exec tail -n 80 -f "$LOG" ;;
  *)        sed -n '2,11p' "$0"; exit 1 ;;
esac
