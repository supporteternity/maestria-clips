"""Motor analisis_reel: mide la edición de un reel (Fase 7, réplica fiel; diseño 2026-12-20-replica-fiel-design.md).

    python3 motores/analisis_reel/ejecutar.py --entrada <carpeta>/entrada.json

entradas.video (+ entradas.transcripcion, opcional: transcripcion.json del motor transcribir).
opciones.rafagas_max (0–20, por defecto 12): tiras de fotogramas a 12 fps alrededor de cortes y cambios de subtítulo.

R1 · cortes clasificados (duro, zoom, barrido, fundido; los flashes aparte), zooms dentro del plano y ráfagas.
R2 · golpes de sonido en todo el audio (whoosh, pop, click, impact, riser) y en qué momento caen.
R7 · pulso (bpm) y energía de la música, y si los cortes caen al pulso.
Subtítulos: resaltado_frecuencia (0–1 o null), qué fracción del texto sale en el color de resaltado.
P8 (22-dic) · imagen: brillo, contraste y saturación medios de los fotogramas con ffmpeg signalstats (0–1).
Lo que la app pasa al spec: datos.ritmo, datos.audio.sfx_eventos, datos.audio.musica, datos.resaltado_frecuencia
(→ caption.resaltado_frecuencia) y datos.imagen (→ look.video brightness, contrast y saturation).
Solo numpy, opencv, pillow y ffmpeg; no abre red.
"""
from __future__ import annotations

import json
import re
import statistics
import subprocess
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from analisis_reel import audio, video  # noqa: E402
from comun import motor  # noqa: E402

RAFAGAS_POR_DEFECTO = 12
RAFAGAS_TOPE = 20
CERCA_S = 0.3          # un golpe «cae en» un corte o un zoom si está a ≤ 0,3 s
CERCA_PALABRA_S = 0.15  # … en una palabra si esta empieza a ≤ 0,15 s
GANCHO_S = 3.0
CIERRE_S = 3.0
# Topes del contrato del spec (app/src/lib/replica.ts: RITMO y MAX_EVENTOS); lo medido fuera de ellos no valdría.
PLANO_S = (0.2, 30.0)
ZOOM_S = (0.5, 60.0)
MAX_EVENTOS = 20


def _acotar(x: float, tope: tuple[float, float]) -> float:
    return round(min(tope[1], max(tope[0], x)), 2)


def momento(t: float, cortes: list[float], zooms: list[float], palabras: list[float], duracion: float) -> str | None:
    """En qué tipo de momento cae un golpe (el primero que encaje, en este orden)."""
    if any(abs(t - c) <= CERCA_S for c in cortes):
        return "corte"
    if any(abs(t - z) <= CERCA_S for z in zooms):
        return "zoom"
    if any(abs(t - p) <= CERCA_PALABRA_S for p in palabras):
        return "palabra_resaltada"
    if t < GANCHO_S:
        return "gancho"
    if t > duracion - CIERRE_S:
        return "cierre"
    return None


RESALTADO_SUPUESTO = 0.25  # sin subtítulos medibles se supone 1 de cada 4 palabras resaltada


def sfx_eventos(golpes: list[dict], n_cortes: int, n_zooms: int, n_palabras: int, referencia_db: float,
                resaltado: float | None = None) -> list[dict]:
    """Agrupa los golpes por (tipo, momento): frecuencia = de cada momento de ese tipo, cuántos llevan el sonido;
    ganancia_db = nivel típico del golpe respecto al del reel. resaltado: fracción medida de palabras resaltadas."""
    f = RESALTADO_SUPUESTO if resaltado is None else resaltado
    momentos = {"corte": n_cortes, "zoom": n_zooms, "palabra_resaltada": max(1, round(n_palabras * f)), "gancho": 1,
                "cierre": 1}
    grupos: dict[tuple[str, str], list[dict]] = {}
    for g in golpes:
        if g["en"]:
            grupos.setdefault((g["tipo"], g["en"]), []).append(g)
    salida = []
    for (tipo, en), lista in sorted(grupos.items()):
        frecuencia = min(1.0, len(lista) / max(1, momentos[en]))
        ganancia = statistics.median(g["nivel_db"] - referencia_db for g in lista)
        salida.append({"tipo": tipo, "en": en, "frecuencia": round(frecuencia, 2),
                       "ganancia_db": int(round(min(6.0, max(-30.0, ganancia))))})
    if len(salida) > MAX_EVENTOS:  # se quedan los más frecuentes, en el mismo orden
        tope = sorted(salida, key=lambda e: -e["frecuencia"])[:MAX_EVENTOS]
        salida = [e for e in salida if e in tope]
    return salida


def ritmo(duracion: float, cortes: list[dict], zooms: list[dict], pulso: dict | None) -> dict:
    r: dict = {"plano_medio_s": _acotar(duracion / (len(cortes) + 1), PLANO_S)}
    if zooms:
        r["zoom_cada_s"] = _acotar(duracion / len(zooms), ZOOM_S)
    al_pulso = [audio.al_pulso(c["t"], pulso) for c in cortes] if pulso else []
    r["cortes_al_ritmo"] = bool(len(al_pulso) >= 3 and sum(al_pulso) / len(al_pulso) >= 0.6)
    if cortes:
        tipos: dict[str, int] = {}
        for c in cortes:
            tipos[c["tipo"]] = tipos.get(c["tipo"], 0) + 1
        r["tipos_corte"] = {k: round(v / len(cortes), 2) for k, v in sorted(tipos.items())}
    if al_pulso:
        r["cortes_en_pulso"] = round(sum(al_pulso) / len(al_pulso), 2)
    return r


