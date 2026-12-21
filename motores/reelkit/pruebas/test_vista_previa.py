"""D9 (20-dic): vista previa en vivo del estilo. vista_previa.py compone (sin renderizar) el reel de la muestra del estilo
con el spec que deja la app, para que <hyperframes-player> lo cargue en Ajustes del estilo sin pedir nada a internet."""
from __future__ import annotations

import json
import shutil
import subprocess
import sys

from conftest import MOTORES

sys.path.insert(0, str(MOTORES / "comun" / "pruebas"))
import red_hyperframes  # noqa: E402

SCRIPT = MOTORES / "reelkit" / "vista_previa.py"
SPEC_SERIE = MOTORES / "reelkit" / "estilos" / "maestria" / "spec.json"


def preparar(tmp_path, clip, spec=None):
    estilo = tmp_path / "estilo"
    (estilo / "capturas").mkdir(parents=True)
    shutil.copyfile(clip, estilo / "muestra.mp4")
    palabras = [{"texto": f"hola{i}", "inicio": i * 0.5, "fin": i * 0.5 + 0.4} for i in range(18)]
    (estilo / "transcripcion.json").write_text(json.dumps({"palabras": palabras}), encoding="utf-8")
    (estilo / "capturas" / "producto.jpg").write_bytes(b"\xff\xd8jpg")
    destino = tmp_path / "vista" / "CLAVE"
    destino.mkdir(parents=True)
    (destino / "spec.json").write_text(json.dumps(spec or json.loads(SPEC_SERIE.read_text(encoding="utf-8"))),
                                       encoding="utf-8")
    return estilo, destino


def correr(estilo, destino):
    return subprocess.run([sys.executable, str(SCRIPT), str(estilo), str(destino)], capture_output=True, text=True,
                          timeout=120)


def test_compone_la_muestra_con_el_runtime_local_y_sin_red(tmp_path, clip_sintetico):
    estilo, destino = preparar(tmp_path, clip_sintetico)
    proc = correr(estilo, destino)
    assert proc.returncode == 0, proc.stderr + proc.stdout
    index = (destino / "index.html").read_text(encoding="utf-8")
    # El player pide el runtime a cdn.jsdelivr.net si la composición no lo trae: aquí va el del repo, antes que nada.
    assert '<script src="hyperframe.runtime.iife.js"></script>' in index.split("<script>")[0]
    assert (destino / "compositions" / "captions.html").is_file()
    assert (destino / "assets" / "talk_tight.mp4").is_file() and not (destino / "assets" / "talk_tight.mp4").is_symlink()
    assert (destino / "assets" / "shots" / "producto.jpg").is_file()
    assert (destino / "assets" / "fonts" / "letras.css").is_file()
    assert not any(p.is_symlink() for p in destino.rglob("*"))  # la ruta GET de la app no sirve enlaces
    assert red_hyperframes.urls_externas(destino) == []
    # MotionPathPlugin es lo único que el runtime iría a buscar a un CDN de GSAP: el kit no lo usa.
    assert not any("motionPath" in p.read_text(encoding="utf-8") for p in destino.rglob("*.html"))


def test_el_spec_de_la_app_manda_y_la_muestra_no_se_toca(tmp_path, clip_sintetico):
    spec = json.loads(SPEC_SERIE.read_text(encoding="utf-8"))
    spec.setdefault("look", {}).setdefault("caption", {})["size"] = 131
    estilo, destino = preparar(tmp_path, clip_sintetico, spec)
    antes = (estilo / "muestra.mp4").read_bytes()
    assert correr(estilo, destino).returncode == 0
    assert "131px" in (destino / "compositions" / "captions.html").read_text(encoding="utf-8")
    assert (estilo / "muestra.mp4").read_bytes() == antes


def test_sin_muestra_falla_con_mensaje(tmp_path, clip_sintetico):
    estilo, destino = preparar(tmp_path, clip_sintetico)
    (estilo / "muestra.mp4").unlink()
    proc = correr(estilo, destino)
    assert proc.returncode != 0
    assert "muestra" in proc.stderr
