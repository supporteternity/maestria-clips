#!/bin/zsh
# Carrusel Creator Pro · motor de Mac · un solo script para toda la cadena. Sin pie ni contador (15-10-2026).
#
#   carrusel.sh bajar <url_instagram> <nombre>      descarga los slides del carrusel original a virales/<nombre>/
#   carrusel.sh nueva <nombre> <N>                  crea la ficha vacía en fichas/<nombre>.md
#   carrusel.sh ficha_ia <nombre>                   Claude Code redacta la ficha mirando los slides del original (tokens, no imágenes)
#   carrusel.sh comprobar <nombre>                  comprueba la ficha (sin gastar nada)
#   carrusel.sh generar <nombre>                    comprueba, monta el prompt, genera con Codex, recorta y hace la hoja
#   carrusel.sh corregir <nombre> <n> "<cambio>"    corrige un slide editándolo (1 imagen)
#   carrusel.sh revisar <nombre>                    hoja del carrusel, para revisar
#   carrusel.sh elegir <nombre> <a,b,c>             si Codex rehízo imágenes: coloca las buenas de _revisar/ como slides 1..N
#   carrusel.sh cerrar <nombre>                     JPG limpios sin metadatos; borra el material de trabajo y las copias de Codex
#   carrusel.sh descripcion <nombre>                Claude Code escribe la descripción de Instagram en salida/<nombre>/descripcion.txt
#   carrusel.sh encoger <nombre> <n> [factor] [y]  encoge la escena (0.92; y = px que baja) si llega al borde; 0 imágenes
#   carrusel.sh variaciones <nombre>                5 variaciones de esa descripción (otro gancho y enfoque) en salida/<nombre>/variaciones.txt
#   carrusel.sh reestampar <nombre> [n]            vuelve a sacar los slides de _sin_pie/ (quita el pie viejo); 0 imágenes
#   carrusel.sh cupo                                imágenes gastadas en 24 h por la cuenta actual
#   carrusel.sh animar <nombre> <n> [ajustes]       vídeo del slide (n.mp4) con animar/<nombre>/slide<n>.json; 0 imágenes
#   carrusel.sh montar <nombre>                     con 'prompt: corto': portada, margen, vídeos del original y pie; 0 imágenes
#
# Variables opcionales:  ENSAYO=1 (no llama a Codex)   FORZAR=1 (salta el cupo)   RECOGER_SID=<id> (recoge una sesión ya hecha)
#                        Pruebas sin gasto: SC_RESPUESTA, SC_SIN_IMAGENES, CODEX_SIMULADO, GEN (ver mac/motor/pruebas/correr.sh)
#                        PERFIL=<cliente> (por defecto, el cliente activo en la app)
set -u
AQUI="${0:A:h}"            # mac/motor: lo exclusivo de Mac (este motor, adaptar.sh)
RAIZ="${AQUI:h:h}"          # carpeta del proyecto
COMUN="$RAIZ/motor"         # lo común a Mac y Windows: ficha.py, bajar.py, prompts, reglas
export PATH="$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
DATOS="${DATOS:-$RAIZ/datos}"; export DATOS
# Cliente (perfil): la variable PERFIL o el activo en ajustes.json. Cada cliente tiene su carpeta en perfiles/
# con su marca, fichas, originales y carruseles. Lo compartido (cupo de Codex, clave, ajustes) queda en DATOS.
# Sin perfiles (datos de antes de la migración) se usa la propia carpeta de datos.
PERFIL="${PERFIL:-$(python3 -c "import json,sys;print(json.load(open(sys.argv[1])).get('perfil_activo',''))" "$DATOS/ajustes.json" 2>/dev/null)}"
if [[ -n "$PERFIL" && ! "$PERFIL" =~ '^[a-z0-9_-]+$' ]]; then echo "Nombre de cliente no válido: $PERFIL"; exit 64; fi
if [ -n "$PERFIL" ] && [ -d "$DATOS/perfiles/$PERFIL" ]; then DATOS_PERFIL="$DATOS/perfiles/$PERFIL"; else DATOS_PERFIL="$DATOS"; fi
export PERFIL DATOS_PERFIL
MARCA="$DATOS_PERFIL/marca"; FICHAS="$DATOS_PERFIL/fichas"; VIRALES="$DATOS_PERFIL/virales"; SALIDA="$DATOS_PERFIL/salida"
GEN="${GEN:-$HOME/.codex/generated_images}"
CUPO="$DATOS/CUPO.csv"; ESTADO="$DATOS_PERFIL/ESTADO.md"
CUENTA="$(head -1 "$DATOS/CUENTA_ACTUAL.txt" 2>/dev/null)"; CUENTA="${CUENTA:-sin_nombre}"
# clave de ScrapeCreators: variable de entorno o datos/ajustes.json
[ -z "${SCRAPECREATORS_API_KEY:-}" ] && [ -f "$DATOS/ajustes.json" ] && export SCRAPECREATORS_API_KEY="$(python3 -c "import json,sys;print(json.load(open(sys.argv[1])).get('scrapecreators_key',''))" "$DATOS/ajustes.json" 2>/dev/null)"
dato() { grep -m1 "^$1:" "$MARCA/marca.txt" | cut -d: -f2- | sed 's/^ *//'; }
TOPE="$(dato tope_imagenes_dia)"; TOPE="${TOPE:-60}"
HANDLE="$(dato handle)"
MODELO="gpt-5.6-terra"; ESFUERZO="medium"  # gpt-5.5 dejó de valer con cuentas de ChatGPT (15-10-2026)

