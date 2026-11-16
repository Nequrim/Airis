#!/usr/bin/env bash
# AIRIS auf Pop!_OS / Ubuntu einrichten – mit AMD-Karten (z. B. 3–5× RX 580 8 GB) über Vulkan.
#
#   scripts/linux/setup.sh                  alles einrichten (fragt vor jedem größeren Schritt)
#   scripts/linux/setup.sh --bauen          nur Abhängigkeiten + Oberfläche neu bauen (nach „git pull“)
#
# Optionen:
#   --ja               keine Rückfragen
#   --modelle "a b"    Ollama-Modelle laden (Standard: qwen3.5:9b qwen3-vl:8b)
#   --gross            zusätzlich qwen3.6:35b-a3b-coding laden (22 GB, passt ab 3–4 Karten)
#   --bild-gpu N       Karte N (0, 1, …) nur für Bilder reservieren; Ollama nutzt die übrigen Karten
#   --sd-bauen         stable-diffusion.cpp mit Vulkan selbst kompilieren (wenn es kein fertiges Linux-Paket gibt)
#   --ohne-ollama      Ollama weder installieren noch einrichten
#
# Das Skript ändert nur, was hier steht; vor sudo-Befehlen wird gesagt, was passiert.
set -euo pipefail

HIER="$(cd "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")" && pwd)"
REPO="$(cd "$HIER/../.." && pwd)"
DATA="${AIRIS_HOME:-$HOME/.airis}"

JA=0; NUR_BAUEN=0; GROSS=0; SD_BAUEN=0; OHNE_OLLAMA=0; BILD_GPU=""
MODELLE="qwen3.5:9b qwen3-vl:8b"
while [ $# -gt 0 ]; do
  case "$1" in
    --ja) JA=1 ;;
    --bauen) NUR_BAUEN=1 ;;
    --gross) GROSS=1 ;;
    --sd-bauen) SD_BAUEN=1 ;;
    --ohne-ollama) OHNE_OLLAMA=1 ;;
    --modelle) shift; MODELLE="${1:?--modelle braucht eine Liste, z. B. --modelle \"qwen3.5:9b\"}" ;;
    --bild-gpu) shift; BILD_GPU="${1:?--bild-gpu braucht eine Zahl}" ;;
    -h|--help) sed -n '2,16p' "$0"; exit 0 ;;
    *) echo "Unbekannte Option: $1 (Hilfe: --help)" >&2; exit 1 ;;
  esac
  shift
done
[ "$GROSS" -eq 1 ] && MODELLE="$MODELLE qwen3.6:35b-a3b-coding"

schritt() { printf '\n\033[1;35m==> %s\033[0m\n' "$*"; }
ok()      { printf '  \033[32m✓\033[0m %s\n' "$*"; }
warn()    { printf '  \033[33m!\033[0m %s\n' "$*"; }
fehler()  { printf '  \033[31m✗ %s\033[0m\n' "$*" >&2; exit 1; }
frage() {   # frage "Text" → 0 = ja
  [ "$JA" -eq 1 ] && return 0
  local a; read -r -p "  $1 [J/n] " a || a=""
  case "$a" in n|N|nein|Nein) return 1 ;; *) return 0 ;; esac
}

[ "$(id -u)" -ne 0 ] || fehler "Bitte als normaler Benutzer starten, nicht als root (sudo wird bei Bedarf selbst benutzt)."

# ------------------------------------------------------------------ nur neu bauen
bauen() {
  schritt "AIRIS bauen (Backend und Oberfläche)"
  command -v node >/dev/null || fehler "Node.js fehlt – bitte ohne --bauen einrichten."
  (cd "$REPO/agent-host" && npm ci --no-audit --no-fund)
  (cd "$REPO/ui" && npm ci --no-audit --no-fund && npm run build)
  # Offline-Dateien der Bilderkennung (MediaPipe + Modelle, einmalig ~40 MB nach ~/airis-cache)
  node "$REPO/scripts/vendor.mjs" "$REPO/ui/dist"
  [ -x "$REPO/agent-host/node_modules/@anthropic-ai/claude-agent-sdk-linux-x64/claude" ] \
    || warn "Die Claude-Code-Programmdatei für linux-x64 fehlt im SDK (npm ci --include=optional im Ordner agent-host)."
  ok "gebaut"
}

if [ "$NUR_BAUEN" -eq 1 ]; then bauen; echo; echo "Fertig. Start mit: $HIER/airis.sh"; exit 0; fi

