"""Motor objeto3d: un objeto 3D animado, hecho por código en Blender sin ventana, con fondo transparente (2026-12-14, fase 4).

    python3 motores/objeto3d/ejecutar.py --entrada <carpeta>/entrada.json

opciones: objeto (uno de OBJETOS), acento (#rrggbb, el de la marca), bueno y malo (#rrggbb, para check y cruz;
  por defecto verde y rojo), fotogramas (25–150, por defecto 100 = 4 s a 25 fps).
Salida: objeto.webm (VP9 con canal alfa, 480×480), que el reel monta en un gráfico. Blender: MCLIPS_BLENDER (ruta al
ejecutable) o /Applications/Blender.app. Sin archivos de terceros: los objetos se construyen en objetos.py.
"""
from __future__ import annotations

import os
import re
import shutil
import subprocess
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from comun import motor  # noqa: E402

OBJETOS = ("carpeta", "monedas", "trofeo", "cohete", "bombilla", "check", "cruz", "regalo", "corazon", "rayo", "reloj",
           "maletin", "estrella", "flecha", "candado", "megafono", "diana", "casa")
HEX = re.compile(r"^#[0-9a-fA-F]{6}$")
SCRIPT = Path(__file__).resolve().parent / "objetos.py"
BLENDER_MAC = "/Applications/Blender.app/Contents/MacOS/Blender"


def _version(nombre: str) -> list[int]:
    return [int(n) for n in re.findall(r"\d+", nombre)]


def blender_de_windows() -> str:
    """F10 · Windows: el blender.exe más nuevo de «Archivos de programa\\Blender Foundation\\Blender N.M». Si no hay
    ninguno, la ruta probable (que no existe). [sin probar en un PC real]"""
    raices = [r for r in (os.environ.get("ProgramFiles") or r"C:\Program Files", os.environ.get("ProgramFiles(x86)")) if r]
    for raiz in raices:
        fundacion = Path(raiz) / "Blender Foundation"
        try:
            carpetas = [d for d in os.listdir(fundacion) if d.lower().startswith("blender")]
        except OSError:
            continue
        for d in sorted(carpetas, key=_version, reverse=True):
            exe = fundacion / d / "blender.exe"
            if exe.is_file():
                return str(exe)
    return str(Path(raices[0]) / "Blender Foundation" / "Blender" / "blender.exe")


def buscar_blender() -> str:
    ruta = os.environ.get("MCLIPS_BLENDER") or (blender_de_windows() if motor.es_windows() else BLENDER_MAC)
    if not Path(ruta).is_file():
        raise motor.ErrorMotor("falta_blender", "No está instalado Blender: hace falta para los objetos 3D (blender.org).",
                               f"no existe {ruta}")
    return ruta


def leer_opciones(o: dict) -> tuple[str, str, str, str, int]:
    def mal(campo: str, valor: object) -> motor.ErrorMotor:
        return motor.ErrorMotor("opciones_invalidas", "Las opciones del objeto 3D no son válidas.", f"opciones.{campo}={valor!r}")

    objeto = o.get("objeto")
    if objeto not in OBJETOS:
        raise mal("objeto", objeto)
    colores = []
    for campo, defecto in (("acento", None), ("bueno", "#16A34A"), ("malo", "#E5322D")):
        v = o.get(campo, defecto)
        if not isinstance(v, str) or not HEX.match(v):
            raise mal(campo, v)
        colores.append(v)
    f = o.get("fotogramas", 100)
    if isinstance(f, bool) or not isinstance(f, int) or not 6 <= f <= 150:
        raise mal("fotogramas", f)
    return objeto, colores[0], colores[1], colores[2], f


def trabajo(ctx: motor.Contexto) -> None:
    objeto, acento, bueno, malo, fotogramas = leer_opciones(ctx.opciones)
    blender = buscar_blender()
    motor.exigir_programa("ffmpeg")
    cuadros = ctx.salida / "cuadros"
    cuadros.mkdir(parents=True, exist_ok=True)
    inicio = time.monotonic()
    ctx.progreso(0.1, "modelando en Blender")
    limite = int(os.environ.get("MCLIPS_BLENDER_TIMEOUT_S") or 900)
    try:
        proc = subprocess.run([blender, "-b", "--factory-startup", "--python", str(SCRIPT), "--", str(cuadros), objeto,
                               acento, bueno, malo, str(fotogramas)], capture_output=True, text=True, timeout=limite)
    except subprocess.TimeoutExpired as e:  # M5-4: salía como error interno
        raise motor.fallo_externo("blender_fallido", "Blender no pudo hacer el objeto 3D.",
                                  f"Blender tardó más de {limite} s y se paró", e)
    hechos = sorted(cuadros.glob("f_*.png"))
    if proc.returncode != 0 or len(hechos) < fotogramas:
        raise motor.fallo_externo("blender_fallido", "Blender no pudo hacer el objeto 3D.",
                                  f"Blender salió con {proc.returncode}, {len(hechos)} de {fotogramas} fotogramas",
                                  (proc.stdout or "") + (proc.stderr or ""))
    ctx.medir("blender", inicio)
    ctx.progreso(0.8, "preparando el vídeo")
    destino = ctx.salida / "objeto.webm"
    r = subprocess.run(["ffmpeg", "-v", "error", "-y", "-framerate", "25", "-i", str(cuadros / "f_%04d.png"),
                        "-c:v", "libvpx-vp9", "-pix_fmt", "yuva420p", "-auto-alt-ref", "0", "-b:v", "0", "-crf", "30",
                        "-g", "25", str(destino)], capture_output=True, text=True)
    shutil.rmtree(cuadros, ignore_errors=True)
    if r.returncode != 0 or not destino.is_file():
        raise motor.fallo_externo("video_fallido", "No se pudo preparar el vídeo del objeto 3D.", r.stderr[-1500:], r.stderr)
    ctx.anadir_archivo(destino, "video")
    ctx.datos.update({"objeto": objeto, "acento": acento, "duracion_s": round(fotogramas / 25, 2)})


if __name__ == "__main__":
    sys.exit(motor.ejecutar("objeto3d", trabajo))
