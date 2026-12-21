"""D8 (plan 2026-12-20-integracion-repos) y R7 del front fácil: la música empieza en su parte fuerte (la ventana de
4 compases que más suena), el bucle se corta en un compás con fundido de 28 ms y los golpes quedan en
music.beats.json. Clics sintéticos a 120 bpm (lavfi): nada de terceros."""
from __future__ import annotations

import json
import subprocess

import numpy as np
import pytest

from conftest import hace_falta
from reelkit import calidad, ejecutar, ritmo


@pytest.fixture(scope="module")
def clics_fuertes(tmp_path_factory):
    """120 bpm, primer golpe en 0,25 s, 20 s; del compás 4 al 7 (8,25–16,25 s) los golpes suenan el triple."""
    hace_falta("ffmpeg")
    ruta = tmp_path_factory.mktemp("fuerte") / "clics.wav"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i",
                    "aevalsrc='(0.3+0.6*between(t,8.25,16.2))*(random(0)*2-1)*exp(-mod(t-0.25+5,0.5)/0.01)"
                    "*gte(t,0.25)':s=44100:d=20", str(ruta)], check=True)
    return ruta


class _Ctx:
    def __init__(self, musica):
        self.entrada, self.avisos, self._m = {"entradas": {"musica": "m"}}, [], musica

    def ruta_entrada(self, _clave):
        return self._m

    def aviso(self, texto):
        self.avisos.append(texto)


def _pcm(ruta, sr=44100):
    out = subprocess.run(["ffmpeg", "-v", "error", "-i", str(ruta), "-ac", "1", "-ar", str(sr), "-f", "f32le", "-"],
                         capture_output=True, check=True).stdout
    return np.frombuffer(out, dtype="<f4")


def test_ventana_fuerte_da_los_4_compases_que_mas_suenan(clics_fuertes):
    assert ritmo.ventana_fuerte(str(clics_fuertes), 120, 0.25) == pytest.approx(8.25, abs=0.01)
    # si la pista no da para 4 compases, desde el primer golpe
    assert ritmo.ventana_fuerte(str(clics_fuertes), 120, 0.25, compases=20) == pytest.approx(0.25, abs=0.01)


def test_por_defecto_la_musica_empieza_en_su_parte_fuerte(tmp_path, clics_fuertes):
    s = ejecutar.preparar_musica(_Ctx(clics_fuertes), {}, tmp_path, 10.0)
    # el bucle empieza 30 ms antes del primer golpe: la ventana fuerte cae 8 s después de ese golpe
    assert s["music"]["media_start"] == pytest.approx(8.0 + ejecutar.PREVIO_GOLPE_S, abs=0.04)
    golpes = json.loads((tmp_path / "music.beats.json").read_text(encoding="utf-8"))
    assert golpes["bpm"] == pytest.approx(120, abs=0.5)
    g = golpes["golpes"]
    # reloj del reel: un golpe cada 0,5 s desde el arranque, hasta cubrir el reel
    assert g[0] == pytest.approx(0.0, abs=0.04) and np.allclose(np.diff(g), 60 / golpes["bpm"], atol=0.002)
    assert g[-1] >= 10.0 - 0.5


def test_musica_desde_el_inicio(tmp_path, clics_fuertes):
    spec = {"audio": {"musica_desde": "inicio"}, "ritmo": {"cortes_al_ritmo": True}}
    s = ejecutar.preparar_musica(_Ctx(clics_fuertes), spec, tmp_path, 10.0)
    assert s["music"]["media_start"] == 0
    # sin recortar: suena desde el principio real de la pista (el primer golpe sigue en 0,25 s) y la pista entera en bucle
    x = _pcm(tmp_path / ejecutar.MUSICA_SRC)
    primero = int(np.argmax(np.abs(x) > 0.1)) / 44100
    assert primero == pytest.approx(0.25, abs=0.02)
    assert s["music"]["pulso"]["fase"] == pytest.approx(0.25, abs=0.02)
    assert s["music"]["pulso"]["vuelta_s"] == pytest.approx(20.0, abs=0.05)
    g = json.loads((tmp_path / "music.beats.json").read_text(encoding="utf-8"))["golpes"]
    assert g[0] == pytest.approx(0.25, abs=0.02) and g[-1] >= 10.0 - 0.5


