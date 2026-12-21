"""Motor recortar: vídeo largo + transcripción -> clips puntuados en 9:16 (1080x1920).

    python3 motores/recortar/ejecutar.py --entrada <carpeta>/entrada.json

entradas.video y entradas.transcripcion (la que escribe el motor transcribir).
opciones: max_clips (1 a 20; por defecto según la duración: 5 por debajo de 12 min, al menos 10 desde 20 min, hasta 20), min_s (15) y max_s (60), Q8.

Los tramos empiezan y terminan en límite de frase y se puntúan con reglas medibles (puntuacion.py).
Nitidez: si el recorte 9:16 mide menos de 1080 de ancho (un horizontal 1080p da 608 px) se le pasa cas=0.4 tras ampliarlo.
HDR: si el bruto es HLG o PQ (iPhone) se avisa de que los colores pueden verse lavados; el corte sigue igual.
Encuadre: si está el detector de caras YuNet (OpenCV Zoo, face_detection_yunet_2026may.onnx, o el 2023mar) la cámara
sigue la cara (reencuadre.py); si no está, o falla, el encuadre es el CENTRO del plano y se avisa.
El modelo se busca en: MCLIPS_YUNET_MODELO (ruta completa), $MCLIPS_DATOS/modelos/ o <repo>/datos/modelos/.
datos.clips: [{id, inicio, fin, puntuacion, gancho, tipo_gancho, partes, archivo, encuadre}].

opciones.tramo = {"inicio": s, "fin": s} (segundos del bruto; F10, ampliar un clip ±10 s): no se puntúa ni se buscan
candidatos; se corta EXACTAMENTE ese tramo con el mismo encuadre de cara. Debe ser 0 <= inicio < fin <= duración de la
imagen + 0,01 y durar de 8 a 90 s (si no, tramo_invalido). Con tramo, max_clips, min_s y max_s se ignoran (ni se validan).
datos.clips = [{id: "T1", inicio, fin, puntuacion: null, gancho: null, tipo_gancho: null, partes: [], archivo, encuadre}].
"""
from __future__ import annotations

import json
import math
import os
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from comun import motor  # noqa: E402
from recortar import puntuacion as p  # noqa: E402

# Primero se quita lo que sobra a los lados (vídeo horizontal) y luego se llena el 9:16 recortando, sin deformar:
# un vídeo más estrecho que 9:16 (p. ej. un iPhone de 1170x2532) pierde un poco arriba y abajo en vez de estirarse.
FILTRO = "crop='min(iw,ih*9/16)':ih,scale=1080:1920:flags=lanczos:force_original_aspect_ratio=increase,crop=1080:1920,setsar=1"
# D2 (20-dic): nitidez suave (Contrast Adaptive Sharpen) cuando el recorte mide menos de 1080 de ancho y se amplía.
NITIDEZ = ",cas=0.4"
# Transferencias HDR: HLG (iPhone) y PQ. Este ffmpeg no trae zscale para pasarlas bien a SDR, así que solo se avisa.
HDR = {"arib-std-b67", "smpte2084"}
RAIZ_REPO = Path(__file__).resolve().parents[2]
MARGEN_FINAL_S = 0.25  # una palabra puede acabar un poco después de la última imagen (Whisper redondea)


def buscar_yunet() -> Path | None:
    from recortar.reencuadre import YUNET, YUNET_ANTERIOR  # noqa: PLC0415
    directo = os.environ.get("MCLIPS_YUNET_MODELO")
    if directo:
        return Path(directo) if Path(directo).is_file() else None
    datos = Path(os.environ["MCLIPS_DATOS"]) if os.environ.get("MCLIPS_DATOS") else RAIZ_REPO / "datos"
    return next((r for r in (datos / "modelos" / YUNET, datos / "modelos" / YUNET_ANTERIOR) if r.is_file()), None)


def preparar_detector(ctx: motor.Contexto):
    """Detector de caras o None (con aviso) si falta el modelo u OpenCV."""
    modelo = buscar_yunet()
    if modelo is None:
        ctx.aviso("No está el detector de caras: el encuadre vertical es el centro del plano. "
                  "Revisa que quien habla quede dentro.")
        return None
    try:
        from recortar.reencuadre import FaceFinder  # noqa: PLC0415
        return FaceFinder(modelo)
    except Exception as e:  # noqa: BLE001 - sin detector se sigue con el centro
        ctx.aviso("El detector de caras no se pudo cargar: el encuadre vertical es el centro del plano. "
                  f"({type(e).__name__})")
        return None


