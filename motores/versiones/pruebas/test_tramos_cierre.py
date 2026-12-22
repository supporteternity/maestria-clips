"""V2-FR-061 (hallazgo 6 de la auditoría del 16-dic): reordenar los tramos no rompe el reel.

- El último tramo es el cierre (CTA y logo): queda SIEMPRE al final; solo se reordenan los anteriores.
- Con `opciones.tramos` (límites de frase que manda la app) se usan esos; el último se alarga hasta el final del clip.
- Sin tramos, cortes razonables: el cierre es el último 30 % entero y el resto se parte en 3, con los cortes llevados a
  un silencio cercano si lo hay (para no partir una frase).
- Los ganchos salen en el idioma de la marca (`opciones.idioma`) si llega; sin él, en español, como antes.
"""
from __future__ import annotations

import re
import subprocess
import sys
from pathlib import Path

import pytest

from conftest import ejecutar_motor, hace_falta

sys.path.insert(0, str(Path(__file__).resolve().parent))
from test_titulo import FALSO  # noqa: E402


def test_el_cierre_queda_siempre_al_final():
    from versiones import ejecutar as ver  # noqa: PLC0415
    for n in range(3, 9):
        ordenes = ver.ordenes_con_cierre(n)
        assert len(ordenes) == 5 and all(o[-1] == n - 1 and sorted(o) == list(range(n)) for o in ordenes), n
        assert ordenes[0] == list(range(n))
    for n in range(4, 9):  # con 3 tramos o más antes del cierre, 5 órdenes distintos
        assert len({tuple(o) for o in ver.ordenes_con_cierre(n)}) == 5, n


def test_con_tres_tramos_solo_hay_dos_ordenes_y_se_repiten():
    from versiones import ejecutar as ver  # noqa: PLC0415
    assert ver.ordenes_con_cierre(3) == [[0, 1, 2], [1, 0, 2], [0, 1, 2], [1, 0, 2], [0, 1, 2]]


def test_tramos_por_defecto_sin_silencios_dejan_el_cierre_entero():
    from versiones import ejecutar as ver  # noqa: PLC0415
    tramos = ver.tramos_por_defecto(20.0, [])
    assert tramos == [[0.0, pytest.approx(14 / 3, abs=0.01)], [pytest.approx(14 / 3, abs=0.01), pytest.approx(28 / 3, abs=0.01)],
                      [pytest.approx(28 / 3, abs=0.01), 14.0], [14.0, 20.0]]


def test_tramos_por_defecto_cortan_en_un_silencio_cercano():
    from versiones import ejecutar as ver  # noqa: PLC0415
    # cortes ideales 4,67 / 9,33 / 14: hay silencios en 5,0–5,4, en 9,0–9,2 y en 13,0–13,4 (antes del cierre)
    tramos = ver.tramos_por_defecto(20.0, [(5.0, 5.4), (9.0, 9.2), (13.0, 13.4), (17.0, 17.5)])
    assert [t[1] for t in tramos] == [5.2, 9.1, 13.2, 20.0]
    assert tramos[0][0] == 0.0 and all(a[1] == b[0] for a, b in zip(tramos, tramos[1:]))


def test_el_corte_del_cierre_solo_se_adelanta():
    from versiones import ejecutar as ver  # noqa: PLC0415
    # el silencio después del corte del cierre (14,6) se ignora: el cierre no se parte
    tramos = ver.tramos_por_defecto(20.0, [(14.4, 14.8)])
    assert tramos[-1] == [14.0, 20.0]


def test_silencio_lejano_no_mueve_el_corte():
    from versiones import ejecutar as ver  # noqa: PLC0415
    tramos = ver.tramos_por_defecto(20.0, [(7.0, 7.2)])
    assert [round(t[1], 2) for t in tramos] == [4.67, 9.33, 14.0, 20.0]


def test_tramos_dados_que_no_llegan_al_final_alargan_el_cierre():
    from versiones import ejecutar as ver  # noqa: PLC0415
    assert ver.tramos_del_clip({"tramos": [[0, 3], [3, 7], [7, 10], [10, 12.5]]}, 14.0)[-1] == [10.0, 14.0]


def test_ganchos_en_ingles_si_la_marca_es_en():
    from versiones import ejecutar as ver  # noqa: PLC0415
    g = ver.ganchos_de_titulo("Three sales mistakes", "en")
    assert g[0] == "Three sales mistakes" and len(set(g)) == 5 and all("Three sales mistakes" in x for x in g)
    assert not any("Nadie" in x or "¿" in x for x in g)
    assert ver.ganchos_de_titulo("Tres errores", "es-ES") == ver.ganchos_de_titulo("Tres errores")


@pytest.mark.parametrize("idioma", ["fr", 3, ""])
def test_idioma_desconocido_da_error_claro(idioma):
    from versiones import ejecutar as ver  # noqa: PLC0415
    from comun import motor  # noqa: PLC0415
    with pytest.raises(motor.ErrorMotor) as e:
        ver.idioma_de_opciones({"idioma": idioma})
    assert e.value.codigo == "idioma_invalido"


