"""Motor reelkit (esqueleto): clip de cara a cámara + transcripción + spec.json -> reel 1080x1920.

    python3 motores/reelkit/ejecutar.py --entrada <carpeta>/entrada.json

entradas:
  video            clip de cara a cámara (el ORIGINAL: los tiempos del spec están en su reloj)
  transcripcion    la que escribe el motor transcribir (no se vuelve a pasar Whisper)
  spec             spec.json del estilo (lo escribe la app o Claude con la skill reel-maestria)
  captura_<nombre> (opcionales) capturas de páginas oficiales -> assets/shots/<nombre>.jpg (PNG y WebP se convierten)
  logo             (opcional) logo de la marca (PNG, JPEG o WebP) -> assets/brand/logo.<ext> y `brand.logo` en el spec;
                   sale en el cierre. Sin él, el spec no lleva `brand.logo`.
  musica           (opcional) pista de la marca (MP3, M4A o WAV) -> assets/music.m4a (AAC, en bucle hasta cubrir el
                   reel) y `music.src = "assets/music.m4a"` en el spec. Sin ella, el spec no lleva `music` (sin música).
opciones: velocidad (por defecto 1.08, como reelkit); cortes [[a, b], …] en el reloj del clip (segundos del vídeo de
  entrada, hasta 50), que se restan de los tramos de voz antes de unirlos; mejoras {enfasis, muletillas, umbral_auto,
  cierre_sync, volumen} (todas true por defecto: Q2–Q6 de docs/CALIDAD-MOTOR-2026-12-13.md).
Al final escribe calidad.json (Q1, calidad.py) y lo pone en datos.calidad.

Usa el kit copiado en motores/reelkit/kit (sin assets/sfx ni ejemplos pesados; parchado en cmd_init y
build_audio). MCLIPS_REELKIT, si está, manda sobre la copia (carpeta con reelkit.py). Pasos: `reelkit.py init`, recorte de silencios y aceleración (detect_speech
del kit), transcript.json desde nuestra transcripción, y `reelkit.py render` (HyperFrames fijado por el kit).
Música solo si la pide la persona (`entradas.musica`, diseño 2026-12-14 parte B). npm va sin red
(npm_config_offline): si HyperFrames no está ya en este equipo, falla con un error claro en vez de descargar.
"""
from __future__ import annotations

import copy
import importlib.util
import json
import math
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from comun import color, letras, motor  # noqa: E402
from reelkit import calidad  # noqa: E402
from reelkit import ritmo, sfx  # noqa: E402
from reelkit.kit.engine import core, estilo, sonido  # noqa: E402

VELOCIDAD = 1.08
VELOCIDAD_MIN, VELOCIDAD_MAX = 0.5, 100.0  # lo que acepta el filtro atempo de ffmpeg
MARGEN_FINAL = 1.4   # segundos entre el último tiempo del spec (dm_at) y el final de la voz
VOZ_MINIMA = 1.0     # si tras el margen quedan menos segundos que estos, no hay forma de montar el reel
TIEMPOS_CAPA = ("in", "out", "count_end", "reveal", "header_pop", "at", "select_at", "note_at", "step2_at", "copy_at",
                "key3d_at")
KIT_COPIADO = Path(__file__).resolve().parent / "kit"  # copia del kit, sin sfx (P5)


def buscar_kit() -> Path:
    carpeta = os.environ.get("MCLIPS_REELKIT")
    if not carpeta and (KIT_COPIADO / "reelkit.py").is_file():
        return KIT_COPIADO
    if carpeta and (Path(carpeta) / "reelkit.py").is_file():
        return Path(carpeta)
    raise motor.ErrorMotor("falta_reelkit", "No está instalado el editor de reels (reelkit). Vuelve a ejecutar el instalador.",
                           f"MCLIPS_REELKIT={carpeta!r} sin reelkit.py")


def cargar_kit(kit: Path):
    spec = importlib.util.spec_from_file_location("reelkit_kit", kit / "reelkit.py")
    modulo = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(modulo)
    return modulo


def correr_kit(kit: Path, args: list[str], cwd: Path, codigo: str, mensaje: str) -> str:
    entorno = motor.entorno_hyperframes()
    proc = subprocess.run([sys.executable, str(kit / "reelkit.py"), *args], cwd=cwd, capture_output=True, text=True,
                          env=entorno)
    salida = (proc.stdout or "") + (proc.stderr or "")
    if proc.returncode != 0:
        raise motor.fallo_externo(codigo, mensaje, f"reelkit {args[0]} salió con {proc.returncode}: {salida.strip()[-3000:]}",
                                  salida)
    return salida


def copiar_captura(origen: Path, destino: Path) -> None:
    """La capa `window` del kit lee siempre assets/shots/<nombre>.jpg: un JPG se copia tal cual y una captura PNG o WebP
    se convierte a JPG con Pillow (ya es dependencia de los motores)."""
    if origen.suffix.lower() in (".jpg", ".jpeg"):
        shutil.copyfile(origen, destino)
        return
    try:
        from PIL import Image
        with Image.open(origen) as im:
            fondo = Image.new("RGB", im.size, (255, 255, 255))
            rgba = im.convert("RGBA")
            fondo.paste(rgba, mask=rgba.getchannel("A"))
            fondo.save(destino, "JPEG", quality=92)
    except Exception as e:  # noqa: BLE001 - cualquier fallo al leer la imagen es una captura ilegible
        raise motor.ErrorMotor("captura_ilegible", "No se pudo leer una de las capturas del estilo. Súbela de nuevo en JPG o PNG.",
                               f"{origen.name}: {e}") from e


def _mapear_tiempos(spec: dict, f) -> dict:
    """Copia del spec con `f` aplicada a cada tiempo conocido (los de la plantilla del kit); lo demás no se toca."""
    s = copy.deepcopy(spec)
    if isinstance(s.get("teaser"), dict) and "from" in s["teaser"]:
        s["teaser"]["from"] = f(s["teaser"]["from"])
    if isinstance(s.get("cta"), dict):
        for k in ("t", "box_at", "type_at", "punch_at", "dm_at"):
            if s["cta"].get(k) is not None:
                s["cta"][k] = f(s["cta"][k])
    for par in (s.get("presenter") or {}).get("cuts") or []:
        par[0] = f(par[0])
    for par in (s.get("audio") or {}).get("extra") or []:
        par[0] = f(par[0])
    for ab in ((s.get("captions") or {}).get("force_times") or {}).values():
        ab[0], ab[1] = f(ab[0]), f(ab[1])
    for esc in s.get("scenes") or []:
        esc["start"], esc["end"] = f(esc["start"]), f(esc["end"])
        for capa in esc.get("layers") or []:
            for k in TIEMPOS_CAPA:
                if capa.get(k) is not None:
                    capa[k] = f(capa[k])
            if isinstance(capa.get("badge"), dict) and capa["badge"].get("at") is not None:
                capa["badge"]["at"] = f(capa["badge"]["at"])
            for clave, pos in (("steps", 0), ("cursor", 0), ("chips", 2), ("items", 1)):
                if isinstance(capa.get(clave), list):
                    for par in capa[clave]:
                        if isinstance(par, list) and len(par) > pos:
                            par[pos] = f(par[pos])
            for linea in capa.get("lines") or []:
                if isinstance(linea, dict) and linea.get("at") is not None:
                    linea["at"] = f(linea["at"])
    return s


