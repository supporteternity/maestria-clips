"""V2-FR-061: las 5 versiones cambian también el gancho y el orden de la información (método de MaesTrials).

El gancho es el texto que se ve arriba (en la versión «base», solo los 3 primeros segundos, como en MaesTrials). Llega en
`opciones.ganchos` (5 textos distintos) o, si no, sale de `opciones.titulo_texto` con 5 plantillas. Cada uno lo dibuja
HyperFrames (comun/titulo.py). El orden de la información: el clip se parte en tramos (`opciones.tramos` o, sin ellos,
el cierre como último 30 % y lo de antes en 3) y cada versión monta los de antes del cierre en otro orden; el cierre
(CTA y logo) queda siempre al final. Las pruebas rápidas usan el HyperFrames falso de test_titulo.py.
"""
from __future__ import annotations

import subprocess
import sys
from pathlib import Path

import pytest

from conftest import ejecutar_motor, hace_falta

sys.path.insert(0, str(Path(__file__).resolve().parent))
from test_titulo import FALSO  # noqa: E402

GANCHOS = ["Tres errores que frenan tus ventas", "Nadie te dice esto de vender", "¿Vendes poco? Mira esto",
           "El error que cometí 5 años", "Así dupliqué mis ventas"]


@pytest.fixture()
def falso(tmp_path):
    ruta = tmp_path / "hf_falso.py"
    ruta.write_text(FALSO.format(python=sys.executable), encoding="utf-8")
    ruta.chmod(0o755)
    return ruta


@pytest.fixture(scope="module")
def clip(tmp_path_factory):
    hace_falta("ffmpeg")
    ruta = tmp_path_factory.mktemp("go") / "clip.mp4"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "mandelbrot=size=540x960:rate=30",
                    "-f", "lavfi", "-i", "sine=frequency=440:duration=14", "-t", "14", "-c:v", "libx264",
                    "-pix_fmt", "yuv420p", "-c:a", "aac", str(ruta)], check=True)
    return ruta


def duracion(video: Path) -> float:
    salida = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(video)],
                            capture_output=True, text=True).stdout
    return float(salida)


def test_cinco_ordenes_distintos_y_el_primero_es_el_original():
    from versiones import ejecutar as ver  # noqa: PLC0415
    ordenes = ver.ordenes_con_cierre(4)     # 3 tramos y el cierre: el mínimo con 5 órdenes distintos
    assert len(ordenes) == 5 and len({tuple(o) for o in ordenes}) == 5
    assert ordenes[0] == [0, 1, 2, 3] and all(sorted(o) == [0, 1, 2, 3] and o[-1] == 3 for o in ordenes)


def test_ganchos_de_un_titulo_son_cinco_distintos_y_caben():
    from versiones import ejecutar as ver  # noqa: PLC0415
    from comun import titulo  # noqa: PLC0415
    for t in ("Tres errores", "x" * 120):
        g = ver.ganchos_de_titulo(t)
        assert len(g) == 5 and len(set(g)) == 5 and g[0] == t
        assert all(0 < len(x) <= titulo.MAX_CARACTERES for x in g)


def test_tramos_por_defecto_son_tres_iguales():
    from versiones import ejecutar as ver  # noqa: PLC0415
    assert ver.tramos_del_clip({}, 12.0) == [[0.0, 4.0], [4.0, 8.0], [8.0, 12.0]]
    assert ver.tramos_del_clip({"tramos": [[0, 2], [2, 9], [9, 12]]}, 12.0) == [[0.0, 2.0], [2.0, 9.0], [9.0, 12.0]]


@pytest.mark.parametrize("tramos", [[[0, 6], [6, 12]], [[0, 5], [6, 9], [9, 12]], [[0, 5], [5, 4], [4, 12]], "x",
                                    [[0, 5], [5, 9], [9, 30]]])
def test_tramos_mal_dados_dan_error_claro(tramos):
    from versiones import ejecutar as ver  # noqa: PLC0415
    from comun import motor  # noqa: PLC0415
    with pytest.raises(motor.ErrorMotor) as e:
        ver.tramos_del_clip({"tramos": tramos}, 12.0)
    assert e.value.codigo == "tramos_invalidos"


@pytest.mark.parametrize("ganchos", [GANCHOS[:4], GANCHOS[:4] + [GANCHOS[0]], GANCHOS[:4] + [""], "uno"])
def test_ganchos_mal_dados_dan_error_claro(crear_trabajo, clip, ganchos):
    entrada = crear_trabajo("versiones", {"video": clip}, {"ganchos": ganchos})
    proc, res = ejecutar_motor("versiones", entrada)
    assert proc.returncode == 1 and res["error"]["codigo"] == "ganchos_invalidos", res


def test_cinco_versiones_con_gancho_y_orden_de_tramos_distintos(crear_trabajo, clip, falso, tmp_path):
    hace_falta("ffmpeg", "ffprobe")
    registro = tmp_path / "registro.txt"
    entrada = crear_trabajo("versiones", {"video": clip}, {"ganchos": GANCHOS})
    proc, res = ejecutar_motor("versiones", entrada, {"MCLIPS_HYPERFRAMES": str(falso), "FALSO_REGISTRO": str(registro)})
    assert proc.returncode == 0, (proc.stderr, res)
    vs = res["datos"]["versiones"]
    assert [v["gancho"] for v in vs] == GANCHOS
    assert len({tuple(v["cambios"]["orden_tramos"]) for v in vs}) == 5
    assert all(v["cambios"]["orden_tramos"][-1] == 3 for v in vs)    # el cierre, siempre al final
    # sin opciones.tramos ni silencios (seno continuo): cierre = último 30 % (9,8–14) y lo de antes en 3 iguales
    c = 14 * 0.7
    assert res["datos"]["tramos"] == [[0.0, pytest.approx(c / 3, abs=0.01)],
                                      [pytest.approx(c / 3, abs=0.01), pytest.approx(2 * c / 3, abs=0.01)],
                                      [pytest.approx(2 * c / 3, abs=0.01), pytest.approx(c, abs=0.01)],
                                      [pytest.approx(c, abs=0.01), 14.0]]
    assert registro.read_text().count("render") == 5            # un gancho dibujado por versión
    for v in vs:                                                  # reordenar no cambia la duración
        c = v["cambios"]
        esperada = (res["datos"]["duracion_s"] - c["recorte_final_s"]) / c["velocidad"]
        assert abs(duracion(entrada.parent / v["archivo"]) - esperada) < 0.3, v["numero"]


def test_sin_ganchos_salen_del_titulo(crear_trabajo, clip, falso):
    hace_falta("ffmpeg", "ffprobe")
    entrada = crear_trabajo("versiones", {"video": clip}, {"titulo_texto": "Tres errores que frenan tus ventas",
                                                           "tramos": [[0, 3], [3, 7], [7, 10], [10, 14]]})
    proc, res = ejecutar_motor("versiones", entrada, {"MCLIPS_HYPERFRAMES": str(falso)})
    assert proc.returncode == 0, (proc.stderr, res)
    vs = res["datos"]["versiones"]
    assert vs[0]["gancho"] == "Tres errores que frenan tus ventas" and len({v["gancho"] for v in vs}) == 5
    assert len({tuple(v["cambios"]["orden_tramos"]) for v in vs}) == 5
    assert all(sorted(v["cambios"]["orden_tramos"]) == [0, 1, 2, 3] for v in vs)
