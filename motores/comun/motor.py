"""Contrato común de los motores: entrada.json -> salida/ + resultado.json.

Cada motor hace:

    from comun import motor

    def trabajo(ctx: motor.Contexto) -> None:
        video = ctx.ruta_entrada("video")
        ...
        ctx.anadir_archivo(ctx.salida / "v1.mp4", "video")

    if __name__ == "__main__":
        sys.exit(motor.ejecutar("nombre", trabajo))

`lanzar()` es solo para las pruebas (la app lanza los motores con ejecutarMotor() de app/src/lib/motores.ts): arranca
el motor, lee el progreso y, si el motor muere sin dejar un resultado.json válido, escribe uno de «cierre inesperado».
"""
from __future__ import annotations

import argparse
import errno
import json
import os
import shutil
import subprocess
import sys
import threading
import time
import traceback
from dataclasses import dataclass, field
from pathlib import Path
from typing import Callable, TextIO

import jsonschema

VERSION_CONTRATO = 1
ESQUEMAS = Path(__file__).resolve().parent / "esquemas"
NOMBRE_RESULTADO = "resultado.json"
TIPOS = ("video", "audio", "imagen", "texto", "json", "zip")
# Regla 38 del contrato: disco lleno (ENOSPC) al procesar.
SIN_ESPACIO = "No queda espacio en el disco: libera espacio o limpia lo publicado en Sistema."
_TEXTO_ENOSPC = "No space left on device"


class ErrorMotor(Exception):
    """Error previsto: `mensaje` es para una persona (en español); `detalle` es técnico."""

    def __init__(self, codigo: str, mensaje: str, detalle: str = "") -> None:
        super().__init__(f"{codigo}: {mensaje}")
        self.codigo = codigo
        self.mensaje = mensaje
        self.detalle = detalle


def _esquema(nombre: str) -> dict:
    return json.loads((ESQUEMAS / nombre).read_text(encoding="utf-8"))


# --- entrada ------------------------------------------------------------------

def leer_entrada(ruta: Path | str) -> dict:
    ruta = Path(ruta)
    try:
        datos = json.loads(ruta.read_text(encoding="utf-8"))
    except FileNotFoundError as e:
        raise ErrorMotor("entrada_invalida", "No se encontró la orden de trabajo (entrada.json).", str(e))
    except (OSError, ValueError) as e:
        raise ErrorMotor("entrada_invalida", "La orden de trabajo (entrada.json) está dañada.", str(e))
    try:
        jsonschema.validate(datos, _esquema("entrada.schema.json"))
    except jsonschema.ValidationError as e:
        donde = "/".join(str(p) for p in e.absolute_path) or "(raíz)"
        raise ErrorMotor("entrada_invalida", "La orden de trabajo (entrada.json) no cumple el contrato.",
                         f"{donde}: {e.message}")
    return datos


# --- progreso -----------------------------------------------------------------

def emitir_progreso(progreso: float, paso: str, flujo: TextIO | None = None) -> None:
    flujo = flujo or sys.stdout
    valor = min(1.0, max(0.0, float(progreso)))
    flujo.write(json.dumps({"progreso": round(valor, 4), "paso": paso}, ensure_ascii=False) + "\n")
    flujo.flush()


# --- contexto de un trabajo -----------------------------------------------------