# ------------------------------------------------------------------ 1. Systempakete
schritt "1/7 Systempakete (apt)"
command -v apt-get >/dev/null || fehler "Dieses Skript ist für Pop!_OS/Ubuntu/Debian (apt). Auf anderen Systemen die Pakete aus docs/LINUX.md von Hand installieren."
echo "  Installiert: curl git unzip zip zenity python3-venv python3-pip pciutils xdg-utils, Mesa-Vulkan-Treiber (RADV), vulkan-tools,"
echo "  speech-dispatcher + espeak-ng (Stimme von AIRIS-KID im Browser)."
if frage "Mit sudo installieren?"; then
  sudo apt-get update
  sudo apt-get install -y curl git ca-certificates unzip zip zenity python3 python3-venv python3-pip pciutils xdg-utils \
    mesa-vulkan-drivers libvulkan1 vulkan-tools speech-dispatcher espeak-ng
  ok "Pakete installiert"
else
  warn "übersprungen"
fi

# ------------------------------------------------------------------ 2. Node.js 22
schritt "2/7 Node.js (Version 22 oder neuer)"
node_ok() { command -v node >/dev/null && [ "$(node -p 'process.versions.node.split(".")[0]')" -ge 22 ]; }
if node_ok; then
  ok "Node $(node -v)"
else
  echo "  Node.js 22+ fehlt (gefunden: $(node -v 2>/dev/null || echo keins)). Installation über das offizielle NodeSource-Paket:"
  echo "  lädt https://deb.nodesource.com/setup_22.x und führt es mit sudo aus (richtet die apt-Quelle ein)."
  if frage "Node.js 22 jetzt installieren?"; then
    curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
    sudo apt-get install -y nodejs
    node_ok || fehler "Node.js 22 konnte nicht installiert werden."
    ok "Node $(node -v)"
  else
    fehler "Ohne Node.js 22 geht es nicht (Alternative: nvm oder fnm, dann Skript erneut starten)."
  fi
fi

# ------------------------------------------------------------------ 3. Grafikkarten prüfen
schritt "3/7 Grafikkarten (Vulkan)"
amd_karten() {
  local n=0 d v
  for d in /sys/class/drm/card[0-9]/device /sys/class/drm/card[0-9][0-9]/device; do
    [ -r "$d/vendor" ] || continue
    [ "$(cat "$d/vendor")" = "0x1002" ] || continue
    v="$(cat "$d/mem_info_vram_total" 2>/dev/null || echo 0)"
    [ "$v" -ge 3000000000 ] && n=$((n + 1))
  done
  echo "$n"
}
AMD="$(amd_karten)"
VULKAN=0
if command -v vulkaninfo >/dev/null; then
  VULKAN="$(vulkaninfo --summary 2>/dev/null | grep -c 'PHYSICAL_DEVICE_TYPE_DISCRETE_GPU' || true)"
  vulkaninfo --summary 2>/dev/null | grep 'deviceName' | sed 's/^[[:space:]]*/    /' || true
fi
ok "amdgpu-Treiber sieht $AMD AMD-Karte(n), Vulkan sieht $VULKAN dedizierte Karte(n)"
if [ "$AMD" -eq 0 ]; then
  warn "Keine AMD-Karte mit amdgpu-Treiber gefunden. Prüfen mit: lspci -k | grep -A3 VGA  (Treiber soll „amdgpu“ sein, nicht „radeon“)."
elif [ "$VULKAN" -lt "$AMD" ]; then
  warn "Vulkan sieht weniger Karten als der Treiber. Meist fehlen Rechte (Gruppe „render“/„video“) – nach Abschluss ab- und wieder anmelden, dann: vulkaninfo --summary"
fi
if ! id -nG | tr ' ' '\n' | grep -qx render || ! id -nG | tr ' ' '\n' | grep -qx video; then
  echo "  Dein Benutzer ist nicht in den Gruppen „render“ und „video“ (nötig für den Zugriff auf die Karten)."
  if frage "Zu den Gruppen hinzufügen (sudo usermod)?"; then
    sudo usermod -aG render,video "$USER"
    warn "Einmal ab- und wieder anmelden, damit es wirkt."
  fi
fi

