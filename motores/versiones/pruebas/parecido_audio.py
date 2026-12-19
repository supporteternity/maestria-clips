"""D1/V3 (revisión 18-dic): medida del parecido del sonido entre dos vídeos, sin dependencias nuevas (ffmpeg + numpy).

Espectro medio (LTAS) de los fragmentos con sonido (STFT de 2048 muestras a 32 kHz), en bandas de 1/6 de octava de
80 Hz a 15 kHz, en dB y sin el nivel medio (el volumen no cuenta). La distancia es la raíz de la media de los cuadrados
de la diferencia entre bandas. Al ser un promedio no depende del orden de los tramos ni de la velocidad; sí del filtro
de audio y del tono.
"""
from __future__ import annotations

import subprocess
from pathlib import Path

import numpy as np

MUESTREO = 32000
VENTANA = 2048
BANDAS_POR_OCTAVA = 6
# Medido el 18-dic con 35 s de voz real (un bruto de la app) y las 25 recetas aplicadas al audio: la misma receta con
# otro orden de tramos y otro recorte da 0,23 dB como mucho (el ruido de la medida); dos recetas distintas del catálogo
# nuevo, 0,73 dB como poco; con el catálogo de antes había parejas a 0,16 y 0,17 dB (r13/r23 y r09/r19: mismo filtro y
# mismo tono). Se pide más de 0,5 dB: el doble del ruido y por debajo de la pareja más cercana.
UMBRAL_AUDIO_DB = 0.5


def espectro(video: Path) -> np.ndarray:
    x = np.frombuffer(subprocess.run(["ffmpeg", "-v", "error", "-i", str(video), "-vn", "-ac", "1", "-ar", str(MUESTREO),
                                      "-f", "f32le", "-"], capture_output=True, check=True).stdout, dtype=np.float32)
    paso = VENTANA // 2
    marcos = np.stack([x[i:i + VENTANA] for i in range(0, len(x) - VENTANA + 1, paso)]) * np.hanning(VENTANA)
    potencia = np.abs(np.fft.rfft(marcos, axis=1)) ** 2
    energia = potencia.sum(axis=1)
    media = potencia[energia > energia.max() * 1e-4].mean(axis=0)  # fuera los silencios (40 dB por debajo)
    f = np.fft.rfftfreq(VENTANA, 1 / MUESTREO)
    bordes = 80 * 2 ** np.arange(0, np.log2(15000 / 80) + 1e-9, 1 / BANDAS_POR_OCTAVA)
    bandas = [(f >= a) & (f < b) for a, b in zip(bordes, bordes[1:])]
    db = 10 * np.log10(np.array([media[m].mean() for m in bandas if m.any()]) + 1e-12)  # abajo, bandas sin ningún bin
    return db - db.mean()


def distancia_audio(a: np.ndarray, b: np.ndarray) -> float:
    return float(np.sqrt(np.mean((a - b) ** 2)))
