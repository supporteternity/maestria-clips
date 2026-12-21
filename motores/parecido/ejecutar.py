"""Motor parecido (Fase 7, R8): cuánto se parece el render de prueba de un estilo al reel que copia.

    python3 motores/parecido/ejecutar.py --entrada <carpeta>/entrada.json

entradas.render (prueba.mp4) y la referencia: entradas.referencia (reel.mp4) si sigue guardado; si no (se borra por
derechos), entradas.fotograma_<nn> con su segundo en opciones.fotogramas { "fotograma_00": 0.5, … } y
opciones.duracion_s (la del reel, de analisis.json). opciones.modo: "identico" | "marca" (con marca, el color no cuenta).
-> datos.parecido { nota, por_aspecto, afinable, cuenta_color, notas, medidas: { referencia, render }, desde }.
"""
from __future__ import annotations

import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from comun import motor  # noqa: E402
import medir  # noqa: E402


def _invalidas(detalle: str) -> motor.ErrorMotor:
    return motor.ErrorMotor("opciones_invalidas", "Las opciones del parecido no son válidas.", detalle)


def trabajo(ctx: motor.Contexto) -> None:
    op = ctx.opciones
    modo = op.get("modo", "marca")
    if modo not in ("identico", "marca"):
        raise _invalidas(f"modo={modo!r}")
    tiempos = op.get("fotogramas", {})
    duracion = op.get("duracion_s")
    if not isinstance(tiempos, dict) or not all(isinstance(v, (int, float)) and not isinstance(v, bool) for v in tiempos.values()):
        raise _invalidas("fotogramas tiene que ser { clave: segundos }")
    if duracion is not None and (not isinstance(duracion, (int, float)) or isinstance(duracion, bool) or duracion <= 0):
        raise _invalidas(f"duracion_s={duracion!r}")
    inicio = time.monotonic()
    entradas = ctx.entrada.get("entradas", {})
    if "referencia" in entradas:
        ref, desde = medir.medir_video(ctx.ruta_entrada("referencia")), "video"
    else:
        claves = sorted(k for k in entradas if k.startswith("fotograma_"))
        if not claves:
            raise motor.ErrorMotor("entrada_falta", "Falta el reel original o sus fotogramas para comparar.",
                                   "ni entradas.referencia ni entradas.fotograma_*")
        fotos = [(ctx.ruta_entrada(k), float(tiempos.get(k, i * 0.5))) for i, k in enumerate(claves)]
        ref, desde = medir.medir_fotos(fotos, duracion), "fotogramas"
    ctx.medir("referencia", inicio)
    inicio = time.monotonic()
    ren = medir.medir_video(ctx.ruta_entrada("render"))
    ctx.medir("render", inicio)
    ctx.datos["parecido"] = {**medir.comparar(ref, ren, modo), "desde": desde}


if __name__ == "__main__":
    sys.exit(motor.ejecutar("parecido", trabajo))
