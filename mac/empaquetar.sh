#!/bin/zsh
# Maestria Clips · empaquetar para un cliente (lo usa el equipo, no el cliente).
#   mac/empaquetar.sh <carpeta>            deja en <carpeta> el .zip de la app (instalación nueva) y el .bundle (actualización)
#   mac/empaquetar.sh --simular <carpeta>  solo enseña lo que haría
#   mac/empaquetar.sh --estilos <estilos> <carpeta>  mete en el .zip (nunca en git ni en el .bundle) los estilos del
#     equipo: <estilos> es la carpeta de mac/exportar-estilos.sh, con una subcarpeta por estilo y su estilo.json dentro
# Solo empaqueta lo que está guardado en git (nunca datos/, claves ni cambios sin guardar) y sin lo interno de
# mac/entrega-excluir.txt (docs/ del equipo). Sale de la rama «entrega», que lleva su propia historia sin lo interno.
# CONSERVA la rama «entrega» (súbela o haz copia): si se pierde, la entrega siguiente empieza una historia nueva y deja de
# ser avance rápido para todos los clientes (tendrían que instalar el .zip otra vez).
set -u

SIMULAR=0
SALIDA=""
ESTILOS=""
while (( $# )); do
  case "$1" in
    --simular) SIMULAR=1 ;;
    --estilos) (( $# >= 2 )) || { echo "Falta la carpeta de estilos detrás de --estilos."; exit 2; }; ESTILOS="$2"; shift ;;
    --ayuda|-h) sed -n '2,8p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    -*) echo "Opción desconocida: $1 (usa --simular, --estilos o --ayuda)"; exit 2 ;;
    *) SALIDA="$1" ;;
  esac
  shift
done
[ -n "$SALIDA" ] || { echo "Falta la carpeta donde dejar el .zip y el .bundle. Ejemplo: mac/empaquetar.sh ~/Desktop/entrega"; exit 2; }

RAIZ="${MCLIPS_RAIZ:-${0:A:h:h}}"
EXCLUIR="${0:A:h}/entrega-excluir.txt"
FECHA="$(date +%Y-%m-%d)"
ZIP="$SALIDA/Maestria-Clips-$FECHA.zip"
BUNDLE="$SALIDA/maestria-$FECHA.bundle"
# La rama «entrega» guarda las entregas. Cada commit suyo es el árbol de la rama de trabajo SIN lo interno, y su padre es
# la entrega anterior. Así el cliente nunca recibe un commit de la rama de trabajo (cuya historia sí tiene docs/) y cada
# .bundle es avance rápido sobre el anterior. En el clon del cliente se llama «main» (actualizar.sh tira de su rama).
REF_ENTREGA="refs/heads/entrega"
SIN_PADRE="0000000000000000000000000000000000000000"

echo "Maestria Clips · empaquetar"
(( SIMULAR )) && echo "SIMULACIÓN: no se crea nada."
git -C "$RAIZ" rev-parse --is-inside-work-tree >/dev/null 2>&1 || { echo "$RAIZ no es una copia de git."; exit 1; }
RAMA="$(git -C "$RAIZ" symbolic-ref --short HEAD 2>/dev/null)" || { echo "No estás en una rama (git): cámbiate a main."; exit 1; }
[ "$RAMA" != "entrega" ] || { echo "Estás en la rama «entrega» (la de los paquetes): cámbiate a la rama de trabajo (main)."; exit 1; }
[ -z "$(git -C "$RAIZ" status --porcelain 2>/dev/null)" ] || echo "  ! Hay cambios sin guardar en git: NO van en el paquete (solo va el último commit de $RAMA)."
echo "  · versión: $RAMA $(git -C "$RAIZ" rev-parse --short HEAD)"

