"""Puntuación de los momentos de un vídeo largo (adaptado de lib/clips/score.ts de Content-Dashboard-2, proyecto del dueño de Maestria Clips).

Solo la parte de reglas medibles, sin IA. Con los ganchos medidos de la marca (tanda 3 §15: opciones.ganchos_medidos,
6 mejores y 4 peores a 24 h) la parte «gancho» sube o baja según cómo le fue a cada tipo de gancho (notas_por_tipo). La puntuación es RELATIVA dentro del vídeo: compara sus tramos entre sí.

Palabras: [{"texto", "inicio", "fin"}] como las escribe el motor transcribir.
"""
from __future__ import annotations

import re
import unicodedata

# Q8 (docs/CALIDAD-MOTOR-2026-12-13.md): antes 30–90 s con ideal 40–65, largo para un Reel. El reel sale además
# más corto que el tramo (sin silencios y ×1,08).
CLIP_MIN_S = 15
CLIP_MAX_S = 60
CLIP_IDEAL = (20, 45)

PESOS = {"hook": 0.25, "duration": 0.15, "density": 0.15, "pauses": 0.15, "questions": 0.1, "numbers": 0.1,
         "ending": 0.1}

CONECTORES = {"y", "pero", "entonces", "porque", "osea", "ademas", "tambien", "eso", "asi", "ahi", "bueno", "este",
              "eh", "em", "mm", "ehm", "o", "ni", "pues", "and", "but", "so", "because"}
NUMEROS = {"dos", "tres", "cuatro", "cinco", "seis", "siete", "ocho", "nueve", "diez", "once", "doce", "quince",
           "veinte", "treinta", "cuarenta", "cincuenta", "sesenta", "setenta", "ochenta", "noventa", "cien", "ciento",
           "doscientos", "trescientos", "quinientos", "mil", "millon", "millones", "porciento", "mitad", "doble",
           "triple"}
MINIMO_POR_TIPO = 3  # medidas (mejores + peores) que necesita un tipo de gancho para llevar nota
GANCHO_FUERTE = re.compile(
    r"\b(nadie|error(es)?|secreto|deja de|nunca|la verdad|el problema|la razon|por que|como (hacer|lograr|conseguir)"
    r"|si (tu )?(quieres|tienes|eres|estas)|te voy a (contar|mostrar|explicar)|lo que (nadie|nunca)|aprendi"
    r"|no es (que|el|la|por)|en realidad|todo el mundo|la mayoria)\b")


def _r2(n: float) -> float:
    return round(n * 100) / 100


def _c01(n: float) -> float:
    return max(0.0, min(1.0, n))


def _plegar(texto: str) -> str:
    """Minúsculas sin tildes; conserva signos y dígitos."""
    return "".join(c for c in unicodedata.normalize("NFD", texto.lower()) if not unicodedata.combining(c))


def norm(texto: str) -> str:
    return re.sub(r"[^\w]+|_", "", _plegar(texto))


def termina_frase(texto: str) -> bool:
    return re.search(r"[.?!…][\"'”»)]*$", texto.strip()) is not None


def es_numero(texto: str) -> bool:
    return bool(re.search(r"\d|%", texto)) or norm(texto) in NUMEROS


def tipo_gancho(texto: str) -> str:
    """Tipo del gancho, en español o en inglés."""
    t = _plegar(texto)
    if re.search(r"\b(\d+|dos|tres|cuatro|cinco|seis|siete|diez)\s+(cosas|pasos|errores|formas|maneras|claves|razones"
                 r"|reglas|trucos|tips)\b", t) or re.search(
            r"\b(\d+|two|three|four|five|six|seven|eight|nine|ten)\s+(things|steps|mistakes|ways|tips|reasons|rules"
            r"|tricks|secrets)\b", t) or re.search(r"^\W*one\s+(thing|secret|mistake|tip|rule|trick)\b", t):
        return "lista"
    if re.search(r"[¿?]", t):
        return "pregunta"
    if re.search(r"(\d|mil|millones|doble|triple|thousand|million|hundred|half|double|triple)", t) and (re.search(
            r"\b(pas[eo]|gan[eo]|logr[eo]|sub[i]|factur|duplic|tripl|de \S+ a \S+|vend[i])", t) or re.search(
            r"\b(went from|from \S+ to \S+|earned|grew|doubled|tripled|sold)\b"
            # «made» + cantidad, salvo «when I made…» (historia) y cantidades de tiempo o de errores.
            r"|(?<!when i )\bmade\s+(\S+\s+){0,2}(\$|(\d\S*|half|hundred|thousand|million)\b"
            r"(?!\s+(years?|months?|weeks?|days?|hours?|minutes?|times|ago|mistakes?)\b))", t)):
        return "resultado"
    if re.search(r"\b(cuando (yo|tenia|empece)|hace \S+ anos|mi (primer|historia)|me paso|un dia"
                 r"|when i|\S+ years ago|my (first|story)|one day)\b", t):
        return "historia"
    if re.search(r"\b(no es|en realidad|deja de|todos (creen|piensan|dicen)|mito|la verdad es"
                 r"|the truth is|stop (doing|making|using|posting|scrolling)|everyone (thinks|says)|myths?)\b", t):
        return "contraste"
    if re.search(r"\b(si (tu )?(estas|tienes|sientes|te)|te (cuesta|frustra)|problema|cansad)", t) or re.search(
            r"\b(if you('|’)?re|if you (are|have|feel)|struggl(e|es|ed|ing)|tired of|frustrat(ed|ing))\b", t):
        return "dolor"
    if re.search(r"\b(secreto|nadie|descubr|esto cambi|lo que (nadie|pocos))", t) or re.search(
            r"\b(secrets?|nobody|no one (tells|talks)|this changed)\b", t):
        return "curiosidad"
    return "otro"


