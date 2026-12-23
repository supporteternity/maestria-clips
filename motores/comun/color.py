"""Vídeos HDR (HLG o PQ, los del iPhone) a color normal (Rec.709) dentro de la pasada de ffmpeg que ya se hace.
El ffmpeg de Homebrew no trae `zscale` ni `libplacebo`: la conversión va en una tabla para `lut3d`.
Diseño: docs/superpowers/specs/2026-12-23-hdr-a-color-normal-design.md."""
from __future__ import annotations

import math
import subprocess
from pathlib import Path

from comun import motor

HDR = ("arib-std-b67", "smpte2084")
LADO = 33
# (luz de pantalla con pico 1 = 1000 nits, señal de salida): medido el 23-dic contra la conversión de Apple (avconvert)
# del mismo vídeo de iPhone. Sombras y medios se conservan; las luces se comprimen sin quemarse.
PUNTOS = ((0.0006, 0.081), (0.0016, 0.121), (0.0042, 0.17), (0.011, 0.238), (0.0284, 0.33), (0.0733, 0.457),
          (0.1896, 0.608), (0.3049, 0.72), (0.4904, 0.851), (0.7886, 0.953), (1.0, 1.0))
A_709 = ((1.6605, -0.5876, -0.0728), (-0.1246, 1.1329, -0.0083), (-0.0182, -0.1006, 1.1187))


def curva(luz: float) -> float:
    if luz <= PUNTOS[0][0]:
        return PUNTOS[0][1] * (max(luz, 0.0) / PUNTOS[0][0]) ** 0.4
    for (x0, y0), (x1, y1) in zip(PUNTOS, PUNTOS[1:]):
        if luz <= x1:
            return y0 + (y1 - y0) * math.log(luz / x0) / math.log(x1 / x0)
    return 1.0


def _luz(rgb: tuple[float, float, float], trc: str) -> list[float]:
    """Señal HDR -> luz de pantalla (1 = 1000 nits)."""
    if trc == "smpte2084":
        def pq(v: float) -> float:
            p = v ** (1 / 78.84375)
            return min(10 * (max(p - 0.8359375, 0) / (18.8515625 - 18.6875 * p)) ** (1 / 0.1593017578125), 1.0)
        return [pq(v) for v in rgb]
    escena = [v * v / 3 if v <= 0.5 else (math.exp((v - 0.55991073) / 0.17883277) + 0.28466892) / 12 for v in rgb]
    y = 0.2627 * escena[0] + 0.678 * escena[1] + 0.0593 * escena[2]
    return [v * y ** 0.2 for v in escena]


def convertir(rgb: tuple[float, float, float], trc: str) -> tuple[float, ...]:
    """Un color HDR (señal 0–1, Rec.2020) en color normal (señal 0–1, Rec.709), sin cambiar el tono."""
    luz = _luz(rgb, trc)
    lineal = [max(sum(m * v for m, v in zip(fila, luz)), 0.0) for fila in A_709]
    pico = max(lineal)
    if pico <= 0:
        return (0.0, 0.0, 0.0)
    return tuple(curva(pico) * (v / pico) ** (1 / 2.2) for v in lineal)


def transferencia(video: Path) -> str:
    """color_transfer de la primera pista de vídeo; «» si no se puede leer (el vídeo se trata como normal)."""
    proc = subprocess.run([motor.ejecutable("ffprobe"), "-v", "error", "-select_streams", "v:0", "-show_entries",
                           "stream=color_transfer", "-of", "csv=p=0", str(video)], capture_output=True, text=True)
    return proc.stdout.strip().split(",")[0] if proc.returncode == 0 else ""


def _escapar(ruta: Path) -> str:
    """Ruta dentro de un filtro de ffmpeg: dos niveles (el valor de la opción y el grafo)."""
    texto = ruta.as_posix()
    for especiales in ("\\':", "\\'[],;"):
        texto = "".join("\\" + c if c in especiales else c for c in texto)
    return texto


def filtro_a_normal(video: Path, carpeta: Path) -> str:
    """Filtro de ffmpeg que pasa `video` a color normal; «» si no es HDR. La tabla queda en
    `carpeta`: la borra quien llama."""
    trc = transferencia(video)
    if trc not in HDR:
        return ""
    tabla = Path(carpeta) / f"{trc}.cube"
    if not tabla.is_file():
        n = LADO - 1
        filas = [f"LUT_3D_SIZE {LADO}"]
        for b in range(LADO):
            for g in range(LADO):
                filas += ["%.5f %.5f %.5f" % convertir((r / n, g / n, b / n), trc) for r in range(LADO)]
        tabla.write_text("\n".join(filas) + "\n", encoding="ascii")
    return (f"scale=in_color_matrix=bt2020:out_range=pc,format=gbrp16le,lut3d=file={_escapar(tabla)},"
            "scale=out_color_matrix=bt709:out_range=tv,format=yuv420p,"
            "setparams=range=tv:color_primaries=bt709:color_trc=bt709:colorspace=bt709")
