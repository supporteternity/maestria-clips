#!/usr/bin/env bash
# B5 · Todas las pruebas del central de una vez, contra el Supabase LOCAL y dentro del candado:
#   (supabase start si estaba parado) → db reset → suite del central (cd central && npx vitest run) →
#   app/pruebas/central archivo a archivo, con db reset antes de cada uno → central/scripts/deno-todas.sh →
#   app/pruebas/central/historia1.sh → app/pruebas/central/oleada2-historias.sh (con las funciones servidas: la Historia 5,
#   MCP de punta a punta, que uno a uno se salta) → db reset → (supabase stop si lo arrancó este script).
# Sigue aunque una parte falle; al final, un resumen con las cifras de cada parte, y sale con 1 si algo falló.
# Si start o db reset fallan con «supabase_storage_admin», hace `supabase stop --no-backup` (en central/: solo este
# proyecto), `supabase start` y lo repite. Uso, desde la raíz del repo o del worktree:
#   MCLIPS_CANDADO_ESPERA=3600 bash central/scripts/todas.sh
# Para su prueba (central/pruebas/todas.test.ts): MCLIPS_TODAS_DENO, MCLIPS_TODAS_HISTORIA1, MCLIPS_TODAS_OLEADA2 y
# MCLIPS_TODAS_PAUSA, y MCLIPS_TODAS_APP (la carpeta de la app; por defecto app/ del repo).
# Si falta app/node_modules (un worktree recién creado), primero npm ci en app/; si falla, para sin tocar la base.
set -uo pipefail
RAIZ="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"

# Bajo el candado: se vuelve a lanzar dentro de candado.sh (que pone MCLIPS_CANDADO_DENTRO=1; historia1.sh lo hereda y
# no espera otra vez).
if [ "${MCLIPS_CANDADO_DENTRO:-}" != "1" ]; then
  exec bash "$RAIZ/central/scripts/candado.sh" bash "$RAIZ/central/scripts/todas.sh" "$@"
fi

DENO="${MCLIPS_TODAS_DENO:-$RAIZ/central/scripts/deno-todas.sh}"
HISTORIA1="${MCLIPS_TODAS_HISTORIA1:-$RAIZ/app/pruebas/central/historia1.sh}"
OLEADA2="${MCLIPS_TODAS_OLEADA2:-$RAIZ/app/pruebas/central/oleada2-historias.sh}"
PAUSA="${MCLIPS_TODAS_PAUSA:-10}"
APP="${MCLIPS_TODAS_APP:-$RAIZ/app}"
REGISTRO="$(mktemp -t mclips-todas)"
SALIDA="$(mktemp -t mclips-todas-salida)"
ARRANCADO=0

cd "$RAIZ/central" || exit 1

# Sin app/node_modules, las pruebas de la app fallarían todas sin decir por qué.
if [ ! -d "$APP/node_modules" ]; then
  echo "todas: falta app/node_modules; hago npm ci en app/." >&2
  if ! (cd "$APP" && npm ci); then
    echo "todas: falta app/node_modules y npm ci en app/ falló: arréglalo (cd app && npm ci) y vuelve a lanzar." >&2
    exit 1
  fi
fi

# Arranca el local; si choca con supabase_storage_admin, lo para sin copia (solo este proyecto) y vuelve a arrancar.
arrancar() {
  supabase start >"$REGISTRO" 2>&1 && return 0
  if grep -q supabase_storage_admin "$REGISTRO"; then
    echo "todas: supabase start falló con supabase_storage_admin; stop --no-backup de este proyecto y otra vez." >&2
    (cd "$RAIZ/central" && supabase stop --no-backup >>"$REGISTRO" 2>&1)
    supabase start >"$REGISTRO" 2>&1 && return 0
  fi
  echo "supabase start falló:" >&2
  tail -20 "$REGISTRO" >&2
  return 1
}

# db reset; con supabase_storage_admin, reparar y repetir; con otro fallo (el Mac cargado pierde la comprobación de
# salud del contenedor), un segundo intento tras una pausa.
reset() {
  (cd "$RAIZ/central" && supabase db reset >"$REGISTRO" 2>&1) && return 0
  if grep -q supabase_storage_admin "$REGISTRO"; then
    echo "todas: db reset falló con supabase_storage_admin; stop --no-backup de este proyecto, start y otra vez." >&2
    (cd "$RAIZ/central" && supabase stop --no-backup >>"$REGISTRO" 2>&1)
    (cd "$RAIZ/central" && arrancar) || return 1
  else
    sleep "$PAUSA"
  fi
  (cd "$RAIZ/central" && supabase db reset >"$REGISTRO" 2>&1) && return 0
  echo "supabase db reset falló:" >&2
  tail -20 "$REGISTRO" >&2
  return 1
}

parar_local() { if [ "$ARRANCADO" = "1" ]; then (cd "$RAIZ/central" && supabase stop >/dev/null 2>&1); fi; }
trap 'rm -f "$REGISTRO" "$SALIDA"' EXIT