def frases(palabras: list[dict]) -> list[dict]:
    """Una frase termina en un punto, signo de cierre o una pausa de más de 0,4 s."""
    out, desde = [], 0
    for i, w in enumerate(palabras):
        sig = palabras[i + 1] if i + 1 < len(palabras) else None
        if sig is None or termina_frase(w["texto"]) or sig["inicio"] - w["fin"] > 0.4:
            out.append({"desde": desde, "hasta": i, "inicio": palabras[desde]["inicio"], "fin": w["fin"]})
            desde = i + 1
    return out


def estadisticas(palabras: list[dict]) -> dict:
    """Ritmo de habla del vídeo completo (sin pausas de más de 1,5 s)."""
    if not palabras:
        return {"palabras_s": 2.5, "duracion": 0.0}
    hablando = 0.0
    for i, w in enumerate(palabras):
        hablando += max(0.05, w["fin"] - w["inicio"])
        if i + 1 < len(palabras):
            hablando += min(1.5, max(0.0, palabras[i + 1]["inicio"] - w["fin"]))
    return {"palabras_s": len(palabras) / max(1.0, hablando), "duracion": palabras[-1]["fin"]}


def analizar(palabras: list[dict], desde: int, hasta: int) -> dict:
    tramo = palabras[desde:hasta + 1]
    primera, ultima = tramo[0], tramo[-1]
    segundos = max(0.1, ultima["fin"] - primera["inicio"])
    pausa_s, pausas_largas, preguntas, numeros = 0.0, 0, 0, 0
    for i, w in enumerate(tramo):
        if i + 1 < len(tramo):
            hueco = tramo[i + 1]["inicio"] - w["fin"]
            if hueco > 0.7:
                pausa_s += hueco - 0.3
            if hueco > 1.5:
                pausas_largas += 1
        if re.search(r"\?[\"'”»)]*$", w["texto"]):
            preguntas += 1
        if es_numero(w["texto"]):
            numeros += 1
    # Gancho: la primera frase (si es muy corta, se suma la siguiente) hasta unos 12 s.
    fin_gancho = 0
    for i, w in enumerate(tramo):
        fin_gancho = i
        transcurrido = w["fin"] - primera["inicio"]
        sig = tramo[i + 1] if i + 1 < len(tramo) else None
        limite = termina_frase(w["texto"]) or (sig["inicio"] - w["fin"] > 0.4 if sig else True)
        if (limite and transcurrido >= 3) or transcurrido >= 12:
            break
    gancho = " ".join(w["texto"] for w in tramo[:fin_gancho + 1])
    siguiente = palabras[hasta + 1] if hasta + 1 < len(palabras) else None
    return {
        "segundos": _r2(segundos),
        "palabras": len(tramo),
        "palabras_s": _r2(len(tramo) / segundos),
        "pausa_s": _r2(pausa_s),
        "pausas_largas": pausas_largas,
        "preguntas": preguntas,
        "numeros": numeros,
        "gancho": gancho,
        "gancho_s": _r2(tramo[fin_gancho]["fin"] - primera["inicio"]),
        "tipo_gancho": tipo_gancho(gancho),
        "empieza_con_conector": norm(primera["texto"]) in CONECTORES,
        "cierre_limpio": termina_frase(ultima["texto"]) or siguiente is None or siguiente["inicio"] - ultima["fin"] >= 0.6,
    }


def notas_por_tipo(medidos: dict | None) -> dict[str, float]:
    """Nota de -1 a 1 por tipo de gancho: (mejores de ese tipo / mejores) - (peores de ese tipo / peores). Los tipos
    salen de tipo_gancho (el de este motor), así no depende del vocabulario de la app. «otro» no lleva nota."""
    if not medidos:
        return {}
    mejores, peores = medidos.get("mejores") or [], medidos.get("peores") or []
    if not mejores:
        return {}
    notas: dict[str, float] = {}
    cuantos: dict[str, int] = {}
    for lista, signo in ((mejores, 1), (peores, -1)):
        for g in lista:
            t = tipo_gancho(g)
            if t != "otro":
                notas[t] = notas.get(t, 0.0) + signo / len(lista)
                cuantos[t] = cuantos.get(t, 0) + 1
    # Con menos de 3 medidas de un tipo, la nota saldría de 1 o 2 datos sueltos (revisión R2).
    return {t: n for t, n in notas.items() if cuantos[t] >= MINIMO_POR_TIPO}