def tamano(video: Path) -> tuple[int, int]:
    """Ancho y alto tal como se ve (primera pista de vídeo): con un giro de 90° en los metadatos (móviles)
    ffmpeg ya entrega la imagen girada, así que el 9:16 y la cara se calculan sobre esas medidas."""
    proc = motor.correr(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries",
                         "stream=width,height:stream_side_data=rotation", "-of", "json", str(video)],
                        "video_ilegible", "No se pudo leer el vídeo.", text=True)
    try:
        pista = json.loads(proc.stdout)["streams"][0]
        ancho, alto = int(pista["width"]), int(pista["height"])
        giro = next((d["rotation"] for d in pista.get("side_data_list", []) if "rotation" in d), 0)
    except (ValueError, KeyError, IndexError, TypeError) as e:
        raise motor.ErrorMotor("video_ilegible", "No se pudo leer el vídeo.", str(e))
    return (alto, ancho) if abs(int(giro)) % 180 == 90 else (ancho, alto)


def con_nitidez(filtro: str, ancho: int, alto: int) -> str:
    """El filtro con nitidez suave si el recorte 9:16 del bruto (el mismo ancho que crop_size) mide menos de 1080."""
    return filtro + NITIDEZ if min(ancho, alto * 9 / 16) < 1080 else filtro


def es_hdr(video: Path) -> bool:
    """True si la primera pista de vídeo es HDR (HLG o PQ). Si no se puede leer, False: el corte sigue igual."""
    proc = motor.correr(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=color_transfer",
                         "-of", "csv=p=0", str(video)], "video_ilegible", "No se pudo leer el vídeo.", text=True)
    return proc.stdout.strip().split(",")[0] in HDR


def avisar_si_hdr(ctx: motor.Contexto, video: Path) -> None:
    if es_hdr(video):
        ctx.aviso("Este vídeo es HDR (iPhone): los colores de los clips pueden verse lavados. "
                  "Para que salgan bien, grábalo o expórtalo en SDR (en el iPhone: Ajustes → Cámara → "
                  "Grabar vídeo → Vídeo HDR desactivado).")


def filtro_con_cara(video: Path, ini: float, fin: float, ancho: int, alto: int, detector, tramos) -> tuple[str, str]:
    from recortar import reencuadre as r  # noqa: PLC0415
    analisis = r.analyze_window(video, ini, fin, ancho, alto, detector, tramos)
    if analisis["mode"] != "face":
        return FILTRO, "centrado"
    cw, ch = r.crop_size(ancho, alto)
    x = r.crop_x_expression(analisis["keyframes"], ini, ancho, cw)
    return (f"crop=w={cw}:h={ch}:x='{x}':y={(alto - ch) // 2},scale=1080:1920:flags=lanczos,setsar=1",
            "cara")


MAX_CLIPS = 20
TRAMO_MIN_S, TRAMO_MAX_S = 8.0, 90.0
HOLGURA_TRAMO_S = 0.01


def leer_tramo(valor: object) -> tuple[float, float]:
    """(inicio, fin) de opciones.tramo si es {inicio, fin} con números finitos, inicio >= 0 y de 8 a 90 s."""
    def numero(v: object) -> bool:
        return isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v)

    if not (isinstance(valor, dict) and set(valor) == {"inicio", "fin"}
            and numero(valor["inicio"]) and numero(valor["fin"])):
        raise motor.ErrorMotor("tramo_invalido", "El tramo no es válido: debe ser {inicio, fin} en segundos.",
                               f"tramo={valor!r}"[:300])
    inicio, fin = float(valor["inicio"]), float(valor["fin"])
    if inicio < 0 or fin <= inicio:
        raise motor.ErrorMotor("tramo_invalido", "El tramo no es válido: el inicio debe ser 0 o más y menor que el fin.",
                               f"inicio={inicio} fin={fin}")
    if not TRAMO_MIN_S <= fin - inicio <= TRAMO_MAX_S:
        raise motor.ErrorMotor("tramo_invalido", f"El tramo dura {fin - inicio:.1f} s: debe durar de "
                               f"{TRAMO_MIN_S:g} a {TRAMO_MAX_S:g} s.", f"inicio={inicio} fin={fin}")
    return inicio, fin