# ---------- utilidades ----------
ajustar_4x5() {  # <origen> <destino>: deja la imagen en 4:5 sin estirarla
  local src="$1" dst="$2" w h nw nh
  w=$(sips -g pixelWidth "$src" | awk '/pixelWidth/{print $2}'); h=$(sips -g pixelHeight "$src" | awk '/pixelHeight/{print $2}')
  # con una imagen rota sips devuelve "<nil>": sin esta comprobación la cuenta de abajo rompía el script sin mensaje
  [[ "$w" == <-> && "$h" == <-> ]] || return 1
  if [ $((w*5)) -lt $((h*4)) ]; then nw=$w; nh=$((w*5/4)); else nh=$h; nw=$((h*4/5)); fi
  # imagen más alta que 4:5 (Codex da 1092x1440): entra entera a 1350 de alto y los lados se rellenan con su borde;
  # recortar se comía el margen de arriba (centrado) o las pastillas de abajo (por arriba) — BINGE, 03-12-2026
  if [ $((w*5)) -lt $((h*4)) ]; then local sw=$(( (w*1350/h)/2*2 )); ffmpeg -y -loglevel error -i "$src" -vf "scale=$sw:1350,pad=1080:1350:$(( (1080-sw)/2 )):0,fillborders=left=$(( (1080-sw)/2 )):right=$(( (1080-sw)/2 )):mode=smear" "$dst"; return $?; fi
  sips -c $nh $nw "$src" --out "$dst" >/dev/null && sips -z 1350 1080 "$dst" >/dev/null
}
colocar() {  # <carpeta> <n> <N>: el slide final es la imagen de Codex tal cual, sin pie ni contador encima (15-10-2026).
  # _sin_pie/ guarda la imagen de Codex (el nombre se queda por los carruseles ya empezados); n.png sale en PNG RGB, como antes.
  ffmpeg -y -loglevel error -i "$1/_sin_pie/$2.png" -vf format=rgb24 "$1/$2.png" || return 1
  # si el slide tenía vídeo, ya no le corresponde: fuera (se vuelve a hacer con «animar»)
  if [ -f "$1/$2.mp4" ]; then rm -f "$1/$2.mp4"; echo "Vídeo del slide $2 borrado: el slide cambió. Vuelve a animarlo si lo quieres."; fi
}
anotar_cupo() {  # <carrusel> <tipo> <imagenes> <tokens>
  [ -f "$CUPO" ] || echo "fecha;hora;epoch;cuenta;carrusel;tipo;imagenes;tokens" > "$CUPO"
  echo "$(date +%F);$(date +%H:%M);$(date +%s);$CUENTA;$1;$2;$3;$4" >> "$CUPO"
}
gastadas_24h() { [ -f "$CUPO" ] || { echo 0; return; }; awk -F';' -v c="$CUENTA" -v t="$(( $(date +%s) - 86400 ))" 'NR>1 && $4==c && $3>=t {s+=$7} END{print s+0}' "$CUPO"; }
hay_cupo() {  # <imagenes que se van a pedir>
  local g=$(gastadas_24h)
  if [ $((g + $1)) -gt $TOPE ]; then
    [ "${FORZAR:-0}" != "1" ] && { echo "SIN_CUPO: la cuenta '$CUENTA' lleva $g imágenes en 24 h y se piden $1 (tope $TOPE). No se lanza."; return 1; }
    # FORZAR solo con el OK de Fernando (04-12-2026): queda a la vista en la salida (y en la app)
    echo "AVISO_FORZAR: se pasa del tope con FORZAR=1 ($g + $1 > $TOPE imágenes en 24 h, cuenta '$CUENTA')"
  fi
}
imagenes_de_sesion() { find "$GEN/$1" -type f -name '*.png' -print0 2>/dev/null | xargs -0 ls -tr 2>/dev/null; }
# Claude Code escribe sus errores en la salida normal (el .log), no en el .err: se leen los dos.
# Si la causa es la sesión caducada, empieza por SESION_CLAUDE_CADUCADA para que la app ofrezca el botón de iniciar sesión.
fallo_claude() {  # <exit> <log>
  local det="$(head -c 300 "$2" 2>/dev/null; head -c 300 "$2.err" 2>/dev/null)"
  if print -r -- "$det" | grep -q -i -E "OAuth session expired|Failed to authenticate" || "$CLAUDE" auth status 2>/dev/null | grep -q '"loggedIn": false'; then
    echo "SESION_CLAUDE_CADUCADA: tu sesión de Claude caducó. Inicia sesión y vuelve a probar."
  else echo "Claude falló (exit $1): $det"; fi
}
siguiente_log() { local k=1; while [ -e "$1/_logs/${2}_$k.log" ]; do k=$((k+1)); done; echo "$1/_logs/${2}_$k.log"; }
refs_caras() {  # solo las fotos del personaje, en orden
  local f; for f in ${(s:,:)"$(dato fotos)"}; do f="${f## }"; f="${f%% }"; [ -n "$f" ] && echo "$MARCA/$f"; done
}
refs_marca() {  # rutas completas de las fotos de la marca, en orden
  # fotos del personaje y después las referencias de estilo (1 a 3): el mismo orden que describe ficha.py en el prompt
  local f; for f in ${(s:,:)"$(dato fotos)"} ${(s:,:)"$(dato tipografia)"}; do f="${f## }"; f="${f%% }"; [ -n "$f" ] && echo "$MARCA/$f"; done
}
llamar_codex() {  # <carpeta_trabajo> <prompt> <log> <ref>...  → escribe el log; devuelve el código de salida de codex
  local dir="$1" prompt="$2" log="$3"; shift 3
  local IMGS=(); for f in "$@"; do [ -f "$f" ] || { echo "FALTA_REFERENCIA: $f · Sube tus fotos y la referencia de estilo en Branding antes de generar."; return 5; }; IMGS+=(-i "${f:A}"); done
  # pruebas sin gasto: CODEX_SIMULADO=<log guardado> hace de Codex (con GEN apuntando a las imágenes de esa sesión)
  if [ -n "${CODEX_SIMULADO:-}" ]; then cp "$CODEX_SIMULADO" "$log"; return ${CODEX_SIMULADO_RC:-0}; fi
  if [ "${ENSAYO:-0}" = "1" ]; then echo "ENSAYO: no se llama a Codex. Prompt: $prompt · Referencias:"; printf '  %s\n' "${IMGS[@]}" | grep -v '^  -i$'; return 0; fi
  # El prompt entra por stdin. No se pone "-" al final: -i lo leería como una imagen.
  # --disable apps (Maestria, 14-12-2026): sin los conectores de la cuenta (Canva…), que piden aprobación y Codex se rinde.
  cat "$prompt" | codex exec --ephemeral --ignore-user-config --disable apps --skip-git-repo-check -s read-only -C "$dir" \
    -m "$MODELO" -c model_reasoning_effort="$ESFUERZO" "${IMGS[@]}" > "$log" 2>&1
}
ficha_de() { echo "$FICHAS/$1.md"; }
cab() { grep -m1 "^$2:" "$(ficha_de "$1")" | cut -d: -f2- | sed 's/^ *//'; }
cerrado() {  # <carpeta> <N>: cerrado = los N slides son JPG y ya no hay PNG (lo mismo que mira la app)
  local k; [ "$2" -gt 0 ] 2>/dev/null || return 1
  for k in $(seq 1 $2); do [ -f "$1/$k.jpg" ] && [ ! -f "$1/$k.png" ] || return 1; done
}
cta_codigo() {  # <nombre>: 1 si el CTA lo monta el código: la ficha lo pide (cta_plantilla: si), hay marca/cta_plantilla.png y el último slide lleva personaje; si no, 0
  # solo si la ficha lo pide: cada carrusel replica su propio estilo y su CTA lo dibuja Codex (Fernando, 04-12-2026)
  local N=$(cab "$1" slides)
  [[ "$(cab "$1" cta_plantilla)" == (si|sí) ]] && [ -f "$MARCA/cta_plantilla.png" ] && [ "$(cab "$1" prompt)" != "corto" ] && [[ "$(python3 "$COMUN/ficha.py" campo "$(ficha_de "$1")" $N personaje)" == (si|sí) ]] && echo 1 || echo 0
}

# ---------- órdenes ----------
cmd_bajar() {  # <url> <nombre>
  local url="$1" nombre="$2"; local dest="$VIRALES/$nombre"
  local key="${SCRAPECREATORS_API_KEY:-$(grep -m1 SCRAPECREATORS_API_KEY ~/.config/last30days/.env 2>/dev/null | cut -d= -f2- | tr -d '"')}"
  [ -n "$key" ] || [ -n "${SC_RESPUESTA:-}" ] || { echo "Falta SCRAPECREATORS_API_KEY"; exit 1; }
  mkdir -p "$VIRALES"
  # bajar.py deja la carpeta solo si bajan todos los slides; 6 = no es un carrusel (la app enseña una ventana)
  SC_KEY="$key" python3 "$COMUN/bajar.py" "$url" "$dest"; local rc=$?; [ $rc -eq 0 ] || exit $rc
  for f in "$dest"/slide_*.jpg; do sips -s format jpeg "$f" --out "$f" >/dev/null 2>&1; done
  echo "Siguiente paso: mirar los slides, escribir virales/$nombre/descripcion.md y la ficha (carrusel.sh nueva $nombre <N>)."
}

cmd_nueva() { python3 "$COMUN/ficha.py" nueva "$1" "$2" "$VIRALES/$1"; }

