#!/bin/zsh
# Maestria Clips · actualización en Mac (FR-005): conserva los datos (datos/, o la carpeta a la que se movieron).
#   mac/actualizar.sh            copia la base, baja la versión nueva (solo avance rápido; del .bundle más nuevo de mac/
#                                si lo hay, o del repositorio) y actualiza dependencias
#   mac/actualizar.sh --simular  solo enseña lo que haría: no copia, no baja ni instala nada
# Solo borra su propia copia de seguridad de la app al terminar; no fuerza nada en git ni usa sudo. Si hay cambios locales, se para.
set -u

SIMULAR=0
for opcion in "$@"; do
  case "$opcion" in
    --simular) SIMULAR=1 ;;
    --ayuda|-h) sed -n '2,6p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "Opción desconocida: $opcion (usa --simular o --ayuda)"; exit 2 ;;
  esac
done

RAIZ="${MCLIPS_RAIZ:-${0:A:h:h}}"
# Carpeta de datos, como mac/lanzar.sh (regla 21): MCLIPS_DATOS manda; si no está puesta, .mclips-datos
# (la escribe mac/mover-datos.sh al llevar los datos a otro disco); si no, datos/.
if [ -z "${MCLIPS_DATOS:-}" ] && [ -s "$RAIZ/.mclips-datos" ]; then DATOS="$(head -n 1 "$RAIZ/.mclips-datos")"; else DATOS="${MCLIPS_DATOS:-$RAIZ/datos}"; fi
# Datos movidos (.mclips-datos) a una carpeta que no está (disco sin conectar): se para; seguir sería actualizar sin copia.
if [ -z "${MCLIPS_DATOS:-}" ] && [ -s "$RAIZ/.mclips-datos" ] && [ ! -d "$DATOS" ]; then
  echo "No encuentro la carpeta de datos: $DATOS"; echo "Si está en un disco externo, conecta el disco y vuelve a intentarlo. No se ha cambiado nada."; exit 1
fi
# Para los mensajes: «datos/…» si está dentro del proyecto; la ruta entera si está en otro sitio.
DATOS_VER="${DATOS#$RAIZ/}"

hacer() {
  if (( SIMULAR )); then echo "    [simulación] haría: $*"; else "$@"; fi
}
hacer_en() {
  local dir="$1"; shift
  if (( SIMULAR )); then echo "    [simulación] haría en $dir: $*"; else (cd "$dir" && "$@"); fi
}

echo "Maestria Clips · actualización (Mac)"
(( SIMULAR )) && echo "SIMULACIÓN: no se copia, no se baja y no se instala nada."
echo "Carpeta: $RAIZ"

command -v git >/dev/null 2>&1 || { echo "Falta git (viene con las herramientas de Xcode: xcode-select --install)."; exit 1; }
git -C "$RAIZ" rev-parse --is-inside-work-tree >/dev/null 2>&1 || { echo "Esta carpeta no es una copia de git: no se puede actualizar sola."; exit 1; }
if [ -n "$(git -C "$RAIZ" status --porcelain 2>/dev/null)" ]; then
  echo "Hay cambios locales en la carpeta de la app (no en datos/). No actualizo para no pisarlos."
  echo "Revísalos con: git -C \"$RAIZ\" status"
  exit 1
fi

# 0. Con la app encendida no se actualiza: la base cambia mientras se copia y la app vieja seguiría sirviendo.
PUERTO="${MCLIPS_PUERTO:-4317}"
if (( SIMULAR )); then
  echo "    [simulación] haría: comprobar que la app no está encendida en http://127.0.0.1:$PUERTO"
