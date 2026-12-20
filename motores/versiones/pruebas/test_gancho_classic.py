"""Decisión 3.6 (diseño 2026-12-16-ganchos-que-aprenden §5 y §7): `opciones.gancho_aspecto` («maestria» por defecto o
«classic»). Con Classic los ganchos van de 1 a 44 caracteres en 2 líneas de 22 y pegados a la izquierda (x = 6 %).
Las pruebas rápidas usan el HyperFrames falso de test_titulo.py.
"""
from __future__ import annotations

import itertools
import subprocess
import sys
from pathlib import Path

import pytest

from conftest import ejecutar_motor, hace_falta

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
from comun import huella, motor, titulo  # noqa: E402
from versiones import ejecutar as v  # noqa: E402
from test_titulo import FALSO  # noqa: E402

GANCHOS = ["Esto cambia cómo grabas", "Nadie te cuenta este truco", "El error que te cuesta seguidores",
           "Prueba esto antes de grabar", "Así dupliqué mis ventas"]


@pytest.fixture()
def falso(tmp_path):
    ruta = tmp_path / "hf_falso.py"
    ruta.write_text(FALSO.format(python=sys.executable), encoding="utf-8")
    ruta.chmod(0o755)
    return ruta


@pytest.fixture(scope="module")
def clip(tmp_path_factory):
    hace_falta("ffmpeg")
    ruta = tmp_path_factory.mktemp("gc") / "clip.mp4"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "mandelbrot=size=540x960:rate=30",
                    "-f", "lavfi", "-i", "sine=frequency=440:duration=14", "-t", "14", "-c:v", "libx264",
                    "-pix_fmt", "yuv420p", "-c:a", "aac", str(ruta)], check=True)
    return ruta


def test_aspecto_por_defecto_es_maestria():
    assert v.aspecto_de_opciones({}) == "maestria"
    assert v.aspecto_de_opciones({"gancho_aspecto": "classic"}) == "classic"


def test_aspecto_desconocido_da_error_claro():
    with pytest.raises(motor.ErrorMotor) as e:
        v.aspecto_de_opciones({"gancho_aspecto": "neon"})
    assert e.value.codigo == "aspecto_invalido"


def test_con_classic_un_gancho_de_mas_de_44_no_vale():
    largo = GANCHOS[:4] + ["Este gancho es demasiado largo para el aspecto Classic"]
    with pytest.raises(motor.ErrorMotor) as e:
        v.ganchos_de_opciones({"ganchos": largo}, "classic")
    assert e.value.codigo == "ganchos_invalidos"
    assert v.ganchos_de_opciones({"ganchos": largo}) == largo     # con el aspecto de siempre sí vale


@pytest.mark.parametrize("idioma", ["es", "en"])
def test_ganchos_de_un_titulo_largo_caben_en_classic(idioma):
    gs = v.ganchos_de_titulo("Tres errores que frenan tus ventas cada semana sin que te des cuenta", idioma, "classic")
    assert len(set(gs)) == 5
    assert all(len(g) <= titulo.MAX_CLASSIC and titulo.partir_gancho(g) for g in gs), gs


def test_classic_va_a_la_izquierda_tambien_en_franjas():
    r = v.RECETAS[0]
    centrado = v.filtro("franjas_titulo", r, 1080, 1920, (400, 120))
    izquierda = v.filtro("franjas_titulo", r, 1080, 1920, (400, 120), "classic")
    assert f"overlay={(1080 - 400) // 2}:" in centrado
    assert f"overlay={int(1080 * v.ZONA_SEGURA_LADO)}:" in izquierda


def test_cinco_versiones_classic_distintas_y_con_su_aspecto(crear_trabajo, clip, falso, tmp_path):
    hace_falta("ffmpeg", "ffprobe")
    registro = tmp_path / "registro.txt"
    entrada = crear_trabajo("versiones", {"video": clip}, {"ganchos": GANCHOS, "gancho_aspecto": "classic"})
    proc, res = ejecutar_motor("versiones", entrada, {"MCLIPS_HYPERFRAMES": str(falso), "FALSO_REGISTRO": str(registro)})
    assert proc.returncode == 0, (proc.stderr, res)
    vs = res["datos"]["versiones"]
    assert [x["gancho"] for x in vs] == GANCHOS
    assert all(x["gancho_aspecto"] == "classic" for x in vs)
    assert registro.read_text().count("render") == 5
    for a, b in itertools.combinations(vs, 2):
        assert huella.distancia(a["huella_dhash"], b["huella_dhash"]) > 8, (a["numero"], b["numero"])
    # la página de cada gancho lleva la fuente dentro del proyecto (sin red)
    salida = entrada.parent / "salida"
    assert (salida / "titulo" / "gancho_1" / "proyecto" / "assets" / "fonts" / "InstrumentSans.ttf").is_file()
    assert "GRABAS" in (salida / "titulo" / "gancho_1" / "proyecto" / "index.html").read_text(encoding="utf-8")


def test_sin_gancho_el_aspecto_es_null(crear_trabajo, clip):
    hace_falta("ffmpeg", "ffprobe")
    entrada = crear_trabajo("versiones", {"video": clip}, {"gancho_aspecto": "classic"})
    proc, res = ejecutar_motor("versiones", entrada)
    assert proc.returncode == 0, (proc.stderr, res)
    assert all(x["gancho"] is None and x["gancho_aspecto"] is None for x in res["datos"]["versiones"])


@pytest.mark.parametrize("idioma", ["es", "en"])
@pytest.mark.parametrize("texto", ["Inteligenciaartificialgenerativa hoy", "#inteligenciaartificialgenerativa",
                                   "Supercalifragilisticoespialidosoymas"])
def test_una_palabra_mas_larga_que_la_linea_cabe_en_classic(idioma, texto):
    # Una palabra de más de 22 letras no se parte (break_long_words=False): los 5 ganchos fallaban con titulo_invalido.
    gs = v.ganchos_de_titulo(texto, idioma, "classic")
    assert all(len(g) <= titulo.MAX_CLASSIC and titulo.partir_gancho(g) for g in gs), gs
