"""HDR a color normal (23-dic, docs/superpowers/specs/2026-12-23-hdr-a-color-normal-design.md)."""
from __future__ import annotations

import subprocess
import sys

import pytest

from conftest import MOTORES, hace_falta

sys.path.insert(0, str(MOTORES))
from comun import color  # noqa: E402

CODIGOS = {"arib-std-b67": 18, "smpte2084": 16}


def test_la_curva_sube_siempre_y_respeta_los_extremos():
    valores = [color.curva(i / 500) for i in range(501)]
    assert valores[0] == 0 and valores[-1] == 1
    assert all(b > a for a, b in zip(valores, valores[1:]))


@pytest.mark.parametrize("trc", CODIGOS)
def test_los_grises_siguen_siendo_grises_y_el_negro_negro(trc):
    for i in range(11):
        r, g, b = color.convertir((i / 10,) * 3, trc)
        assert abs(r - g) < 0.004 and abs(g - b) < 0.004
    assert max(color.convertir((0, 0, 0), trc)) < 0.001


def test_el_cielo_no_se_quema():
    """El blanco de referencia de HLG (75 %) deja sitio encima para las nubes y el sol."""
    blanco = color.convertir((0.75,) * 3, "arib-std-b67")[0]
    nube = color.convertir((0.9,) * 3, "arib-std-b67")[0]
    assert 0.6 < blanco < 0.85 and blanco + 0.08 < nube < 0.98


@pytest.mark.parametrize("trc", CODIGOS)
@pytest.mark.parametrize("carpeta", ["normal", "con espacio, coma; y [corchetes]", "d'arc: dos"])
def test_ffmpeg_convierte_y_etiqueta_bt709(tmp_path, trc, carpeta):
    hace_falta("ffmpeg", "ffprobe")
    origen, destino, tabla = tmp_path / "hdr.mp4", tmp_path / "sdr.mp4", tmp_path / carpeta
    tabla.mkdir()
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "color=c=gray:s=64x64:r=10:d=1", "-c:v", "libx264",
                    "-pix_fmt", "yuv420p", "-bsf:v", f"h264_metadata=colour_primaries=9:transfer_characteristics="
                    f"{CODIGOS[trc]}:matrix_coefficients=9", str(origen)], check=True)
    assert color.transferencia(origen) == trc
    filtro = color.filtro_a_normal(origen, tabla)
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(origen), "-filter_complex", f"[0:v]scale=32:32,{filtro}[v]",
                    "-map", "[v]", "-c:v", "libx264", "-pix_fmt", "yuv420p", str(destino)], check=True)
    etiquetas = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries",
                                "stream=color_range,color_space,color_transfer,color_primaries", "-of", "csv=p=0",
                                str(destino)], capture_output=True, text=True, check=True).stdout.strip()
    assert etiquetas == "tv,bt709,bt709,bt709"
    pixel = subprocess.run(["ffmpeg", "-v", "error", "-i", str(destino), "-frames:v", "1", "-pix_fmt", "rgb24", "-f",
                            "rawvideo", "-"], capture_output=True, check=True).stdout[:3]
    esperado = color.convertir((128 / 255,) * 3, trc)[0] * 255
    assert all(abs(p - esperado) <= 4 for p in pixel), (list(pixel), esperado)


def test_un_video_normal_no_lleva_filtro(tmp_path):
    hace_falta("ffmpeg", "ffprobe")
    v = tmp_path / "v.mp4"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "testsrc=s=64x64:d=1", str(v)], check=True)
    assert color.filtro_a_normal(v, tmp_path) == ""
    assert not list(tmp_path.glob("*.cube"))
    assert color.transferencia(tmp_path / "no-existe.mp4") == ""
