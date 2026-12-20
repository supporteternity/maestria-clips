#!/bin/zsh
# Maestria Clips · lanzador en Mac: arranca la app local y abre el navegador.
#   mac/lanzar.sh            arranca la app en http://127.0.0.1:4317 (o MCLIPS_PUERTO) y abre el navegador
#   mac/lanzar.sh --simular  solo enseña lo que haría
# La app solo escucha en 127.0.0.1 (este equipo). Los datos quedan en datos/ (o en MCLIPS_DATOS).
set -u

SIMULAR=0
for opcion in "$@"; do
  case "$opcion" in
    --simular) SIMULAR=1 ;;
    --ayuda|-h) sed -n '2,5p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "Opción desconocida: $opcion (usa --simular o --ayuda)"; exit 2 ;;
  esac
done

RAIZ="${MCLIPS_RAIZ:-${0:A:h:h}}"
PUERTO="${MCLIPS_PUERTO:-4317}"
if [[ ! "$PUERTO" =~ '^[0-9]+$' ]] || (( PUERTO < 1024 || PUERTO > 65535 )); then
  echo "MCLIPS_PUERTO no es un puerto válido (1024-65535): $PUERTO"; exit 2
fi
URL="http://127.0.0.1:$PUERTO"

# ¿Responde algo en la dirección? Cualquier respuesta HTTP vale (no depende de una ruta concreta).
responde() { [ "$(curl -s -o /dev/null -m 2 -w '%{http_code}' "$URL/" 2>/dev/null)" != "000" ]; }

echo "Maestria Clips · lanzador (Mac)"
(( SIMULAR )) && echo "SIMULACIÓN: no se arranca nada."

[ -f "$RAIZ/app/package.json" ] || { echo "No encuentro la app en $RAIZ/app. Ejecuta mac/instalar.sh primero."; exit 1; }
if ! (( SIMULAR )); then
  command -v node >/dev/null 2>&1 || { echo "Falta node. Ejecuta mac/instalar.sh primero."; exit 1; }
  [ -d "$RAIZ/app/node_modules" ] || { echo "Faltan las dependencias de la app. Ejecuta mac/instalar.sh primero."; exit 1; }
  # Si ya hay algo en el puerto, no se arranca otra copia: se abre la que está.
  if responde; then
    echo "Ya hay algo respondiendo en $URL: se abre en el navegador."
    open "$URL"
    exit 0
  fi
fi

# Si se movieron los datos con mac/mover-datos.sh, la ruta nueva está en .mclips-datos (MCLIPS_DATOS manda).
if [ -z "${MCLIPS_DATOS:-}" ] && [ -s "$RAIZ/.mclips-datos" ]; then
  MCLIPS_DATOS="$(head -n 1 "$RAIZ/.mclips-datos")"
  # Si no está (disco sin conectar, carpeta renombrada), no se crea vacía: la app empezaría de cero como si no hubiera datos.
  if [ ! -d "$MCLIPS_DATOS" ]; then
    echo "No encuentro la carpeta de datos: $MCLIPS_DATOS"; echo "Si está en un disco externo, conecta el disco y vuelve a intentarlo. No se ha cambiado nada."; exit 1
  fi
fi
export MCLIPS_DATOS="${MCLIPS_DATOS:-$RAIZ/datos}"
echo "  Carpeta de datos: $MCLIPS_DATOS"
# Python de los motores: el de .venv/ (lo crea mac/instalar.sh con motores/requirements.txt). MCLIPS_PYTHON manda.
if [ -z "${MCLIPS_PYTHON:-}" ] && [ -x "$RAIZ/.venv/bin/python3" ]; then MCLIPS_PYTHON="$RAIZ/.venv/bin/python3"; fi
[ -n "${MCLIPS_PYTHON:-}" ] && export MCLIPS_PYTHON
echo "  Python de los motores: ${MCLIPS_PYTHON:-python3}"
echo "  Dirección: $URL (solo este equipo, 127.0.0.1)"

# La app compilada (next start). Si aún no está compilada (primera vez o tras actualizar), se compila antes.
COMPILAR=0
VIEJA=""
if [ ! -f "$RAIZ/app/.next/BUILD_ID" ]; then
  COMPILAR=1
else
  # Si hay código o configuración de la app más nuevos que la compilación (p. ej., tras cambiar de versión con git),
  # la compilación es vieja: se recompila para no servir la app antigua. Las rutas que no existan se ignoran.
  VIEJA="$(find "$RAIZ/app/src" "$RAIZ/app/public" "$RAIZ/app/package.json" "$RAIZ/app/package-lock.json" \
    "$RAIZ/app/next.config.ts" "$RAIZ/app/tsconfig.json" "$RAIZ/app/postcss.config.mjs" \
    -type f -newer "$RAIZ/app/.next/BUILD_ID" -print -quit 2>/dev/null)"
  [ -n "$VIEJA" ] && COMPILAR=1
fi
[ -n "$VIEJA" ] && echo "  La app compilada es anterior a ${VIEJA#$RAIZ/}: se vuelve a compilar."

if (( SIMULAR )); then
  if [ -n "$VIEJA" ]; then echo "    [simulación] haría en $RAIZ/app: npx next build (recompilar: unos minutos)"
  elif (( COMPILAR )); then echo "    [simulación] haría en $RAIZ/app: npx next build (primera vez: tarda unos minutos)"; fi
  echo "    [simulación] haría: abrir $URL cuando responda"
  echo "    [simulación] haría en $RAIZ/app: npx next start --hostname 127.0.0.1 --port $PUERTO"
  exit 0
fi

mkdir -p "$MCLIPS_DATOS"
cd "$RAIZ/app" || exit 1
if (( COMPILAR )); then
  if [ -n "$VIEJA" ]; then echo "  Preparando la versión nueva de la app (unos minutos)…"
  else echo "  Preparando la app (solo la primera vez, unos minutos)…"; fi
  npx next build || { echo "No se pudo preparar la app. Revisa los mensajes de arriba."; exit 1; }
fi
( for _ in {1..60}; do responde && { open "$URL"; break; }; sleep 1; done ) &
exec npx next start --hostname 127.0.0.1 --port "$PUERTO"