# ------------------------------------------------------------------ 4. Ollama
OLLAMA_NEU=0
if [ "$OHNE_OLLAMA" -eq 0 ]; then
  schritt "4/7 Ollama (Vulkan statt ROCm: ROCm unterstützt Polaris/RX 580 nicht mehr)"
  if ! command -v ollama >/dev/null; then
    echo "  Ollama fehlt. Installation mit dem offiziellen Skript https://ollama.com/install.sh (sudo, legt den Dienst „ollama“ an)."
    if frage "Ollama jetzt installieren?"; then
      curl -fsSL https://ollama.com/install.sh | sh
      OLLAMA_NEU=1
    else
      fehler "Ohne Ollama gibt es keine Sprachmodelle (oder mit --ohne-ollama einen entfernten Ollama über AIRIS_OLLAMA nutzen)."
    fi
  fi
  ok "$(ollama --version 2>&1 | tail -n1)"

  KARTEN="$VULKAN"; [ "$KARTEN" -gt 0 ] || KARTEN="$AMD"
  UEBRIGE=""
  if [ -n "$BILD_GPU" ]; then
    [ "$KARTEN" -ge 2 ] || fehler "--bild-gpu braucht mindestens 2 Karten."
    [ "$BILD_GPU" -lt "$KARTEN" ] || fehler "--bild-gpu $BILD_GPU: es gibt nur die Karten 0 bis $((KARTEN - 1))."
    for i in $(seq 0 $((KARTEN - 1))); do [ "$i" -ne "$BILD_GPU" ] && UEBRIGE="${UEBRIGE:+$UEBRIGE,}$i"; done
  fi

  DROPIN=/etc/systemd/system/ollama.service.d/airis.conf
  echo "  Ollama-Dienst konfigurieren ($DROPIN):"
  echo "    OLLAMA_VULKAN=1        Vulkan-Rückgrat einschalten (läuft mit Mesa/RADV auf der RX 580)"
  echo "    HIP_VISIBLE_DEVICES=-1 ROCm-Suche abschalten (Polaris wird dort nicht unterstützt)"
  [ -n "$UEBRIGE" ] && echo "    GGML_VK_VISIBLE_DEVICES=$UEBRIGE   Sprachmodelle nur auf diesen Karten (Karte $BILD_GPU bleibt für Bilder frei)"
  if frage "Konfiguration schreiben und Ollama neu starten?"; then
    {
      echo "[Service]"
      echo 'Environment="OLLAMA_VULKAN=1"'
      echo 'Environment="HIP_VISIBLE_DEVICES=-1"'
      [ -n "$UEBRIGE" ] && echo "Environment=\"GGML_VK_VISIBLE_DEVICES=$UEBRIGE\""
    } | sudo tee "$DROPIN" >/dev/null
    # Der Dienstbenutzer braucht ebenfalls Zugriff auf die Karten
    id ollama >/dev/null 2>&1 && sudo usermod -aG render,video ollama || true
    sudo systemctl daemon-reload
    sudo systemctl restart ollama
    for _ in $(seq 1 40); do curl -fs http://127.0.0.1:11434/api/version >/dev/null 2>&1 && break; sleep 0.5; done
    curl -fs http://127.0.0.1:11434/api/version >/dev/null 2>&1 || fehler "Ollama antwortet nicht (journalctl -u ollama -n 50)."
    ok "Ollama läuft mit Vulkan"
    sleep 2
    journalctl -u ollama -n 200 --no-pager 2>/dev/null | grep -iE 'vulkan|inference compute|total_vram|gpu' | tail -n 8 | sed 's/^/    /' || true
  fi

  schritt "5/7 Sprachmodelle laden ($MODELLE)"
  for m in $MODELLE; do
    if frage "„$m“ laden?"; then ollama pull "$m"; else warn "$m übersprungen"; fi
  done
else
  schritt "4/7 Ollama übersprungen (--ohne-ollama)"
  schritt "5/7 Sprachmodelle übersprungen"
fi

# ------------------------------------------------------------------ 6. Python-Umgebung
schritt "6/7 Python-Umgebung für AIRIS-KID und den Coding-Agenten ($DATA/venv)"
mkdir -p "$DATA"
if [ ! -x "$DATA/venv/bin/python" ]; then python3 -m venv "$DATA/venv" || fehler "python3-venv fehlt (sudo apt install python3-venv)."; fi
"$DATA/venv/bin/python" -m pip install --disable-pip-version-check -q --upgrade pip
"$DATA/venv/bin/python" -m pip install --disable-pip-version-check -q numpy pillow python-docx openpyxl python-pptx reportlab matplotlib
"$DATA/venv/bin/python" -c "import numpy, PIL, docx, openpyxl, pptx, reportlab, matplotlib; print('  Python OK, numpy', numpy.__version__)"

# ------------------------------------------------------------------ 7. Bauen + Starter
schritt "7/7 AIRIS bauen und Starter anlegen"
bauen