def leer_opciones(opciones: dict) -> tuple[float, float, int | None]:
    """(min_s, max_s, max_clips) validados: segundos > 0 con min_s <= max_s y max_clips entero de 1 a 20 (o nada)."""
    def numero(v: object) -> bool:
        return isinstance(v, (int, float)) and not isinstance(v, bool) and v > 0

    minimo, maximo = opciones.get("min_s", p.CLIP_MIN_S), opciones.get("max_s", p.CLIP_MAX_S)
    if not (numero(minimo) and numero(maximo) and minimo <= maximo):
        raise motor.ErrorMotor("opciones_invalidas", "La duración de los clips no es válida: "
                               "min_s y max_s deben ser segundos, con min_s menor o igual que max_s.",
                               f"min_s={minimo!r} max_s={maximo!r}"[:300])
    max_clips = opciones.get("max_clips")
    if max_clips is not None and not (isinstance(max_clips, int) and not isinstance(max_clips, bool)
                                      and 1 <= max_clips <= MAX_CLIPS):
        raise motor.ErrorMotor("opciones_invalidas", f"«max_clips» debe ser un número entero de 1 a {MAX_CLIPS}.",
                               f"max_clips={max_clips!r}"[:300])
    return float(minimo), float(maximo), max_clips


def leer_ganchos_medidos(opciones: dict) -> dict[str, float]:
    """Tanda 3 §15: opciones.ganchos_medidos = {mejores: [texto…], peores: [texto…]} (hasta 10 cada una) -> notas por tipo."""
    dados = opciones.get("ganchos_medidos")
    if dados is None:
        return {}
    ok = isinstance(dados, dict) and all(
        isinstance(dados.get(k, []), list) and len(dados.get(k, [])) <= 10 and all(isinstance(g, str) for g in dados.get(k, []))
        for k in ("mejores", "peores"))
    if not ok:
        raise motor.ErrorMotor("opciones_invalidas", "«ganchos_medidos» debe ser {mejores: [textos], peores: [textos]}, "
                               "hasta 10 cada una.", f"ganchos_medidos={dados!r}"[:300])
    return p.notas_por_tipo(dados)


def cortar(ctx: motor.Contexto, video: Path, ini: float, fin: float, destino: Path, detector, medidas, tramos,
           progreso: float, cual: str) -> str:
    """Corta [ini, fin] del vídeo en 9:16 (cara si hay detector; si no, o si falla, el centro). Devuelve el encuadre."""
    filtro, encuadre = FILTRO, "centrado"
    if detector is not None:
        ctx.progreso(progreso, f"buscando la cara del {cual}")
        try:
            filtro, encuadre = filtro_con_cara(video, ini, fin, *medidas, detector, tramos)
        except Exception as e:  # noqa: BLE001 - si falla la cara, este clip va al centro (FR-019)
            filtro, encuadre = FILTRO, "centrado"
            ctx.aviso(f"No se pudo seguir la cara en el {cual}: su encuadre vertical es el centro del plano. "
                      f"({type(e).__name__})")
    filtro = con_nitidez(filtro, *medidas)
    motor.correr(["ffmpeg", "-v", "error", "-y", "-ss", str(ini), "-to", str(fin), "-i", str(video), "-vf", filtro,
                  "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p", "-c:a", "aac",
                  "-movflags", "+faststart", str(destino)],
                 "corte_fallido", "No se pudo cortar uno de los clips.")
    return encuadre


def preparar_cara(ctx: motor.Contexto, video: Path, palabras: list[dict]):
    """(detector, (ancho, alto), tramos de voz) o (None, (ancho, alto), None) sin detector: las medidas hacen falta
    siempre para saber si el recorte se amplía (con_nitidez)."""
    detector = preparar_detector(ctx)
    if detector is None:
        return None, tamano(video), None
    from recortar import reencuadre as r  # noqa: PLC0415
    return detector, tamano(video), r.speech_spans(palabras)


