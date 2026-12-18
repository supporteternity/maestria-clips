"""Motor descargar: baja un vídeo por enlace con yt-dlp. Es el único motor que abre red (contracts/motores.md, regla 2).

Las pruebas rápidas usan un `yt-dlp` falso en el PATH (sin red). La prueba real, con un servidor HTTP local, se salta
si yt-dlp no está instalado.
"""
from __future__ import annotations

import functools
import http.server
import json
import shutil
import socketserver
import stat
import sys
import threading
from pathlib import Path

import jsonschema
import pytest

from conftest import ejecutar_motor, esquema, hace_falta

AQUI = Path(__file__).resolve().parent
EJEMPLO = json.loads((AQUI / "entrada.json").read_text(encoding="utf-8"))


def yt_dlp_falso(carpeta: Path, *, codigo: int = 0, stderr: str = "", copiar: Path | None = None, escribir: bytes | None = None) -> dict:
    """Instala un `yt-dlp` falso en carpeta/bin y devuelve el entorno con ese PATH y el archivo donde anota sus argumentos."""
    bin_ = carpeta / "bin"
    bin_.mkdir(parents=True, exist_ok=True)
    anotado = carpeta / "argumentos.json"
    script = bin_ / "yt-dlp"
    script.write_text(f"""#!{sys.executable}
import json, shutil, sys
from pathlib import Path
args = sys.argv[1:]
Path({str(anotado)!r}).write_text(json.dumps(args))
sys.stderr.write({stderr!r})
if {codigo} != 0:
    sys.exit({codigo})
plantilla = args[args.index("-o") + 1]
destino = Path(plantilla.replace("%(ext)s", "mp4"))
destino.parent.mkdir(parents=True, exist_ok=True)
print("[download]  50.0% of 1.00MiB")
print("[download] 100.0% of 1.00MiB")
copiar = {str(copiar) if copiar else None!r}
if copiar:
    shutil.copyfile(copiar, destino)
else:
    destino.write_bytes({escribir!r})
""", encoding="utf-8")
    script.chmod(script.stat().st_mode | stat.S_IEXEC)
    import os
    return {"PATH": f"{bin_}{os.pathsep}{os.environ['PATH']}", "_ANOTADO": str(anotado)}


def lanzar(crear_trabajo, tmp_path, url, entorno):
    entrada = crear_trabajo("descargar", {}, {"url": url})
    proc, res = ejecutar_motor("descargar", entrada, {"PATH": entorno["PATH"]})
    return entrada, proc, res


def test_descargar_con_su_entrada_de_ejemplo(crear_trabajo, clip_sintetico, tmp_path):
    hace_falta("ffmpeg", "ffprobe")
    entorno = yt_dlp_falso(tmp_path, copiar=clip_sintetico)
    entrada, proc, res = lanzar(crear_trabajo, tmp_path, EJEMPLO["opciones"]["url"], entorno)
    assert proc.returncode == 0, proc.stderr
    jsonschema.validate(res, esquema("resultado.schema.json"))
    esperado = json.loads((AQUI / "resultado.esperado.json").read_text(encoding="utf-8"))
    assert res["estado"] == "ok"
    assert [a["ruta"] for a in res["archivos"]] == [a["ruta"] for a in esperado["archivos"]]
    assert res["archivos"][0]["tipo"] == "video" and res["archivos"][0]["bytes"] > 0
    assert set(res["datos"]) == set(esperado["datos"]) and res["datos"]["url"] == EJEMPLO["opciones"]["url"]
    assert res["datos"]["duracion_s"] > 5
    assert (entrada.parent / res["archivos"][0]["ruta"]).is_file()


def test_llama_a_yt_dlp_sin_config_ni_listas_y_con_la_url_despues_de_los_dos_guiones(crear_trabajo, clip_sintetico, tmp_path):
    hace_falta("ffmpeg", "ffprobe")
    entorno = yt_dlp_falso(tmp_path, copiar=clip_sintetico)
    _, proc, _ = lanzar(crear_trabajo, tmp_path, "https://ejemplo.com/v?a=1&b=2", entorno)
    assert proc.returncode == 0, proc.stderr
    args = json.loads(Path(entorno["_ANOTADO"]).read_text())
    assert "--ignore-config" in args and "--no-playlist" in args
    assert args[-2:] == ["--", "https://ejemplo.com/v?a=1&b=2"]


@pytest.mark.parametrize("url", ["", "no es un enlace", "file:///etc/passwd", "ftp://ejemplo.com/v.mp4",
                                 "javascript:alert(1)", "https://", "-o /tmp/x https://ejemplo.com", "https://ejemplo.com/a b"])
