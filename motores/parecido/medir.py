"""Medidas de un vídeo (o de sus fotogramas) y su comparación para el parecido de un estilo (Fase 7, R8).

Solo numpy, opencv y ffmpeg. Cada aspecto da una nota de 0 a 100:
- ritmo: duración media de plano y reparto de los cortes (lo regular o irregular que es), con los cortes de
  analisis_reel (el mismo criterio que spec.ritmo) cuando hay vídeo.
- subtitulos: posición (alto en pantalla), tamaño relativo, palabras por pantalla y mayúsculas, en los cuadros.
- color: histograma de tono/saturación/brillo (con el estilo en modo «marca» no cuenta para la nota).
- sonidos: golpes y subidas por minuto (sin audio de la referencia no se mide).
- zooms: zooms (de golpe o suaves) por minuto dentro de cada plano.

shortcut: detectores sencillos (contraste y bordes, sin OCR ni modelos) y golpes con energía; se afinan cuando el
integrador lo pruebe con reels reales. El detector mejor de golpes vive en motores/analisis_reel (otro agente): cuando
esté en main, `golpes_y_subidas` puede usarlo.
"""
from __future__ import annotations

import math
import subprocess
from pathlib import Path

import cv2
import numpy as np

from analisis_reel import video as analisis_video
from comun import motor

ANCHO, ALTO = 270, 480
FPS = 5
MAXIMO_S = 180  # un reel; lo que pase de 3 minutos no cambia el patrón
TASA_AUDIO = 16000
UMBRAL_AFINABLE = 70
ASPECTOS = ("ritmo", "subtitulos", "color", "sonidos", "zooms")
ILEGIBLE = "No se pudo leer el vídeo. Prueba con otro archivo o expórtalo de nuevo."

Cuadro = tuple[float, np.ndarray]  # (segundo, imagen BGR de ANCHO×ALTO)


# ── cuadros ──

def cuadros_de_video(video: Path) -> list[Cuadro]:
    proc = motor.correr(["ffmpeg", "-v", "error", "-t", str(MAXIMO_S), "-i", str(video), "-an", "-vf",
                         f"fps={FPS},scale={ANCHO}:{ALTO}", "-f", "rawvideo", "-pix_fmt", "bgr24", "-"],
                        "video_ilegible", ILEGIBLE)
    tam = ANCHO * ALTO * 3
    n = len(proc.stdout) // tam
    if n == 0:
        raise motor.error_sin_imagen("ffmpeg no sacó ningún cuadro")
    datos = np.frombuffer(proc.stdout[: n * tam], np.uint8).reshape(n, ALTO, ANCHO, 3)
    return [(i / FPS, datos[i]) for i in range(n)]


def cuadros_de_fotos(fotos: list[tuple[Path, float]]) -> list[Cuadro]:
    cuadros = []
    for ruta, t in sorted(fotos, key=lambda f: f[1]):
        img = cv2.imread(str(ruta), cv2.IMREAD_COLOR)
        if img is not None:
            cuadros.append((float(t), cv2.resize(img, (ANCHO, ALTO), interpolation=cv2.INTER_AREA)))
    return cuadros


# ── ritmo y zooms ──

def _gris_peq(img: np.ndarray) -> np.ndarray:
    g = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    return cv2.GaussianBlur(cv2.resize(g, (90, 160), interpolation=cv2.INTER_AREA), (5, 5), 0).astype(np.float32) / 255


def _hist(img: np.ndarray) -> np.ndarray:
    hsv = cv2.cvtColor(img, cv2.COLOR_BGR2HSV)
    h = cv2.calcHist([hsv], [0, 1, 2], None, [12, 4, 4], [0, 180, 0, 256, 0, 256]).flatten()
    return h / max(h.sum(), 1)


def _bhatt(a: np.ndarray, b: np.ndarray) -> float:
    return float(cv2.compareHist(a.astype(np.float32), b.astype(np.float32), cv2.HISTCMP_BHATTACHARYYA))


def _ampliar(g: np.ndarray, s: float) -> np.ndarray:
    h, w = g.shape
    ch, cw = int(round(h / s)), int(round(w / s))
    y0, x0 = (h - ch) // 2, (w - cw) // 2
    return cv2.resize(g[y0:y0 + ch, x0:x0 + cw], (w, h), interpolation=cv2.INTER_LINEAR)


ESCALAS = (1.06, 1.12, 1.2, 1.3)


