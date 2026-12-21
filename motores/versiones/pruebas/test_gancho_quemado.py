"""Revisión 21-dic (EV-1): si el clip es la salida de una edición, ya lleva su gancho quemado (la caja de reelkit) en los
primeros `opciones.gancho_hasta_s` segundos del reel. El título de cada versión no se pinta encima: sale solo cuando ese
trozo (que el orden de los tramos puede mover) no está en pantalla, y la base no pinta nada."""
from __future__ import annotations

import pytest

from comun import motor


def ver():
    from versiones import ejecutar  # noqa: PLC0415
    return ejecutar


R = {"velocidad": 1.0, "escala": 1.0}


def test_sin_gancho_quemado_el_filtro_es_el_de_siempre():
    v = ver()
    for formato in v.FORMATOS:
        assert v.filtro(formato, R, 1080, 1920, (800, 120), tapado=None) == v.filtro(formato, R, 1080, 1920, (800, 120))
        assert "not(between" not in v.filtro(formato, R, 1080, 1920, (800, 120))


def test_ventanas_del_gancho_siguen_al_tramo_que_lo_lleva_y_la_velocidad():
    v = ver()
    tramos = [[0, 2], [2, 5], [5, 9], [9, 12]]
    assert v.ventanas_del_gancho(tramos, [0, 1, 2, 3], 12, 3.0, 1.0)[0] == (0.0, 3.0)  # seguidos: una sola
    # el tramo 1 va primero: el gancho (0–3 del original) sale en 0–1 (lo que queda de él en [2, 3]) y en 3–5
    assert v.ventanas_del_gancho(tramos, [1, 0, 2, 3], 12, 3.0, 1.0) == [(0.0, 1.0), (3.0, 5.0), (11.6, 12.0)]
    assert v.ventanas_del_gancho([[0, 6], [6, 9], [9, 12]], [0, 1, 2], 12, 3.0, 1.5) == [(0.0, 2.0), (7.733, 8.0)]


@pytest.mark.parametrize("formato", ["vertical_completo", "franjas_titulo", "titulo_subrayado"])
def test_el_titulo_fijo_no_sale_mientras_se_ve_el_gancho_quemado(formato):
    f = ver().filtro(formato, R, 1080, 1920, (800, 120), tapado=[(0.0, 2.5)])
    assert f.count("enable='not(between(t,0.000,2.500))'") == (2 if formato == "titulo_subrayado" else 1), f


def test_titulo_desaparece_empieza_cuando_acaba_el_gancho_quemado():
    f = ver().filtro("titulo_desaparece", R, 1080, 1920, (800, 120), tapado=[(0.0, 2.5)])
    assert "fade=t=out:st=5.1:" in f and "enable='between(t,2.500,5.500)*not(between(t,0.000,2.500))'" in f, f


def test_la_base_no_pinta_nada_encima_si_hay_gancho_quemado():
    v = ver()
    assert v.forma_de("base", ["g"] * 5, None) == "titulo_desaparece"
    assert v.forma_de("base", ["g"] * 5, 2.5) == "base"
    assert v.forma_de("base", None, 2.5) == "base"
    assert v.forma_de("vertical_completo", ["g"] * 5, 2.5) == "vertical_completo"


def test_gancho_hasta_s_de_opciones():
    v = ver()
    assert v.gancho_hasta_de_opciones({}) is None
    assert v.gancho_hasta_de_opciones({"gancho_hasta_s": 2.4}) == 2.4
    for malo in (0, -1, 31, True, "3", None):
        with pytest.raises(motor.ErrorMotor):
            v.gancho_hasta_de_opciones({"gancho_hasta_s": malo})


def test_ventanas_del_gancho_tapan_tambien_el_bucle_del_final():
    # el cierre en bucle de reelkit vuelve a sacar el gancho en los últimos 0,4 s del clip (build.py, t_loop)
    v = ver()
    tramos = [[0, 2], [2, 5], [5, 9], [9, 12]]
    assert v.ventanas_del_gancho(tramos, [0, 1, 2, 3], 12, 3.0, 1.0) == [(0.0, 3.0), (11.6, 12.0)]
    assert v.ventanas_del_gancho(tramos, [0, 1, 2, 3], 11.8, 3.0, 1.0) == [(0.0, 3.0), (11.6, 11.8)]  # r09
    assert v.ventanas_del_gancho(tramos, [3, 0, 1, 2], 12, 3.0, 1.0) == [(2.6, 6.0)]  # el final va justo antes
    assert v.ventanas_del_gancho(tramos, [0, 1, 2, 3], 11.4, 3.0, 1.0) == [(0.0, 3.0)]  # recortado: no se ve