@dataclass
class Contexto:
    entrada: dict
    carpeta: Path                      # carpeta del trabajo (donde está entrada.json)
    salida: Path                       # carpeta_salida ya creada
    flujo: TextIO = field(default_factory=lambda: sys.stdout)
    archivos: list[dict] = field(default_factory=list)
    datos: dict = field(default_factory=dict)
    avisos: list[str] = field(default_factory=list)
    tiempos_s: dict[str, float] = field(default_factory=dict)

    @property
    def opciones(self) -> dict:
        return self.entrada.get("opciones", {})

    def ruta_entrada(self, clave: str) -> Path:
        relativa = self.entrada.get("entradas", {}).get(clave)
        if relativa is None:
            raise ErrorMotor("entrada_falta", f"Falta el archivo de entrada «{clave}».",
                             f"entradas.{clave} no está en entrada.json")
        ruta = (self.carpeta / relativa).resolve()
        if not ruta.is_relative_to(self.carpeta.resolve()):
            raise ErrorMotor("entrada_invalida", "Un archivo de entrada está fuera de la carpeta del trabajo.",
                             f"entradas.{clave}={relativa}")
        if not ruta.is_file():
            raise ErrorMotor("entrada_falta", f"No se encuentra el archivo de entrada «{clave}».",
                             f"no existe: {relativa}")
        return ruta

    def anadir_archivo(self, ruta: Path, tipo: str) -> None:
        if tipo not in TIPOS:
            raise ValueError(f"tipo de archivo desconocido: {tipo}")
        ruta = Path(ruta).resolve()
        if not ruta.is_relative_to(self.salida.resolve()):
            raise ValueError(f"el archivo no está en la carpeta de salida: {ruta.name}")
        relativa = ruta.relative_to(self.carpeta.resolve()).as_posix()
        self.archivos.append({"ruta": relativa, "tipo": tipo, "bytes": ruta.stat().st_size})

    def aviso(self, texto: str) -> None:
        self.avisos.append(texto)

    def progreso(self, valor: float, paso: str) -> None:
        emitir_progreso(valor, paso, self.flujo)

    def medir(self, nombre: str, inicio: float) -> None:
        self.tiempos_s[nombre] = round(time.monotonic() - inicio, 3)


# --- transcripción ---------------------------------------------------------------

def leer_palabras(transcripcion: object) -> list[dict]:
    """Las palabras de la transcripción del motor transcribir, cada una con texto, inicio y fin."""
    palabras = transcripcion.get("palabras") if isinstance(transcripcion, dict) else None
    if not isinstance(palabras, list):
        raise ErrorMotor("transcripcion_invalida", "La transcripción no se puede leer.",
                         "falta la lista «palabras»")
    for i, p in enumerate(palabras):
        if not (isinstance(p, dict) and isinstance(p.get("texto"), str)
                and all(isinstance(p.get(k), (int, float)) and not isinstance(p.get(k), bool) for k in ("inicio", "fin"))):
            raise ErrorMotor("transcripcion_invalida", "La transcripción no se puede leer: tiene una palabra incompleta.",
                             f"palabras[{i}] necesita texto, inicio y fin: {p!r}"[:500])
    return palabras


# --- resultado ------------------------------------------------------------------

def construir_resultado(estado: str, *, archivos=None, datos=None, avisos=None, error=None,
                        tiempos_s=None) -> dict:
    return {
        "version_contrato": VERSION_CONTRATO,
        "estado": estado,
        "archivos": archivos or [],
        "datos": datos or {},
        "avisos": avisos or [],
        "error": error,
        "tiempos_s": tiempos_s or {},
    }


def escribir_resultado(carpeta: Path, resultado: dict) -> Path:
    """Valida contra el esquema y escribe de forma atómica (nunca queda medio archivo)."""
    jsonschema.validate(resultado, _esquema("resultado.schema.json"))
    destino = Path(carpeta) / NOMBRE_RESULTADO
    temporal = destino.with_suffix(".json.tmp")
    temporal.write_text(json.dumps(resultado, ensure_ascii=False, indent=2), encoding="utf-8")
    os.replace(temporal, destino)
    return destino


def _error(e: ErrorMotor) -> dict:
    return {"codigo": e.codigo, "mensaje": e.mensaje, "detalle": e.detalle or ""}


