"""Motor fijado_youtube (v2, F8, V2-FR-063): frame + bloc de frases → una imagen 1080×1350 por frase.

    python3 motores/fijado_youtube/ejecutar.py --entrada <carpeta>/entrada.json

Entradas (contrato común): `frame` (una foto) o `video` (y entonces `opciones.segundo`, el fotograma que se toma).
Opciones: `frases` (de 1 a 100, cada una de hasta 150 caracteres), `canal` (texto de la línea de abajo) y, si se
quiere, `visualizaciones` (texto de 1 a 20), `dias` (1–365) e `idioma` («es» o «en»). Sin valores por defecto: la
cifra que no llega no sale.

Cada tarjeta tiene el aspecto de `V.fijados` de la maqueta v2: frame 16:9, título y «<canal>[ · N visualizaciones]
[ · hace N días]». Se dibuja con HyperFrames (una página, un fotograma por frase) y se pasa a JPG con ffmpeg sin metadatos
(ni EXIF del frame original ni la marca «Lavc» de ffmpeg). Sin red: GSAP y la fuente van dentro del repo.
Salida: `salida/fijado-01.jpg` … y `datos.fijados = [{n, frase, ruta}]`.
"""
from __future__ import annotations

import json
import shutil
import subprocess
import sys
from pathlib import Path

AQUI = Path(__file__).resolve().parent
sys.path.insert(0, str(AQUI.parent))
sys.path.insert(0, str(AQUI))

from comun import motor, titulo  # noqa: E402
import tarjeta  # noqa: E402

NOMBRE = "fijado_youtube"
MAX_FRASES = 100
MAX_CARACTERES = 150
MAX_CANAL = 60
FUENTES = AQUI / "fuentes"
TIEMPO_MAX_S = 600


def invalidas(detalle: str) -> motor.ErrorMotor:
    return motor.ErrorMotor("opciones_invalidas", "Las opciones del fijado no son válidas.", detalle[:500])


def leer_frases(opciones: dict) -> list[str]:
    frases = opciones.get("frases")
    if not isinstance(frases, list) or not all(isinstance(f, str) for f in frases):
        raise invalidas("«frases» tiene que ser una lista de textos")
    limpias = [" ".join(f.split()) for f in frases]
    limpias = [f for f in limpias if f]
    if not limpias:
        raise motor.ErrorMotor("sin_frases", "Escribe al menos una frase (una por línea).", "frases vacías")
    if len(limpias) > MAX_FRASES:
        raise motor.ErrorMotor("demasiadas_frases",
                               f"Hay {len(limpias)} frases y el máximo es {MAX_FRASES}. Quita {len(limpias) - MAX_FRASES}.",
                               f"frases={len(limpias)}")
    for i, f in enumerate(limpias, 1):
        if len(f) > MAX_CARACTERES:
            raise motor.ErrorMotor("frase_larga",
                                   f"La frase {i} tiene {len(f)} caracteres y el máximo es {MAX_CARACTERES}. Acórtala.",
                                   f"frase {i}: {len(f)} caracteres")
    return limpias


def leer_meta(opciones: dict):
    canal = opciones.get("canal")
    if not isinstance(canal, str) or not canal.strip() or len(canal.strip()) > MAX_CANAL:
        raise invalidas(f"«canal» es un texto de 1 a {MAX_CANAL} caracteres")
    canal = " ".join(canal.split())
    # Sin cifras por defecto: solo sale lo que llega (nada de «1,2 M · hace 2 días» inventado).
    vistas = opciones.get("visualizaciones")
    if vistas is not None and (not isinstance(vistas, str) or not vistas.strip() or len(vistas) > 20):
        raise invalidas("«visualizaciones» es un texto de 1 a 20 caracteres")
    dias = opciones.get("dias")
    if dias is not None and (isinstance(dias, bool) or not isinstance(dias, int) or not 1 <= dias <= 365):
        raise invalidas("«dias» es un número entero de 1 a 365")
    idioma = opciones.get("idioma", "es")
    if idioma not in ("es", "en"):
        raise invalidas("«idioma» es «es» o «en»")
    partes = [canal]
    if idioma == "en":
        if vistas is not None:
            partes.append(f"{vistas.strip()} views")
        if dias is not None:
            partes.append(f"{dias} day{'s' if dias != 1 else ''} ago")
    else:
        if vistas is not None:
            partes.append(f"{vistas.strip()} visualizaciones")
        if dias is not None:
            partes.append(f"hace {dias} {'día' if dias == 1 else 'días'}")
    linea = " · ".join(partes)
    return canal, (lambda _i: linea)


