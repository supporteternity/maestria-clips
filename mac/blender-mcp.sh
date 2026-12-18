#!/bin/zsh
# Maestria Clips · servidor MCP de Blender para Claude Code (.mcp.json), SIN tener Blender abierto (2026-12-14).
#   mac/blender-mcp.sh                 deja vivo Blender sin ventana (puerto 9876) y arranca `uvx blender-mcp`
#   mac/blender-mcp.sh --solo-arrancar solo deja vivo Blender sin ventana y sale (0 si contesta)
# MCP habla por la salida estándar: aquí nada escribe en ella; el registro va a ~/Library/Logs/maestria-blender-mcp.log.
set -u

RAIZ="${0:A:h:h}"
PUERTO="${MCLIPS_BLENDER_PUERTO:-9876}"
BLENDER="${MCLIPS_BLENDER:-/Applications/Blender.app/Contents/MacOS/Blender}"
REGISTRO="$HOME/Library/Logs/maestria-blender-mcp.log"
mkdir -p "${REGISTRO:h}"

vivo() {
  python3 - "$PUERTO" <<'PY' 2>/dev/null
import json, socket, sys
try:
    s = socket.create_connection(("127.0.0.1", int(sys.argv[1])), timeout=1.5)
    s.sendall(json.dumps({"type": "ping", "params": {}}).encode())
    r = json.loads(s.recv(4096))
    sys.exit(0 if r.get("status") == "success" else 1)
except Exception:
    sys.exit(1)
PY
}

if ! vivo; then
  if [ ! -x "$BLENDER" ]; then
    echo "No encuentro Blender en $BLENDER (blender.org)." >&2
    exit 1
  fi
  echo "$(date '+%F %T') arrancando Blender sin ventana en el puerto $PUERTO" >> "$REGISTRO"
  nohup "$BLENDER" -b --factory-startup --python "$RAIZ/motores/objeto3d/servidor_mcp.py" -- "$PUERTO" >> "$REGISTRO" 2>&1 < /dev/null &
  disown
  for i in {1..50}; do
    vivo && break
    sleep 0.5
  done
  vivo || { echo "Blender no contestó en el puerto $PUERTO. Mira $REGISTRO." >&2; exit 1; }
fi

[ "${1:-}" = "--solo-arrancar" ] && exit 0
export BLENDER_HOST=127.0.0.1 BLENDER_PORT="$PUERTO"
# C7-5: versión fija (la que había en la caché de uv el 17-dic). Para subirla, revisar sus cambios y cambiarla aquí.
exec uvx blender-mcp==2.0.0
