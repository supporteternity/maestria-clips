"""Letras del render dentro del repo (regla 2: el render no abre red).

Los woff2 latin salen de los de fontsource que HyperFrames 0.10.10 lleva dentro y los latin-ext, de fontsource (bajados
el 19-dic-2026 con el sí del dueño); letras.json dice qué hay.
"""
from __future__ import annotations

import json
from pathlib import Path
from typing import Callable

CARPETA = Path(__file__).resolve().parent
_INDICE = json.loads((CARPETA / "letras.json").read_text(encoding="utf-8"))
_RANGOS: dict[str, str] = _INDICE["subsets"]
FAMILIAS = tuple(_INDICE["familias"])  # las de marca (= estilo.FUENTES); las "extras" del render no entran aquí
_FAMILIAS: dict = {**_INDICE["familias"], **_INDICE["extras"]}


def peso_cercano(familia: str, peso: int) -> int:
    """El peso más cercano que hay en el repo; si empatan, el mayor. KeyError si la familia no está."""
    return min(_FAMILIAS[familia]["pesos"], key=lambda p: (abs(p - peso), -p))


def _caras(usos: dict[str, set[int]]):
    for familia in sorted(usos):
        datos = _FAMILIAS[familia]
        for peso in sorted(usos[familia]):
            if peso not in datos["pesos"]:
                raise ValueError(f"{familia} no tiene el peso {peso} en el repo (hay {datos['pesos']})")
            for subset in datos["subsets"]:
                yield familia, peso, subset, CARPETA / datos["slug"] / f"{peso}-{subset}.woff2"


def font_face_css(usos: dict[str, set[int]], url_de: Callable[[Path], str]) -> str:
    """Un @font-face por familia, peso y subset, en orden estable (familia, peso, subset de letras.json)."""
    return "".join(
        f'@font-face{{font-family:"{familia}";src:url("{url_de(ruta)}") format("woff2");'
        f"font-weight:{peso};font-style:normal;unicode-range:{_RANGOS[subset]}}}"
        for familia, peso, subset, ruta in _caras(usos))


def archivos(usos: dict[str, set[int]]) -> list[Path]:
    """Las rutas absolutas de los woff2 que declara font_face_css con esos usos."""
    return [ruta for *_, ruta in _caras(usos)]
