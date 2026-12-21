"""Vista previa en vivo del estilo (D9, 2026-12-20): compone, sin renderizar, el reel de la muestra del estilo con el spec
que la app ha dejado en la carpeta destino (los ajustes del panel aún sin guardar). Lo carga <hyperframes-player> en
Ajustes del estilo.

    python3 vista_previa.py <carpeta del estilo> <destino con spec.json>

Es el montaje del motor (ejecutar.trabajo) sin lo lento: sin recortar silencios ni acelerar (la muestra va tal cual,
así los tiempos del spec no cambian de reloj), sin música, logo ni cara del cierre, y `build` en vez de `render`. Por
eso puede diferir un poco del render, que es el que vale. Todo queda dentro del destino y sin enlaces simbólicos (la
ruta de la app que lo sirve no los sigue). El runtime de HyperFrames va como <script> local: si la composición no lo
trae, el player lo pediría a cdn.jsdelivr.net (regla 2).
"""
from __future__ import annotations

import json
import os
import re
import shutil
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from comun import motor  # noqa: E402
from reelkit import ejecutar  # noqa: E402

RUNTIME = '<script src="hyperframe.runtime.iife.js"></script>'
CAPTURA = re.compile(r"^([a-z_]+)\.(jpe?g|png|webp)$")  # el mismo nombre que acepta la app (lib/capturas.ts)


def traer(origen: Path, destino: Path) -> None:
    try:
        os.link(origen, destino)  # sin gastar disco si es el mismo volumen (y no es un enlace simbólico)
    except OSError:
        shutil.copyfile(origen, destino)


def componer(estilo: Path, destino: Path) -> None:
    video, ruta_tr = estilo / "muestra.mp4", estilo / "transcripcion.json"
    if not video.is_file() or not ruta_tr.is_file():
        # No es un trabajo de la cola: sus fallos van por stderr a la app (lib/vista-previa-estilo.ts), no con ErrorMotor.
        sys.exit("El estilo no tiene muestra.mp4 y transcripcion.json con los que componer.")
    try:
        spec = json.loads((destino / "spec.json").read_text(encoding="utf-8"))
        palabras = motor.leer_palabras(json.loads(ruta_tr.read_text(encoding="utf-8")))
    except (OSError, ValueError) as e:
        sys.exit(f"No se pudo leer la receta o la transcripción del estilo: {e}")
    fin = motor.duracion_s(video)

    assets = destino / "assets"
    (assets / "shots").mkdir(parents=True, exist_ok=True)
    traer(video, assets / "talk_tight.mp4")
    shutil.copytree(ejecutar.KIT_COPIADO / "assets" / "3d", assets / "3d", dirs_exist_ok=True)  # como `reelkit.py init`
    if (estilo / "capturas").is_dir():
        for f in sorted((estilo / "capturas").iterdir()):
            if (m := CAPTURA.match(f.name)) and f.is_file() and not f.is_symlink():
                ejecutar.copiar_captura(f, assets / "shots" / f"{m[1]}.jpg")
    (destino / "segments.json").write_text(json.dumps({"speed": 1.0, "segments": [[0.0, fin]]}), encoding="utf-8")
    transcript = {"words": [{"text": p["texto"], "start": p["inicio"], "end": p["fin"]} for p in palabras]}
    (destino / "transcript.json").write_text(json.dumps(transcript, ensure_ascii=False), encoding="utf-8")

    spec, _ = ejecutar.adaptar_spec(ejecutar.cierre_al_final(spec, fin), fin)
    spec.pop("music", None)
    if isinstance(spec.get("brand"), dict):
        spec["brand"].pop("logo", None)  # como preparar_logo sin logo: nunca una ruta que venga en el spec
    (destino / "spec.json").write_text(json.dumps(spec, ensure_ascii=False), encoding="utf-8")
    ejecutar.preparar_efectos(spec, destino)
    ejecutar.preparar_letras(spec, destino)
    ejecutar.correr_kit(ejecutar.buscar_kit(), ["build"], destino, "reelkit_fallido",
                        "No se pudo componer la vista previa del estilo.")
    index = destino / "index.html"
    index.write_text(index.read_text(encoding="utf-8").replace("<head>", f"<head>\n    {RUNTIME}", 1), encoding="utf-8")


if __name__ == "__main__":
    try:
        componer(Path(sys.argv[1]), Path(sys.argv[2]))
    except motor.ErrorMotor as e:
        sys.exit(e.mensaje)