def zoom_entre(a: np.ndarray, b: np.ndarray) -> float:
    """Escala de `a` a `b` (gris pequeño): > 1 acerca, < 1 aleja, 1 sin zoom claro."""
    base = float(np.abs(a - b).mean())
    if base < 0.015:
        return 1.0
    mejor, escala = base, 1.0
    for s in ESCALAS:
        d = float(np.abs(_ampliar(a, s) - b).mean())
        if d < mejor:
            mejor, escala = d, s
        d = float(np.abs(a - _ampliar(b, s)).mean())
        if d < mejor:
            mejor, escala = d, 1 / s
    return escala if mejor < 0.6 * base else 1.0


def cortes_y_zooms(cuadros: list[Cuadro]) -> tuple[list[float], int]:
    """Segundos de los cortes y número de zooms (rachas de ventanas de ~1 s con zoom dentro de un plano)."""
    grises = [_gris_peq(c) for _, c in cuadros]
    hists = [_hist(c) for _, c in cuadros]
    cortes, inicios = [], [0]
    for i in range(1, len(cuadros)):
        cambio = _bhatt(hists[i - 1], hists[i]) > 0.3 or float(np.abs(grises[i - 1] - grises[i]).mean()) > 0.12
        if cambio and zoom_entre(grises[i - 1], grises[i]) == 1.0:
            cortes.append(cuadros[i][0])
            inicios.append(i)
    zooms = 0
    for a, b in zip(inicios, inicios[1:] + [len(cuadros)]):
        racha = False
        i = a
        while i < b - 1:
            j = next((k for k in range(i + 1, b) if cuadros[k][0] - cuadros[i][0] >= 0.99), b - 1)
            hay = zoom_entre(grises[i], grises[j]) != 1.0
            if hay and not racha:
                zooms += 1
            racha = hay
            i = j
    return cortes, zooms


def medir_ritmo(cortes: list[float], duracion: float) -> dict:
    bordes = [0.0, *cortes, duracion]
    planos = [b - a for a, b in zip(bordes, bordes[1:]) if b > a]
    media = duracion / (len(cortes) + 1)
    cv = float(np.std(planos) / np.mean(planos)) if len(planos) > 1 else 0.0
    return {"cortes": len(cortes), "plano_medio_s": round(media, 2), "variacion": round(cv, 2)}


# ── subtítulos ──

def caja_de_texto(img: np.ndarray) -> dict | None:
    """La línea de texto más grande del cuadro: bordes fuertes en píxeles muy claros u oscuros, juntados en horizontal."""
    g = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    grad = cv2.morphologyEx(g, cv2.MORPH_GRADIENT, np.ones((3, 3), np.uint8))
    extremos = cv2.dilate(((g > 200) | (g < 55)).astype(np.uint8), np.ones((3, 3), np.uint8))
    tinta = ((grad > 90) & (extremos > 0)).astype(np.uint8)
    linea = cv2.morphologyEx(tinta, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_RECT, (15, 3)))
    n, _, stats, _ = cv2.connectedComponentsWithStats(linea)
    mejor = None
    for x, y, w, h, _area in stats[1:n]:
        if w < 0.15 * ANCHO or not (0.02 * ALTO <= h <= 0.15 * ALTO) or w < 2 * h:
            continue
        caja = tinta[y:y + h, x:x + w]
        if caja.mean() < 0.12:
            continue
        if mejor is None or w * h > mejor[2] * mejor[3]:
            mejor = (x, y, w, h)
    if mejor is None:
        return None
    x, y, w, h = mejor
    # El relleno de las letras (claro, o oscuro si es texto oscuro sobre caja clara), recortado a lo que ocupa.
    zona = g[max(0, y - 2):y + h + 2, max(0, x - 2):x + w + 2]
    relleno = zona > 170 if (zona > 170).mean() > 0.03 else zona < 70
    filas_con = np.where(relleno.any(axis=1))[0]
    if len(filas_con) == 0:
        return None
    relleno = relleno[filas_con[0]:filas_con[-1] + 1]
    alto_letra = len(relleno)
    # Palabras: huecos de columnas vacías de al menos un 30 % del alto de la letra (entre letras son más estrechos).
    palabras, hueco = 0, 0
    for c in relleno.any(axis=0):
        if c:
            if palabras == 0 or hueco >= max(3, 0.3 * alto_letra):
                palabras += 1
            hueco = 0
        else:
            hueco += 1
    # Mayúsculas: casi todas las filas con tinta van llenas; en minúsculas, las de las astas (b, d, h, l) van casi vacías.
    filas = relleno.mean(axis=1)
    llenas = filas > 0.5 * filas.max()
    return {"y": (y + h / 2) / ALTO, "alto": h / ALTO, "palabras": max(palabras, 1),
            "mayusculas": bool(llenas.sum() / len(filas) > 0.8)}