def preparar_frame(ctx: motor.Contexto, destino: Path) -> None:
    """Deja el frame en `destino` (JPG sin metadatos): la foto subida o el fotograma del vídeo en el segundo pedido."""
    entradas = ctx.entrada.get("entradas", {})
    if "frame" in entradas:
        origen = ctx.ruta_entrada("frame")
        motor.correr(["ffmpeg", "-v", "error", "-y", "-i", str(origen), "-map_metadata", "-1", "-frames:v", "1",
                      "-q:v", "2", str(destino)], "frame_ilegible", "No se pudo leer la foto. Prueba con otra (JPG o PNG).")
        return
    if "video" not in entradas:
        raise motor.ErrorMotor("sin_frame", "Falta el frame: sube una foto o elige un fotograma de un vídeo.",
                               "ni entradas.frame ni entradas.video")
    video = ctx.ruta_entrada("video")
    segundo = ctx.opciones.get("segundo", 0)
    if isinstance(segundo, bool) or not isinstance(segundo, (int, float)) or segundo < 0:
        raise invalidas("«segundo» es un número de 0 en adelante")
    duracion = motor.duracion_imagen_s(video)
    if segundo >= duracion:
        raise motor.ErrorMotor("segundo_fuera",
                               f"El vídeo dura {duracion:g} s: elige un segundo entre 0 y {max(0, duracion - 0.1):g}.",
                               f"segundo={segundo}, duracion={duracion}")
    motor.correr(["ffmpeg", "-v", "error", "-y", "-ss", f"{segundo:.3f}", "-i", str(video), "-map_metadata", "-1",
                  "-frames:v", "1", "-q:v", "2", str(destino)],
                 "video_ilegible", "No se pudo sacar el fotograma del vídeo. Prueba con otro segundo u otro vídeo.")
    if not destino.is_file():
        raise motor.ErrorMotor("video_ilegible", "No se pudo sacar el fotograma del vídeo. Prueba con otro segundo.",
                               f"ffmpeg no dejó fotograma en {segundo} s")


def renderizar(proyecto: Path, n: int) -> list[Path]:
    try:
        proc = subprocess.run([*titulo.comando(), "render", ".", "--format", "png-sequence", "-o", "fotogramas",
                               "--fps", "1", "--quiet"], cwd=proyecto, capture_output=True, text=True,
                              env=motor.entorno_hyperframes(), timeout=TIEMPO_MAX_S)
    except (OSError, subprocess.TimeoutExpired) as e:
        raise motor.fallo_externo("render_fallido", "No se pudieron dibujar los fijados (HyperFrames no respondió).",
                                  str(e), e)
    fotogramas = sorted((proyecto / "fotogramas").glob("*.png")) if (proyecto / "fotogramas").is_dir() else []
    if proc.returncode != 0 or len(fotogramas) < n:
        todo = (proc.stderr or "") + (proc.stdout or "")
        raise motor.fallo_externo("render_fallido",
                                  "No se pudieron dibujar los fijados. Comprueba que HyperFrames está instalado.",
                                  f"hyperframes salió con {proc.returncode}, {len(fotogramas)}/{n} fotogramas: "
                                  f"{todo.strip()[-2500:]}", todo)
    return fotogramas[:n]


def trabajo(ctx: motor.Contexto) -> None:
    motor.exigir_programa("ffmpeg")
    frases = leer_frases(ctx.opciones)
    canal, meta_de = leer_meta(ctx.opciones)
    proyecto = ctx.carpeta / "proyecto-fijado"
    if proyecto.exists():
        shutil.rmtree(proyecto)
    (proyecto / "assets" / "fonts").mkdir(parents=True)
    try:
        ctx.progreso(0.05, "preparando el fotograma")
        preparar_frame(ctx, proyecto / "assets" / "frame.jpg")
        for f in ("Inter-400.woff2", "Inter-700.woff2"):
            shutil.copyfile(FUENTES / f, proyecto / "assets" / "fonts" / f)
        (proyecto / "index.html").write_text(
            tarjeta.html_tarjetas(frases, canal, meta_de, gsap=titulo.gsap_en_linea()), encoding="utf-8")
        ctx.progreso(0.15, "dibujando")
        fotogramas = renderizar(proyecto, len(frases))
        fijados = []
        for i, (frase, png) in enumerate(zip(frases, fotogramas), 1):
            destino = ctx.salida / f"fijado-{i:02d}.jpg"
            # Sin metadatos: ni los del PNG ni la marca de ffmpeg (bitexact quita el comentario «Lavc»).
            motor.correr(["ffmpeg", "-v", "error", "-y", "-i", str(png), "-map_metadata", "-1", "-fflags", "+bitexact",
                          "-flags:v", "+bitexact", "-q:v", "2", "-frames:v", "1", str(destino)],
                         "render_fallido", "No se pudo guardar la imagen del fijado.")
            ctx.anadir_archivo(destino, "imagen")
            fijados.append({"n": i, "frase": frase, "ruta": ctx.archivos[-1]["ruta"]})
            ctx.progreso(0.15 + 0.85 * i / len(frases), f"imagen {i} de {len(frases)}")
        ctx.datos["fijados"] = fijados
        ctx.datos["canal"] = canal
    finally:
        shutil.rmtree(proyecto, ignore_errors=True)


if __name__ == "__main__":
    sys.exit(motor.ejecutar(NOMBRE, trabajo))
