"""Reencuadre 9:16 que sigue la cara (adaptado de worker/video/reframe.py de Content-Dashboard-2, proyecto del dueño).

Las piezas puras se prueban con caras inventadas; el detector YuNet real solo si su modelo está.
"""
from __future__ import annotations

import json
import os
import subprocess
from pathlib import Path

import pytest

from recortar import reencuadre as r


def muestras(cxs, cut_en=()):
    return [r.Sample(t=i / r.SAMPLE_FPS, faces=[] if cx is None else [r.Face(cx=cx, cy=0.4, w=0.1, h=0.18)],
                     cut=i in cut_en) for i, cx in enumerate(cxs)]


def test_tamano_del_recorte():
    assert r.crop_size(1920, 1080) == (608, 1080)
    assert r.crop_size(1080, 1920) == (1080, 1920)  # ya es vertical: todo el cuadro


def test_una_cara_a_la_derecha_lleva_la_camara_a_la_derecha():
    s = muestras([0.8] * 25)
    r.assign_tracks(s)
    objetivos, cortes, cambios = r.choose_targets(s, 0.3164, [])
    camino = r.smooth_path([x.t for x in s], objetivos, cortes, 0.3164)
    assert camino[-1] == pytest.approx(0.8, abs=0.01) and cambios == 0


def test_sin_cara_la_camara_vuelve_al_centro():
    s = muestras([0.8] * 5 + [None] * 30)
    r.assign_tracks(s)
    objetivos, cortes, _ = r.choose_targets(s, 0.3164, [])
    camino = r.smooth_path([x.t for x in s], objetivos, cortes, 0.3164)
    assert camino[-1] == pytest.approx(0.5, abs=0.02)


def test_la_camara_no_salta_salvo_en_corte():
    s = muestras([0.3] * 10 + [0.7] * 20)
    r.assign_tracks(s)
    objetivos, cortes, _ = r.choose_targets(s, 0.3164, [])
    camino = r.smooth_path([x.t for x in s], objetivos, cortes, 0.3164)
    saltos = [abs(b - a) for a, b in zip(camino, camino[1:])]
    assert max(saltos) <= r.MAX_SPEED / r.SAMPLE_FPS + 1e-6
    s2 = muestras([0.3] * 10 + [0.7] * 20, cut_en={10})
    r.assign_tracks(s2)
    o2, c2, _ = r.choose_targets(s2, 0.3164, [])
    camino2 = r.smooth_path([x.t for x in s2], o2, c2, 0.3164)
    assert camino2[10] == pytest.approx(0.7, abs=0.01)  # corte seco


def test_expresion_de_ffmpeg_sigue_los_puntos_clave():
    s = muestras([0.3] * 10 + [0.7] * 20)
    r.assign_tracks(s)
    o, c, _ = r.choose_targets(s, 0.3164, [])
    tiempos = [x.t for x in s]
    puntos = r.keyframes(tiempos, r.smooth_path(tiempos, o, c, 0.3164), c)
    expr = r.crop_x_expression(puntos, 0.0, 1920, 608)
    assert expr.startswith("if(lt(t,") and len(puntos) >= 2
    assert "if(" in expr and expr.count("(") == expr.count(")")


def test_voz_en_tramos():
    spans = r.speech_spans([{"inicio": 0, "fin": 1}, {"inicio": 1.2, "fin": 2}, {"inicio": 5, "fin": 6}])
    assert spans == [(0, 2), (5, 6)]
    assert r.speaking_at(spans, 1.5) and not r.speaking_at(spans, 3.5)


@pytest.mark.lento
def test_detector_real_si_esta_el_modelo():
    modelo = os.environ.get("MCLIPS_YUNET_MODELO")
    if not modelo or not Path(modelo).is_file():
        pytest.skip("define MCLIPS_YUNET_MODELO con la ruta de face_detection_yunet_2026may.onnx")
    det = r.FaceFinder(Path(modelo))
    import numpy as np
    assert det.detect(np.zeros((360, 640, 3), dtype=np.uint8)) == []


def test_muchos_cortes_de_plano_no_cuelgan_los_puntos_clave():
    # Cada corte seco añade 2-3 puntos fijos: con ~60 cortes nunca se bajaba de MAX_KEYFRAMES y el bucle no acababa.
    n = 300
    tiempos = [i / 10 for i in range(n)]
    posiciones = [0.2 if (i // 5) % 2 else 0.8 for i in range(n)]
    cortes = [i > 0 and i % 5 == 0 for i in range(n)]
    puntos = r.keyframes(tiempos, posiciones, cortes)
    assert 2 <= len(puntos) <= r.MAX_KEYFRAMES
    assert puntos[0][0] == 0.0 and puntos[-1][0] == round(tiempos[-1], 3)
