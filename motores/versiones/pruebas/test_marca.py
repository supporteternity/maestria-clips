"""Diseño 2026-12-18 §3.1 «Títulos de las versiones»: opciones.marca = {accent, letra?}.

El subrayado de «titulo_subrayado» y el resaltado del título (comun/titulo.py) usan el acento de la marca. La letra de la
marca entra si es una de las 13 de la app o Instrument Sans; si no, la de hoy. Todas van en el repo (comun/letras y
comun/fuentes) y la página las declara con @font-face, así que HyperFrames no pide nada a Google Fonts (regla 2). Sin
marca, como hoy.
"""
from __future__ import annotations

import sys
from pathlib import Path

import pytest

from comun import motor, titulo
from conftest import ejecutar_motor, hace_falta

sys.path.insert(0, str(Path(__file__).resolve().parent))
from test_titulo import FALSO  # noqa: E402


def ver():
    from versiones import ejecutar  # noqa: PLC0415
    return ejecutar


def test_sin_marca_el_html_del_titulo_es_el_de_hoy():
    for aspecto in titulo.ASPECTOS:
        assert titulo.html_titulo("Tres claves", 864, aspecto, None) == titulo.html_titulo("Tres claves", 864, aspecto)


def test_el_resaltado_del_titulo_maestria_usa_el_acento():
    html = titulo.html_titulo("Tres claves", 864, "maestria", {"accent": "#FFD400"})
    assert "#FFD400" in html
    assert 'font-family:"Inter"' in html  # sin letra, la de hoy


def test_con_classic_la_caja_es_del_acento_y_el_texto_se_lee_encima():
    claro = titulo.html_titulo("Tres claves", 864, "classic", {"accent": "#FFD400"})
    assert "background:#FFD400" in claro and "color:#111" in claro
    oscuro = titulo.html_titulo("Tres claves", 864, "classic", {"accent": "#1F3A8A"})
    assert "background:#1F3A8A" in oscuro and "color:#fff" in oscuro


def test_texto_sobre_el_acento_segun_su_luminancia():
    assert titulo.texto_sobre("#FFFFFF") == "#111"
    assert titulo.texto_sobre("#00E5FF") == "#111"
    assert titulo.texto_sobre("#000000") == "#fff"
    assert titulo.texto_sobre("#1F7AF5") == "#fff"


def test_la_letra_de_la_marca_por_nombre_si_hyperframes_la_trae_o_del_repo():
    """D6: las letras que admite la app (replica.FUENTES) van en el repo (comun/letras) y la página las declara con
    @font-face; Instrument Sans, en comun/fuentes. Cualquier otra cae a la de serie (Inter con «maestria», Instrument Sans
    con Classic)."""
    dentro = titulo.html_titulo("Tres claves", 864, "maestria", {"accent": "#1F7AF5", "letra": "Instrument Sans"})
    assert 'font-family:"InstrumentSans"' in dentro and "assets/fonts/InstrumentSans.ttf" in dentro
    oswald = titulo.html_titulo("Tres claves", 864, "maestria", {"accent": "#1F7AF5", "letra": "Oswald"})
    assert 'font-family:"Oswald",sans-serif' in oswald and "assets/fonts/oswald/" in oswald
    classic = titulo.html_titulo("Tres claves", 864, "classic", {"accent": "#1F7AF5", "letra": "League Gothic"})
    assert 'font-family:"League Gothic",sans-serif' in classic and "assets/fonts/league-gothic/" in classic
    otra = titulo.html_titulo("Tres claves", 864, "maestria", {"accent": "#1F7AF5", "letra": "Comic Sans"})
    assert "Comic Sans" not in otra and 'font-family:"Inter"' in otra
    assert titulo.fuente_de({"letra": "Instrument Sans"}, "maestria") == titulo.FUENTE_CLASSIC
    assert titulo.fuente_de({"letra": "Oswald"}, "maestria") is None
    assert titulo.fuente_de({"letra": "Oswald"}, "classic") is None
    assert titulo.fuente_de({"letra": "Comic Sans"}, "classic") == titulo.FUENTE_CLASSIC
    assert titulo.fuente_de(None, "classic") == titulo.FUENTE_CLASSIC


def test_las_letras_de_la_app_del_reelkit_y_del_titulo_son_las_mismas():
    """D6: la lista de la app (app/src/lib/replica.ts FUENTES), la del reelkit (estilo.FUENTES) y la del título no se
    separan: una marca con una letra de la app la ve también en el título de las versiones."""
    import importlib.util  # noqa: PLC0415
    import re  # noqa: PLC0415
    raiz = Path(__file__).resolve().parents[3]
    app = re.search(r"export const FUENTES = \[(.*?)\] as const", (raiz / "app/src/lib/replica.ts").read_text(encoding="utf-8"))
    de_la_app = tuple(re.findall(r'"([^"]+)"', app.group(1)))
    spec = importlib.util.spec_from_file_location("estilo_reelkit", raiz / "motores/reelkit/kit/engine/estilo.py")
    estilo = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(estilo)
    assert de_la_app == tuple(estilo.FUENTES) == tuple(titulo.LETRAS_DE_HYPERFRAMES)


@pytest.mark.parametrize("marca", ["#FFD400", {"accent": "amarillo"}, {"accent": "#FFD400", "letra": 3}, {}])
def test_marca_invalida_da_opciones_invalidas(marca):
    with pytest.raises(motor.ErrorMotor) as e:
        ver().marca_de_opciones({"marca": marca})
    assert e.value.codigo == "opciones_invalidas"


def test_sin_marca_none_y_con_marca_tal_cual():
    v = ver()
    assert v.marca_de_opciones({}) is None
    assert v.marca_de_opciones({"marca": {"accent": "#ffd400", "letra": "Inter"}}) == {"accent": "#ffd400", "letra": "Inter"}


def test_el_subrayado_es_del_acento_y_sin_marca_blanco():
    v = ver()
    r = v.RECETAS[3]
    assert "color=white" in v.filtro("titulo_subrayado", r, 1080, 1920, (800, 120))
    con = v.filtro("titulo_subrayado", r, 1080, 1920, (800, 120), "maestria", "#FFD400")
    assert "color=0xFFD400" in con and "color=white" not in con


def test_motor_pasa_la_marca_al_dibujo_del_gancho(crear_trabajo, clip_sintetico, tmp_path):
    hace_falta("ffmpeg", "ffprobe")
    falso = tmp_path / "hf_falso.py"
    falso.write_text(FALSO.format(python=sys.executable), encoding="utf-8")
    falso.chmod(0o755)
    import subprocess
    clip = tmp_path / "clip.mp4"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "mandelbrot=size=540x960:rate=30",
                    "-f", "lavfi", "-i", "sine=frequency=440:duration=14", "-t", "14", "-c:v", "libx264",
                    "-pix_fmt", "yuv420p", "-c:a", "aac", str(clip)], check=True)
    entrada = crear_trabajo("versiones", {"video": clip}, {"titulo_texto": "Tres claves", "marca": {"accent": "#FFD400"}})
    proc, res = ejecutar_motor("versiones", entrada, {"MCLIPS_HYPERFRAMES": str(falso)})
    assert proc.returncode == 0, (proc.stderr, res)
    html = (entrada.parent / "salida" / "titulo" / "gancho_1" / "proyecto" / "index.html").read_text(encoding="utf-8")
    assert "#FFD400" in html
