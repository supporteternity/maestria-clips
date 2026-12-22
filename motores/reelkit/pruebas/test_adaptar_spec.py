"""P6: con una voz corta la plantilla del kit (pensada para ~28 s) daba `data-duration` negativos y `hyperframes check`
fallaba. El motor ajusta los tiempos del spec a la duración de la voz, sin tocar nada que no sea un tiempo."""
from __future__ import annotations

import copy
import importlib.util
import json

import pytest

from conftest import MOTORES

PLANTILLA = MOTORES / "reelkit" / "kit" / "examples" / "spec.template.json"


@pytest.fixture(scope="module")
def motor():
    sp = importlib.util.spec_from_file_location("motor_reelkit_adaptar", MOTORES / "reelkit" / "ejecutar.py")
    m = importlib.util.module_from_spec(sp)
    sp.loader.exec_module(m)
    return m


@pytest.fixture()
def plantilla():
    return json.loads(PLANTILLA.read_text(encoding="utf-8"))


def tiempos(spec):
    """Todos los tiempos que la plantilla usa, para comprobar el rango."""
    t = [spec["teaser"]["from"]]
    for k in ("t", "box_at", "type_at", "dm_at"):
        t.append(spec["cta"][k])
    for esc in spec["scenes"]:
        t += [esc["start"], esc["end"]]
        for capa in esc["layers"]:
            for k in ("in", "out", "count_end", "reveal", "header_pop"):
                if capa.get(k) is not None:
                    t.append(capa[k])
            t += [paso[0] for paso in capa.get("steps", [])]
    return t


def test_una_voz_corta_encoge_todos_los_tiempos(motor, plantilla):
    nuevo, factor = motor.adaptar_spec(plantilla, 6.7)
    assert 0 < factor < 1
    assert max(tiempos(nuevo)) <= 6.7 - motor.MARGEN_FINAL + 1e-6
    assert nuevo["teaser"]["from"] < nuevo["cta"]["t"] - 0.2
    assert nuevo["scenes"][0]["end"] == pytest.approx(nuevo["scenes"][1]["start"])


def test_solo_cambian_los_tiempos(motor, plantilla):
    original = copy.deepcopy(plantilla)
    nuevo, _ = motor.adaptar_spec(plantilla, 6.7)
    assert plantilla == original  # no muta la entrada
    capa = nuevo["scenes"][1]["layers"][0]
    capa_o = original["scenes"][1]["layers"][0]
    assert [p[1] for p in capa["steps"]] == [p[1] for p in capa_o["steps"]]  # los rectángulos no se tocan
    assert capa["header"] == capa_o["header"] and capa["url"] == capa_o["url"]
    assert nuevo["cta"]["keyword"] == original["cta"]["keyword"]
    assert nuevo["captions"] == original["captions"]


def test_una_voz_que_ya_cabe_no_se_toca(motor, plantilla):
    nuevo, factor = motor.adaptar_spec(plantilla, 40.0)
    assert factor == 1.0 and nuevo == plantilla


def test_un_spec_sin_tiempos_no_cambia(motor):
    spec = {"scenes": [], "footage": "assets/talk_tight.mp4"}
    nuevo, factor = motor.adaptar_spec(spec, 3.0)
    assert factor == 1.0 and nuevo == spec


def test_una_voz_demasiado_corta_da_error_claro(motor, plantilla):
    with pytest.raises(motor.motor.ErrorMotor) as e:
        motor.adaptar_spec(plantilla, 2.0)
    assert e.value.codigo == "clip_muy_corto"


@pytest.mark.parametrize("fin_voz", [14.0, 9.0])
def test_al_encoger_la_factura_conserva_lo_que_dura_el_precio_nuevo(motor, plantilla, fin_voz):
    """Con una voz de 14 s todo se encogía x0,47 y «AHORA: $0» se veía 0,23 s (`hyperframes check`: line_unread). Tras
    encoger, el `reveal` de la factura se adelanta para dejar después el mismo tiempo que la plantilla (fin − reveal),
    sin ir nunca antes del final del contador."""
    esc_o = plantilla["scenes"][0]
    capa_o = esc_o["layers"][0]
    queda_o = esc_o["end"] - capa_o["reveal"]
    nuevo, factor = motor.adaptar_spec(plantilla, fin_voz)
    assert factor < 1
    esc = nuevo["scenes"][0]
    capa = esc["layers"][0]
    esperado = min(queda_o, esc["end"] - (capa["count_end"] + 0.1))  # con poca escena manda el final del contador
    assert esc["end"] - capa["reveal"] == pytest.approx(esperado, abs=1e-3)
    assert esc["end"] - capa["reveal"] > 0.6  # antes: 0,33 s (14 s de voz) y 0,2 s (9 s)
    assert capa["reveal"] > capa["count_end"]


def test_el_cierre_desde_el_final_se_coloca_al_final_de_la_voz(motor):
    """Estilo de serie (R3-11): con `cta.t` fijo (25 s de la plantilla), en un clip de 36 s el cierre salía a la mitad.
    `cta.desde_el_final` = segundos antes del final de la voz; los demás tiempos del cierre conservan su distancia."""
    spec = {"cta": {"desde_el_final": 5.0, "t": 0.0, "box_at": 0.4, "type_at": 1.0, "dm_at": 1.6, "keyword": "X"}}
    nuevo = motor.cierre_al_final(spec, 36.0)
    assert nuevo["cta"] == {"t": 31.0, "box_at": 31.4, "type_at": 32.0, "dm_at": 32.6, "keyword": "X"}
    assert spec["cta"]["desde_el_final"] == 5.0          # no toca el original
    assert motor.cierre_al_final({"cta": {"t": 25.0}}, 36.0) == {"cta": {"t": 25.0}}   # sin la clave, igual


def test_p6_sin_cierre_sus_tiempos_no_encogen_lo_demas(motor):
    """Réplica idéntica P6 (22-dic): con cta.activo false los tiempos del cierre no cuentan al encajar el spec en la voz."""
    spec = {"scenes": [], "cta": {"activo": False, "t": 25.0, "box_at": 25.4, "type_at": 26.0, "dm_at": 26.6}}
    nuevo, factor = motor.adaptar_spec(spec, 12.0)
    assert factor == 1.0 and nuevo == spec
    con, f2 = motor.adaptar_spec({**spec, "cta": {**spec["cta"], "activo": True}}, 12.0)
    assert f2 < 1.0


def test_resto_p1_al_encoger_el_rotulo_encoge_con_lo_demas(motor, plantilla):
    """Réplica idéntica (resto P1, 22-dic): rotulo.desde_s y un hasta en segundos encogen con el mismo factor; no cuentan
    para el factor (hasta puede llegar a 60 s) y «final»/«cierre» no se tocan."""
    spec = {**plantilla, "rotulo": {"desde_s": 2.0, "hasta": 20.0, "size": 64}}
    nuevo, factor = motor.adaptar_spec(spec, 6.7)
    assert 0 < factor < 1
    assert nuevo["rotulo"] == {"desde_s": round(2.0 * factor, 3), "hasta": round(20.0 * factor, 3), "size": 64}
    assert motor.adaptar_spec({**plantilla, "rotulo": {"hasta": "cierre"}}, 6.7)[0]["rotulo"] == {"hasta": "cierre"}
    # Un rótulo largo no hace encoger un spec que ya cabe.
    cabe = {"scenes": [], "rotulo": {"desde_s": 0, "hasta": 60}}
    assert motor.adaptar_spec(cabe, 12.0) == (cabe, 1.0)