# Una app ocupada (por ejemplo, renderizando) puede tardar en contestar: también cuenta si algo escucha en el puerto.
elif [ "$(curl -s -o /dev/null -m 5 -w '%{http_code}' "http://127.0.0.1:$PUERTO/" 2>/dev/null)" != "000" ] \
  || { command -v lsof >/dev/null 2>&1 && [ -n "$(lsof -nP -t -iTCP:"$PUERTO" -sTCP:LISTEN 2>/dev/null)" ]; }; then
  echo "La app está encendida en http://127.0.0.1:$PUERTO. Ciérrala (cierra su ventana de Terminal) y vuelve a actualizar."; exit 1
fi

# 1. Copia de la base antes de tocar nada, en la carpeta de datos (no está en git; se conserva siempre).
# Con sqlite3 (VACUUM INTO) y no con cp: la base va en modo WAL y lo último escrito puede estar solo en maestria.db-wal,
# que cp no copiaría (SC-009). Después se comprueba que la copia está sana.
if [ -f "$DATOS/maestria.db" ]; then
  COPIA="$DATOS/copias/maestria-$(date +%Y%m%d-%H%M%S).db"
  echo "  · copia de $DATOS_VER/maestria.db en ${COPIA#$RAIZ/}"
  hacer mkdir -p "$DATOS/copias"
  NO_COPIA="No se pudo copiar la base. No actualizo para no arriesgar tus datos."
  COMILLA="'"; COPIA_SQL="${COPIA//$COMILLA/$COMILLA$COMILLA}"  # en SQL, ' se escribe '' (en zsh, \' dejaría la barra)
  hacer sqlite3 "$DATOS/maestria.db" "VACUUM INTO '$COPIA_SQL'" || { echo "$NO_COPIA"; exit 1; }
  if (( ! SIMULAR )) && [ "$(sqlite3 "$COPIA" 'PRAGMA integrity_check' 2>/dev/null)" != "ok" ]; then
    echo "$NO_COPIA (la copia no está bien)"; exit 1
  fi
else
  echo "  · no hay $DATOS_VER/maestria.db todavía: nada que copiar"
fi

# 2. Versión nueva: solo avance rápido (si no se puede, se para y no fuerza nada).
#    Si hay algún .bundle en mac/ (el archivo de actualización que manda el equipo), se usa el más nuevo: así el cliente
#    actualiza sin GitHub ni credenciales. Si no, se baja del repositorio como siempre.
NO_FORZAR="No se pudo actualizar sin forzar. No se ha cambiado nada de la app."
# P3-5: antes de traer el código nuevo se apunta la versión actual y se guarda una copia de lo instalado (dependencias y
# app compilada). Si después fallan las dependencias o la compilación, se vuelve entera a la versión de antes: la app abre
# como siempre. datos/ no se toca nunca.
# Dónde va el respaldo: dentro de .git/ de la app (revisión A9). Así está en el MISMO disco que la app y el clon APFS
# funciona también si la app vive en un disco externo; git no lo ve (no sale en «cambios locales» ni hace falta
# .gitignore, que en una versión vieja no lo tendría) y nunca puede quedar dentro de datos/. Si todo va bien (o se vuelve
# atrás sin fallos), se borra: ver apartar_respaldo.
ANTES="$(git -C "$RAIZ" rev-parse HEAD 2>/dev/null)"
INSTALADO=(app/node_modules app/.next cli/node_modules)
RESPALDO=""
if (( ! SIMULAR )); then
  DIR_GIT="$(git -C "$RAIZ" rev-parse --absolute-git-dir 2>/dev/null)"
  [ -n "$DIR_GIT" ] && [ -d "$DIR_GIT" ] || DIR_GIT="${TMPDIR:-/tmp}"
  RESPALDO="$(mktemp -d "$DIR_GIT/mclips-respaldo.XXXXXX")" || { echo "No pude preparar la copia de seguridad de la app. No se ha cambiado nada."; exit 1; }
  for d in $INSTALADO; do
    [ -e "$RAIZ/$d" ] || continue
    mkdir -p "$RESPALDO/antes/${d:h}"
    # Clon APFS; si no se puede (otro formato de disco, o falla a medias), copia normal DENTRO de la carpeta destino
    # («/.» : si el clon dejó la carpeta creada, cp -R sin él la copiaría anidada, node_modules/node_modules).
    if ! cp -cR "$RAIZ/$d" "$RESPALDO/antes/$d" 2>/dev/null; then
      mkdir -p "$RESPALDO/antes/$d" && cp -R "$RAIZ/$d/." "$RESPALDO/antes/$d" \
        || { echo "No pude guardar una copia de $d. No se ha cambiado nada de la app."; exit 1; }
    fi
  done
fi
# Vuelve a la versión de antes (código, dependencias y app compilada) y explica qué pasó. Sale con 1.
volver_a_la_de_antes() {
  echo "$1"
  echo "  · vuelvo a la versión que tenías…"
  local escribenos="Tus datos no se han tocado, pero la app puede no abrir: escríbenos antes de usarla."
  # Lo que haya cambiado npm o el build en archivos de git (package-lock.json, tsconfig.json…) lo ha hecho esta
  # actualización (al empezar se exige que no haya cambios locales). Se guarda en un stash CON NOMBRE, sin borrarlo;
  # si no, reset --keep se negaría a volver. --include-untracked: lo nuevo que no está en git tampoco se queda suelto.
  if [ -n "$(git -C "$RAIZ" status --porcelain 2>/dev/null)" ]; then
    git -C "$RAIZ" stash push -q --include-untracked -m "maestria-actualizar $(date +%Y-%m-%d_%H%M%S) (cambios de npm/build al volver atrás)" \
      || { echo "No he podido apartar los cambios que dejó la actualización. $escribenos"; echo "Copia de seguridad de la app: «$RESPALDO»"; exit 1; }
  fi
  # --keep (nunca --hard): mueve la rama al commit de antes y se niega si hubiera cambios locales que perder.
  if [ -z "$ANTES" ] || ! git -C "$RAIZ" reset -q --keep "$ANTES"; then
    echo "No he podido volver sola a la versión de antes. $escribenos"; echo "Copia de seguridad de la app: «$RESPALDO»"
    exit 1
  fi
  local fallos=0
  for d in $INSTALADO; do
    [ -e "$RESPALDO/antes/$d" ] || continue
    mkdir -p "$RESPALDO/fallida/${d:h}"
    { [ ! -e "$RAIZ/$d" ] || mv "$RAIZ/$d" "$RESPALDO/fallida/$d"; } && mv "$RESPALDO/antes/$d" "$RAIZ/$d" || (( fallos++ ))
  done
  if (( fallos )); then
    echo "Volví al código de antes, pero no pude devolver $fallos parte(s) de la app instalada. $escribenos"
    echo "Copia de seguridad de la app (para recuperarla a mano): «$RESPALDO»"
    exit 1
  fi
  # El código vuelto a escribir es más nuevo que la compilación guardada, pero es el mismo: que el lanzador no recompile.
  [ -f "$RAIZ/app/.next/BUILD_ID" ] && touch "$RAIZ/app/.next/BUILD_ID"
  apartar_respaldo
  echo "No se ha actualizado: la app sigue en la versión de antes y abre como siempre. Tus datos no se han tocado."
  echo "Revisa la conexión a internet y vuelve a actualizar. Si vuelve a fallar, mándanos los mensajes de arriba."
  exit 1
}
# El respaldo ya no hace falta: se borra (informe 32 §6, sí del dueño el 14-dic), pero SOLO si es de verdad la carpeta que
# creó este script: no vacía, carpeta y no enlace, justo dentro de $DIR_GIT con el nombre mclips-respaldo.XXXXXX (ruta real,
# sin «..» ni enlaces) y nunca /, $HOME ni $RAIZ. Si alguna guarda falla, no se toca nada (ni se mueve: una ruta rara no
# se lleva a ningún sitio). Si las guardas pasan y el borrado no acaba, se aparta a la carpeta temporal (macOS la vacía
# sola) y, si tampoco se puede, se queda en .git/. Cuando falla la vuelta atrás no se llama: el respaldo sigue ahí para
# recuperarlo a mano.
apartar_respaldo() {
  [ -n "$RESPALDO" ] && [ -d "$RESPALDO" ] || return 0
  local real="${RESPALDO:A}" padre="${DIR_GIT:-}"
  [ -n "$padre" ] && padre="${padre:A}"
  if [ -n "$padre" ] && [ ! -L "$RESPALDO" ] && [ -d "$real" ] \
    && [[ "${real:h}" == "$padre" && "${real:t}" == mclips-respaldo.?* ]] \
    && [ "$real" != "/" ] && [ "$real" != "${${HOME:-/}:A}" ] && [ "$real" != "${RAIZ:A}" ]; then
    rm -rf -- "$real" 2>/dev/null && return 0
    [ -d "$real" ] && mv "$real" "${TMPDIR:-/tmp}/" 2>/dev/null
  fi
  return 0
}
BUNDLE=("$RAIZ"/mac/*.bundle(N.om[1]))
if (( ${#BUNDLE} )); then
  BUNDLE="${BUNDLE[1]}"
  RAMA="$(git -C "$RAIZ" symbolic-ref --short HEAD 2>/dev/null || echo main)"
  echo "  · actualizar desde ${BUNDLE:t} (en la carpeta mac)"
  git -C "$RAIZ" bundle verify -q "$BUNDLE" >/dev/null 2>&1 || {
    echo "${BUNDLE:t} no es una actualización válida para esta carpeta (¿está incompleto o es de otra versión?). Pide el archivo otra vez. No se ha cambiado nada de la app."; exit 1; }
  hacer git -C "$RAIZ" pull --ff-only "$BUNDLE" "$RAMA" || { echo "$NO_FORZAR"; exit 1; }
else
  echo "  · bajar la versión nueva"
  hacer git -C "$RAIZ" pull --ff-only || {
    if [ -z "$(git -C "$RAIZ" remote 2>/dev/null)" ]; then
      echo "No hay ningún archivo de actualización (.bundle) en la carpeta mac. Deja ahí el que te hemos mandado y vuelve a actualizar."
    else echo "$NO_FORZAR"; fi
    exit 1; }
fi

# 3. Dependencias
for dir in app cli; do
  if [ -f "$RAIZ/$dir/package.json" ]; then
    echo "  · dependencias de $dir/"
    # Si falla (sin internet, por ejemplo), se vuelve a la versión de antes: compilar con las dependencias a medias daría una app rota.
    hacer_en "$RAIZ/$dir" npm install --no-fund --no-audit || volver_a_la_de_antes "No se pudieron instalar las dependencias de $dir/ (¿hay internet?)."
  fi
done

# 3a. HyperFrames de la versión nueva y su navegador (C7-3). Los motores lo lanzan SIN red (regla 2): si sube la versión
#     y no se deja en la caché de npx ahora, que hay red, los títulos fallan. La versión se lee del instalar.sh ya
#     actualizado. Si no se puede (sin internet), se avisa y la actualización sigue.
HF_NUEVA="$(sed -n 's/^HYPERFRAMES_VERSION="\([^"]*\)".*/\1/p' "${0:A:h}/instalar.sh" | head -n 1)"
if [ -n "$HF_NUEVA" ]; then
  echo "  · HyperFrames $HF_NUEVA y su navegador"
  { hacer env HYPERFRAMES_NO_TELEMETRY=1 DO_NOT_TRACK=1 HYPERFRAMES_NO_UPDATE_CHECK=1 npx --yes hyperframes@$HF_NUEVA --version &&
    hacer env HYPERFRAMES_NO_TELEMETRY=1 DO_NOT_TRACK=1 HYPERFRAMES_NO_UPDATE_CHECK=1 npx --yes hyperframes@$HF_NUEVA browser ensure; } ||
    echo "    ! no se pudo dejar HyperFrames $HF_NUEVA preparado (¿hay internet?): los títulos pueden fallar hasta que ejecutes mac/instalar.sh"
fi

# 3b. Paquetes de Python de los motores (en .venv/, el entorno que crea mac/instalar.sh)
#     OJO: pip NO vuelve atrás. Si la compilación de abajo falla y se vuelve a la versión de antes, .venv/ se queda con los
#     paquetes nuevos (pip no deja copia). Los requisitos de los motores cambian poco y admiten versiones mayores; si un
#     motor fallara tras una vuelta atrás, se arregla ejecutando mac/instalar.sh.
if [ -x "$RAIZ/.venv/bin/python3" ]; then
  echo "  · paquetes de Python de los motores (.venv)"
  hacer "$RAIZ/.venv/bin/python3" -m pip install -r "$RAIZ/motores/requirements.txt" || echo "    (no se pudieron actualizar: vuelve a ejecutar mac/instalar.sh)"
else
  echo "  ! no hay .venv/ con los paquetes de Python de los motores: ejecuta mac/instalar.sh"
fi

# 4. Recompilar la app (el lanzador usa la versión compilada con next start)
if [ -f "$RAIZ/app/package.json" ]; then
  echo "  · preparar la versión nueva de la app"
  hacer_en "$RAIZ/app" npx next build || volver_a_la_de_antes "No se pudo preparar la app nueva (al compilarla)."
fi
apartar_respaldo

echo
if (( SIMULAR )); then echo "Fin de la simulación. No se ha cambiado nada."; else echo "Actualizado. Tus datos siguen en $DATOS_VER."; fi