def test_enlaces_que_no_son_http_se_rechazan_sin_llamar_a_yt_dlp(crear_trabajo, tmp_path, url):
    entorno = yt_dlp_falso(tmp_path, escribir=b"x")
    _, proc, res = lanzar(crear_trabajo, tmp_path, url, entorno)
    assert proc.returncode == 1 and res["estado"] == "error" and res["error"]["codigo"] == "url_invalida"
    assert "enlace" in res["error"]["mensaje"].lower()
    assert not Path(entorno["_ANOTADO"]).exists(), "no debe llamar a yt-dlp con un enlace inválido"


def test_sin_url_da_error_claro(crear_trabajo, tmp_path):
    entrada = crear_trabajo("descargar", {}, {})
    proc, res = ejecutar_motor("descargar", entrada)
    assert proc.returncode == 1 and res["error"]["codigo"] == "url_invalida"


def test_enlace_caido_da_error_en_espanol_y_guarda_el_detalle_tecnico(crear_trabajo, tmp_path):
    entorno = yt_dlp_falso(tmp_path, codigo=1, stderr="ERROR: HTTP Error 404: Not Found")
    _, proc, res = lanzar(crear_trabajo, tmp_path, "https://ejemplo.com/caido", entorno)
    assert proc.returncode == 1 and res["estado"] == "error"
    assert res["error"]["codigo"] == "descarga_fallida"
    assert "No se pudo descargar" in res["error"]["mensaje"] and "caducado" in res["error"]["mensaje"]
    assert "404" in res["error"]["detalle"]
    jsonschema.validate(res, esquema("resultado.schema.json"))


@pytest.mark.parametrize("stderr", [
    "ERROR: [generic] Unable to download webpage: <urlopen error [Errno 8] nodename nor servname provided, or not known>",
    "ERROR: [Instagram] abc: Unable to download webpage: Failed to resolve 'www.instagram.com' "
    "([Errno 8] nodename nor servname provided, or not known) (caused by TransportError(...))",
    "ERROR: Unable to download webpage: [Errno -3] Temporary failure in name resolution",
    "ERROR: Unable to download webpage: <urlopen error [Errno 51] Network is unreachable>",
    "ERROR: Unable to download webpage: [Errno 65] No route to host",
], ids=["dns_mac", "resolver", "dns_linux", "red_inalcanzable", "sin_ruta"])
def test_sin_conexion_a_internet_lo_dice_en_vez_de_culpar_al_enlace(crear_trabajo, tmp_path, stderr):
    """H31 (FR-045): sin red, el error no puede decir que el enlace caducó o no es público; dice que no hay conexión
    (el mismo código `sin_conexion` que la regla 22 de api-local.md) y guarda el detalle técnico."""
    entorno = yt_dlp_falso(tmp_path, codigo=1, stderr=stderr)
    _, proc, res = lanzar(crear_trabajo, tmp_path, "https://www.instagram.com/reel/abc/", entorno)
    assert proc.returncode == 1 and res["estado"] == "error"
    assert res["error"]["codigo"] == "sin_conexion", res["error"]
    assert res["error"]["mensaje"].startswith("Sin conexión a internet")
    assert "caducado" not in res["error"]["mensaje"]
    assert stderr[:40] in res["error"]["detalle"]


def test_pide_a_yt_dlp_el_tope_de_5_gb_salvo_si_se_acepto_lo_grande(crear_trabajo, clip_sintetico, tmp_path):
    """M5-2: yt-dlp corta antes de llenar el disco; con aceptar_grande (FR-046) no hay tope."""
    hace_falta("ffmpeg", "ffprobe")
    entorno = yt_dlp_falso(tmp_path, copiar=clip_sintetico)
    lanzar(crear_trabajo, tmp_path, "https://ejemplo.com/v", entorno)
    args = json.loads(Path(entorno["_ANOTADO"]).read_text())
    assert args[args.index("--max-filesize") + 1] == str(5 * 1024 ** 3)
    entrada = crear_trabajo("descargar", {}, {"url": "https://ejemplo.com/v", "aceptar_grande": True})
    ejecutar_motor("descargar", entrada, {"PATH": entorno["PATH"]})
    assert "--max-filesize" not in json.loads(Path(entorno["_ANOTADO"]).read_text())