def partes(f: dict, stats: dict, notas: dict[str, float] | None = None) -> dict:
    lo, hi = CLIP_IDEAL
    d = f["segundos"]
    if lo <= d <= hi:
        duracion = 1.0
    elif CLIP_MIN_S <= d < lo:
        duracion = 0.6 + 0.4 * (d - CLIP_MIN_S) / (lo - CLIP_MIN_S)
    elif hi < d <= CLIP_MAX_S:
        duracion = 1 - 0.4 * (d - hi) / (CLIP_MAX_S - hi)
    else:
        duracion = 0.3
    ratio = f["palabras_s"] / max(0.5, stats["palabras_s"])
    gancho = 0.4
    if f["tipo_gancho"] == "pregunta":
        gancho += 0.2
    if re.search(r"\d|mil|millones", f["gancho"]):
        gancho += 0.15
    if GANCHO_FUERTE.search(_plegar(f["gancho"])):
        gancho += 0.2
    if f["tipo_gancho"] not in ("otro", "pregunta"):
        gancho += 0.1
    if f["empieza_con_conector"]:
        gancho -= 0.35
    if f["gancho_s"] > 14:
        gancho -= 0.15
    gancho = _c01(gancho) + 0.15 * (notas or {}).get(f["tipo_gancho"], 0.0)
    return {
        "hook": _r2(_c01(gancho)),
        "duration": _r2(_c01(duracion)),
        "density": _r2(_c01(0.5 + (ratio - 1) * 1.5)),
        "pauses": _r2(_c01(1 - (f["pausa_s"] / d) * 5 - f["pausas_largas"] * 0.1)),
        "questions": _r2(_c01(f["preguntas"] * 0.34)),
        "numbers": _r2(_c01(f["numeros"] * 0.25)),
        "ending": 1.0 if f["cierre_limpio"] else 0.4,
    }


def puntuar(p: dict) -> float:
    return round(sum(p[k] * PESOS[k] for k in PESOS), 3)


def cuantos_clips(duracion_s: float) -> int:
    """SC-003: 5 por debajo de 12 min, de 5 a 9 entre 12 y 20 min, al menos 10 desde 20 min
    (uno más cada 10 min) y nunca más de 20 (el tope de max_clips en la API)."""
    minutos = duracion_s / 60
    if minutos < 12:
        return 5
    if minutos < 20:
        return 5 + int((minutos - 12) * 5 / 8)
    return min(20, 10 + int((minutos - 20) // 10))


def candidatos(palabras: list[dict], limite: int = 24, minimo: float = CLIP_MIN_S, maximo: float = CLIP_MAX_S,
               notas: dict[str, float] | None = None) -> list[dict]:
    """Tramos que empiezan y terminan en límite de frase, los mejores sin pisarse, en orden de aparición."""
    if len(palabras) < 10:
        return []
    stats = estadisticas(palabras)
    fr = frases(palabras)
    todos = []
    for i, a in enumerate(fr):
        for b in fr[i:]:
            seg = b["fin"] - a["inicio"]
            if seg > maximo:
                break
            if seg < minimo:
                continue
            f = analizar(palabras, a["desde"], b["hasta"])
            pt = partes(f, stats, notas)
            todos.append({"desde": a["desde"], "hasta": b["hasta"], "inicio": a["inicio"], "fin": b["fin"],
                          "regla": puntuar(pt), "rasgos": f, "partes": pt})
    todos.sort(key=lambda c: (-c["regla"], c["inicio"]))
    elegidos: list[dict] = []
    for c in todos:
        if len(elegidos) >= limite:
            break
        if any(c["inicio"] < e["fin"] and e["inicio"] < c["fin"] for e in elegidos):
            continue
        elegidos.append(c)
    elegidos.sort(key=lambda c: c["inicio"])
    for i, c in enumerate(elegidos):
        c["id"] = f"C{i + 1}"
        c["puntuacion"] = int(round(max(1, min(99, c["regla"] * 100))))
    return elegidos


def bordes(palabras: list[dict], desde: int, hasta: int, duracion: float) -> tuple[float, float]:
    """Inicio y fin del clip con un margen corto, sin tocar las palabras vecinas."""
    primera, ultima = palabras[desde], palabras[hasta]
    prev = palabras[desde - 1] if desde > 0 else None
    sig = palabras[hasta + 1] if hasta + 1 < len(palabras) else None
    ini = max(0.0, max(prev["fin"] + 0.02, primera["inicio"] - 0.15) if prev else primera["inicio"] - 0.15)
    fin = min(duracion or ultima["fin"] + 0.3,
              min(sig["inicio"] - 0.02, ultima["fin"] + 0.3) if sig else ultima["fin"] + 0.3)
    return round(min(ini, primera["inicio"]), 3), round(max(fin, ultima["fin"]), 3)
