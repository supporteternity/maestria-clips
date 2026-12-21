"""D4 (20-dic): montaje menos mecánico (reglas de Cinetic). spec.montaje = {variar, efectos_cortes, adelanto_ms}.
Sin `montaje`, todo sale como antes: rueda fija de transiciones, un whoosh en cada corte y el subtítulo 40 ms antes."""
from __future__ import annotations

import re

import pytest

from test_sonido import audios, construir


def estilo():
    from reelkit.kit.engine import estilo as e  # noqa: PLC0415
    return e


def E_con(kinds, montaje=None, every=1):
    e = estilo()
    spec = {"transitions": {"kinds": kinds, "every": every}}
    if montaje is not None:
        spec["montaje"] = montaje
    return e.leer(spec)


CORTES = [1.0, 2.0, 3.0, 4.0, 4.5, 6.0, 7.0, 8.0, 9.0, 10.0, 11.0, 12.0]


# ------------------------------------------------------------------ lectura
def test_leer_montaje_por_defecto_es_lo_de_siempre():
    e = estilo()
    assert e.leer_montaje({}) == {"variar": False, "efectos_cortes": "todos", "adelanto_s": 0.04}
    assert e.leer_montaje({"montaje": {"variar": True, "efectos_cortes": "algunos", "adelanto_ms": 80}}) == {
        "variar": True, "efectos_cortes": "algunos", "adelanto_s": 0.08}


@pytest.mark.parametrize("malo", [{"variar": "sí"}, {"efectos_cortes": "pocos"}, {"adelanto_ms": 60},
                                  {"adelanto_ms": False}, {"adelanto_ms": True}, "montaje"])
def test_leer_montaje_ignora_valores_raros(malo):
    e = estilo()
    assert e.leer_montaje({"montaje": malo}) == e.leer_montaje({})


# ------------------------------------------------------------------ transiciones
def test_sin_montaje_la_rueda_es_fija_como_antes():
    e = estilo()
    salida = e.tiempos_de_transicion(E_con(["zoom_blur", "whip"]), CORTES, 20.0)
    assert [k for _, k in salida] == ["zoom_blur", "whip"] * 6
    assert [t for t, _ in salida] == CORTES


def test_variar_nunca_repite_la_misma_seguida_y_sale_siempre_igual():
    e = estilo()
    E = E_con(["zoom_blur", "whip", "flash"], {"variar": True})
    a = e.tiempos_de_transicion(E, CORTES, 20.0)
    assert a == e.tiempos_de_transicion(E, CORTES, 20.0)  # semilla fija: el render es reproducible
    kinds = [k for _, k in a]
    assert all(x != y for x, y in zip(kinds, kinds[1:]))
    assert len(set(kinds)) == 3
    assert kinds != (["zoom_blur", "whip", "flash"] * 4)[:len(kinds)]  # no es la rueda


def test_variar_se_salta_un_corte_a_menos_de_0_8_s_del_anterior():
    e = estilo()
    tiempos = [t for t, _ in e.tiempos_de_transicion(E_con(["whip", "flash"], {"variar": True}), CORTES, 20.0)]
    assert 4.5 not in tiempos and 4.0 in tiempos
    assert all(b - a >= 0.8 for a, b in zip(tiempos, tiempos[1:]))


def test_variar_con_una_sola_transicion_no_falla():
    e = estilo()
    salida = e.tiempos_de_transicion(E_con(["whip"], {"variar": True}), CORTES, 20.0)
    assert {k for _, k in salida} == {"whip"}


