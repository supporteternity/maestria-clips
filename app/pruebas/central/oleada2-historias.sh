#!/usr/bin/env bash
# B9 · integración de la oleada 2 (Historias 2 a 6) contra el Supabase LOCAL, todo dentro del candado:
#   db reset → supabase functions serve (mcp y metricas-hora, con MCLIPS_SIMULAR=1: Zernio nunca de verdad) →
#   app/pruebas/central/oleada2-historias.test.ts → para el serve → db reset. Uso, desde la raíz del repo o del worktree:
#   bash app/pruebas/central/oleada2-historias.sh
set -uo pipefail
RAIZ="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"

exec bash "$RAIZ/central/scripts/candado.sh" bash -c '
  set -uo pipefail
  RAIZ="$1"
  REGISTRO="$(mktemp -t mclips-b9-serve)"
  ENTORNO="$(mktemp -t mclips-b9-env)"
  cd "$RAIZ/central" || exit 1
  supabase db reset >"$REGISTRO" 2>&1 || { echo "supabase db reset falló:" >&2; tail -20 "$REGISTRO" >&2; exit 1; }
  ESTADO="$(supabase status -o env)"
  API="$(printf "%s\n" "$ESTADO" | sed -n "s/^API_URL=\"\{0,1\}\([^\"]*\)\"\{0,1\}$/\1/p")"
  ANON="$(printf "%s\n" "$ESTADO" | sed -n "s/^ANON_KEY=\"\{0,1\}\([^\"]*\)\"\{0,1\}$/\1/p")"
  case "$API" in http://127.0.0.1:*|http://localhost:*) ;; *) echo "Solo contra el local, no contra $API" >&2; exit 1 ;; esac
  CLAVE_METRICAS="b9-$(od -An -N12 -tx1 /dev/urandom | tr -d " \n")"
  printf "MCLIPS_SIMULAR=1\nMETRICAS_HORA_CLAVE=%s\nMCLIPS_URL_PUBLICA=%s\n" "$CLAVE_METRICAS" "$API" >"$ENTORNO"
  supabase functions serve --no-verify-jwt --env-file "$ENTORNO" >"$REGISTRO" 2>&1 &
  SERVE=$!
  parar() { kill -INT "$SERVE" 2>/dev/null; wait "$SERVE" 2>/dev/null; rm -f "$ENTORNO"; }
  trap parar EXIT
  listo=0
  for _ in $(seq 1 120); do
    estado="$(curl -s -o /dev/null -w "%{http_code}" -X POST "$API/functions/v1/mcp" -H "Content-Type: application/json" -d "{}" || true)"
    if [ "$estado" = "401" ]; then listo=1; break; fi
    sleep 1
  done
  if [ "$listo" != "1" ]; then echo "Las funciones no arrancaron. Registro:" >&2; cat "$REGISTRO" >&2; exit 1; fi
  cd "$RAIZ/app" && MCLIPS_CENTRAL_URL="$API" MCLIPS_CENTRAL_ANON="$ANON" MCLIPS_FUNCIONES=1 MCLIPS_METRICAS_CLAVE="$CLAVE_METRICAS" \
    npx vitest run pruebas/central/oleada2-historias.test.ts "${@:2}"
  codigo=$?
  if [ "$codigo" != "0" ]; then echo "--- registro de functions serve ---" >&2; tail -40 "$REGISTRO" >&2; fi
  # La base queda como la semilla para quien venga detrás (db reset también al acabar).
  parar
  trap - EXIT
  cd "$RAIZ/central" && supabase db reset >"$REGISTRO" 2>&1 || { echo "supabase db reset (al acabar) falló:" >&2; tail -20 "$REGISTRO" >&2; }
  rm -f "$REGISTRO"
  exit "$codigo"
' _ "$RAIZ" "$@"