def ejecutar(nombre: str, funcion: Callable[[Contexto], None], argv: list[str] | None = None,
             flujo: TextIO | None = None) -> int:
    """Envoltorio de cada motor. Devuelve el código de salida (0 ok, 1 error)."""
    flujo = flujo or sys.stdout
    parser = argparse.ArgumentParser(prog=f"motores/{nombre}/ejecutar.py")
    parser.add_argument("--entrada", required=True, help="ruta de entrada.json")
    args = parser.parse_args(argv)
    ruta_entrada = Path(args.entrada).resolve()
    carpeta = ruta_entrada.parent
    inicio = time.monotonic()
    ctx: Contexto | None = None
    try:
        entrada = leer_entrada(ruta_entrada)
        if entrada["motor"] != nombre:
            raise ErrorMotor("entrada_invalida", "La orden de trabajo es para otro motor.",
                             f"motor={entrada['motor']!r}, se esperaba {nombre!r}")
        salida = (carpeta / entrada["carpeta_salida"]).resolve()
        salida.mkdir(parents=True, exist_ok=True)
        ctx = Contexto(entrada=entrada, carpeta=carpeta, salida=salida, flujo=flujo)
        ctx.progreso(0, "empezando")
        funcion(ctx)
        ctx.progreso(1, "terminado")
        tiempos = dict(ctx.tiempos_s, total=round(time.monotonic() - inicio, 3))
        resultado = construir_resultado("ok", archivos=ctx.archivos, datos=ctx.datos,
                                        avisos=ctx.avisos, tiempos_s=tiempos)
    except ErrorMotor as e:
        resultado = construir_resultado(
            "error", error=_error(e), avisos=ctx.avisos if ctx else [],
            tiempos_s={"total": round(time.monotonic() - inicio, 3)})
    except Exception as e:  # noqa: BLE001 - cualquier fallo debe acabar en resultado.json
        if es_sin_espacio(e):
            error = {"codigo": "sin_espacio", "mensaje": SIN_ESPACIO,
                     "detalle": "".join(traceback.format_exception(e))[-4000:]}
        else:
            error = {"codigo": "fallo_interno",
                     "mensaje": "El motor falló por un error interno. Vuelve a intentarlo; si se repite, revisa los Logs.",
                     "detalle": "".join(traceback.format_exception(e))[-4000:]}
        resultado = construir_resultado(
            "error", error=error,
            avisos=ctx.avisos if ctx else [],
            tiempos_s={"total": round(time.monotonic() - inicio, 3)})
    escribir_resultado(carpeta, resultado)
    return 0 if resultado["estado"] == "ok" else 1


# --- utilidades para programas externos -------------------------------------------

def es_windows() -> bool:
    """¿Corre en Windows? Una función para que las pruebas lo simulen en macOS (F10)."""
    return os.name == "nt"


def ejecutable(nombre: str) -> str:
    """El programa para el primer elemento de una lista de subprocess (F10). En Windows, CreateProcess solo añade «.exe»
    a un nombre suelto: npx, codex o claude de npm son .cmd y hay que darle la ruta completa (shutil.which mira PATHEXT).
    En macOS y Linux, el nombre tal cual (como siempre). [sin probar en un PC real]"""
    if not es_windows():
        return nombre
    return shutil.which(nombre) or nombre


def exigir_programa(nombre: str) -> str:
    ruta = shutil.which(nombre)
    if ruta is None:
        raise ErrorMotor("falta_programa", f"Falta el programa {nombre}. Vuelve a ejecutar el instalador.",
                         f"{nombre} no está en el PATH")
    return ruta


def es_sin_espacio(salida: str | bytes | BaseException | None) -> bool:
    """¿Dice esta salida (texto, bytes o excepción) que el disco está lleno? (regla 38)."""
    if isinstance(salida, BaseException):
        return (isinstance(salida, OSError) and salida.errno == errno.ENOSPC) or _TEXTO_ENOSPC in str(salida)
    if isinstance(salida, bytes):
        salida = salida.decode("utf-8", "replace")
    return bool(salida) and _TEXTO_ENOSPC in salida


def fallo_externo(codigo: str, mensaje: str, detalle: str,
                  salida: str | bytes | BaseException | None = None) -> ErrorMotor:
    """El ErrorMotor de un programa externo que falló: `sin_espacio` (regla 38) si su salida dice que el disco está
    lleno; si no, el código y el mensaje propios del motor. `salida` es lo que escribió el programa (por defecto se
    mira el detalle). Se devuelve para que quien llama haga `raise motor.fallo_externo(...)`."""
    if es_sin_espacio(detalle if salida is None else salida):
        return ErrorMotor("sin_espacio", SIN_ESPACIO, detalle)
    return ErrorMotor(codigo, mensaje, detalle)