# ------------------------------------------------------------------ efectos en los cortes
def test_con_cortes_secos_mayoria_las_transiciones_van_en_su_proporcion():
    """ritmo.tipos_corte: con ≥ 80 % de cortes secos, transición solo en el resto de cortes, repartida; el resto, seco."""
    e = estilo()
    E = E_con(["whip", "flash"])
    todas = e.tiempos_de_transicion(E, CORTES, 20.0)
    pocas = e.tiempos_de_transicion(E, CORTES, 20.0, {"duro": 0.8, "zoom": 0.1, "fundido": 0.1})
    assert len(todas) == 12 and len(pocas) == round(12 * 0.2)
    assert {t for t, _ in pocas} <= set(CORTES) and pocas[-1][0] - pocas[0][0] >= 4  # repartidas, no juntas
    assert e.tiempos_de_transicion(E, CORTES, 20.0, {"duro": 1.0}) == []
    assert e.tiempos_de_transicion(E, CORTES, 20.0, {"duro": 0.7, "zoom": 0.3}) == todas  # < 80 %: como siempre


def eventos_de_cortes(n=12, paso=1.0):
    return [("cut", 1.0 + i * paso, {}) for i in range(n)] + [("row", 2.5, {"i": 0}), ("window", 3.5, {})]


def test_efectos_todos_deja_todo_como_estaba():
    e = estilo()
    ev = eventos_de_cortes()
    assert e.filtrar_efectos_cortes(ev, "todos") == ev


def test_efectos_algunos_quita_uno_de_cada_tres():
    e = estilo()
    quedan = [x for x in e.filtrar_efectos_cortes(eventos_de_cortes(), "algunos") if x[0] == "cut"]
    assert len(quedan) == 8


def test_efectos_algunos_quita_los_cortes_muy_seguidos():
    e = estilo()
    ev = [("cut", 1.0, {}), ("cut", 1.3, {}), ("trans", 3.0, {}), ("cut", 4.0, {})]
    # 1,3 va a menos de 0,5 s del anterior; 3,0 es el tercero (uno de cada tres va sin efecto).
    assert [t for _, t, _ in e.filtrar_efectos_cortes(ev, "algunos")] == [1.0, 4.0]


def test_efectos_ninguno_quita_los_de_cortes_pero_no_los_demas_ni_el_glitch():
    e = estilo()
    ev = eventos_de_cortes(4) + [("trans", 9.0, {"glitch": True})]
    quedan = e.filtrar_efectos_cortes(ev, "ninguno")
    assert [k for k, _, _ in quedan] == ["row", "window", "trans"]


# ------------------------------------------------------------------ en el reel construido
def whooshes(index):
    return [a for a in audios(index) if a["id"].startswith(("wh-", "cut-", "trans-"))]


PROPIOS = {"sfx": "propios", "sfx_gain": 0.7}


def test_en_el_reel_ninguno_quita_los_whoosh_de_los_cortes(tmp_path):
    base = {"presenter": {"auto": {"every": 2, "zoom": 1.2}}}
    con = construir(tmp_path / "con", PROPIOS, extra=base)
    algunos = construir(tmp_path / "alg", PROPIOS, extra={**base, "montaje": {"efectos_cortes": "algunos"}})
    sin = construir(tmp_path / "sin", PROPIOS, extra={**base, "montaje": {"efectos_cortes": "ninguno"}})
    # Este reel corto tiene un solo corte con efecto: «algunos» lo deja (el primero suena siempre); la regla de uno de
    # cada tres la miran las pruebas de filtrar_efectos_cortes.
    assert whooshes(con) and len(whooshes(algunos)) <= len(whooshes(con)) and not whooshes(sin)


def inicios_de_subtitulos(carpeta):
    """Los subtítulos van en compositions/captions.html, no en index.html."""
    texto = (carpeta / "compositions" / "captions.html").read_text(encoding="utf-8")
    return [float(x) for x in re.findall(r'class="clip cap[^"]*" data-start="([\d.]+)"', texto)]


def test_en_el_reel_el_adelanto_del_subtitulo_se_cumple(tmp_path):
    construir(tmp_path / "a")
    construir(tmp_path / "b", extra={"montaje": {"adelanto_ms": 120}})
    normal, antes = inicios_de_subtitulos(tmp_path / "a"), inicios_de_subtitulos(tmp_path / "b")
    assert normal and len(normal) == len(antes)
    assert any(abs((n - a) - 0.08) < 1e-6 for n, a in zip(normal, antes))
    assert all(a <= n for n, a in zip(normal, antes))
