"""Motor versiones: 5 variantes de un clip vertical, cada una con una huella dHash distinta.

    python3 motores/versiones/ejecutar.py --entrada <carpeta>/entrada.json

entradas.video (clip vertical) y, opcional, entradas.titulo (PNG con transparencia con el título ya
dibujado; ffmpeg de este equipo no tiene drawtext). Si en vez del PNG llega opciones.titulo_texto, el PNG lo
dibuja HyperFrames (comun/titulo.py, decisión P3); si llegan los dos, manda el PNG.
-> salida/version_1.mp4 … version_5.mp4 y datos.versiones[{numero, formato, archivo, huella_dhash, cambios}].
D10: datos.distintas_de_verdad = {distintas, total, pares_parecidos, metodo, umbral: "sin calibrar"}.
B1 · CLIP-15: con audio, cada versión lleva huella_audio (landmarks, comun.huella) y audio_distinto {distinto, parecido},
y datos.distintas_de_verdad.audio = {versiones: [{numero, distinto, parecido}], umbral, metodo: "landmarks"}; sin audio,
null y sin «audio».

Las 5 versiones son la base y los cuatro formatos de título (FR-022, tabla version.formato):
  1 base               vídeo completo, sin título
  2 vertical_completo  vídeo completo con el título arriba (zona segura del 14 %) todo el rato
  3 franjas_titulo     vídeo entero encogido al centro sobre negro (franjas); título en la franja de arriba
  4 titulo_subrayado   vídeo completo con el título arriba todo el rato y una raya debajo
  5 titulo_desaparece  vídeo completo con el título arriba solo hasta el segundo 3
Además cada versión cambia encuadre (escala y posición), ritmo (velocidad), final (segundos recortados)
y audio, para que las huellas dHash queden a más de 8 entre sí. Quita los metadatos (-map_metadata -1).
NUNCA recorta ni voltea el cuadro (R3-11): el reel ya lleva los subtítulos y el cierre incrustados, y un zoom o
un espejo los cortaba o los dejaba al revés. Solo encoge (escala <= 1) sobre el propio vídeo difuminado.

V2-FR-061 (método de MaesTrials): cada versión cambia también el gancho y el orden de la información.
  - Gancho: el texto de arriba. Llega en opciones.ganchos (5 textos distintos) o sale de opciones.titulo_texto con
    5 plantillas (ganchos_de_titulo). Cada uno lo dibuja HyperFrames (comun/titulo.py). En la versión «base» el gancho
    se ve solo los 3 primeros segundos, como en MaesTrials. Si solo llega el PNG (entradas.titulo), no hay gancho
    distinto: el PNG va en todas, como antes.
  - Orden: el clip se parte en tramos (opciones.tramos = [[inicio, fin], …] seguidos desde 0, de 3 a 8: la app los manda
    en los límites de frase de la transcripción) y cada versión los monta en otro orden (ordenes_con_cierre). El ÚLTIMO
    tramo es el cierre (CTA y logo): queda siempre al final y se alarga hasta el final del clip; solo se reordenan los
    anteriores (hallazgo 6 de la auditoría del 16-dic). Con menos de 3 tramos antes del cierre (solo 2 órdenes), los de
    antes del cierre se parten en las pausas del audio (partir_en_pausas). Si aun así no hay 5 órdenes, las versiones que
    repiten orden se distinguen por formato y receta, y datos.ordenes_distintos y un aviso lo dicen. Sin opciones.tramos, tramos_por_defecto: el cierre es el último
    30 % entero y el resto se parte en 3, con cada corte llevado a un silencio cercano si lo hay. La duración no cambia.
  - Idioma: opciones.idioma (el idioma de textos de la marca: neutro, latino, es-ES o en) elige las plantillas de los
    ganchos. Sin él, en español, como antes.
  datos.versiones[].gancho (o null), datos.versiones[].cambios.orden_tramos, datos.tramos y
  datos.ordenes_distintos.
  - Aspecto (decisión 3.6, diseño 2026-12-16-ganchos-que-aprenden §5): opciones.gancho_aspecto «maestria» (por defecto, el
    de siempre) o «classic» (el texto «Classic» de Instagram de MaesTrials: cajas negras unidas, MAYÚSCULAS, a la izquierda).
    Con Classic los ganchos van de 1 a 44 caracteres en 2 líneas de 22 y van a la izquierda también en «franjas_titulo».
    datos.versiones[].gancho_aspecto (null sin gancho).

Diseño 2026-12-18 (marca y versiones entre estilos):
  - opciones.hermanas (hasta 40): versiones ya hechas del mismo clip original en otras ediciones, cada una {huella_dhash,
    huella_amplia | null, receta | null, orden | null, gancho | null, numero? (1–5, su puesto)}. Con ellas, cada versión
    toma una receta del CATALOGO, un orden y un gancho que no hayan usado, sin repetir en el puesto que tenían, y se
    compara también con ellas. datos.versiones[].cambios.receta. Un orden solo cuenta si tiene el mismo número de tramos
    (los índices no señalan el mismo contenido de un reel a otro: la defensa de verdad es la huella).
  - opciones.marca = {accent: "#rrggbb", letra?}: el título (comun/titulo.py) y el subrayado usan el acento.
  Sin ninguna de las dos, la salida es la de siempre (más cambios.receta).

Revisión 21-dic (EV-1): opciones.gancho_hasta_s (número, 0 < s <= 30) dice que el clip es la salida de una edición y lleva
su gancho quemado hasta ese segundo. Entonces la base no pinta nada y el título de las demás no sale mientras se ve ese
trozo del clip (ventanas_del_gancho: sigue al tramo que lo lleva, sea cual sea el orden, y a la velocidad).

Revisión 21-dic (EV-3): opciones.cierre_desde_s (número > 0, opcional, en el reloj del clip; lo saca la app del cta de la
edición) dice dónde empieza el cierre quemado: ventanas_del_gancho tapa también desde min(duración − 0,4,
cierre_desde_s) hasta el final, siguiendo orden y velocidad. Si falta, se porta como antes (solo el bucle de 0,4 s). Con
gancho_hasta_s, ninguna receta recorta el final (cambios.recorte_final_s = 0) para no comerse el gancho en bucle; las
versiones siguen siendo distintas por orden, velocidad y título.
"""
from __future__ import annotations

import functools
import itertools
import json
import re
import subprocess
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from comun import huella, motor, titulo as dibujo_titulo  # noqa: E402

# escala del cuadro entero (<= 1) y dónde va (arriba, centro, abajo), color, velocidad, segundos recortados al final,
# filtro de audio. Medido con el reel real de R3-11: las 10 parejas quedan entre 18 y 24,5 de distancia (umbral 8).
# Tanda 3 §14: «tono» sube o baja el tono de la voz (como mucho un 4 %) sin cambiar la duración; la base no lo toca.
# Diseño 2026-12-18 §1: catálogo de recetas con nombre. Las 5 primeras son las de siempre (sin hermanas, la versión n
# lleva la n). Con hermanas (versiones del mismo clip con otros estilos), cada versión toma una que no hayan usado. Mismos
# límites: escala 0,74–1, velocidad 0,96–1,12, tono 0,96–1,04 y recorte final de 1,6 s como mucho (duración mínima igual).
# D1/V3 (revisión 18-dic): 10 filtros (los 5 de siempre y 5 más para r06–r10 y r16–r20); con el mismo filtro, el tono
# se separa 0,03 o más (test_hermanas) y cada tanda de 5 lleva tonos distintos.
_AUDIOS = ["volume=1.0,highpass=f=80", "volume=1.1,equalizer=f=3000:t=q:w=1:g=3", "volume=0.9,equalizer=f=200:t=q:w=1:g=-3",
           "volume=1.2,lowpass=f=12000", "volume=1.05,highpass=f=120,lowpass=f=10000",
           "volume=1.0,bass=g=4", "volume=0.95,treble=g=4", "volume=1.1,highpass=f=200",
           "volume=1.0,equalizer=f=1000:t=q:w=1:g=4", "volume=1.05,lowpass=f=6000"]
