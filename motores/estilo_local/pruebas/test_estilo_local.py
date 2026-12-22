"""Motor estilo_local (CLIP-17): ficha de estilo de un vídeo propio con un vídeo sintético de cortes conocidos."""
from __future__ import annotations

import subprocess
from pathlib import Path

import jsonschema
import pytest

from conftest import ejecutar_motor, esquema, hace_falta, preparar_trabajo

FPS = 30
UN_FOTOGRAMA = 1 / FPS
LARGOS = [1.5, 2.0, 1.7, 1.8]           # cuatro planos fijos, cortes secos entre ellos
CORTES = [1.5, 3.5, 5.2]
FLASH_S = 2.5                           # 2 fotogramas en blanco dentro del segundo plano: no es corte
DURACION = sum(LARGOS)


@pytest.fixture(scope="module")
def video(tmp_path_factory) -> Path:
    hace_falta("ffmpeg")
    carpeta = tmp_path_factory.mktemp("estilo_local")
    # testsrc2 → smptehdbars seguidos el detector de analisis_reel los toma por un zoom (ECC 0,9 en patrones repetidos):
    # límite conocido del detector compartido, no de este motor.
    fuentes = ["testsrc2", "mandelbrot", "smptehdbars", "rgbtestsrc"]
    entradas: list[str] = []
    for f, largo in zip(fuentes, LARGOS):
        entradas += ["-f", "lavfi", "-t", str(largo), "-i", f"{f}=s=360x640:r={FPS}"]
    norma = f"fps={FPS},format=yuv420p,setsar=1,settb=AVTB"
    # Imágenes fijas (el primer fotograma de cada fuente, en bucle): solo cambian en los cortes y el flash.
    grafo = ";".join(
        [f"[{i}]trim=end_frame=1,loop=loop=-1:size=1,trim=duration={l},setpts=N/{FPS}/TB,{norma}[v{i}]" for i, l in enumerate(LARGOS)]
        + ["".join(f"[v{i}]" for i in range(len(LARGOS))) + f"concat=n={len(LARGOS)}:v=1:a=0,"
           f"drawbox=c=white:t=fill:enable='between(t,{FLASH_S - 0.01},{FLASH_S + 0.05})',noise=alls=3:allf=t[v]"]
    )
    destino = carpeta / "video.mp4"
    subprocess.run(["ffmpeg", "-v", "error", "-y", *entradas, "-filter_complex", grafo, "-map", "[v]", "-c:v", "libx264",
                    "-pix_fmt", "yuv420p", "-r", str(FPS), str(destino)], check=True)
    return destino


@pytest.fixture(scope="module")
def corrida(video, tmp_path_factory):
    entrada = preparar_trabajo(tmp_path_factory.mktemp("trabajo"), "estilo_local", {"video": video})
    proc, res = ejecutar_motor("estilo_local", entrada)
    assert proc.returncode == 0, (proc.stderr, res)
    return res


def test_cada_corte_a_un_fotograma_y_el_flash_no_cuenta(corrida):
    d = corrida["datos"]
    assert len(d["cortes"]) == len(CORTES), d["cortes"]
    for c, t in zip(d["cortes"], CORTES):
        assert abs(c["t"] - t) <= UN_FOTOGRAMA + 0.005, (c, t)
        assert c["tipo"] == "duro"
    assert d["flashes"] == [pytest.approx(FLASH_S, abs=UN_FOTOGRAMA)]


def test_ficha_con_ritmo_color_y_encuadre(corrida):
    jsonschema.validate(corrida, esquema("resultado.schema.json"))
    d = corrida["datos"]
    assert d["duracion_s"] == pytest.approx(DURACION, abs=UN_FOTOGRAMA)
    assert d["ritmo"]["plano_medio_s"] == pytest.approx(DURACION / 4, abs=0.01)
    assert d["ritmo"]["tipos_corte"] == {"duro": 1.0}
    assert d["ritmo"]["cortes_al_ritmo"] is False
    assert d["encuadre"] == {"ancho": 360, "alto": 640, "vertical": True}
    for k in ("brillo", "saturacion", "contraste", "calidez"):
        assert -1 <= d["color"][k] <= 1, (k, d["color"])
    assert d["color"]["saturacion"] > 0.2  # barras y patrones de colores vivos
    assert any(a["ruta"].endswith("estilo_local.json") for a in corrida["archivos"])


def test_un_archivo_que_no_es_video_da_video_ilegible(tmp_path):
    falso = tmp_path / "falso.mp4"
    falso.write_text("no soy un vídeo")
    entrada = preparar_trabajo(tmp_path, "estilo_local", {"video": falso})
    proc, res = ejecutar_motor("estilo_local", entrada)
    assert proc.returncode == 1
    assert res["error"]["codigo"] == "video_ilegible"