def cierre_al_final(spec: dict, fin_voz: float) -> dict:
    """Estilo de serie (R3-11): `cta.desde_el_final` = segundos antes del final de la voz en que empieza el cierre. Los
    demás tiempos del cierre (relativos a `t` en el spec) conservan su distancia. Sin la clave, el spec no cambia."""
    cta = spec.get("cta")
    if not isinstance(cta, dict) or cta.get("desde_el_final") is None:
        return spec
    s = copy.deepcopy(spec)
    c = s["cta"]
    nuevo_t = round(max(0.5, fin_voz - float(c.pop("desde_el_final"))), 3)
    desplazar = nuevo_t - float(c.get("t") or 0.0)
    for k in ("t", "box_at", "type_at", "punch_at", "dm_at"):
        if c.get(k) is not None:
            c[k] = round(c[k] + desplazar, 3)
    return s


def adaptar_spec(spec: dict, fin_voz: float) -> tuple[dict, float]:
    """P6: si algún tiempo del spec no cabe en la voz (la plantilla del kit está pensada para ~28 s), los encoge todos
    en la misma proporción. Devuelve (spec nuevo, factor); factor 1.0 = no hizo falta tocar nada."""
    mayor = [0.0]

    def ver(t):
        mayor[0] = max(mayor[0], t)
        return t

    # P6 (22-dic): sin cierre (cta.activo false) sus tiempos no cuentan: no hacen encoger lo demás.
    sin_cierre = isinstance(spec.get("cta"), dict) and spec["cta"].get("activo") is False
    _mapear_tiempos({k: v for k, v in spec.items() if k != "cta"} if sin_cierre else spec, ver)
    limite = fin_voz - MARGEN_FINAL
    if mayor[0] <= limite:
        return spec, 1.0
    if limite < VOZ_MINIMA:
        raise motor.ErrorMotor("clip_muy_corto", "El clip es demasiado corto para montar este estilo de reel.",
                               f"la voz dura {fin_voz:.1f} s y hacen falta al menos {VOZ_MINIMA + MARGEN_FINAL:.1f} s")
    factor = limite / mayor[0]
    nuevo = _mapear_tiempos(spec, lambda t: round(t * factor, 3))
    # Resto P1 (22-dic): el rótulo encoge con lo demás (no cuenta para el factor: «hasta» puede llegar a 60 s).
    r = nuevo.get("rotulo")
    if isinstance(r, dict):
        for k, minimo in (("desde_s", 0.0), ("hasta", 0.5)):
            v = r.get(k)
            if isinstance(v, (int, float)) and not isinstance(v, bool):
                r[k] = round(max(minimo, v * factor), 3)
    # Al encoger, el precio nuevo de la factura («AHORA: $0») apenas se leía (0,23 s con una voz de 14 s): se adelanta
    # el `reveal` para dejar tras él lo mismo que la plantilla, sin ir antes del final del contador.
    for esc_o, esc in zip(spec.get("scenes") or [], nuevo.get("scenes") or []):
        for capa_o, capa in zip(esc_o.get("layers") or [], esc.get("layers") or []):
            if capa.get("type") != "invoice" or capa.get("reveal") is None or capa_o.get("reveal") is None:
                continue
            queda = esc_o["end"] - capa_o["reveal"]
            minimo = (capa.get("count_end") or 0.0) + 0.1
            capa["reveal"] = round(max(minimo, min(capa["reveal"], esc["end"] - queda)), 3)
    return nuevo, factor


def leer_velocidad(valor: object) -> float:
    """opciones.velocidad: sin ella, la de reelkit; si viene, un número entre 0.5 y 100 (lo que admite atempo)."""
    if valor is None:
        return VELOCIDAD
    if isinstance(valor, bool) or not isinstance(valor, (int, float)) or not VELOCIDAD_MIN <= valor <= VELOCIDAD_MAX:
        raise motor.ErrorMotor("velocidad_invalida",
                               f"La velocidad del reel debe ser un número entre {VELOCIDAD_MIN} y {VELOCIDAD_MAX:g}.",
                               f"opciones.velocidad={valor!r}")
    return float(valor)


MAX_CORTES = 50
MIGAJA = 0.05  # un trozo de voz más corto que esto tras restar los cortes no se monta (ffmpeg no lo recorta bien)


def leer_cortes(valor: object, duracion: float) -> list[list[float]]:
    """opciones.cortes: [[a, b], …] en el reloj del clip, con 0 ≤ a < b ≤ duración del vídeo y como mucho 50."""
    if valor is None:
        return []

    def mal(detalle: str) -> motor.ErrorMotor:
        return motor.ErrorMotor("cortes_invalidos",
                                f"Los cortes del reel no son válidos: cada corte es [inicio, fin] en segundos del clip, "
                                f"dentro de su duración ({duracion:.1f} s), y como mucho {MAX_CORTES} cortes.",
                                f"opciones.cortes: {detalle}")

    if not isinstance(valor, list):
        raise mal(f"no es una lista: {valor!r}"[:300])
    if len(valor) > MAX_CORTES:
        raise mal(f"{len(valor)} cortes")
    cortes = []
    for i, par in enumerate(valor):
        if not isinstance(par, list) or len(par) != 2 or any(
                isinstance(x, bool) or not isinstance(x, (int, float)) or x != x for x in par):
            raise mal(f"el corte {i} no es [inicio, fin]: {par!r}"[:300])
        a, b = float(par[0]), float(par[1])
        if not 0 <= a < b or b > duracion + 0.01:
            raise mal(f"el corte {i} [{a}, {b}] no cabe en 0–{duracion:.2f} s")
        cortes.append([a, b])
    return cortes


def restar_cortes(segs: list[list[float]], cortes: list[list[float]]) -> list[list[float]]:
    """Tramos de voz menos los cortes (todo en el reloj del clip). Un tramo partido por un corte queda en dos; los
    trozos de menos de MIGAJA se tiran."""
    quedan = [[float(a), float(b)] for a, b in segs]
    for c0, c1 in sorted(cortes):
        nuevos = []
        for a, b in quedan:
            if c1 <= a or c0 >= b:
                nuevos.append([a, b])
                continue
            if c0 - a >= MIGAJA:
                nuevos.append([a, round(c0, 3)])
            if b - c1 >= MIGAJA:
                nuevos.append([round(c1, 3), b])
        quedan = nuevos
    return quedan


def dentro_de_un_corte(palabra: dict, cortes: list[list[float]]) -> bool:
    centro = (palabra["inicio"] + palabra["fin"]) / 2
    return any(a <= centro <= b for a, b in cortes)


# ------------------------------------------------------------------ mejoras (F9: Q2–Q6), sin tocar el kit

MEJORAS = ("enfasis", "muletillas", "umbral_auto", "cierre_sync", "volumen")


def leer_mejoras(valor: object) -> dict[str, bool]:
    """opciones.mejoras: {enfasis, muletillas, umbral_auto, cierre_sync, volumen}, todas true por defecto."""
    todas = {k: True for k in MEJORAS}
    if valor is None:
        return todas
    if not isinstance(valor, dict) or any(k not in MEJORAS or not isinstance(v, bool) for k, v in valor.items()):
        raise motor.ErrorMotor("opciones_invalidas",
                               "Las mejoras del reel no son válidas: cada una (" + ", ".join(MEJORAS) +
                               ") es true o false.", f"opciones.mejoras={valor!r}"[:300])
    return {**todas, **valor}


def _limpia(texto: str) -> str:
    """Como `clean` de build.py: lo que el kit compara con captions.highlight."""
    return texto.strip().strip(",.;:¿?¡!")


