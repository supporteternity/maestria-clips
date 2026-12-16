#!/usr/bin/env bash
# Pasa `deno test -A` en cada Edge Function que tenga pruebas (*_test.ts o *.test.ts). No toca el Supabase local,
# así que no va dentro del candado. Sigue aunque una falle y al final dice cuáles fallaron.
# Uso, desde la raíz del repo: bash central/scripts/deno-todas.sh
set -uo pipefail
DIR="${MCLIPS_FUNCIONES_DIR:-$(cd "$(dirname "${BASH_SOURCE[0]}")/../supabase/functions" && pwd)}"
fallos=()
for f in "$DIR"/*/; do
  nombre="$(basename "$f")"
  if ! compgen -G "$f*_test.ts" >/dev/null && ! compgen -G "$f*.test.ts" >/dev/null; then continue; fi
  echo "== $nombre"
  (cd "$f" && deno test -A) || fallos+=("$nombre")
done
if [ ${#fallos[@]} -gt 0 ]; then
  echo "Fallan: ${fallos[*]}" >&2
  exit 1
fi
echo "Deno: todas las funciones en verde."
