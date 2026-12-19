"""Q1 · Control de calidad del reel (docs/CALIDAD-MOTOR-2026-12-13.md, tabla Q1).

Corre al final del motor reelkit y devuelve {semaforo, medidas}. Nunca bloquea: avisa. Si una medida no se puede
calcular, sale con estado «sin_medir» (y no cuenta para el semáforo).

Mide el reel ya renderizado con ffprobe, silencedetect y ebur128, y las palabras pasadas al reloj del reel con
`segments.json` y `transcript.json` del proyecto (la misma cuenta que `Ctx.m` del kit, sin importar build.py).
"""
from __future__ import annotations

import json
import re
import subprocess
from pathlib import Path

VERDE, AMBAR, ROJO, SIN_MEDIR = "verde", "ambar", "rojo", "sin_medir"
CONECTORES = {"y", "e", "entonces", "bueno", "pues", "vale", "pero", "o", "además", "porque"}
SILENCIO_DB, SILENCIO_S = -35, 0.35


def _limpia(t: str) -> str:
    return (t or "").strip().strip(",.;:¿?¡!\"'«»…").strip()


# ------------------------------------------------------------------ umbrales (tabla Q1)

def _por_tramos(bien: bool, mal: bool) -> str:
    return ROJO if mal else VERDE if bien else AMBAR


def estado_duracion(s: float) -> str:
    return _por_tramos(15 <= s <= 45, s > 60 or s < 10)


def estado_silencios(n: int, total_s: float, dur_s: float) -> str:
    return _por_tramos(n == 0, n >= 2 or (dur_s > 0 and total_s / dur_s > 0.03))


def estado_hueco(s: float) -> str:
    return _por_tramos(s <= 0.30, s > 0.5)


def estado_ritmo(palabras_por_s: float) -> str:
    return _por_tramos(palabras_por_s >= 2.8, palabras_por_s < 2.3)


def estado_primera(s: float) -> str:
    return _por_tramos(s <= 0.4, s > 1.0)


def estado_palabras_3s(n: int) -> str:
    return _por_tramos(n >= 6, n < 3)


def estado_conector(primera: str) -> str:
    return ROJO if _limpia(primera).lower() in CONECTORES else VERDE


def estado_gancho(t: float | None) -> str:
    return ROJO if t is None else _por_tramos(t <= 0.5, False)


def estado_cobertura(fraccion: float) -> str:
    return _por_tramos(fraccion >= 0.85, fraccion < 0.70)


def estado_resaltadas(n: int, dur_s: float) -> str:
    return _por_tramos(n >= dur_s / 6, n == 0)


def estado_cambio_visual(s: float) -> str:
    return _por_tramos(s <= 3.5, s > 6.0)


def estado_cierre(palabra: str | None, inicio: float | None, en_pantalla: float | None, dur_s: float) -> str:
    if palabra is None or inicio is None or en_pantalla is None:
        return ROJO
    p = str(palabra).strip()
    if p.upper() == "PALABRA" or en_pantalla < 1.0:
        return ROJO
    bien = len(p) <= 12 and " " not in p and inicio >= 0.7 * dur_s and en_pantalla >= 2.0
    return VERDE if bien else AMBAR


def estado_volumen(lufs: float, pico: float) -> str:
    return _por_tramos(-16 <= lufs <= -13 and pico <= -1, not -20 <= lufs <= -10)


def semaforo(medidas: list[dict]) -> str:
    estados = {m["estado"] for m in medidas}
    return ROJO if ROJO in estados else AMBAR if AMBAR in estados else VERDE


# ------------------------------------------------------------------ textos