def medir_subtitulos(cuadros: list[Cuadro]) -> dict:
    cajas = [c for c in (caja_de_texto(img) for _, img in cuadros) if c]
    if not cajas:
        return {"presencia": 0.0, "y": None, "alto": None, "palabras": None, "mayusculas": None}
    return {
        "presencia": round(len(cajas) / len(cuadros), 2),
        "y": round(float(np.median([c["y"] for c in cajas])), 3),
        "alto": round(float(np.median([c["alto"] for c in cajas])), 3),
        "palabras": round(float(np.median([c["palabras"] for c in cajas])), 1),
        "mayusculas": sum(c["mayusculas"] for c in cajas) > len(cajas) / 2,
    }


# ── color ──

def medir_color(cuadros: list[Cuadro]) -> dict:
    hist = np.mean([_hist(c) for _, c in cuadros], axis=0)
    hsv = np.concatenate([cv2.cvtColor(c, cv2.COLOR_BGR2HSV).reshape(-1, 3) for _, c in cuadros[:: max(1, len(cuadros) // 30)]])
    return {"hist": [round(float(x), 5) for x in hist], "brillo": round(float(hsv[:, 2].mean()) / 255, 3),
            "saturacion": round(float(hsv[:, 1].mean()) / 255, 3)}


# ── sonidos ──

def audio_de(video: Path) -> np.ndarray | None:
    """El audio mono a 16 kHz, o None si el vídeo no tiene sonido."""
    proc = subprocess.run(["ffmpeg", "-v", "error", "-t", str(MAXIMO_S), "-i", str(video), "-vn", "-ac", "1", "-ar",
                           str(TASA_AUDIO), "-f", "s16le", "-"], capture_output=True)
    if proc.returncode != 0 or not proc.stdout:
        return None
    return np.frombuffer(proc.stdout[: len(proc.stdout) // 2 * 2], np.int16).astype(np.float32) / 32768


def golpes_y_subidas(audio: np.ndarray) -> dict:
    """shortcut: golpe = la energía salta ×3,5 sobre los 200 ms de antes; subida = 1 s de energía que crece ×4 sin parar.
    La voz también da golpes: vale para comparar dos vídeos hablados, no para contar efectos exactos."""
    salto = 256
    n = len(audio) // salto
    if n < 4:
        return {"golpes_min": 0.0, "subidas_min": 0.0}
    e = np.sqrt((audio[: n * salto].reshape(n, salto) ** 2).mean(axis=1))
    golpes, ultimo = 0, -10**9
    for i in range(12, n):
        if e[i] > 0.02 and e[i] > 3.5 * e[i - 12:i].mean() + 1e-4 and i - ultimo > 12:
            golpes += 1
            ultimo = i
    ventana = TASA_AUDIO // salto  # ~1 s
    subidas, i = 0, 0
    while i + ventana < n:
        tramo = e[i:i + ventana]
        if tramo[-1] > 0.02 and tramo[-1] > 4 * (tramo[0] + 1e-4) and np.corrcoef(np.arange(ventana), tramo)[0, 1] > 0.9:
            subidas += 1
            i += ventana
        else:
            i += ventana // 4
    minutos = n * salto / TASA_AUDIO / 60
    return {"golpes_min": round(golpes / minutos, 1), "subidas_min": round(subidas / minutos, 1)}


# ── medir y comparar ──

def medir(cuadros: list[Cuadro], duracion: float, audio: np.ndarray | None, cortes: list[float] | None = None) -> dict:
    """`cortes`: los del vídeo con el criterio de analisis_reel (el mismo que da spec.ritmo); sin ellos (solo fotos),
    los de los cuadros."""
    propios, zooms = cortes_y_zooms(cuadros)
    cortes = propios if cortes is None else cortes
    minutos = max(duracion, 1.0) / 60
    return {
        "duracion_s": round(duracion, 2),
        "ritmo": medir_ritmo(cortes, duracion),
        "zooms": {"zooms": zooms, "zooms_min": round(zooms / minutos, 1)},
        "subtitulos": medir_subtitulos(cuadros),
        "color": medir_color(cuadros),
        "sonidos": golpes_y_subidas(audio) if audio is not None else None,
    }


def medir_video(video: Path) -> dict:
    cuadros = cuadros_de_video(video)
    duracion = len(cuadros) / FPS
    try:
        cortes = [c["t"] for c in analisis_video.analizar(video)[0].cortes if c["t"] < duracion]
    except ValueError:  # opencv no lo abre: los cortes de los cuadros de ffmpeg
        cortes = None
    return medir(cuadros, duracion, audio_de(video), cortes)


def medir_fotos(fotos: list[tuple[Path, float]], duracion: float | None) -> dict:
    cuadros = cuadros_de_fotos(fotos)
    if not cuadros:
        raise motor.ErrorMotor("video_ilegible", "No se pudo leer ningún fotograma del reel original.", "fotogramas ilegibles")
    return medir(cuadros, duracion or cuadros[-1][0] + 0.5, None)


def parecido_razon(a: float, b: float) -> float:
    """1 si son iguales; 0,35 si uno es el doble del otro."""
    if a <= 0 and b <= 0:
        return 1.0
    if a <= 0 or b <= 0:
        return 0.0
    return math.exp(-1.5 * abs(math.log(a / b)))


def nota_ritmo(a: dict, b: dict) -> float:
    return 100 * (0.75 * parecido_razon(a["plano_medio_s"], b["plano_medio_s"]) + 0.25 * max(0.0, 1 - abs(a["variacion"] - b["variacion"])))


def nota_zooms(a: dict, b: dict) -> float:
    return 100 * parecido_razon(a["zooms_min"] + 1, b["zooms_min"] + 1)


def nota_subtitulos(a: dict, b: dict) -> float:
    presencia = 1 - abs(a["presencia"] - b["presencia"])
    if a["y"] is None or b["y"] is None:
        return 100 * presencia if a["y"] is None and b["y"] is None else 100 * presencia * 0.5
    posicion = max(0.0, 1 - abs(a["y"] - b["y"]) / 0.25)
    tam = parecido_razon(a["alto"], b["alto"])
    palabras = parecido_razon(a["palabras"], b["palabras"])
    mayus = 1.0 if a["mayusculas"] == b["mayusculas"] else 0.5
    return 100 * (0.2 * presencia + 0.35 * posicion + 0.2 * tam + 0.15 * palabras + 0.1 * mayus)


def nota_color(a: dict, b: dict) -> float:
    return 100 * max(0.0, 1 - _bhatt(np.array(a["hist"]), np.array(b["hist"])))


def nota_sonidos(a: dict, b: dict) -> float:
    return 100 * (0.7 * parecido_razon(a["golpes_min"] + 1, b["golpes_min"] + 1) + 0.3 * parecido_razon(a["subidas_min"] + 1, b["subidas_min"] + 1))


def comparar(ref: dict, ren: dict, modo: str = "marca") -> dict:
    """El `parecido` del contrato: nota 0–100, por_aspecto (None = no se pudo medir) y afinable."""
    por = {
        "ritmo": nota_ritmo(ref["ritmo"], ren["ritmo"]),
        "subtitulos": nota_subtitulos(ref["subtitulos"], ren["subtitulos"]),
        "color": nota_color(ref["color"], ren["color"]),
        "sonidos": nota_sonidos(ref["sonidos"], ren["sonidos"]) if ref["sonidos"] and ren["sonidos"] else None,
        "zooms": nota_zooms(ref["zooms"], ren["zooms"]),
    }
    por = {k: (round(v) if v is not None else None) for k, v in por.items()}
    cuenta_color = modo != "marca"
    cuentan = [k for k in ASPECTOS if por[k] is not None and (k != "color" or cuenta_color)]
    notas = []
    if not cuenta_color:
        notas.append("Con tu marca el color es el tuyo: no cuenta para la nota.")
    if por["sonidos"] is None:
        notas.append("Sin el sonido del reel original no se pueden comparar los sonidos.")
    sin_hist = lambda m: {**m, "color": {k: v for k, v in m["color"].items() if k != "hist"}}  # noqa: E731
    return {
        "nota": round(sum(por[k] for k in cuentan) / len(cuentan)) if cuentan else 0,
        "por_aspecto": por,
        "afinable": [k for k in cuentan if por[k] < UMBRAL_AFINABLE],
        "cuenta_color": cuenta_color,
        "notas": notas,
        "medidas": {"referencia": sin_hist(ref), "render": sin_hist(ren)},
    }
