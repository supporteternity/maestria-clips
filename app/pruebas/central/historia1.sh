#!/usr/bin/env bash
# W4 · F11 sin coste: la Historia 1 (pasada v2 de punta a punta) contra el Supabase LOCAL, todo dentro del candado:
#   (supabase start si estaba parado) → db reset → supabase functions serve (mcp y metricas-hora, con MCLIPS_SIMULAR=1:
#   Zernio nunca de verdad) → app/pruebas/central/historia1.test.ts → para el serve → db reset → (supabase stop si lo
#   arrancó este script). Uso, desde la raíz del repo o del worktree:
#   MCLIPS_CANDADO_ESPERA=3600 bash app/pruebas/central/historia1.sh
set -uo pipefail
RAIZ="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"

exec bash "$RAIZ/central/scripts/candado.sh" bash -c '
  set -uo pipefail
  RAIZ="$1"
  REGISTRO="$(mktemp -t mclips-h1-serve)"
  ENTORNO="$(mktemp -t mclips-h1-env)"
  cd "$RAIZ/central" || exit 1
  ARRANCADO=0
  if ! supabase status >/dev/null 2>&1; then
    echo "historia1: el Supabase local estaba parado; lo arranco (y lo paro al acabar)." >&2
    supabase start >"$REGISTRO" 2>&1 || { echo "supabase start falló:" >&2; tail -20 "$REGISTRO" >&2; exit 1; }
    ARRANCADO=1
  fi
  parar_local() { if [ "$ARRANCADO" = "1" ]; then cd "$RAIZ/central" && supabase stop >/dev/null 2>&1; fi; }
  supabase db reset >"$REGISTRO" 2>&1 || { echo "supabase db reset falló:" >&2; tail -20 "$REGISTRO" >&2; parar_local; exit 1; }
  ESTADO="$(supabase status -o env)"
  API="$(printf "%s\n" "$ESTADO" | sed -n "s/^API_URL=\"\{0,1\}\([^\"]*\)\"\{0,1\}$/\1/p")"
  ANON="$(printf "%s\n" "$ESTADO" | sed -n "s/^ANON_KEY=\"\{0,1\}\([^\"]*\)\"\{0,1\}$/\1/p")"
  case "$API" in http://127.0.0.1:*|http://localhost:*) ;; *) echo "Solo contra el local, no contra $API" >&2; parar_local; exit 1 ;; esac
  CLAVE_METRICAS="h1-$(od -An -N12 -tx1 /dev/urandom | tr -d " \n")"
  printf "MCLIPS_SIMULAR=1\nMETRICAS_HORA_CLAVE=%s\nMCLIPS_URL_PUBLICA=%s\n" "$CLAVE_METRICAS" "$API" >"$ENTORNO"
  supabase functions serve --no-verify-jwt --env-file "$ENTORNO" >"$REGISTRO" 2>&1 &
  SERVE=$!
  parar() { kill -INT "$SERVE" 2>/dev/null; wait "$SERVE" 2>/dev/null; rm -f "$ENTORNO"; }
  trap "parar; parar_local" EXIT
  listo=0
  for _ in $(seq 1 120); do
    estado="$(curl -s -o /dev/null -w "%{http_code}" -X POST "$API/functions/v1/metricas-hora" -H "Content-Type: application/json" -d "{}" || true)"
    if [ "$estado" = "401" ]; then listo=1; break; fi
    sleep 1
  done
  if [ "$listo" != "1" ]; then echo "Las funciones no arrancaron. Registro:" >&2; cat "$REGISTRO" >&2; exit 1; fi
  cd "$RAIZ/app" && MCLIPS_CENTRAL_URL="$API" MCLIPS_CENTRAL_ANON="$ANON" MCLIPS_FUNCIONES=1 MCLIPS_METRICAS_CLAVE="$CLAVE_METRICAS" \
    npx vitest run pruebas/central/historia1.test.ts "${@:2}"
  codigo=$?
  if [ "$codigo" != "0" ]; then echo "--- registro de functions serve ---" >&2; tail -40 "$REGISTRO" >&2; fi
  # La base queda como la semilla para quien venga detrás (db reset también al acabar).
  parar
  trap - EXIT
  # Con el Mac cargado, el reset puede perder la comprobación de salud del contenedor: un segundo intento.
  cd "$RAIZ/central" && { supabase db reset >"$REGISTRO" 2>&1 || { sleep 10; supabase db reset >"$REGISTRO" 2>&1; }; } || { echo "supabase db reset (al acabar) falló:" >&2; tail -20 "$REGISTRO" >&2; }
  rm -f "$REGISTRO"
  parar_local
  exit "$codigo"
' _ "$RAIZ" "$@"