@pytest.mark.parametrize("idioma,esperado", [(None, "es"), ("neutro", "es"), ("latino", "es"), ("es-ES", "es"), ("en", "en")])
def test_idiomas_de_la_marca(idioma, esperado):
    from versiones import ejecutar as ver  # noqa: PLC0415
    assert ver.idioma_de_opciones({} if idioma is None else {"idioma": idioma}) == esperado


@pytest.fixture(scope="module")
def clip(tmp_path_factory):
    hace_falta("ffmpeg")
    ruta = tmp_path_factory.mktemp("tc") / "clip.mp4"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "mandelbrot=size=540x960:rate=30",
                    "-f", "lavfi", "-i", "sine=frequency=440:duration=14", "-t", "14", "-c:v", "libx264",
                    "-pix_fmt", "yuv420p", "-c:a", "aac", str(ruta)], check=True)
    return ruta


def test_motor_con_tramos_de_frase_deja_el_cierre_al_final(crear_trabajo, clip, tmp_path):
    hace_falta("ffmpeg", "ffprobe")
    falso = tmp_path / "hf_falso.py"
    falso.write_text(FALSO.format(python=sys.executable), encoding="utf-8")
    falso.chmod(0o755)
    entrada = crear_trabajo("versiones", {"video": clip}, {"titulo_texto": "Three sales mistakes", "idioma": "en",
                                                           "tramos": [[0, 2.5], [2.5, 6], [6, 9.5], [9.5, 13]]})
    proc, res = ejecutar_motor("versiones", entrada, {"MCLIPS_HYPERFRAMES": str(falso)})
    assert proc.returncode == 0, (proc.stderr, res)
    vs = res["datos"]["versiones"]
    assert res["datos"]["tramos"][-1] == [9.5, 14.0]
    assert all(v["cambios"]["orden_tramos"][-1] == 3 for v in vs)
    assert len({tuple(v["cambios"]["orden_tramos"]) for v in vs}) == 5
    assert all("Three sales mistakes" in v["gancho"] for v in vs) and not any("Nadie" in v["gancho"] for v in vs)


def test_motor_sin_tramos_deja_el_cierre_al_final(crear_trabajo, clip):
    hace_falta("ffmpeg", "ffprobe")
    entrada = crear_trabajo("versiones", {"video": clip}, {})
    proc, res = ejecutar_motor("versiones", entrada)
    assert proc.returncode == 0, (proc.stderr, res)
    tramos = res["datos"]["tramos"]
    assert len(tramos) == 4 and tramos[-1] == [pytest.approx(9.8, abs=0.01), 14.0]
    assert all(v["cambios"]["orden_tramos"][-1] == 3 for v in res["datos"]["versiones"])


def test_motor_idioma_invalido(crear_trabajo, clip):
    entrada = crear_trabajo("versiones", {"video": clip}, {"titulo_texto": "Hola", "idioma": "fr"})
    proc, res = ejecutar_motor("versiones", entrada)
    assert proc.returncode == 1 and res["error"]["codigo"] == "idioma_invalido", res


def test_audio_mas_corto_que_la_imagen_no_se_desfasa(tmp_path):
    """L10 (auditoría 21-dic): un clip de 3 s con solo 1 s de voz. Al reordenar, cada trozo de audio se rellena con
    silencio hasta lo que dura su imagen: la voz sigue con su imagen y el audio dura lo mismo que el vídeo."""
    hace_falta("ffmpeg", "ffprobe")
    from versiones import ejecutar as ver  # noqa: PLC0415
    clip, sale = tmp_path / "clip.mp4", tmp_path / "sale.mp4"
    subprocess.run(["ffmpeg", "-v", "error", "-f", "lavfi", "-i", "color=c=gray:s=64x64:d=3:r=25", "-f", "lavfi",
                    "-i", "sine=f=440:d=1", "-c:v", "libx264", "-c:a", "aac", "-t", "3", "-y", str(clip)], check=True)
    grafo = ver.montaje([[0.0, 1.5], [1.5, 3.0]], [1, 0], 3.0, True)
    subprocess.run(["ffmpeg", "-v", "error", "-i", str(clip), "-filter_complex", grafo, "-map", "[src]", "-map",
                    "[srca]", "-y", str(sale)], check=True)

    def dura(flujo: str) -> float:
        return float(subprocess.run(["ffprobe", "-v", "error", "-select_streams", flujo, "-show_entries",
                                     "stream=duration", "-of", "csv=p=0", str(sale)],
                                    capture_output=True, text=True, check=True).stdout.strip())
    assert abs(dura("a") - dura("v")) < 0.1, (dura("a"), dura("v"))
    # la voz (primer segundo del clip) suena con su imagen, que ahora va de 1,5 a 3 s
    vol = subprocess.run(["ffmpeg", "-v", "info", "-ss", "0", "-t", "1.4", "-i", str(sale), "-vn", "-af", "volumedetect",
                          "-f", "null", "-"], capture_output=True, text=True).stderr
    hallado = re.search(r"max_volume: (-?[\d.]+|-inf) dB", vol)
    assert hallado and float(hallado.group(1)) < -60, vol[-400:]
