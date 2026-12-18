"""Página de HyperFrames con las tarjetas «estilo YouTube» de los fijados (maqueta v2, `V.fijados` y `.fij`).

Una sola composición de N segundos: el frame va de fondo todo el rato y cada frase es un clip de 1 s. Renderizada a
1 fotograma por segundo, el fotograma i+1 es la tarjeta de la frase i. Sin red: GSAP en línea (comun/vendor) y la
fuente Inter con @font-face desde assets/fonts (fuentes/LEEME.md).
"""
from __future__ import annotations

import html
from typing import Callable

ANCHO = 1080
ALTO = 1350
MARGEN = 40
FRAME_ALTO = round((ANCHO - 2 * MARGEN) * 9 / 16)   # 16:9, como una miniatura de YouTube
FRAME_ARRIBA = 232                                   # el bloque (frame + 3 líneas + canal) queda centrado
FUENTE = "FijadoInter"


def html_tarjetas(frases: list[str], canal: str, meta_de: Callable[[int], str], gsap: str = "",
                  frame: str = "assets/frame.jpg") -> str:
    """La página completa. `meta_de(i)` da la línea «<canal>[ · N visualizaciones][ · hace N días]» de la frase i."""
    del canal  # va dentro de meta_de; se recibe para dejar claro de quién es la tarjeta
    textos = "".join(
        f'<div id="c{i}" class="clip carta" data-start="{i}" data-duration="1" data-track-index="1">'
        f'<div class="ti">{html.escape(f)}</div><div class="ca">{html.escape(meta_de(i))}</div></div>'
        for i, f in enumerate(frases))
    n = len(frases)
    return f"""<!doctype html>
<html lang="es"><head><meta charset="UTF-8"/><meta name="viewport" content="width={ANCHO}, height={ALTO}"/>
<script>{gsap}</script>
<style>
@font-face{{font-family:'{FUENTE}';src:url('assets/fonts/Inter-400.woff2') format('woff2');font-weight:400}}
@font-face{{font-family:'{FUENTE}';src:url('assets/fonts/Inter-700.woff2') format('woff2');font-weight:700}}
*{{margin:0;padding:0;box-sizing:border-box}}
html,body{{width:{ANCHO}px;height:{ALTO}px;overflow:hidden;background:#0f0f0f}}
#root{{position:relative;width:{ANCHO}px;height:{ALTO}px;background:#0f0f0f;font-family:'{FUENTE}',sans-serif}}
#fr{{position:absolute;left:{MARGEN}px;top:{FRAME_ARRIBA}px;width:{ANCHO - 2 * MARGEN}px;height:{FRAME_ALTO}px;
object-fit:cover;border-radius:24px}}
.carta{{position:absolute;left:{MARGEN}px;right:{MARGEN}px;top:{FRAME_ARRIBA + FRAME_ALTO + 36}px}}
.ti{{color:#fff;font-weight:700;font-size:60px;line-height:1.25;display:-webkit-box;-webkit-line-clamp:3;
-webkit-box-orient:vertical;overflow:hidden;overflow-wrap:anywhere}}
.ca{{color:#aaa;font-weight:400;font-size:38px;margin-top:16px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}}
</style></head>
<body><div id="root" data-composition-id="main" data-start="0" data-duration="{n}" data-width="{ANCHO}" data-height="{ALTO}">
<img id="fr" class="clip" src="{html.escape(frame)}" alt="" data-start="0" data-duration="{n}" data-track-index="0"/>
{textos}</div>
<script>window.__timelines=window.__timelines||{{}};const tl=gsap.timeline({{paused:true}});tl.set("#root",{{opacity:1}},0);window.__timelines["main"]=tl;</script>
</body></html>
"""
