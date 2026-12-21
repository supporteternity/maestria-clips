"""Regla 2 (18-dic, el dueño: «copia las letras al repo»): el render del reel no pide letras a Google Fonts.

HyperFrames 0.10.10 completa con fonts.googleapis.com toda familia que la página usa y no declara con @font-face
(injectDeterministicFontFaces → extractExistingFontFaces). El motor copia las letras del repo a assets/fonts/ con su
letras.css y el kit la mete en la página: cada familia que usa el reel lleva su @font-face local."""
from __future__ import annotations

import importlib.util
import json
import re

import pytest

from conftest import MOTORES
from test_estilo_replica import construir

CSS = '@font-face{font-family:"Oswald";src:url("assets/fonts/oswald/700-latin.woff2") format("woff2");font-weight:700}'


def test_el_kit_mete_letras_css_en_la_pagina(tmp_path):
    (tmp_path / "assets" / "fonts").mkdir(parents=True)
    (tmp_path / "assets" / "fonts" / "letras.css").write_text(CSS, encoding="utf-8")
    index, _ = construir(tmp_path)
    estilo = re.search(r"<style>(.*?)</style>", index, re.S).group(1)
    assert CSS in estilo


def test_sin_letras_css_la_pagina_no_cambia(tmp_path):
    index, _ = construir(tmp_path)
    assert "@font-face" not in index


# ------------------------------------------------------------------ el motor escribe letras.css con el módulo común
GENERICAS = {"serif", "sans-serif", "monospace", "cursive", "fantasy", "system-ui", "inherit", "initial", "unset"}
# Doble de comun.letras (misma API): Oswald solo hasta 700, League Gothic solo 400.
PESOS = {"Inter": (400, 700, 900), "Oswald": (400, 700), "League Gothic": (400,), "JetBrains Mono": (400, 700)}


class LetrasFalsas:
    def __init__(self, carpeta):
        self.CARPETA = carpeta

    def peso_cercano(self, familia, peso):
        return min(PESOS[familia], key=lambda p: (abs(p - peso), -p))

    def _caras(self, usos):
        return [(f, p, self.CARPETA / f.lower().replace(" ", "-") / f"{p}-latin.woff2") for f in sorted(usos) for p in sorted(usos[f])]

    def archivos(self, usos):
        return [a for *_, a in self._caras(usos)]

    def font_face_css(self, usos, url_de):
        return "".join(f'@font-face{{font-family:"{f}";src:url("{url_de(a)}") format("woff2");font-weight:{p};font-style:normal}}'
                       for f, p, a in self._caras(usos))


@pytest.fixture
def letras(tmp_path, monkeypatch):
    sp = importlib.util.spec_from_file_location("motor_reelkit_letras", MOTORES / "reelkit" / "ejecutar.py")
    mod = importlib.util.module_from_spec(sp)
    sp.loader.exec_module(mod)
    falsas = LetrasFalsas(tmp_path / "repo-letras")
    for f, pesos in PESOS.items():
        for p in pesos:
            a = falsas.CARPETA / f.lower().replace(" ", "-") / f"{p}-latin.woff2"
            a.parent.mkdir(parents=True, exist_ok=True)
            a.write_bytes(b"wOF2" + f"{f}{p}".encode())
    monkeypatch.setattr(mod, "letras", falsas)
    return mod


@pytest.fixture
def letras_reales():
    sp = importlib.util.spec_from_file_location("motor_reelkit_letras_reales", MOTORES / "reelkit" / "ejecutar.py")
    mod = importlib.util.module_from_spec(sp)
    sp.loader.exec_module(mod)
    return mod


def familias_pedidas(html):
    """Como HyperFrames (extractRequestedFontFamilies): cada `font-family:` de los <style> y de los style="", y cada
    data-font-family."""
    sin_caras = re.sub(r"@font-face\s*\{[^}]*\}", "", html)
    valores = re.findall(r"font-family\s*:\s*([^;}\"]+)", sin_caras) + re.findall(r'data-font-family="([^"]*)"', html)
    return {f.strip().strip("'\"") for d in valores for f in d.split(",")} - GENERICAS


@pytest.mark.parametrize("cambios, familias", [({}, {"Inter"}), ({"brand": {"font": "Oswald"}}, {"Inter", "Oswald"})])
def test_cada_familia_de_la_pagina_va_con_su_letra_local(tmp_path, letras, cambios, familias):
    proyecto = tmp_path / "proyecto"
    letras.preparar_letras(cambios, proyecto)
    index, _ = construir(proyecto, cambios)
    pagina = index + "".join(p.read_text(encoding="utf-8") for p in (proyecto / "compositions").glob("*.html"))
    assert familias_pedidas(pagina) == familias
    caras = re.findall(r'@font-face\{font-family:"([^"]+)";src:url\("([^"]+)"\)', index)
    assert {f for f, _ in caras} == familias | {"JetBrains Mono"}  # la mono va siempre (escenas signup y terminal)
    for _, url in caras:
        assert (proyecto / url).is_file() and not url.startswith(("http", "/", ".."))
    assert "googleapis" not in index and "url(\"http" not in index