TEXTOS = {
    "duracion": ("Duración: {v} s (ideal 15–45 s).", "Length: {v} s (ideal 15–45 s).",
                 "Recorta el clip para dejarlo entre 15 y 45 s."),
    "silencios": ("Silencios de más de 0,35 s: {v}.", "Silences longer than 0.35 s: {v}.",
                  "Quita los silencios que quedan (corte en la línea de tiempo)."),
    "hueco_maximo": ("Hueco máximo entre palabras: {v} s.", "Longest gap between words: {v} s.",
                     "Corta las pausas largas entre palabras."),
    "ritmo": ("Ritmo: {v} palabras por segundo.", "Pace: {v} words per second.",
              "Sube la velocidad (por ejemplo ×1,15) o quita pausas."),
    "primera_palabra": ("La primera palabra llega a los {v} s.", "First word at {v} s.",
                        "Corta el principio para que hable desde el primer instante."),
    "palabras_3s": ("Palabras en los 3 primeros segundos: {v}.", "Words in the first 3 seconds: {v}.",
                    "Empieza más tarde, en una frase con más fuerza."),
    "conector": ("Primera palabra: «{v}».", "First word: “{v}”.",
                 "No empieces con «y», «entonces» o «bueno»: corta esa palabra."),
    "gancho": ("Gancho visible a los {v} s.", "Visible hook at {v} s.",
               "Añade un texto de gancho en el primer medio segundo."),
    "cobertura": ("Voz con subtítulos: {v}.", "Speech with captions: {v}.",
                  "Revisa la transcripción: faltan subtítulos en partes con voz."),
    "resaltadas": ("Palabras resaltadas: {v}.", "Highlighted words: {v}.",
                   "Resalta 1 o 2 palabras clave cada 5 s (números, «gratis», la palabra del cierre)."),
    "cambio_visual": ("Máximo sin cambio visual: {v} s.", "Longest time without a visual change: {v} s.",
                      "Añade más zooms o escenas para que nada quede quieto más de 3,5 s."),
    "cierre": ("Cierre: «{v}».", "Call to action: “{v}”.",
               "Pon una palabra de cierre de verdad (una sola, ≤ 12 letras) y deja el cierre ≥ 2 s al final."),
    "volumen": ("Volumen: {v} LUFS.", "Loudness: {v} LUFS.", "Normaliza el volumen a −14 LUFS."),
}


NULOS = {"gancho": ("Sin gancho visible al empezar.", "No visible hook at the start."),
         "cierre": ("Sin cierre («Comenta…»).", "No call to action (“Comment…”).")}


def _medida(id_: str, valor, estado: str) -> dict:
    es, en, arreglo = TEXTOS[id_]
    if estado == SIN_MEDIR:
        return {"id": id_, "valor": None, "estado": SIN_MEDIR, "texto_es": "No se pudo medir.",
                "texto_en": "Could not be measured.", "arreglo_es": ""}
    if valor is None and id_ in NULOS:
        texto_es, texto_en = NULOS[id_]
    else:
        if valor is None:
            v = "—"
        elif id_ == "cobertura":
            v = f"{round(valor * 100)} %"
        elif isinstance(valor, float):
            v = f"{valor:.2f}".rstrip("0").rstrip(".")
        else:
            v = str(valor)
        es_v = v.replace(".", ",") if isinstance(valor, float) else v  # coma decimal en español
        texto_es, texto_en = es.format(v=es_v), en.format(v=v)
    return {"id": id_, "valor": valor, "estado": estado, "texto_es": texto_es, "texto_en": texto_en,
            "arreglo_es": "" if estado == VERDE else arreglo}


# ------------------------------------------------------------------ medir

def al_reel(t: float, segs: list, velocidad: float) -> float:
    """Reloj del clip -> reloj del reel (lo mismo que Ctx.m del kit)."""
    o = 0.0
    for a, b in segs:
        if t < a:
            return round(o, 3)
        if t <= b:
            return round(o + (t - a) / velocidad, 3)
        o += (b - a) / velocidad
    return round(o, 3)


EPS = 1e-9


def palabras_montadas(palabras: list, segs: list) -> list:
    """Solo las palabras que suenan en el Reel: las que tocan algún tramo del montaje (una de duración 0, si cae
    dentro). Las que caen del todo en un trozo quitado no se oyen (prueba real del 14-dic: «Ok,» antes del primer tramo
    salía como primera palabra a los 0 s)."""
    def dentro(w) -> bool:
        a, b = float(w["start"]), float(w["end"])
        # La misma regla que palabrasEnReloj de la app (app/src/lib/reloj-edicion.ts): solape > EPS, o dentro con EPS.
        return any((min(b, s1) - max(a, s0) > EPS) if b > a else (s0 - EPS <= a <= s1 + EPS) for s0, s1 in segs)
    return [w for w in palabras if dentro(w)]


def duracion_s(video: Path) -> float:
    out = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(video)],
                         capture_output=True, text=True, check=True).stdout
    return float(out.strip())


def medir_silencios(video: Path) -> list[tuple[float, float]]:
    p = subprocess.run(["ffmpeg", "-hide_banner", "-nostats", "-i", str(video), "-vn", "-af",
                        f"silencedetect=noise={SILENCIO_DB}dB:d={SILENCIO_S}", "-f", "null", "-"],
                       capture_output=True, text=True)
    if p.returncode != 0:
        raise RuntimeError(p.stderr[-500:])
    inicios = [float(x) for x in re.findall(r"silence_start: (-?[\d.]+)", p.stderr)]
    finales = [float(x) for x in re.findall(r"silence_end: (-?[\d.]+)", p.stderr)]
    fin = duracion_s(video)
    return [(max(0.0, a), b) for a, b in zip(inicios, finales + [fin] * (len(inicios) - len(finales)))]


