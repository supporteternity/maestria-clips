"""PNG del título dibujado con HyperFrames (decisión P3: no se usa Pillow; ffmpeg de este equipo no tiene drawtext).

`dibujar(texto, ancho, carpeta, destino)` pinta el texto en una página transparente, la renderiza como secuencia de PNG
(RGBA), se queda con un fotograma y lo recorta al texto con ffmpeg. HyperFrames va sin red (npm_config_offline): si no
está en la caché de npx o no tiene su Chromium, falla con un error claro en vez de descargar.
MCLIPS_HYPERFRAMES sustituye al comando (para las pruebas o para un HyperFrames instalado).
"""
from __future__ import annotations

import html
import os
import re
import shlex
import shutil
import subprocess
import textwrap
from pathlib import Path

from comun import motor

HYPERFRAMES = ["npx", "--yes", "hyperframes@0.10.10"]  # la versión que fija el kit de reelkit
MAX_CARACTERES = 120
RELLENO = 16          # píxeles transparentes que se dejan alrededor del texto (sombra)
TIEMPO_MAX_S = 180
GSAP = Path(__file__).resolve().parent / "vendor" / "gsap.min.js"  # regla 2: sin CDN

# Decisión 3.6 (diseño 2026-12-16-ganchos-que-aprenden §5): aspecto «Classic» de Instagram, con las medidas de MaesTrials
# (referencias/maestrials/fase3/variar.py, dibujar_gancho). La fuente va en el repo (OFL): el render no abre red.
ASPECTOS = ("maestria", "classic")
FUENTE_CLASSIC = Path(__file__).resolve().parent / "fuentes" / "InstrumentSans.ttf"
LETRAS_POR_LINEA = 22
LINEAS_CLASSIC = 2
MAX_CLASSIC = LETRAS_POR_LINEA * LINEAS_CLASSIC
ANCHO_DEL_DIBUJO = 0.80   # la página del título es el 80 % del ancho del vídeo (versiones: ANCHO_MAX_TITULO)
TAM_LETRA_CLASSIC = 0.075  # letra = 7,5 % del ancho del VÍDEO; baja si la línea más larga no cabe
ALTO_LINEA, MARGEN_CAJA, RADIO_CAJA = 1.45, 0.42, 0.32  # en veces el tamaño de letra


def gsap_en_linea() -> str:
    """El código de GSAP para meterlo en línea en la página (sin red)."""
    return GSAP.read_text(encoding="utf-8")


def comando() -> list[str]:
    propio = os.environ.get("MCLIPS_HYPERFRAMES")
    # F10 · Windows: las rutas llevan «\\» (shlex en modo POSIX las rompería) y npx es npx.cmd (motor.ejecutable).
    windows = motor.es_windows()
    partes = shlex.split(propio, posix=not windows) if propio else list(HYPERFRAMES)
    if windows:
        partes = [p[1:-1] if len(p) >= 2 and p[0] == p[-1] == '"' else p for p in partes]
    return [motor.ejecutable(partes[0]), *partes[1:]] if partes else partes


