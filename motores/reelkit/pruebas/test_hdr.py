"""HDR (23-dic): el clip y los planos de apoyo de un iPhone entran en el proyecto en color normal; en HDR, HyperFrames no
mezcla los subtítulos «diferencia» con el vídeo (letras gris plano, prueba real del Estilo 14)."""
from __future__ import annotations

import subprocess
import sys
from types import SimpleNamespace

import pytest

from conftest import MOTORES, hace_falta

sys.path.insert(0, str(MOTORES))
from comun import color  # noqa: E402
from reelkit import ejecutar  # noqa: E402


@pytest.fixture()
def hlg(tmp_path):
    hace_falta("ffmpeg", "ffprobe")
    ruta = tmp_path / "hlg.mp4"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "testsrc=s=180x320:r=30:d=3", "-f", "lavfi", "-i",
                    "sine=d=3", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-bsf:v",
                    "h264_metadata=colour_primaries=9:transfer_characteristics=18:matrix_coefficients=9", str(ruta)], check=True)
    assert color.transferencia(ruta) == "arib-std-b67"
    return ruta


@pytest.mark.parametrize("alejar", [None, 0.7])
def test_el_clip_hdr_entra_en_color_normal(tmp_path, hlg, alejar):
    (tmp_path / "assets").mkdir()
    rk = SimpleNamespace(detect_speech=lambda *a, **k: [[0.2, 1.2], [1.5, 2.6]])
    assert ejecutar.preparar_video(rk, hlg, tmp_path, 1.08, alejar=alejar) == 2
    assert color.transferencia(tmp_path / "assets" / "talk_tight.mp4") == "bt709"


def test_el_apoyo_hdr_entra_en_color_normal_y_el_normal_se_copia_tal_cual(tmp_path, hlg, clip_sintetico):
    ejecutar.copiar_broll({"broll_0": hlg, "broll_1": clip_sintetico}, tmp_path)
    broll = tmp_path / "assets" / "broll"
    assert color.transferencia(broll / "broll_0.mp4") == "bt709"
    assert (broll / "broll_1.mp4").read_bytes() == clip_sintetico.read_bytes()
