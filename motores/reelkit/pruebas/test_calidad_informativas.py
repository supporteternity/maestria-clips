"""D7: medidas que solo informan (calidad.calcular → «informativas»), medidas en el vídeo ya hecho.

No entran en el semáforo: los umbrales están por calibrar con reels reales (docs/INVESTIGACION-cinetic-cuadrantia, D7).
Vídeos de lavfi: estático, con un fotograma blanco suelto, bucle con salto, limpio y con clic al final del audio.
"""
from __future__ import annotations

import json
import subprocess

import pytest

from conftest import hace_falta

from reelkit import calidad as q


def _video(ruta, filtro_v: str = "", fuente: str = "testsrc2=size=270x480:rate=30:d=4", fundido: bool = True):
    audio = "sine=frequency=440:duration=4"
    af = ["-af", "afade=t=out:st=3.4:d=0.5"] if fundido else []
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", fuente, "-f", "lavfi", "-i", audio,
                    *(["-vf", filtro_v] if filtro_v else []), *af, "-shortest", "-c:v", "libx264", "-preset",
                    "ultrafast", "-pix_fmt", "yuv420p", "-c:a", "aac", str(ruta)], check=True)
    return ruta


def _proyecto(carpeta, spec: dict, palabras: int = 0):
    (carpeta / "spec.json").write_text(json.dumps(spec), encoding="utf-8")
    (carpeta / "segments.json").write_text(json.dumps({"speed": 1.0, "segments": [[0.0, 4.0]]}), encoding="utf-8")
    (carpeta / "transcript.json").write_text(json.dumps({"words": [
        {"text": f"p{i}", "start": 0.2 + i * 0.3, "end": 0.4 + i * 0.3} for i in range(palabras)]}), encoding="utf-8")
    return carpeta


def _info(reel, proyecto) -> dict:
    res = q.calcular(reel, proyecto)
    return {m["id"]: m for m in res["informativas"]}


@pytest.fixture(autouse=True)
def _ffmpeg():
    hace_falta("ffmpeg", "ffprobe")


# ------------------------------------------------------------------ umbrales (por calibrar)

@pytest.mark.parametrize("s, estado", [(0, "verde"), (3.5, "verde"), (3.6, "ambar")])
def test_estado_quietud(s, estado):
    assert q.estado_quietud(s) == estado


@pytest.mark.parametrize("salto, mediana, estado", [(2.0, 2.0, "verde"), (2.9, 2.0, "verde"), (3.0, 2.0, "ambar"), (3.1, 2.0, "ambar"),
                                                     (3.2, 4.0, "ambar"), (0.0, 0.0, "verde")])
def test_estado_costura(salto, mediana, estado):
    assert q.estado_costura(salto, mediana) == estado


@pytest.mark.parametrize("dur, palabras, estado", [(2.0, 5, "verde"), (1.0, 5, "ambar"), (0.9, 2, "verde")])
def test_estado_gancho_legible(dur, palabras, estado):
    assert q.estado_gancho_legible(dur, palabras) == estado


# ------------------------------------------------------------------ vídeos de lavfi

def test_video_estatico_da_quietud(tmp_path):
    reel = _video(tmp_path / "reel.mp4", fuente="color=c=gray:size=270x480:rate=30:d=4")
    info = _info(reel, _proyecto(tmp_path, {"loop": False}))
    assert info["quietud"]["estado"] == "ambar" and info["quietud"]["valor"] > 3.5
    assert info["quietud"]["t"] == 0.0
    assert info["quietud"]["texto_es"].startswith("Ventana más quieta: 0,0–")
    assert info["repetidos"]["estado"] == "ambar"


def test_fotograma_blanco_suelto_da_destello(tmp_path):
    reel = _video(tmp_path / "reel.mp4", "drawbox=c=white:t=fill:enable='eq(n,45)'")
    info = _info(reel, _proyecto(tmp_path, {"loop": False}))
    assert info["destellos"]["estado"] == "ambar"
    assert info["destellos"]["t"] == pytest.approx(1.5, abs=0.05)
    assert info["destellos"]["texto_es"] == "Destello en 00:01,5."
    assert info["destellos"]["texto_en"] == "Flash at 00:01.5."