def medir_volumen(video: Path) -> tuple[float, float]:
    """(LUFS integrados, pico verdadero en dBFS) con ebur128."""
    p = subprocess.run(["ffmpeg", "-hide_banner", "-nostats", "-i", str(video), "-vn", "-af", "ebur128=peak=true",
                        "-f", "null", "-"], capture_output=True, text=True)
    resumen = p.stderr.rsplit("Summary:", 1)[-1]
    i = re.search(r"I:\s+(-?[\d.]+|-inf) LUFS", resumen)
    pico = re.search(r"Peak:\s+(-?[\d.]+|-inf) dBFS", resumen)
    if not i or not pico:
        raise RuntimeError("ebur128 sin resumen")
    return float(i.group(1)), float(pico.group(1))


def _union(tramos: list[tuple[float, float]]) -> list[tuple[float, float]]:
    out: list[tuple[float, float]] = []
    for a, b in sorted(tramos):
        if out and a <= out[-1][1]:
            out[-1] = (out[-1][0], max(out[-1][1], b))
        elif b > a:
            out.append((a, b))
    return out


def _interseccion(x: list[tuple[float, float]], y: list[tuple[float, float]]) -> float:
    total = 0.0
    for a, b in x:
        for c, d in y:
            total += max(0.0, min(b, d) - max(a, c))
    return total


def grupos(palabras: list[list], max_palabras: int) -> list[list[list]]:
    """Versión corta de group_words del kit (sin sus listas de excepciones): basta para estimar los zooms."""
    out, cur = [], []
    for i, w in enumerate(palabras):
        nxt = palabras[i + 1] if i + 1 < len(palabras) else None
        cur.append(w)
        if len(cur) >= max_palabras or w[0][-1:] in ",." or nxt is None or nxt[1] - w[2] >= 0.14:
            out.append(cur)
            cur = []
    if cur:
        out.append(cur)
    return out


_GANCHO_DIV = re.compile(r'<div id="hook"[^>]*style="([^"]*)"')
_GANCHO_ENTRA = re.compile(r'tl\.fromTo\("#hook",\{[^}]*\},\{[^}]*duration:([\d.]+)[^}]*\},([\d.]+)\)')


def momento_del_gancho(index_html: str) -> float | None:
    """Segundo en que el texto del gancho se ve entero en el index.html del proyecto (None si no se montó): 0 si está
    opaco desde el principio; si no, cuando acaba su entrada (18-dic: antes cualquier spec con `hook` daba 0)."""
    div = _GANCHO_DIV.search(index_html)
    if not div:
        return None
    if not re.search(r"opacity:\s*0(?![.\d])", div.group(1)):
        return 0.0
    entra = _GANCHO_ENTRA.search(index_html)
    return round(float(entra.group(1)) + float(entra.group(2)), 2) if entra else None