cmd_ficha_ia() {  # <nombre>: Claude Code (con la sesión del usuario) redacta la ficha mirando los slides del original. Tokens, no imágenes.
  local nombre="$1" V="$VIRALES/$1" F="$FICHAS/$1.md"
  [ -d "$V" ] || { echo "No existe el original en $V. Primero: carrusel.sh bajar <url> $nombre"; exit 1; }
  local N=$(ls "$V" | grep -c -E '^slide_[0-9]+\.jpg$'); [ "$N" -gt 0 ] || { echo "No hay slides en $V"; exit 1; }
  local CLAUDE="$(command -v claude || true)"; [ -z "$CLAUDE" ] && [ -x "$HOME/.local/bin/claude" ] && CLAUDE="$HOME/.local/bin/claude"
  [ -n "$CLAUDE" ] || [ -n "${CLAUDE_SIMULADO:-}" ] || { echo "Falta Claude Code. Instálalo (npm install -g @anthropic-ai/claude-code) y entra con: claude"; exit 1; }
  local IDIOMA="$(dato idioma)"; local ANGULO="$(dato angulo)"
  local P="$V/_prompt_ficha.txt"
  sed -e "s|{HANDLE}|$HANDLE|g" -e "s|{ANGULO}|$ANGULO|g" -e "s|{IDIOMA}|${IDIOMA:-español}|g" -e "s|{NOMBRE}|$nombre|g" -e "s|{N}|$N|g" -e "s|{VIRAL}|$V|g" "$COMUN/PROMPT_FICHA.txt" > "$P"
  { cat "$P"; echo; echo "Los slides del carrusel original están en estos archivos, en orden. Ábrelos con la herramienta Read y lee con cuidado todo su texto (nombres, cifras y pasos tienen que ser exactos) antes de escribir la ficha:"; for f in "$V"/slide_*.jpg; do echo "${f:A}"; done; echo; echo "Responde SOLO con la ficha y, al final, la sección === TEXTO DEL ORIGINAL ===, sin explicaciones ni marcas de código."; } > "$V/_prompt_ficha_enviado.txt"
  mkdir -p "$V/_logs"; local LOG=$(siguiente_log "$V" ficha)
  if [ "${ENSAYO:-0}" = "1" ]; then echo "ENSAYO: no se llama a Claude. Prompt: $V/_prompt_ficha_enviado.txt"; exit 0; fi
  # pruebas sin gasto: CLAUDE_SIMULADO=<respuesta guardada> hace de Claude
  if [ -n "${CLAUDE_SIMULADO:-}" ]; then cp "$CLAUDE_SIMULADO" "$LOG"; : > "$LOG.err"; local RC=0
  else "$CLAUDE" -p --tools "Read" --allowedTools "Read" --strict-mcp-config --output-format text < "$V/_prompt_ficha_enviado.txt" > "$LOG" 2>"$LOG.err"; local RC=$?; fi
  [ $RC -eq 0 ] || { fallo_claude $RC "$LOG"; exit 1; }
  python3 - "$LOG" "$F" "$V/texto_original.md" "$V" <<'PY'
import sys,re
t=open(sys.argv[1],encoding="utf-8",errors="ignore").read()
t=re.sub(r"```\w*","",t)
i=t.find("carrusel:")
if i<0: raise SystemExit("Claude no devolvió una ficha. Ver "+sys.argv[1])
t=t[i:].strip()
# el texto literal del original va aparte, junto a sus slides: la comprobación saca de ahí las cifras que solo
# se leen dentro de las imágenes (antes solo tenía el pie del post y los perfiles nuevos no podían generar)
ficha, _, original = t.partition("=== TEXTO DEL ORIGINAL ===")
ficha = ficha.strip()
# la ruta del original la pone el motor, no Claude (podría copiarla mal y la comprobación leería otra carpeta)
ficha = re.sub(r"^viral:.*$", lambda _: "viral: " + sys.argv[4], ficha, count=1, flags=re.M)
open(sys.argv[2],"w",encoding="utf-8").write(ficha+"\n")
if original.strip():
    open(sys.argv[3],"w",encoding="utf-8").write("# Texto de los slides del original (lo copia Claude al redactar la ficha)\n\n"+original.strip()+"\n")
else:
    print("AVISO: Claude no copió el texto del original; las cifras que solo están en las imágenes saldrán como no encontradas")
print("Ficha escrita en",sys.argv[2],"·",ficha.count("\n## "),"slides")
PY
  [ $? -eq 0 ] || exit 1
  anotar_cupo "$nombre" ficha_ia 0 "claude"
  python3 "$COMUN/ficha.py" comprobar "$F" || echo "La ficha tiene avisos: revísala antes de generar."
  echo "OK ficha_ia $nombre (Claude Code)"
}

cmd_comprobar() { [ -f "$(ficha_de "$1")" ] || { echo "No existe la ficha \"$1\" en el cliente ${PERFIL:-actual}"; exit 1; }; python3 "$COMUN/ficha.py" comprobar "$(ficha_de "$1")"; }

cmd_hojas() {  # <carpeta_viral> <destino>: hojas de 6 slides del original
  local V="$1" O="$2"; mkdir -p "$O"; local N=$(ls "$V" | grep -c -E '^slide_[0-9]+\.jpg$') H=0 INI=1
  while [ $INI -le $N ]; do H=$((H+1))
    ffmpeg -y -loglevel error -start_number $INI -i "$V/slide_%02d.jpg" -frames:v 1 -vf "scale=540:675:force_original_aspect_ratio=increase,crop=540:675,setsar=1,tile=3x2" "$O/viral_hoja_$H.jpg" || return 1
    INI=$((INI+6)); done
  echo $H
}

