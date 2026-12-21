"""R2 · golpes de sonido en todo el audio y R7 · pulso (bpm) y energía de la música (solo numpy y ffmpeg).

Método (propio, sin código copiado):
- Transitorios: envolvente RMS cada ~3 ms del audio entero y de sus agudos (> 2,5 kHz). Un golpe sube desde su nivel
  previo, llega a su pico en ≤ 12 ms y vuelve abajo enseguida (click ≤ 40 ms, pop ≤ 160 ms); si lleva sobre todo graves
  (< 150 Hz) es un impacto. La voz también sube, pero llega al pico despacio (ataque de la vocal) y se queda: no cuenta.
- Ruido que barre (whoosh / riser): espectrograma de 500 Hz–10 kHz; tramos con ruido (planitud espectral alta) bien por
  encima del fondo, de ≥ 0,18 s. Más de 1 s y subiendo → riser; si no, whoosh con su dirección (centroide que sube o
  baja). Las fricativas de la voz son ruido pero cortas y sin barrido.
- Pulso: autocorrelación del flujo espectral (onset) entre 60 y 200 bpm, con preferencia suave por 120. Los golpes que
  se repiten justo al pulso son la música (bombo, charles), no efectos.
"""
from __future__ import annotations

import subprocess
from dataclasses import dataclass
from pathlib import Path

import numpy as np

SR = 22050


@dataclass
class Golpe:
    t: float
    tipo: str                   # whoosh | pop | click | impact | riser
    dur_s: float
    nivel_db: float             # pico (RMS de 50 ms) en dBFS
    forma: str | None = None    # whoosh: ascendente | descendente


def leer_audio(ruta: Path) -> np.ndarray | None:
    """Audio mono a 22 050 Hz en float; None si el archivo no tiene sonido."""
    proc = subprocess.run(["ffmpeg", "-v", "error", "-nostdin", "-i", str(ruta), "-vn", "-ac", "1", "-ar", str(SR),
                           "-f", "s16le", "-"], capture_output=True)
    if proc.returncode != 0 or not proc.stdout:
        return None
    return np.frombuffer(proc.stdout, dtype="<i2").astype(np.float32) / 32768.0


def _filtro(x: np.ndarray, bajo: float | None, alto: float | None) -> np.ndarray:
    espectro = np.fft.rfft(x)
    f = np.fft.rfftfreq(len(x), 1 / SR)
    mascara = np.ones_like(f)
    if bajo is not None:
        mascara *= f >= bajo
    if alto is not None:
        mascara *= f <= alto
    return np.fft.irfft(espectro * mascara, len(x))