def test_bucle_con_salto_da_aviso(tmp_path):
    reel = _video(tmp_path / "reel.mp4", "drawbox=c=black:t=fill:enable='lt(t,0.5)'")
    info = _info(reel, _proyecto(tmp_path, {}))  # sin «loop»: el kit lo da por activo
    assert info["costura"]["estado"] == "ambar"
    assert info["costura"]["texto_es"] == "El bucle da un salto al volver a empezar."
    assert "cola_audio" not in info  # con bucle el audio no acaba


def test_video_limpio_no_da_avisos(tmp_path):
    reel = _video(tmp_path / "reel.mp4")
    res = q.calcular(reel, _proyecto(tmp_path, {"loop": False, "hook": {"dur": 2.0, "words": 5}}, palabras=8))
    info = {m["id"]: m for m in res["informativas"]}
    assert set(info) == {"quietud", "destellos", "repetidos", "negro", "pico", "cola_audio", "gancho_legible",
                         "primer_vistazo"}
    assert [i for i, m in info.items() if m["estado"] != "verde"] == []
    assert (tmp_path / "primer_vistazo.jpg").stat().st_size > 0
    # Solo informan: el semáforo y las medidas de siempre no las ven.
    assert {m["id"] for m in res["medidas"]}.isdisjoint(info)


def test_cola_del_audio_con_clic(tmp_path):
    reel = _video(tmp_path / "reel.mp4", fundido=False)
    info = _info(reel, _proyecto(tmp_path, {"loop": False}))
    assert info["cola_audio"]["estado"] == "ambar"
    assert info["cola_audio"]["texto_es"] == "Clic al final del audio."


def test_gancho_corto_para_leerlo(tmp_path):
    reel = _video(tmp_path / "reel.mp4")
    info = _info(reel, _proyecto(tmp_path, {"loop": False, "hook": {"dur": 1.0, "words": 6}}, palabras=8))
    assert info["gancho_legible"]["estado"] == "ambar"
    assert info["gancho_legible"]["texto_es"] == "El gancho dura poco para leerlo."


def test_sin_video_todas_sin_medir(tmp_path):
    res = q.calcular(tmp_path / "no-existe.mp4", tmp_path)
    assert res["informativas"] and all(m["estado"] == "sin_medir" for m in res["informativas"])
    for m in res["informativas"]:
        assert {"id", "valor", "estado", "texto_es", "texto_en"} <= set(m)


def _transcripcion(carpeta, desde: float, n: int):
    (carpeta / "transcript.json").write_text(json.dumps({"words": [
        {"text": f"p{i}", "start": desde + i * 0.3, "end": desde + 0.2 + i * 0.3} for i in range(n)]}), encoding="utf-8")


def test_gancho_legible_cuenta_lo_que_se_ve(tmp_path):
    """Revisión D7: el gancho se ve desde el fotograma 0 hasta fin_del_gancho (primera palabra + dur), como el kit."""
    reel = _video(tmp_path / "reel.mp4")
    _proyecto(tmp_path, {"loop": False, "hook": {"dur": 2.0, "words": 8}})
    _transcripcion(tmp_path, 1.0, 9)  # en pantalla 0–3,0 s ≥ 0,3 + 8/3,5
    assert _info(reel, tmp_path)["gancho_legible"]["estado"] == "verde"


def test_gancho_legible_con_cierre_pronto_y_sin_gancho(tmp_path):
    reel = _video(tmp_path / "reel.mp4")
    _proyecto(tmp_path, {"loop": False, "hook": {"dur": 4.0, "words": 3}, "cta": {"t": 1.2, "keyword": "YA"}})
    _transcripcion(tmp_path, 0.2, 6)  # el cierre corta el gancho en 0,9 s
    assert _info(reel, tmp_path)["gancho_legible"]["estado"] == "ambar"
    _proyecto(tmp_path, {"loop": False, "hook": {"dur": 4.0, "words": 3}, "cta": {"t": 0.4, "keyword": "YA"}})
    _transcripcion(tmp_path, 0.2, 6)  # el gancho no llega a salir: no se mide
    assert "gancho_legible" not in _info(reel, tmp_path)