def entorno_hyperframes() -> dict[str, str]:
    """Entorno para lanzar HyperFrames (npx) sin red (regla 2 de contracts/motores.md): npm no descarga nada, y
    HyperFrames no manda telemetría (PostHog) ni busca versiones nuevas, que hace por defecto."""
    return dict(os.environ, npm_config_offline="true", HYPERFRAMES_NO_TELEMETRY="1", DO_NOT_TRACK="1",
                HYPERFRAMES_NO_UPDATE_CHECK="1")


def correr(args: list[str], codigo: str, mensaje: str, **kwargs) -> subprocess.CompletedProcess:
    """Ejecuta un programa externo; si falla, lanza ErrorMotor con la cola de stderr como detalle."""
    ruta = exigir_programa(args[0])
    if es_windows():  # F10: con la ruta completa (npx.cmd, ffmpeg.exe); en macOS, igual que siempre
        args = [ruta, *args[1:]]
    proc = subprocess.run(args, capture_output=True, **kwargs)
    if proc.returncode != 0:
        err = proc.stderr if isinstance(proc.stderr, str) else (proc.stderr or b"").decode("utf-8", "replace")
        raise fallo_externo(codigo, mensaje, f"{Path(args[0]).name} salió con {proc.returncode}: {err.strip()[-2000:]}",
                            err)
    return proc


def duracion_s(video: Path) -> float:
    proc = correr(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(video)],
                  "video_ilegible", "No se pudo leer el vídeo. Prueba con otro archivo o expórtalo de nuevo.",
                  text=True)
    try:
        return round(float(proc.stdout.strip()), 3)
    except ValueError:
        raise ErrorMotor("video_ilegible", "No se pudo leer el vídeo. Prueba con otro archivo o expórtalo de nuevo.",
                         f"ffprobe no devolvió duración: {proc.stdout.strip()!r}")


def error_sin_imagen(detalle: str = "ffprobe no encontró pistas de vídeo") -> ErrorMotor:
    """Un archivo sin ninguna pista de vídeo (solo sonido). El mismo código y mensaje en todos los motores."""
    return ErrorMotor("sin_imagen", "El archivo no tiene imagen (es solo sonido). Sube un vídeo.", detalle)


def duracion_de_la_imagen(formato: float | None, pista: float | None) -> float | None:
    """Criterio único de lo que dura la imagen (P3-2): la duración de la primera pista de vídeo, pero nunca más que la
    del archivo. En un archivo normal la del archivo (formato) es la mayor de sus pistas, así que el mínimo es la de la
    pista y no recorta nada; solo manda el archivo cuando la pista dice más de lo que el archivo tiene (metadatos
    inconsistentes), y ahí pedir fotogramas más allá del final fallaría. Si la pista no dice su duración (algunos mkv
    o webm), la del archivo. Redondeada a milésimas."""
    validas = [d for d in (formato, pista) if d is not None]
    return round(min(validas), 3) if validas else None


def numero_o_nada(valor) -> float | None:
    """Un número de ffprobe (texto) o None si no lo es."""
    try:
        return float(valor)
    except (TypeError, ValueError):
        return None


def duracion_imagen_s(video: Path) -> float:
    """Lo que dura la imagen (primera pista de vídeo), no el archivo: si el audio es más largo, la duración del
    formato incluye segundos sin imagen. Criterio: `duracion_de_la_imagen`. Un archivo sin ninguna pista de vídeo
    (solo sonido) da `sin_imagen`."""
    ilegible = "No se pudo leer el vídeo. Prueba con otro archivo o expórtalo de nuevo."
    proc = correr(["ffprobe", "-v", "error", "-show_entries", "format=duration:stream=codec_type,duration",
                   "-of", "json", str(video)], "video_ilegible", ilegible, text=True)
    try:
        info = json.loads(proc.stdout)
    except ValueError as e:
        raise ErrorMotor("video_ilegible", ilegible, f"ffprobe no devolvió JSON: {e!r}")
    imagen = next((p for p in info.get("streams", []) if p.get("codec_type") == "video"), None)
    if imagen is None:
        duracion_s(video)  # si ni siquiera se lee como archivo de vídeo, el error es video_ilegible
        raise error_sin_imagen()
    duracion = duracion_de_la_imagen(numero_o_nada(info.get("format", {}).get("duration")), numero_o_nada(imagen.get("duration")))
    if duracion is None:
        return duracion_s(video)
    return duracion


