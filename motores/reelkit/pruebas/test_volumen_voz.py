"""D3 (20-dic): volumen exacto con loudnorm en dos pasadas y «Limpiar ruido de fondo» (afftdn) opcional."""
from __future__ import annotations

import re
import subprocess
from pathlib import Path

from conftest import hace_falta

# Voz de prueba: tramos de tono con golpes y pausas, más un ruido de fondo suave. 20 s: con una sola pasada loudnorm
# (modo dinámico) se queda en −14,7 LUFS; con dos pasadas, en −14,0.
VOZ = ("aevalsrc='0.3*sin(2*PI*180*t)*(0.3+0.7*lt(mod(t,1.3),0.4))*lt(mod(t,2.7),1.9)"
       "+0.01*(random(0)*2-1)':s=48000:d=20")


def video_con_voz(carpeta: Path) -> Path:
    ruta = carpeta / "crudo.mp4"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "color=c=black:s=320x568:d=20:r=30",
                    "-f", "lavfi", "-i", VOZ, "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "192k",
                    "-shortest", str(ruta)], check=True)
    return ruta


class RkFalso:
    """Lo único que preparar_video usa del kit: detect_speech (aquí, todo el clip es voz)."""

    def detect_speech(self, ruta, noise=None):
        return [[0.0, 20.0]]


def preparar(tmp_path: Path, **kw) -> Path:
    from reelkit import ejecutar  # noqa: PLC0415
    proyecto = tmp_path / "proyecto"
    (proyecto / "assets").mkdir(parents=True)
    ejecutar.preparar_video(RkFalso(), video_con_voz(tmp_path), proyecto, 1.0, **kw)
    return proyecto / "assets" / "talk_tight.mp4"


def lufs(ruta: Path) -> float:
    r = subprocess.run(["ffmpeg", "-hide_banner", "-nostats", "-i", str(ruta), "-af", "ebur128=peak=true", "-f", "null",
                        "-"], capture_output=True, text=True).stderr
    return float(re.findall(r"I:\s+(-?[\d.]+) LUFS", r)[-1])


def rms_en_pausa(ruta: Path) -> float:
    """dB RMS del tramo 2,05–2,65 s, que es pausa (solo ruido de fondo)."""
    r = subprocess.run(["ffmpeg", "-hide_banner", "-nostats", "-ss", "2.05", "-t", "0.6", "-i", str(ruta), "-af",
                        "astats=metadata=0:reset=0", "-f", "null", "-"], capture_output=True, text=True).stderr
    return float(re.findall(r"RMS level dB:\s+(-?[\d.]+|-inf)", r)[-1])


def test_la_voz_queda_a_menos_14_lufs_exactos(tmp_path):
    hace_falta("ffmpeg")
    assert abs(lufs(preparar(tmp_path, volumen=True)) - (-14)) <= 0.3


def test_limpiar_baja_el_ruido_de_las_pausas(tmp_path):
    hace_falta("ffmpeg")
    sin = rms_en_pausa(preparar(tmp_path / "sin", volumen=True))
    con = rms_en_pausa(preparar(tmp_path / "con", volumen=True, limpiar=True))
    assert con <= sin - 6, (sin, con)


def test_sin_volumen_ni_limpiar_el_audio_no_pasa_por_loudnorm(tmp_path):
    """Con la mejora «volumen» apagada (opciones.mejoras) el audio sale como entra, como antes."""
    hace_falta("ffmpeg")
    assert lufs(preparar(tmp_path, volumen=False)) < -17  # la voz de prueba mide −19,6 sin tocar


def test_medir_sonoridad_lee_las_medidas_y_none_con_silencio(tmp_path):
    hace_falta("ffmpeg")
    from reelkit import ejecutar  # noqa: PLC0415
    voz = video_con_voz(tmp_path)
    medidas = ejecutar.medir_sonoridad(voz)
    assert set(medidas) == {"input_i", "input_tp", "input_lra", "input_thresh", "target_offset"}
    assert -40 < medidas["input_i"] < -10
    mudo = tmp_path / "mudo.wav"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo", "-t", "3",
                    str(mudo)], check=True)
    assert ejecutar.medir_sonoridad(mudo) is None


def test_normalizar_medido_usa_las_medidas_en_modo_lineal():
    from reelkit import ejecutar  # noqa: PLC0415
    filtro = ejecutar.normalizar_medido({"input_i": -30.1, "input_tp": -9.2, "input_lra": 4.0, "input_thresh": -40.5,
                                         "target_offset": 0.3})
    assert "measured_I=-30.1:measured_TP=-9.2:measured_LRA=4.0:measured_thresh=-40.5:offset=0.3:linear=true" in filtro
    assert ejecutar.normalizar_medido(None) == ejecutar.NORMALIZAR


def test_el_trabajo_lee_limpiar_audio_del_spec():
    from reelkit import ejecutar  # noqa: PLC0415
    assert ejecutar.limpiar_audio({"limpiar_audio": True}) is True
    for spec in ({}, {"limpiar_audio": False}, {"limpiar_audio": "sí"}):
        assert ejecutar.limpiar_audio(spec) is False


def test_limitar_pico_tambien_va_en_dos_pasadas(tmp_path):
    hace_falta("ffmpeg")
    from reelkit import ejecutar  # noqa: PLC0415
    reel = video_con_voz(tmp_path)
    ejecutar.limitar_pico(reel)
    assert abs(lufs(reel) - (-14)) <= 0.3
