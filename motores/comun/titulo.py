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
from pathlib import Path

from comun import motor

HYPERFRAMES = ["npx", "--yes", "hyperframes@0.10.10"]  # la versión que fija el kit de reelkit
MAX_CARACTERES = 120
RELLENO = 16          # píxeles transparentes que se dejan alrededor del texto (sombra)
TIEMPO_MAX_S = 180
GSAP = Path(__file__).resolve().parent / "vendor" / "gsap.min.js"  # regla 2: sin CDN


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


def html_titulo(texto: str, ancho: int) -> str:
    limpio = re.sub(r"\s+", " ", texto or "").strip()
    if not limpio or len(limpio) > MAX_CARACTERES:
        raise motor.ErrorMotor("titulo_invalido", f"El título debe tener entre 1 y {MAX_CARACTERES} caracteres.",
                               f"longitud={len(limpio)}")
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


def dibujar(texto: str, ancho: int, carpeta: Path, destino: Path) -> Path:
    motor.exigir_programa("ffmpeg")
    ancho = max(200, ancho - ancho % 2)
    proyecto = carpeta / "proyecto"
    if proyecto.exists():
        shutil.rmtree(proyecto)
    proyecto.mkdir(parents=True)
    (proyecto / "index.html").write_text(html_titulo(texto, ancho), encoding="utf-8")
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
