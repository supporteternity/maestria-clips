"""Cierre en bucle (diseño 2026-12-18-graficos-sin-claude-y-bucle, §2).

Con `loop` (encendido por defecto), en los últimos 0,4 s el encuadre de la persona (#pres-move) vuelve al de t=0 y la
música termina en el volumen de fondo (`bed`) y corta en seco. Con `loop: false` todo queda como antes."""
from __future__ import annotations

import json
import re

import pytest

from test_estilo_replica import construir

MUSICA = {"src": "assets/music.mp3", "bed": 0.17, "intro": 0.34}


def duracion(index):
    return float(re.search(r'id="root"[^>]*data-duration="([\d.]+)"', index).group(1))


def encuadre_inicial(index):
    """Lo que hay en #pres-move en t=0: el set en 0, o sin transformar si no hay ninguno."""
    m = re.search(r'tl\.set\("#pres-move",\{(x:[-\d.]+,y:[-\d.]+,scale:[\d.]+)\},0\.000\);', index)
    return m.group(1) if m else "x:0.0,y:0.0,scale:1.0000"


def vuelta(index):
    return re.findall(r'tl\.to\("#pres-move",\{(x:[-\d.]+,y:[-\d.]+,scale:[\d.]+),duration:\.4,[^}]*\},([\d.]+)\);', index)


def acciones_pres_move(index):
    return [float(t) for t in re.findall(r'tl\.(?:set|to)\("#pres-move",\{[^}]*\},([\d.]+)\);', index)]


@pytest.mark.parametrize("solo", [True, False])
def test_el_encuadre_vuelve_al_de_t0_en_los_ultimos_04_s(tmp_path, solo):
    index, _ = construir(tmp_path, solo=solo)
    dur = duracion(index)
    assert vuelta(index) == [(encuadre_inicial(index), f"{dur - 0.4:.3f}")]
    # nada mueve la persona después: el último fotograma es el encuadre de t=0
    assert max(acciones_pres_move(index)) == pytest.approx(dur - 0.4, abs=1e-3)


def test_con_cara_lejos_del_centro_vuelve_al_mismo_encuadre(tmp_path):
    index, _ = construir(tmp_path, {"presenter": {"face": [840, 400]}}, solo=False)
    assert vuelta(index)[0][0] == encuadre_inicial(index)


def test_un_cierre_corto_no_pisa_la_vuelta(tmp_path):
    # el «set» de después del punch del cierre (punch + 0,9 s) caería dentro de los últimos 0,4 s
    index, _ = construir(tmp_path, {"cta": {"keyword": "API", "label": "Comenta", "t": 30.0, "box_at": 30.4,
                                            "type_at": 38.8, "dm_at": 39.0}})
    assert max(acciones_pres_move(index)) == pytest.approx(duracion(index) - 0.4, abs=1e-3)


def test_sin_loop_no_hay_vuelta(tmp_path):
    index, _ = construir(tmp_path, {"loop": False})
    assert vuelta(index) == []


def puntos_musica(tmp_path, cambios):
    (tmp_path / "assets").mkdir(parents=True, exist_ok=True)
    (tmp_path / "assets" / "music.mp3").write_bytes(b"")  # build solo mira que exista
    index, _ = construir(tmp_path, {"music": MUSICA, **cambios})
    auto = re.search(r'<audio id="music"[^>]*data-automation="([^"]+)"', index).group(1).replace("&quot;", '"')
    return duracion(index), json.loads(auto)["lanes"][0]["points"]


def test_con_loop_la_musica_acaba_en_el_fondo_y_corta_en_seco(tmp_path):
    dur, pts = puntos_musica(tmp_path, {})
    assert pts[-1] == {"t": round(dur, 3), "v": MUSICA["bed"]}
    assert all(p["v"] > 0.0 for p in pts if p["t"] > dur - 2)


def test_sin_loop_la_musica_baja_a_cero_como_antes(tmp_path):
    dur, pts = puntos_musica(tmp_path, {"loop": False})
    assert pts[-2:] == [{"t": round(dur - 1.2, 3), "v": MUSICA["bed"]}, {"t": round(dur, 3), "v": 0.0}]


# ------------------------------------------------------------------ 19-dic: sin salto (diseño 2026-12-19-bucle-sin-salto)
def fundidos(index, id_):
    return re.findall(r'tl\.to\("#' + id_ + r'",\{opacity:([\d.]+)[^}]*\},([\d.]+)\);', index)


GANCHO = {"hook": {"words": 4, "dur": 3.0, "style": "plain", "y": 310}}


def test_al_final_se_van_el_cierre_y_los_subtitulos_y_vuelve_el_gancho(tmp_path):
    index, _ = construir(tmp_path, GANCHO)
    t = f"{duracion(index) - 0.4:.3f}"
    assert ("0", t) in fundidos(index, "cta") and ("0", t) in fundidos(index, "captions")
    assert ("1", t) in fundidos(index, "hook")


def test_sin_gancho_no_toca_el_gancho(tmp_path):
    index, _ = construir(tmp_path)
    assert ("0", f"{duracion(index) - 0.4:.3f}") in fundidos(index, "cta")
    assert '"#hook"' not in index


def test_sin_loop_no_se_funde_nada(tmp_path):
    index, _ = construir(tmp_path, {"loop": False, **GANCHO})
    t = f"{duracion(index) - 0.4:.3f}"
    assert all(x[1] != t for x in fundidos(index, "cta") + fundidos(index, "captions") + fundidos(index, "hook"))
