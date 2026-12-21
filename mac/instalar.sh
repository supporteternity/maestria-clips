#!/bin/zsh
# Maestria Clips · instalación en Mac. Se puede ejecutar varias veces.
#   mac/instalar.sh                 instala lo que falte, preguntando antes de cada programa o descarga
#   mac/instalar.sh --simular       solo enseña lo que haría: no instala, no descarga, no crea ni cambia nada
#   mac/instalar.sh --comprobar     solo mira qué hay y qué falta (Homebrew, yt-dlp, HyperFrames, Chromium, ffmpeg, Whisper, Python, YuNet, Claude Code) y cómo instalarlo
#   mac/instalar.sh --sin-preguntas no pregunta nada y no instala nada de lo que pediría permiso: solo dice qué falta
# Nunca borra nada y conserva datos/ tal cual. No usa sudo. Si falta Claude Code, ofrece instalarlo con el instalador oficial (sí por defecto).
# Si falta Homebrew, se pregunta y se lanza su instalador oficial en esta ventana (pide la contraseña del Mac); si no, su línea queda en el portapapeles.
# Programas (con Homebrew): ffmpeg, python, node, whisper-cpp (whisper-cli), yt-dlp y exiftool.
# Paquetes de Python de los motores (motores/requirements.txt): en un entorno propio, .venv/ en la raíz del proyecto
# (no en el Python del sistema: el de Homebrew no deja instalar con pip fuera de un entorno), creado con python3.14 si
# está (la versión con la que se probaron) y, si no, con el python3 que haya. mac/lanzar.sh se lo pasa a la app con
# MCLIPS_PYTHON, que es lo que usa app/src/lib/motores.ts para lanzar los motores.
# Modelos (en <datos>/modelos/): Whisper y el detector de caras YuNet de motores/recortar.
set -u

SIMULAR=0
COMPROBAR=0
SIN_PREGUNTAS=0
for opcion in "$@"; do
  case "$opcion" in
    --simular) SIMULAR=1 ;;
    --comprobar) COMPROBAR=1 ;;
    --sin-preguntas) SIN_PREGUNTAS=1 ;;
    --ayuda|-h) sed -n '2,8p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "Opción desconocida: $opcion (usa --simular, --comprobar, --sin-preguntas o --ayuda)"; exit 2 ;;
  esac
done

RAIZ="${MCLIPS_RAIZ:-${0:A:h:h}}"   # carpeta del proyecto (este script está en mac/)
# Datos de la persona (la app y los motores usan la misma variable). Si se movieron con mac/mover-datos.sh, la ruta
# está en .mclips-datos (regla 21: MCLIPS_DATOS manda; si no está puesta, .mclips-datos; si no, datos/).
if [ -z "${MCLIPS_DATOS:-}" ] && [ -s "$RAIZ/.mclips-datos" ]; then DATOS="$(head -n 1 "$RAIZ/.mclips-datos")"; else DATOS="${MCLIPS_DATOS:-$RAIZ/datos}"; fi
# Modelo de Whisper: «small» por defecto (P8, decisión del dueño, 2026-12-09). Se puede cambiar con MCLIPS_MODELO_WHISPER.
MODELO="${MCLIPS_MODELO_WHISPER:-ggml-small.bin}"
URL_MODELO="https://huggingface.co/ggerganov/whisper.cpp/resolve/main/$MODELO"
# C7-2: SHA-256 y bytes del modelo por defecto (x-linked-etag y x-linked-size de Hugging Face); con otro modelo no se fija.
SHA_SMALL="1be3a9b2063867b937e64e2ec7483364a79917e157fa98c5d94b5c1fffea987b"
BYTES_SMALL=487601967
if [ "$MODELO" = ggml-small.bin ]; then SHA_MODELO="$SHA_SMALL"; else SHA_MODELO=""; fi
NODE_MINIMO="22.18"   # mclips corre .ts directamente: Node 22.18 o más
# Detector de caras de motores/recortar (el nombre está en motores/recortar/reencuadre.py; ~230 KB, licencia MIT).
YUNET="face_detection_yunet_2026may.onnx"
URL_YUNET="https://github.com/opencv/opencv_zoo/raw/main/models/face_detection_yunet/$YUNET"
SHA_YUNET="ebafce4e3c118d6554634be5c27ab333b4c047a9a8c3faf1d7cf93101c22f0f0"  # oid del puntero LFS de OpenCV Zoo
VENV="$RAIZ/.venv"
PY_VENV="$VENV/bin/python3"
REQUISITOS="$RAIZ/motores/requirements.txt"