# Q2 · énfasis automático
VENTANA_ENFASIS, MAX_POR_VENTANA = 5.0, 2
FRECUENCIA_IDENTICO = 0.25  # modo idéntico sin look.caption.resaltado_frecuencia: una de cada cuatro palabras
NUMEROS = {"dos", "tres", "cuatro", "cinco", "seis", "siete", "ocho", "nueve", "diez", "veinte", "treinta", "cien",
           "mil", "millón", "millones", "doble", "triple", "mitad"}
DINERO = {"euros", "euro", "dólares", "dólar", "€", "$"}
GRATIS = {"gratis", "gratuito", "gratuita", "gratuitos", "gratuitas"}
FUNCION = {"porque", "cuando", "también", "entonces", "nosotros", "vosotros", "aunque", "mientras", "siempre",
           "ninguna", "ninguno", "algunos", "algunas", "estamos", "estaban", "tenemos", "habéis", "tienes"}


def enfasis_auto(spec: dict, palabras: list[dict]) -> dict:
    """Q2: si captions.highlight y captions.green vienen vacíos, los rellena con números, dinero, «gratis» y la palabra
    del cierre (dinero y «gratis» también en verde), con 1–2 resaltadas cada 5 s. El kit resalta por palabra (todas
    sus apariciones), así que una palabra entra solo si ninguna de sus apariciones pasa de 2 en 5 s. Donde no hay
    ninguna, entra la palabra más larga (≥ 7 letras) de esos 5 s.
    Modo idéntico: sin resaltado_color del reel no se resalta nada; con él, resaltado_frecuencia de las palabras."""
    cap = spec.get("captions") if isinstance(spec.get("captions"), dict) else {}
    if cap.get("highlight") or cap.get("green"):
        return spec
    objetivo, por_ventana = None, MAX_POR_VENTANA
    if spec.get("modo") == "identico":
        c = estilo.leer(spec)["caption"] or {}
        if not c.get("resaltado") or not palabras:
            return spec
        objetivo = round(c.get("frecuencia", FRECUENCIA_IDENTICO) * len(palabras))
        ventanas = max(1, math.ceil(palabras[-1]["fin"] / VENTANA_ENFASIS))
        por_ventana = max(1, math.ceil(1.5 * objetivo / ventanas))  # holgura: el habla no va pareja
    clave = str((spec.get("cta") or {}).get("keyword") or "") if isinstance(spec.get("cta"), dict) else ""
    clave = "" if clave.upper() == "PALABRA" else clave
    apariciones: dict[str, list[float]] = {}
    for w in palabras:
        apariciones.setdefault(_limpia(w["texto"]), []).append(w["inicio"])
    candidatas: list[tuple[int, float, str, bool]] = []  # (prioridad, inicio, palabra, verde)
    for i, w in enumerate(palabras):
        limpia = _limpia(w["texto"])
        baja = limpia.lower()
        siguiente = _limpia(palabras[i + 1]["texto"]).lower() if i + 1 < len(palabras) else ""
        if not limpia:
            continue
        if clave and baja == clave.lower():
            candidatas.append((0, w["inicio"], limpia, False))
        elif "€" in limpia or "$" in limpia or (any(c.isdigit() for c in limpia) and siguiente in DINERO):
            candidatas.append((1, w["inicio"], limpia, True))
        elif baja in GRATIS:
            candidatas.append((1, w["inicio"], limpia, True))
        elif any(c.isdigit() for c in limpia) or baja in NUMEROS:
            candidatas.append((2, w["inicio"], limpia, False))
    elegidas: list[str] = []
    verdes: list[str] = []
    tiempos: list[float] = []

    def cabe(palabra: str) -> bool:
        nuevos = sorted(tiempos + apariciones[palabra])
        if objetivo is not None and len(nuevos) > objetivo:
            return False
        return all(sum(1 for u in nuevos if t <= u < t + VENTANA_ENFASIS) <= por_ventana for t in nuevos)

    def elegir(palabra: str, verde: bool) -> None:
        if palabra in elegidas or not cabe(palabra):
            return
        elegidas.append(palabra)
        tiempos.extend(apariciones[palabra])
        if verde:
            verdes.append(palabra)

    for _, _, palabra, verde in sorted(candidatas):
        elegir(palabra, verde)
    if palabras:  # relleno: al menos una cada 5 s
        fin = palabras[-1]["fin"]
        t = 0.0
        while t < fin:
            if not any(t <= u < t + VENTANA_ENFASIS for u in tiempos):
                en_ventana = [_limpia(w["texto"]) for w in palabras if t <= w["inicio"] < t + VENTANA_ENFASIS]
                largas = sorted((x for x in en_ventana if len(x) >= 7 and x.lower() not in FUNCION),
                                key=lambda x: -len(x))
                for x in largas:
                    antes = len(elegidas)
                    elegir(x, False)
                    if len(elegidas) > antes:
                        break
            t += VENTANA_ENFASIS
    if objetivo:  # idéntico: hasta la frecuencia del reel, con las palabras más largas
        for x in sorted({_limpia(w["texto"]) for w in palabras}, key=lambda x: (-len(x), x)):
            if len(tiempos) >= objetivo:
                break
            if len(x) >= 4 and x.lower() not in FUNCION:
                elegir(x, False)
    if not elegidas:
        return spec
    nuevo = copy.deepcopy(spec)
    nuevo.setdefault("captions", {})
    nuevo["captions"]["highlight"] = elegidas
    nuevo["captions"]["green"] = verdes
    return nuevo


# Q3 · muletillas y huecos
MULETILLAS = {"eh", "ehh", "eeh", "em", "emm", "eem", "ehm", "mm", "mmm", "hmm", "mmh"}
CON_COMA_AL_INICIO = {"bueno", "pues", "vale"}  # «Bueno, …» al principio de una frase; «bueno» a secas, no
HUECO_MAXIMO, MARGEN_HUECO = 0.25, 0.06


def cortes_de_muletillas(palabras: list[dict]) -> list[list[float]]:
    """Q3: tramos (reloj del clip) que quitar: cada muletilla («eh», «em», «mm»…; al principio de una frase,
    «este» con coma, «…» o pausa de más de 0,3 s detrás, y «bueno,»/«pues,»/«vale,» con coma) y cada hueco de más
    de 0,25 s entre dos palabras, dejando 0,06 s de margen a cada lado."""
    cortes = []
    for i, w in enumerate(palabras):
        baja = _limpia(w["texto"]).rstrip("…").lower()
        anterior = palabras[i - 1] if i else None
        empieza_frase = anterior is None or anterior["texto"].strip()[-1:] in ".?!…" or w["inicio"] - anterior["fin"] > 0.5
        final = w["texto"].strip()[-1:]
        siguiente = palabras[i + 1] if i + 1 < len(palabras) else None
        # «Este truco…» es una palabra de verdad: «este» solo es muletilla con coma, «…» o pausa de más de 0,3 s detrás
        este_suelto = final in ",…" or (siguiente is not None and siguiente["inicio"] - w["fin"] > 0.3)
        de_inicio = empieza_frase and siguiente is not None and (
            (baja == "este" and este_suelto) or (baja in CON_COMA_AL_INICIO and final == ","))
        if baja in MULETILLAS or de_inicio:
            cortes.append([round(w["inicio"], 3), round(w["fin"], 3)])
        if anterior is not None and w["inicio"] - anterior["fin"] > HUECO_MAXIMO:
            cortes.append([round(anterior["fin"] + MARGEN_HUECO, 3), round(w["inicio"] - MARGEN_HUECO, 3)])
    return cortes