# Lista de lo que no va. Falla cerrado: sin lista, no se empaqueta.
[ -f "$EXCLUIR" ] || { echo "Falta ${EXCLUIR:t} junto a este script: no sé qué es interno. No se ha creado nada."; exit 1; }
RUTAS=()
QUITAR=()
while IFS= read -r linea || [ -n "$linea" ]; do
  while [[ "$linea" == *[[:space:]] ]]; do linea="${linea%?}"; done  # espacios del final (y el \r de un fin de línea de Windows)
  while [[ "$linea" == [[:space:]]* ]]; do linea="${linea#?}"; done  # y los del principio
  { [ -z "$linea" ] || [[ "$linea" == \#* ]]; } && continue
  if [[ "$linea" == \!* ]]; then RUTAS+=(":(exclude,literal)${linea#\!}")
  else RUTAS+=(":(literal)$linea"); QUITAR+=("$linea"); fi
done < "$EXCLUIR"
(( ${#QUITAR} )) || { echo "${EXCLUIR:t} no dice qué quitar. No se ha creado nada."; exit 1; }
# Falla cerrado también con una ruta mal escrita («Docs», «docs/*», una carpeta renombrada): git no quitaría nada y lo
# interno entraría en la entrega sin avisar. Cada ruta que se quita tiene que existir tal cual en la rama.
for ruta in $QUITAR; do
  git -C "$RAIZ" cat-file -e "refs/heads/$RAMA:$ruta" 2>/dev/null \
    || { echo "${EXCLUIR:t} dice que no va «$ruta», pero en $RAMA no hay nada con ese nombre exacto (sin comodines). Corrige la lista. No se ha creado nada."; exit 1; }
done
echo "  · no va al cliente: ${(j:, :)QUITAR} (salvo las excepciones de mac/${EXCLUIR:t})"

# Estilos del equipo: solo en el .zip (la .gitignore los ignora: ni git, ni GitHub, ni el .bundle, ni la rama entrega).
if [ -n "$ESTILOS" ]; then
  ESTILOS="${ESTILOS:A}"
  [ -d "$ESTILOS" ] || { echo "No existe la carpeta de estilos $ESTILOS. No se ha creado nada."; exit 1; }
  FICHAS=("$ESTILOS"/*/estilo.json(N))
  (( ${#FICHAS} )) || { echo "En $ESTILOS no hay ninguna subcarpeta con estilo.json (sale de mac/exportar-estilos.sh). No se ha creado nada."; exit 1; }
  echo "  · estilos incluidos en el .zip: ${#FICHAS} ($(du -sh "$ESTILOS" | cut -f1 | tr -d ' '))"
fi

ANTERIOR="$(git -C "$RAIZ" rev-parse -q --verify "$REF_ENTREGA^{commit}" 2>/dev/null)"
# Al estrenar la rama entrega (13-dic-2026) no había ningún cliente con un paquete anterior: el aviso es para el caso de
# que la rama se pierda o se empiece de nuevo.
if [ -z "$ANTERIOR" ]; then
  echo "  ! Primera entrega con historia limpia: un cliente que ya tenga un paquete anterior NO puede actualizar con este"
  echo "    .bundle (no es avance rápido sobre lo que tiene). A ese cliente hay que darle el .zip nuevo."
fi

if (( SIMULAR )); then
  echo "    [simulación] haría: un commit en la rama entrega con el árbol de $RAMA sin lo de arriba (padre: ${ANTERIOR:-ninguno})"
  [ -n "$ESTILOS" ] && echo "    [simulación] haría: copiar los ${#FICHAS} estilos de $ESTILOS a «Maestria Clips/estilos-incluidos» (solo en el .zip)"
  echo "    [simulación] haría: una copia limpia de entrega (como main, sin remoto), comprimida en $ZIP"
  echo "    [simulación] haría: git bundle create $BUNDLE main (desde esa copia)"
  echo "Fin de la simulación. No se ha creado nada."
  exit 0
fi

mkdir -p "$SALIDA" || exit 1
[ ! -e "$ZIP" ] && [ ! -e "$BUNDLE" ] || { echo "Ya hay un paquete de hoy en $SALIDA. Usa otra carpeta (no se sobrescribe nada)."; exit 1; }
TEMPORAL="$(mktemp -d "${TMPDIR:-/tmp}/mclips-empaquetar.XXXXXX")" || exit 1
COPIA="$TEMPORAL/Maestria Clips"

# 1. Árbol de la entrega: el de la rama de trabajo sin lo interno, en un índice aparte (el índice del equipo no se toca).
export GIT_INDEX_FILE="$TEMPORAL/indice"
git -C "$RAIZ" read-tree "refs/heads/$RAMA" \
  && git -C "$RAIZ" rm -r -q --cached --ignore-unmatch -- $RUTAS \
  && ARBOL="$(git -C "$RAIZ" write-tree)" || { echo "No se pudo preparar el árbol de la entrega. No se ha creado nada."; exit 1; }
unset GIT_INDEX_FILE

# 2. Commit de entrega (solo si cambia algo para el cliente) y la rama entrega apuntando a él.
if [ -n "$ANTERIOR" ] && [ "$(git -C "$RAIZ" rev-parse "$ANTERIOR^{tree}")" = "$ARBOL" ]; then
  ENTREGA="$ANTERIOR"
  echo "  · sin cambios para el cliente desde la última entrega (${ANTERIOR[1,7]}): se empaqueta la misma"
else
  PADRE=()
  [ -n "$ANTERIOR" ] && PADRE=(-p "$ANTERIOR")
  ENTREGA="$(git -C "$RAIZ" commit-tree "$ARBOL" $PADRE -m "Maestria Clips · entrega del $FECHA")"
  [ -n "$ENTREGA" ] || { echo "No se pudo crear el commit de la entrega. No se ha creado nada."; exit 1; }
  # Con el valor de antes: si otra entrega la movió mientras tanto, git se niega y no se pisa nada.
  git -C "$RAIZ" update-ref -m "entrega del $FECHA desde $RAMA" "$REF_ENTREGA" "$ENTREGA" "${ANTERIOR:-$SIN_PADRE}" \
    || { echo "No se pudo mover la rama entrega. No se ha creado nada."; exit 1; }
  echo "  · entrega ${ENTREGA[1,7]}${ANTERIOR:+ (sigue a ${ANTERIOR[1,7]})}"
fi

# 3. Copia limpia de la rama entrega. --no-local: por el protocolo de git, no copiando .git/objects (que trae objetos
# sueltos, p. ej. una clave añadida y deshecha); --single-branch --no-tags: solo la entrega.
git clone -q --no-local --single-branch --no-tags --branch entrega "$RAIZ" "$COPIA" || { echo "No se pudo hacer la copia limpia."; exit 1; }
git -C "$COPIA" remote remove origin
git -C "$COPIA" branch -m entrega main || { echo "No se pudo preparar la copia limpia."; exit 1; }
# El reflog del clon apunta la carpeta del equipo («clone: from /Users/…»): fuera.
git -C "$COPIA" reflog expire --expire=now --all
# Los estilos van después del clon y antes del .zip: el .bundle sale de git y no los ve. Tienen que quedar ignorados en
# la copia (la .gitignore guardada en $RAMA), o el cliente los vería como cambios suyos y actualizar.sh se pararía.
if [ -n "$ESTILOS" ]; then
  /usr/bin/ditto "$ESTILOS" "$COPIA/estilos-incluidos" || { echo "No se pudieron copiar los estilos. No se ha creado el .zip ni el .bundle."; exit 1; }
  git -C "$COPIA" check-ignore -q estilos-incluidos/ \
    || { echo "La .gitignore guardada en $RAMA no ignora estilos-incluidos/: añádela y haz commit. No se ha creado el .zip ni el .bundle."; exit 1; }
  [ -z "$(git -C "$COPIA" status --porcelain)" ] \
    || { echo "Con los estilos dentro, la copia limpia tiene cambios en git. No se ha creado el .zip ni el .bundle."; exit 1; }
fi
(cd "$TEMPORAL" && /usr/bin/ditto -c -k --keepParent "Maestria Clips" "$ZIP") || { echo "No se pudo crear el .zip."; exit 1; }
git -C "$COPIA" bundle create -q "$BUNDLE" main || { echo "No se pudo crear el .bundle."; exit 1; }
git -C "$COPIA" bundle verify -q "$BUNDLE" >/dev/null 2>&1 || { echo "El .bundle creado no se puede leer desde la copia: no lo mandes."; exit 1; }
echo "  ✓ $ZIP  (instalación nueva: el cliente lo descomprime en su carpeta de inicio)"
echo "  ✓ $BUNDLE  (actualización: el cliente lo deja en Maestria Clips/mac y abre «Actualizar Maestria Clips.command»;
    en Windows, en Maestria Clips\\windows y abre «Actualizar Maestria Clips.cmd»)"
echo "  (la copia de trabajo quedó en $TEMPORAL; macOS limpia esa carpeta solo)"