# --- lanzar: lo que hace el servidor -------------------------------------------------

def _evento_valido(linea: str) -> dict | None:
    try:
        ev = json.loads(linea)
        jsonschema.validate(ev, _esquema("evento.schema.json"))
        return ev
    except (ValueError, jsonschema.ValidationError):
        return None


def lanzar(script: Path | str, entrada: Path | str, al_progreso: Callable[[dict], None] | None = None,
           limite_s: float | None = None, python: str | None = None) -> tuple[int, dict]:
    """Arranca un motor, reenvía su progreso y devuelve (código de salida, resultado).

    Si el motor muere o se cuelga sin dejar un resultado.json válido y escrito durante esta
    ejecución, se escribe uno de error («cierre_inesperado» o «tiempo_agotado»).
    """
    entrada = Path(entrada).resolve()
    carpeta = entrada.parent
    ruta_resultado = carpeta / NOMBRE_RESULTADO
    arranque_ns = time.time_ns()
    proc = subprocess.Popen([python or sys.executable, str(script), "--entrada", str(entrada)],
                            stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
    agotado = False
    vencimiento = time.monotonic() + limite_s if limite_s else None

    def _leer_stdout() -> None:
        assert proc.stdout is not None
        for linea in proc.stdout:
            ev = _evento_valido(linea.strip())
            if ev is not None and al_progreso is not None:
                al_progreso(ev)

    errores: list[str] = []

    def _leer_stderr() -> None:  # M5-6: en su hilo; leerlo tras wait() bloqueaba al motor con más de 64 KB
        assert proc.stderr is not None
        errores.append(proc.stderr.read())

    lector = threading.Thread(target=_leer_stdout, daemon=True)
    lector.start()
    lector_err = threading.Thread(target=_leer_stderr, daemon=True)
    lector_err.start()
    try:
        proc.wait(timeout=(vencimiento - time.monotonic()) if vencimiento else None)
    except subprocess.TimeoutExpired:
        agotado = True
        proc.kill()
        proc.wait()
    lector.join(timeout=5)
    lector_err.join(timeout=5)
    stderr = "".join(errores)[-2000:]

    if agotado:
        resultado = construir_resultado("error", error={
            "codigo": "tiempo_agotado",
            "mensaje": "El motor tardó demasiado y se detuvo. Vuelve a intentarlo con un vídeo más corto.",
            "detalle": f"superó {limite_s} s; stderr: {stderr.strip()}"})
        escribir_resultado(carpeta, resultado)
        return proc.returncode, resultado

    try:
        if ruta_resultado.stat().st_mtime_ns < arranque_ns:
            raise ValueError("resultado.json es de una ejecución anterior")
        resultado = json.loads(ruta_resultado.read_text(encoding="utf-8"))
        jsonschema.validate(resultado, _esquema("resultado.schema.json"))
        return proc.returncode, resultado
    except (OSError, ValueError, jsonschema.ValidationError) as e:
        motivo = e.message if isinstance(e, jsonschema.ValidationError) else str(e)
        resultado = construir_resultado("error", error={
            "codigo": "cierre_inesperado",
            "mensaje": "El motor se cerró de forma inesperada. Vuelve a intentarlo; si se repite, revisa los Logs.",
            "detalle": f"código de salida {proc.returncode}; {motivo}; stderr: {stderr.strip()}"})
        escribir_resultado(carpeta, resultado)
        return proc.returncode, resultado