# Q4 · umbral de silencio por clip
def umbral_silencio(media_db: float) -> int:
    """noise = volumen medio − 18 dB, entre −50 y −28."""
    return int(round(min(-28.0, max(-50.0, media_db - 18.0))))


def volumen_medio(video: Path) -> float | None:
    proc = subprocess.run(["ffmpeg", "-hide_banner", "-nostats", "-i", str(video), "-vn", "-af", "volumedetect",
                           "-f", "null", "-"], capture_output=True, text=True)
    hallado = re.search(r"mean_volume:\s*(-?[\d.]+) dB", proc.stderr)
    return float(hallado.group(1)) if hallado else None


# Q5 · cierre sincronizado
COMENTA = {"comenta", "comentad", "comenten", "comentá", "coméntame", "comentame", "comentadme", "coméntanos",
           "comentanos"}
ANTES_DE_COMENTA = 0.3


def cierre_sincronizado(spec: dict, palabras: list[dict], fin_voz: float) -> dict:
    """Q5: con el estilo de serie (`cta.desde_el_final`), si se dice «comenta» en el último 40 % de la voz, el cierre
    entra 0,3 s antes de la última vez que se dice. Si no, el spec no cambia (y sigue desde_el_final, como hoy). No
    alarga el vídeo (eso pediría tocar build.py)."""
    cta = spec.get("cta")
    if not isinstance(cta, dict) or cta.get("desde_el_final") is None:
        return spec
    dichas = [w for w in palabras if _limpia(w["texto"]).lower() in COMENTA and 0.6 * fin_voz <= w["inicio"]]
    if not dichas:
        return spec
    # Todo el cierre (hasta su último tiempo) debe caber antes de MARGEN_FINAL; si no, adaptar_spec encogería todo.
    resto = max([float(cta[k]) - float(cta.get("t") or 0.0) for k in ("box_at", "type_at", "punch_at", "dm_at")
                 if cta.get(k) is not None] or [0.0])
    nuevo_t = round(min(dichas[-1]["inicio"] - ANTES_DE_COMENTA, fin_voz - MARGEN_FINAL - resto), 3)
    if nuevo_t < 0.5 * fin_voz:
        return spec
    s = copy.deepcopy(spec)
    c = s["cta"]
    c.pop("desde_el_final")
    desplazar = nuevo_t - float(c.get("t") or 0.0)
    for k in ("t", "box_at", "type_at", "punch_at", "dm_at"):
        if c.get(k) is not None:
            c[k] = round(c[k] + desplazar, 3)
    return s


# La validación de la transcripción vive en comun.motor: recortar la usa igual.
leer_palabras = motor.leer_palabras


def tiene_audio(video: Path) -> bool:
    proc = motor.correr(["ffprobe", "-v", "error", "-select_streams", "a", "-show_entries", "stream=index",
                         "-of", "csv=p=0", str(video)],
                        "video_ilegible", "No se pudo leer el vídeo. Prueba con otro archivo o expórtalo de nuevo.",
                        text=True)
    return bool(proc.stdout.strip())


# Q6: −14 LUFS y pico −1 dB. En estéreo: el render de HyperFrames sale en estéreo y una voz mono normalizada en mono
# subía 3 LU al duplicarse (−11 LUFS medido en un render real).
LOUDNORM = "loudnorm=I=-14:TP=-1:LRA=11"
NORMALIZAR = f",aformat=channel_layouts=stereo,{LOUDNORM},aresample=48000"
# D3 (20-dic): «Limpiar ruido de fondo» del estilo (spec.limpiar_audio): quita el siseo del micro del móvil. nf = suelo de
# ruido en dB; −25 es suave (no se come la voz). arnndn no: no hay modelo con licencia.
LIMPIAR = ",afftdn=nf=-25"
MEDIDAS_LOUDNORM = ("input_i", "input_tp", "input_lra", "input_thresh", "target_offset")


def limpiar_audio(spec: dict) -> bool:
    return spec.get("limpiar_audio") is True


def medir_sonoridad(ruta: Path) -> dict | None:
    """1.ª pasada de loudnorm (D3): lo que mide del audio de `ruta`. None si no hay medidas válidas (silencio: −inf);
    entonces se normaliza en una sola pasada, como antes."""
    proc = subprocess.run(["ffmpeg", "-hide_banner", "-nostats", "-i", str(ruta), "-map", "0:a:0", "-af",
                           f"aformat=channel_layouts=stereo,{LOUDNORM}:print_format=json", "-f", "null", "-"],
                          capture_output=True, text=True)
    hallado = re.search(r"\{[^{}]*\"input_i\"[^{}]*\}", proc.stderr)
    if proc.returncode != 0 or hallado is None:
        return None
    try:
        crudo = json.loads(hallado.group(0))
        medidas = {k: float(crudo[k]) for k in MEDIDAS_LOUDNORM}
    except (ValueError, KeyError, TypeError):
        return None
    return medidas if all(abs(v) != float("inf") and v == v for v in medidas.values()) else None


def normalizar_medido(medidas: dict | None) -> str:
    """2.ª pasada (D3): con las medidas, loudnorm sube o baja todo por igual (linear=true), sin bombear el volumen, y
    clava los −14 LUFS. Sin medidas, la normalización de una pasada de siempre."""
    if medidas is None:
        return NORMALIZAR
    m = medidas
    return (f",aformat=channel_layouts=stereo,{LOUDNORM}:measured_I={m['input_i']}:measured_TP={m['input_tp']}:"
            f"measured_LRA={m['input_lra']}:measured_thresh={m['input_thresh']}:offset={m['target_offset']}:"
            "linear=true,aresample=48000")


def filtro_alejar(f: float) -> str:
    """El fondo se difumina en pequeño (más rápido, y al ampliarlo queda igual de suave)."""
    ancho, alto = 2 * round(540 * f), 2 * round(960 * f)
    return (",format=yuv420p,split[cerca][fondo];[fondo]scale=270:480,gblur=sigma=10,lutyuv=y='16+(val-16)*0.5',"
            f"scale=1080:1920[detras];[cerca]scale={ancho}:{alto}[delante];"
            "[detras][delante]overlay=(W-w)/2:(H-h)/2,format=yuv420p")