_COLORES = ["", "eq=saturation=1.25:contrast=1.06", "eq=saturation=0.8:contrast=1.1", "eq=brightness=0.04:contrast=1.04",
            "eq=gamma=1.1:saturation=1.15"]


def _receta(n: int, escala: float, posicion: str, velocidad: float, recorte: float, tono: float, color: int = 0) -> dict:
    return {"id": f"r{n:02d}", "escala": escala, "posicion": posicion, "color": _COLORES[color], "velocidad": velocidad,
            "recorte_final_s": recorte, "audio": _AUDIOS[(n - 1) % len(_AUDIOS)], "tono": tono}


CATALOGO = [
    _receta(1, 1.00, "centro", 1.00, 0.0, 1.0),
    _receta(2, 0.90, "arriba", 1.04, 0.4, 1.03),
    _receta(3, 0.76, "centro", 1.08, 0.8, 0.97),
    _receta(4, 0.84, "arriba", 0.96, 1.2, 1.04),
    _receta(5, 0.88, "abajo", 1.12, 1.6, 0.96, 1),
    _receta(6, 0.80, "abajo", 1.00, 0.6, 1.02),
    _receta(7, 0.92, "centro", 1.10, 1.0, 0.98, 2),
    _receta(8, 0.78, "arriba", 1.02, 1.4, 1.01),
    _receta(9, 0.86, "centro", 0.98, 0.2, 0.99, 3),
    _receta(10, 0.74, "abajo", 1.06, 1.6, 1.03),
    _receta(11, 0.96, "arriba", 1.08, 0.4, 0.97, 4),
    _receta(12, 0.82, "centro", 1.12, 1.2, 0.99),
    _receta(13, 0.90, "abajo", 0.96, 0.8, 1.00, 2),
    _receta(14, 0.74, "arriba", 1.04, 0.0, 1.01, 1),
    _receta(15, 0.86, "abajo", 1.10, 1.4, 1.03),
    _receta(16, 0.94, "centro", 1.00, 1.6, 0.98, 3),
    _receta(17, 0.78, "centro", 0.98, 0.6, 1.02, 4),
    _receta(18, 0.84, "abajo", 1.06, 0.2, 1.04),
    _receta(19, 0.92, "arriba", 1.12, 1.0, 1.03, 2),
    _receta(20, 0.80, "arriba", 1.00, 1.2, 0.97, 1),
    _receta(21, 0.76, "abajo", 1.02, 0.4, 1.04, 3),
    _receta(22, 0.88, "centro", 0.96, 1.4, 0.96),
    _receta(23, 0.82, "arriba", 1.10, 0.8, 1.03, 4),
    _receta(24, 0.96, "abajo", 1.04, 0.6, 0.98),
    _receta(25, 0.74, "centro", 1.08, 1.0, 1.00, 2),
]
RECETAS = CATALOGO[:5]
MUESTREO = 48000
FOTOGRAMAS_AMPLIOS = 8


def filtro_audio(r: dict) -> str:
    """El audio de la receta: tono (asetrate a un muestreo fijo y vuelta), su ecualización y la velocidad. atempo se
    divide por el tono para que la duración solo dependa de la velocidad."""
    tono = r.get("tono", 1.0)
    if tono == 1.0:
        return f"{r['audio']},atempo={r['velocidad']}"
    return (f"aresample={MUESTREO},asetrate={MUESTREO}*{tono},aresample={MUESTREO},{r['audio']},"
            f"atempo={r['velocidad'] / tono:.6f}")


def segundos_amplios(duracion: float) -> list[float]:
    """Tanda 3 §14: 8 fotogramas repartidos entre el 10 % y el 90 % del vídeo, para comparar las versiones entre sí."""
    return [round(duracion * (0.1 + 0.8 * i / (FOTOGRAMAS_AMPLIOS - 1)), 3) for i in range(FOTOGRAMAS_AMPLIOS)]


def huellas_dobles_iguales(a: tuple[list[str], list[str] | None], b: tuple[list[str], list[str] | None]) -> bool:
    """Dos versiones se parecen si se parecen con la huella de la app (2 fotogramas) o con la amplia (8). Una hermana
    sin huella amplia (de antes de la tanda 3) se compara solo con la de 2: huellas de largos distintos no se comparan."""
    return huella.mismo_video(a[0], b[0]) or bool(a[1] and b[1] and huella.mismo_video(a[1], b[1]))


def distancia_minima(a: tuple[list[str], list[str] | None], b: tuple[list[str], list[str] | None]) -> float:
    """La menor de las dos distancias (la amplia solo si las dos la tienen)."""
    return min([huella.distancia(a[0], b[0])] + ([huella.distancia(a[1], b[1])] if a[1] and b[1] else []))


MAX_HERMANAS = 40
_HEX16 = re.compile(r"^[0-9a-f]{16}$")


def _huella_valida(h, partes: int) -> bool:
    return isinstance(h, list) and len(h) == partes and all(isinstance(x, str) and _HEX16.match(x) for x in h)


def hermanas_de_opciones(opciones: dict) -> list[dict]:
    """opciones.hermanas (diseño 2026-12-18 §1): hasta 40 versiones del mismo clip original hechas en sus otras ediciones
    (sea cual sea su estilo), cada una {huella_dhash: [2 hex], huella_amplia: [8 hex] | null, receta, orden, gancho}
    (los tres últimos, o null) y, opcional, numero (1–5, el puesto que tenía en su tanda). Sin ellas, []."""
    dadas = opciones.get("hermanas")
    if dadas is None:
        return []
    def mal(detalle: str) -> motor.ErrorMotor:
        return motor.ErrorMotor("opciones_invalidas", "Las versiones de otros estilos (hermanas) no son válidas.", detalle[:500])
    if not isinstance(dadas, list) or len(dadas) > MAX_HERMANAS:
        raise mal(f"hermanas: lista de {MAX_HERMANAS} como mucho; llegó {type(dadas).__name__}")
    for h in dadas:
        if (not isinstance(h, dict) or not _huella_valida(h.get("huella_dhash"), len(huella.SEGUNDOS))
                or not (h.get("huella_amplia") is None or _huella_valida(h["huella_amplia"], FOTOGRAMAS_AMPLIOS))
                or not (h.get("receta") is None or isinstance(h["receta"], str))
                or not (h.get("orden") is None or (isinstance(h["orden"], list)
                                                   and all(isinstance(i, int) and not isinstance(i, bool) for i in h["orden"])))
                or not (h.get("gancho") is None or isinstance(h["gancho"], str))
                or not (h.get("numero") is None or (type(h["numero"]) is int and 1 <= h["numero"] <= len(FORMATOS)))):
            raise mal(f"hermana={h!r}")
    return dadas


RECETAS_A_PROBAR = 3  # con hermanas, cuántas recetas libres se prueban por versión antes de las reservas


