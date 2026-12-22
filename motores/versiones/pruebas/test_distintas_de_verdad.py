"""Tanda 3 §14 (auditoría 18-dic, hallazgo 5): las 5 versiones son distintas de verdad.

- Se comparan también con una huella amplia de 8 fotogramas (no solo la de 2 de la app, que no cambia).
- El audio cambia además de tono (0,96–1,04, uno distinto por versión; la base sin tocar) sin cambiar la duración.
"""
from __future__ import annotations

import itertools
import subprocess

import numpy as np
import pytest

from comun import huella
from conftest import ejecutar_motor, hace_falta


def test_huella_amplia_reparte_8_fotogramas_entre_el_10_y_el_90_por_ciento():
    from versiones import ejecutar as ver  # noqa: PLC0415
    s = ver.segundos_amplios(20.0)
    assert len(s) == 8
    assert s[0] == pytest.approx(2.0) and s[-1] == pytest.approx(18.0)
    assert s == sorted(s) and len(set(s)) == 8


def test_cada_receta_tiene_su_tono_y_la_base_ninguno():
    from versiones import ejecutar as ver  # noqa: PLC0415
    tonos = [r["tono"] for r in ver.RECETAS]
    assert tonos[0] == 1.0
    assert len(set(tonos)) == 5
    assert all(0.96 <= t <= 1.04 and t != 1.0 for t in tonos[1:])


def test_el_filtro_de_audio_cambia_el_tono_sin_cambiar_la_duracion():
    from versiones import ejecutar as ver  # noqa: PLC0415
    f = ver.filtro_audio({"audio": "volume=1.0", "tono": 1.04, "velocidad": 1.08})
    assert "asetrate=48000*1.04" in f and "aresample=48000" in f
    # la duración solo la cambia la velocidad: atempo = velocidad / tono
    assert f"atempo={1.08 / 1.04:.6f}" in f


def _frecuencia(video, tmp_path) -> float:
    crudo = tmp_path / "a.f32"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(video), "-t", "4", "-ac", "1", "-ar", "48000", "-f", "f32le",
                    str(crudo)], check=True)
    x = np.fromfile(crudo, dtype=np.float32)
    espectro = np.abs(np.fft.rfft(x * np.hanning(len(x))))
    return float(np.fft.rfftfreq(len(x), 1 / 48000)[int(np.argmax(espectro))])


def test_motor_versiones_distintas_con_8_fotogramas_y_con_otro_tono(crear_trabajo, tmp_path):
    hace_falta("ffmpeg", "ffprobe")
    clip = tmp_path / "clip.mp4"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "mandelbrot=size=540x960:rate=30",
                    "-f", "lavfi", "-i", "sine=frequency=440:duration=14", "-t", "14", "-c:v", "libx264",
                    "-pix_fmt", "yuv420p", "-c:a", "aac", str(clip)], check=True)
    entrada = crear_trabajo("versiones", {"video": clip}, {})
    proc, res = ejecutar_motor("versiones", entrada)
    assert proc.returncode == 0, (proc.stderr, res)
    vs = res["datos"]["versiones"]
    assert all(len(v["huella_amplia"]) == 8 for v in vs)
    for a, b in itertools.combinations(vs, 2):
        assert not huella.mismo_video(a["huella_amplia"], b["huella_amplia"]), (a["numero"], b["numero"])
    from versiones import ejecutar as ver  # noqa: PLC0415
    assert [v["cambios"]["tono"] for v in vs] == [r["tono"] for r in ver.RECETAS]
    # 440 Hz × tono (la velocidad no cambia el tono: atempo lo conserva)
    frecuencias = [_frecuencia(entrada.parent / v["archivo"], tmp_path) for v in vs]
    for v, hz in zip(vs, frecuencias):
        assert hz == pytest.approx(440 * v["cambios"]["tono"], rel=0.01), (v["numero"], hz)
    assert len({round(h) for h in frecuencias}) == 5
    # D10: el resultado dice cuántas son distintas de verdad (signature + dHash)
    assert res["datos"]["distintas_de_verdad"]["distintas"] == 5
    assert res["datos"]["distintas_de_verdad"]["pares_parecidos"] == []
    # B1 · CLIP-15: cada versión dice si su audio es distinto del de las demás; los landmarks no van en el resultado
    # (revisión final: pesaban ~23 KB por versión en trabajo.resultado_json y la app no los lee)
    assert all("huella_audio" not in v and isinstance(v["audio_distinto"]["distinto"], bool) for v in vs)
    audio = res["datos"]["distintas_de_verdad"]["audio"]
    assert audio["umbral"] == huella.UMBRAL_AUDIO and audio["metodo"] == "landmarks"
    assert [a["numero"] for a in audio["versiones"]] == [1, 2, 3, 4, 5]
    assert [a for a in audio["versiones"]] == [{"numero": v["numero"], **v["audio_distinto"]} for v in vs]


def test_audio_de_versiones_marca_las_que_comparten_audio():
    """B1: «distinto» si su audio no se parece (umbral de comun.huella) al de ninguna otra; parecido = el mayor."""
    from versiones import ejecutar as ver  # noqa: PLC0415
    a = [(t << 20) | 100 for t in range(50)]
    b = [(t << 20) | 200 for t in range(50)]
    r = ver.audio_de_versiones([a, b, list(a)])
    assert r == [{"distinto": False, "parecido": 1.0}, {"distinto": True, "parecido": 0.0},
                 {"distinto": False, "parecido": 1.0}]
    assert ver.audio_de_versiones([None, None]) == [None, None]