def test_el_bucle_se_corta_en_un_compas_con_fundido(tmp_path, clics_fuertes):
    s = ejecutar.preparar_musica(_Ctx(clics_fuertes), {"ritmo": {"cortes_al_ritmo": True}}, tmp_path, 10.0)
    pulso = s["music"]["pulso"]
    assert pulso["vuelta_s"] == pytest.approx(18.0, abs=0.02)  # 9 compases enteros de 2 s
    assert pulso["fase"] == pytest.approx(ejecutar.PREVIO_GOLPE_S, abs=0.04)
    x = _pcm(tmp_path / ejecutar.MUSICA_SRC)
    # cubre desde media_start todo el reel y el margen
    assert len(x) / 44100 >= s["music"]["media_start"] + 10.0 + ejecutar.MARGEN_MUSICA - 0.1
    vuelta = int(pulso["vuelta_s"] * 44100)
    # en la costura, fundido: casi nada en los 5 ms de cada lado; justo después llega el golpe de la vuelta
    assert np.abs(x[vuelta - 220:vuelta + 220]).max() < 0.05
    assert np.abs(x[vuelta + 1100:vuelta + 2600]).max() > 0.1
    # la rejilla sigue igual tras la vuelta: el pulso de music.m4a vuelve a medir 120 bpm
    assert ritmo.medir(str(tmp_path / ejecutar.MUSICA_SRC))["bpm"] == pytest.approx(120, abs=0.5)


def test_sin_pulso_la_musica_va_como_siempre(tmp_path):
    hace_falta("ffmpeg")
    pista = tmp_path / "tono.wav"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "sine=frequency=220:duration=3", str(pista)],
                   check=True)
    s = ejecutar.preparar_musica(_Ctx(pista), {}, tmp_path, 8.0)
    assert s["music"]["media_start"] == 0
    assert not (tmp_path / "music.beats.json").exists()


@pytest.mark.parametrize("cortes, golpes, esperado", [
    ([1.02, 2.3, 3.49], [0.0, 0.5, 1.0, 1.5, 2.0, 2.5, 3.0, 3.5], (2, 3)),
    ([], [0.0, 0.5], (0, 0)),
])
def test_cortes_en_el_golpe(cortes, golpes, esperado):
    assert calidad.cortes_en_golpe(cortes, golpes) == esperado


def test_la_calidad_informa_de_los_cortes_en_el_golpe(tmp_path, monkeypatch):
    (tmp_path / "music.beats.json").write_text(json.dumps({"bpm": 120, "golpes": [0.0, 0.5, 1.0, 1.5]}))
    monkeypatch.setattr(calidad, "cortes_del_reel", lambda _reel: [0.52, 1.2])
    info = calidad.cortes_al_golpe(tmp_path / "reel.mp4", tmp_path)
    assert info["id"] == "cortes_golpe" and info["valor"] == 1 and info["estado"] == calidad.VERDE
    assert info["texto_es"] == "Cortes en el golpe: 1 de 2." and info["texto_en"] == "Cuts on the beat: 1 of 2."
    # sin cortes en el reel, «0 de 0» no informa de nada: no sale
    monkeypatch.setattr(calidad, "cortes_del_reel", lambda _reel: [])
    assert calidad.cortes_al_golpe(tmp_path / "reel.mp4", tmp_path) is None
    # sin golpes (sin música o sin pulso), no sale
    (tmp_path / "music.beats.json").unlink()
    assert calidad.cortes_al_golpe(tmp_path / "reel.mp4", tmp_path) is None
