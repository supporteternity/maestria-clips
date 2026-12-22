"""Pruebas de motores/comun/letras: las letras del render dentro del repo (regla 2: el render no abre red)."""
from __future__ import annotations

import json
import re
from pathlib import Path

import pytest

from comun import letras
from reelkit.kit.engine import estilo

RAIZ = Path(__file__).resolve().parents[3]
INDICE = json.loads((letras.CARPETA / "letras.json").read_text(encoding="utf-8"))
FAMILIAS = INDICE["familias"]
EXTRAS = INDICE["extras"]  # letras del render que no son de marca (p. ej. JetBrains Mono en las capas key/code)
TODAS = {**FAMILIAS, **EXTRAS}


def test_familias_iguales_a_estilo_y_replica():
    replica = (RAIZ / "app/src/lib/replica.ts").read_text(encoding="utf-8")
    lista = re.search(r"export const FUENTES = \[([^\]]*)\]", replica).group(1)
    assert tuple(FAMILIAS) == estilo.FUENTES == tuple(re.findall(r'"([^"]+)"', lista))


@pytest.mark.parametrize("familia", list(TODAS))
def test_cada_familia_tiene_sus_archivos_y_licencia(familia):
    datos = TODAS[familia]
    carpeta = letras.CARPETA / datos["slug"]
    assert datos["pesos"] and set(datos["pesos"]) <= {400, 500, 600, 700, 800, 900}  # P8: 400–900 en pasos de 100
    assert datos["subsets"] == ["latin", "latin-ext"]
    for peso in datos["pesos"]:
        for subset in datos["subsets"]:
            ruta = carpeta / f"{peso}-{subset}.woff2"
            assert ruta.read_bytes()[:4] == b"wOF2", ruta
    assert datos["licencia"] == "OFL-1.1"
    assert "SIL OPEN FONT LICENSE Version 1.1" in (carpeta / "OFL.txt").read_text(encoding="utf-8")


def test_los_woff2_dicen_su_familia_y_peso():
    ttlib = pytest.importorskip("fontTools.ttLib")
    for familia, datos in TODAS.items():
        for peso in datos["pesos"]:
            for subset in datos["subsets"]:
                f = ttlib.TTFont(letras.CARPETA / datos["slug"] / f"{peso}-{subset}.woff2")
                assert f["OS/2"].usWeightClass == peso
                assert (f["name"].getDebugName(16) or f["name"].getDebugName(1)).startswith(familia)


def test_latin_ext_tiene_las_letras_de_europa_central():
    """ł, ő, ş, č… salían con la letra del sistema: ahora cada familia y peso las trae en su latin-ext."""
    ttlib = pytest.importorskip("fontTools.ttLib")
    for familia, datos in TODAS.items():
        for peso in datos["pesos"]:
            cmap = ttlib.TTFont(letras.CARPETA / datos["slug"] / f"{peso}-latin-ext.woff2").getBestCmap()
            assert {ord(c) for c in "łŁąęśźżőşčĞŽ"} <= set(cmap), (familia, peso)


def test_source_sans_3_en_lugar_de_lato():
    """El dueño (19-dic): Lato no trae ő, ş, č en su latin-ext; Source Sans 3 ocupa su sitio en la lista."""
    assert list(FAMILIAS)[10] == "Source Sans 3" and "Lato" not in TODAS
    assert FAMILIAS["Source Sans 3"]["pesos"] == [400, 500, 600, 700, 800, 900]


def test_pesos_esperados():
    assert FAMILIAS["League Gothic"]["pesos"] == [400]
    assert FAMILIAS["Archivo Black"]["pesos"] == [400]
    assert FAMILIAS["Oswald"]["pesos"] == [400, 500, 600, 700]
    assert FAMILIAS["Open Sans"]["pesos"] == [400, 500, 600, 700, 800]
    assert FAMILIAS["EB Garamond"]["pesos"] == [400, 500, 600, 700, 800]
    assert FAMILIAS["Inter"]["pesos"] == [400, 500, 600, 700, 800, 900]
    # P8 (22-dic): las libres más parecidas a Times, Crimson y Helvetica Neue/SF Pro Display, con todos sus grosores.
    assert FAMILIAS["Tinos"]["pesos"] == [400, 700]
    assert FAMILIAS["Crimson Pro"]["pesos"] == FAMILIAS["Inter Tight"]["pesos"] == [400, 500, 600, 700, 800, 900]


@pytest.mark.parametrize("familia, peso, sale", [
    ("League Gothic", 900, 400), ("Oswald", 900, 700), ("Inter", 900, 900),
    ("Inter", 550, 600), ("Inter", 800, 800), ("Oswald", 100, 400), ("Open Sans", 900, 800), ("Tinos", 600, 700),
])
def test_peso_cercano(familia, peso, sale):
    assert letras.peso_cercano(familia, peso) == sale


def test_peso_cercano_familia_desconocida():
    with pytest.raises(KeyError):
        letras.peso_cercano("Comic Sans", 400)


def test_font_face_css_formato_exacto():
    pedidas = []

    def url_de(ruta: Path) -> str:
        assert ruta.is_file()
        pedidas.append(ruta)
        return f"x/{ruta.parent.name}/{ruta.name}"

    css = letras.font_face_css({"Oswald": {700}}, url_de)
    esperado = "".join(
        f'@font-face{{font-family:"Oswald";src:url("x/oswald/700-{s}.woff2") format("woff2");'
        f"font-weight:700;font-style:normal;unicode-range:{INDICE['subsets'][s]}}}"
        for s in FAMILIAS["Oswald"]["subsets"])
    assert css == esperado
    assert pedidas == [letras.CARPETA / "oswald" / f"700-{s}.woff2" for s in FAMILIAS["Oswald"]["subsets"]]


def test_font_face_css_orden_estable_y_archivos():
    usos = {"Roboto": {900, 400}, "Inter": {700}}
    css = letras.font_face_css(usos, lambda r: str(r))
    urls = [Path(u) for u in re.findall(r'url\("([^"]+)"\)', css)]
    assert urls == letras.archivos(usos)
    assert css == letras.font_face_css({"Inter": {700}, "Roboto": {400, 900}}, lambda r: str(r))
    assert css.index('"Inter"') < css.index('"Roboto"')
    assert all(u.is_absolute() and u.is_file() for u in urls)


def test_font_face_css_peso_que_no_existe():
    with pytest.raises(ValueError):
        letras.font_face_css({"League Gothic": {900}}, str)
    with pytest.raises(ValueError):
        letras.archivos({"Oswald": {900}})


def test_jetbrains_mono_es_extra_y_no_de_marca():
    assert list(EXTRAS) == ["JetBrains Mono", "Caveat"]  # D6: Caveat, la letra de los gráficos «a mano»
    assert "Caveat" not in letras.FAMILIAS
    assert EXTRAS["JetBrains Mono"]["pesos"] == [400, 700]
    assert letras.FAMILIAS == estilo.FUENTES
    assert "JetBrains Mono" not in letras.FAMILIAS
    assert letras.peso_cercano("JetBrains Mono", 900) == 700
    usos = {"JetBrains Mono": {400}}
    css = letras.font_face_css(usos, str)
    assert css.startswith('@font-face{font-family:"JetBrains Mono";src:url("')
    assert letras.archivos(usos) == [letras.CARPETA / "jetbrains-mono" / f"400-{s}.woff2" for s in ("latin", "latin-ext")]