def musica(pulso: dict | None) -> dict | None:
    """audio.musica del contrato (R7): bpm, energía, claridad y fase_s (primer pulso, s) del pulso medido; None sin pulso."""
    if not pulso:
        return None
    return {"bpm": pulso["bpm"], "energia": audio.energia(pulso), "claridad": pulso["claridad"], "fase_s": pulso["fase_s"]}


def imagen(ruta: Path) -> dict | None:
    """P8: mediana de brillo (YAVG), contraste (YHIGH − YLOW, el 90 % de la luz) y saturación (SATAVG) de 2 fotogramas
    por segundo con ffmpeg signalstats, de 0 a 1 (la saturación, sobre 128). None si ffmpeg no da nada. Se mide en 8 bits:
    con 10 bits (HDR del iPhone) signalstats da de 0 a 1023."""
    r = subprocess.run(["ffmpeg", "-v", "error", "-i", str(ruta), "-vf",
                        "fps=2,scale=96:-2,format=yuv420p,signalstats,metadata=print:file=-", "-an", "-f", "null", "-"],
                       capture_output=True, text=True, timeout=600)
    v = {k: [float(x) for x in re.findall(rf"lavfi\.signalstats\.{k}=([\d.]+)", r.stdout)]
         for k in ("YAVG", "YLOW", "YHIGH", "SATAVG")}
    if not v["YAVG"] or len({len(x) for x in v.values()}) != 1:
        return None
    return {"brillo": round(statistics.median(v["YAVG"]) / 255, 3),
            "contraste": round(statistics.median([h - lo for h, lo in zip(v["YHIGH"], v["YLOW"])]) / 255, 3),
            "saturacion": round(min(1.0, statistics.median(v["SATAVG"]) / 128), 3)}


def trabajo(ctx: motor.Contexto) -> None:
    ruta = ctx.ruta_entrada("video")
    duracion = motor.duracion_imagen_s(ruta)  # video_ilegible / sin_imagen con el mensaje de siempre
    palabras: list[dict] = []
    if "transcripcion" in ctx.entrada.get("entradas", {}):
        try:
            palabras = motor.leer_palabras(json.loads(ctx.ruta_entrada("transcripcion").read_text(encoding="utf-8")))
        except ValueError as e:
            raise motor.ErrorMotor("transcripcion_invalida", "La transcripción no se puede leer.", str(e))
    tope = ctx.opciones.get("rafagas_max", RAFAGAS_POR_DEFECTO)
    if not isinstance(tope, int) or isinstance(tope, bool) or not 0 <= tope <= RAFAGAS_TOPE:
        raise motor.ErrorMotor("opciones_invalidas", "Las opciones del análisis no son válidas.",
                               f"opciones.rafagas_max tiene que ser un entero de 0 a {RAFAGAS_TOPE}")

    ctx.progreso(0.1, "buscando cortes")
    inicio = time.monotonic()
    try:
        rv, _ = video.analizar(ruta)
    except ValueError as e:
        raise motor.ErrorMotor("video_ilegible", "No se pudo leer el vídeo. Prueba con otro archivo o expórtalo de nuevo.",
                               str(e))
    ctx.medir("video", inicio)

    inicio = time.monotonic()
    color = imagen(ruta)
    ctx.medir("imagen", inicio)

    ctx.progreso(0.4, "midiendo los subtítulos")
    inicio = time.monotonic()
    resaltado = video.resaltado_frecuencia(ruta, palabras, duracion)
    ctx.medir("subtitulos", inicio)

    ctx.progreso(0.5, "escuchando el audio")
    inicio = time.monotonic()
    senal = audio.leer_audio(ruta)
    t_cortes = [c["t"] for c in rv.cortes]
    t_zooms = [z["t"] for z in rv.zooms]
    t_palabras = [float(p["inicio"]) for p in palabras]
    datos_audio = None
    pulso = None
    if senal is not None and len(senal) > audio.SR // 2:
        medido = audio.analizar(senal)
        pulso = medido["pulso"]
        golpes = []
        for g in medido["golpes"]:
            d = {"t": g.t, "tipo": g.tipo, "dur_s": g.dur_s, "nivel_db": g.nivel_db,
                 "en": momento(g.t, t_cortes, t_zooms, t_palabras, duracion)}
            if g.forma:
                d["forma"] = g.forma
            golpes.append(d)
        datos_audio = {
            "referencia_db": medido["referencia_db"],
            "golpes": golpes,
            "sfx_eventos": sfx_eventos(golpes, len(t_cortes), len(t_zooms), len(t_palabras), medido["referencia_db"],
                                       resaltado),
            "musica": musica(pulso),
        }
    ctx.medir("audio", inicio)

    ctx.progreso(0.8, "sacando ráfagas")
    inicio = time.monotonic()
    elegidas = video.elegir_rafagas(t_cortes, t_palabras, tope)
    rafagas = video.sacar_tiras(ruta, elegidas, ctx.salida / "rafagas", duracion)
    for r in rafagas:
        ctx.anadir_archivo(ctx.salida / "rafagas" / r["archivo"], "imagen")
    ctx.medir("rafagas", inicio)

    ctx.datos.update({
        "duracion_s": duracion,
        "fps": rv.fps,
        "cortes": rv.cortes,
        "zooms": rv.zooms,
        "flashes": rv.flashes,
        "ritmo": ritmo(duracion, rv.cortes, rv.zooms, pulso),
        "resaltado_frecuencia": resaltado,
        "imagen": color,
        "audio": datos_audio,
        "rafagas": rafagas,
    })
    destino = ctx.salida / "analisis_reel.json"
    destino.write_text(json.dumps(ctx.datos, ensure_ascii=False, indent=2), encoding="utf-8")
    ctx.anadir_archivo(destino, "json")


if __name__ == "__main__":
    sys.exit(motor.ejecutar("analisis_reel", trabajo))