def recetas_de_version(i: int, hermanas: list[dict], tomadas=()) -> list[dict]:
    """Las recetas que prueba la versión i (desde 0), en orden. Sin hermanas, la de siempre (la i). Con hermanas, las
    del catálogo que ni ellas ni las compañeras de tanda (`tomadas`) hayan usado, hasta RECETAS_A_PROBAR (las menos
    usadas, solo si no queda ninguna libre); la base también, porque el dueño quiere las 25 de 5 estilos distintas."""
    if not hermanas:
        return [RECETAS[i]]
    usos = {r["id"]: 0 for r in CATALOGO}
    for h in hermanas:
        if h.get("receta") in usos:
            usos[h["receta"]] += 1
    candidatas = sorted((r for r in CATALOGO if r["id"] not in tomadas), key=lambda r: usos[r["id"]])  # estable
    libres = [r for r in candidatas if not usos[r["id"]]]
    # mientras quede alguna libre, solo libres (D1: una usada suena igual que la hermana que la usó); si no, las menos usadas
    return (libres or candidatas)[:RECETAS_A_PROBAR]


def avisos_de_hermanas(versiones: list[dict], hermanas: list[dict]) -> list[str]:
    """Un aviso por versión que, tras las reservas, sigue a 8 o menos de una hermana (otro estilo)."""
    avisos = []
    for v in versiones:
        propia = (v["huella_dhash"], v["huella_amplia"])
        cerca = [distancia_minima(propia, (h["huella_dhash"], h.get("huella_amplia"))) for h in hermanas
                 if huellas_dobles_iguales(propia, (h["huella_dhash"], h.get("huella_amplia")))]
        if cerca:
            avisos.append(f"La versión {v['numero']} se parece a una de otro estilo (huella a {min(cerca):.1f} de 8 o menos).")
    return avisos


def _medida_vista(pista: dict) -> tuple[int, int]:
    ancho, alto = int(pista["width"]), int(pista["height"])
    giro = next((d["rotation"] for d in pista.get("side_data_list", []) if "rotation" in d), 0)
    return (alto, ancho) if abs(int(giro)) % 180 == 90 else (ancho, alto)


def tamano(video: Path) -> tuple[int, int]:
    """Ancho y alto tal como se ve: con un giro de 90° en los metadatos (móviles) ffmpeg ya entrega la imagen girada."""
    proc = motor.correr(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries",
                         "stream=width,height:stream_side_data=rotation", "-of", "json", str(video)],
                        "video_ilegible", "No se pudo leer el vídeo.", text=True)
    return _medida_vista(json.loads(proc.stdout)["streams"][0])


def sondear(video: Path) -> tuple[float, int, int, bool]:
    """(duración, ancho, alto, tiene audio) con UNA llamada a ffprobe. Da lo mismo que motor.duracion_imagen_s, tamano
    y tiene_audio por separado: duración de la imagen con el mismo criterio (motor.duracion_de_la_imagen: la de la
    primera pista de vídeo, sin pasar de la del archivo), medida (con giro) de esa pista y si hay alguna pista de audio.
    Con audio más largo que la imagen, la duración del formato contaría segundos sin fotogramas y la huella de la
    versión no se podría calcular (H14). Sin pista de vídeo (solo sonido): `sin_imagen`, como los demás motores."""
    ilegible = "No se pudo leer el vídeo. Prueba con otro archivo o expórtalo de nuevo."
    proc = motor.correr(["ffprobe", "-v", "error", "-show_entries",
                         "format=duration:stream=codec_type,width,height,duration:stream_side_data=rotation", "-of", "json",
                         str(video)], "video_ilegible", ilegible, text=True)
    try:
        info = json.loads(proc.stdout)
        pistas = info.get("streams", [])
    except (ValueError, AttributeError) as e:
        raise motor.ErrorMotor("video_ilegible", ilegible, f"ffprobe no devolvió JSON: {e!r}; {proc.stdout.strip()[-500:]}")
    imagen = next((p for p in pistas if p.get("codec_type") == "video"), None)
    if imagen is None:
        if not info.get("format"):
            raise motor.ErrorMotor("video_ilegible", ilegible, f"ffprobe no devolvió formato: {proc.stdout.strip()[-500:]}")
        raise motor.error_sin_imagen()
    duracion = motor.duracion_de_la_imagen(motor.numero_o_nada(info.get("format", {}).get("duration")),
                                           motor.numero_o_nada(imagen.get("duration")))
    try:
        ancho, alto = _medida_vista(imagen)
    except (ValueError, KeyError, TypeError) as e:
        raise motor.ErrorMotor("video_ilegible", ilegible, f"ffprobe no devolvió la medida: {e!r}; {proc.stdout.strip()[-500:]}")
    if duracion is None:
        raise motor.ErrorMotor("video_ilegible", ilegible, f"ffprobe no devolvió duración: {proc.stdout.strip()[-500:]}")
    return duracion, ancho, alto, any(p.get("codec_type") == "audio" for p in pistas)


# Si una versión sale con la huella a 8 o menos de otra ya hecha, se rehace con estos cambios encima de su receta
# (se encoge un poco más y cambia de sitio; sin recortar ni voltear).
RESERVAS = [
    {"escala_extra": -0.06, "posicion": "abajo"},
    {"escala_extra": -0.12, "posicion": "arriba", "color": "eq=saturation=1.3:contrast=1.08"},
]


def aplicar_reserva(receta: dict, extra: dict) -> dict:
    r = dict(receta, **extra)
    if "escala_extra" in r:
        # «franjas_titulo» no usa la escala (siempre BANDA): su reserva encoge la banda lo mismo, o no cambiaría nada
        r["encoge_banda"] = -r["escala_extra"]
        r["escala"] = round(r["escala"] + r.pop("escala_extra"), 3)
    return r


def elegir_receta(receta: dict, previas: list, crear, mismo=huella.mismo_video, alternativas=()) -> tuple[dict, list, int]:
    """Crea la versión con su receta y, si se parece a una previa, con las alternativas (otras recetas libres) y luego
    con las reservas sobre la primera. Devuelve (receta, huella, intentos)."""
    intentos = 0
    for r in [receta, *alternativas] + [aplicar_reserva(receta, extra) for extra in RESERVAS]:
        h = crear(r)
        intentos += 1
        if not any(mismo(h, otra) for otra in previas):
            return r, h, intentos
    return r, h, intentos


FORMATOS = ["base", "vertical_completo", "franjas_titulo", "titulo_subrayado", "titulo_desaparece"]
SEGUNDOS_TITULO = 3.0
ZONA_SEGURA_ARRIBA = 0.14   # las guías de reels piden dejar libre el 14 % de arriba
ZONA_SEGURA_LADO = 0.06
ANCHO_MAX_TITULO = 0.80
BUCLE_S = 0.4              # lo que dura la vuelta al gancho del cierre en bucle de reelkit (ctx.DUR - 0.4)
BANDA = 0.76                # alto del vídeo encogido en «franjas_titulo» (sin recortar: el cuadro entero)