def test_oswald_en_700_y_sin_negrita_sintetica(tmp_path, letras):
    proyecto = tmp_path / "proyecto"
    letras.preparar_letras({"brand": {"font": "Oswald"}}, proyecto)
    css = (proyecto / "assets" / "fonts" / "letras.css").read_text(encoding="utf-8")
    assert re.findall(r'"Oswald";[^}]*font-weight:(\d+)', css) == ["700"]  # el 900 de la página sale en el 700 real
    assert "font-synthesis-weight:none" in css.replace(" ", "")


def test_league_gothic_solo_en_400(tmp_path, letras):
    proyecto = tmp_path / "proyecto"
    letras.preparar_letras({"look": {"font": "League Gothic"}}, proyecto)
    css = (proyecto / "assets" / "fonts" / "letras.css").read_text(encoding="utf-8")
    assert re.findall(r'"League Gothic";[^}]*font-weight:(\d+)', css) == ["400"]


# Una escena de cada tipo que ofrece la app (app/src/lib/apariencia.ts TIPOS_ESCENA) y un gráfico de cada tipo.
LADO = {"label": "A", "big": "B", "sub": "C"}
ESCENAS = [("counter", {"at": 8.2, "to": 9, "kicker": "K", "unit_html": "u", "note_html": "n"}),
           ("logos", {"in": 10.2, "header": "H", "tiles": [{"text": "T"}]}),
           ("signup", {"in": 12.2, "copy_at": 13, "step2_at": 12.5}),
           ("terminal", {"kicker": "K", "lines": [{"text": "npm i", "type": True, "at": 14.2}, {"text": "ok"}]}),
           ("checklist", {"in": 16.2, "kicker": "K", "title": "T", "items": [["uno", 16.5]]}),
           ("compare", {"in": 18.2, "at": 19, "header": "H", "left": LADO, "right": LADO})]
GRAFICOS = [{"tipo": "nota", "titulo": "La clave", "texto": "Aprender", "resalta": "clave"},
            {"tipo": "dato", "valor": 87, "sufijo": "%", "etiqueta": "cierra más"},
            {"tipo": "lista", "titulo": "Pasos", "items": ["Escucha", "Cierra"]},
            {"tipo": "golpe", "palabra": "YA"}, {"tipo": "icono", "emoji": "🔥", "texto": "Clave"},
            {"tipo": "versus", "malo": "Improvisar", "bueno": "Técnica"},
            {"tipo": "objeto3d", "texto": "3D", "archivo": "assets/3d/obj3d_1.webm"}]


def test_todas_las_escenas_y_graficos_llevan_su_letra_local(tmp_path, letras_reales):
    proyecto = tmp_path / "proyecto"
    (proyecto / "assets" / "3d").mkdir(parents=True)
    (proyecto / "assets" / "3d" / "obj3d_1.webm").write_bytes(b"\x1aE\xdf\xa3")
    plantilla = json.loads((MOTORES / "reelkit" / "kit" / "examples" / "spec.template.json").read_text(encoding="utf-8"))
    escenas = plantilla["scenes"] + [{"id": f"e{i}", "start": 8 + 2 * i, "end": 10 + 2 * i, "layers": [{"type": t, **L}]}
                                     for i, (t, L) in enumerate(ESCENAS)]
    cambios = {"brand": {**plantilla["brand"], "font": "Oswald"}, "scenes": escenas,
               "graficos_clip": [{**g, "t": 8.5 + 2 * i, "dur": 1.5} for i, g in enumerate(GRAFICOS)]}
    letras_reales.preparar_letras(cambios, proyecto)
    index, _ = construir(proyecto, cambios)
    pagina = index + "".join(p.read_text(encoding="utf-8") for p in (proyecto / "compositions").glob("*.html"))
    tipos = {L["type"] for e in escenas for L in e["layers"]}
    assert tipos == {"window", "invoice", "counter", "logos", "signup", "terminal", "checklist", "compare"}
    assert len(re.findall(r'data-composition-src="compositions/g\d+\.html"', index)) == len(GRAFICOS)
    caras = dict(re.findall(r'@font-face\{font-family:"([^"]+)";src:url\("([^"]+)"\)', index))
    assert familias_pedidas(pagina) <= set(caras), familias_pedidas(pagina) - set(caras)
    for url in caras.values():
        assert (proyecto / url).is_file()


def test_trazo_a_mano_lleva_caveat_local(tmp_path, letras_reales):
    """D6 (20-dic): con spec.trazo = "mano" los gráficos y el gancho usan Caveat, copiada del repo (regla 2)."""
    proyecto = tmp_path / "proyecto"
    cambios = {"trazo": "mano", "hook": {"words": 3, "dur": 2, "style": "box", "y": 400},
               "graficos_clip": [{**g, "t": 8.5 + 2 * i, "dur": 1.5} for i, g in enumerate(GRAFICOS[:-1])]}
    letras_reales.preparar_letras(cambios, proyecto)
    index, _ = construir(proyecto, cambios)
    pagina = index + "".join(p.read_text(encoding="utf-8") for p in (proyecto / "compositions").glob("*.html"))
    caras = dict(re.findall(r'@font-face\{font-family:"([^"]+)";src:url\("([^"]+)"\)', index))
    assert "Caveat" in familias_pedidas(pagina) and familias_pedidas(pagina) <= set(caras)
    assert (proyecto / caras["Caveat"]).is_file()
    sin = tmp_path / "sin"
    letras_reales.preparar_letras({}, sin)
    assert "Caveat" not in (sin / "assets" / "fonts" / "letras.css").read_text(encoding="utf-8")
