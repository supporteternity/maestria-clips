"""Carrusel gratis con la plantilla de la marca (B3, sin Codex): un PNG de 1080×1350 por slide de la ficha.

Color (`azul` del kit de marca), letra del repo (motores/comun/letras, OFL; nunca de internet: regla 2) y logo de Mi
marca. Solo Pillow y la biblioteca estándar. Si un texto no cabe en su caja ni con la letra más pequeña, se corta con
«…» y se devuelve un aviso por slide.

Idea (reescrita, no copiada) de owainlewis/vertica `app/slide-overflow.ts` y social-media-skills/instagram-carousel-skill
`scripts/render_carousel.py`, ambos con licencia MIT; de esta última se deja fuera su respaldo que baja letras de la red.
"""
from __future__ import annotations

import re
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

from comun import letras

W, H = 1080, 1350
MARGEN = 90
CAJA = (MARGEN, 200, W - MARGEN, 1150)     # x0, y0, x1, y1 del texto (arriba el logo, abajo el pie)
PIE_Y = 1235
AZUL = "#1A79FB"
TINTA, BLANCO = (17, 17, 17), (255, 255, 255)
HEX = re.compile(r"^#[0-9A-Fa-f]{6}$")


def ruta_letra(familia: str, peso: int) -> Path:
    """El woff2 latin del repo (KeyError si la familia no está). shortcut: solo el subset latin; latin-ext saldría como
    cuadros (ő, ł…), pasar a una letra por subset si hace falta."""
    return letras.CARPETA / letras._FAMILIAS[familia]["slug"] / f"{letras.peso_cercano(familia, peso)}-latin.woff2"


def _color(valor: object) -> tuple[int, int, int]:
    v = valor if isinstance(valor, str) and HEX.match(valor) else AZUL
    return tuple(int(v[i:i + 2], 16) for i in (1, 3, 5))


def _claro(c: tuple[int, int, int]) -> bool:
    return 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2] > 160


def _trozos(palabra: str, letra: ImageFont.FreeTypeFont, ancho: int) -> list[str]:
    """Una palabra más ancha que la caja (una URL) se parte por caracteres en trozos que quepan."""
    if letra.getlength(palabra) <= ancho:
        return [palabra]
    out, trozo = [], ""
    for c in palabra:
        if trozo and letra.getlength(trozo + c) > ancho:
            out.append(trozo)
            trozo = c
        else:
            trozo += c
    return out + [trozo]


def _lineas(texto: str, letra: ImageFont.FreeTypeFont, ancho: int) -> list[str]:
    out: list[str] = []
    for parrafo in texto.split("\n"):
        linea = ""
        for palabra in (t for p in parrafo.split() for t in _trozos(p, letra, ancho)):
            prueba = f"{linea} {palabra}".strip()
            if linea and letra.getlength(prueba) > ancho:
                out.append(linea)
                linea = palabra
            else:
                linea = prueba
        out.append(linea)
    return out


def _encajar(bloques: list[tuple[str, int, float]], familia: str, ancho: int, alto: int):
    """[(texto, peso, escala)] → (líneas [(texto, letra)], desborda). Baja el tamaño hasta que quepa (mínimo 36 px)."""
    for tam in range(104, 35, -4):
        lineas = []
        for texto, peso, escala in bloques:
            letra = ImageFont.truetype(str(ruta_letra(familia, peso)), int(tam * escala))
            lineas += [(l, letra) for l in _lineas(texto, letra, ancho)] + [("", letra)]
        lineas = lineas[:-1]
        if sum(int(l.size * 1.22) for _, l in lineas) <= alto and all(l.getlength(t) <= ancho for t, l in lineas):
            return lineas, False
    # no cabe ni con la mínima: se corta y se avisa
    cabe, usado = [], 0
    for t, l in lineas:
        if usado + int(l.size * 1.22) > alto:
            break
        cabe.append((t, l))
        usado += int(l.size * 1.22)
    if cabe:
        t, l = cabe[-1]
        cabe[-1] = (t.rstrip() + "…", l)
    return cabe, True


def _bloques(s: dict, portada: bool) -> list[tuple[str, int, float]]:
    titular = " ".join(x for x in (s.get("titular"), s.get("azul")) if x)
    cuerpo = " ".join(x for x in (s.get("texto"), s.get("debajo")) if x)
    if portada and not titular:
        titular, cuerpo = cuerpo, ""
    return [b for b in ((titular, 900, 1.0), (cuerpo, 400, 0.6)) if b[0].strip()] or [(" ", 400, 0.6)]


def renderizar(slides: list[dict], marca: dict, salida: Path, familia: str = "Inter",
               logo: Path | None = None) -> list[str]:
    """Escribe salida/<n>.png y salida/_sin_pie/<n>.png (de ahí parte «corregir» del kit) por slide. Devuelve los avisos
    de texto que no cabe."""
    (salida / "_sin_pie").mkdir(parents=True, exist_ok=True)
    acento = _color(marca.get("azul"))
    pie = ImageFont.truetype(str(ruta_letra(familia, 700)), 30)
    marca_logo = None
    if logo:
        with Image.open(logo) as im:
            marca_logo = im.convert("RGBA")
            marca_logo.thumbnail((260, 90))
    avisos = []
    total = len(slides)
    for n, s in enumerate(slides, 1):
        portada = n == 1
        fondo = acento if portada else BLANCO
        tinta = (TINTA if _claro(acento) else BLANCO) if portada else TINTA
        im = Image.new("RGB", (W, H), fondo)
        d = ImageDraw.Draw(im)
        x0, y0, x1, y1 = CAJA
        lineas, desborda = _encajar(_bloques(s, portada), familia, x1 - x0, y1 - y0)
        if desborda:
            avisos.append(f"slide {n}: el texto no cabe en la caja; se ha cortado. Acórtalo.")
        alto = sum(int(l.size * 1.22) for _, l in lineas)
        y = y0 + max(0, (y1 - y0 - alto) // 2)
        if not portada:
            d.rectangle((x0 - 40, y, x0 - 28, y + alto), fill=acento)
        for t, l in lineas:
            d.text((x0, y), t, font=l, fill=tinta)
            y += int(l.size * 1.22)
        gris = tinta if portada else (110, 110, 110)
        d.text((x0, PIE_Y), str(marca.get("handle") or ""), font=pie, fill=gris)
        contador = f"{n}/{total}"
        d.text((x1 - pie.getlength(contador), PIE_Y), contador, font=pie, fill=gris)
        if marca_logo:
            im.paste(marca_logo, (x1 - marca_logo.width, 70), marca_logo)
        im.save(salida / "_sin_pie" / f"{n}.png")
        im.save(salida / f"{n}.png")
    return avisos