def preparar_video(rk, crudo: Path, proyecto: Path, velocidad: float, ctx: motor.Contexto | None = None,
                   cortes: list[list[float]] | None = None, ruido: int | None = None, volumen: bool = False,
                   limpiar: bool = False, alejar: float | None = None) -> int:
    """Lo mismo que `reelkit prep` (cortar silencios y acelerar) pero sin volver a transcribir.

    `cortes` (reloj del clip) se restan de los tramos de voz antes de unirlos. `ruido` (Q4) es el umbral de silencio
    de este clip (sin él, el del kit, −35 dB). `volumen` (Q6) normaliza a −14 LUFS con pico −1 dB (D3: en dos pasadas, tras montar el audio). `limpiar` (D3)
    quita el ruido de fondo. `alejar` (23-dic): el vídeo a esa escala, centrado sobre él mismo difuminado y oscurecido. detect_speech mide la voz en el audio: si el audio sigue después de la última imagen, los tramos se cortan donde
    acaba la imagen (si no, el reel tendría voz sin fotogramas) y se avisa."""
    segs = rk.detect_speech(str(crudo)) if ruido is None else rk.detect_speech(str(crudo), noise=ruido)
    imagen = motor.duracion_imagen_s(crudo)
    recortados = [[a, round(min(b, imagen), 2)] for a, b in segs if a < imagen - 0.05]
    perdido = sum(b - a for a, b in segs) - sum(b - a for a, b in recortados)
    if perdido > 0.3 and ctx is not None:  # unas centésimas de audio de más al final son normales: sin aviso
        ctx.aviso(f"La voz sigue después de que acabe la imagen del clip ({imagen:.1f} s): esa parte no entra en el reel.")
    segs = restar_cortes(recortados, cortes or [])
    if not segs:
        raise motor.ErrorMotor("sin_voz", "No se encontró voz en el clip.", "detect_speech no devolvió tramos")
    (proyecto / "segments.json").write_text(json.dumps({"speed": velocidad, "segments": segs}), encoding="utf-8")
    fc, partes = [], []
    for i, (a, b) in enumerate(segs):
        fc.append(f"[0:v]trim={a}:{b},setpts=PTS-STARTPTS[v{i}];[0:a]atrim={a}:{b},asetpts=PTS-STARTPTS[a{i}]")
        partes.append(f"[v{i}][a{i}]")
    fc.append(f"{''.join(partes)}concat=n={len(segs)}:v=1:a=1[v][a]")
    with tempfile.TemporaryDirectory() as tmp:
        # 23-dic: en HDR, HyperFrames renderiza en HDR y las mezclas (subtítulos «diferencia») no actúan sobre el vídeo
        a_normal = color.filtro_a_normal(crudo, Path(tmp))
        fc.append(f"[v]setpts=PTS/{velocidad},scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,fps=30"
                  f"{',' + a_normal if a_normal else ''}{filtro_alejar(alejar) if alejar else ''}[vo];[a]atempo={velocidad}{LIMPIAR if limpiar else ''}[ao]")
        motor.correr(["ffmpeg", "-v", "error", "-y", "-i", str(crudo), "-filter_complex", ";".join(fc), "-map", "[vo]",
                      "-map", "[ao]", "-c:v", "libx264", "-crf", "16", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "192k",
                      str(proyecto / "assets" / "talk_tight.mp4")],
                     "preparacion_fallida", "No se pudo preparar el clip (cortar silencios).")
    if volumen:
        limitar_pico(proyecto / "assets" / "talk_tight.mp4")
    return len(segs)


BROLL = re.compile(r"^broll_\d{1,2}$")
EXT_BROLL = (".mp4", ".mov", ".webm", ".jpg", ".jpeg", ".png", ".webp")


def copiar_broll(entradas: dict, proyecto: Path) -> None:
    """B-roll (2026-12-14): las entradas `broll_<n>` van a assets/broll/broll_<n>.<ext>, que es lo que nombra el spec
    (`broll_clip[].archivo`). Nombres y extensiones de una lista cerrada: nada de rutas raras dentro del proyecto."""
    if not entradas:
        return
    destino = proyecto / "assets" / "broll"
    destino.mkdir(parents=True, exist_ok=True)
    for clave, origen in entradas.items():
        ext = Path(origen).suffix.lower()
        if BROLL.match(clave) and ext in EXT_BROLL:
            copiar_en_normal(Path(origen), destino / f"{clave}{ext}")


def copiar_en_normal(origen: Path, destino: Path) -> None:
    """Copia el plano; si es un vídeo HDR (un trozo de un bruto del iPhone), lo pasa a color normal, como el clip."""
    with tempfile.TemporaryDirectory() as tmp:
        a_normal = color.filtro_a_normal(origen, Path(tmp)) if origen.suffix.lower() in (".mp4", ".mov") else ""
        if not a_normal:
            shutil.copyfile(origen, destino)
            return
        motor.correr(["ffmpeg", "-v", "error", "-y", "-i", str(origen), "-an", "-vf", a_normal, "-g", "30", "-c:v",
                      "libx264", "-crf", "16", "-pix_fmt", "yuv420p", str(destino)],
                     "preparacion_fallida", "No se pudo preparar uno de los vídeos de apoyo.")


OBJ3D = re.compile(r"^obj3d_\d{1,2}$")


def copiar_objetos3d(entradas: dict, proyecto: Path) -> None:
    """Objetos 3D (motor objeto3d, 2026-12-14): `obj3d_<n>` va a assets/3d/obj3d_<n>.webm, como nombra el spec."""
    if not entradas:
        return
    destino = proyecto / "assets" / "3d"
    destino.mkdir(parents=True, exist_ok=True)
    for clave, origen in entradas.items():
        if OBJ3D.match(clave) and Path(origen).suffix.lower() == ".webm":
            shutil.copyfile(origen, destino / f"{clave}.webm")


IMAGEN = re.compile(r"^imagen_\d{1,2}$")
LADO_IMAGEN = 1600


def copiar_imagenes(entradas: dict, proyecto: Path, aviso) -> None:
    """Imágenes que pone la persona desde el chat (23-dic): `imagen_<n>` va a assets/imagenes/imagen_<n>.png, derecha (EXIF),
    como mucho a 1600 px y sin transparencia: un logo va sobre una placa clara u oscura, la que haga que se lea.
    La que no se puede leer no para el render: el reel sale sin ella."""
    if not entradas:
        return
    from PIL import Image, ImageOps, ImageStat
    destino = proyecto / "assets" / "imagenes"
    destino.mkdir(parents=True, exist_ok=True)
    for clave, origen in entradas.items():
        if not IMAGEN.match(clave):
            continue
        try:
            with Image.open(origen) as abierta:
                im = ImageOps.exif_transpose(abierta)
                im.thumbnail((LADO_IMAGEN, LADO_IMAGEN))
                im = im.convert("RGBA")
            alfa = im.getchannel("A")
            if alfa.getextrema()[0] < 250:
                claro = ImageStat.Stat(im.convert("L"), alfa.point(lambda a: 255 if a > 40 else 0)).mean[0] > 150
                margen = max(im.size) // 12
                placa = Image.new("RGB", (im.width + 2 * margen, im.height + 2 * margen), "#16181d" if claro else "#ffffff")
                placa.paste(im, (margen, margen), alfa)
                im = placa
            im.convert("RGB").save(destino / f"{clave}.png")
        except Exception:  # noqa: BLE001 - cualquier fallo al leerla es una imagen ilegible
            aviso("No se pudo leer una de las imágenes: el reel sale sin ella. Súbela de nuevo en JPG o PNG.")


def preparar_efectos(spec: dict, proyecto: Path) -> None:
    """Efectos de sonido propios (sfx.py) en assets/sfx del proyecto, solo si el spec los pide (`audio.sfx: "propios"`).
    Sin esa clave los reels siguen sin efectos (P5). Con `audio.sfx_eventos` (Fase 7 · R3), además la biblioteca CC0 de
    kit/assets/sfx (solo los sonidos cuyo sha256 coincide con su manifiesto)."""
    audio = spec.get("audio")
    propios = isinstance(audio, dict) and audio.get("sfx") == "propios"
    if not (propios or sonido.eventos(audio)):
        return
    try:
        if propios:
            sfx.generar(proyecto / "assets" / "sfx")
        if sonido.eventos(audio):
            sfx.copiar_biblioteca(proyecto / "assets" / "sfx")
    except (OSError, RuntimeError, ValueError, KeyError) as e:
        raise motor.ErrorMotor("efectos_fallidos", "No se pudieron preparar los efectos de sonido.", str(e))


