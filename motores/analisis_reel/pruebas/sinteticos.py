"""Vídeos y audios sintéticos para las pruebas de analisis_reel (nada de material de terceros).

El vídeo se monta con fuentes lavfi de ffmpeg (testsrc2, mandelbrot, sierpinski, smptehdbars, gradients) y xfade; el
audio se sintetiza con numpy (voz simulada, whoosh, pop, click, impacto, subida y música con pulso) y se escribe en WAV.
Los segundos «esperados» de cada cosa están en las constantes de abajo.
"""
from __future__ import annotations

import subprocess
import wave
from pathlib import Path

import numpy as np

SR = 22050
FPS = 30

# Vídeo: cortes (segundo, tipo), un punch-in (zoom dentro del plano) y un flash que no es corte.
CORTES = [(2.0, "duro"), (6.1, "zoom"), (9.1, "barrido"), (11.25, "fundido")]
ZOOM_S = 4.0
FLASH_S = 7.5
DURACION_VIDEO = 13.5

# Audio con voz: golpes (segundo, tipo, forma).
GOLPES = [(2.0, "whoosh", "ascendente"), (4.0, "pop", None), (6.0, "impact", None), (7.0, "click", None),
          (8.0, "riser", None), (10.5, "whoosh", "descendente")]
DURACION_AUDIO = 12.0


def _ffmpeg(*args: str) -> None:
    subprocess.run(["ffmpeg", "-v", "error", "-y", *args], check=True)


def video_cortes(carpeta: Path, audio: Path | None = None) -> Path:
    """13,5 s a 30 fps, 360×640: duro a 2,0; punch-in ×1,3 a 4,0; zoom (xfade zoomin 0,2 s) a 6,1; flash de 2
    fotogramas a 7,5 (no es corte); barrido (slideleft 0,2 s) a 9,1; fundido (fade 0,5 s) a 11,25."""
    carpeta.mkdir(parents=True, exist_ok=True)
    fuentes = ["testsrc2", "mandelbrot", "sierpinski", "smptehdbars", "gradients"]
    fotos = []
    for f in fuentes:
        foto = carpeta / f"{f}.png"
        # sierpinski y gradients sacan colores al azar: fijados el vídeo sale siempre igual (si no, a veces el
        # degradado se parecía a las barras y el fundido no se veía).
        fijo = {"sierpinski": ":seed=1", "gradients": ":c0=0xff4000:c1=0x0040ff:x0=0:y0=0:x1=360:y1=640:seed=1"}.get(f, "")
        _ffmpeg("-f", "lavfi", "-i", f"{f}=s=360x640:r=30{fijo}", "-frames:v", "1", str(foto))
        fotos.append(foto)
    largos = [2.0, 2.0, 2.1, 3.2, 2.5, 2.5]  # A, B, B ampliado, C, D, E
    entradas: list[str] = []
    for foto, largo in zip([fotos[0], fotos[1], fotos[1], fotos[2], fotos[3], fotos[4]], largos):
        entradas += ["-loop", "1", "-framerate", str(FPS), "-t", str(largo), "-i", str(foto)]
    norma = "fps=30,format=yuv420p,setsar=1,settb=AVTB"
    grafo = ";".join([
        f"[0]{norma}[a]", f"[1]{norma}[b1]", f"[2]crop=iw/1.3:ih/1.3,scale=360:640,{norma}[b2]",
        f"[3]{norma}[c]", f"[4]{norma}[d]", f"[5]{norma}[e]",
        "[a][b1][b2]concat=n=3:v=1:a=0,settb=AVTB[ab]",
        "[ab][c]xfade=transition=zoomin:duration=0.2:offset=6.0[abc]",
        "[abc][d]xfade=transition=slideleft:duration=0.2:offset=9.0[abcd]",
        "[abcd][e]xfade=transition=fade:duration=0.5:offset=11.0[todo]",
        f"[todo]drawbox=c=white:t=fill:enable='between(t,{FLASH_S - 0.01},{FLASH_S + 0.05})',"
        "noise=alls=3:allf=t[v]",
    ])
    destino = carpeta / ("reel_con_audio.mp4" if audio else "reel.mp4")
    extra = ["-i", str(audio), "-map", "[v]", "-map", f"{len(largos)}:a", "-c:a", "aac", "-shortest"] if audio else ["-map", "[v]"]
    _ffmpeg(*entradas, "-filter_complex", grafo, *extra, "-c:v", "libx264", "-pix_fmt", "yuv420p", "-r", "30", str(destino))
    return destino