def _nivel_pico(x: np.ndarray, t0: float, t1: float) -> float:
    i0, i1 = int(t0 * SR), max(int(t0 * SR) + 1, int(t1 * SR))
    tramo = x[i0:i1]
    paso = int(0.05 * SR)
    rms = [np.sqrt(np.mean(tramo[k:k + paso] ** 2)) for k in range(0, max(1, len(tramo) - paso + 1), paso // 4 or 1)]
    return round(float(20 * np.log10(max(rms) + 1e-10)), 1)


def _planitud(tramo: np.ndarray) -> float:
    """Planitud espectral (media geométrica / aritmética) entre 500 Hz y 10 kHz: ruido ≈ 0,5; un tono ≈ 0."""
    if len(tramo) < 64:
        return 0.0
    p = np.abs(np.fft.rfft(tramo * np.hanning(len(tramo)))) ** 2 + 1e-12
    f = np.fft.rfftfreq(len(tramo), 1 / SR)
    p = p[(f >= 500) & (f <= 10000)]
    return float(np.exp(np.mean(np.log(p))) / np.mean(p))


# ------------------------------------------------------------------ transitorios (pop, click, impact)

BLOQUE = 32                     # ~1,5 ms: envolvente de picos para medir ataques


def transitorios(x: np.ndarray) -> list[Golpe]:
    """Pop, click e impact: el pico de los 80 ms siguientes dobla (≥ 6 dB) el de los 30 ms previos y se alcanza en
    ≤ 6 ms. Una vocal sube en 25–40 ms y una oclusiva lleva detrás una vocal más fuerte: no cuentan."""
    n = len(x) // BLOQUE
    if n < 80:
        return []
    picos = np.abs(x[: n * BLOQUE]).reshape(n, BLOQUE).max(axis=1)
    dt = BLOQUE / SR
    ante, post = int(0.03 / dt), int(0.08 / dt)
    graves = _filtro(x, None, 100)
    golpes: list[Golpe] = []
    i = ante
    while i < n - 2:
        previo = float(picos[i - ante:i].max()) + 1e-6
        if picos[i] < 1.5 * previo:
            i += 1
            continue
        tramo = picos[i:i + post]
        maximo = float(tramo.max())
        ataque = int(np.argmax(tramo >= 0.9 * maximo))  # bloques hasta (casi) el pico
        if ataque * dt > 0.006 or maximo < 0.01:
            i += 1
            continue
        p = i + ataque
        resto = picos[p:p + int(0.8 / dt)]
        abajo = np.nonzero(resto < max(0.1 * maximo, 1.5 * previo))[0]
        dur = round(float((ataque + (abajo[0] if len(abajo) else len(resto))) * dt), 3)
        t = round(i * dt, 3)
        i0 = i * BLOQUE
        trozo = slice(i0, i0 + int(0.15 * SR))
        e_graves = float(np.sum(graves[trozo] ** 2))
        e_total = float(np.sum(x[trozo] ** 2)) + 1e-12
        nivel = _nivel_pico(x, t, t + max(0.05, dur))
        if e_graves / e_total > 0.4 and dur <= 0.8:
            golpes.append(Golpe(t, "impact", dur, nivel))
        elif dur <= 0.16:
            # click = ruido de banda ancha (espectro plano); pop = tono que cae (espectro con un pico)
            largo = int(min(0.02, max(0.006, dur)) * SR)
            tipo = "click" if _planitud(x[i0:i0 + largo]) >= 0.2 else "pop"
            fin = p + int(dur / dt)
            oclusiva = tipo == "click" and picos[fin:fin + int(0.06 / dt)].max(initial=0) >= 0.7 * maximo
            if oclusiva or (tipo == "pop" and dur < 0.01):
                # ruido corto con una vocal igual de fuerte detrás, o un «tono» de 1 ms (el arranque de una vocal tras
                # una oclusiva): voz, no un efecto
                i += 1
                continue
            golpes.append(Golpe(t, tipo, dur, nivel))
        i += post
    return golpes


# ------------------------------------------------------------------ ruido que barre (whoosh, riser)

N_FFT, SALTO_ESP = 1024, 512


def _espectrograma(x: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    n = max(1, 1 + (len(x) - N_FFT) // SALTO_ESP)
    idx = np.arange(N_FFT)[None, :] + SALTO_ESP * np.arange(n)[:, None]
    marcos = x[np.minimum(idx, len(x) - 1)] * np.hanning(N_FFT)
    return np.abs(np.fft.rfft(marcos, axis=1)) ** 2, np.fft.rfftfreq(N_FFT, 1 / SR)


def _bandas(pot: np.ndarray, f: np.ndarray) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Potencia en bandas de 1/4 de octava entre 300 Hz y 10 kHz: (marcos × bandas, centro de cada banda, banda de
    cada bin o -1)."""
    bordes = 300 * 2 ** (np.arange(0, np.log2(10000 / 300) + 0.25, 0.25))
    centros = np.sqrt(bordes[:-1] * bordes[1:])
    banda_de = np.searchsorted(bordes, f, side="right") - 1
    banda_de[(f < bordes[0]) | (f >= bordes[-1])] = -1
    cols = [pot[:, banda_de == k].sum(axis=1) for k in range(len(centros))]
    return np.stack(cols, axis=1) + 1e-12, centros, banda_de


def _barrido(centroide: np.ndarray) -> tuple[float, float]:
    """(octavas entre el primer y el último tercio, correlación de rangos con el tiempo) del centroide de un tramo:
    un whoosh barre de forma seguida; una fricativa seguida de otro sonido salta."""
    if len(centroide) < 6:
        return 0.0, 0.0
    borde = len(centroide) // 8  # los bordes del tramo arrastran lo que suena antes y después
    log = np.log2(centroide[borde:len(centroide) - borde])
    tercio = len(log) // 3
    octavas = float(np.median(log[-tercio:]) - np.median(log[:tercio]))
    rangos = np.argsort(np.argsort(log))
    orden = float(np.corrcoef(rangos, np.arange(len(log)))[0, 1]) if np.ptp(rangos) else 0.0
    return octavas, orden


def barridos(x: np.ndarray) -> list[Golpe]:
    """Whoosh y riser: bandas que suben ≥ 12 dB sobre su mediana del último segundo y medio (lo que suena siempre,
    voz o música, queda en la mediana) en al menos un tercio del espectro, durante ≥ 0,18 s."""
    pot, f = _espectrograma(x)
    dt = SALTO_ESP / SR
    bandas, centros, banda_de = _bandas(pot, f)
    db = 10 * np.log10(bandas)
    w = int(1.5 / dt) | 1
    rel = np.pad(db, ((w // 2, w // 2), (0, 0)), mode="edge")
    mediana = np.median(np.lib.stride_tricks.sliding_window_view(rel, w, axis=0), axis=2)
    # Tras un silencio largo la mediana local es el silencio: manda también la mediana de toda la pista.
    exceso = db - np.maximum(mediana, np.median(db, axis=0))
    sobre = exceso > 12
    # Planitud espectral dentro de cada banda que sube (media de las bandas): ruido (whoosh, riser) ≈ 0,5; voz con
    # armónicos, bastante menos.
    p = pot + 1e-12
    plan_banda = np.stack([np.exp(np.log(p[:, banda_de == k]).mean(axis=1)) / p[:, banda_de == k].mean(axis=1)
                           for k in range(len(centros))], axis=1)
    planitud = (plan_banda * sobre).sum(axis=1) / np.maximum(sobre.sum(axis=1), 1)
    activo = (sobre.sum(axis=1) >= 3) & (planitud >= 0.3)
    peso = np.where(sobre, exceso, 0)
    centroide = np.exp((peso * np.log(centros)).sum(axis=1) / np.maximum(peso.sum(axis=1), 1e-9))
    energia_db = 10 * np.log10((bandas * sobre).sum(axis=1) + 1e-12)  # solo lo que sube: el sonido, no la voz
    golpes: list[Golpe] = []
    i = 0
    while i < len(activo):
        if not activo[i]:
            i += 1
            continue
        j = i
        while j + 1 < len(activo) and (activo[j + 1] or (j + 2 < len(activo) and activo[j + 2])):
            j += 1
        while not activo[j]:
            j -= 1
        dur = (j - i + 1) * dt
        if dur >= 0.18:
            seg = slice(i, j + 1)
            octavas, orden = _barrido(centroide[seg][sobre[seg].any(axis=1)])
            e = energia_db[seg]
            tercio = max(1, len(e) // 3)
            sube = float(np.mean(e[-tercio:]) - np.mean(e[:tercio]))
            pico_al_final = int(np.argmax(e)) >= 0.75 * (len(e) - 1)
            t0, t1 = i * dt, (j + 1) * dt
            nivel = _nivel_pico(x, t0, t1)
            if dur >= 0.35 and sube >= 6 and pico_al_final:  # el riser cuenta donde acaba: lleva a ese momento
                golpes.append(Golpe(round(t1, 3), "riser", round(dur, 3), nivel))
            elif dur <= 1.5 and abs(octavas) >= 0.2 and abs(orden) >= 0.7 and activo[seg].mean() >= 0.9:  # seguido
                golpes.append(Golpe(round((t0 + t1) / 2, 3), "whoosh", round(dur, 3), nivel,
                                    "ascendente" if octavas > 0 else "descendente"))
        i = j + 1
    return golpes


# ------------------------------------------------------------------ pulso

def flujo_espectral(x: np.ndarray, hasta_hz: float | None = None) -> tuple[np.ndarray, float]:
    """(fuerza de onset por marco, marcos por segundo); con hasta_hz, solo de los bins por debajo (el bombo)."""
    n_fft, salto = 1024, 256
    n = max(1, 1 + (len(x) - n_fft) // salto)
    idx = np.arange(n_fft)[None, :] + salto * np.arange(n)[:, None]
    mag = np.abs(np.fft.rfft(x[np.minimum(idx, len(x) - 1)] * np.hanning(n_fft), axis=1))
    if hasta_hz is not None:
        mag = mag[:, np.fft.rfftfreq(n_fft, 1 / SR) <= hasta_hz]
    log = np.log1p(1000 * mag)
    flujo = np.concatenate([[0.0], np.maximum(0, np.diff(log, axis=0)).sum(axis=1)])
    return flujo, SR / salto


def pulso(x: np.ndarray) -> dict | None:
    """{"bpm", "claridad" (0–1), "fase_s"} o None si no hay pulso claro (sin música o sin ritmo)."""
    flujo, fps = flujo_espectral(x)
    if len(flujo) < fps * 4:
        return None
    m = int(fps * 0.4)
    suave = np.convolve(flujo, np.ones(m) / m, mode="same")
    o = np.maximum(0, flujo - suave)
    o = o - o.mean()
    n = len(o)
    acf = np.fft.irfft(np.abs(np.fft.rfft(o, 2 * n)) ** 2)[:n]
    if acf[0] <= 0:
        return None
    acf = acf / acf[0]
    lags = np.arange(int(fps * 60 / 200), int(fps * 60 / 60) + 1)
    bpms = 60 * fps / lags
    peso = np.exp(-0.5 * (np.log2(bpms / 120) / 1.0) ** 2)
    k = int(np.argmax(acf[lags] * peso))
    lag = float(lags[k])
    if 0 < k < len(lags) - 1:  # interpolación parabólica del pico
        y0, y1, y2 = acf[lags[k] - 1], acf[lags[k]], acf[lags[k] + 1]
        den = y0 - 2 * y1 + y2
        if den != 0:
            lag += 0.5 * (y0 - y2) / den
    claridad = float(acf[lags[k]])
    if claridad < 0.2:
        return None
    periodo = lag / fps
    # fase: el desfase que más onset de graves (bombo) junta en la rejilla del pulso; sin graves, el de todo
    graves, _ = flujo_espectral(x, 200)
    base = graves if graves.max() > 1.0 else flujo
    rejilla = lambda ph: base[np.round(ph + lag * np.arange(int((len(base) - ph) / lag))).astype(int)].sum()  # noqa: E731
    fase = float(int(np.argmax([rejilla(ph) for ph in range(int(lag))])) / fps) + 512 / SR  # centro de la ventana
    return {"bpm": round(float(60 / periodo), 1), "claridad": round(claridad, 2), "fase_s": round(fase, 3)}


def energia(p: dict | None) -> str | None:
    """shortcut: heurística por tempo y claridad del pulso (no separa la música de la voz); con reels reales, calibrar."""
    if p is None:
        return None
    if p["bpm"] >= 118 and p["claridad"] >= 0.35:
        return "alta"
    if p["bpm"] < 95 or p["claridad"] < 0.25:
        return "baja"
    return "media"


def al_pulso(t: float, p: dict, tolerancia: float = 0.10) -> bool:
    periodo = 60 / p["bpm"]
    fase = ((t - p["fase_s"]) / periodo) % 1
    return min(fase, 1 - fase) <= tolerancia


def quitar_musica(golpes: list[Golpe], p: dict | None) -> list[Golpe]:
    """Fuera los transitorios (pop, click, impact) que caen en la rejilla de la música (pulso o medio pulso, ±40 ms):
    son el bombo, la caja o el charles, no efectos de la edición.
    shortcut: un efecto puesto justo a tiempo con la música también se va; si hiciera falta, separar por timbre."""
    if p is None:
        return golpes
    medio = 30 / p["bpm"]
    def en_rejilla(t: float) -> bool:
        fase = ((t - p["fase_s"]) / medio) % 1
        return min(fase, 1 - fase) * medio <= 0.04
    return [g for g in golpes if g.tipo not in ("pop", "click", "impact") or not en_rejilla(g.t)]


def nivel_referencia(x: np.ndarray) -> float:
    """dBFS típico del reel (mediana del RMS de 50 ms de lo que suena)."""
    paso = int(0.05 * SR)
    rms = np.array([np.sqrt(np.mean(x[k:k + paso] ** 2)) for k in range(0, max(1, len(x) - paso + 1), paso)])
    db = 20 * np.log10(rms + 1e-10)
    sonando = db[db > -50]
    return float(np.median(sonando)) if len(sonando) else -50.0


def analizar(x: np.ndarray) -> dict:
    p = pulso(x)
    golpes = sorted(quitar_musica(transitorios(x), p) + barridos(x), key=lambda g: g.t)
    return {"golpes": golpes, "pulso": p, "referencia_db": round(nivel_referencia(x), 1)}