def test_si_yt_dlp_aborta_por_el_tope_da_archivo_grande(crear_trabajo, tmp_path):
    entorno = yt_dlp_falso(tmp_path, codigo=0, stderr="")
    # yt-dlp sale con 0 y sin archivo cuando el vídeo pasa del tope: solo lo dice en la salida.
    script = Path(entorno["PATH"].split(":")[0]) / "yt-dlp"
    script.write_text(script.read_text().replace("plantilla = ", "print('[download] File is larger than max-filesize "
                                                  "(6442450944 bytes > 5368709120 bytes). Aborting.'); sys.exit(0)\nplantilla = "))
    _, proc, res = lanzar(crear_trabajo, tmp_path, "https://ejemplo.com/enorme", entorno)
    assert proc.returncode == 1 and res["error"]["codigo"] == "archivo_grande", res
    assert "6,0 GB" in res["error"]["mensaje"]


def test_si_lo_descargado_no_es_un_video_da_error(crear_trabajo, tmp_path):
    hace_falta("ffprobe")
    entorno = yt_dlp_falso(tmp_path, escribir=b"<html>inicia sesion</html>")
    _, proc, res = lanzar(crear_trabajo, tmp_path, "https://ejemplo.com/pagina", entorno)
    assert proc.returncode == 1 and res["error"]["codigo"] == "video_ilegible"


def test_un_video_viejo_en_la_salida_no_se_reutiliza(crear_trabajo, clip_sintetico, tmp_path):
    """yt-dlp, sin --force-overwrites, da por descargado un video.mp4 que ya existe y no lo cambia. El falso imita eso;
    además deja un video.mkv de otro intento, que va antes que video.mp4 por orden alfabético."""
    hace_falta("ffmpeg", "ffprobe")
    bin_ = tmp_path / "bin"
    bin_.mkdir()
    script = bin_ / "yt-dlp"
    script.write_text(f"""#!{sys.executable}
import shutil, sys
from pathlib import Path
args = sys.argv[1:]
destino = Path(args[args.index("-o") + 1].replace("%(ext)s", "mp4"))
if destino.exists() and "--force-overwrites" not in args:
    print(f"[download] {{destino}} has already been downloaded")
    sys.exit(0)
shutil.copyfile({str(clip_sintetico)!r}, destino)
""", encoding="utf-8")
    script.chmod(script.stat().st_mode | stat.S_IEXEC)
    import os
    entrada = crear_trabajo("descargar", {}, {"url": "https://ejemplo.com/nuevo"})
    salida = entrada.parent / "salida"
    salida.mkdir()
    (salida / "video.mp4").write_bytes(b"video viejo de otra descarga")
    (salida / "video.mkv").write_bytes(b"resto de otro intento")
    fuera = entrada.parent / "video.mp4"
    fuera.write_bytes(b"no es de la salida")
    proc, res = ejecutar_motor("descargar", entrada, {"PATH": f"{bin_}{os.pathsep}{os.environ['PATH']}"})
    assert proc.returncode == 0, res
    assert [a["ruta"] for a in res["archivos"]] == ["salida/video.mp4"]
    assert (salida / "video.mp4").read_bytes() == clip_sintetico.read_bytes()
    assert not (salida / "video.mkv").exists()
    assert fuera.read_bytes() == b"no es de la salida"


def test_sin_yt_dlp_instalado_lo_dice(crear_trabajo, tmp_path):
    entrada = crear_trabajo("descargar", {}, {"url": "https://ejemplo.com/v.mp4"})
    vacio = tmp_path / "vacio"
    vacio.mkdir()
    proc, res = ejecutar_motor("descargar", entrada, {"PATH": str(vacio)})
    assert proc.returncode == 1 and res["error"]["codigo"] == "falta_programa" and "yt-dlp" in res["error"]["mensaje"]


# --- con yt-dlp de verdad contra un servidor HTTP local (se salta si no está instalado) ---------------

@pytest.mark.lento
def test_descargar_de_verdad_desde_un_servidor_local(crear_trabajo, clip_sintetico, tmp_path):
    hace_falta("yt-dlp", "ffmpeg", "ffprobe")
    servir = tmp_path / "servir"
    servir.mkdir()
    shutil.copyfile(clip_sintetico, servir / "reel.mp4")
    manejador = functools.partial(http.server.SimpleHTTPRequestHandler, directory=str(servir))
    manejador.log_message = lambda *a, **k: None  # type: ignore[attr-defined]
    with socketserver.TCPServer(("127.0.0.1", 0), manejador) as servidor:
        threading.Thread(target=servidor.serve_forever, daemon=True).start()
        url = f"http://127.0.0.1:{servidor.server_address[1]}/reel.mp4"
        entrada = crear_trabajo("descargar", {}, {"url": url})
        proc, res = ejecutar_motor("descargar", entrada)
        servidor.shutdown()
    assert proc.returncode == 0, (proc.stderr, res)
    assert res["datos"]["duracion_s"] > 5 and (entrada.parent / res["archivos"][0]["ruta"]).is_file()