def test_mmss_no_da_60_segundos():
    assert q._mmss(59.97, False) == "01:00.0" and q._mmss(7.44, True) == "00:07,4"


# ------------------------------------------------------------------ A3: negro y pico verdadero (solo informan)

def test_tramo_negro_da_aviso_con_su_segundo(tmp_path):
    reel = _video(tmp_path / "reel.mp4", "drawbox=c=black:t=fill:enable='gte(t,2.5)'")
    info = _info(reel, _proyecto(tmp_path, {"loop": False}))
    assert info["negro"]["estado"] == "ambar"
    assert info["negro"]["t"] == pytest.approx(2.5, abs=0.05)
    assert info["negro"]["valor"] == pytest.approx(1.5, abs=0.1)
    assert info["negro"]["texto_es"] == "1,5 s en negro desde 00:02,5."
    assert info["negro"]["texto_en"] == "1.5 s of black from 00:02.5."


def test_sonido_por_encima_de_menos_1_dbtp(tmp_path):
    reel = tmp_path / "reel.mp4"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "testsrc2=size=270x480:rate=30:d=4", "-f",
                    "lavfi", "-i", "sine=frequency=440:duration=4", "-af", "volume=20dB,afade=t=out:st=3.4:d=0.5",
                    "-shortest", "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-c:a", "aac",
                    str(reel)], check=True)
    info = _info(reel, _proyecto(tmp_path, {"loop": False}))
    assert info["pico"]["estado"] == "ambar" and info["pico"]["valor"] > -1
    assert info["pico"]["texto_es"].startswith("Sonido por encima de −1 dBTP")


def test_audio_en_silencio_no_da_numeros_no_finitos(tmp_path):
    # ebur128 da «Peak: -inf dBFS» con silencio digital: -Infinity no es JSON y el trabajo acababa en cierre_inesperado.
    reel = tmp_path / "reel.mp4"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "testsrc2=size=270x480:rate=30:d=4", "-f",
                    "lavfi", "-i", "anullsrc=r=48000:cl=stereo", "-shortest", "-c:v", "libx264", "-preset",
                    "ultrafast", "-pix_fmt", "yuv420p", "-c:a", "aac", str(reel)], check=True)
    res = q.calcular(reel, _proyecto(tmp_path, {"loop": False}))
    json.dumps(res, allow_nan=False)  # lanza ValueError con -inf o NaN en cualquier medida
    pico = {m["id"]: m for m in res["informativas"]}["pico"]
    assert pico["valor"] is None and pico["estado"] == "verde"
    assert pico["texto_es"] == "Sin sonido: no hay pico." and "inf" not in pico["texto_en"]


def test_sin_cierre_no_se_mide_el_cierre_y_el_gancho_va_hasta_el_final(tmp_path):
    """T5 · P6 (22-dic): con cta.activo false no hay cierre que medir (avisaba en falso con la palabra de la plantilla) y
    cta_inicio es None: el gancho se ve hasta su fin, no hasta un cierre que no sale."""
    reel = _video(tmp_path / "reel.mp4")
    _proyecto(tmp_path, {"loop": False, "hook": {"dur": 4.0, "words": 3},
                         "cta": {"t": 1.2, "keyword": "PALABRA", "activo": False}})
    _transcripcion(tmp_path, 0.2, 6)
    res = q.calcular(reel, tmp_path)
    assert "cierre" not in {m["id"] for m in res["medidas"]}
    assert {m["id"]: m for m in res["informativas"]}["gancho_legible"]["estado"] == "verde"  # con cierre, «ambar»
    _proyecto(tmp_path, {"loop": False, "hook": {"dur": 4.0, "words": 3}, "cta": {"t": 1.2, "keyword": "PALABRA"}})
    assert "cierre" in {m["id"] for m in q.calcular(reel, tmp_path)["medidas"]}
