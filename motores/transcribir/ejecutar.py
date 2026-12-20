"""Motor transcribir: vídeo -> salida/transcripcion.json con whisper.cpp en local.

    python3 motores/transcribir/ejecutar.py --entrada <carpeta>/entrada.json

entradas.video; opciones.idioma («es-latino», «es», «neutro», «en»…; por defecto detecta) y
opciones.modelo (por defecto «small»; P8).

Dónde busca el modelo (sin rutas personales en el código):
  1. MCLIPS_WHISPER_MODELO: ruta completa a un archivo ggml-*.bin (la da el servidor). Manda sobre opciones.modelo y
     el modelo que se anota en la transcripción es el del archivo (ggml-small.bin → «small»).
  2. MCLIPS_WHISPER_MODELOS: carpeta con ggml-<modelo>.bin.
  3. $MCLIPS_DATOS/modelos/ (o <repo>/datos/modelos/ si no hay MCLIPS_DATOS): la carpeta propia de la app.
  4. ~/.cache/hyperframes/whisper/models/ (carpeta antigua, último recurso).

transcripcion.json:
  { "idioma", "modelo", "duracion_s", "texto",
    "segmentos": [{"inicio", "fin", "texto"}], "palabras": [{"texto", "inicio", "fin"}] }
Tiempos en segundos. Las palabras salen de juntar los trozos (tokens) de Whisper: un trozo que
empieza por espacio abre palabra nueva; la puntuación queda pegada a la palabra anterior.
"""
from __future__ import annotations

import json
import os
import re
import subprocess
import sys
import tempfile
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from comun import motor  # noqa: E402

MODELO_POR_DEFECTO = "small"  # P8, decisión del dueño (2026-12-09)
# Los modelos de whisper.cpp (ggml-<modelo>.bin): el nombre acaba en una ruta, así que no vale cualquiera.
MODELOS = {"tiny", "tiny.en", "base", "base.en", "small", "small.en", "medium", "medium.en",
           "large-v1", "large-v2", "large-v3", "large-v3-turbo"}
CARPETA_ANTIGUA = Path("~/.cache/hyperframes/whisper/models")
RAIZ_REPO = Path(__file__).resolve().parents[2]
PROGRESO = re.compile(r"progress\s*=\s*(\d+)%")


# --- piezas puras (se prueban sin Whisper) -------------------------------------------------

def idioma_whisper(idioma: object) -> str:
    if idioma is None or idioma == "":
        return "auto"
    if not isinstance(idioma, str):
        raise motor.ErrorMotor("idioma_invalido", "El idioma de la transcripción debe ser un texto, como «es» o «en».",
                               f"opciones.idioma={idioma!r}"[:300])
    base = idioma.lower().split("-")[0].split("_")[0]
    if base in ("neutro", "latino"):
        return "es"
    return base if re.fullmatch(r"[a-z]{2,3}", base) else "auto"


def _reparar(texto: str) -> str:
    """Repara letras partidas entre trozos (bytes UTF-8 leídos como latin-1); si no aplica, lo deja igual."""
    try:
        return texto.encode("latin-1").decode("utf-8")
    except (UnicodeEncodeError, UnicodeDecodeError):
        return texto


def _s(ms: float) -> float:
    return round(ms / 1000, 3)


def traducir(crudo: dict) -> dict:
    """Salida de whisper-cli -ojf -> segmentos y palabras con tiempos."""
    segmentos, palabras = [], []
    actual: dict | None = None
    for seg in crudo.get("transcription", []):
        texto = _reparar(seg.get("text", "")).strip()
        if texto:
            segmentos.append({"inicio": _s(seg["offsets"]["from"]), "fin": _s(seg["offsets"]["to"]), "texto": texto})
        for tok in seg.get("tokens", []):
            t = tok.get("text", "")
            if not t or t.startswith("[_"):
                continue
            if actual is None or t.startswith(" "):
                if actual is not None:
                    palabras.append(actual)
                actual = {"texto": t, "inicio": tok["offsets"]["from"], "fin": tok["offsets"]["to"]}
            else:
                actual["texto"] += t
                actual["fin"] = tok["offsets"]["to"]
    if actual is not None:
        palabras.append(actual)
    limpias = []
    for p in palabras:
        texto = _reparar(p["texto"]).strip()
        if texto:
            limpias.append({"texto": texto, "inicio": _s(p["inicio"]), "fin": _s(max(p["fin"], p["inicio"]))})
    return {
        "idioma": crudo.get("result", {}).get("language", ""),
        "texto": " ".join(s["texto"] for s in segmentos),
        "segmentos": segmentos,
        "palabras": limpias,
    }


def leer_salida_whisper(ruta: Path) -> dict:
    crudo = ruta.read_bytes()
    try:
        return json.loads(crudo.decode("utf-8"))
    except UnicodeDecodeError:
        # whisper.cpp partió una letra entre dos trozos: se lee byte a byte y traducir() la repara
        return json.loads(crudo.decode("latin-1"))


# --- motor ------------------------------------------------------------------------------------

