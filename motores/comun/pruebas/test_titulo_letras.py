"""Regla 2 (el render no abre red), decisión del dueño 2026-12-18 «copia las letras al repo»: el título declara con
@font-face, desde archivos del repo, cada familia que nombra. HyperFrames 0.10.10 solo completa desde Google Fonts las
familias que la página pide y no declara (injectDeterministicFontFaces: extractExistingFontFaces → pendingFamilies);
si todas están declaradas, no busca ninguna. El peso es el que hay en el repo (peso_cercano): sin negrita sintética.
"""
from __future__ import annotations

import re
import sys
from pathlib import Path
from types import SimpleNamespace

import pytest

from comun import titulo

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "versiones" / "pruebas"))
from test_titulo import FALSO  # noqa: E402

GENERICAS = {"sans-serif", "serif", "monospace", "cursive", "fantasy", "system-ui", "inherit"}
PESOS = {"League Gothic": (400,), "Oswald": (400, 700), "Inter": (400, 700, 900)}
SUBSETS = {"latin": "U+0000-00FF", "latin-ext": "U+0100-024F"}  # varios archivos por peso, como el módulo de verdad


def _slug(familia: str) -> str:
    return familia.lower().replace(" ", "-")


def _letras_falsas(carpeta: Path):
    """La API de comun.letras (CARPETA, peso_cercano, font_face_css, archivos) con archivos de mentira en `carpeta`."""
    def peso_cercano(familia, peso):
        return min(PESOS[familia], key=lambda p: (abs(p - peso), -p))

    def _caras(usos):
        return [(familia, p, subset, carpeta / _slug(familia) / f"{p}-{subset}.woff2")
                for familia, pesos in usos.items() for p in sorted(pesos) for subset in SUBSETS]

    def font_face_css(usos, url_de):
        return "".join(f'@font-face{{font-family:"{familia}";src:url("{url_de(ruta)}") format("woff2");'
                       f"font-weight:{p};font-style:normal;unicode-range:{SUBSETS[subset]}}}"
                       for familia, p, subset, ruta in _caras(usos))

    def archivos(usos):
        return [ruta for *_, ruta in _caras(usos)]
    return SimpleNamespace(CARPETA=carpeta, peso_cercano=peso_cercano, font_face_css=font_face_css, archivos=archivos)


@pytest.fixture()
def letras(tmp_path, monkeypatch):
    carpeta = tmp_path / "letras"
    for familia, pesos in PESOS.items():
        (carpeta / _slug(familia)).mkdir(parents=True)
        for p in pesos:
            for subset in SUBSETS:
                (carpeta / _slug(familia) / f"{p}-{subset}.woff2").write_bytes(f"wOF2 {familia} {p} {subset}".encode())
    monkeypatch.setattr(titulo, "letras", _letras_falsas(carpeta))
    return carpeta


def _caras(html: str) -> list[str]:
    return re.findall(r"@font-face\s*\{[^}]*\}", html)


def _pedidas(html: str) -> set[str]:
    """Las familias que nombra la página fuera de los @font-face (lo que HyperFrames intentaría resolver)."""
    sin_caras = re.sub(r"@font-face\s*\{[^}]*\}", "", html.split("</script>", 1)[1])  # sin el GSAP en línea
    nombres = set()
    for valor in re.findall(r"font-family:([^;}\"]*(?:\"[^\"]*\"[^;}\"]*)*)", sin_caras):
        nombres |= {n.strip().strip("\"'") for n in valor.split(",")}
    return {n for n in nombres if n and n.lower() not in GENERICAS}


def _declaradas(html: str) -> dict[str, set[str]]:
    caras: dict[str, set[str]] = {}
    for cara in _caras(html):
        familia = re.search(r'font-family:"([^"]+)"', cara).group(1)
        caras.setdefault(familia, set()).add(re.search(r"font-weight:([\d ]+)", cara).group(1))
    return caras


@pytest.mark.parametrize("aspecto", titulo.ASPECTOS)
@pytest.mark.parametrize("letra", ["League Gothic", "Oswald", None])
def test_cada_familia_que_nombra_el_titulo_esta_declarada_en_local(letras, aspecto, letra):
    marca = {"accent": "#1F7AF5", **({"letra": letra} if letra else {})}
    for m in (marca, None):
        html = titulo.html_titulo("Tres claves", 864, aspecto, m)
        pedidas, declaradas = _pedidas(html), _declaradas(html)
        assert pedidas and pedidas <= set(declaradas), (pedidas, declaradas)
        assert "googleapis" not in html and "http" not in html.split("</script>", 1)[1]