MUSICA_SRC = "assets/music.m4a"
MARGEN_MUSICA = 15.0  # segundos de música de más tras la voz: el kit alarga el reel un poco tras ella (cierre, fundido)
MUSICA_POR_DEFECTO = {"bed": 0.2, "intro": 0.2, "media_start": 0}  # 20 % todo el rato (diseño 2026-12-14, parte B)
PREVIO_GOLPE_S = 0.03  # D8: el bucle empieza un poco antes del golpe, así el fundido de entrada no se come su ataque
FUNDIDO_BUCLE_S = 0.028
GOLPES = "music.beats.json"  # golpes de la música en el reloj del reel (calidad: cortes en el golpe)


def duracion_pista(origen: Path) -> float | None:
    """Lo que dura la pista según ffprobe; None si no la abre, 0 si la abre pero no le ve duración."""
    proc = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(origen)],
                          capture_output=True, text=True)
    if proc.returncode != 0:
        return None
    try:
        return float(proc.stdout.strip())
    except ValueError:
        return 0.0


def musica_suena(origen: Path) -> bool:
    """False si ffprobe abre la pista pero no le ve duración (> 0). Si ni la abre, True: ffmpeg dará `musica_fallida`."""
    d = duracion_pista(origen)
    return d is None or d > 0