def trabajo_tramo(ctx: motor.Contexto, video: Path, palabras: list[dict]) -> None:
    """opciones.tramo: un solo clip con exactamente ese tramo del bruto, sin puntuar."""
    inicio, fin = leer_tramo(ctx.opciones["tramo"])
    duracion = motor.duracion_imagen_s(video)
    if fin > duracion + HOLGURA_TRAMO_S:
        raise motor.ErrorMotor("tramo_invalido", f"El tramo acaba en {fin:.1f} s, pero el vídeo solo dura "
                               f"{duracion:.1f} s.", f"inicio={inicio} fin={fin} duracion={duracion}")
    motor.exigir_programa("ffmpeg")
    detector, medidas, tramos = preparar_cara(ctx, video, palabras)
    avisar_si_hdr(ctx, video)
    destino = ctx.salida / "clip_1.mp4"
    empieza = time.monotonic()
    ctx.progreso(0.1, "cortando el tramo")
    encuadre = cortar(ctx, video, inicio, min(fin, duracion), destino, detector, medidas, tramos, 0.1, "tramo")
    ctx.medir("clip_1", empieza)
    ctx.anadir_archivo(destino, "video")
    ctx.datos.update({"duracion_s": duracion, "clips": [{
        "id": "T1", "inicio": inicio, "fin": fin, "puntuacion": None, "gancho": None, "tipo_gancho": None,
        "partes": [], "archivo": ctx.archivos[-1]["ruta"], "encuadre": encuadre}]})


def trabajo(ctx: motor.Contexto) -> None:
    video = ctx.ruta_entrada("video")
    ruta_tr = ctx.ruta_entrada("transcripcion")
    try:
        transcripcion = json.loads(ruta_tr.read_text(encoding="utf-8"))
    except (OSError, ValueError) as e:
        raise motor.ErrorMotor("transcripcion_invalida", "La transcripción no se puede leer.", str(e))
    palabras = motor.leer_palabras(transcripcion)
    if "tramo" in ctx.opciones:
        trabajo_tramo(ctx, video, palabras)
        return
    minimo, maximo, max_clips = leer_opciones(ctx.opciones)
    notas = leer_ganchos_medidos(ctx.opciones)
    # Los clips se cortan donde hay imagen: si el audio (y con él la transcripción) sigue después de que acabe la
    # pista de vídeo, esas palabras no sirven para un clip (saldría sin fotogramas).
    duracion = motor.duracion_imagen_s(video)
    dentro = [w for w in palabras if w["fin"] <= duracion + MARGEN_FINAL_S]
    if len(dentro) < len(palabras):
        ctx.aviso(f"La transcripción sigue después de que acabe la imagen del vídeo ({duracion:.1f} s): "
                  "esa parte no se usa para los clips.")
        palabras = dentro

    ctx.progreso(0.05, "puntuando tramos")
    candidatos = p.candidatos(palabras, minimo=minimo, maximo=maximo, notas=notas)
    if not candidatos:
        raise motor.ErrorMotor("sin_candidatos", f"No hay ningún tramo de al menos {minimo:g} s hablando para hacer un clip. "
                               f"Sube un vídeo en el que hables {minimo:g} s o más.",
                               f"{len(palabras)} palabras; min_s={minimo} max_s={maximo}")
    cuantos = max_clips or p.cuantos_clips(duracion)
    elegidos = sorted(sorted(candidatos, key=lambda c: -c["regla"])[:cuantos], key=lambda c: c["inicio"])
    motor.exigir_programa("ffmpeg")
    detector, medidas, tramos = preparar_cara(ctx, video, palabras)
    avisar_si_hdr(ctx, video)

    clips = []
    for i, c in enumerate(elegidos):
        ini, fin = p.bordes(palabras, c["desde"], c["hasta"], duracion)
        destino = ctx.salida / f"clip_{i + 1}.mp4"
        inicio = time.monotonic()
        avance = 0.1 + 0.85 * i / len(elegidos)
        ctx.progreso(avance, f"cortando clip {i + 1} de {len(elegidos)}")
        encuadre = cortar(ctx, video, ini, fin, destino, detector, medidas, tramos, avance, f"clip {i + 1}")
        ctx.medir(f"clip_{i + 1}", inicio)
        ctx.anadir_archivo(destino, "video")
        clips.append({"id": f"C{i + 1}", "inicio": ini, "fin": fin, "puntuacion": c["puntuacion"],
                      "gancho": c["rasgos"]["gancho"], "tipo_gancho": c["rasgos"]["tipo_gancho"],
                      "partes": c["partes"], "archivo": ctx.archivos[-1]["ruta"], "encuadre": encuadre})
    ctx.datos.update({"duracion_s": duracion, "clips": clips})
    medidos = ctx.opciones.get("ganchos_medidos")
    if medidos is not None:
        ctx.datos["ganchos_medidos"] = {"mejores": len(medidos.get("mejores") or []),
                                        "peores": len(medidos.get("peores") or []), "notas": notas}


if __name__ == "__main__":
    sys.exit(motor.ejecutar("recortar", trabajo))