def test_league_gothic_con_su_peso_real_sin_negrita_sintetica(letras):
    for aspecto in titulo.ASPECTOS:
        html = titulo.html_titulo("Tres claves", 864, aspecto, {"accent": "#1F7AF5", "letra": "League Gothic"})
        assert _declaradas(html) == {"League Gothic": {"400"}}
        assert 'url("assets/fonts/league-gothic/400-latin.woff2")' in html
        assert "font-weight:400;" in html and "font-weight:700" not in html and "font-weight:900" not in html


def test_oswald_pide_el_peso_que_hay_en_el_repo(letras):
    maestria = titulo.html_titulo("Tres claves", 864, "maestria", {"accent": "#1F7AF5", "letra": "Oswald"})
    assert _declaradas(maestria) == {"Oswald": {"700"}} and "font-weight:900" not in maestria
    classic = titulo.html_titulo("Tres claves", 864, "classic", {"accent": "#1F7AF5", "letra": "Oswald"})
    assert _declaradas(classic) == {"Oswald": {"700"}}


def test_sin_marca_inter_e_instrument_sans_tambien_en_local(letras):
    assert _declaradas(titulo.html_titulo("Tres claves", 864, "maestria")) == {"Inter": {"900"}}
    classic = titulo.html_titulo("Tres claves", 864, "classic")
    assert set(_declaradas(classic)) == {"InstrumentSans"} and "assets/fonts/InstrumentSans.ttf" in classic


def test_dibujar_copia_al_proyecto_los_archivos_que_declara(letras, tmp_path, monkeypatch):
    falso = tmp_path / "hf_falso.py"
    falso.write_text(FALSO.format(python=sys.executable), encoding="utf-8")
    falso.chmod(0o755)
    monkeypatch.setenv("MCLIPS_HYPERFRAMES", str(falso))
    titulo.dibujar("Tres claves", 864, tmp_path / "t", tmp_path / "t.png", "classic",
                   {"accent": "#1F7AF5", "letra": "League Gothic"})
    fuentes = tmp_path / "t" / "proyecto" / "assets" / "fonts"
    for subset in SUBSETS:
        copia = fuentes / "league-gothic" / f"400-{subset}.woff2"
        assert copia.read_bytes() == (letras / "league-gothic" / f"400-{subset}.woff2").read_bytes()
    assert sorted(p.relative_to(fuentes).as_posix() for p in fuentes.rglob("*") if p.is_file()) == sorted([
        f"league-gothic/400-{s}.woff2" for s in SUBSETS])
    titulo.dibujar("Tres claves", 864, tmp_path / "u", tmp_path / "u.png")
    assert all((tmp_path / "u" / "proyecto" / "assets" / "fonts" / "inter" / f"900-{s}.woff2").is_file() for s in SUBSETS)


def test_el_css_usa_el_mismo_peso_que_su_font_face(letras):
    for aspecto in titulo.ASPECTOS:
        for letra in ("League Gothic", "Oswald", None):
            html = titulo.html_titulo("Tres claves", 864, aspecto, {"accent": "#1F7AF5", **({"letra": letra} if letra else {})})
            fuera = re.sub(r"@font-face\s*\{[^}]*\}", "", html.split("</script>", 1)[1])
            (peso,) = set(re.findall(r"font-weight:(\d+)", fuera))  # un solo peso en el CSS del título
            for pesos in _declaradas(html).values():  # y cae dentro de lo que declara cada @font-face (sin sintética)
                for p in pesos:
                    bajo, *alto = p.split()
                    assert int(bajo) <= int(peso) <= int(alto[0] if alto else bajo), (aspecto, letra, peso, p)


def test_con_los_archivos_de_verdad_league_gothic_y_oswald_se_copian_al_proyecto(tmp_path, monkeypatch):
    """Sin doble: comun.letras de verdad. Lo que se copia es lo que declara la página, y existe en el repo."""
    falso = tmp_path / "hf_falso.py"
    falso.write_text(FALSO.format(python=sys.executable), encoding="utf-8")
    falso.chmod(0o755)
    monkeypatch.setenv("MCLIPS_HYPERFRAMES", str(falso))
    for letra, aspecto in (("League Gothic", "classic"), ("Oswald", "maestria")):
        carpeta = tmp_path / letra
        titulo.dibujar("Tres claves", 864, carpeta, tmp_path / f"{letra}.png", aspecto, {"accent": "#1F7AF5", "letra": letra})
        fuentes = carpeta / "proyecto" / "assets" / "fonts"
        copiadas = sorted(p.relative_to(fuentes).as_posix() for p in fuentes.rglob("*.woff2"))
        pagina = (carpeta / "proyecto" / "index.html").read_text(encoding="utf-8")
        declaradas = sorted(re.findall(r'url\("assets/fonts/([^"]+\.woff2)"\)', pagina))
        assert copiadas and copiadas == declaradas, (copiadas, declaradas)
        for rel in copiadas:
            assert (fuentes / rel).read_bytes() == (titulo.letras.CARPETA / rel).read_bytes()
        assert _pedidas(pagina) == {letra}