def preparar_musica(ctx: motor.Contexto, spec: dict, proyecto: Path, duracion_s: float) -> dict:
    """Música de la marca. Con `entradas.musica`, la pasa a AAC en assets/music.m4a, en bucle hasta cubrir el reel desde
    `media_start` + 15 s, y el spec apunta a ella (si el spec no trae `music`, va al 20 %). Sin `entradas.musica`,
    se quita `music` del spec: nunca se usa una ruta que venga en el spec.
    D8: con pulso medido (ritmo.py), el bucle va en compases enteros desde justo antes del primer golpe (fundido de
    28 ms en la costura), `media_start` es la ventana de 4 compases más fuerte (salvo `audio.musica_desde: "inicio"`)
    y los golpes, en el reloj del reel, van a music.beats.json. Con «inicio», la pista entera sin recortar. Sin pulso, la pista entera en bucle desde 0."""
    if "musica" not in ctx.entrada["entradas"]:
        if "music" not in spec:
            return spec
        s = copy.deepcopy(spec)
        del s["music"]
        return s
    origen = ctx.ruta_entrada("musica")
    if not musica_suena(origen):  # con duración 0, `-stream_loop -1` deja a ffmpeg en bucle para siempre
        ctx.aviso("La pista de música está vacía (no dura nada): el reel sale sin música. Sube otra pista.")
        s = copy.deepcopy(spec)
        s.pop("music", None)
        return s
    s = copy.deepcopy(spec)
    previa = s.get("music") if isinstance(s.get("music"), dict) else MUSICA_POR_DEFECTO
    s["music"] = {**previa, "src": MUSICA_SRC}
    s["music"].pop("pulso", None)  # el pulso se mide aquí, nunca se toma del spec
    destino = proyecto / MUSICA_SRC
    destino.parent.mkdir(parents=True, exist_ok=True)
    medido, vuelta = medir_ritmo(origen), duracion_pista(origen) or 0.0
    bpm, fase = medido.get("bpm"), medido.get("fase")
    inicio = max(0.0, fase - PREVIO_GOLPE_S) if bpm else 0.0
    compases = int((vuelta - inicio) // (240 / bpm)) if bpm else 0
    pulso = {"bpm": bpm, "fase": fase, "vuelta_s": round(vuelta, 3)} if bpm else None
    fuente, media = origen, None
    desde_inicio = estilo.musica_desde(s) == "inicio"
    if bpm and desde_inicio:  # «el principio»: la pista entera, sin recortar nada antes del primer golpe
        media = 0.0
        s["music"]["media_start"] = media
    elif compases >= 1:
        largo = compases * 240 / bpm
        fuente = proyecto / "assets" / "music.bucle.wav"
        motor.correr(["ffmpeg", "-v", "error", "-y", "-ss", f"{inicio:.4f}", "-t", f"{largo:.4f}", "-i", str(origen),
                      "-map", "0:a:0", "-vn", "-af", f"afade=t=in:d={FUNDIDO_BUCLE_S},"
                      f"afade=t=out:st={largo - FUNDIDO_BUCLE_S:.4f}:d={FUNDIDO_BUCLE_S}", "-c:a", "pcm_s16le",
                      str(fuente)],
                     "musica_fallida", "No se pudo preparar la música del reel. Sube la pista de nuevo en MP3, M4A o WAV.")
        media = _ventana_fuerte(origen, bpm, fase) - inicio
        s["music"]["media_start"] = round(media, 3)
        pulso = {"bpm": bpm, "fase": round(fase - inicio, 3), "vuelta_s": round(largo, 3)}
    try:
        motor.correr(["ffmpeg", "-v", "error", "-y", "-stream_loop", "-1", "-i", str(fuente), "-map", "0:a:0", "-vn",
                      "-t", f"{(media or 0) + duracion_s + MARGEN_MUSICA:.3f}", "-c:a", "aac", "-b:a", "192k",
                      str(destino)],
                     "musica_fallida", "No se pudo preparar la música del reel. Sube la pista de nuevo en MP3, M4A o WAV.")
    finally:
        if fuente != origen:
            Path(fuente).unlink(missing_ok=True)
    if media is not None:
        # golpes de una vuelta del bucle, repetidos en cada vuelta y pasados al reloj del reel
        paso, v, hasta = 60 / bpm, pulso["vuelta_s"], duracion_s + MARGEN_MUSICA
        una = [pulso["fase"] + j * paso for j in range(int((v - pulso["fase"]) / paso) + 1) if pulso["fase"] + j * paso < v]
        golpes = [round(k * v + g - media, 3) for k in range(int((media + hasta) / v) + 1) for g in una
                  if 0 <= k * v + g - media <= hasta]
        (proyecto / GOLPES).write_text(json.dumps({"bpm": bpm, "golpes": golpes}), encoding="utf-8")
    if isinstance(s.get("ritmo"), dict) and s["ritmo"].get("cortes_al_ritmo") is True:
        if pulso:
            s["music"]["pulso"] = pulso
        else:
            ctx.aviso("No se pudo medir el ritmo de la música: los cortes van donde siempre, sin seguir el pulso.")
    return s


def _ventana_fuerte(pista: Path, bpm: float, fase: float) -> float:
    """La ventana de 4 compases más fuerte; si no se puede leer, el primer golpe."""
    try:
        return ritmo.ventana_fuerte(str(pista), bpm, fase)
    except (OSError, RuntimeError, ValueError):
        return fase


def medir_ritmo(pista: Path) -> dict:
    """Fase 7 · R3: bpm y fase de la pista de la marca (ritmo.py); {} si no se puede medir o no tiene pulso claro."""
    try:
        medido = ritmo.medir(str(pista))
    except (OSError, RuntimeError, ValueError):
        return {}
    return medido if medido.get("bpm") else {}


def limitar_pico(reel: Path) -> None:
    """Fase 7 · R3: con `sfx_eventos` los sonidos se suman a la voz y la música en el render; el audio del reel se pasa
    otra vez por loudnorm (−14 LUFS y pico verdadero −1 dBTP, Q6) para que nada sature. La imagen se copia tal cual.
    D3: en dos pasadas (medir y aplicar); también normaliza la voz en preparar_video."""
    filtro = normalizar_medido(medir_sonoridad(reel)).lstrip(",")
    tmp = reel.with_name(reel.stem + ".limitado.mp4")
    motor.correr(["ffmpeg", "-v", "error", "-y", "-i", str(reel), "-map", "0:v:0", "-map", "0:a:0", "-c:v", "copy",
                  "-af", filtro, "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", str(tmp)],
                 "render_fallido", "No se pudo ajustar el volumen del reel.")
    os.replace(tmp, reel)


EXT_LOGO = {".png", ".jpg", ".jpeg", ".webp"}


CONFIANZA_CARA = 0.8


def caja_de_caras(detecciones: list, ancho: int, alto: int) -> list[int] | None:
    """Unión de la cara más grande de cada fotograma (x, y, w, h, confianza de FaceFinder) en píxeles; sin caras, None."""
    # Con confianza < 0,8 YuNet también marca manos (prueba real 19-dic: 0,67, más grande que la cara).
    seguras = [[f for f in caras if f[4] >= CONFIANZA_CARA] for caras in detecciones]
    grandes = [max(caras, key=lambda f: f[2] * f[3]) for caras in seguras if caras]
    if not grandes:
        return None
    return [round(min(f[0] for f in grandes) * ancho), round(min(f[1] for f in grandes) * alto),
            round(max(f[0] + f[2] for f in grandes) * ancho), round(max((f[1] + f[3]) for f in grandes) * alto)]


def cara_del_cierre(spec: dict, video: Path, fin: float) -> dict:
    """Diseño 2026-12-19-cierre-sin-tapar-la-cara: dónde está la cara durante el cierre (3 fotogramas entre `cta.t` y `fin`,
    reloj del original) en `cta.cara`, para que el kit no ponga encima el logo ni el texto. Sin detector, sin cara, con un
    vídeo que no es 1080×1920 o si algo falla, el spec sale sin `cta.cara`."""
    cta = spec.get("cta")
    if not isinstance(cta, dict):
        return spec
    # La cara de un spec anterior (la app puede volver a mandarlo) no vale: se mide otra vez o no hay.
    cta = {k: v for k, v in cta.items() if k != "cara"}
    spec = {**spec, "cta": cta}
    if not isinstance(cta.get("t"), (int, float)) or fin <= cta["t"]:
        return spec
    try:
        import cv2  # noqa: PLC0415
        from recortar.ejecutar import buscar_yunet  # noqa: PLC0415
        from recortar.reencuadre import FaceFinder  # noqa: PLC0415

        modelo = buscar_yunet()
        if modelo is None:
            return spec
        detector, cap, detecciones = FaceFinder(modelo), cv2.VideoCapture(str(video)), []
        try:
            for k in (1, 2, 3):
                cap.set(cv2.CAP_PROP_POS_MSEC, (cta["t"] + (fin - cta["t"]) * k / 4) * 1000)
                ok, cuadro = cap.read()
                if not ok or cuadro.shape[:2] != (1920, 1080):
                    return spec
                detecciones.append(detector.detect(cuadro))
        finally:
            cap.release()
        caja = caja_de_caras(detecciones, 1080, 1920)
    except Exception:  # noqa: BLE001 - sin cara el cierre va donde siempre
        return spec
    return {**spec, "cta": {**cta, "cara": caja}} if caja else spec


def preparar_logo(ctx: motor.Contexto, spec: dict, proyecto: Path) -> dict:
    """Logo de la marca en el cierre (diseño 2026-12-14-logo-en-el-cierre). Con `entradas.logo` (la app lo lee de Mi marca
    al encolar), lo copia a assets/brand/logo.<ext> y pone `brand.logo`. Sin la entrada (o con otra extensión), quita
    `brand.logo`: nunca se usa una ruta que venga en el spec."""
    s = copy.deepcopy(spec)
    marca = s.get("brand") if isinstance(s.get("brand"), dict) else None
    if marca is not None:
        marca.pop("logo", None)
    cierre = s.get("cta")
    if "logo" not in ctx.entrada["entradas"] or (isinstance(cierre, dict) and cierre.get("logo") is False):  # false: lo quitó el chat
        return s
    origen = ctx.ruta_entrada("logo")
    ext = origen.suffix.lower()
    if ext not in EXT_LOGO:
        ctx.aviso("El logo de la marca no es PNG, JPEG ni WebP: el reel sale sin logo.")
        return s
    destino = proyecto / "assets" / "brand" / f"logo{ext}"
    destino.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(origen, destino)
    s["brand"] = {**(marca or {}), "logo": f"assets/brand/logo{ext}"}
    return s


def preparar_letras(spec: dict, proyecto: Path) -> None:
    """Regla 2 (18-dic, «copia las letras al repo»): HyperFrames no pide a Google Fonts una familia con @font-face en la
    página. Copia de comun/letras los woff2 de cada familia que usa el reel (Inter, JetBrains Mono y la letra de la marca o del estilo) y
    deja su @font-face en assets/fonts/letras.css, que el kit mete en la página. Los pesos son los que hay en el repo
    (peso_cercano); sin negrita sintética, el 900 de la página sale en el peso real (Oswald 700, League Gothic 400)."""
    usos = {"Inter": {400, 700, 900}, "JetBrains Mono": {400, 700}}  # la mono: escenas signup y terminal (y el fondo)
    E = estilo.leer(spec)
    if letra := E["font"]:
        usos.setdefault(letra, set()).update({700, 900})  # 900 de serie, 700 si look.caption.weight lo pide
    c = E["caption"] or {}
    pesos = {c[k] for k in ("weight", "weight_clave") if c.get(k)}  # P8: 400–900
    if pesos:
        usos.setdefault(E["font"] or "Inter", set()).update(pesos)
    if (titular := E["titular"]) and titular != E["font"]:  # P8: look.font_titulo (rótulo, gancho y cierre a 900)
        usos.setdefault(titular, set()).update({700, 900} | pesos)
    if E["trazo"] == "mano":  # D6: gráficos y gancho «a mano»
        usos["Caveat"] = {700}
    usos = {f: {letras.peso_cercano(f, p) for p in pesos} for f, pesos in usos.items()}
    fuentes = proyecto / "assets" / "fonts"
    for archivo in letras.archivos(usos):
        destino = fuentes / archivo.relative_to(letras.CARPETA)
        destino.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(archivo, destino)
    css = letras.font_face_css(usos, lambda a: "assets/fonts/" + a.relative_to(letras.CARPETA).as_posix())
    (fuentes / "letras.css").write_text(css + "\n      * { font-synthesis-weight:none; }", encoding="utf-8")


def receta_del_reel(spec: dict, palabras: list[dict], fin_voz: float, mejoras: dict[str, bool]) -> tuple[dict, float]:
    """El spec que se construye, con las palabras que suenan: cierre a «comenta» (Q5), énfasis (Q2), cierre al final y
    tiempos a la voz. Lo usa trabajo() y la prueba de punta a punta P1–P8 (auditoría T3), para que sea el mismo camino."""
    if mejoras["cierre_sync"]:  # Q5
        spec = cierre_sincronizado(spec, palabras, fin_voz)
    if mejoras["enfasis"]:  # Q2
        spec = enfasis_auto(spec, palabras)
    return adaptar_spec(cierre_al_final(spec, fin_voz), fin_voz)


def trabajo(ctx: motor.Contexto) -> None:
    video = ctx.ruta_entrada("video")
    ruta_tr = ctx.ruta_entrada("transcripcion")
    ruta_spec = ctx.ruta_entrada("spec")
    try:
        spec = json.loads(ruta_spec.read_text(encoding="utf-8"))
        if not isinstance(spec, dict):
            raise ValueError("el spec no es un objeto")
    except (OSError, ValueError) as e:
        raise motor.ErrorMotor("spec_invalido", "La receta del reel (spec.json) está dañada.", str(e))
    try:
        transcripcion = json.loads(ruta_tr.read_text(encoding="utf-8"))
    except (OSError, ValueError) as e:
        raise motor.ErrorMotor("transcripcion_invalida", "La transcripción no se puede leer.", str(e))
    palabras = leer_palabras(transcripcion)
    velocidad = leer_velocidad(ctx.opciones.get("velocidad"))
    mejoras = leer_mejoras(ctx.opciones.get("mejoras"))
    kit = buscar_kit()
    motor.exigir_programa("ffmpeg")
    if not tiene_audio(video):
        raise motor.ErrorMotor("sin_audio", "El clip no tiene sonido: hace falta la voz para montar el reel.",
                               "ffprobe no encontró pistas de audio")
    cortes = leer_cortes(ctx.opciones.get("cortes"), motor.duracion_s(video))
    if mejoras["muletillas"]:  # Q3: se restan igual que los cortes de la persona
        cortes = cortes + cortes_de_muletillas(palabras)
    palabras = [p for p in palabras if not dentro_de_un_corte(p, cortes)]
    ruido = None
    if mejoras["umbral_auto"]:  # Q4
        media = volumen_medio(video)
        ruido = umbral_silencio(media) if media is not None else None
    rk = cargar_kit(kit)

    proyecto = ctx.salida / "proyecto"
    inicio = time.monotonic()
    ctx.progreso(0.05, "creando el proyecto")
    if not (proyecto / "index.html").exists():
        correr_kit(kit, ["init", str(proyecto)], ctx.salida, "reelkit_fallido", "No se pudo crear el proyecto del reel.")
    (proyecto / "assets" / "shots").mkdir(parents=True, exist_ok=True)
    for clave in ctx.entrada["entradas"]:
        if clave.startswith("captura_"):
            nombre = clave[len("captura_"):]
            if not re.fullmatch(r"[A-Za-z0-9_-]{1,64}", nombre):  # acaba en una ruta: nunca fuera de assets/shots
                raise motor.ErrorMotor("entrada_invalida", "Una de las capturas del estilo tiene un nombre no válido.",
                                       f"entradas.{clave}: solo letras, números, _ y -")
            copiar_captura(ctx.ruta_entrada(clave), proyecto / "assets" / "shots" / f"{nombre}.jpg")
    copiar_broll({c: ctx.ruta_entrada(c) for c in ctx.entrada["entradas"] if c.startswith("broll_")}, proyecto)
    copiar_objetos3d({c: ctx.ruta_entrada(c) for c in ctx.entrada["entradas"] if c.startswith("obj3d_")}, proyecto)
    copiar_imagenes({c: ctx.ruta_entrada(c) for c in ctx.entrada["entradas"] if c.startswith("imagen_")}, proyecto, ctx.aviso)
    transcript = {"words": [{"text": p["texto"], "start": p["inicio"], "end": p["fin"]} for p in palabras]}
    (proyecto / "transcript.json").write_text(json.dumps(transcript, ensure_ascii=False), encoding="utf-8")

    ctx.progreso(0.15, "cortando silencios")
    segmentos = preparar_video(rk, video, proyecto, velocidad, ctx, cortes, ruido, mejoras["volumen"],
                               limpiar_audio(spec), core.alejar(spec))
    tramos = json.loads((proyecto / "segments.json").read_text(encoding="utf-8"))["segments"]
    fin_voz = tramos[-1][1]
    # Solo las palabras que suenan en el reel: una que cae en el silencio entre tramos (no en un corte) salía igual como
    # subtítulo con el audio cortado (prueba real del 14-dic: «Ok,» al principio). La misma regla que la calidad.
    montadas = calidad.palabras_montadas(transcript["words"], tramos)
    if montadas and len(montadas) < len(transcript["words"]):
        suenan = {(w["start"], w["end"], w["text"]) for w in montadas}
        palabras = [p for p in palabras if (p["inicio"], p["fin"], p["texto"]) in suenan]
        (proyecto / "transcript.json").write_text(json.dumps({"words": montadas}, ensure_ascii=False), encoding="utf-8")
    spec, factor = receta_del_reel(spec, palabras, fin_voz, mejoras)
    if factor < 1.0:
        ctx.aviso(f"La voz dura {fin_voz:.1f} s: se ajustaron los tiempos de la receta del reel (x{factor:.2f}).")
    spec = preparar_musica(ctx, spec, proyecto, sum(b - a for a, b in tramos) / velocidad)
    if spec.get("formato") == "texto_musica" and "music" not in spec:  # P5 (22-dic): build deja la voz si no hay pista
        ctx.aviso("Este estilo es de texto y música, pero no hay pista de música: el reel sale con la voz. "
                  "Sube una pista en Mi marca o elígela en la ficha del estilo.")
    spec = preparar_logo(ctx, spec, proyecto)
    spec = cara_del_cierre(spec, video, fin_voz)
    (proyecto / "spec.json").write_text(json.dumps(spec, ensure_ascii=False), encoding="utf-8")
    preparar_efectos(spec, proyecto)
    preparar_letras(spec, proyecto)
    ctx.medir("preparar", inicio)

    inicio = time.monotonic()
    ctx.progreso(0.3, "renderizando el reel")
    salida_kit = correr_kit(kit, ["render", "reel"], proyecto, "render_fallido", "No se pudo renderizar el reel.")
    ctx.medir("render", inicio)
    reel = proyecto / "renders" / "reel.mp4"
    if not reel.is_file():
        raise motor.ErrorMotor("render_fallido", "No se pudo renderizar el reel.", salida_kit[-3000:])
    if sonido.eventos(spec.get("audio")):
        limitar_pico(reel)
    destino = ctx.salida / "reel.mp4"
    os.replace(reel, destino)  # M5-1: moverlo, no copiarlo (el reel quedaba dos veces)
    ctx.anadir_archivo(destino, "video")
    for linea in salida_kit.splitlines():
        if linea.startswith("AVISO:"):
            ctx.aviso(linea[len("AVISO:"):].strip())
    version = re.search(r"hyperframes@([\d.]+)", " ".join(getattr(rk, "HF", [])))
    ctx.datos.update({"duracion_s": motor.duracion_s(destino), "segmentos_voz": segmentos, "velocidad": velocidad,
                      "hyperframes": version.group(1) if version else ""})
    # Q1: control de calidad. Avisa, no bloquea (calidad.calcular no lanza).
    ctx.progreso(0.95, "revisando la calidad")
    informe = calidad.calcular(destino, proyecto)
    ruta_calidad = ctx.salida / "calidad.json"
    ruta_calidad.write_text(json.dumps(informe, ensure_ascii=False, indent=1), encoding="utf-8")
    ctx.anadir_archivo(ruta_calidad, "json")
    ctx.datos["calidad"] = informe
    if not os.environ.get("MCLIPS_REELKIT_CONSERVAR"):  # para depurar un render se pueden conservar los intermedios
        borrar_intermedios(proyecto)


# La app solo lee estos tres de proyecto/ (cambiar-edicion.ts, versiones-opciones.ts); el resto pesa cientos de MB por reel.
CONSERVAR = {"spec.json", "segments.json", "transcript.json"}


def borrar_intermedios(proyecto: Path) -> None:
    for hijo in proyecto.iterdir():
        if hijo.name in CONSERVAR:
            continue
        if hijo.is_dir() and not hijo.is_symlink():
            shutil.rmtree(hijo, ignore_errors=True)
        else:
            hijo.unlink(missing_ok=True)


if __name__ == "__main__":
    sys.exit(motor.ejecutar("reelkit", trabajo))
