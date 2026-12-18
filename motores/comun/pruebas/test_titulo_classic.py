"""Decisión 3.6 (diseño 2026-12-16-ganchos-que-aprenden §5): el gancho con el aspecto «Classic» de Instagram, como en
MaesTrials (cajas negras redondeadas unidas, MAYÚSCULAS, a la izquierda, Instrument Sans Bold), dibujado con HyperFrames.
"""
from __future__ import annotations

import re

import pytest

from comun import motor, titulo


def test_partir_gancho_equilibra_las_lineas():
    # MaesTrials: líneas lo más parecidas posible en largo (no llenar la primera)
    assert titulo.partir_gancho("Esto cambia cómo grabas tus vídeos") == ["Esto cambia cómo", "grabas tus vídeos"]


def test_partir_gancho_corto_tambien_se_equilibra_y_una_palabra_va_sola():
    # igual que MaesTrials: siempre equilibrado; una sola palabra, en una línea
    assert titulo.partir_gancho("Mira esto") == ["Mira", "esto"]
    assert titulo.partir_gancho("Ojo") == ["Ojo"]


def test_partir_gancho_nunca_pasa_de_22_letras_ni_de_2_lineas():
    for texto in ["Nadie te cuenta este truco tan simple", "El error que te cuesta seguidores cada día"]:
        lineas = titulo.partir_gancho(texto)
        assert lineas and len(lineas) <= 2 and all(len(l) <= 22 for l in lineas), (texto, lineas)


def test_partir_gancho_none_si_no_cabe():
    assert titulo.partir_gancho("Este gancho es demasiado largo para caber en dos líneas de veintidós") is None
    assert titulo.partir_gancho("Supercalifragilisticoespialidoso") is None   # una palabra de más de 22 letras


def test_html_classic_en_mayusculas_a_la_izquierda_y_con_cajas():
    html = titulo.html_titulo("Esto cambia cómo grabas tus vídeos", 864, aspecto="classic")
    assert "ESTO CAMBIA CÓMO" in html and "GRABAS TUS VÍDEOS" in html
    assert "text-align:left" in html and "border-radius" in html and "#000" in html
    assert "InstrumentSans" in html


def test_html_classic_escapa_el_texto():
    html = titulo.html_titulo('<b>Hola</b> & "uno"', 864, aspecto="classic")
    assert "<b>HOLA" not in html and "&lt;B&gt;HOLA" in html


def test_html_classic_sin_urls_externas():
    html = titulo.html_titulo("Mira esto ya", 864, aspecto="classic")
    assert not re.search(r"https?://", html.replace(titulo.gsap_en_linea(), ""))
    assert "assets/fonts/InstrumentSans.ttf" in html


def test_la_fuente_classic_esta_en_el_repo_con_su_licencia():
    assert titulo.FUENTE_CLASSIC.is_file() and titulo.FUENTE_CLASSIC.stat().st_size > 50_000
    assert (titulo.FUENTE_CLASSIC.parent / "OFL.txt").is_file()


def test_html_classic_que_no_cabe_da_error_claro():
    with pytest.raises(motor.ErrorMotor) as e:
        titulo.html_titulo("Este gancho es demasiado largo para caber en dos líneas de veintidós", 864, aspecto="classic")
    assert e.value.codigo == "titulo_invalido"


def test_aspecto_desconocido_da_error_claro():
    with pytest.raises(motor.ErrorMotor) as e:
        titulo.html_titulo("Hola", 864, aspecto="neon")
    assert e.value.codigo == "aspecto_invalido"


def test_el_aspecto_maestria_sigue_igual_por_defecto():
    assert titulo.html_titulo("Hola", 864) == titulo.html_titulo("Hola", 864, aspecto="maestria")
    assert "text-align:center" in titulo.html_titulo("Hola", 864)
