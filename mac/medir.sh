#!/bin/zsh
# Maestria Clips · medir con la app cerrada (B5). Lo lanza cada hora el LaunchAgent com.maestriaclips.medir, que se
# instala desde Ajustes → Sistema. Si la app está abierta, mide ella y aquí no se hace nada.
# Patrón de openoutlier mcp/launchd/install.sh (MIT, solo la idea; ver app/src/lib/LICENCIA-medir-cerrada.md).
set -u

RAIZ="${MCLIPS_RAIZ:-${0:A:h:h}}"
PUERTO="${MCLIPS_PUERTO:-4317}"
URL="http://127.0.0.1:$PUERTO"
LOG="$HOME/Library/Logs/MaestriaClips/medir.log"
ahora() { date -u '+%Y-%m-%dT%H:%M:%SZ'; }

# El log no crece sin fin: pasado 1 MB se vacía (launchd escribe en él la salida de esta pasada).
if [ -f "$LOG" ] && (( $(stat -f %z "$LOG" 2>/dev/null || echo 0) > 1048576 )); then : > "$LOG"; fi

# La misma resolución que mac/lanzar.sh: la variable, si no .mclips-datos y si no <RAIZ>/datos. No se crea nada.
if [ -z "${MCLIPS_DATOS:-}" ] && [ -s "$RAIZ/.mclips-datos" ]; then MCLIPS_DATOS="$(head -n 1 "$RAIZ/.mclips-datos")"; fi
export MCLIPS_DATOS="${MCLIPS_DATOS:-$RAIZ/datos}"
if [ ! -d "$MCLIPS_DATOS" ]; then
  echo "$(ahora) No encuentro la carpeta de datos ($MCLIPS_DATOS): no se mide. Si está en un disco externo, conéctalo."
  exit 0
fi

# La misma responde() que mac/lanzar.sh: cualquier respuesta HTTP vale.
responde() { [ "$(curl -s -o /dev/null -m 2 -w '%{http_code}' "$URL/" 2>/dev/null)" != "000" ]; }
if responde; then
  echo "$(ahora) La app está abierta en $URL: mide ella."
  exit 0
fi

cd "$RAIZ/app" || { echo "$(ahora) No encuentro la app en $RAIZ/app."; exit 1; }
exec "${MCLIPS_NODE:-node}" "$RAIZ/app/scripts/medir-una-vez.mjs"