mkdir -p "$HOME/.local/bin" "$HOME/.local/share/applications"
ln -sf "$HIER/airis.sh" "$HOME/.local/bin/airis"
cat > "$HOME/.local/share/applications/airis.desktop" <<EOF
[Desktop Entry]
Type=Application
Name=AIRIS
Comment=Lokaler KI-Arbeitsplatz
Exec=$HIER/airis.sh
Icon=$REPO/icons/airis.png
Terminal=false
Categories=Development;Utility;
EOF
ok "Befehl „airis“ (in ~/.local/bin) und Eintrag im Anwendungsmenü angelegt"
case ":$PATH:" in *":$HOME/.local/bin:"*) ;; *) warn "~/.local/bin ist nicht im PATH – Befehl „airis“ nach erneutem Anmelden verfügbar." ;; esac

# Einstellungsdatei, die der Starter einliest
ENV="$DATA/airis.env"
if [ ! -f "$ENV" ]; then
  cat > "$ENV" <<EOF
# Einstellungen für AIRIS unter Linux (wird von „airis“ beim Start eingelesen).
# Eine Karte nur für Bilder reservieren (Ollama darf dann nur die anderen nutzen – siehe setup.sh --bild-gpu):
#AIRIS_BILD_GPU=0
# Zusätzliche Argumente für die Bild-KI, wenn der Grafikspeicher (8 GB) knapp wird:
#AIRIS_SD_ARGS="--offload-to-cpu --vae-tiling"
# Kontextlänge der Sprachmodelle festlegen (sonst automatisch passend zum Grafikspeicher):
#AIRIS_KONTEXT=65536
# Ollama auf einem anderen Rechner nutzen:
#AIRIS_OLLAMA=http://192.168.1.50:11434
EOF
fi
if [ -n "$BILD_GPU" ] && ! grep -q '^AIRIS_BILD_GPU=' "$ENV"; then echo "AIRIS_BILD_GPU=$BILD_GPU" >> "$ENV"; ok "Karte $BILD_GPU ist für Bilder reserviert (in $ENV)"; fi

# ------------------------------------------------------------------ optional: stable-diffusion.cpp selbst bauen
if [ "$SD_BAUEN" -eq 1 ]; then
  schritt "stable-diffusion.cpp mit Vulkan bauen"
  sudo apt-get install -y cmake ninja-build build-essential libvulkan-dev glslc \
    || sudo apt-get install -y cmake ninja-build build-essential libvulkan-dev glslang-tools spirv-headers
  SRC="$DATA/src/stable-diffusion.cpp"
  mkdir -p "$DATA/src"
  if [ -d "$SRC/.git" ]; then git -C "$SRC" pull --ff-only; else git clone https://github.com/leejet/stable-diffusion.cpp "$SRC"; fi
  git -C "$SRC" submodule update --init --recursive
  cmake -S "$SRC" -B "$SRC/build" -G Ninja -DSD_VULKAN=ON -DCMAKE_BUILD_TYPE=Release
  cmake --build "$SRC/build" -j"$(nproc)"
  SD="$(find "$SRC/build" -type f \( -name sd-cli -o -name sd \) -perm -u+x | head -n1)"
  [ -n "$SD" ] || fehler "Die Programmdatei wurde nicht gefunden (siehe Ausgabe oben)."
  sed -i '/^AIRIS_SD=/d' "$ENV"; echo "AIRIS_SD=$SD" >> "$ENV"
  ok "gebaut: $SD (in $ENV eingetragen)"
fi

# ------------------------------------------------------------------ Schnelltest
if [ "$OHNE_OLLAMA" -eq 0 ] && curl -fs http://127.0.0.1:11434/api/version >/dev/null 2>&1; then
  M="${MODELLE%% *}"
  if ollama list 2>/dev/null | grep -q "^${M}"; then
    schritt "Schnelltest mit $M"
    curl -s http://127.0.0.1:11434/api/generate -d "{\"model\":\"$M\",\"prompt\":\"Sag nur: Hallo\",\"stream\":false,\"think\":false}" | node -e '
      let s = ""; process.stdin.on("data", (d) => s += d).on("end", () => {
        const d = JSON.parse(s);
        if (d.error) return console.log("  Fehler: " + d.error);
        console.log("  Antwort: " + String(d.response).trim().slice(0, 60) + "  (" + (d.eval_count / (d.eval_duration / 1e9)).toFixed(1) + " Token/s)");
      });'
    echo "  Verteilung auf die Karten:"
    ollama ps | sed 's/^/    /'
    echo "  → In der Spalte PROCESSOR sollte „100% GPU“ stehen. „CPU“-Anteile heißen: Modell oder Kontext sind zu groß für die Karten."
  fi
fi

printf '\n\033[1;32mFertig.\033[0m Start: „airis“ im Terminal oder „AIRIS“ im Anwendungsmenü.  Status: airis status\n'
echo "Anleitung und Fehlersuche: docs/LINUX.md"