def _par(n: float) -> int:
    return max(2, int(n) // 2 * 2)


def ventanas_del_gancho(tramos: list[list[float]], orden: list[int], fin: float, hasta: float,
                        velocidad: float, cierre_desde: float | None = None) -> list[tuple[float, float]]:
    """EV-1: en qué segundos de la versión (montada en `orden`, recortada a `fin` y con `velocidad`) se ve el gancho que
    la edición ya lleva quemado: el trozo [0, hasta] del clip y los últimos BUCLE_S, donde el cierre en bucle de reelkit
    lo vuelve a sacar (build.py, t_loop). Con `cierre_desde` (EV-3), también desde ahí hasta el final: el cierre quemado
    («Comenta: … DM»). Los trozos seguidos se juntan."""
    duracion = max(b for _, b in tramos)  # los tramos siempre llegan al final del clip (tramos_para_versiones)
    trozos = [(0.0, hasta), (min(duracion - BUCLE_S, cierre_desde if cierre_desde is not None else duracion), duracion)]
    ventanas, t = [], 0.0
    for i in orden:
        inicio, final = tramos[i][0], min(tramos[i][1], fin)
        if final - inicio < 0.05:  # montaje() se salta estos tramos
            continue
        for c, d in trozos:
            a, b = max(inicio, c), min(final, d)
            if b > a:
                v = (round((t + a - inicio) / velocidad, 3), round((t + b - inicio) / velocidad, 3))
                if ventanas and abs(ventanas[-1][1] - v[0]) < 1e-6:
                    v = (ventanas.pop()[0], v[1])
                ventanas.append(v)
        t += final - inicio
    return ventanas


def forma_de(formato: str, ganchos: list[str] | None, gancho_hasta: float | None) -> str:
    """La base lleva su gancho solo los 3 primeros segundos (MaesTrials); sin gancho, o si el clip ya lleva el de su
    edición quemado (EV-1), sin título."""
    return "titulo_desaparece" if formato == "base" and ganchos and gancho_hasta is None else formato


def filtro(formato: str, r: dict, ancho: int, alto: int, titulo: tuple[int, int] | None, aspecto: str = "maestria",
           acento: str | None = None, tapado: list[tuple[float, float]] | None = None) -> str:
    """filter_complex de una versión: [0:v] el clip, [1:v] el título (si hay). Sale [v]. Con `acento` (#rrggbb de la
    marca), el subrayado de «titulo_subrayado» es de ese color; sin él, blanco como siempre. Con `tapado` (EV-1, las
    ventanas_del_gancho), el título no sale en esos segundos y «titulo_desaparece» empieza cuando acaba el primero."""
    libre = "*".join(f"not(between(t,{a:.3f},{b:.3f}))" for a, b in tapado or [])
    cuando = f":enable='{libre}'" if libre else ""
    ritmo = f"setsar=1,setpts=PTS/{r['velocidad']}" + (f",{r['color']}" if r.get("color") else "")
    if formato == "franjas_titulo":
        # FR-022: franjas negras. El cuadro entero encogido al centro (antes se recortaba a una banda).
        banda = _par(alto * (BANDA - r.get("encoge_banda", 0)))
        base = (f"[0:v]scale=-2:{banda}:flags=lanczos,pad={ancho}:{alto}:(ow-iw)/2:(oh-ih)/2:black,{ritmo}[b]")
    elif r["escala"] >= 1.0:
        base = f"[0:v]scale={ancho}:{alto}:flags=lanczos,{ritmo}[b]"
    else:
        w, h = _par(ancho * r["escala"]), _par(alto * r["escala"])
        y = {"arriba": int(alto * 0.015), "abajo": alto - h - int(alto * 0.02)}.get(r.get("posicion"), (alto - h) // 2)
        base = (f"[0:v]split[vf][vp];[vf]scale={ancho}:{alto},boxblur=40:4,eq=brightness=-0.15[vb];"
                f"[vp]scale={w}:{h}:flags=lanczos[vc];[vb][vc]overlay={(ancho - w) // 2}:{y},{ritmo}[b]")
    if formato == "base" or titulo is None:
        return base.replace("[b]", "[v]")
    tw, th = titulo
    escala = f"[1:v]scale={tw}:{th}[t]"
    if formato == "franjas_titulo":
        franja = (alto - _par(alto * (BANDA - r.get("encoge_banda", 0)))) // 2
        x = int(ancho * ZONA_SEGURA_LADO) if aspecto == "classic" else (ancho - tw) // 2
        y = max(0, (franja - th) // 2)
        return f"{base};{escala};[b][t]overlay={x}:{y}{cuando},format=yuv420p[v]"
    x, y = int(ancho * ZONA_SEGURA_LADO), int(alto * ZONA_SEGURA_ARRIBA)
    if formato == "titulo_subrayado":
        raya = max(4, alto // 240)
        return (f"{base};{escala};[b][t]overlay={x}:{y}{cuando},"
                f"drawbox=x={x}:y={y + th + raya}:w={tw}:h={raya}:color={"0x" + acento[1:] if acento else "white"}:t=fill{cuando},format=yuv420p[v]")
    if formato == "vertical_completo":
        return f"{base};{escala};[b][t]overlay={x}:{y}{cuando},format=yuv420p[v]"
    # titulo_desaparece: igual de arriba pero se funde y se va a los 3 s (con gancho quemado al principio, 3 s después de él)
    if not libre:
        hasta = SEGUNDOS_TITULO
        return (f"{base};[1:v]scale={tw}:{th},format=rgba,loop=-1:1,fps=30,"
                f"fade=t=out:st={hasta - 0.4}:d=0.4:alpha=1[t];[b][t]overlay={x}:{y}:shortest=1:"
                f"enable='lte(t,{hasta})',format=yuv420p[v]")
    desde = max((b for a, b in tapado if a <= 0.05), default=0.0)
    hasta = desde + SEGUNDOS_TITULO
    return (f"{base};[1:v]scale={tw}:{th},format=rgba,loop=-1:1,fps=30,"
            f"fade=t=out:st={round(hasta - 0.4, 3)}:d=0.4:alpha=1[t];[b][t]overlay={x}:{y}:shortest=1:"
            f"enable='between(t,{desde:.3f},{hasta:.3f})*{libre}',format=yuv420p[v]")


TRAMOS_POR_DEFECTO = 3
TRAMOS_MAXIMOS = 8
TRAMO_MINIMO_S = 0.5
PLANTILLAS_GANCHO = ["{t}", "Nadie te cuenta esto: {t}", "¿Lo sabías? {t}", "Mira hasta el final: {t}",
                     "Esto lo cambia todo: {t}"]
PLANTILLAS_POR_IDIOMA = {
    "es": PLANTILLAS_GANCHO,
    "en": ["{t}", "Nobody tells you this: {t}", "Did you know? {t}", "Watch till the end: {t}",
           "This changes everything: {t}"],
}
# idioma_textos de la marca (migración 0001) -> plantillas
IDIOMAS = {"neutro": "es", "latino": "es", "es-ES": "es", "en": "en"}
CIERRE_FRACCION = 0.30      # sin tramos dados: el cierre es el último 30 % del clip, entero
VENTANA_SILENCIO_S = 1.5    # un corte se lleva a la mitad de un silencio que esté a esta distancia o menos
SILENCIO_DB, SILENCIO_MIN_S = -35, 0.2


def _clave(x):
    return tuple(x) if isinstance(x, list) else x


def por_turnos(todas: list, usadas, cuantas: int, giro: int, puestos: dict | None = None) -> list:
    """`cuantas` de `todas`: primero las que no están en `usadas` (en su orden); luego las usadas, empezando por la que
    toca según `giro` (cuántos estilos van antes), y se repite si no llegan. Sin usadas, las primeras, como siempre.
    El giro suma las libres que van delante. Con `puestos` ({clave: {puestos desde 0 donde la puso una hermana}}), cada
    puesto toma la primera de la lista que no estuvo en ese puesto (si todas estuvieron, la primera que quede)."""
    libres = [x for x in todas if x not in usadas]
    resto = [x for x in todas if x in usadas]
    if resto:
        g = (giro + len(libres)) % len(resto)
        resto = resto[g:] + resto[:g]
    lista = libres + resto
    if not puestos:
        return [lista[i % len(lista)] for i in range(cuantas)]
    salida, quedan = [], []
    for i in range(cuantas):
        quedan = quedan or list(lista)
        x = next((y for y in quedan if i not in puestos.get(_clave(y), ())), quedan[0])
        quedan.remove(x)
        salida.append(x)
    return salida


def puestos_de(hermanas: list[dict], clave: str) -> dict:
    """{clave del valor: puestos (desde 0) donde lo pusieron las hermanas que traen `numero`}."""
    puestos: dict = {}
    for h in hermanas:
        if h.get(clave) is not None and h.get("numero"):
            puestos.setdefault(_clave(h[clave]), set()).add(h["numero"] - 1)
    return puestos


def ordenes_con_cierre(n: int, usados=(), giro: int = 0, puestos: dict | None = None) -> list[list[int]]:
    """5 órdenes de n tramos (n >= 3) con el último (el cierre) siempre al final: solo se reordenan los n - 1 de antes.
    El primero es el original. Con 3 tramos solo hay 2 órdenes posibles y se repiten. Con `usados` (los de las
    hermanas), primero los que no usaron, y con `puestos`, no en el puesto que tenían (por_turnos). Un orden usado con
    otro número de tramos no está entre los posibles: no cuenta (D11)."""
    todos = [list(o) + [n - 1] for o in itertools.permutations(range(n - 1))]
    return por_turnos(todos, [list(o) for o in usados], len(FORMATOS), giro, puestos)


def ordenes_distintos(ordenes: list[list[int]]) -> int:
    """Cuántos órdenes distintos hay de verdad entre los de las versiones (lo que dice datos.ordenes_distintos)."""
    return len({tuple(o) for o in ordenes})


TRAMOS_ANTES_DEL_CIERRE = 3  # 3! = 6 órdenes con el cierre fijo: bastan para 5 versiones con orden distinto


def partir_en_pausas(tramos: list[list[float]], pausas: list[tuple[float, float]]) -> list[list[float]]:
    """Si hay menos de TRAMOS_ANTES_DEL_CIERRE tramos antes del cierre, parte los de antes del cierre en la mitad de una
    pausa del audio (nunca el cierre, nunca a menos de TRAMO_MINIMO_S de un borde) hasta tenerlos o quedarse sin pausas.
    Entre las pausas posibles elige la que deja el trozo más corto más largo (cortes equilibrados)."""
    tramos = [list(t) for t in tramos]
    while len(tramos) - 1 < TRAMOS_ANTES_DEL_CIERRE and len(tramos) < TRAMOS_MAXIMOS:
        mejor = None  # (trozo más corto, índice del tramo, corte)
        for i, (inicio, fin) in enumerate(tramos[:-1]):
            for a, b in pausas:
                m = round((a + b) / 2, 3)
                if m - inicio >= TRAMO_MINIMO_S and fin - m >= TRAMO_MINIMO_S:
                    corto = min(m - inicio, fin - m)
                    if mejor is None or corto > mejor[0]:
                        mejor = (corto, i, m)
        if mejor is None:
            break
        _, i, m = mejor
        inicio, fin = tramos[i]
        tramos[i:i + 1] = [[inicio, m], [m, fin]]
    return tramos


def tramos_para_versiones(opciones: dict, duracion: float, leer_pausas) -> list[list[float]]:
    """Los tramos con los que se montan las versiones: los de opciones.tramos o tramos_por_defecto y, con menos de 3
    antes del cierre, partidos en las pausas (partir_en_pausas). Las pausas (una pasada de ffmpeg) se leen solo si hacen
    falta y una sola vez."""
    pausas: list[tuple[float, float]] | None = None

    def pausas_() -> list[tuple[float, float]]:
        nonlocal pausas
        if pausas is None:
            pausas = leer_pausas()
        return pausas

    tramos = (tramos_por_defecto(duracion, pausas_()) if opciones.get("tramos") is None
              else tramos_del_clip(opciones, duracion))
    if len(tramos) - 1 < TRAMOS_ANTES_DEL_CIERRE:
        tramos = partir_en_pausas(tramos, pausas_())
    return tramos


def idioma_de_opciones(opciones: dict) -> str:
    """opciones.idioma (idioma de textos de la marca) -> «es» o «en». Sin él, «es» (como antes)."""
    dado = opciones.get("idioma")
    if dado is None:
        return "es"
    if not isinstance(dado, str) or dado not in IDIOMAS:
        raise motor.ErrorMotor("idioma_invalido", "El idioma de la marca no es neutro, latino, es-ES ni en.",
                               f"idioma={dado!r}")
    return IDIOMAS[dado]


_HEX_COLOR = re.compile(r"^#[0-9A-Fa-f]{6}$")


def marca_de_opciones(opciones: dict) -> dict | None:
    """opciones.marca = {accent: "#rrggbb", letra?: str} (diseño 2026-12-18 §3.1 y §4). Sin ella, None: todo como hoy."""
    dada = opciones.get("marca")
    if dada is None:
        return None
    if (not isinstance(dada, dict) or not set(dada) <= {"accent", "letra"} or not isinstance(dada.get("accent"), str)
            or not _HEX_COLOR.match(dada["accent"]) or not (dada.get("letra") is None or isinstance(dada["letra"], str))):
        raise motor.ErrorMotor("opciones_invalidas", "La marca tiene que ser {accent: \"#rrggbb\", letra?: texto}.",
                               f"marca={dada!r}"[:500])
    return dada


GANCHO_HASTA_MAX_S = 30


def gancho_hasta_de_opciones(opciones: dict) -> float | None:
    """opciones.gancho_hasta_s (EV-1): el clip es la salida de una edición y lleva su gancho quemado hasta ese segundo
    (más de 0 y como mucho 30). Sin él, None: como siempre."""
    if "gancho_hasta_s" not in opciones:
        return None
    dado = opciones["gancho_hasta_s"]
    if isinstance(dado, bool) or not isinstance(dado, (int, float)) or not 0 < dado <= GANCHO_HASTA_MAX_S:
        raise motor.ErrorMotor("opciones_invalidas", f"gancho_hasta_s tiene que ser un número de segundos entre 0 y {GANCHO_HASTA_MAX_S}.",
                               repr(dado)[:200])
    return float(dado)


def cierre_desde_de_opciones(opciones: dict) -> float | None:
    """opciones.cierre_desde_s (EV-3): en el clip editado, el segundo en que empieza su cierre quemado (más de 0)."""
    if "cierre_desde_s" not in opciones:
        return None
    dado = opciones["cierre_desde_s"]
    if isinstance(dado, bool) or not isinstance(dado, (int, float)) or not 0 < dado < float("inf"):
        raise motor.ErrorMotor("opciones_invalidas", "cierre_desde_s tiene que ser un número de segundos mayor que 0.",
                               repr(dado)[:200])
    return float(dado)


def aspecto_de_opciones(opciones: dict) -> str:
    """opciones.gancho_aspecto: «maestria» (por defecto) o «classic»."""
    dado = opciones.get("gancho_aspecto", "maestria")
    if dado not in dibujo_titulo.ASPECTOS:
        raise motor.ErrorMotor("aspecto_invalido", "El aspecto del gancho tiene que ser maestria o classic.",
                               f"gancho_aspecto={dado!r}")
    return dado


def _base_gancho(g: str) -> str:
    return g.strip().rstrip("…").rstrip(" ,;:.").lower()


def mismo_gancho(a: str, b: str) -> bool:
    """V4: el mismo gancho aunque uno venga acortado con «…» (Classic) o en otras mayúsculas: uno empieza por el otro."""
    x, y = _base_gancho(a), _base_gancho(b)
    return bool(x and y) and (x.startswith(y) or y.startswith(x))


def ganchos_libres(ganchos: list[str], hermanas: list[dict], giro: int) -> list[str]:
    """Los ganchos en el orden en que van: primero los que no usaron las hermanas (comparados con mismo_gancho) y sin
    repetir el puesto que tenían (por_turnos)."""
    usados = [h for h in hermanas if h.get("gancho")]
    puestos = {g: {h["numero"] - 1 for h in usados if h.get("numero") and mismo_gancho(g, h["gancho"])} for g in ganchos}
    return por_turnos(ganchos, [g for g in ganchos if any(mismo_gancho(g, h["gancho"]) for h in usados)], len(ganchos),
                      giro, puestos)


def _cabe(gancho: str, aspecto: str) -> bool:
    if aspecto == "classic":
        return len(gancho) <= dibujo_titulo.MAX_CLASSIC and dibujo_titulo.partir_gancho(gancho) is not None
    return len(gancho) <= dibujo_titulo.MAX_CARACTERES


def _acortar(plantilla: str, t: str, aspecto: str) -> str:
    """La plantilla con el título entero o, si no cabe, con el título cortado en una palabra y «…»."""
    if _cabe(plantilla.format(t=t), aspecto):
        return plantilla.format(t=t)
    palabras = t.split()
    for n in range(len(palabras) - 1, 0, -1):
        g = plantilla.format(t=" ".join(palabras[:n]).rstrip(",;:.") + "…")
        if _cabe(g, aspecto):
            return g
    maximo = dibujo_titulo.MAX_CLASSIC if aspecto == "classic" else dibujo_titulo.MAX_CARACTERES
    hueco = max(1, maximo - len(plantilla.replace("{t}", "")))
    # Classic: una palabra más larga que la línea (22) no se parte nunca; se corta por letras hasta que quepa
    for n in range(hueco - 1, 0, -1):
        g = plantilla.format(t=t[:n].rstrip() + "…")
        if _cabe(g, aspecto):
            return g
    return plantilla.format(t=t[:hueco - 1].rstrip() + "…")


def ganchos_de_titulo(texto: str, idioma: str = "es", aspecto: str = "maestria") -> list[str]:
    """5 ganchos distintos a partir del título, con las plantillas del idioma («es», «en» o el idioma de textos de la
    marca); si no caben (120 caracteres, o 2 líneas de 22 con Classic), se acorta con «…»."""
    t = texto.strip()
    if aspecto != "classic":
        salida = []
        for plantilla in PLANTILLAS_POR_IDIOMA[IDIOMAS.get(idioma, idioma)]:
            hueco = dibujo_titulo.MAX_CARACTERES - len(plantilla.replace("{t}", ""))
            corto = t if len(t) <= hueco else t[:hueco - 1].rstrip() + "…"
            salida.append(plantilla.format(t=corto))
        return salida
    return [_acortar(p, t, aspecto) for p in PLANTILLAS_POR_IDIOMA[IDIOMAS.get(idioma, idioma)]]


def _tramos_invalidos(detalle: str) -> motor.ErrorMotor:
    return motor.ErrorMotor("tramos_invalidos", f"Los tramos tienen que ser de {TRAMOS_POR_DEFECTO} a {TRAMOS_MAXIMOS}, "
                            "seguidos desde el segundo 0 y dentro del clip ([[inicio, fin], …]).", detalle)


def silencios(video: Path) -> list[tuple[float, float]]:
    """Silencios del audio (silencedetect). Si ffmpeg falla, ninguno: los cortes se quedan donde estaban."""
    p = subprocess.run(["ffmpeg", "-hide_banner", "-nostats", "-i", str(video), "-vn", "-af",
                        f"silencedetect=noise={SILENCIO_DB}dB:d={SILENCIO_MIN_S}", "-f", "null", "-"],
                       capture_output=True, text=True)
    if p.returncode != 0:
        return []
    inicios = [float(x) for x in re.findall(r"silence_start: (-?[\d.]+)", p.stderr)]
    finales = [float(x) for x in re.findall(r"silence_end: (-?[\d.]+)", p.stderr)]
    return [(max(0.0, a), b) for a, b in zip(inicios, finales)]


def tramos_por_defecto(duracion: float, pausas: list[tuple[float, float]]) -> list[list[float]]:
    """Sin opciones.tramos: 4 tramos. El último es el cierre (el último 30 %, entero) y lo de antes se parte en 3. Cada
    corte se lleva a la mitad del silencio más cercano a VENTANA_SILENCIO_S o menos (el del cierre, solo hacia antes,
    para no partirlo), sin dejar un tramo de menos de TRAMO_MINIMO_S."""
    inicio_cierre = round(duracion * (1 - CIERRE_FRACCION), 3)
    ideales = [inicio_cierre * i / 3 for i in (1, 2)] + [inicio_cierre]
    cortes, anterior = [], 0.0
    for i, ideal in enumerate(ideales):
        es_cierre = i == len(ideales) - 1
        cerca = [(a + b) / 2 for a, b in pausas if abs((a + b) / 2 - ideal) <= VENTANA_SILENCIO_S
                 and (a + b) / 2 - anterior >= TRAMO_MINIMO_S and (not es_cierre or (a + b) / 2 <= ideal)]
        corte = min(cerca, key=lambda m: abs(m - ideal)) if cerca else ideal
        cortes.append(round(corte, 3))
        anterior = corte
    limites = [0.0] + cortes + [round(duracion, 3)]
    return [[float(a), float(b)] for a, b in zip(limites, limites[1:])]


def tramos_del_clip(opciones: dict, duracion: float) -> list[list[float]]:
    """Los tramos de información del clip: los de opciones.tramos (comprobados; el último, el cierre, se alarga hasta
    el final del clip) o 3 iguales."""
    dados = opciones.get("tramos")
    if dados is None:
        paso = duracion / TRAMOS_POR_DEFECTO
        cortes = [round(paso * i, 3) for i in range(TRAMOS_POR_DEFECTO)] + [round(duracion, 3)]
        return [[float(a), float(b)] for a, b in zip(cortes, cortes[1:])]
    if not isinstance(dados, list) or not TRAMOS_POR_DEFECTO <= len(dados) <= TRAMOS_MAXIMOS:
        raise _tramos_invalidos(f"tramos={dados!r}")
    tramos, anterior = [], 0.0
    for t in dados:
        if (not isinstance(t, list) or len(t) != 2 or not all(isinstance(x, (int, float)) for x in t)
                or abs(float(t[0]) - anterior) > 0.01 or float(t[1]) - float(t[0]) < TRAMO_MINIMO_S):
            raise _tramos_invalidos(f"tramo={t!r}")
        tramos.append([float(t[0]), float(t[1])])
        anterior = float(t[1])
    if anterior > duracion + 0.05:
        raise _tramos_invalidos(f"fin={anterior} duracion={duracion}")
    if anterior < duracion:  # lo que quede tras el último tramo es parte del cierre: no se pierde
        tramos[-1][1] = round(float(duracion), 3)
    return tramos


def ganchos_de_opciones(opciones: dict, aspecto: str = "maestria") -> list[str] | None:
    """opciones.ganchos comprobados (5 textos distintos de 1 a 120 caracteres; con Classic, de 1 a 44 en 2 líneas de 22);
    None si no llegan."""
    dados = opciones.get("ganchos")
    if dados is None:
        return None
    maximo = dibujo_titulo.MAX_CLASSIC if aspecto == "classic" else dibujo_titulo.MAX_CARACTERES
    if (not isinstance(dados, list) or len(dados) != len(FORMATOS) or not all(isinstance(g, str) for g in dados)
            or any(not g.strip() or not _cabe(g.strip(), aspecto) for g in dados)
            or len({g.strip().lower() for g in dados}) != len(dados)):
        raise motor.ErrorMotor("ganchos_invalidos", f"Hacen falta {len(FORMATOS)} ganchos distintos, de 1 a "
                               f"{maximo} caracteres cada uno.", f"ganchos={dados!r}")
    return [g.strip() for g in dados]


def montaje(tramos: list[list[float]], orden: list[int], fin: float, con_audio: bool) -> str:
    """filter_complex que monta los tramos (recortados a `fin`) en ese orden: sale [src] y, con audio, [srca]."""
    partes, v, a = [], [], []
    for i in orden:
        inicio, final = tramos[i][0], min(tramos[i][1], fin)
        if final - inicio < 0.05:
            continue
        partes.append(f"[0:v]trim=start={inicio:.3f}:end={final:.3f},setpts=PTS-STARTPTS[s{i}]")
        v.append(f"[s{i}]")
        if con_audio:
            # L10: relleno de silencio hasta lo que dura la imagen, o con audio más corto la voz cae sobre otro tramo
            # (también si el tramo no tiene nada de audio: por eso apad va antes del recorte)
            partes.append(f"[0:a]apad,atrim=start={inicio:.3f}:end={final:.3f},asetpts=PTS-STARTPTS[a{i}]")
            a.append(f"[a{i}]")
    partes.append(f"{''.join(v)}concat=n={len(v)}:v=1:a=0[src]")
    if con_audio:
        partes.append(f"{''.join(a)}concat=n={len(a)}:v=0:a=1[srca]")
    return ";".join(partes)


def medida_titulo(png: Path, ancho: int) -> tuple[int, int]:
    w, h = tamano(png)
    maximo = ancho * ANCHO_MAX_TITULO
    if w > maximo:
        w, h = maximo, h * maximo / w
    return _par(w), _par(h)


@functools.lru_cache(maxsize=1)
def hay_signature() -> bool:
    proc = motor.correr(["ffmpeg", "-hide_banner", "-filters"], "ffmpeg_sin_filtros",
                        "No se pudo leer la lista de filtros de ffmpeg.", text=True)
    return re.search(r"\bsignature\b", proc.stdout) is not None


def cuantas_distintas(total: int, pares: list[list[int]]) -> int:
    """Grupos de versiones parecidas (si 1~2 y 2~3, las tres cuentan como una)."""
    grupo = list(range(total + 1))

    def raiz(x: int) -> int:
        while grupo[x] != x:
            x = grupo[x]
        return x
    for a, b in pares:
        grupo[raiz(a)] = raiz(b)
    return len({raiz(n) for n in range(1, total + 1)})


_SIG_PAR = re.compile(r"matching of video (\d+) at [\d.]+ and (\d+) at")


def pares_signature(videos: list[Path]) -> list[list[int]] | None:
    """D10: pares (desde 1) que signature (MPEG-7) ve iguales de principio a fin; None si no comparó nada.
    Los vídeos entran con «movie=» y no con «-i»: con «-i» ffmpeg 9 a veces no escribe el resultado (medido el 21-dic,
    de 1 de cada 20 con dos vídeos a casi siempre con cinco). Tienen que estar en la misma carpeta (la de salida).
    shortcut: umbral sin calibrar (vídeo entero igual = parecido), calibrar con versiones reales."""
    carpeta = {Path(v).parent for v in videos}
    if len(carpeta) != 1 or any(not re.fullmatch(r"[\w.-]+", Path(v).name) for v in videos):
        raise ValueError("las versiones tienen que estar en la misma carpeta y con nombres sencillos")
    fuentes = ";".join(f"movie={Path(v).name},scale=-2:480[s{i}]" for i, v in enumerate(videos))  # más ligero
    entradas = "".join(f"[s{i}]" for i in range(len(videos)))
    args = ["ffmpeg", "-hide_banner", "-nostats", "-filter_complex",
            f"{fuentes};{entradas}signature=nb_inputs={len(videos)}:detectmode=full", "-f", "null", "-"]
    lineas = motor.correr(args, "signature_fallida", "No se pudo comparar las versiones.",
                          cwd=carpeta.pop()).stderr.decode("utf-8", "replace").splitlines()
    pares = []
    for linea, siguiente in zip(lineas, lineas[1:] + [""]):
        m = _SIG_PAR.search(linea)
        if m and "no matching" not in linea and "whole video matching" in siguiente:
            pares.append(sorted([int(m.group(1)) + 1, int(m.group(2)) + 1]))
    return sorted(pares) if any("matching of video" in x for x in lineas) else None


def distintas_de_verdad(videos: list, huellas: list) -> dict:
    """D10: cuántas versiones son distintas de verdad: signature (si el ffmpeg lo trae y llega a comparar) más las
    huellas dHash dobles de siempre; un par cuenta como parecido si lo dice cualquiera de los dos."""
    pares = [[i + 1, j + 1] for i, j in itertools.combinations(range(len(huellas)), 2)
             if huellas_dobles_iguales(huellas[i], huellas[j])]
    metodo = "dhash"
    try:  # solo informa: si signature falla, no se pierden las 5 versiones
        sig = pares_signature(videos) if hay_signature() else None
    except (motor.ErrorMotor, ValueError):
        sig = None
    if sig is not None:
        metodo = "signature+dhash"
        pares = [list(p) for p in sorted({tuple(p) for p in pares + sig})]
    return {"distintas": cuantas_distintas(len(videos), pares), "total": len(videos), "pares_parecidos": pares,
            "metodo": metodo, "umbral": "sin calibrar"}


def audio_de_versiones(huellas: list) -> list:
    """B1: por versión, {distinto, parecido}: parecido es el mayor con cualquier otra; distinto si no llega al umbral."""
    salida = []
    for i, h in enumerate(huellas):
        if h is None:
            salida.append(None)
            continue
        parecido = max([huella.parecido_audio(h, o) for j, o in enumerate(huellas) if j != i and o is not None], default=0.0)
        salida.append({"distinto": parecido < huella.UMBRAL_AUDIO, "parecido": round(parecido, 3)})
    return salida


def trabajo(ctx: motor.Contexto) -> None:
    video = ctx.ruta_entrada("video")
    titulo_png = ctx.ruta_entrada("titulo") if "titulo" in ctx.entrada.get("entradas", {}) else None
    motor.exigir_programa("ffmpeg")
    texto_titulo = str(ctx.opciones.get("titulo_texto") or "").strip()
    aspecto = aspecto_de_opciones(ctx.opciones)
    ganchos = ganchos_de_opciones(ctx.opciones, aspecto)
    idioma = idioma_de_opciones(ctx.opciones)
    hermanas = hermanas_de_opciones(ctx.opciones)
    marca = marca_de_opciones(ctx.opciones)
    gancho_hasta = gancho_hasta_de_opciones(ctx.opciones)
    cierre_desde = cierre_desde_de_opciones(ctx.opciones)
    giro = len(hermanas) // len(FORMATOS)  # más o menos, cuántos estilos van antes: reparte por turnos lo ya usado
    duracion, ancho, alto, con_audio = sondear(video)
    minimo = max(huella.SEGUNDOS) + 1 + max(r["recorte_final_s"] for r in CATALOGO)
    if duracion < minimo:
        raise motor.ErrorMotor("video_corto", f"El clip dura {duracion:.1f} s y hacen falta al menos {minimo:.0f} s para crear 5 versiones.",
                               f"duracion_s={duracion}")
    tramos = tramos_para_versiones(ctx.opciones, duracion, lambda: silencios(video) if con_audio else [])
    ordenes = ordenes_con_cierre(len(tramos), [h["orden"] for h in hermanas if h.get("orden")], giro,
                                 puestos_de(hermanas, "orden"))
    distintos = ordenes_distintos(ordenes)
    if distintos < len(FORMATOS):
        ctx.aviso(f"Con {len(tramos)} tramos y el cierre al final solo hay {distintos} órdenes distintos: algunas "
                  "versiones repiten orden y se distinguen por el formato, el encuadre, el ritmo y el audio.")
    if abs(ancho / alto - 9 / 16) > 0.02:  # H32: se avisa, no se rechaza (el flujo normal es 1080x1920)
        ctx.aviso(f"El clip no es vertical 9:16 ({ancho}x{alto}): las versiones salen con esa misma forma.")
    ancho, alto = ancho - ancho % 2, alto - alto % 2
    if ganchos is None and titulo_png is None and texto_titulo:
        ganchos = ganchos_de_titulo(texto_titulo, idioma, aspecto)
    if ganchos and hermanas:  # primero los que no usaron las hermanas
        ganchos = ganchos_libres(ganchos, hermanas, giro)
    pngs: list[Path | None] = [titulo_png] * len(FORMATOS)
    if ganchos:
        # V2-FR-061 y P3: un gancho por versión, cada uno dibujado por HyperFrames
        ctx.progreso(0.02, "dibujando los ganchos")
        inicio_t = time.monotonic()
        pngs = [dibujo_titulo.dibujar(g, int(ancho * ANCHO_MAX_TITULO), ctx.salida / "titulo" / f"gancho_{n}",
                                      ctx.salida / "titulo" / f"gancho_{n}.png", aspecto, marca)
                for n, g in enumerate(ganchos, start=1)]
        ctx.medir("titulo", inicio_t)
    if pngs[0] is None:
        ctx.aviso("No llegó el título dibujado (entradas.titulo): las versiones con título salen sin él.")
    total = time.monotonic()
    versiones = []

    def recorte_de(r: dict) -> float:  # EV-3: el clip editado acaba en su gancho en bucle: recortarlo rompería el bucle
        return 0.0 if gancho_hasta else r["recorte_final_s"]

    for n, (formato, orden, png) in enumerate(zip(FORMATOS, ordenes, pngs), start=1):
        recetas = recetas_de_version(n - 1, hermanas, [v["cambios"]["receta"] for v in versiones])
        inicio = time.monotonic()
        ctx.progreso(0.05 + 0.9 * (n - 1) / len(RECETAS), f"versión {n} de {len(RECETAS)}")
        destino = ctx.salida / f"version_{n}.mp4"
        forma = forma_de(formato, ganchos, gancho_hasta)
        usa_titulo = png is not None and forma != "base"
        titulo = medida_titulo(png, ancho) if usa_titulo else None

        def crear(r: dict) -> list[str]:
            fin = duracion - recorte_de(r)
            # «-t» va ANTES de «-i»: limita lo que se lee del original. Después de «-i» se mediría ya con la velocidad
            # aplicada y, con velocidad mayor que 1, no recortaría nada.
            args = ["ffmpeg", "-v", "error", "-y", "-t", f"{fin:.3f}", "-i", str(video)]
            if usa_titulo:
                args += ["-i", str(png)]
            # los tramos se montan en el orden de esta versión ([src], [srca]) y encima va su receta, como antes
            tapado = ventanas_del_gancho(tramos, orden, fin, gancho_hasta, r["velocidad"], cierre_desde) if gancho_hasta else None
            grafo = montaje(tramos, orden, fin, con_audio) + ";" + filtro(forma, r, ancho, alto, titulo, aspecto,
                                                                         marca and marca["accent"], tapado).replace("[0:v]", "[src]")
            if con_audio:
                grafo += f";[srca]{filtro_audio(r)}[a]"
            args += ["-filter_complex", grafo, "-map", "[v]"]
            if con_audio:
                args += ["-map", "[a]", "-c:a", "aac"]
            args += ["-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p",
                     "-map_metadata", "-1", "-movflags", "+faststart", str(destino)]
            motor.correr(args, "version_fallida", f"No se pudo crear la versión {n} ({formato}).")
            return huella.huella_video(destino), huella.huella_video(destino, segundos_amplios(fin / r["velocidad"]))

        previas = [(v["huella_dhash"], v["huella_amplia"]) for v in versiones]
        previas += [(x["huella_dhash"], x.get("huella_amplia")) for x in hermanas]
        r, (h, ha), intentos = elegir_receta(recetas[0], previas, crear, huellas_dobles_iguales, recetas[1:])
        ctx.medir(f"version_{n}", inicio)
        ctx.anadir_archivo(destino, "video")
        versiones.append({"numero": n, "formato": formato, "archivo": ctx.archivos[-1]["ruta"], "huella_dhash": h,
                          "huella_amplia": ha, "huella_audio": huella.huella_audio(destino) if con_audio else None,
                          "intentos": intentos, "gancho": ganchos[n - 1] if ganchos else None,
                          "gancho_aspecto": aspecto if ganchos else None,
                          "cambios": {"encuadre": [r["escala"], r.get("posicion", "centro")], "velocidad": r["velocidad"],
                                      "recorte_final_s": recorte_de(r), "audio": r["audio"], "tono": r.get("tono", 1.0),
                                      "color": r.get("color", ""), "orden_tramos": orden,
                                      "receta": r["id"]}})
    ctx.medir("total", total)
    for i, a in enumerate(versiones):
        for b in versiones[i + 1:]:
            if huellas_dobles_iguales((a["huella_dhash"], a["huella_amplia"]), (b["huella_dhash"], b["huella_amplia"])):
                cerca = min(huella.distancia(a["huella_dhash"], b["huella_dhash"]), huella.distancia(a["huella_amplia"], b["huella_amplia"]))
                ctx.aviso(f"Las versiones {a['numero']} y {b['numero']} se parecen demasiado (huella a "
                          f"{cerca:.1f} de 8 o menos).")
    for a in avisos_de_hermanas(versiones, hermanas):
        ctx.aviso(a)
    ctx.progreso(0.97, "comprobando que las versiones son distintas")
    inicio = time.monotonic()
    comprobacion = distintas_de_verdad([ctx.salida / f"version_{v['numero']}.mp4" for v in versiones],
                                       [(v["huella_dhash"], v["huella_amplia"]) for v in versiones])
    audios = audio_de_versiones([v["huella_audio"] for v in versiones])
    for v, a in zip(versiones, audios):
        v["audio_distinto"] = a
        del v["huella_audio"]  # ~23 KB por versión en trabajo.resultado_json y la app no la lee: solo audio_distinto
    if con_audio:
        comprobacion["audio"] = {"versiones": [{"numero": v["numero"], **v["audio_distinto"]} for v in versiones],
                                 "umbral": huella.UMBRAL_AUDIO, "metodo": "landmarks"}
        iguales = [str(v["numero"]) for v in versiones if not v["audio_distinto"]["distinto"]]
        if iguales:
            ctx.aviso("Mismo audio (umbral sin calibrar con voz real) en las versiones " + ", ".join(iguales) + ".")
    ctx.medir("distintas_de_verdad", inicio)
    if comprobacion["pares_parecidos"]:
        ctx.aviso(f"Distintas de verdad: {comprobacion['distintas']}/{comprobacion['total']} ({comprobacion['metodo']}, "
                  "umbral sin calibrar); se parecen demasiado: "
                  + ", ".join(f"{a} y {b}" for a, b in comprobacion["pares_parecidos"]) + ".")
    ctx.datos.update({"duracion_s": duracion, "tramos": tramos, "ordenes_distintos": distintos,
                      "versiones": versiones, "distintas_de_verdad": comprobacion})


if __name__ == "__main__":
    sys.exit(motor.ejecutar("versiones", trabajo))
