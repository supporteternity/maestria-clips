"""Huella dHash de un vídeo (adaptado de maestrials/fase2/ganadores.py).

Huella = dHash de 64 bits de los fotogramas de los segundos 3 y 8. Dos vídeos son «el mismo»
si la distancia media (bits distintos, 0-64) es <= 8. La portada y el pie no sirven (medido
en maestrials el 9-nov-2026). La forma de calcular los bits es idéntica a la original para que
las huellas sean comparables.

B1 · CLIP-15: huella de audio con la idea de dpwe/audfprint (MIT, Dan Ellis; aviso en LICENCIA-audfprint.md): picos del
espectrograma emparejados (landmarks) y recuento de coincidencias con el mismo desfase. Reescrita con numpy, sin su código.
"""
from __future__ import annotations

import subprocess
from collections import Counter
from pathlib import Path
from typing import Sequence

import numpy as np

from comun.motor import exigir_programa, fallo_externo

SEGUNDOS = (3, 8)
UMBRAL = 8


def dhash_de_gris(crudo: bytes) -> int:
    """64 bits a partir de 9x8 píxeles grises: bit = el píxel es más claro que el de su derecha."""
    if len(crudo) != 72:
        raise ValueError(f"se esperaban 72 bytes (9x8), llegaron {len(crudo)}")
    return sum(1 << i for i in range(64) if crudo[(i // 8) * 9 + i % 8] > crudo[(i // 8) * 9 + i % 8 + 1])


def dhash_fotograma(video: Path | str, segundo: float) -> int:
    exigir_programa("ffmpeg")
    proc = subprocess.run(
        ["ffmpeg", "-v", "error", "-ss", str(segundo), "-i", str(video), "-frames:v", "1",
         "-vf", "scale=9:8,format=gray", "-f", "rawvideo", "-"],
        capture_output=True, check=False)
    if len(proc.stdout) != 72:
        raise fallo_externo("video_ilegible", "No se pudo leer un fotograma del vídeo para calcular su huella.",
                            f"segundo {segundo}: ffmpeg salió con {proc.returncode}, {len(proc.stdout)} bytes; "
                            f"{proc.stderr.decode('utf-8', 'replace').strip()[-1000:]}", proc.stderr)
    return dhash_de_gris(proc.stdout)


def huella_video(video: Path | str, segundos: Sequence[float] = SEGUNDOS) -> list[str]:
    return [f"{dhash_fotograma(video, s):016x}" for s in segundos]


def _entero(h: int | str) -> int:
    return int(h, 16) if isinstance(h, str) else h


def distancia(a: Sequence[int | str], b: Sequence[int | str]) -> float:
    if len(a) != len(b) or not a:
        raise ValueError("las huellas deben tener el mismo número de partes")
    return sum(bin(_entero(x) ^ _entero(y)).count("1") for x, y in zip(a, b)) / len(a)


def es_lisa(parte: int | str) -> bool:
    """Fotograma liso (negro, blanco, fundido): todos los bits iguales; no distingue vídeos."""
    return _entero(parte) in (0, (1 << 64) - 1)


def mismo_video(a: Sequence[int | str], b: Sequence[int | str], umbral: float = UMBRAL) -> bool:
    return distancia(a, b) <= umbral


# --- Huella de audio (landmarks) ---
MUESTREO_AUDIO = 11025  # como audfprint: 512 muestras de ventana y 256 de paso (23 ms por cuadro)
VENTANA, PASO = 512, 256
VECINOS_T, VECINOS_F = 8, 20  # un pico es el máximo de su vecindad (±cuadros, ±bandas): ~15 picos por segundo
PAREJAS, DT_MAX, DF_MAX = 3, 63, 31  # cada pico se empareja con los 3 siguientes a 63 cuadros y 31 bandas como mucho
# Parte de los landmarks que coinciden con el mismo desfase para decir «mismo audio». Calibrar con voz real: medido solo
# con ruido rosa de lavfi (mismo audio 1,0; a −3 dB y en AAC muy por encima; otro ruido casi 0).
UMBRAL_AUDIO = 0.2


def _picos(muestras: np.ndarray) -> list[tuple[int, int]]:
    """(cuadro, banda) de los máximos locales del espectrograma por encima de su mediana. La escala no importa (log)."""
    if len(muestras) < VENTANA:
        return []
    ventanas = np.lib.stride_tricks.sliding_window_view(muestras, VENTANA)[::PASO]
    hann = np.hanning(VENTANA).astype(np.float32)
    # por bloques de cuadros: con todo de golpe, 2 min de audio pedían casi 1 GB (y el motor huella ve vídeos largos)
    mag = np.concatenate([np.abs(np.fft.rfft(ventanas[i:i + 4096] * hann, axis=1))[:, 1:257].astype(np.float32)
                          for i in range(0, len(ventanas), 4096)])
    if not mag.max() > 0:
        return []
    s = np.log(np.maximum(mag, mag.max() * 1e-6))  # suelo relativo: el silencio digital no da picos
    vecino = s
    for eje, radio in ((0, VECINOS_T), (1, VECINOS_F)):  # máximo de la vecindad, separable; los bordes no dan la vuelta
        ancho = [(0, 0), (0, 0)]
        ancho[eje] = (radio, radio)
        relleno = np.pad(vecino, ancho, constant_values=-np.inf)
        vecino = np.lib.stride_tricks.sliding_window_view(relleno, 2 * radio + 1, axis=eje).max(axis=-1)
    es_pico = (s >= vecino) & (s > np.median(s))
    t, f = np.nonzero(es_pico)
    return sorted(zip(t.tolist(), f.tolist()))


def landmarks(picos: list[tuple[int, int]]) -> list[int]:
    """Cada pico con los PAREJAS siguientes en su zona: (t1 << 20) | f1 << 12 | (df + 32) << 6 | dt."""
    salida = []
    for i, (t1, f1) in enumerate(picos):
        n = 0
        for j in range(i + 1, len(picos)):  # sin picos[i + 1:]: copiar la cola en cada pico es cuadrático
            t2, f2 = picos[j]
            dt = t2 - t1
            if dt > DT_MAX or n == PAREJAS:
                break
            if dt >= 1 and abs(f2 - f1) <= DF_MAX:
                salida.append((t1 << 20) | (f1 << 12) | ((f2 - f1 + 32) << 6) | dt)
                n += 1
    return salida


def huella_audio(video: Path | str) -> list[int] | None:
    """Landmarks de la primera pista de audio (mono a 11 025 Hz). None si el archivo no tiene audio."""
    exigir_programa("ffmpeg")
    proc = subprocess.run(["ffmpeg", "-v", "error", "-i", str(video), "-map", "0:a:0", "-ac", "1",
                           "-ar", str(MUESTREO_AUDIO), "-f", "s16le", "-"], capture_output=True, check=False)
    if proc.returncode != 0:
        if b"matches no streams" in proc.stderr:
            return None
        raise fallo_externo("video_ilegible", "No se pudo leer el audio del vídeo para calcular su huella.",
                            f"ffmpeg salió con {proc.returncode}; {proc.stderr.decode('utf-8', 'replace').strip()[-1000:]}",
                            proc.stderr)
    return landmarks(_picos(np.frombuffer(proc.stdout, dtype="<i2").astype(np.float32)))


def parecido_audio(a: Sequence[int], b: Sequence[int]) -> float:
    """Parte (0-1) de los landmarks de la huella más corta que coinciden con el desfase más repetido."""
    if not a or not b:
        return 0.0
    tiempos: dict[int, list[int]] = {}
    for x in b:
        tiempos.setdefault(x & 0xFFFFF, []).append(x >> 20)
    desfases = Counter((x >> 20) - tb for x in a for tb in tiempos.get(x & 0xFFFFF, ()))
    return max(desfases.values(), default=0) / min(len(a), len(b))


def mismo_audio(a: Sequence[int], b: Sequence[int], umbral: float = UMBRAL_AUDIO) -> bool:
    return parecido_audio(a, b) >= umbral