# --- simulación (MCLIPS_SIMULAR=1): no sale a internet ni llama a yt-dlp (N9, FR-045 de la simulación) --------

def lanzar_simulado(crear_trabajo, tmp_path, url, datos: Path):
    entorno = yt_dlp_falso(tmp_path, escribir=b"x")
    entrada = crear_trabajo("descargar", {}, {"url": url})
    proc, res = ejecutar_motor("descargar", entrada, {"PATH": entorno["PATH"], "MCLIPS_SIMULAR": "1", "MCLIPS_DATOS": str(datos)})
    return entrada, proc, res, Path(entorno["_ANOTADO"])


def test_en_simulacion_copia_el_video_de_ejemplo_de_la_carpeta_de_datos_sin_llamar_a_yt_dlp(crear_trabajo, clip_sintetico, tmp_path):
    hace_falta("ffprobe")
    datos = tmp_path / "datos"
    (datos / "simulacion").mkdir(parents=True)
    shutil.copyfile(clip_sintetico, datos / "simulacion" / "version-simulada.mp4")
    entrada, proc, res, anotado = lanzar_simulado(crear_trabajo, tmp_path, "https://www.instagram.com/reel/EJEMPLO/", datos)
    assert proc.returncode == 0, (proc.stderr, res)
    jsonschema.validate(res, esquema("resultado.schema.json"))
    assert not anotado.exists(), "en simulación no debe llamar a yt-dlp"
    assert [a["ruta"] for a in res["archivos"]] == ["salida/video.mp4"] and res["archivos"][0]["tipo"] == "video"
    assert (entrada.parent / "salida" / "video.mp4").read_bytes() == clip_sintetico.read_bytes()
    assert res["datos"]["simulado"] is True and res["datos"]["url"] == "https://www.instagram.com/reel/EJEMPLO/"
    assert 9 < res["datos"]["duracion_s"] < 11


@pytest.mark.parametrize("contenido", [None, b"video simulado: no es un mp4 real"])
def test_en_simulacion_sin_video_de_ejemplo_valido_genera_uno_corto_con_ffmpeg(crear_trabajo, tmp_path, contenido):
    hace_falta("ffmpeg", "ffprobe")
    datos = tmp_path / "datos"
    (datos / "simulacion").mkdir(parents=True)
    if contenido is not None:  # lo que deja la semilla si nadie puso un mp4 de verdad
        (datos / "simulacion" / "version-simulada.mp4").write_bytes(contenido)
    entrada, proc, res, anotado = lanzar_simulado(crear_trabajo, tmp_path, "https://www.instagram.com/reel/OTRO/", datos)
    assert proc.returncode == 0, (proc.stderr, res)
    assert not anotado.exists()
    assert res["datos"]["simulado"] is True and res["datos"]["duracion_s"] > 0
    assert (entrada.parent / "salida" / "video.mp4").stat().st_size > 1000


def test_en_simulacion_un_enlace_invalido_sigue_dando_url_invalida(crear_trabajo, tmp_path):
    _, proc, res, anotado = lanzar_simulado(crear_trabajo, tmp_path, "file:///etc/passwd", tmp_path / "datos")
    assert proc.returncode == 1 and res["error"]["codigo"] == "url_invalida" and not anotado.exists()


@pytest.mark.parametrize("url", ["http://127.0.0.1:8123/reel.mp4", "http://localhost:8123/reel.mp4"])
def test_en_simulacion_un_enlace_local_si_se_descarga(crear_trabajo, clip_sintetico, tmp_path, url):
    """El ensayo (cli/ensayo) va con MCLIPS_SIMULAR=1 y baja el reel con yt-dlp de un servidor local: eso no sale a internet."""
    hace_falta("ffprobe")
    entorno = yt_dlp_falso(tmp_path, copiar=clip_sintetico)
    entrada = crear_trabajo("descargar", {}, {"url": url})
    proc, res = ejecutar_motor("descargar", entrada, {"PATH": entorno["PATH"], "MCLIPS_SIMULAR": "1", "MCLIPS_DATOS": str(tmp_path / "datos")})
    assert proc.returncode == 0, (proc.stderr, res)
    assert Path(entorno["_ANOTADO"]).exists(), "un enlace local se baja con yt-dlp también en simulación"
    assert "simulado" not in res["datos"]
