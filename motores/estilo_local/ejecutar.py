"""Motor estilo_local: la ficha del estilo de un vídeo propio, en local y sin créditos (CLIP-17).

    python3 motores/estilo_local/ejecutar.py --entrada <carpeta>/entrada.json

entradas.video: un bruto o un vídeo subido por la persona. Sin opciones.
Ritmo de montaje y transiciones con el mismo detector de analisis_reel (cortes duro|zoom|barrido|fundido, flashes
aparte, zooms dentro del plano); además color (brillo, saturación, contraste, calidez) y encuadre básicos.
La app (lib/estilo-enlace.ts, analizarVideoPropio) pasa la ficha a los ajustes del estilo con fichaAEstilo (lib/replica.ts).
Ideas de rewind `cuts.py`, easy-edit `transition_detect.py` y clipmint `style_match.py`; código propio, nada copiado.
Solo numpy y opencv; no abre red.
"""
from __future__ import annotations

import json
import sys
import time
from pathlib import Path

import cv2
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from analisis_reel import video  # noqa: E402
from analisis_reel.ejecutar import ritmo  # noqa: E402
from comun import motor  # noqa: E402

MUESTRAS_COLOR = 24
ANCHO_COLOR = 96


def colores_y_encuadre(ruta: Path) -> tuple[dict, dict]:
    """Color medio de MUESTRAS_COLOR fotogramas repartidos (0–1; calidez de -1 frío a 1 cálido) y tamaño del cuadro."""
    cap = cv2.VideoCapture(str(ruta))
    ancho, alto = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH)), int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
    n = int(cap.get(cv2.CAP_PROP_FRAME_COUNT)) or 1
    brillo, sat, contraste, calidez = [], [], [], []
    for i in np.linspace(0, n - 1, MUESTRAS_COLOR).astype(int):
        cap.set(cv2.CAP_PROP_POS_FRAMES, int(i))
        ok, img = cap.read()
        if not ok:
            continue
        img = cv2.resize(img, (ANCHO_COLOR, max(2, round(img.shape[0] * ANCHO_COLOR / img.shape[1]))), interpolation=cv2.INTER_AREA)
        hsv = cv2.cvtColor(img, cv2.COLOR_BGR2HSV).astype(np.float32) / 255
        gris = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY).astype(np.float32) / 255
        b, _, r = (img[..., k].astype(np.float32) / 255 for k in range(3))
        brillo.append(hsv[..., 2].mean())
        sat.append(hsv[..., 1].mean())
        contraste.append(gris.std())
        calidez.append((r - b).mean())
    cap.release()
    if not brillo:
        raise ValueError("no se pudo leer ningún fotograma para el color")
    color = {k: round(float(np.median(v)), 3) for k, v in
             (("brillo", brillo), ("saturacion", sat), ("contraste", contraste), ("calidez", calidez))}
    return color, {"ancho": ancho, "alto": alto, "vertical": alto > ancho}


def trabajo(ctx: motor.Contexto) -> None:
    ruta = ctx.ruta_entrada("video")
    duracion = motor.duracion_imagen_s(ruta)  # video_ilegible / sin_imagen con el mensaje de siempre
    ctx.progreso(0.1, "buscando cortes")
    inicio = time.monotonic()
    try:
        rv, _ = video.analizar(ruta)
        ctx.progreso(0.7, "midiendo el color")
        color, encuadre = colores_y_encuadre(ruta)
    except ValueError as e:
        raise motor.ErrorMotor("video_ilegible", "No se pudo leer el vídeo. Prueba con otro archivo o expórtalo de nuevo.",
                               str(e))
    ctx.medir("video", inicio)
    ctx.datos.update({
        "duracion_s": duracion,
        "fps": rv.fps,
        "cortes": rv.cortes,
        "zooms": rv.zooms,
        "flashes": rv.flashes,
        "ritmo": ritmo(duracion, rv.cortes, rv.zooms, None),
        "color": color,
        "encuadre": encuadre,
    })
    destino = ctx.salida / "estilo_local.json"
    destino.write_text(json.dumps(ctx.datos, ensure_ascii=False, indent=2), encoding="utf-8")
    ctx.anadir_archivo(destino, "json")


if __name__ == "__main__":
    sys.exit(motor.ejecutar("estilo_local", trabajo))