def buscar_modelo(nombre: str) -> Path:
    archivo = f"ggml-{nombre}.bin"
    directo = os.environ.get("MCLIPS_WHISPER_MODELO")
    if directo:
        candidatos = [Path(directo)]
    else:
        candidatos = []
        if os.environ.get("MCLIPS_WHISPER_MODELOS"):
            candidatos.append(Path(os.environ["MCLIPS_WHISPER_MODELOS"]) / archivo)
        datos = Path(os.environ["MCLIPS_DATOS"]) if os.environ.get("MCLIPS_DATOS") else RAIZ_REPO / "datos"
        candidatos.append(datos / "modelos" / archivo)
        candidatos.append(CARPETA_ANTIGUA.expanduser() / archivo)
    for c in candidatos:
        if c.is_file():
            return c
    raise motor.ErrorMotor("falta_modelo",
                           f"No se encuentra el modelo de transcripción «{nombre}». Vuelve a ejecutar el instalador.",
                           "buscado en: " + ", ".join(str(c) for c in candidatos))


def tiene_audio(video: Path) -> bool:
    proc = motor.correr(["ffprobe", "-v", "error", "-select_streams", "a", "-show_entries", "stream=index",
                         "-of", "csv=p=0", str(video)],
                        "video_ilegible", "No se pudo leer el vídeo. Prueba con otro archivo o expórtalo de nuevo.",
                        text=True)
    return bool(proc.stdout.strip())


def trabajo(ctx: motor.Contexto) -> None:
    video = ctx.ruta_entrada("video")
    idioma = idioma_whisper(ctx.opciones.get("idioma"))
    nombre_modelo = ctx.opciones.get("modelo") or MODELO_POR_DEFECTO
    if not isinstance(nombre_modelo, str) or nombre_modelo not in MODELOS:
        raise motor.ErrorMotor("opciones_invalidas", f"El modelo de transcripción no existe. Usa uno de estos: "
                               f"{', '.join(sorted(MODELOS))} (el normal es «{MODELO_POR_DEFECTO}»).",
                               f"opciones.modelo={nombre_modelo!r}")
    modelo = buscar_modelo(nombre_modelo)
    if os.environ.get("MCLIPS_WHISPER_MODELO"):
        # Manda el archivo que se usa de verdad: ggml-small.bin → «small» (si no sigue ese patrón, se anota el pedido).
        m = re.fullmatch(r"ggml-(.+)\.bin", modelo.name)
        if m:
            nombre_modelo = m.group(1)
    duracion = motor.duracion_s(video)
    if not tiene_audio(video):
        raise motor.ErrorMotor("sin_audio", "El vídeo no tiene sonido: no hay nada que transcribir.",
                               "ffprobe no encontró pistas de audio")
    hilos = str(max(1, min(8, (os.cpu_count() or 4) - 2)))

    with tempfile.TemporaryDirectory(prefix="transcribir-") as tmp:
        wav = Path(tmp) / "audio.wav"
        inicio = time.monotonic()
        ctx.progreso(0.05, "extrayendo audio")
        motor.correr(["ffmpeg", "-v", "error", "-y", "-i", str(video), "-vn", "-ar", "16000", "-ac", "1",
                      "-c:a", "pcm_s16le", str(wav)],
                     "audio_ilegible", "No se pudo sacar el sonido del vídeo.")
        ctx.medir("extraer_audio", inicio)

        inicio = time.monotonic()
        ctx.progreso(0.1, "transcribiendo")
        base = Path(tmp) / "whisper"
        motor.exigir_programa("whisper-cli")
        proc = subprocess.Popen(
            ["whisper-cli", "-m", str(modelo), "-l", idioma, "-t", hilos, "-ojf", "-of", str(base),
             "-np", "-pp", "-f", str(wav)],
            stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, text=True, errors="replace")
        cola: list[str] = []
        assert proc.stderr is not None
        for linea in proc.stderr:
            cola = (cola + [linea])[-40:]
            m = PROGRESO.search(linea)
            if m:
                ctx.progreso(0.1 + 0.85 * int(m.group(1)) / 100, "transcribiendo")
        proc.wait()
        salida_json = base.with_suffix(".json")
        if proc.returncode != 0 or not salida_json.is_file():
            raise motor.fallo_externo("transcripcion_fallida", "No se pudo transcribir el vídeo.",
                                      f"whisper-cli salió con {proc.returncode}: {''.join(cola).strip()[-2000:]}",
                                      "".join(cola))
        ctx.medir("whisper", inicio)
        t = traducir(leer_salida_whisper(salida_json))

    transcripcion = {"idioma": t["idioma"], "modelo": nombre_modelo, "duracion_s": duracion,
                     "texto": t["texto"], "segmentos": t["segmentos"], "palabras": t["palabras"]}
    destino = ctx.salida / "transcripcion.json"
    destino.write_text(json.dumps(transcripcion, ensure_ascii=False, indent=1), encoding="utf-8")
    ctx.anadir_archivo(destino, "json")
    if not t["palabras"]:
        ctx.aviso("Whisper no encontró palabras en el vídeo.")
    ctx.datos.update({"idioma": t["idioma"], "modelo": nombre_modelo, "duracion_s": duracion,
                      "segmentos": len(t["segmentos"]), "palabras": len(t["palabras"])})


if __name__ == "__main__":
    sys.exit(motor.ejecutar("transcribir", trabajo))
