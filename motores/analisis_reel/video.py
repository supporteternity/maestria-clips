"""R1 · cortes, zooms, flashes y ráfagas de fotogramas de un reel (solo numpy, opencv y pillow).

Método (propio, sin código copiado): se lee el vídeo una vez a ≤ 30 fps en gris de 96 px de ancho; la diferencia media
entre fotogramas seguidos, sobre su mediana móvil, marca los tramos «activos». Cada tramo se compara con el fotograma
de antes y el de después:
- antes ≈ después y un pico de brillo dentro → flash (no es corte);
- después = antes ampliado o reducido (ECC afín, correlación alta) → zoom dentro del plano;
- lo que cambia no pasa de un cuarto del cuadro aunque se deje mover unos píxeles (subtítulo, mano, desplazamiento de
  una pantalla grabada) → nada;
- si no, es un corte y se clasifica por su forma: 1–2 fotogramas → duro; los intermedios son mezcla de antes y
  después → fundido; flujo óptico con desplazamiento → barrido; con flujo radial (o el tramo crece) → zoom.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from pathlib import Path

import cv2
import numpy as np
from PIL import Image

ANCHO = 96
FPS_MAX = 30.0


@dataclass
class Fotogramas:
    tiempos: np.ndarray            # segundos de cada fotograma leído
    gris: np.ndarray               # N × alto × ANCHO, uint8
    brillo: np.ndarray             # brillo medio de cada fotograma (0–255)
    fps: float


@dataclass
class ResultadoVideo:
    duracion_s: float
    fps: float
    cortes: list[dict] = field(default_factory=list)
    zooms: list[dict] = field(default_factory=list)
    flashes: list[float] = field(default_factory=list)


def leer(video: Path) -> Fotogramas:
    cap = cv2.VideoCapture(str(video))
    if not cap.isOpened():
        raise ValueError("opencv no abre el vídeo")
    fps = cap.get(cv2.CAP_PROP_FPS) or FPS_MAX
    salto = max(1, int(round(fps / FPS_MAX)))
    tiempos, grises = [], []
    i = 0
    while cap.grab():
        if i % salto == 0:
            ok, img = cap.retrieve()
            if not ok:
                break
            alto = max(2, int(round(img.shape[0] * ANCHO / img.shape[1])))
            g = cv2.cvtColor(cv2.resize(img, (ANCHO, alto), interpolation=cv2.INTER_AREA), cv2.COLOR_BGR2GRAY)
            grises.append(g)
            tiempos.append(i / fps)
        i += 1
    cap.release()
    if not grises:
        raise ValueError("el vídeo no tiene fotogramas legibles")
    gris = np.stack(grises)
    return Fotogramas(np.array(tiempos), gris, gris.reshape(len(gris), -1).mean(axis=1), fps / salto)


def _dif(a: np.ndarray, b: np.ndarray) -> float:
    return float(np.mean(np.abs(a.astype(np.float32) - b.astype(np.float32))))


def _base_movil(x: np.ndarray, ventana: int) -> np.ndarray:
    """Percentil 25 móvil: el movimiento «normal» del plano, que no sube aunque media ventana sea un fundido."""
    m = ventana // 2
    rel = np.pad(x, m, mode="edge")
    return np.array([np.percentile(rel[i:i + ventana], 25) for i in range(len(x))])


def tramos_activos(f: Fotogramas) -> list[tuple[int, int]]:
    """[(a, b)]: índices de los fotogramas que cambian respecto al anterior (d[i] = cambio de i-1 a i)."""
    g = f.gris.astype(np.float32)
    d = np.concatenate([[0.0], np.abs(np.diff(g, axis=0)).mean(axis=(1, 2))])
    base = _base_movil(d, max(9, int(2 * f.fps)))
    activo = d > np.maximum(3.0, 3.0 * base)
    activo[0] = False
    tramos: list[tuple[int, int]] = []
    i = 1
    while i < len(d):
        if activo[i]:
            j = i
            while j + 1 < len(d) and (activo[j + 1] or (j + 2 < len(d) and activo[j + 2])):
                j += 1
            while not activo[j]:
                j -= 1
            tramos.append((i, j))
            i = j + 1
        else:
            i += 1
    return tramos


def escala_ecc(antes: np.ndarray, despues: np.ndarray) -> tuple[float, float]:
    """(escala, correlación): cuánto está `despues` ampliado respecto a `antes` (>1 = acercamiento)."""
    a = cv2.GaussianBlur(antes.astype(np.float32), (5, 5), 0)
    b = cv2.GaussianBlur(despues.astype(np.float32), (5, 5), 0)
    h, w = a.shape
    c = np.array([w / 2, h / 2])
    mejor = (1.0, -1.0)
    for s0 in (1.0, 1.15, 1.3, 1.5, 1 / 1.15, 1 / 1.3):
        k = 1 / s0
        warp = np.array([[k, 0, c[0] * (1 - k)], [0, k, c[1] * (1 - k)]], dtype=np.float32)
        try:
            corr, warp = cv2.findTransformECC(b, a, warp, cv2.MOTION_AFFINE,
                                              (cv2.TERM_CRITERIA_EPS | cv2.TERM_CRITERIA_COUNT, 60, 1e-5), None, 1)
        except cv2.error:
            continue
        if corr > mejor[1]:
            det = float(abs(np.linalg.det(warp[:, :2])))
            mejor = (1 / np.sqrt(det) if det > 1e-6 else 1.0, float(corr))
    return mejor


def _desplazamiento(a: np.ndarray, b: np.ndarray) -> tuple[float, float]:
    """(píxeles, respuesta) del desplazamiento global de a a b por correlación de fase (aguanta saltos grandes)."""
    ventana = cv2.createHanningWindow(a.shape[::-1], cv2.CV_32F)
    (dx, dy), resp = cv2.phaseCorrelate(a.astype(np.float32), b.astype(np.float32), ventana)
    return float(np.hypot(dx, dy)), float(resp)


def cobertura(antes: np.ndarray, despues: np.ndarray, umbral: float = 12.0, m: int = 4) -> float:
    """Parte del cuadro (rejilla de 8 × 4) que cambia aunque se deje mover hasta m px: un subtítulo nuevo, una mano o
    un desplazamiento de la pantalla grabada tapan poco; un cambio de plano, aunque sea de media pantalla, mucho."""
    a, b = antes.astype(np.float32), despues.astype(np.float32)
    h, w = a.shape[0] - 2 * m, a.shape[1] - 2 * m
    h8, w4 = h // 8 * 8, w // 4 * 4
    mejor = None
    for dy in range(-m, m + 1):
        for dx in range(-m, m + 1):
            d = np.abs(a[m:m + h8, m:m + w4] - b[m + dy:m + dy + h8, m + dx:m + dx + w4])
            d = d.reshape(8, h8 // 8, 4, w4 // 4).mean(axis=(1, 3))
            mejor = d if mejor is None else np.minimum(mejor, d)
    return float(np.mean(mejor > umbral))


COBERTURA_CORTE = 0.25  # dos de las ocho franjas: lo más que tapa un subtítulo (prueba real del 20-dic)


def _es_mezcla(antes: np.ndarray, despues: np.ndarray, medio: list[np.ndarray]) -> bool:
    """¿Los fotogramas intermedios son una mezcla lineal de antes y después (fundido)?"""
    a = antes.astype(np.float32).ravel()
    dif = despues.astype(np.float32).ravel() - a
    norma = float(np.dot(dif, dif)) + 1e-6
    alfas, restos = [], []
    for m in medio:
        x = m.astype(np.float32).ravel() - a
        alfa = float(np.dot(x, dif) / norma)
        alfas.append(alfa)
        restos.append(float(np.linalg.norm(x - alfa * dif) / np.sqrt(norma)))
    sube = all(b >= a_ - 0.1 for a_, b in zip(alfas, alfas[1:]))
    return bool(restos) and float(np.mean(restos)) < 0.3 and sube


def clasificar(f: Fotogramas, a: int, b: int) -> tuple[str, dict]:
    """Qué es el tramo activo [a, b]: ("flash"|"nada"|"zoom_plano"|"corte", extra)."""
    n = len(f.gris)
    i0, i1 = max(0, a - 2), min(n - 1, b + 1)
    antes, despues = f.gris[i0], f.gris[i1]
    cambio = _dif(antes, despues)
    pico = float(f.brillo[a:b + 1].max() - max(f.brillo[i0], f.brillo[i1]))
    mismo = cambio < 8.0
    if pico > 40 and mismo:
        return "flash", {}
    if mismo:
        return "nada", {}
    escala, corr = escala_ecc(antes, despues)
    if corr > 0.9 and abs(escala - 1) > 0.05:
        return "zoom_plano", {"escala": round(float(escala), 2)}
    if cobertura(antes, despues) <= COBERTURA_CORTE:  # después del zoom: uno suave cambia poco cada trozo
        return "nada", {}
    largo = b - a + 1
    extra = {"flash": pico > 40}
    if largo <= 2:
        return "corte", {**extra, "tipo": "duro"}
    medio = [f.gris[k] for k in range(a, b)]
    if _es_mezcla(antes, despues, medio):
        return "corte", {**extra, "tipo": "fundido"}
    pares = [(f.gris[k - 1], f.gris[k]) for k in range(a, b + 1)][:8]
    barridos = [p > 2.0 and r > 0.3 for p, r in (_desplazamiento(x, y) for x, y in pares)]
    if sum(barridos) * 2 >= len(barridos):
        return "corte", {**extra, "tipo": "barrido"}
    for x, y in pares:  # el plano se amplía o se reduce durante la transición
        s, corr = escala_ecc(x, y)
        if corr > 0.9 and abs(s - 1) > 0.05:
            return "corte", {**extra, "tipo": "zoom"}
    return "corte", {**extra, "tipo": "duro"}


def analizar(video: Path) -> tuple[ResultadoVideo, Fotogramas]:
    f = leer(video)
    duracion = float(f.tiempos[-1] + 1 / f.fps)
    r = ResultadoVideo(round(duracion, 3), round(f.fps, 3))
    for a, b in tramos_activos(f):
        if a < 2 or b > len(f.gris) - 2:
            continue  # el primer y el último fotograma no tienen «antes» o «después»
        que, extra = clasificar(f, a, b)
        t = round(float((f.tiempos[a] + f.tiempos[b]) / 2), 3)
        if que == "flash":
            r.flashes.append(round(float(f.tiempos[a]), 3))
        elif que == "zoom_plano":
            r.zooms.append({"t": t, **extra})
        elif que == "corte":
            r.cortes.append({"t": t, "tipo": extra["tipo"], "dur_s": round(float(f.tiempos[b] - f.tiempos[a] + 1 / f.fps), 3),
                             "flash": extra["flash"]})
    return r, f


# ------------------------------------------------------------------ ráfagas

FOTOS_POR_RAFAGA = 5
FPS_RAFAGA = 12.0
ALTO_TIRA = 480


def repartir(lista: list, k: int) -> list:
    """k elementos repartidos por la lista (los extremos incluidos)."""
    if k <= 0:
        return []
    if len(lista) <= k:
        return list(lista)
    if k == 1:
        return [lista[0]]
    return [lista[round(i * (len(lista) - 1) / (k - 1))] for i in range(k)]


def elegir_rafagas(cortes: list[float], subtitulos: list[float], tope: int) -> list[tuple[float, str]]:
    """≤ tope ráfagas: la mitad para cortes y el resto para cambios de subtítulo (lo que sobre de uno pasa al otro).
    Un cambio de subtítulo a menos de 0,3 s de un corte ya se ve en la ráfaga del corte."""
    subs = [s for s in subtitulos if all(abs(s - c) > 0.3 for c in cortes)]
    n_c = min(len(cortes), max(tope // 2, tope - len(subs)))
    elegidos = [(t, "corte") for t in repartir(sorted(cortes), n_c)]
    elegidos += [(t, "subtitulo") for t in repartir(sorted(subs), tope - len(elegidos))]
    return sorted(elegidos)


def fotos_en(video: Path, tiempos: list[float], ancho: int | None = None) -> list[np.ndarray | None]:
    """El fotograma BGR de cada segundo pedido (None si no llega), leyendo el vídeo una sola vez. Con ancho, cada
    fotograma se reduce al leerlo (así no se guardan 40 fotogramas a 1080 × 1920 o 4K en memoria)."""
    orden = sorted(range(len(tiempos)), key=lambda x: tiempos[x])
    fotos: list[np.ndarray | None] = [None] * len(tiempos)
    cap = cv2.VideoCapture(str(video))
    fps = cap.get(cv2.CAP_PROP_FPS) or FPS_MAX
    i, j = 0, 0
    while j < len(orden) and cap.grab():
        t = i / fps
        if tiempos[orden[j]] < t + 0.5 / fps:
            ok, img = cap.retrieve()
            if ok and ancho:
                img = cv2.resize(img, (ancho, max(2, round(img.shape[0] * ancho / img.shape[1]))),
                                 interpolation=cv2.INTER_AREA)
            while j < len(orden) and tiempos[orden[j]] < t + 0.5 / fps:
                fotos[orden[j]] = img if ok else None
                j += 1
        i += 1
    cap.release()
    return fotos


def sacar_tiras(video: Path, rafagas: list[tuple[float, str]], carpeta: Path, duracion: float) -> list[dict]:
    """Una tira JPG por ráfaga: FOTOS_POR_RAFAGA fotogramas a FPS_RAFAGA centrados en el segundo, de izquierda a
    derecha, ALTO_TIRA px de alto. Se lee el vídeo una sola vez."""
    if not rafagas:
        return []
    carpeta.mkdir(parents=True, exist_ok=True)
    mitad = FOTOS_POR_RAFAGA // 2
    objetivos = []  # (segundo pedido, nº de ráfaga, posición)
    for n, (t, _) in enumerate(rafagas):
        for k in range(FOTOS_POR_RAFAGA):
            objetivos.append((min(max(0.0, t + (k - mitad) / FPS_RAFAGA), max(0.0, duracion - 0.05)), n, k))
    fotos = {(n, k): img for (_, n, k), img in zip(objetivos, fotos_en(video, [t for t, _, _ in objetivos]))}
    salida = []
    for n, (t, motivo) in enumerate(rafagas):
        cuadros = [fotos.get((n, k)) for k in range(FOTOS_POR_RAFAGA)]
        cuadros = [c for c in cuadros if c is not None]
        if not cuadros:
            continue
        alto, ancho = cuadros[0].shape[:2]
        w = max(1, round(ancho * ALTO_TIRA / alto))
        tira = Image.new("RGB", (w * len(cuadros) + 4 * (len(cuadros) - 1), ALTO_TIRA), (255, 0, 255))
        for k, c in enumerate(cuadros):
            img = Image.fromarray(cv2.cvtColor(c, cv2.COLOR_BGR2RGB)).resize((w, ALTO_TIRA))
            tira.paste(img, (k * (w + 4), 0))
        archivo = f"tira_{n:02d}_{t:.2f}s_{motivo}.jpg"
        tira.save(carpeta / archivo, quality=82)
        tiempos = [round(t + (k - mitad) / FPS_RAFAGA, 3) for k in range(FOTOS_POR_RAFAGA)]
        salida.append({"archivo": archivo, "t": round(t, 3), "motivo": motivo, "tiempos": tiempos})
    return salida


# ------------------------------------------------------------------ subtítulos: palabras resaltadas

MUESTRAS_SUB = 40
ANCHO_SUB = 360
TEXTO_MIN_PX = 300      # menos píxeles de texto en todas las muestras: no hay subtítulo que medir
DISTINTOS_LAB = 30.0    # distancia (a, b) de Lab entre los dos grupos para que sean dos colores
MINORIA_MIN = 0.05      # menos de 1 de cada 20: ruido (bordes claros que no son texto), no un resaltado
KARAOKE_PRESENCIA = 0.9  # el resaltado sale en casi todos los fotogramas con texto…
KARAOKE_FRAC = 0.5       # …pero tapa menos de la mitad del texto: varias palabras y la que se dice resaltada


def _pixeles_texto(img: np.ndarray) -> np.ndarray:
    """(a, b) de Lab de los píxeles de texto: claros (V ≥ 180), en trazos finos (lo claro y ancho, como un flash o
    una zona de color, se va al abrir con 15 × 15) y pegados a un contorno o sombra oscura (V ≤ 60).
    shortcut: los subtítulos sin contorno ni sombra no se ven (sale null); con reels reales, buscar también la caja."""
    alto = max(2, int(round(img.shape[0] * ANCHO_SUB / img.shape[1])))
    img = cv2.resize(img, (ANCHO_SUB, alto), interpolation=cv2.INTER_AREA)
    v = img.max(axis=2)
    nucleo = np.ones((9, 9), np.uint8)
    claro = (v >= 180).astype(np.uint8)
    fino = (claro > 0) & (cv2.morphologyEx(claro, cv2.MORPH_OPEN, np.ones((15, 15), np.uint8)) == 0)
    cerca_oscuro = cv2.dilate((v <= 60).astype(np.uint8), nucleo) > 0
    lab = cv2.cvtColor(img, cv2.COLOR_BGR2LAB)[fino & cerca_oscuro]
    return lab[:, 1:].astype(np.float32) - 128


def resaltado_frecuencia(video: Path, palabras: list[dict], duracion: float | None = None) -> float | None:
    """Fracción (0–1) del texto del subtítulo que sale en el color de resaltado, mirando un fotograma a mitad de cada
    palabra (o repartidos por el vídeo sin transcripción). Los píxeles de texto se agrupan en dos colores; el más
    neutro (cerca del blanco) es la base. None si no hay texto que medir; 0 si todo va de un color; 1 si es karaoke.
    shortcut: un reel con varias palabras fijas en pantalla y siempre una clave resaltada también se lee como karaoke
    (1 en vez de 1/n); distinguirlo (¿se mueve el resaltado dentro de la misma pantalla?) con reels reales."""
    if palabras:
        tiempos = repartir([(float(p["inicio"]) + float(p["fin"])) / 2 for p in palabras], MUESTRAS_SUB)
    else:
        if duracion is None:
            cap = cv2.VideoCapture(str(video))
            duracion = (cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0) / (cap.get(cv2.CAP_PROP_FPS) or FPS_MAX)
            cap.release()
        tiempos = list(np.linspace(0, max(0.0, duracion - 0.1), 24))
    pix = [_pixeles_texto(f) for f in fotos_en(video, tiempos, ANCHO_SUB) if f is not None]
    x = np.concatenate(pix) if pix else np.empty((0, 2), np.float32)
    if len(x) < TEXTO_MIN_PX:
        return None
    _, etiquetas, centros = cv2.kmeans(x, 2, None, (cv2.TERM_CRITERIA_EPS | cv2.TERM_CRITERIA_MAX_ITER, 30, 0.5), 3,
                                       cv2.KMEANS_PP_CENTERS)
    if float(np.linalg.norm(centros[0] - centros[1])) < DISTINTOS_LAB:
        return 0.0
    base = int(np.argmin(np.linalg.norm(centros, axis=1)))  # el más neutro es el texto normal
    resalta = etiquetas.ravel() != base
    frac = float(np.mean(resalta))
    if frac < MINORIA_MIN:
        return 0.0
    # fracción resaltada en cada fotograma con texto (los fotogramas sin texto no cuentan)
    por_foto = [float(np.mean(r)) for r in np.split(resalta, np.cumsum([len(p) for p in pix])[:-1])
                if len(r) >= TEXTO_MIN_PX // MUESTRAS_SUB]
    presencia = np.mean([f >= MINORIA_MIN for f in por_foto]) if por_foto else 0.0
    if presencia >= KARAOKE_PRESENCIA and np.mean(por_foto) < KARAOKE_FRAC:
        return 1.0  # karaoke: cada palabra sale resaltada mientras se dice
    return round(frac, 2)