def calcular(reel: Path, proyecto: Path) -> dict:
    """Todas las medidas de la tabla Q1. No lanza nunca."""
    medidas: list[dict] = []

    def medir(id_: str, f) -> None:
        try:
            valor, estado = f()
            medidas.append(_medida(id_, valor, estado))
        except Exception:  # noqa: BLE001 - una medida que falla no bloquea el reel
            medidas.append(_medida(id_, None, SIN_MEDIR))

    cache: dict = {}

    def datos():
        if "d" not in cache:
            spec = json.loads((proyecto / "spec.json").read_text(encoding="utf-8"))
            seg = json.loads((proyecto / "segments.json").read_text(encoding="utf-8"))
            tr = json.loads((proyecto / "transcript.json").read_text(encoding="utf-8"))
            segs, vel = seg["segments"], float(seg["speed"])
            m = lambda t: al_reel(float(t), segs, vel)  # noqa: E731
            palabras = []
            for w in palabras_montadas(tr.get("words", []), segs):
                a, b = m(w["start"]), m(w["end"])
                palabras.append([str(w["text"]), a, b if b > a else a + 0.08])
            cache["d"] = (spec, palabras, m)
        return cache["d"]

    def dur():
        if "dur" not in cache:
            cache["dur"] = duracion_s(reel)
        return cache["dur"]

    def silencios():
        if "sil" not in cache:
            cache["sil"] = medir_silencios(reel)
        return cache["sil"]

    def cta_inicio():
        spec, _, m = datos()
        c = spec.get("cta")
        return m(c["t"]) if isinstance(c, dict) and c.get("t") is not None else None

    medir("duracion", lambda: (round(dur(), 2), estado_duracion(dur())))

    def f_silencios():
        s = silencios()
        total = sum(b - a for a, b in s)
        return len(s), estado_silencios(len(s), total, dur())
    medir("silencios", f_silencios)

    def f_hueco():
        _, p, _ = datos()
        hueco = max([max(0.0, p[i + 1][1] - p[i][2]) for i in range(len(p) - 1)] or [0.0])
        return round(hueco, 2), estado_hueco(hueco)
    medir("hueco_maximo", f_hueco)

    def voz():
        return _union([(0.0, dur())]) if not silencios() else _restar([(0.0, dur())], silencios())

    def f_ritmo():
        _, p, _ = datos()
        hablado = sum(b - a for a, b in voz())
        v = len(p) / hablado if hablado > 0 else 0.0
        return round(v, 2), estado_ritmo(v)
    medir("ritmo", f_ritmo)

    def f_primera():
        _, p, _ = datos()
        if not p:
            raise ValueError("sin palabras")
        return round(p[0][1], 2), estado_primera(p[0][1])
    medir("primera_palabra", f_primera)

    def f_3s():
        _, p, _ = datos()
        n = sum(1 for w in p if w[1] < 3.0)
        return n, estado_palabras_3s(n)
    medir("palabras_3s", f_3s)

    def f_conector():
        _, p, _ = datos()
        primera = _limpia(p[0][0]) if p else ""
        return primera, estado_conector(primera)
    medir("conector", f_conector)

    def f_gancho():
        spec, _, m = datos()
        index = proyecto / "index.html"
        if not index.is_file() and isinstance(spec.get("hook"), dict):
            raise ValueError("sin index.html no se sabe cuándo se ve el gancho")
        t = momento_del_gancho(index.read_text(encoding="utf-8")) if index.is_file() else None
        if t is None and isinstance(spec.get("teaser"), dict) and spec["teaser"].get("html"):
            t = m(spec["teaser"].get("from") or 0.0)
        return t, estado_gancho(t)
    medir("gancho", f_gancho)

    def f_cobertura():
        _, p, _ = datos()
        hay_voz = voz()
        total = sum(b - a for a, b in hay_voz)
        if total <= 0:
            raise ValueError("sin voz")
        subt = _union([(max(0.0, w[1] - 0.04), w[2] + 0.4) for w in p])
        f = _interseccion(hay_voz, subt) / total
        return round(f, 3), estado_cobertura(f)
    medir("cobertura", f_cobertura)

    def f_resaltadas():
        spec, p, _ = datos()
        hl = set((spec.get("captions") or {}).get("highlight") or [])
        n = sum(1 for w in p if _limpia(w[0]) in hl)
        return n, estado_resaltadas(n, dur())
    medir("resaltadas", f_resaltadas)

    def f_cambio():
        spec, p, m = datos()
        fin = cta_inicio()
        fin = dur() if fin is None else fin
        escenas = spec.get("scenes") or []
        cortes = (spec.get("presenter") or {}).get("cuts")
        if cortes:
            cambios = [m(t) for t, _ in cortes]
        else:
            solo = not escenas
            cambios = [m(e["start"]) for e in escenas]
            for gi, g in enumerate(grupos(p, int((spec.get("captions") or {}).get("max_words") or 3))):
                if gi % 3 == 1 or (solo and gi % 3 == 2):
                    cambios.append(g[0][1])
        puntos = sorted({0.0, fin, *[c for c in cambios if 0 < c < fin]})
        mayor = max([b - a for a, b in zip(puntos, puntos[1:])] or [fin])
        return round(mayor, 2), estado_cambio_visual(mayor)
    medir("cambio_visual", f_cambio)

    def f_cierre():
        spec, _, _ = datos()
        c = spec.get("cta")
        if not isinstance(c, dict) or c.get("t") is None:
            return None, estado_cierre(None, None, None, dur())
        inicio = cta_inicio()
        return str(c.get("keyword", "")), estado_cierre(c.get("keyword"), inicio, dur() - inicio, dur())
    medir("cierre", f_cierre)

    def f_volumen():
        lufs, pico = medir_volumen(reel)
        return round(lufs, 1), estado_volumen(lufs, pico)
    medir("volumen", f_volumen)

    return {"semaforo": semaforo(medidas), "medidas": medidas}


def _restar(tramos: list[tuple[float, float]], quitar: list[tuple[float, float]]) -> list[tuple[float, float]]:
    quedan = list(tramos)
    for c0, c1 in sorted(quitar):
        nuevos = []
        for a, b in quedan:
            if c1 <= a or c0 >= b:
                nuevos.append((a, b))
                continue
            if c0 > a:
                nuevos.append((a, c0))
            if b > c1:
                nuevos.append((c1, b))
        quedan = nuevos
    return quedan