# Pantalla partida (como los reels de pantalla grabada + persona): arriba una «grabación» que se desplaza a saltos,
# abajo la persona y un subtítulo que cambia cada SUBTITULO_CADA_S. El único corte de verdad: la mitad de abajo cambia
# de plano en CORTE_PARTIDA_S.
SUBTITULO_CADA_S = 0.7
CORTE_PARTIDA_S = 4.0
DURACION_PARTIDA = 8.0


def video_partido(carpeta: Path) -> Path:
    import cv2
    carpeta.mkdir(parents=True, exist_ok=True)
    ancho, alto = 360, 640
    rng = np.random.default_rng(11)
    textura = lambda h, w: cv2.GaussianBlur(rng.integers(0, 256, (h, w, 3), dtype=np.uint8), (0, 0), 6)  # noqa: E731
    pantalla = cv2.normalize(textura(alto * 4, ancho), None, 0, 255, cv2.NORM_MINMAX)
    personas = [cv2.normalize(textura(alto // 2, ancho), None, 0, 255, cv2.NORM_MINMAX) for _ in range(2)]
    palabras = ["HOLA", "ESTO", "QUE VEN", "AQUI", "ES MI", "NUEVO", "ASISTENTE", "PERSONAL", "Y SE", "CONECTA",
                "DIRECTO", "A MI", "VOZ"]
    destino = carpeta / "partido.mp4"
    proc = subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", f"{ancho}x{alto}",
                             "-r", str(FPS), "-i", "-", "-c:v", "libx264", "-pix_fmt", "yuv420p", str(destino)],
                            stdin=subprocess.PIPE)
    for i in range(int(DURACION_PARTIDA * FPS)):
        t = i / FPS
        img = np.empty((alto, ancho, 3), np.uint8)
        y0 = 16 * int(t / 1.3)  # la grabación de arriba salta 16 px cada 1,3 s (scroll)
        img[: alto // 2] = pantalla[y0:y0 + alto // 2]
        img[alto // 2:] = personas[int(t >= CORTE_PARTIDA_S)]
        texto = palabras[int(t / SUBTITULO_CADA_S) % len(palabras)]
        for grosor, color in ((12, (0, 0, 0)), (4, (255, 255, 255))):
            cv2.putText(img, texto, (20, alto // 2 + 40), cv2.FONT_HERSHEY_DUPLEX, 2.0, color, grosor, cv2.LINE_AA)
        proc.stdin.write(img.tobytes())
    proc.stdin.close()
    assert proc.wait() == 0
    return destino


# Subtítulo de una palabra por pantalla (blanco con contorno negro) sobre un degradado de tonos medios; con
# resaltar_cada=3, una de cada tres palabras sale en amarillo. Colores fijos.
PALABRA_S = 0.5
PALABRAS_SUB = ["HOLA", "ESTO", "VALE", "CASA", "TODO", "AQUI", "BIEN", "MUCHO", "NUEVO", "DATO", "PASO", "MODO"]
AMARILLO = (0, 255, 255)  # BGR


def video_subtitulos(carpeta: Path, resaltar_cada: int | None = 3, con_texto: bool = True,
                     karaoke: bool = False) -> tuple[Path, list[dict]]:
    """(vídeo, palabras de la transcripción): 12 palabras de PALABRA_S s, 360×640 a 30 fps. Con karaoke, 3 palabras por
    pantalla (una por línea) y la que se dice en amarillo."""
    import cv2
    carpeta.mkdir(parents=True, exist_ok=True)
    ancho, alto = 360, 640
    yy, xx = np.mgrid[0:alto, 0:ancho]
    fondo = np.stack([90 + 60 * xx / ancho, 100 + 40 * yy / alto, 140 - 50 * yy / alto], axis=-1).astype(np.uint8)
    nombre = f"subs_{resaltar_cada}_{int(con_texto)}_{int(karaoke)}.mp4"
    destino = carpeta / nombre
    proc = subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", f"{ancho}x{alto}",
                             "-r", str(FPS), "-i", "-", "-c:v", "libx264", "-pix_fmt", "yuv420p", str(destino)],
                            stdin=subprocess.PIPE)
    n = int(len(PALABRAS_SUB) * PALABRA_S * FPS)
    for i in range(n):
        img = fondo.copy()
        k = int(i / FPS / PALABRA_S)
        if karaoke:
            letra = np.zeros((alto, ancho), np.uint8)
            amarilla = np.zeros((alto, ancho), np.uint8)
            for j in range(3):
                g = k - k % 3 + j
                cv2.putText(amarilla if g == k else letra, PALABRAS_SUB[g], (60, 300 + 80 * j), cv2.FONT_HERSHEY_DUPLEX,
                            1.6, 255, 4, cv2.LINE_AA)
            img[cv2.dilate(letra | amarilla, np.ones((9, 9), np.uint8)) > 0] = 0
            img[letra > 128] = (255, 255, 255)
            img[amarilla > 128] = AMARILLO
        elif con_texto:
            color = AMARILLO if resaltar_cada and k % resaltar_cada == resaltar_cada - 1 else (255, 255, 255)
            letra = np.zeros((alto, ancho), np.uint8)
            cv2.putText(letra, PALABRAS_SUB[k], (40, 420), cv2.FONT_HERSHEY_DUPLEX, 2.4, 255, 6, cv2.LINE_AA)
            img[cv2.dilate(letra, np.ones((9, 9), np.uint8)) > 0] = 0  # contorno negro de 4 px
            img[letra > 128] = color
        proc.stdin.write(img.tobytes())
    proc.stdin.close()
    assert proc.wait() == 0
    palabras = [{"texto": p, "inicio": k * PALABRA_S, "fin": (k + 1) * PALABRA_S} for k, p in enumerate(PALABRAS_SUB)]
    return destino, palabras


# ------------------------------------------------------------------ audio

def escribir_wav(ruta: Path, x: np.ndarray, sr: int = SR) -> Path:
    ruta.parent.mkdir(parents=True, exist_ok=True)
    y = np.clip(x, -1, 1)
    with wave.open(str(ruta), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(sr)
        w.writeframes((y * 32767).astype("<i2").tobytes())
    return ruta


def _ruido_barrido(dur: float, f0: float, f1: float, ancho: float, rng: np.random.Generator) -> np.ndarray:
    """Ruido blanco filtrado con una banda que va de f0 a f1 (barrido logarítmico), por bloques con solape."""
    n = int(dur * SR)
    ruido = rng.standard_normal(n + 2048)
    tam, salto = 1024, 256
    ventana = np.hanning(tam)
    salida = np.zeros_like(ruido)
    peso = np.zeros_like(ruido)
    freqs = np.fft.rfftfreq(tam, 1 / SR)
    for i in range(0, n, salto):
        frac = min(1.0, i / max(1, n))
        fc = f0 * (f1 / f0) ** frac
        mascara = np.exp(-0.5 * (np.log2(np.maximum(freqs, 1) / fc) / ancho) ** 2)
        bloque = np.fft.irfft(np.fft.rfft(ruido[i:i + tam] * ventana) * mascara, tam)
        salida[i:i + tam] += bloque * ventana
        peso[i:i + tam] += ventana ** 2
    y = salida[:n] / np.maximum(peso[:n], 1e-3)
    return y / (np.max(np.abs(y)) + 1e-9)


def whoosh(asc: bool, rng: np.random.Generator, dur: float = 0.5) -> np.ndarray:
    y = _ruido_barrido(dur, 600 if asc else 8000, 8000 if asc else 600, 0.6, rng)
    t = np.linspace(0, 1, len(y))
    return y * np.sin(np.pi * t) ** 1.5


def pop() -> np.ndarray:
    t = np.arange(int(0.06 * SR)) / SR
    f = 1800 * (700 / 1800) ** (t / 0.04)
    return np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / 0.012) * np.minimum(1, t / 0.001)


def click(rng: np.random.Generator) -> np.ndarray:
    t = np.arange(int(0.012 * SR)) / SR
    return rng.standard_normal(len(t)) * np.exp(-t / 0.002)


def impacto(rng: np.random.Generator) -> np.ndarray:
    t = np.arange(int(0.6 * SR)) / SR
    f = 45 + 50 * np.exp(-t / 0.05)
    cuerpo = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / 0.15)
    golpe = rng.standard_normal(len(t)) * np.exp(-t / 0.004) * 0.3
    return (cuerpo + golpe) * np.minimum(1, t / 0.002)


def subida(rng: np.random.Generator, dur: float = 1.8) -> np.ndarray:
    y = _ruido_barrido(dur, 400, 8000, 0.7, rng)
    t = np.linspace(0, 1, len(y))
    return y * (0.03 + 0.97 * t ** 2.5)


def voz(dur: float, rng: np.random.Generator, desde: float = 0.3) -> np.ndarray:
    """Voz simulada: sílabas con armónicos (f0 ≈ 130 Hz, formantes 700/1200/2600 Hz), ataques suaves, pausas, alguna
    fricativa (ruido agudo ~90 ms) y alguna oclusiva (ráfaga de 8 ms antes de la vocal)."""
    n = int(dur * SR)
    y = np.zeros(n)
    t0 = desde
    while t0 < dur - 0.4:
        silabas = int(rng.integers(3, 8))
        for _ in range(silabas):
            largo = float(rng.uniform(0.13, 0.28))
            i0, i1 = int(t0 * SR), min(n, int((t0 + largo) * SR))
            if i1 - i0 < 64:
                break
            t = np.arange(i1 - i0) / SR
            f0 = 130 * (1 + 0.04 * np.sin(2 * np.pi * 3 * t)) * float(rng.uniform(0.9, 1.15))
            fase = 2 * np.pi * np.cumsum(f0) / SR
            s = np.zeros_like(t)
            for k in range(1, 30):
                fk = 130 * k
                ganancia = sum(np.exp(-0.5 * ((fk - fm) / bw) ** 2) for fm, bw in ((700, 150), (1200, 200), (2600, 300)))
                s += (ganancia + 0.05) / k * np.sin(k * fase)
            env = np.minimum(1, t / 0.035) * np.minimum(1, (largo - t) / 0.04)
            y[i0:i1] += 0.25 * s / (np.max(np.abs(s)) + 1e-9) * np.clip(env, 0, 1)
            r = rng.random()
            if r < 0.2:  # fricativa tras la sílaba
                fr = _ruido_barrido(0.09, 6000, 6500, 0.3, rng) * np.hanning(int(0.09 * SR)) * 0.08
                j = i1
                y[j:j + len(fr)] += fr[: max(0, n - j)]
            elif r < 0.35:  # oclusiva antes de la vocal
                b = rng.standard_normal(int(0.008 * SR)) * 0.06
                j = max(0, i0 - len(b))
                y[j:j + len(b)] += b
            t0 += largo + float(rng.uniform(0.02, 0.06))
        t0 += float(rng.uniform(0.25, 0.6))
    return y


def _poner(y: np.ndarray, s: np.ndarray, t: float, nivel: float) -> None:
    i = int(t * SR)
    j = min(len(y), i + len(s))
    y[i:j] += s[: j - i] * nivel


def audio_golpes(ruta: Path, con_voz: bool = True, semilla: int = 7) -> Path:
    """12 s: voz simulada de fondo y los golpes de GOLPES. El whoosh y la subida se colocan con su centro/final en
    el segundo indicado (whoosh: centrado; subida: acaba en 8,0 + 1,8)."""
    rng = np.random.default_rng(semilla)
    y = voz(DURACION_AUDIO, rng) if con_voz else np.zeros(int(DURACION_AUDIO * SR))
    for t, tipo, forma in GOLPES:
        if tipo == "whoosh":
            _poner(y, whoosh(forma == "ascendente", rng), t - 0.25, 0.35)
        elif tipo == "pop":
            _poner(y, pop(), t, 0.35)
        elif tipo == "click":
            _poner(y, click(rng), t, 0.4)
        elif tipo == "impact":
            _poner(y, impacto(rng), t, 0.5)
        elif tipo == "riser":
            _poner(y, subida(rng), t, 0.3)
    return escribir_wav(ruta, y)


def audio_voz(ruta: Path, semilla: int = 3, dur: float = 12.0) -> Path:
    return escribir_wav(ruta, voz(dur, np.random.default_rng(semilla)))


def audio_musica(ruta: Path, bpm: float, dur: float = 12.0, con_voz: bool = False, semilla: int = 5) -> Path:
    """Bombo en cada pulso, charles a contratiempo y un acorde de fondo; opcionalmente con voz encima."""
    rng = np.random.default_rng(semilla)
    n = int(dur * SR)
    t = np.arange(n) / SR
    y = 0.04 * sum(np.sin(2 * np.pi * f * t) for f in (220, 277.2, 329.6))
    periodo = 60 / bpm
    tb = np.arange(int(0.25 * SR)) / SR
    bombo = np.sin(2 * np.pi * np.cumsum(50 + 80 * np.exp(-tb / 0.02)) / SR) * np.exp(-tb / 0.07)
    charles = rng.standard_normal(int(0.03 * SR)) * np.exp(-np.arange(int(0.03 * SR)) / SR / 0.006)
    k = 0.2
    while k < dur - 0.3:
        _poner(y, bombo, k, 0.5)
        _poner(y, charles, k + periodo / 2, 0.12)
        k += periodo
    if con_voz:
        y = y + voz(dur, rng)
    return escribir_wav(ruta, y)
