"""Ritmo de una pista de música (Fase 7 · R3, 2026-12-20): bpm y fase del pulso, con ffmpeg y numpy (sin librosa).

    medir(ruta) -> {"bpm": float | None, "fase": float | None, "energia": "baja" | "media" | "alta" | None}

Envolvente de ataques (flujo espectral, ~43 por segundo), autocorrelación y el retardo más fuerte entre 60 y 200 bpm,
con una preferencia suave por los tempos cercanos a 120 (así una pista a 128 no sale a 64). La fase es el desplazamiento
del primer pulso (s) que más ataques pisa. Lo usan la app (bpm de las pistas de Mi marca, una vez por pista) y el motor
(cortes al pulso). La energía (R7) es la del análisis del reel (analisis_reel/audio.py: energia(pulso(...))), con su misma
escala, para elegir una pista parecida a la del reel de referencia. Uso suelto: `python3 ritmo.py <archivo>` imprime el JSON.
"""
from __future__ import annotations

import json
import subprocess
import sys

from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))  # motores/: suelto (`python3 ritmo.py`) también ve analisis_reel
from analisis_reel import audio  # noqa: E402

SR = 11025
VENTANA, SALTO = 1024, 256
MAX_S = 90.0
BPM_MIN, BPM_MAX, BPM_CENTRO = 60.0, 200.0, 120.0
ATAQUES_MIN, CLARIDAD_MIN = 5.0, 0.3
RETRASO_S = VENTANA / SR  # el flujo del fotograma j ve el ataque una ventana antes (medido: 0,093 s con clics sintéticos)


def _pcm(ruta: str, max_s: float = MAX_S) -> np.ndarray:
    proc = subprocess.run(["ffmpeg", "-v", "error", "-nostdin", "-i", str(ruta), "-t", str(max_s), "-vn", "-ac", "1",
                           "-ar", str(SR), "-f", "f32le", "-"], capture_output=True)
    if proc.returncode != 0:
        raise RuntimeError(proc.stderr.decode(errors="ignore")[-500:])
    return np.frombuffer(proc.stdout, dtype="<f4").astype(np.float64)


def envolvente(x: np.ndarray) -> np.ndarray:
    n = 1 + (len(x) - VENTANA) // SALTO
    if n < 8:
        return np.zeros(0)
    idx = np.arange(VENTANA)[None, :] + SALTO * np.arange(n)[:, None]
    mag = np.log1p(1000 * np.abs(np.fft.rfft(x[idx] * np.hanning(VENTANA), axis=1)))
    flujo = np.maximum(0, np.diff(mag, axis=0)).sum(axis=1)
    return flujo - flujo.mean()


def tempo(env: np.ndarray, fps: float) -> float | None:
    k = int(fps / 2)  # sin el primer y el último medio segundo: el arranque y el final del archivo no son pulso
    env = env[k:-k] - env[k:-k].mean() if len(env) > 2 * k else env[:0]
    # Sin ataques de verdad (un tono, un pad) el flujo apenas se mueve: medido 0,9–1,6 frente a 84–640 con golpes.
    if len(env) < fps * 4 or env.std() < ATAQUES_MIN:
        return None
    n = 1 << int(np.ceil(np.log2(2 * len(env))))
    ac = np.fft.irfft(np.abs(np.fft.rfft(env, n)) ** 2)[: len(env)]
    lags = np.arange(int(fps * 60 / BPM_MAX), int(fps * 60 / BPM_MIN) + 2)
    v = ac[lags]
    if (v.max() - np.median(v)) / ac[0] < CLARIDAD_MIN:  # ruido: sin un retardo que destaque (medido 0,13 frente a ≥ 0,67)
        return None
    bpms = 60 * fps / lags
    peso = np.exp(-0.5 * (np.log2(bpms / BPM_CENTRO) / 1.0) ** 2)
    k = int(np.argmax(ac[lags] * peso))
    i = lags[k]
    if ac[i] <= 0:
        return None
    a, b, c = ac[i - 1], ac[i], ac[i + 1]  # interpolación parabólica del pico
    d = 0.5 * (a - c) / (a - 2 * b + c) if (a - 2 * b + c) != 0 else 0.0
    return round(60 * fps / (i + max(-0.5, min(0.5, d))), 1)


def _rejilla(env: np.ndarray, fps: float, bpm: float) -> tuple[float, float]:
    """(fase en el índice de la envolvente, puntos): el desplazamiento cuya rejilla de pulsos pisa más ataques."""
    paso, fin = 60 / bpm, len(env) / fps
    mejor = (0.0, -np.inf)
    for f in np.arange(0, paso, 0.005):
        idx = np.round(np.arange(f, fin, paso) * fps).astype(int)
        p = float(env[idx[idx < len(env)]].sum())
        if p > mejor[1]:
            mejor = (float(f), p)
    return mejor


def medir(ruta: str) -> dict:
    env = envolvente(_pcm(ruta))
    fps = SR / SALTO
    bpm = tempo(env, fps)
    if not bpm:
        return {"bpm": None, "fase": None, "energia": None}
    # Afinado: el bpm (±1, de 0,05 en 0,05) y la fase que mejor encajan con los ataques de toda la pista.
    bpm, (f, _) = max(((b, _rejilla(env, fps, b)) for b in np.arange(bpm - 1, bpm + 1.001, 0.05)), key=lambda c: c[1][1])
    x = audio.leer_audio(Path(ruta))
    energia = audio.energia(audio.pulso(x[: int(MAX_S * audio.SR)])) if x is not None else None
    return {"bpm": round(float(bpm), 2), "fase": round(float((f + RETRASO_S) % (60 / bpm)), 3), "energia": energia}


def ventana_fuerte(ruta: str, bpm: float, fase: float, compases: int = 4) -> float:
    """D8: inicio (s, reloj de la pista) de los `compases` compases enteros (de 4 pulsos, desde el primer golpe) que más
    energía tienen; el primer golpe si la pista no da para tantos."""
    x = _pcm(ruta, 600.0)  # shortcut: solo los 10 primeros minutos, de sobra para una pista de reel
    compas, largo = 4 * 60 / bpm, compases * 4 * 60 / bpm
    acum = np.concatenate([[0.0], np.cumsum(x * x)])
    inicios = np.arange(fase, len(x) / SR - largo + 1e-6, compas)
    if not len(inicios):
        return fase
    a, b = (inicios * SR).astype(int), ((inicios + largo) * SR).astype(int)
    return round(float(inicios[int(np.argmax(acum[b] - acum[a]))]), 3)


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit("uso: python3 ritmo.py <archivo>")
    try:
        print(json.dumps(medir(sys.argv[1])))
    except RuntimeError as e:
        sys.exit(f"no se pudo leer la pista: {e}")