# Versión de HyperFrames que fija el kit de reelkit. Los motores la ejecutan con npx desde la caché y sin red; por eso la
# instalación la deja bajada (paso 4b, preguntando antes). --comprobar solo mira.
HYPERFRAMES_VERSION="0.10.10"
CACHE_HYPERFRAMES="${HOME}/.cache/hyperframes"

# ¿Está HyperFrames $HYPERFRAMES_VERSION en la caché de npx? Solo se leen package.json: no se ejecuta ni se descarga nada.
hay_hyperframes() {
  local f
  for f in "$HOME"/.npm/_npx/*/node_modules/hyperframes/package.json(N); do
    grep -q "\"version\": \"$HYPERFRAMES_VERSION\"" "$f" 2>/dev/null && return 0
  done
  return 1
}
# ¿Está el Chromium de HyperFrames? (<cache>/chrome con algo dentro)
hay_chromium() {
  [ -d "$CACHE_HYPERFRAMES/chrome" ] && [ -n "$(ls -A "$CACHE_HYPERFRAMES/chrome" 2>/dev/null)" ]
}
# ¿Está entero el modelo de Whisper? (el de por defecto, con los bytes que tiene; otro, con que exista)
modelo_entero() {
  [ -f "$1" ] || return 1
  [ "$(basename "$1")" != ggml-small.bin ] || [ "$(stat -f%z "$1" 2>/dev/null || wc -c < "$1")" -eq "$BYTES_SMALL" ]
}
# ¿Hay algún modelo de Whisper? El indicado por MCLIPS_WHISPER_MODELO, o cualquier ggml-*.bin en <datos>/modelos/.
hay_modelo_whisper() {
  [ -n "${MCLIPS_WHISPER_MODELO:-}" ] && [ -f "$MCLIPS_WHISPER_MODELO" ] && return 0
  local m
  for m in "$DATOS"/modelos/ggml-*.bin(N); do modelo_entero "$m" && return 0; done
  return 1
}

# Python con el que la app lanzará los motores, en el mismo orden que mac/lanzar.sh: MCLIPS_PYTHON, .venv/ o python3.
python_motores() {
  if [ -n "${MCLIPS_PYTHON:-}" ]; then print -r -- "$MCLIPS_PYTHON"
  elif [ -x "$PY_VENV" ]; then print -r -- "$PY_VENV"
  else command -v python3 2>/dev/null; fi
}
# Cómo se nombra ese Python en los mensajes: «.venv» si es el de .venv/; si no, su ruta.
nombre_python_motores() {
  local py; py="$(python_motores)"
  if [ "$py" = "$PY_VENV" ]; then echo ".venv"; else echo "$py"; fi
}
# ¿Tiene ese Python los paquetes de los motores? (solo importa; no instala nada)
hay_paquetes_python() {
  local py; py="$(python_motores)"
  [ -n "$py" ] || return 1
  # /usr/bin/python3 sin las herramientas de línea de comandos abre el instalador de Xcode: entonces no se ejecuta.
  if [ "$py" = /usr/bin/python3 ] && ! xcode-select -p >/dev/null 2>&1; then return 1; fi
  "$py" -c "import jsonschema, numpy, cv2" >/dev/null 2>&1
}
# ¿Está YuNet donde lo busca motores/recortar/ejecutar.py? (MCLIPS_YUNET_MODELO si está puesta; si no, <datos>/modelos/,
# donde también vale el 2023mar de instalaciones anteriores: mismos pesos)
hay_yunet() {
  if [ -n "${MCLIPS_YUNET_MODELO:-}" ]; then [ -f "$MCLIPS_YUNET_MODELO" ]
  else [ -f "$DATOS/modelos/$YUNET" ] || [ -f "$DATOS/modelos/face_detection_yunet_2023mar.onnx" ]; fi
}

# Claude Code (el programa `claude` con la sesión de la persona): la app no funciona sin él. Se mira como lo mira la app
# (`claude --version` y `claude auth status --json`; no llama al modelo ni gasta nada). Si falta, la instalación normal
# ofrece ponerlo con el instalador oficial de Anthropic (LINEA_CLAUDE); entrar con la cuenta lo hace siempre la persona.
GUIA_CLAUDE="https://docs.claude.com/en/docs/claude-code/setup"
URL_CLAUDE="https://claude.ai/install.sh"
LINEA_CLAUDE="curl -fsSL $URL_CLAUDE | bash"
# claude_code <marca si falta>: escribe una línea con lo que hay. Devuelve 0 si está y tiene sesión; 1 si no.
claude_code() {
  local mal="$1" version=""
  if ! command -v claude >/dev/null 2>&1; then
    echo "  $mal falta Claude Code (la app lo necesita: trabaja con tu cuenta de Claude) → ejecuta mac/instalar.sh y acepta instalarlo, o pega en Terminal: $LINEA_CLAUDE (guía: $GUIA_CLAUDE); después entra con: claude auth login"
    return 1
  fi
  version="$(claude --version 2>/dev/null | grep -oE '[0-9]+\.[0-9]+\.[0-9]+' | head -n 1)"
  if claude auth status --json 2>/dev/null | grep -qE '"loggedIn": *true'; then
    echo "  ✓ Claude Code${version:+ $version} (con tu sesión)"
    return 0
  fi
  echo "  $mal Claude Code${version:+ $version} está instalado pero sin sesión → abre Terminal y entra con tu cuenta: claude auth login"
  return 1
}

# Homebrew: no se instala desde aquí (su instalador pide la contraseña del Mac). Se busca en el PATH y, si no, donde lo
# deja su instalador (/opt/homebrew en Mac con chip de Apple, /usr/local en Intel), aunque aún no esté en el PATH.
URL_BREW="https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh"
LINEA_BREW='/bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"'
PREFIJOS_BREW=(${=${MCLIPS_PREFIJOS_BREW:-/opt/homebrew /usr/local}})
# buscar_brew: deja en BREW_BIN la ruta de brew (y pone su carpeta en el PATH); devuelve 1 si no está.
buscar_brew() {
  local p
  BREW_BIN="$(command -v brew 2>/dev/null)"
  [ -n "$BREW_BIN" ] && [ -x "$BREW_BIN" ] && return 0
  for p in "${PREFIJOS_BREW[@]}"; do
    if [ -x "$p/bin/brew" ]; then BREW_BIN="$p/bin/brew"; export PATH="$p/bin:$PATH"; return 0; fi
  done
  BREW_BIN=""; return 1
}
# explicar_homebrew: cómo instalarlo, con la línea oficial para pegar en Terminal.
explicar_homebrew() {
  echo "    Homebrew instala los programas que usa Maestria Clips. Se instala pegando esta línea en Terminal y pulsando Intro:"
  echo
  echo "      $LINEA_BREW"
  echo
  echo "    Te pedirá la contraseña de tu Mac (al escribirla no se ve nada: es normal) y tarda unos minutos."
  echo "    Cuando termine, vuelve a abrir «Instalar Maestria Clips.command» (o ejecuta mac/instalar.sh)."
}

# comprobar_faltas: dice qué hay y qué falta, y cómo instalarlo. No instala, no descarga, no crea nada. Devuelve 1 si falta algo.
comprobar_faltas() {
  local faltan=0
  echo "Comprobación (solo mira; no instala nada):"
  if buscar_brew; then echo "  ✓ Homebrew"
  else echo "  ✗ falta Homebrew → pega en Terminal: $LINEA_BREW (te pedirá la contraseña del Mac)"; faltan=1; fi
  if command -v ffmpeg >/dev/null 2>&1; then echo "  ✓ ffmpeg"; else echo "  ✗ falta ffmpeg → instálalo con: brew install ffmpeg"; faltan=1; fi
  if command -v yt-dlp >/dev/null 2>&1; then echo "  ✓ yt-dlp"; else echo "  ✗ falta yt-dlp (descarga los vídeos por enlace) → instálalo con: brew install yt-dlp"; faltan=1; fi
  if command -v npx >/dev/null 2>&1; then
    if hay_hyperframes; then echo "  ✓ HyperFrames $HYPERFRAMES_VERSION (caché de npx)"
    else echo "  ✗ falta HyperFrames $HYPERFRAMES_VERSION en la caché de npx (títulos y edición; la app lo usa sin red, así que hay que bajarlo antes) → ejecuta «Instalar Maestria Clips.command» y acepta la descarga, o en Terminal: npx --yes hyperframes@$HYPERFRAMES_VERSION --version"; faltan=1; fi
  else
    echo "  ✗ falta npx (viene con Node) → instálalo con: brew install node"; faltan=1
  fi
  if hay_chromium; then echo "  ✓ Chromium de HyperFrames ($CACHE_HYPERFRAMES/chrome)"
  else echo "  ✗ falta el Chromium de HyperFrames en $CACHE_HYPERFRAMES/chrome (unos 210 MB; hace falta aunque tengas Google Chrome) → ejecuta «Instalar Maestria Clips.command» y acepta prepararlo, o en Terminal: npx --yes hyperframes@$HYPERFRAMES_VERSION browser ensure"; faltan=1; fi
  if command -v whisper-cli >/dev/null 2>&1; then echo "  ✓ whisper-cli"; else echo "  ✗ falta whisper-cli (transcripción) → instálalo con: brew install whisper-cpp"; faltan=1; fi
  if hay_modelo_whisper; then echo "  ✓ modelo de Whisper"
  else echo "  ✗ falta el modelo de Whisper en $DATOS/modelos/ (o MCLIPS_WHISPER_MODELO) → ejecuta mac/instalar.sh sin opciones y acepta la descarga, o copia un ggml-*.bin ahí"; faltan=1; fi
  if hay_paquetes_python; then echo "  ✓ paquetes de Python de los motores ($(nombre_python_motores))"
  else echo "  ✗ falta el entorno de Python de los motores ($VENV con motores/requirements.txt) → ejecuta mac/instalar.sh sin opciones y acepta la instalación"; faltan=1; fi
  if hay_yunet; then echo "  ✓ detector de caras YuNet"
  else echo "  ✗ falta el detector de caras YuNet en $DATOS/modelos/$YUNET (o MCLIPS_YUNET_MODELO; sin él el recorte vertical solo centra) → ejecuta mac/instalar.sh sin opciones y acepta la descarga"; faltan=1; fi
  claude_code "✗" || faltan=1
  return $faltan
}

if (( COMPROBAR )); then
  echo "Maestria Clips · comprobación (Mac)"
  echo "Carpeta: $RAIZ"
  comprobar_faltas && { echo; echo "Todo está en su sitio."; exit 0; }
  echo; echo "Falta algo (arriba, con cómo instalarlo). No se ha instalado ni descargado nada."
  exit 1
fi

# hacer: ejecuta, o en simulación solo enseña el comando
# C7-2: los modelos se bajan a «<destino>.descargando» y solo pasan a su nombre si están enteros (y con su SHA-256):
# una descarga cortada ya no se da por buena. Lo que no coincide se queda en .descargando (la siguiente lo sobrescribe).
colocar_descarga() {
  local destino="$1" sha="${2:-}" temporal="$1.descargando"
  if [ -n "$sha" ] && [ "$(shasum -a 256 "$temporal" | cut -d' ' -f1)" != "$sha" ]; then
    echo "    ! la descarga de $(basename "$destino") no coincide con su SHA-256: no se usa"; return 1
  fi
  mv "$temporal" "$destino"
}
hacer() {
  if (( SIMULAR )); then echo "    [simulación] haría: $*"; else "$@"; fi
}
# hacer_en: igual, dentro de una carpeta
hacer_en() {
  local dir="$1"; shift
  if (( SIMULAR )); then echo "    [simulación] haría en $dir: $*"; else (cd "$dir" && "$@"); fi
}
# preguntar: sí/no antes de instalar o descargar. Sin respuesta (o sin terminal) es «no». Con --sin-preguntas, «no».
preguntar() {
  if (( SIMULAR )); then echo "  → preguntaría: ¿instalo $1?"; return 0; fi
  if (( SIN_PREGUNTAS )); then echo "    (sin preguntas: no se instala $1)"; return 1; fi
  local r=""
  read -r "r?  → ¿Instalo $1? (s/n) " || return 1
  [[ "$r" == [sS]* ]]
}
# preguntar_si: igual, pero con «sí» por defecto (basta con pulsar Intro). Sin nadie que responda o con
# --sin-preguntas sigue siendo «no». La pregunta se escribe con printf para que se vea siempre.
preguntar_si() {
  if (( SIMULAR )); then echo "  → preguntaría: ¿instalo $1? (sí por defecto)"; return 0; fi
  if (( SIN_PREGUNTAS )); then echo "    (sin preguntas: no se instala $1)"; return 1; fi
  local r=""
  printf '  → ¿Instalo %s? Pulsa Intro para sí, o escribe n y pulsa Intro para no. (S/n) ' "$1"
  read -r r || { echo; return 1; }
  [[ -z "$r" || "$r" == [sS]* ]]
}
# preguntar_abrir "<pregunta>": sí/no con «sí» por defecto y la pregunta tal cual. Sin nadie que responda o con
# --sin-preguntas es «no». En simulación no se pregunta (quien llama dice lo que preguntaría).
preguntar_abrir() {
  if (( SIN_PREGUNTAS )); then return 1; fi
  local r=""
  printf '  → %s Pulsa Intro para sí, o escribe n y pulsa Intro para no. (S/n) ' "$1"
  read -r r || { echo; return 1; }
  [[ -z "$r" || "$r" == [sS]* ]]
}
# instalar_claude: el instalador oficial de Claude Code (no pide contraseña; lo deja en ~/.local/bin). Devuelve 1 si falla.
instalar_claude() {
  if (( SIMULAR )); then echo "    [simulación] haría: $LINEA_CLAUDE"; return 0; fi
  setopt local_options pipefail
  if ! curl -fsSL "$URL_CLAUDE" | bash; then
    echo "    ! No se pudo instalar Claude Code (¿hay conexión a internet?). Prueba más tarde o pega en Terminal: $LINEA_CLAUDE"
    return 1
  fi
  export PATH="$HOME/.local/bin:$PATH"; rehash
  if ! command -v claude >/dev/null 2>&1; then
    echo "    ! No se pudo instalar Claude Code: el instalador terminó, pero no encuentro el programa claude. Cierra esta ventana, abre otra y vuelve a ejecutar el instalador."
    return 1
  fi
}

echo "Maestria Clips · instalación (Mac)"
(( SIMULAR )) && echo "SIMULACIÓN: no se instala, no se descarga y no se cambia nada."
echo "Carpeta: $RAIZ"
[ "$(uname)" = "Darwin" ] || { echo "Este instalador es para Mac."; exit 1; }

FALTAN=0

# 1. Homebrew. Si falta, se pregunta y se lanza su instalador oficial en esta misma ventana (pide la contraseña del Mac:
#    la escribe la persona y nunca pasa por este script). Si dice que no (o no hay nadie que responda), se deja la línea
#    oficial en el portapapeles y se sale con 3: «Instalar Maestria Clips.command» abre otra ventana para pegarla.
if ! buscar_brew && ! (( SIMULAR )) && preguntar_abrir "¿Instalo Homebrew ahora? Te pedirá la contraseña de tu Mac (no se ve al escribirla; es normal)."; then
  if /bin/bash -c "$(curl -fsSL "$URL_BREW")"; then rehash; else echo "    ! El instalador de Homebrew no terminó bien."; fi
fi
if buscar_brew; then
  echo "  ✓ Homebrew"
  BREW="$("$BREW_BIN" --prefix 2>/dev/null)"
  [ -n "$BREW" ] && export PATH="$BREW/bin:$PATH"
else
  BREW=""
  echo "  ! Falta Homebrew."
  explicar_homebrew
  if (( SIMULAR )); then
    echo "  → preguntaría: ¿instalo Homebrew aquí mismo? (sí por defecto; pide la contraseña del Mac)"
    echo "    [simulación] copiaría la línea al portapapeles"
  else
    if command -v pbcopy >/dev/null 2>&1 && print -rn -- "$LINEA_BREW" | pbcopy; then
      echo "    Ya está copiada: en Terminal, pégala con Cmd+V y pulsa Intro."
    else
      echo "    Cópiala de aquí arriba, pégala en Terminal con Cmd+V y pulsa Intro."
    fi
    exit 3
  fi
fi

# 2. Programas: «comando que se busca» y «fórmula de Homebrew»
for par in "ffmpeg ffmpeg" "node node" "whisper-cli whisper-cpp" "yt-dlp yt-dlp" "exiftool exiftool"; do
  cmd="${par%% *}"; formula="${par##* }"
  if command -v "$cmd" >/dev/null 2>&1; then
    echo "  ✓ $cmd"
  else
    echo "  · falta $cmd"
    preguntar "$formula" && hacer brew install "$formula" || { echo "    (no instalado)"; FALTAN=1; }
  fi
done

# Python: python3.14 (con el que se probaron los paquetes) o el de Homebrew. El del sistema puede abrir el instalador
# de Xcode: no se ejecuta.
PY314="$(command -v python3.14 2>/dev/null)"
[ -z "$PY314" ] && [ -n "$BREW" ] && [ -x "$BREW/bin/python3.14" ] && PY314="$BREW/bin/python3.14"
if [ -n "$PY314" ]; then
  echo "  ✓ python3.14"
elif [ -n "$BREW" ] && [ -x "$BREW/bin/python3" ]; then
  echo "  ✓ python3 (Homebrew)"
else
  echo "  · falta python3 de Homebrew"
  preguntar "python" && hacer brew install python || { echo "    (no instalado)"; FALTAN=1; }
fi

# Paquetes de Python de los motores, en .venv/ (la app los usa con MCLIPS_PYTHON, que pone mac/lanzar.sh)
if hay_paquetes_python; then
  echo "  ✓ paquetes de Python de los motores ($(nombre_python_motores))"
else
  echo "  · faltan los paquetes de Python de los motores (se instalan en .venv/, dentro de la carpeta de la app)"
  # .venv se crea con un Python concreto: python3.14 si está; si no, el python3 de Homebrew; si no, el python3 que haya.
  # (requirements.txt va con ~= mayor.menor: con otro Python, p. ej. 3.15, pip busca versiones con ruedas para él.)
  if [ -n "$PY314" ]; then PY_BASE="$PY314"
  elif [ -n "$BREW" ] && [ -x "$BREW/bin/python3" ]; then PY_BASE="$BREW/bin/python3"
  else PY_BASE="$(command -v python3 2>/dev/null)"; fi
  if [ -z "$PY_BASE" ] && ! (( SIMULAR )); then
    echo "    (no instalados: primero hace falta python3)"; FALTAN=1
  else
    PY_BASE="${PY_BASE:-python3}"
    if ! [ -x "$PY_VENV" ]; then
      if [[ "${PY_BASE:t}" == python3.<-> ]]; then echo "    (el entorno se crea con Python ${PY_BASE:t:s/python/}: $PY_BASE)"
      else echo "    (el entorno se crea con $PY_BASE)"; fi
    fi
    preguntar "los paquetes de Python de los motores (en .venv/)" && { [ -x "$PY_VENV" ] || hacer "$PY_BASE" -m venv "$VENV"; } && hacer "$PY_VENV" -m pip install -r "$REQUISITOS" || { echo "    (no instalados)"; FALTAN=1; }
  fi
fi

# Versión de Node
if command -v node >/dev/null 2>&1; then
  v="$(node --version 2>/dev/null | sed 's/^v//')"
  if [ "$(printf '%s\n%s\n' "$NODE_MINIMO" "$v" | sort -V | head -1)" = "$NODE_MINIMO" ]; then
    echo "  ✓ Node $v"
  else
    echo "  ! Node $v es antiguo: hace falta $NODE_MINIMO o más (brew upgrade node)"; FALTAN=1
  fi
fi

# Claude Code: si falta, se ofrece instalarlo con el instalador oficial (sí por defecto). Después se mira como siempre:
# si no hay sesión, se ofrece abrir `claude auth login` (más abajo): entra la persona, nunca este script.
if ! command -v claude >/dev/null 2>&1; then
  echo "  · falta Claude Code (la app lo necesita: trabaja con tu cuenta de Claude). Se instala con el instalador oficial de Anthropic: $LINEA_CLAUDE"
  if preguntar_si "Claude Code" && instalar_claude; then
    (( SIMULAR )) || echo "  ✓ Claude Code instalado. Falta entrar con tu cuenta: en Terminal, escribe claude auth login y pulsa Intro."
  else
    echo "    (Claude Code no instalado) Cuando quieras, pega en Terminal: $LINEA_CLAUDE y después escribe: claude auth login"
  fi
fi
# C · Si Claude Code está pero sin sesión, se ofrece abrir el inicio de sesión: se abre el navegador y entra la persona
# con su cuenta. Este script no ve ni guarda nada de esa sesión.
if ! claude_code "!"; then
  if command -v claude >/dev/null 2>&1; then
    echo "  · Para entrar se abre el navegador y entras tú con tu cuenta de Claude (este instalador no ve ni guarda nada)."
    if (( SIMULAR )); then
      echo "  → preguntaría: ¿abro el inicio de sesión de Claude? (sí por defecto)"; FALTAN=1
    elif preguntar_abrir "¿Abro el inicio de sesión de Claude?"; then
      claude auth login || echo "    ! No se pudo abrir el inicio de sesión. Cuando quieras, escribe en Terminal: claude auth login"
      claude_code "!" || FALTAN=1
    else
      FALTAN=1
    fi
  else
    FALTAN=1
  fi
fi

# 3. Carpeta de datos (solo se crea si no existe; nunca se vacía)
if [ -d "$DATOS" ]; then echo "  ✓ $DATOS (se conserva tal cual)"; else echo "  · crear la carpeta de datos"; hacer mkdir -p "$DATOS"; fi

# 4. Modelo de Whisper en <datos>/modelos/ (el motor lo busca ahí). Si MCLIPS_WHISPER_MODELO ya apunta a un
#    modelo que existe (ruta completa, la que usa el motor), no se descarga otro.
if [ -n "${MCLIPS_WHISPER_MODELO:-}" ] && [ -f "$MCLIPS_WHISPER_MODELO" ]; then
  echo "  ✓ modelo de Whisper en MCLIPS_WHISPER_MODELO"
elif modelo_entero "$DATOS/modelos/$MODELO"; then
  echo "  ✓ modelo de Whisper $MODELO"
else
  if [ -f "$DATOS/modelos/$MODELO" ]; then echo "  · el modelo de Whisper $MODELO está incompleto (descarga cortada): se vuelve a bajar"
  else echo "  · falta el modelo de Whisper $MODELO (se descarga de Hugging Face)"; fi
  preguntar "el modelo $MODELO" && hacer curl -L --fail --create-dirs --remove-on-error -o "$DATOS/modelos/$MODELO.descargando" "$URL_MODELO" && hacer colocar_descarga "$DATOS/modelos/$MODELO" "$SHA_MODELO" || { echo "    (no descargado)"; FALTAN=1; }
fi

# 4a. Detector de caras YuNet (motores/recortar). Sin él, el recorte vertical solo centra el plano.
if hay_yunet; then
  echo "  ✓ detector de caras YuNet"
elif [ -n "${MCLIPS_YUNET_MODELO:-}" ]; then
  echo "  ! MCLIPS_YUNET_MODELO apunta a un archivo que no existe: $MCLIPS_YUNET_MODELO (quita la variable o corrige la ruta)"; FALTAN=1
else
  echo "  · falta el detector de caras YuNet (se descarga de OpenCV Zoo, ~230 KB)"
  preguntar "el detector de caras YuNet" && hacer curl -L --fail --create-dirs --remove-on-error -o "$DATOS/modelos/$YUNET.descargando" "$URL_YUNET" && hacer colocar_descarga "$DATOS/modelos/$YUNET" "$SHA_YUNET" || { echo "    (no descargado)"; FALTAN=1; }
fi

# 4b. HyperFrames y su Chromium. Los motores lanzan HyperFrames SIN red (npm_config_offline, regla 2 de motores.md):
# si no está ya en la caché de npx, los títulos fallan (ENOTCACHED). Por eso se baja aquí, preguntando antes (F10).
HF_SIN_TELEMETRIA=(env HYPERFRAMES_NO_TELEMETRY=1 DO_NOT_TRACK=1 HYPERFRAMES_NO_UPDATE_CHECK=1)
if hay_hyperframes; then
  echo "  ✓ HyperFrames $HYPERFRAMES_VERSION (caché de npx)"
else
  echo "  · falta HyperFrames $HYPERFRAMES_VERSION (títulos y edición de los vídeos; se baja de npm)"
  preguntar "HyperFrames $HYPERFRAMES_VERSION" && hacer $HF_SIN_TELEMETRIA npx --yes hyperframes@$HYPERFRAMES_VERSION --version || { echo "    (no descargado)"; FALTAN=1; }
fi
if hay_chromium; then
  echo "  ✓ Chromium de HyperFrames"
else
  echo "  · falta el navegador de HyperFrames ($CACHE_HYPERFRAMES/chrome, unos 210 MB; lo necesita aunque tengas Google Chrome)"
  preguntar "el navegador de HyperFrames" && hacer $HF_SIN_TELEMETRIA npx --yes hyperframes@$HYPERFRAMES_VERSION browser ensure || { echo "    (no preparado)"; FALTAN=1; }
fi

# 5. Dependencias de la app y del CLI (paquetes de npm: también se pregunta)
for dir in app cli; do
  if [ -f "$RAIZ/$dir/package.json" ]; then
    echo "  · dependencias de $dir/"
    preguntar "las dependencias de $dir/ (npm)" && hacer_en "$RAIZ/$dir" npm install --no-fund --no-audit || { echo "    (no instaladas)"; FALTAN=1; }
  fi
done

echo
if (( SIMULAR )); then
  echo "Fin de la simulación. No se ha cambiado nada."
elif (( FALTAN )); then
  echo "Instalación incompleta: falta algo de lo de arriba. Vuelve a ejecutar mac/instalar.sh cuando quieras."
  exit 1
else
  echo "Listo."
fi
