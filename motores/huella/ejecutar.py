"""Motor huella: dHash de los segundos 3 y 8 de un vídeo.

    python3 motores/huella/ejecutar.py --entrada <carpeta>/entrada.json

entradas.video -> datos.huella_dhash (dos cadenas hex de 16 letras), datos.segundos, datos.duracion_s y (B1, CLIP-15)
datos.huella_audio: landmarks del audio (enteros, comun.huella.huella_audio) o null si el vídeo no tiene audio.
"""
from __future__ import annotations

import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from comun import huella, motor  # noqa: E402


# La duración de la imagen (no la del archivo) vive en comun.motor: la usan también recortar y versiones.
duracion_imagen_s = motor.duracion_imagen_s


def trabajo(ctx: motor.Contexto) -> None:
    video = ctx.ruta_entrada("video")
    inicio = time.monotonic()
    duracion = duracion_imagen_s(video)
    ultimo = max(huella.SEGUNDOS)
    if duracion <= ultimo:
        raise motor.ErrorMotor("video_corto",
                               f"El vídeo dura {duracion:.1f} s y la huella necesita más de {ultimo} s.",
                               f"duracion_s={duracion}")
    ctx.progreso(0.3, "calculando huella")
    ctx.datos["huella_dhash"] = huella.huella_video(video)
    ctx.datos["segundos"] = list(huella.SEGUNDOS)
    lisos = [s for s, h in zip(huella.SEGUNDOS, ctx.datos["huella_dhash"]) if huella.es_lisa(h)]
    if lisos:
        ctx.aviso("El fotograma del segundo " + " y ".join(str(s) for s in lisos)
                  + " es liso (negro, blanco o fundido): la huella puede confundir este vídeo con otro.")
    ctx.progreso(0.6, "calculando huella de audio")
    try:
        ctx.datos["huella_audio"] = huella.huella_audio(video)
    except motor.ErrorMotor as e:
        if e.codigo != "video_ilegible":
            raise
        ctx.datos["huella_audio"] = None  # la huella de imagen vale sola (encargos.ts la guarda para la regla de 4 días)
        ctx.aviso("No se pudo leer el audio: sale sin huella de audio.")
    ctx.datos["duracion_s"] = duracion
    ctx.medir("huella", inicio)


if __name__ == "__main__":
    sys.exit(motor.ejecutar("huella", trabajo))