cmd_generar() {  # <nombre>
  local nombre="$1" F="$(ficha_de "$1")"; [ -f "$F" ] || { echo "No existe la ficha $F"; exit 1; }
  ocupado || exit 7
  local N=$(cab "$nombre" slides) V=$(cab "$nombre" viral) OUT="$SALIDA/$nombre"
  # protecciones de la fase 2 (04-12-2026): un carrusel cerrado no se vuelve a generar (error 10) y el modo corto ya no genera (error 14)
  cerrado "$OUT" "$N" && { echo "CERRADO: $nombre ya está cerrado (sus slides son JPG listos para subir). No se genera encima: haz un carrusel nuevo."; exit 1; }
  [ "$(cab "$nombre" prompt)" = "corto" ] && { echo "MODO_CORTO: 'prompt: corto' ya no genera (decisión del 03-12-2026). Quita esa línea de la ficha para usar el prompt normal."; exit 1; }
  python3 "$COMUN/ficha.py" comprobar "$F" || exit 1
  # la ficha guarda la ruta del original; si ya no existe (datos movidos), se busca en la carpeta del cliente
  [ -n "$V" ] && [ ! -d "$V" ] && [ -d "$VIRALES/${V:t}" ] && V="$VIRALES/${V:t}"
  mkdir -p "$OUT/_logs" "$OUT/_sin_pie" "$OUT/_viral"
  [ -z "${RECOGER_SID:-}" ] && rm -rf "$OUT/_revisar"  # las que sobraron en una generación anterior ya no valen
  local H=0 SOLO=$(cab "$nombre" solo_caras) CORTO="" P0=0 RECORTE=arriba  # Codex da 1092x1440: se recorta por abajo para no perder el margen de arriba
  # 'solo_caras: si': a Codex solo le van las fotos de la cara, ni el original ni las referencias de estilo (Fernando, 23-10-2026)
  [[ "$SOLO" == (si|sí) ]] || SOLO=""
  # 'prompt: corto' (03-12-2026): prompt de ~30 líneas, solo fotos de la cara y recorte por abajo; con 'portada: codigo'
  # el slide 1 no se pide: lo monta «montar» y las imágenes de Codex son los slides 2..N
  if [ "$(cab "$nombre" prompt)" = "corto" ]; then CORTO=1; SOLO=1; [ "$(cab "$nombre" portada)" = "codigo" ] && P0=1; fi
  # el CTA lo monta «montar.py cta» sobre la plantilla del cliente: a Codex se le piden los slides 1..N-1 (Fernando, 03-12-2026)
  local P1=$(cta_codigo "$nombre")
  if [ -z "$SOLO" ] && [ -d "$V" ]; then H=$(cmd_hojas "$V" "$OUT/_viral") || { echo "FALLO al hacer las hojas del viral"; exit 1; }; fi
  CTA_CODIGO=$P1 python3 "$COMUN/ficha.py" prompt "$F" "$OUT/_prompt.txt" "$H" || exit 1
  if [ -n "$CORTO" ]; then cp "$OUT/_prompt.txt" "$OUT/_prompt_enviado.txt"; else
  { cat "$OUT/_prompt.txt"; echo; echo "INSTRUCCIÓN TÉCNICA: crea el carrusel completo, los $((N-P1)) slides en orden, en esta misma respuesta. No ejecutes comandos ni añadas texto con código. Si rehaces alguna imagen, al terminar responde solo con FINAL: y los números de la imagen buena de cada slide, en orden de slide, contando las imágenes en el orden en que las creaste empezando en 1 (por ejemplo, con 3 slides y los dos primeros rehechos, la palabra FINAL, dos puntos y luego 2,4,5). Si no rehiciste ninguna, responde solo 'ok'."; } > "$OUT/_prompt_enviado.txt"; fi
  local NP=$((N-P0-P1))  # imágenes que se piden a Codex
  local REFS=("${(@f)$(refs_marca)}"); [ -n "$SOLO" ] && REFS=("${(@f)$(refs_caras)}"); [ "$H" -gt 0 ] && for h in $(seq 1 $H); do REFS+=("$OUT/_viral/viral_hoja_$h.jpg"); done
  local SID TOK LIM=0 RC=0 LOG
  if [ -n "${RECOGER_SID:-}" ]; then SID="$RECOGER_SID"; TOK="-"
  else
    hay_cupo "$NP" || exit 3
    LOG=$(siguiente_log "$OUT" carrusel)
    llamar_codex "$OUT" "$OUT/_prompt_enviado.txt" "$LOG" "${REFS[@]}"; RC=$?
    [ $RC -eq 5 ] && exit 5
    [ "${ENSAYO:-0}" = "1" ] && { echo "ENSAYO terminado: prompt en $OUT/_prompt_enviado.txt"; exit 0; }
    TOK=$(grep -A1 'tokens used' "$LOG" | tail -1)
    grep -q -i -E "usage limit|usage_limit_reached" "$LOG" && LIM=1
    SID=$(grep -m1 "session id:" "$LOG" | awk '{print $3}'); [ -z "$SID" ] && { echo "FALLO: sin session id · ver $LOG"; exit 1; }
    echo "$SID" >> "$OUT/_logs/sesiones.txt"
  fi
  local FILES=("${(@f)$(imagenes_de_sesion "$SID")}"); FILES=(${FILES:#}); local K=${#FILES}
  [ -z "${RECOGER_SID:-}" ] && anotar_cupo "$nombre" carrusel "$K" "$TOK"
  if [ $K -gt $NP ]; then
    # Codex rehízo alguna imagen. Si dijo cuáles son las buenas ("FINAL: 2,4,5"), se usan esas; si no, se guardan todas
    # en _revisar/ y se eligen en la app (o con: carrusel.sh elegir <nombre> 2,4,5). Antes se paraba sin más.
    mkdir -p "$OUT/_revisar"; echo $NP > "$OUT/_revisar/pedidas.txt"  # la app pide tantas como slides hizo Codex (N-1 con cta_plantilla)
    local i=0; for f in "${FILES[@]}"; do i=$((i+1)); ajustar_4x5 "$f" "$OUT/_revisar/orden_$(printf '%02d' $i).png" $RECORTE || echo "AVISO: la imagen $i de Codex no se pudo recortar ($f); no saldrá para elegir"; done
    # el log repite el prompt: solo cuenta lo que Codex escribió después de él
    local FINAL=$(sed 's/\x1b\[[0-9;]*m//g' "$LOG" 2>/dev/null | awk '/INSTRUCCIÓN TÉCNICA/{t=""; next} {t=t $0 "\n"} END{printf "%s", t}' | grep -oE 'FINAL: *[0-9 ,]+' | tail -1 | sed 's/FINAL: *//; s/ //g')
    if [ -n "$FINAL" ] && cmd_elegir "$nombre" "$FINAL" quieto; then
      echo "OK carrusel $nombre: $N/$N slides · Codex rehízo $((K-NP)) y eligió $FINAL · tokens: $TOK · imágenes: $K · cuenta '$CUENTA': $(gastadas_24h) en 24 h"; return 0
    fi
    # shortcut: con 'portada: codigo', «elegir» coloca desde el slide 1; si pasa, elegir a mano en _revisar/
    echo "SOBRAN: Codex generó $K imágenes para $NP slides (rehízo alguna). Elige en la app cuál es la buena de cada slide."; exit 4; fi
  local i=$P0; for f in "${FILES[@]}"; do i=$((i+1))
    ajustar_4x5 "$f" "$OUT/_sin_pie/$i.png" $RECORTE || { echo "FALLO: la imagen $i de Codex no se pudo recortar a 4:5 ($f)"; exit 1; }
    colocar "$OUT" $i $N || { echo "FALLO: no se pudo colocar el slide $i"; exit 1; }
  done
  [ $LIM -eq 1 ] && { echo "LIMITE_DE_USO tras $i de $N slides · tokens: $TOK"; exit 2; }
  [ $i -lt $((N-P1)) ] && { echo "INCOMPLETO: $i/$((N-P1)) slides (codex exit $RC) · tokens: $TOK · ver $LOG"; exit 1; }
  [ $P1 -eq 1 ] && { python3 "$COMUN/montar.py" cta "$F" "$OUT" || exit 1; }
  swift "$AQUI/leer_texto.swift" "$OUT"/_sin_pie/{$((P0+1))..$((N-P1))}.png 2>/dev/null | python3 "$COMUN/ficha.py" orden "$F" $P0 || exit 8
  [ -n "$CORTO" ] || ls "$V"/slide_*.mp4 >/dev/null 2>&1 && echo "Siguiente paso: carrusel.sh montar $nombre (vídeos del original y pie)"
  [ $P0 -eq 0 ] && cmd_revisar "$nombre"  # sin portada todavía no hay 1.png: la hoja la hace «montar»
  echo "OK carrusel $nombre: $N/$N slides · tokens: $TOK · imágenes: $K · cuenta '$CUENTA': $(gastadas_24h) en 24 h"
}

cmd_corregir() {  # <nombre> <n> "<cambio>"
  local nombre="$1" n="$2" cambio="$3" OUT="$SALIDA/$1"; local N=$(cab "$nombre" slides)
  ocupado || exit 7
  [ -f "$OUT/_sin_pie/$n.png" ] || { echo "No existe $OUT/_sin_pie/$n.png"; exit 1; }
  hay_cupo 1 || exit 3
  mkdir -p "$OUT/_versiones" "$OUT/_correcciones"
  local k=1; while [ -e "$OUT/_versiones/${n}_v$k.png" ]; do k=$((k+1)); done
  local P="$OUT/_correcciones/slide_${n}_v$k.txt"
  # Cada corrección lleva las fotos del personaje: al editar, la cara pierde calidad copia a copia si no tiene la referencia.
  # solo fotos del personaje (1 o 2): con una sola foto, la "segunda" era la referencia de estilo y Codex la tomaba por la cara
  local FOTOS=() f; for f in ${(s:,:)"$(dato fotos)"}; do f="${f## }"; f="${f%% }"; [ -n "$f" ] && FOTOS+=("$MARCA/$f"); done
  FOTOS=(${FOTOS[1,2]})  # sin comillas: con la lista vacía no deja un elemento vacío (zsh no parte por espacios)
  [ ${#FOTOS} -gt 0 ] || { echo "FALTA_MARCA: este cliente no tiene fotos del personaje. Súbelas en Branding."; exit 1; }
  local QUIEN="La imagen 2 es una foto del personaje: su cara tiene que quedar exactamente como en esa foto, nítida y con sus rasgos, aunque el resto del slide no cambie"
  [ ${#FOTOS} -ge 2 ] && QUIEN="Las imágenes 2 y 3 son fotos del personaje: su cara tiene que quedar exactamente como en esas fotos, nítida y con sus rasgos, aunque el resto del slide no cambie"
  local IMAGENES=("$OUT/_sin_pie/$n.png" "${FOTOS[@]}")
  # 'personaje: original': sale la persona real del original, no el cliente. Sin sus fotos: Codex le pondría su cara (19-10-2026)
  local ORIGINAL=0 PERS="$(python3 "$COMUN/ficha.py" campo "$(ficha_de "$nombre")" "$n" personaje)"; [ "$PERS" = "original" ] && ORIGINAL=1
  if [ $ORIGINAL -eq 1 ]; then
    IMAGENES=("$OUT/_sin_pie/$n.png")
    QUIEN="En este slide no aparece el personaje de las fotos: la persona que sale es la del carrusel original y su cara se queda exactamente igual"
  elif [[ "$PERS" == (no|sin|ninguno) ]]; then  # sin persona: ni fotos ni «su cara» (confundía a Codex, ig_Df93VSmDn5- 05-12-2026)
    IMAGENES=("$OUT/_sin_pie/$n.png")
    QUIEN="En este slide no aparece ninguna persona y no tiene que aparecer"
  fi
  if [ "${REDISENO:-0}" = "1" ]; then
    # Rediseño: no es un retoque. Codex recibe el slide ORIGINAL como referencia (imagen 1) y rehace el slide con su diseño, con los textos de la ficha.
    # No se le pasa el slide actual (si el viejo tiene otro estilo, lo arrastraría). Las fotos del personaje solo si el slide lleva personaje.
    local REFERENCIA="$VIRALES/$nombre/slide_$(printf %02d $n).jpg" FI="$(ficha_de "$nombre")" TEXTOS="" c v PERSONA=""
    [ -f "$REFERENCIA" ] || { echo "No existe el slide original $REFERENCIA"; exit 1; }
    for c in titular arriba debajo texto_escena cta_grande; do
      v="$(python3 "$COMUN/ficha.py" campo "$FI" "$n" $c)"; [ -n "$v" ] && [ "$v" != "ninguno" ] && TEXTOS+="- $c: \"$v\""$'\n'
    done
    case "$(python3 "$COMUN/ficha.py" campo "$FI" "$n" personaje)" in
      si|sí|Si|Sí) IMAGENES=("$REFERENCIA" "${FOTOS[@]}")
        PERSONA="El personaje es el de la imagen 2$([ ${#FOTOS} -ge 2 ] && echo " y 3") (fotos): su cara tiene que quedar exactamente como en esas fotos, nítida y con sus rasgos." ;;
      original) IMAGENES=("$REFERENCIA"); PERSONA="En este slide no aparece el personaje de las fotos. La persona de la imagen 1 SÍ aparece, igual que en la referencia: su cara, su ropa, su pose y su gesto." ;;
      *) IMAGENES=("$REFERENCIA"); PERSONA="En este slide no aparece ninguna persona." ;;
    esac
    printf 'Crea un slide de un carrusel de Instagram vertical 4:5 (1080 x 1350) con el mismo diseño que la imagen 1, que es el slide original de referencia.\nCopia de la referencia: el fondo y su color, la composición, el tamaño y el estilo de la letra, los iconos, logos, móviles e ilustraciones, los colores de los resaltados y la cantidad de elementos. Tiene que parecerse a la referencia en un 95 %%.\nTextos: escribe exactamente estas palabras, con sus tildes, y ninguna más (las mayúsculas y minúsculas las marca la referencia, salvo que abajo se diga otra cosa; si una casilla trae varias líneas entre comillas separadas por " / ", cada una es una línea del slide; el texto de la escena va dentro de la escena donde la referencia tiene texto):\n%s\nCambios sobre la referencia: %s\n%s\nNo copies de la referencia su @, su foto de perfil, su contador, su pie ni las flechas de abajo. No pongas contador ni pie.\n\nINSTRUCCIÓN TÉCNICA: no leas skills ni archivos y no ejecutes ningún comando. Llama UNA sola vez a la herramienta de generación de imágenes con todo lo anterior y termina respondiendo solo '"'"'ok'"'"'.\n' "$TEXTOS" "$cambio" "$PERSONA" > "$P"
  else
    printf 'Edita la imagen 1 (slide de un carrusel de Instagram, 4:5). %s.\nMantén exactamente igual todo lo que el cambio no nombra: pose, ropa, fondo, titular y textos.\nÚnico cambio: %s\nNo añadas ningún texto ni elemento nuevo. No pongas contador ni pie.\n\nINSTRUCCIÓN TÉCNICA: no leas skills ni archivos y no ejecutes ningún comando. Llama UNA sola vez a la herramienta de generación de imágenes con todo lo anterior y termina respondiendo solo '"'"'ok'"'"'.\n' "$QUIEN" "$cambio" > "$P"
  fi
  local LOG=$(siguiente_log "$OUT" "slide_$n")
  llamar_codex "$OUT" "$P" "$LOG" "${IMAGENES[@]}"; local RC=$?
  [ $RC -eq 5 ] && exit 5
  [ "${ENSAYO:-0}" = "1" ] && exit 0
  local TOK=$(grep -A1 'tokens used' "$LOG" | tail -1) SID=$(grep -m1 "session id:" "$LOG" | awk '{print $3}')
  [ -z "$SID" ] && { echo "FALLO: sin session id · ver $LOG"; exit 1; }
  echo "$SID" >> "$OUT/_logs/sesiones.txt"
  local FILES=("${(@f)$(imagenes_de_sesion "$SID")}"); FILES=(${FILES:#})
  anotar_cupo "$nombre" "slide_$n" "${#FILES}" "$TOK"
  [ ${#FILES} -eq 0 ] && { grep -q -i -E "usage limit|usage_limit_reached" "$LOG" && echo "LIMITE_DE_USO" || echo "FALLO slide $n (exit $RC) · ver $LOG"; exit 1; }
  cp "$OUT/_sin_pie/$n.png" "$OUT/_versiones/${n}_v$k.png"
  # si la imagen nueva no se puede recortar o colocar, se deja la anterior y se dice (antes respondía "OK" igualmente)
  if ! { ajustar_4x5 "${FILES[-1]}" "$OUT/_sin_pie/$n.png" && colocar "$OUT" $n $N; }; then
    cp "$OUT/_versiones/${n}_v$k.png" "$OUT/_sin_pie/$n.png"; colocar "$OUT" $n $N
    echo "FALLO: Codex hizo la corrección del slide $n, pero no se pudo recortar o colocar (ver ${FILES[-1]}). El slide se queda como estaba."; exit 1
  fi
  cmd_revisar "$nombre" >/dev/null
  echo "OK slide $n corregido · tokens: $TOK · versión anterior en _versiones/${n}_v$k.png · cuenta '$CUENTA': $(gastadas_24h) en 24 h"
}

cmd_elegir() {  # <nombre> <a,b,c> [quieto]: coloca las imágenes de _revisar/ como slides 1..N, en ese orden. No gasta imágenes.
  local nombre="$1" lista="$2" OUT="$SALIDA/$1"; local N=$(cab "$nombre" slides)
  local P1=$(cta_codigo "$nombre"); local NC=$((N-P1))  # con el CTA por código, el último no viene de Codex
  local nums=(${(s:,:)lista}); [ ${#nums} -eq $NC ] || { echo "Hacen falta $NC números (uno por slide) y llegaron ${#nums}: $lista"; return 1; }
  local k; for k in "${nums[@]}"; do [[ "$k" =~ '^[0-9]+$' ]] && [ -f "$OUT/_revisar/orden_$(printf '%02d' $k).png" ] || { echo "No existe la imagen $k en _revisar/"; return 1; }; done
  mkdir -p "$OUT/_sin_pie"; local i=0
  for k in "${nums[@]}"; do i=$((i+1)); cp "$OUT/_revisar/orden_$(printf '%02d' $k).png" "$OUT/_sin_pie/$i.png" && colocar "$OUT" $i $N || { echo "FALLO: no se pudo colocar la imagen $k como slide $i"; return 1; }; done
  [ $P1 -eq 1 ] && { python3 "$COMUN/montar.py" cta "$(ficha_de "$nombre")" "$OUT" >/dev/null || { echo "FALLO: no se pudo montar el CTA"; return 1; }; }
  cmd_revisar "$nombre" >/dev/null
  [ "${3:-}" = "quieto" ] || echo "OK carrusel $nombre: slides elegidos $lista"
}

cmd_montar() {  # <nombre>: lo que antes se hacía a mano tras generar con 'prompt: corto' (03-12-2026); 0 imágenes
  local nombre="$1" F="$(ficha_de "$1")" OUT="$SALIDA/$1"; [ -f "$F" ] || { echo "No existe la ficha $F"; exit 1; }
  local V=$(cab "$nombre" viral); [ -n "$V" ] && [ ! -d "$V" ] && [ -d "$VIRALES/${V:t}" ] && V="$VIRALES/${V:t}"
  [ -n "$HANDLE" ] || { echo "FALTA_MARCA: la marca de este cliente no tiene handle. Complétalo en Branding."; exit 1; }
  python3 "$COMUN/montar.py" "$F" "$V" "$OUT" "$HANDLE" || exit 1
  cmd_revisar "$nombre"
}

cmd_revisar() {  # <nombre>: hoja del carrusel
  local OUT="$SALIDA/$1" N=$(cab "$1" slides); local cols=$(( N > 6 ? 6 : N )) rows=$(( (N + 5) / 6 ))
  ffmpeg -y -loglevel error -start_number 1 -i "$OUT/%d.png" -frames:v 1 -vf "scale=360:450,tile=${cols}x${rows}" "$OUT/_hoja.jpg"
  echo "Revisión: $OUT/_hoja.jpg"
}

ubicacion() {  # opciones de adaptar.sh con la ubicación de los metadatos: la del cliente (perfil.json); si no tiene, la de ajustes.json; si no, Newark
  python3 -c "import json,sys,os
u={}
for p in sys.argv[1:]:
  if os.path.isfile(p):
    u=json.load(open(p)).get('ubicacion') or {}
    if u: break
print('\\n'.join(['--ciudad',u.get('ciudad','Newark'),'--estado',u.get('estado','New Jersey'),'--pais',u.get('pais','United States'),'--codigo',u.get('codigo','US'),*(['--sin-gps'] if u.get('lat',0)=='' or u.get('lon',0)=='' else ['--lat',str(u.get('lat',40.7357)),'--lon',str(u.get('lon',-74.1724))])]))" "$DATOS_PERFIL/perfil.json" "$DATOS/ajustes.json"
}

cmd_cerrar() {  # <nombre>: solo tras el ok del usuario. Usa la skill adaptar-para-subir para dejar los JPG listos.
  local nombre="$1" OUT="$SALIDA/$1" N=$(cab "$1" slides)
  local ADAPTAR="$AQUI/adaptar.sh"
  for n in $(seq 1 $N); do [ -f "$OUT/$n.png" ] || { echo "Falta $OUT/$n.png"; exit 1; }; done
  local SIDS=$(cat "$OUT/_logs/sesiones.txt" 2>/dev/null | tr '\n' ' ')
  # fuera todo lo que no es un slide, para que la skill solo toque los N PNG; va a la papelera, no se borra (04-12-2026)
  local PAP="$DATOS/_papelera/${nombre}_$(date +%Y-%m-%d-%H-%M-%S)"; mkdir -p "$PAP"
  local x; for x in _sin_pie _versiones _viral _logs _correcciones _revisar _hoja.jpg _pies.jpg _prompt.txt; do [ -e "$OUT/$x" ] && mv "$OUT/$x" "$PAP/"; done
  rm -f "$OUT"/.DS_Store
  local AVISO=""
  local UBI=("${(@f)$(ubicacion)}")
  bash "$ADAPTAR" "$OUT" "${UBI[@]}" || AVISO="ATENCIÓN: la skill avisó de rastros en algún JPG. Comprobar con: grep -aioE 'c2pa|openai|sora' <archivo>. Un 'sORA' suelto dentro de los bytes de la imagen es casualidad: se recodifica ese JPG con calidad 91 y se vuelve a limpiar."
  for n in $(seq 1 $N); do [ -f "$OUT/$n.jpg" ] || { echo "Falta $OUT/$n.jpg tras adaptar"; exit 1; }; done
  [ -z "$AVISO" ] && [ -d "${OUT}_originales" ] && mv "${OUT}_originales" "$PAP/_originales"   # a la papelera; si hubo aviso, se dejan hasta revisar
  local borradas=0; for s in $(echo $SIDS); do [ -d "$GEN/$s" ] && { borradas=$((borradas+$(ls "$GEN/$s" | wc -l))); rm -rf "$GEN/$s"; }; done
  local gastadas=$(awk -F';' -v c="$nombre" 'NR>1 && $5==c {s+=$7} END{print s+0}' "$CUPO")
  [ -f "$ESTADO" ] || printf '# Estado de los carruseles\n\n| Carrusel | Fecha | Slides | Imágenes gastadas | Notas |\n|---|---|---|---|---|\n' > "$ESTADO"
  echo "| $nombre | $(date +%F) | $N | $gastadas | cerrado |" >> "$ESTADO"
  echo "CERRADO $nombre: $N JPG listos para subir en $OUT · imágenes gastadas en total: $gastadas · copias de Codex borradas: $borradas · lo de trabajo, en $PAP"
  # sin aviso, el [ -n ] devolvía 1 y la app marcaba el cierre como fallido aunque todo hubiera ido bien
  [ -n "$AVISO" ] && echo "$AVISO"
  return 0
}

cmd_descripcion() {  # <nombre>: Claude Code (con la sesión del usuario) escribe la descripción de Instagram. Tokens, no imágenes.
  local nombre="$1" F="$(ficha_de "$1")" OUT="$SALIDA/$1"
  [ -f "$F" ] || { echo "No existe la ficha $F"; exit 1; }
  mkdir -p "$OUT/_logs"
  local CLAUDE="$(command -v claude || true)"; [ -z "$CLAUDE" ] && [ -x "$HOME/.local/bin/claude" ] && CLAUDE="$HOME/.local/bin/claude"
  [ -n "$CLAUDE" ] || { echo "Falta Claude Code. Instálalo (npm install -g @anthropic-ai/claude-code) y entra con: claude"; exit 1; }
  local P="$OUT/_logs/prompt_descripcion.txt"
  python3 "$COMUN/ficha.py" prompt_descripcion "$F" "$P" || exit 1
  if [ "${ENSAYO:-0}" = "1" ]; then echo "ENSAYO: no se llama a Claude. Prompt: $P"; exit 0; fi
  local LOG=$(siguiente_log "$OUT" descripcion)
  # sin herramientas: todo lo que necesita va en el prompt
  "$CLAUDE" -p --tools "" --strict-mcp-config --output-format text < "$P" > "$LOG" 2>"$LOG.err"; local RC=$?
  [ $RC -eq 0 ] || { fallo_claude $RC "$LOG"; exit 1; }
  python3 - "$LOG" "$OUT/_descripcion_nueva.txt" <<'PY'
import sys,re
t=open(sys.argv[1],encoding="utf-8",errors="ignore").read()
t=re.sub(r"```\w*","",t).strip()
if not t: raise SystemExit("Claude no devolvió texto. Ver "+sys.argv[1])
open(sys.argv[2],"w",encoding="utf-8").write(t+"\n")
PY
  [ $? -eq 0 ] || exit 1
  # solo se guarda si pasa la comprobación; si no, la anterior (si la hay) se queda como estaba
  python3 "$COMUN/ficha.py" comprobar_descripcion "$F" "$OUT/_descripcion_nueva.txt" || { echo "Texto rechazado en $OUT/_descripcion_nueva.txt"; exit 1; }
  mv "$OUT/_descripcion_nueva.txt" "$OUT/descripcion.txt"
  anotar_cupo "$nombre" descripcion 0 "claude"
  echo "Descripción escrita en $OUT/descripcion.txt"
}

cmd_variaciones() {  # <nombre>: 5 variaciones de la descripción, para probar cuál funciona. Tokens, no imágenes.
  local nombre="$1" F="$(ficha_de "$1")" OUT="$SALIDA/$1"
  [ -f "$F" ] || { echo "No existe la ficha $F"; exit 1; }
  [ -f "$OUT/descripcion.txt" ] || { echo "Primero hace falta la descripción: carrusel.sh descripcion $nombre"; exit 1; }
  mkdir -p "$OUT/_logs"
  local CLAUDE="$(command -v claude || true)"; [ -z "$CLAUDE" ] && [ -x "$HOME/.local/bin/claude" ] && CLAUDE="$HOME/.local/bin/claude"
  [ -n "$CLAUDE" ] || { echo "Falta Claude Code. Instálalo (npm install -g @anthropic-ai/claude-code) y entra con: claude"; exit 1; }
  local P="$OUT/_logs/prompt_variaciones.txt"
  python3 "$COMUN/ficha.py" prompt_variaciones "$F" "$OUT/descripcion.txt" "$P" || exit 1
  if [ "${ENSAYO:-0}" = "1" ]; then echo "ENSAYO: no se llama a Claude. Prompt: $P"; exit 0; fi
  local LOG=$(siguiente_log "$OUT" variaciones)
  "$CLAUDE" -p --tools "" --strict-mcp-config --output-format text < "$P" > "$LOG" 2>"$LOG.err"; local RC=$?
  [ $RC -eq 0 ] || { fallo_claude $RC "$LOG"; exit 1; }
  python3 - "$LOG" "$OUT/_variaciones_nuevas.txt" <<'PY'
import sys,re
t=open(sys.argv[1],encoding="utf-8",errors="ignore").read()
t=re.sub(r"```\w*","",t)
i=t.find("=== VARIACI")
if i<0: raise SystemExit("Claude no devolvió variaciones. Ver "+sys.argv[1])
open(sys.argv[2],"w",encoding="utf-8").write(t[i:].strip()+"\n")
PY
  [ $? -eq 0 ] || exit 1
  # solo se guardan si pasan la comprobación; si no, las anteriores (si las hay) se quedan como estaban
  python3 "$COMUN/ficha.py" comprobar_variaciones "$F" "$OUT/_variaciones_nuevas.txt" || { echo "Texto rechazado en $OUT/_variaciones_nuevas.txt"; exit 1; }
  mv "$OUT/_variaciones_nuevas.txt" "$OUT/variaciones.txt"
  anotar_cupo "$nombre" variaciones 0 "claude"
  echo "Variaciones escritas en $OUT/variaciones.txt"
}

cmd_encoger() {  # <nombre> <n> [factor] [y]: cuando Codex lleva la escena hasta el borde o el titular queda pegado arriba. Sin Codex: no gasta imágenes.
  local nombre="$1" n="$2" f="${3:-0.92}" y="${4:-0}" OUT="$SALIDA/$1"; local N=$(cab "$nombre" slides)
  [ -f "$OUT/_sin_pie/$n.png" ] || { echo "No existe $OUT/_sin_pie/$n.png"; exit 1; }
  mkdir -p "$OUT/_versiones"; local k=1; while [ -e "$OUT/_versiones/${n}_v$k.png" ]; do k=$((k+1)); done
  cp "$OUT/_sin_pie/$n.png" "$OUT/_versiones/${n}_v$k.png"
  local w=$(python3 -c "print(int(round(1080*$f/2))*2)") h=$(python3 -c "print(int(round(1350*$f/2))*2)")
  local x=$(( (1080 - w) / 2 ))
  # color del fondo: la media de las cuatro esquinas de la escena
  local esq=() xy; for xy in 10:10 1050:10 10:1320 1050:1320; do esq+=$(ffmpeg -loglevel error -i "$OUT/_sin_pie/$n.png" -vf "crop=20:20:$xy,scale=1:1:flags=area" -f rawvideo -pix_fmt rgb24 - | xxd -p); done
  local col=$(python3 -c "import sys;v=[bytes.fromhex(h) for h in sys.argv[1:]];print(''.join('%02x'%round(sum(c[i] for c in v)/len(v)) for i in range(3)))" "${esq[@]}")
  # todo en RGB (gbrp): con la mezcla en YUV el azul de la marca se apagaba (#0270FD → #3C72B5, medido 01-10-2026)
  ffmpeg -y -loglevel error -i "$OUT/_versiones/${n}_v$k.png" -f lavfi -i "color=c=0x${col}:s=1080x1350" -f lavfi -i color=c=black:s=1080x1350 \
    -filter_complex "[0]format=gbrp,scale=${w}:${h}:flags=lanczos[e];[1]format=gbrp,split[bg][bg2];[bg][e]overlay=${x}:${y}:format=gbrp[im];[2]format=gbrp,drawbox=x=$((x+20)):y=0:w=$((w-40)):h=$((h+y-20)):color=white:t=fill,boxblur=18:1[m];[bg2][im][m]maskedmerge,format=rgb24" \
    -frames:v 1 "$OUT/_sin_pie/$n.png" || { cp "$OUT/_versiones/${n}_v$k.png" "$OUT/_sin_pie/$n.png"; echo "FALLO al encoger el slide $n"; exit 1; }
  colocar "$OUT" $n $N && cmd_revisar "$nombre" >/dev/null
  echo "OK slide $n encogido al $f, bajado ${y} px · fondo #$col · versión anterior en _versiones/${n}_v$k.png"
}

cmd_reestampar() {  # <nombre> [n]: vuelve a sacar los slides de _sin_pie/ (no gasta imágenes). Quita el pie a los carruseles hechos antes del 15-10-2026.
  local nombre="$1" OUT="$SALIDA/$1"; local N=$(cab "$nombre" slides) k; local lista=(${=2:-$(seq 1 $N)})
  for k in $lista; do
    [ -f "$OUT/_sin_pie/$k.png" ] || { echo "No existe $OUT/_sin_pie/$k.png"; exit 1; }
    colocar "$OUT" $k $N || { echo "FALLO: no se pudo colocar el slide $k"; exit 1; }
  done
  cmd_revisar "$nombre" >/dev/null
  echo "OK slides sin pie: $lista"
}

cmd_animar() {  # <nombre> <n> [ajustes.json]: vídeo del slide n en salida/<nombre>/n.mp4. Solo lo usa Claude. No gasta imágenes.
  local nombre="$1" n="$2" OUT="$SALIDA/$1" AJ="${3:-$DATOS_PERFIL/animar/$1/slide$2.json}" SL
  [ -f "$AJ" ] || { echo "No existen los ajustes de animación $AJ (ejemplo en motor/animar_ejemplo.json)"; exit 1; }
  if [ -f "$OUT/$n.png" ]; then SL="$OUT/$n.png"; elif [ -f "$OUT/$n.jpg" ]; then SL="$OUT/$n.jpg"; else echo "No existe el slide $n de $nombre"; exit 1; fi
  # el slide pasa antes a PNG con ffmpeg: así Mac y Windows animan los mismos píxeles (sus lectores de JPG no dan lo mismo)
  local T; T="$(mktemp -d)"
  if ! ffmpeg -y -loglevel error -i "$SL" -pix_fmt rgb24 "$T/slide.png"; then rm -rf "$T"; echo "FALLO al leer el slide $SL"; exit 1; fi
  # el mismo animador que en Windows (motor/animar.py, numpy)
  if ! python3 "$COMUN/animar.py" "$T/slide.png" "$AJ" "$OUT/$n.mp4" >/dev/null; then rm -rf "$T"; echo "FALLO al animar el slide $n"; exit 1; fi
  rm -rf "$T"
  # carrusel ya cerrado (solo JPG): el vídeo pasa por la misma limpieza que los JPG (sin metadatos y con la ubicación)
  if [ ! -f "$OUT/$n.png" ]; then
    bash "$AQUI/adaptar.sh" "$OUT/$n.mp4" "${(@f)$(ubicacion)}" >/dev/null || { echo "FALLO al limpiar los metadatos de $OUT/$n.mp4"; exit 1; }
    rm -f "${OUT}_originales/$n.mp4"; rmdir "${OUT}_originales" 2>/dev/null
  fi
  echo "OK vídeo del slide $n: $OUT/$n.mp4"
}

cmd_cupo() { echo "Cuenta '$CUENTA': $(gastadas_24h) imágenes en las últimas 24 h (tope $TOPE)"; }

# ---------- una generación a la vez y la app ve lo que hace Claude (15-10-2026) ----------
# La app lanza las órdenes largas con CCP_ESTADO=<su archivo de estado> y lo vigila. Sin esa variable (Claude o la
# terminal), el motor escribe él mismo ese estado (en_curso → .log → .fin): la app enseña la orden como si fuera suya.
archivo_estado() {  # <orden> <nombre> → archivo de estado que lee la app para esa orden (nada si la orden no tiene)
  case "$1" in
    generar|corregir) echo "$SALIDA/$2/_estado.json" ;;
    ficha_ia)         echo "$VIRALES/$2/_estado_ficha.json" ;;
    descripcion)      echo "$SALIDA/$2/_estado_descripcion.json" ;;
    variaciones)      echo "$SALIDA/$2/_estado_variaciones.json" ;;
  esac
}
generacion_en_curso() {  # carrusel con una generación o corrección en marcha en cualquier cliente (sin contar la propia)
  python3 "$COMUN/en_curso.py" "$DATOS" "${CCP_ESTADO:-}"
}
ocupado() {  # falla (y lo dice) si ya hay otra generación en marcha: Codex hace una sola a la vez
  local o; o="$(generacion_en_curso)"
  [ -z "$o" ] && return 0
  echo "OCUPADO: ya hay una generación en curso en «$o». Codex hace una sola a la vez: espera a que termine."; return 1
}
# Orden larga lanzada sin la app: se apunta su estado y se corre igual que cuando la lanza la app
if [ -z "${CCP_ESTADO:-}" ] && [ $# -ge 2 ]; then
  _E="$(archivo_estado "$1" "$2")"
  if [ -n "$_E" ] && { [ -d "${_E:h}" ] || [ -f "$(ficha_de "$2")" ]; }; then
    if [[ "$1" == (generar|corregir) ]]; then ocupado || exit 7; fi
    mkdir -p "${_E:h}"; [ -f "$_E.fin" ] && rm "$_E.fin"; : > "$_E.log"
    python3 "$COMUN/en_curso.py" --apuntar "$_E" $$ "$@"
    CCP_ESTADO="$_E" zsh "$0" "$@" > "$_E.log" 2>&1; _rc=$?
    echo $_rc > "$_E.fin"; cat "$_E.log"; exit $_rc
  fi
fi

case "${1:-}" in
  bajar)     [ $# -eq 3 ] || { sed -n '2,18p' "$0"; exit 64; }; cmd_bajar "$2" "$3" ;;
  nueva)     [ $# -eq 3 ] || { sed -n '2,18p' "$0"; exit 64; }; cmd_nueva "$2" "$3" ;;
  ficha_ia)  [ $# -eq 2 ] || { sed -n '2,18p' "$0"; exit 64; }; cmd_ficha_ia "$2" ;;
  comprobar) [ $# -eq 2 ] || { sed -n '2,18p' "$0"; exit 64; }; cmd_comprobar "$2" ;;
  generar)   [ $# -eq 2 ] || { sed -n '2,18p' "$0"; exit 64; }; cmd_generar "$2" ;;
  corregir)  [ $# -eq 4 ] || { sed -n '2,18p' "$0"; exit 64; }; cmd_corregir "$2" "$3" "$4" ;;
  revisar)   [ $# -eq 2 ] || { sed -n '2,18p' "$0"; exit 64; }; cmd_revisar "$2" ;;
  elegir)    [ $# -eq 3 ] || { sed -n '2,18p' "$0"; exit 64; }; cmd_elegir "$2" "$3" ;;
  cerrar)    [ $# -eq 2 ] || { sed -n '2,18p' "$0"; exit 64; }; cmd_cerrar "$2" ;;
  descripcion) [ $# -eq 2 ] || { sed -n '2,18p' "$0"; exit 64; }; cmd_descripcion "$2" ;;
  encoger)   [ $# -ge 3 ] || { sed -n '2,18p' "$0"; exit 64; }; cmd_encoger "$2" "$3" "${4:-0.92}" "${5:-0}" ;;
  variaciones) [ $# -eq 2 ] || { sed -n '2,18p' "$0"; exit 64; }; cmd_variaciones "$2" ;;
  reestampar) [ $# -ge 2 ] || { sed -n '2,18p' "$0"; exit 64; }; cmd_reestampar "$2" "${3:-}" ;;
  montar)    [ $# -eq 2 ] || { sed -n '2,18p' "$0"; exit 64; }; cmd_montar "$2" ;;
  animar)    [ $# -ge 3 ] || { sed -n '2,18p' "$0"; exit 64; }; cmd_animar "$2" "$3" "${4:-}" ;;
  cupo)      cmd_cupo ;;
  *)         sed -n '2,18p' "$0"; exit 64 ;;
esac