# Cifras de una salida de vitest («Tests  2 failed | 73 passed | 17 skipped (92)») o de deno («ok | 5 passed | 0 failed
# | 1 ignored»): suma "pasan fallan omitidas". Sin colores.
cifras() {
  tr -d '\033' <"$1" | sed 's/\[[0-9;]*m//g' | grep -E '^ *Tests  |^(ok|FAILED) \| ' |
    awk '{ for (i = 2; i <= NF; i++) { n = $(i-1); gsub(/[^0-9]/, "", n); if (n == "") continue;
             if ($i ~ /^passed/) p += n; else if ($i ~ /^failed/) f += n; else if ($i ~ /^(skipped|ignored|todo)/) s += n } }
         END { printf "%d %d %d\n", p, f, s }'
}

resumen=()
fallos=()
# anotar <nombre> <código> <archivo de salida> [pasan fallan omitidas ya sumadas]
anotar() {
  local nombre="$1" codigo="$2" p f s
  if [ "$#" -ge 6 ]; then p="$4"; f="$5"; s="$6"; else read -r p f s < <(cifras "$3"); fi
  local estado="OK"
  if [ "$codigo" != "0" ]; then estado="FALLA (código $codigo)"; fallos+=("$nombre"); fi
  resumen+=("$nombre: $p pasan, $f fallan, $s se omiten · $estado")
}

if ! supabase status >/dev/null 2>&1; then
  echo "todas: el Supabase local estaba parado; lo arranco (y lo paro al acabar)." >&2
  arrancar || exit 1
  ARRANCADO=1
fi

# 1. Suite del central.
if reset; then
  echo "== central: npx vitest run"
  (cd "$RAIZ/central" && npx vitest run) 2>&1 | tee "$SALIDA"
  anotar "central (vitest)" "${PIPESTATUS[0]}" "$SALIDA"
else
  anotar "central (vitest)" 1 /dev/null
fi

# 2. app/pruebas/central, archivo a archivo, cada uno sobre la semilla recién puesta.
ESTADO="$(supabase status -o env 2>/dev/null)"
API="$(printf "%s\n" "$ESTADO" | sed -n 's/^API_URL="\{0,1\}\([^"]*\)"\{0,1\}$/\1/p')"
ANON="$(printf "%s\n" "$ESTADO" | sed -n 's/^ANON_KEY="\{0,1\}\([^"]*\)"\{0,1\}$/\1/p')"
case "$API" in
  http://127.0.0.1:*|http://localhost:*) ;;
  *) echo "Solo contra el local, no contra «$API»." >&2; reset; parar_local; exit 1 ;;
esac
ap=0; af=0; as=0; n=0; malos=()
for ruta in "$RAIZ"/app/pruebas/central/*.test.ts; do
  archivo="$(basename "$ruta")"
  n=$((n + 1))
  echo "== app/pruebas/central/$archivo"
  if reset; then
    # MCLIPS_PRUEBA_SERVIDOR_VACIO=1: servidor-integracion vacía public, y el reset de después la deja como estaba.
    (cd "$APP" && MCLIPS_CENTRAL_URL="$API" MCLIPS_CENTRAL_ANON="$ANON" MCLIPS_PRUEBA_SERVIDOR_VACIO=1 \
      npx vitest run "pruebas/central/$archivo") 2>&1 | tee "$SALIDA"
    codigo="${PIPESTATUS[0]}"
  else
    : >"$SALIDA"
    codigo=1
  fi
  read -r p f s < <(cifras "$SALIDA")
  ap=$((ap + p)); af=$((af + f)); as=$((as + s))
  if [ "$codigo" != "0" ]; then malos+=("$archivo"); fi
done
codigo_app=0
[ ${#malos[@]} -gt 0 ] && codigo_app=1
anotar "app/pruebas/central ($n archivos, uno a uno)" "$codigo_app" - "$ap" "$af" "$as"
if [ ${#malos[@]} -gt 0 ]; then fallos[${#fallos[@]}-1]="app/pruebas/central (${malos[*]})"; fi

# 3. Edge Functions (Deno; no tocan la base).
echo "== deno-todas.sh"
bash "$DENO" 2>&1 | tee "$SALIDA"
anotar "deno (funciones)" "${PIPESTATUS[0]}" "$SALIDA"

# 4. Historia 1 (sirve las funciones y hace su propio db reset antes y después; hereda el candado).
echo "== historia1.sh"
bash "$HISTORIA1" 2>&1 | tee "$SALIDA"
anotar "historia1" "${PIPESTATUS[0]}" "$SALIDA"

# 5. Oleada 2 con las funciones servidas (MCLIPS_FUNCIONES=1): la Historia 5, el MCP de punta a punta (auditoría 18-dic).
echo "== oleada2-historias.sh"
bash "$OLEADA2" 2>&1 | tee "$SALIDA"
anotar "oleada2 con funciones (MCP)" "${PIPESTATUS[0]}" "$SALIDA"

# La base queda como la semilla para quien venga detrás.
reset || fallos+=("db reset al acabar")
parar_local

echo
echo "== Resumen de todas.sh"
for linea in "${resumen[@]}"; do echo "  $linea"; done
if [ ${#fallos[@]} -gt 0 ]; then
  echo "Fallan: ${fallos[*]}"
  exit 1
fi
echo "Todo en verde."
