"""Motor objeto3d (2026-12-14, fase 4): Blender sin ventana hace un objeto 3D animado con el color de la marca y fondo
transparente (WebM con alfa) para los gráficos del reel."""
from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

from conftest import MOTORES, hace_falta

EJECUTAR = MOTORES / "objeto3d" / "ejecutar.py"
BLENDER = os.environ.get("MCLIPS_BLENDER", "/Applications/Blender.app/Contents/MacOS/Blender")


def correr(tmp_path, opciones, env=None):
    (tmp_path / "salida").mkdir(exist_ok=True)
    entrada = {"version_contrato": 1, "trabajo_id": "01JZ0000000000000000000001", "motor": "objeto3d",
               "marca_id": "01JZ0000000000000000000002", "entradas": {}, "opciones": opciones, "carpeta_salida": "salida/"}
    (tmp_path / "entrada.json").write_text(json.dumps(entrada), encoding="utf-8")
    subprocess.run([sys.executable, str(EJECUTAR), "--entrada", str(tmp_path / "entrada.json")], cwd=tmp_path,
                   env={**os.environ, **(env or {})}, capture_output=True, text=True)
    return json.loads((tmp_path / "resultado.json").read_text(encoding="utf-8"))


@pytest.mark.parametrize("opciones, campo", [
    ({"objeto": "nave", "acento": "#1F7AF5"}, "objeto"),
    ({"objeto": "trofeo", "acento": "azul"}, "acento"),
    ({"objeto": "trofeo", "acento": "#1F7AF5", "fotogramas": 9999}, "fotogramas"),
])
def test_opciones_malas_dan_error_de_datos(tmp_path, opciones, campo):
    r = correr(tmp_path, opciones)
    assert r["estado"] == "error" and r["error"]["codigo"] == "opciones_invalidas" and campo in r["error"]["detalle"]


def test_sin_blender_da_un_error_claro(tmp_path):
    r = correr(tmp_path, {"objeto": "trofeo", "acento": "#1F7AF5"}, {"MCLIPS_BLENDER": str(tmp_path / "no-hay")})
    assert r["error"]["codigo"] == "falta_blender" and "Blender" in r["error"]["mensaje"]


def test_un_blender_que_tarda_demasiado_da_blender_fallido(tmp_path):
    """M5-4: el TimeoutExpired de Blender salía como error interno."""
    hace_falta("ffmpeg")
    lento = tmp_path / "blender-lento"
    lento.write_text("#!/bin/sh\nexec sleep 30\n", encoding="utf-8")
    lento.chmod(0o755)
    r = correr(tmp_path, {"objeto": "trofeo", "acento": "#1F7AF5"},
               {"MCLIPS_BLENDER": str(lento), "MCLIPS_BLENDER_TIMEOUT_S": "1"})
    assert r["error"]["codigo"] == "blender_fallido", r["error"]
    assert "tardó" in r["error"]["detalle"]


@pytest.mark.skipif(not Path(BLENDER).exists(), reason="sin Blender en este equipo")
def test_hace_un_webm_con_alfa(tmp_path):
    hace_falta("ffmpeg", "ffprobe")
    r = correr(tmp_path, {"objeto": "carpeta", "acento": "#1F7AF5", "fotogramas": 12})
    assert r["estado"] == "ok", r
    (archivo,) = [a for a in r["archivos"] if a["ruta"].endswith(".webm")]
    ruta = tmp_path / archivo["ruta"]
    info = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "stream=codec_name,width,height:stream_tags=alpha_mode",
                           "-of", "json", str(ruta)], capture_output=True, text=True).stdout
    s = json.loads(info)["streams"][0]
    assert (s["codec_name"], s["width"], s["height"]) == ("vp9", 480, 480) and s.get("tags", {}).get("alpha_mode") == "1"
    assert not list((tmp_path / "salida").glob("**/f_*.png"))  # los PNG intermedios no se quedan


def test_hay_18_objetos_y_el_script_los_construye_todos():
    from objeto3d import ejecutar as e
    assert len(e.OBJETOS) == 18 and len(set(e.OBJETOS)) == 18
    codigo = (MOTORES / "objeto3d" / "objetos.py").read_text(encoding="utf-8")
    for o in e.OBJETOS[:-1]:  # el último (regalo) es el «else»
        if o != "regalo":
            assert f'OBJETO == "{o}"' in codigo, o