def partir_gancho(gancho: str) -> list[str] | None:
    """El gancho en 1 o 2 líneas de hasta 22 letras lo más parecidas posible en largo (MaesTrials); None si no cabe."""
    texto = re.sub(r"\s+", " ", gancho or "").strip()
    if not texto:
        return None
    minimo = max(1, -(-len(texto) // LINEAS_CLASSIC))
    for ancho in range(minimo, LETRAS_POR_LINEA + 1):
        lineas = textwrap.wrap(texto, ancho, break_long_words=False)
        if 0 < len(lineas) <= LINEAS_CLASSIC and all(len(l) <= LETRAS_POR_LINEA for l in lineas):
            return lineas
    return None


def _html_classic(lineas: list[str], ancho: int) -> str:
    """Cajas negras redondeadas unidas (sin muesca en la junta), texto blanco en MAYÚSCULAS a la izquierda. El tamaño de
    letra baja al cargar (síncrono, antes de crear la línea de tiempo) hasta que la línea más larga cabe en la página; los
    radios de cada esquina se ponen igual que MaesTrials: en la junta, recta hasta el ancho de la caja más estrecha."""
    tam = round(ancho / ANCHO_DEL_DIBUJO * TAM_LETRA_CLASSIC)
    filas = "".join(f'<div class="l">{html.escape(l.upper())}</div>' for l in lineas)
    return f"""<!doctype html>
<html lang="es"><head><meta charset="UTF-8"/><meta name="viewport" content="width={ancho}, height={ancho}"/>
<script>{gsap_en_linea()}</script>
<style>@font-face{{font-family:"InstrumentSans";src:url("assets/fonts/InstrumentSans.ttf") format("truetype");font-weight:400 700}}
*{{margin:0;padding:0;box-sizing:border-box}}
html,body{{width:{ancho}px;height:{ancho}px;overflow:hidden;background:transparent}}
#root{{position:relative;width:{ancho}px;height:{ancho}px;display:flex;align-items:center;justify-content:flex-start}}
#t{{display:flex;flex-direction:column;align-items:flex-start;text-align:left;font-family:"InstrumentSans",sans-serif;
font-weight:700;font-size:{tam}px;color:#fff}}
.l{{background:#000;white-space:nowrap;height:{ALTO_LINEA}em;line-height:{ALTO_LINEA}em;padding:0 {MARGEN_CAJA}em;
border-radius:{RADIO_CAJA}em}}</style></head>
<body><div id="root" data-composition-id="main" data-start="0" data-duration="0.5" data-width="{ancho}" data-height="{ancho}">
<div id="t" class="clip" data-start="0" data-duration="0.5" data-track-index="0">{filas}</div></div>
<script>(function(){{const t=document.getElementById("t");const ls=[...t.querySelectorAll(".l")];let tam={tam};
while(tam>12&&Math.max(...ls.map(l=>l.getBoundingClientRect().width))>{ancho}-2){{tam-=2;t.style.fontSize=tam+"px";}}
const an=ls.map(l=>l.getBoundingClientRect().width);const r=Math.round(tam*{RADIO_CAJA})+"px";
ls.forEach((l,i)=>{{const arriba=i>0,abajo=i<ls.length-1;
l.style.borderTopLeftRadius=arriba?"0":r;l.style.borderBottomLeftRadius=abajo?"0":r;
l.style.borderTopRightRadius=arriba&&an[i-1]>=an[i]?"0":r;l.style.borderBottomRightRadius=abajo&&an[i+1]>=an[i]?"0":r;}});}})();
window.__timelines=window.__timelines||{{}};const tl=gsap.timeline({{paused:true}});tl.set("#t",{{opacity:1}},0);window.__timelines["main"]=tl;</script></body></html>
"""


def html_titulo(texto: str, ancho: int, aspecto: str = "maestria") -> str:
    limpio = re.sub(r"\s+", " ", texto or "").strip()
    if aspecto not in ASPECTOS:
        raise motor.ErrorMotor("aspecto_invalido", "El aspecto del gancho tiene que ser maestria o classic.",
                               f"aspecto={aspecto!r}")
    if not limpio or len(limpio) > MAX_CARACTERES:
        raise motor.ErrorMotor("titulo_invalido", f"El título debe tener entre 1 y {MAX_CARACTERES} caracteres.",
                               f"longitud={len(limpio)}")
    if aspecto == "classic":
        lineas = partir_gancho(limpio)
        if lineas is None:
            raise motor.ErrorMotor("titulo_invalido", f"Con el aspecto Classic el gancho cabe en {LINEAS_CLASSIC} líneas de "
                                   f"{LETRAS_POR_LINEA} letras ({MAX_CLASSIC} caracteres como mucho).", f"gancho={limpio!r}")
        return _html_classic(lineas, ancho)
    tam = round(ancho * 0.085)
    # Contorno oscuro por detrás de la letra (paint-order): sin él, el blanco se perdía sobre un cielo claro
    # (menor de la auditoría 43 §6); la sombra suave sola se queda en gris claro sobre blanco.
    return f"""<!doctype html>
<html lang="es"><head><meta charset="UTF-8"/><meta name="viewport" content="width={ancho}, height={ancho}"/>
<script>{gsap_en_linea()}</script>
<style>*{{margin:0;padding:0;box-sizing:border-box}}
html,body{{width:{ancho}px;height:{ancho}px;overflow:hidden;background:transparent}}
#root{{position:relative;width:{ancho}px;height:{ancho}px;display:flex;align-items:center;justify-content:center;
text-align:center;font-family:Inter,sans-serif;font-weight:900;font-size:{tam}px;line-height:1.08;color:#fff;
-webkit-text-stroke:{round(tam * 0.12)}px rgba(0,0,0,.88);paint-order:stroke fill;
text-shadow:0 4px 0 rgba(0,0,0,.6),0 0 24px rgba(0,0,0,.5)}}</style></head>
<body><div id="root" data-composition-id="main" data-start="0" data-duration="0.5" data-width="{ancho}" data-height="{ancho}">
<div id="t" class="clip" data-start="0" data-duration="0.5" data-track-index="0" style="padding:0 {round(ancho * 0.03)}px">{html.escape(limpio)}</div></div>
<script>window.__timelines=window.__timelines||{{}};const tl=gsap.timeline({{paused:true}});tl.set("#t",{{opacity:1}},0);window.__timelines["main"]=tl;</script></body></html>
"""


def _caja_del_texto(png: Path) -> tuple[int, int, int, int]:
    """(ancho, alto, x, y) de lo que no es transparente, con cropdetect sobre el canal alfa."""
    proc = subprocess.run(["ffmpeg", "-hide_banner", "-i", str(png), "-vf", "alphaextract,cropdetect=limit=0.02:round=2:reset=1:skip=0",
                           "-frames:v", "3", "-f", "null", "-"], capture_output=True, text=True)
    cajas = re.findall(r"crop=(\d+):(\d+):(\d+):(\d+)", proc.stderr)
    if not cajas:
        raise motor.fallo_externo("titulo_fallido", "No se pudo dibujar el título.",
                                  f"cropdetect sin resultado: {proc.stderr[-800:]}", proc.stderr)
    w, h, x, y = (int(v) for v in cajas[-1])
    return w, h, x, y


def dibujar(texto: str, ancho: int, carpeta: Path, destino: Path, aspecto: str = "maestria") -> Path:
    motor.exigir_programa("ffmpeg")
    ancho = max(200, ancho - ancho % 2)
    proyecto = carpeta / "proyecto"
    if proyecto.exists():
        shutil.rmtree(proyecto)
    proyecto.mkdir(parents=True)
    (proyecto / "index.html").write_text(html_titulo(texto, ancho, aspecto), encoding="utf-8")
    if aspecto == "classic":  # la fuente, copiada dentro del proyecto (assets/fonts): sin red
        (proyecto / "assets" / "fonts").mkdir(parents=True)
        shutil.copyfile(FUENTE_CLASSIC, proyecto / "assets" / "fonts" / FUENTE_CLASSIC.name)
    entorno = motor.entorno_hyperframes()
    try:
        proc = subprocess.run([*comando(), "render", ".", "--format", "png-sequence", "-o", "fotogramas", "--fps", "30",
                               "--quiet"], cwd=proyecto, capture_output=True, text=True, env=entorno, timeout=TIEMPO_MAX_S)
    except (OSError, subprocess.TimeoutExpired) as e:
        raise motor.fallo_externo("titulo_fallido", "No se pudo dibujar el título (HyperFrames no respondió).", str(e), e)
    fotogramas = sorted((proyecto / "fotogramas").glob("*.png")) if (proyecto / "fotogramas").is_dir() else []
    if proc.returncode != 0 or not fotogramas:
        todo = (proc.stderr or "") + (proc.stdout or "")
        raise motor.fallo_externo("titulo_fallido", "No se pudo dibujar el título. Comprueba que HyperFrames está instalado.",
                                  f"hyperframes salió con {proc.returncode}: {todo.strip()[-2500:]}", todo)
    w, h, x, y = _caja_del_texto(fotogramas[0])
    x0, y0 = max(0, x - RELLENO), max(0, y - RELLENO)
    w2, h2 = min(ancho - x0, w + 2 * RELLENO), min(ancho - y0, h + 2 * RELLENO)
    destino.parent.mkdir(parents=True, exist_ok=True)
    motor.correr(["ffmpeg", "-v", "error", "-y", "-i", str(fotogramas[0]), "-vf", f"crop={w2}:{h2}:{x0}:{y0},format=rgba",
                  "-frames:v", "1", str(destino)], "titulo_fallido", "No se pudo recortar el título.")
    return destino
