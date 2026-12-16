"""V2-FR-061 (hueco a de la auditoría de la rama v2-versiones-tramos): 5 versiones distintas de verdad.

Con el cierre fijo al final, 3 tramos solo dan 2 órdenes. Por eso:
- Si hay menos de 3 tramos antes del cierre, se parten los de antes del cierre en las pausas del audio (nunca el
  cierre, nunca a menos de TRAMO_MINIMO_S de un borde) hasta tener 3 (3! = 6 órdenes) o hasta que no queden pausas.
- Si aun así no hay 5 órdenes distintos, las versiones se distinguen por su formato y su receta (encuadre, ritmo,
  audio), y el resultado lo dice: datos.ordenes_distintos y un aviso. Nunca dice 5 órdenes si no los hay.
- Ninguna versión pierde el cierre del final y no hay dos versiones iguales (orden + formato + receta).
"""
from __future__ import annotations

import subprocess

import pytest

from conftest import ejecutar_motor, hace_falta


def test_parte_en_una_pausa_un_tramo_de_antes_del_cierre():
    from versiones import ejecutar as ver  # noqa: PLC0415
    assert ver.partir_en_pausas([[0.0, 6.0], [6.0, 10.0], [10.0, 14.0]], [(2.8, 3.2)]) == \
        [[0.0, 3.0], [3.0, 6.0], [6.0, 10.0], [10.0, 14.0]]


def test_nunca_parte_el_cierre_ni_cerca_de_un_borde():
    from versiones import ejecutar as ver  # noqa: PLC0415
    tramos = [[0.0, 6.0], [6.0, 10.0], [10.0, 14.0]]
    # 12 cae en el cierre; 0,2 y 5,9 quedan a menos de TRAMO_MINIMO_S de un borde
    assert ver.partir_en_pausas(tramos, [(11.8, 12.2), (0.1, 0.3), (5.8, 6.0)]) == tramos
    assert ver.partir_en_pausas(tramos, []) == tramos


def test_para_al_tener_tres_tramos_antes_del_cierre_y_elige_el_corte_mas_equilibrado():
    from versiones import ejecutar as ver  # noqa: PLC0415
    tramos = ver.partir_en_pausas([[0.0, 6.0], [6.0, 10.0], [10.0, 14.0]], [(1.0, 1.2), (2.9, 3.1), (7.9, 8.1)])
    assert tramos == [[0.0, 3.0], [3.0, 6.0], [6.0, 10.0], [10.0, 14.0]]
    # con 3 antes del cierre no se toca
    cuatro = [[0.0, 3.0], [3.0, 6.0], [6.0, 10.0], [10.0, 14.0]]
    assert ver.partir_en_pausas(cuatro, [(7.9, 8.1)]) == cuatro


@pytest.mark.parametrize("n", range(3, 9))
def test_ninguna_version_pierde_el_cierre_ni_hay_dos_iguales(n):
    from versiones import ejecutar as ver  # noqa: PLC0415
    ordenes = ver.ordenes_con_cierre(n)
    assert all(o[-1] == n - 1 and sorted(o) == list(range(n)) for o in ordenes)
    firmas = {(tuple(o), f, repr(sorted(r.items()))) for o, f, r in zip(ordenes, ver.FORMATOS, ver.RECETAS)}
    assert len(firmas) == len(ver.FORMATOS)
    assert ver.ordenes_distintos(ordenes) == (2 if n == 3 else 5)


def _clip(ruta, silencio: bool):
    audio = "sine=frequency=440:duration=14"
    filtros = ["-af", "volume=enable='between(t,2.6,3.4)':volume=0"] if silencio else []
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "mandelbrot=size=540x960:rate=30",
                    "-f", "lavfi", "-i", audio, "-t", "14", *filtros, "-c:v", "libx264", "-pix_fmt", "yuv420p",
                    "-c:a", "aac", str(ruta)], check=True)
    return ruta


def test_motor_con_tres_tramos_y_una_pausa_da_cinco_ordenes(crear_trabajo, tmp_path):
    hace_falta("ffmpeg", "ffprobe")
    clip = _clip(tmp_path / "con_pausa.mp4", silencio=True)
    entrada = crear_trabajo("versiones", {"video": clip}, {"tramos": [[0, 6], [6, 10], [10, 14]]})
    proc, res = ejecutar_motor("versiones", entrada)
    assert proc.returncode == 0, (proc.stderr, res)
    d = res["datos"]
    assert len(d["tramos"]) == 4 and d["tramos"][-1] == [10.0, 14.0]
    assert d["tramos"][0][1] == pytest.approx(3.0, abs=0.15)
    assert d["ordenes_distintos"] == 5
    assert len({tuple(v["cambios"]["orden_tramos"]) for v in d["versiones"]}) == 5
    assert all(v["cambios"]["orden_tramos"][-1] == 3 for v in d["versiones"])
    assert not any("órdenes" in a for a in res["avisos"])


def test_motor_con_tres_tramos_sin_pausas_lo_dice_sin_mentir(crear_trabajo, tmp_path):
    hace_falta("ffmpeg", "ffprobe")
    clip = _clip(tmp_path / "sin_pausa.mp4", silencio=False)
    entrada = crear_trabajo("versiones", {"video": clip}, {"tramos": [[0, 6], [6, 10], [10, 14]]})
    proc, res = ejecutar_motor("versiones", entrada)
    assert proc.returncode == 0, (proc.stderr, res)
    d = res["datos"]
    assert len(d["tramos"]) == 3 and d["ordenes_distintos"] == 2
    assert all(v["cambios"]["orden_tramos"][-1] == 2 for v in d["versiones"])
    firmas = {(tuple(v["cambios"]["orden_tramos"]), v["formato"], repr(v["cambios"])) for v in d["versiones"]}
    assert len(firmas) == 5
    assert any("2 órdenes" in a for a in res["avisos"]), res["avisos"]


def test_solo_busca_pausas_si_hacen_falta():
    from versiones import ejecutar as ver  # noqa: PLC0415
    llamadas = []

    def leer():
        llamadas.append(1)
        return [(2.8, 3.2)]

    # con 3 tramos antes del cierre no hace falta buscar silencios (ahorra una pasada de ffmpeg)
    cuatro = {"tramos": [[0, 3], [3, 6], [6, 10], [10, 14]]}
    assert ver.tramos_para_versiones(cuatro, 14.0, leer) == [[0.0, 3.0], [3.0, 6.0], [6.0, 10.0], [10.0, 14.0]]
    assert llamadas == []
    # con 3 tramos dados sí, y se parten en la pausa
    assert len(ver.tramos_para_versiones({"tramos": [[0, 6], [6, 10], [10, 14]]}, 14.0, leer)) == 4
    # sin tramos, los cortes por defecto ya las usan: una sola lectura
    ver.tramos_para_versiones({}, 14.0, leer)
    assert len(llamadas) == 2
