#!/bin/zsh
# Maestria Clips · exportar los estilos validados de una instalación (lo usa el equipo, no el cliente).
#   mac/exportar-estilos.sh <carpeta-datos> <salida>   copia cada estilo validado (ligero: spec, análisis y foto del gancho) a <salida>/01, 02…
#   mac/exportar-estilos.sh --ayuda                    enseña esta ayuda
# Solo LEE <carpeta-datos> (la base se abre en modo lectura) y nunca pisa <salida>: si ya existe, para.
set -u

for opcion in "$@"; do
  case "$opcion" in
    --ayuda|-h) sed -n '2,5p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    -*) echo "Opción desconocida: $opcion (usa --ayuda)"; exit 2 ;;
  esac
done
[ $# -eq 2 ] || { echo "Uso: mac/exportar-estilos.sh <carpeta-datos> <salida>. Ejemplo: mac/exportar-estilos.sh ~/MaestriaClips ~/Desktop/estilos"; exit 2; }

DATOS="${1:A}"
SALIDA="${2:A}"
DB="$DATOS/maestria.db"
[ -f "$DB" ] || { echo "No encuentro $DB"; exit 1; }
[ -e "$SALIDA" ] && { echo "$SALIDA ya existe: no la piso. Elige otra carpeta o bórrala tú."; exit 1; }

# La base va en modo solo lectura (mode=ro): puede ser la de un servidor en marcha.
FILAS="$(sqlite3 -readonly -json "file:$DB?mode=ro" "SELECT nombre, carpeta, carpeta_menu, cancion_original FROM estilo WHERE eliminado_en IS NULL AND estado='validado' ORDER BY nombre")" \
  || { echo "No pude leer los estilos de $DB"; exit 1; }
[ -n "$FILAS" ] || { echo "No hay estilos validados en $DB"; exit 1; }

# Python sin entorno (-I) para leer el JSON: los nombres llevan «·», «—» y comillas.
campo() { print -r -- "$FILAS" | /usr/bin/python3 -I -c 'import json,sys; v=json.load(sys.stdin)[int(sys.argv[1])][sys.argv[2]]; print(v if v is not None else "")' "$1" "$2"; }
TOTAL="$(print -r -- "$FILAS" | /usr/bin/python3 -I -c 'import json,sys; print(len(json.load(sys.stdin)))')"

mkdir -p "$SALIDA" || exit 1
HECHOS=0
SALTADOS=0
for (( i = 0; i < TOTAL; i++ )); do
  NOMBRE="$(campo $i nombre)"
  CARPETA="$(campo $i carpeta)"
  # La carpeta viene de la base: solo vale una ruta relativa dentro de <carpeta-datos>.
  if [[ -z "$CARPETA" || "$CARPETA" == /* || "$CARPETA" == *..* || ! -d "$DATOS/$CARPETA" ]]; then
    echo "Me salto «$NOMBRE»: no está su carpeta ($DATOS/$CARPETA)"
    SALTADOS=$((SALTADOS + 1))
    continue
  fi
  HECHOS=$((HECHOS + 1))
  NN="$(printf '%02d' $HECHOS)"
  # Ligero (dueño, 22-dic): solo lo que el estilo necesita para editar y la foto del gancho de la galería. Nunca
  # muestra.mp4 ni prueba.mp4 (bruto y logo del equipo), ni transcripciones, ni el reel original de otro creador.
  O="$DATOS/$CARPETA"
  D="$SALIDA/$NN"
  mkdir -p "$D/referencia/fotogramas" || exit 1
  for f in spec.json analisis.json referencia/analisis_reel.json; do
    [ -f "$O/$f" ] && { cp "$O/$f" "$D/$f" || { echo "Falló la copia de «$NOMBRE» ($f)"; exit 1; }; }
  done
  # La misma foto que elige fotoGanchoOriginal (app/src/lib/estilos.ts): la primera tras el fundido a negro de entrada.
  FOTO="$(/usr/bin/python3 -I -c '
import json, os, re, sys
d = sys.argv[1]
try: negro = float(json.load(open(os.path.join(d, "spec.json")))["look"]["entrada_negro_s"])
except Exception: negro = 0.0
dir = os.path.join(d, "referencia", "fotogramas")
fotos = sorted(f for f in (os.listdir(dir) if os.path.isdir(dir) else []) if re.fullmatch(r"f_[\w.]+\.jpg", f))
seg = lambda f: float(re.search(r"_([\d.]+)s\.jpg$", f).group(1)) if re.search(r"_([\d.]+)s\.jpg$", f) else float("nan")
print(next((f for f in fotos if seg(f) >= negro), fotos[0] if fotos else ""))' "$O")"
  if [ -n "$FOTO" ]; then cp "$O/referencia/fotogramas/$FOTO" "$D/referencia/fotogramas/$FOTO" || exit 1
  else rmdir "$D/referencia/fotogramas"; echo "  (sin foto del gancho: «$NOMBRE»)"; fi
  print -r -- "$FILAS" | /usr/bin/python3 -I -c '
import json, sys
f = json.load(sys.stdin)[int(sys.argv[1])]
with open(sys.argv[2], "w", encoding="utf-8") as s:
    json.dump({"nombre": f["nombre"], "carpeta_menu": f["carpeta_menu"], "cancion_original": f["cancion_original"] or None}, s, ensure_ascii=False, indent=2)
    s.write("\n")' $i "$SALIDA/$NN/estilo.json" || { echo "No pude escribir el estilo.json de «$NOMBRE»"; exit 1; }
  echo "$NN  $NOMBRE"
done

echo "Hecho: $HECHOS estilos copiados en $SALIDA ($SALTADOS saltados), $(du -sh "$SALIDA" | cut -f1) en total."
