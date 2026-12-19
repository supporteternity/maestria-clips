"""Motor descargar: baja un vídeo por enlace con yt-dlp a salida/video.<ext>.

    python3 motores/descargar/ejecutar.py --entrada <carpeta>/entrada.json

opciones.url: enlace http(s) a un vídeo público (reel, vídeo suelto…). Es el único motor que abre red (contracts/motores.md,
regla 2). No usa la configuración personal de yt-dlp, no baja listas y pone el enlace tras «--» para que nunca se lea como opción.
Las URL de Instagram caducan: si el enlace ya no vale, el error lo dice en español y deja el detalle técnico.

Simulación (MCLIPS_SIMULAR=1): no sale a internet ni llama a yt-dlp. Copia el vídeo de ejemplo de la carpeta de datos
(MCLIPS_DATOS/simulacion/version-simulada.mp4) si es un vídeo legible o, si no, genera uno corto con ffmpeg (testsrc2), y lo
anota con datos.simulado = true. Los enlaces a la propia máquina (127.0.0.1, localhost, ::1) sí se bajan con yt-dlp: no salen
a internet y el ensayo (cli/ensayo) baja así su reel de prueba.

Tope (M5-2): sin opciones.aceptar_grande, nada pasa de 5 GB: yt-dlp lleva --max-filesize y Drive se corta por
Content-Length o por lo ya leído. Error `archivo_grande`, como la subida (FR-046).

Google Drive (V2-FR-062): un enlace compartido (drive.google.com/file/d/<id>/view, open?id=, uc?id=) no pasa por yt-dlp:
se pide el archivo a drive.usercontent.google.com/download?id=<id>&export=download&confirm=t. Si Drive responde con su
aviso de «no se puede analizar en busca de virus» (archivos grandes), se sigue su formulario una vez. Si responde con
una página (inicia sesión) o con 403/404, el archivo no es público: error `drive_no_publico` con lo que hay que hacer.
MCLIPS_DRIVE_BASE cambia esa dirección solo por una de esta máquina (pruebas con respuestas grabadas).

Modo `fotogramas` (Competencia, diseño §6): opciones.items = [{id, video_url, imagen_url}] → salida/competencia-<id>.jpg
por reel, con un fotograma del segundo 1 del vídeo o, de reserva, su portada. La descarga solo va por https a los CDN de
la lista, valida cada salto y la IP (pública) y conecta a esa misma IP (contra el rebinding); ffmpeg nunca abre la red.
"""
from __future__ import annotations

import html
import http.client
import ipaddress
import os
import re
import shutil
import socket
import ssl
import subprocess
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from functools import partial
import urllib.error
import urllib.request
from pathlib import Path
from urllib.parse import parse_qs, urlencode, urlsplit

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from comun import motor  # noqa: E402

PROGRESO = re.compile(r"\[download\]\s+(\d+(?:\.\d+)?)%")
LARGO_MAXIMO = 2048
# Lo que escribe yt-dlp (urllib o requests) cuando el equipo no tiene red: no se resuelve el nombre o no hay ruta.
# Entonces el enlace no tiene la culpa y el error es `sin_conexion` (FR-045; mismo código que api-local.md, regla 22).
SIN_RED = re.compile(r"nodename nor servname provided|Temporary failure in name resolution|Name or service not known"
                     r"|getaddrinfo failed|Network is unreachable|No route to host", re.IGNORECASE)


def url_valida(valor: object) -> str:
    """Devuelve la URL limpia o lanza url_invalida. Solo http(s) con servidor, sin espacios ni forma de opción."""
    mensaje = "El enlace no es válido: tiene que empezar por http:// o https:// y llevar la dirección completa del vídeo."
    if not isinstance(valor, str):
        raise motor.ErrorMotor("url_invalida", mensaje, f"url no es texto: {type(valor).__name__}")
    url = valor.strip()
    try:
        partes = urlsplit(url)
        valida = (partes.scheme in ("http", "https") and bool(partes.hostname) and not re.search(r"\s", url)
                  and not url.startswith("-") and len(url) <= LARGO_MAXIMO)
    except ValueError:
        valida = False
    if not valida:
        raise motor.ErrorMotor("url_invalida", mensaje, f"url rechazada: {url[:200]!r}")
    return url


LOCALES = {"127.0.0.1", "localhost", "::1"}

BASE_DRIVE = "https://drive.usercontent.google.com"
ID_DRIVE = re.compile(r"^[A-Za-z0-9_-]{2,200}$")
NO_PUBLICO = ("Ese archivo de Google Drive no es público. En Drive, pulsa Compartir → Acceso general → «Cualquier persona "
              "con el enlace» y vuelve a pegar el enlace.")
CAMPO_OCULTO = re.compile(r'<input[^>]*type="hidden"[^>]*name="([^"]+)"[^>]*value="([^"]*)"', re.IGNORECASE)
ACCION_FORM = re.compile(r'<form[^>]*id="download-form"[^>]*action="([^"]+)"', re.IGNORECASE)
TROZO = 1024 * 1024
# M5-2: el mismo tope de 5 GB que la app (AVISO_ARCHIVO_GRANDE_BYTES, FR-046), pero mirado al bajar y no después:
# un enlace a un vídeo de 40 GB llenaba el disco. Con opciones.aceptar_grande no hay tope. MCLIPS_PRUEBA_TOPE_BYTES: pruebas.
TOPE_BYTES = 5 * 1024 ** 3
MAS_DEL_TOPE = re.compile(r"larger than max-filesize \((\d+) bytes")


def tope(ctx: motor.Contexto) -> int | None:
    if ctx.opciones.get("aceptar_grande") is True:
        return None
    return int(os.environ.get("MCLIPS_PRUEBA_TOPE_BYTES") or TOPE_BYTES)


def archivo_grande(bytes_: int | None) -> motor.ErrorMotor:
    """El mismo código y forma de mensaje que brutos.ts: la pantalla pide confirmar y reenvía con aceptar_grande."""
    peso = f"pesa {bytes_ / 1024 ** 3:.1f} GB, ".replace(".", ",") if bytes_ else "pesa "
    return motor.ErrorMotor("archivo_grande", f"El vídeo {peso}más de 5 GB: tardará bastante y ocupará mucho. Si quieres "
                            "guardarlo igualmente, vuelve a intentarlo aceptando el tamaño.", f"tope de descarga: {bytes_} bytes")


def id_de_drive(url: str) -> str | None:
    """El id del archivo de un enlace compartido de Google Drive; None si el enlace no es de un archivo de Drive."""
    partes = urlsplit(url)
    if partes.hostname not in ("drive.google.com", "docs.google.com"):
        return None
    m = re.match(r"^/file/d/([^/]+)", partes.path)
    ident = m.group(1) if m else (parse_qs(partes.query).get("id", [None])[0] if partes.path in ("/open", "/uc") else None)
    return ident if ident and ID_DRIVE.match(ident) else None


def base_drive() -> str:
    """Dirección de descarga de Drive. MCLIPS_DRIVE_BASE solo vale si es de esta máquina (pruebas grabadas)."""
    otra = (os.environ.get("MCLIPS_DRIVE_BASE") or "").strip().rstrip("/")
    return otra if otra and urlsplit(otra).hostname in LOCALES else BASE_DRIVE


def _pedir(url: str):
    peticion = urllib.request.Request(url, headers={"User-Agent": "MaestriaClips/2"})
    try:
        return urllib.request.urlopen(peticion, timeout=30)  # noqa: S310 (solo http(s): base fija o local)
    except urllib.error.HTTPError as e:
        if e.code in (401, 403, 404):
            raise motor.ErrorMotor("drive_no_publico", NO_PUBLICO, f"Drive respondió {e.code} a {url}")
        raise motor.ErrorMotor("descarga_fallida", "No se pudo descargar el vídeo de Google Drive. Vuelve a intentarlo.",
                               f"Drive respondió {e.code} a {url}")
    except (urllib.error.URLError, OSError) as e:
        raise motor.ErrorMotor("sin_conexion", "Sin conexión a internet: no se pudo descargar el vídeo. "
                               "Revisa la conexión y vuelve a intentarlo.", f"{type(e).__name__}: {e}")


def _formulario_de_aviso(pagina: str, base: str) -> str | None:
    """La dirección para seguir el aviso de virus de Drive (con su uuid), o None si la página no es ese aviso."""
    accion = ACCION_FORM.search(pagina)
    if not accion:
        return None
    campos = {html.unescape(k): html.unescape(v) for k, v in CAMPO_OCULTO.findall(pagina)}
    if "uuid" not in campos or "id" not in campos:
        return None
    destino = html.unescape(accion.group(1))
    # solo se sigue hacia la misma base de descarga (nunca a otra web que diga la página)
    if not destino.startswith(base + "/"):
        destino = f"{base}/download"
    return f"{destino}?{urlencode(campos)}"


def descargar_de_drive(ctx: motor.Contexto, url: str, ident: str) -> None:
    base = base_drive()
    direccion = f"{base}/download?{urlencode({'id': ident, 'export': 'download', 'confirm': 't'})}"
    borrar_restos(ctx)
    inicio = time.monotonic()
    ctx.progreso(0.02, "descargando")
    for _ in range(2):  # la segunda vuelta solo si Drive manda su aviso de virus
        respuesta = _pedir(direccion)
        tipo = (respuesta.headers.get("Content-Type") or "").lower()
        if not tipo.startswith("text/html"):
            break
        pagina = respuesta.read(512 * 1024).decode("utf-8", errors="replace")
        siguiente = _formulario_de_aviso(pagina, base)
        if siguiente is None:
            raise motor.ErrorMotor("drive_no_publico", NO_PUBLICO, f"Drive devolvió una página ({tipo}) para el id {ident}")
        direccion = siguiente
    else:
        raise motor.ErrorMotor("drive_no_publico", NO_PUBLICO, f"Drive repitió el aviso para el id {ident}")
    video = ctx.salida / "video.mp4"
    total = int(respuesta.headers.get("Content-Length") or 0)
    maximo = tope(ctx)
    if maximo is not None and total > maximo:
        raise archivo_grande(total)
    leido = 0
    try:
        with open(video, "wb") as f:
            while trozo := respuesta.read(TROZO):
                f.write(trozo)
                leido += len(trozo)
                if maximo is not None and leido > maximo:
                    raise archivo_grande(None)
                if total:
                    ctx.progreso(0.02 + 0.9 * leido / total, "descargando")
    except motor.ErrorMotor:
        video.unlink(missing_ok=True)
        raise
    except OSError as e:
        video.unlink(missing_ok=True)
        raise motor.fallo_externo("descarga_fallida", "No se pudo guardar el vídeo de Google Drive.", f"{e!r}", e)
    ctx.medir("descargar", inicio)
    try:
        duracion = motor.duracion_s(video)
    except motor.ErrorMotor:
        video.unlink(missing_ok=True)
        raise
    ctx.anadir_archivo(video, "video")
    ctx.datos.update({"url": url, "duracion_s": duracion, "fuente": "drive"})


def simulado(ctx: motor.Contexto, url: str) -> None:
    """Deja salida/video.mp4 sin red: el vídeo de ejemplo de la carpeta de datos o uno de prueba de 5 s."""
    video = ctx.salida / "video.mp4"
    ejemplo = Path(os.environ.get("MCLIPS_DATOS") or "datos") / "simulacion" / "version-simulada.mp4"
    duracion = None
    if ejemplo.is_file():
        shutil.copyfile(ejemplo, video)
        try:
            duracion = motor.duracion_s(video)
        except motor.ErrorMotor:  # la semilla deja un texto si nadie puso un mp4 de verdad
            duracion = None
    if duracion is None:
        motor.correr(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "testsrc2=size=360x640:rate=30", "-t", "5",
                      "-c:v", "libx264", "-pix_fmt", "yuv420p", str(video)],
                     "video_ilegible", "No se pudo preparar el vídeo de ejemplo de la simulación.")
        duracion = motor.duracion_s(video)
    ctx.progreso(0.92, "descargando")
    ctx.anadir_archivo(video, "video")
    ctx.datos.update({"url": url, "duracion_s": duracion, "simulado": True})


def borrar_restos(ctx: motor.Contexto) -> None:
    """Borra los video.* que dejó otra ejecución en la salida de ESTE trabajo: yt-dlp daría por bueno un video.mp4
    viejo, y un video.mkv viejo iría antes que el nuevo al elegir el archivo. Nunca borra fuera de la carpeta del
    trabajo."""
    salida = ctx.salida.resolve()
    if not salida.is_relative_to(ctx.carpeta.resolve()):
        return
    for viejo in salida.glob("video.*"):
        if viejo.is_symlink() or viejo.is_file():  # de un enlace se borra el enlace, nunca su destino
            viejo.unlink()


# --- modo fotogramas ------------------------------------------------------------------------------------------------

# Confirmada en la prueba real T15 (19-dic): desde Europa TikTok sirve desde tiktokcdn-eu.com y tiktokv.eu. Si aparece
# un CDN nuevo, se añade aquí.
CDN_PERMITIDOS = ("cdninstagram.com", "fbcdn.net", "tiktokcdn.com", "tiktokcdn-us.com", "tiktokcdn-eu.com", "tiktokv.com",
                  "tiktokv.eu", "byteoversea.com")
TOPE_VIDEO = 3_000_001  # lo que pide el rango 0-3000000, aunque el servidor no le haga caso
TOPE_IMAGEN = 5 * 1024 * 1024
TIEMPO_S = 10
SALTOS_MAX = 3
NAT64 = ipaddress.ip_network("64:ff9b::/96")
ID_ITEM = re.compile(r"^[0-9A-Za-z_]{1,100}$")


class DescargaRechazada(Exception):
    """La descarga no se hace (o se deja) porque no es segura o no salió bien."""


def resolver(host: str) -> list[str]:
    return sorted({d[4][0] for d in socket.getaddrinfo(host, 443, proto=socket.IPPROTO_TCP)})


def resolver_a_tiempo(host: str, segundos: float) -> list[str]:
    """getaddrinfo no se puede cortar: se espera en un hilo aparte como mucho lo que le queda al plazo."""
    caja: list = []

    def resolver_() -> None:
        try:
            caja.append(resolver(host))
        except Exception as e:  # noqa: BLE001 (se relanza en el hilo que espera)
            caja.append(e)

    hilo = threading.Thread(target=resolver_, daemon=True)
    hilo.start()
    hilo.join(max(segundos, 0))
    if not caja:
        raise DescargaRechazada(f"{host} no resuelve a tiempo")
    if isinstance(caja[0], Exception):
        raise caja[0]
    return caja[0]


def abrir_socket(ip: str, puerto: int, host: str, timeout: float) -> socket.socket:
    """Conecta a la IP ya validada y abre TLS con el nombre (SNI y certificado del nombre, no de la IP)."""
    crudo = socket.create_connection((ip, puerto), timeout)
    try:
        # el saludo TLS se hace al primer envío, ya con el socket anotado: así el tope total también lo corta
        return ssl.create_default_context().wrap_socket(crudo, server_hostname=host, do_handshake_on_connect=False)
    except BaseException:
        crudo.close()
        raise


def ip_publica(ip: str) -> bool:
    dir_ = ipaddress.ip_address(ip.split("%")[0])
    if isinstance(dir_, ipaddress.IPv6Address) and dir_.ipv4_mapped:
        dir_ = dir_.ipv4_mapped
    elif dir_ in NAT64:  # 64:ff9b::/96 lleva dentro la IPv4 a la que traduce
        dir_ = ipaddress.IPv4Address(int(dir_) & 0xFFFFFFFF)
    return dir_.is_global and not dir_.is_multicast


def comprobar_url(url: str) -> None:
    """Solo https, sin usuario, puerto 443 y un host de la lista (o un subdominio suyo)."""
    try:
        partes = urlsplit(url)
        host, puerto = (partes.hostname or "").rstrip("."), partes.port
        host.encode("idna")  # un host que idna no codifica (etiqueta vacía o larga) haría saltar a getaddrinfo
    except ValueError as e:
        raise DescargaRechazada(f"URL rara: {e}") from e
    if partes.scheme != "https" or partes.username or partes.password or puerto not in (None, 443):
        raise DescargaRechazada(f"no es https al puerto 443: {url[:200]!r}")
    if not any(host == d or host.endswith("." + d) for d in CDN_PERMITIDOS):
        raise DescargaRechazada(f"host fuera de la lista: {host!r}")


class _Plazo:
    """Tope total de una descarga: al vencer cierra todos sus sockets, y así corta cualquier lectura que espere."""

    def __init__(self, segundos: float) -> None:
        self.fin = time.monotonic() + segundos
        self.vencido = threading.Event()
        self.sockets: list[socket.socket] = []
        self.reloj = threading.Timer(segundos, self.vencer)
        self.reloj.daemon = True
        self.reloj.start()

    def anotar(self, sock: socket.socket) -> None:
        self.sockets.append(sock)
        if self.vencido.is_set():
            self.vencer()

    def vencer(self) -> None:
        self.vencido.set()
        for sock in self.sockets:
            try:
                sock.shutdown(socket.SHUT_RDWR)
            except OSError:
                pass


class _Conexion(http.client.HTTPConnection):
    """Resuelve una sola vez, exige que todas las IP sean públicas y conecta a esa IP (nunca vuelve a resolver)."""
    default_port = 443

    def __init__(self, *args, plazo: _Plazo, **kwargs) -> None:
        super().__init__(*args, **kwargs)
        self.plazo = plazo

    def connect(self) -> None:
        comprobar_url(f"https://{self.host}:{self.port}/")
        try:
            ips = resolver_a_tiempo(self.host, self.plazo.fin - time.monotonic())
        except OSError as e:
            raise DescargaRechazada(f"no resuelve {self.host}: {e}") from e
        if not ips or not all(ip_publica(ip) for ip in ips):
            raise DescargaRechazada(f"{self.host} no resuelve solo a IP públicas: {ips}")
        # el reloj no puede cortar un connect en curso (el socket aún no está anotado): solo espera lo que queda
        restante = self.plazo.fin - time.monotonic()
        if self.plazo.vencido.is_set() or restante <= 0:
            raise DescargaRechazada("se acabó el tiempo")
        self.sock = abrir_socket(ips[0], self.port, self.host, min(self.timeout, restante))
        self.plazo.anotar(self.sock)


class _Https(urllib.request.AbstractHTTPHandler):
    def __init__(self, plazo: _Plazo) -> None:
        super().__init__()
        self.plazo = plazo

    def https_open(self, req):
        return self.do_open(partial(_Conexion, plazo=self.plazo), req)

    https_request = urllib.request.AbstractHTTPHandler.do_request_


class _Saltos(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        # urllib solo para un bucle a la 5.ª vuelta: aquí se cuentan todos los saltos, repetidos o no
        if sum(getattr(req, "redirect_dict", {}).values()) >= SALTOS_MAX:
            raise DescargaRechazada(f"más de {SALTOS_MAX} saltos")
        comprobar_url(newurl)
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def bajar_seguro(url: str, destino: Path, tope: int, imagen: bool = False) -> None:
    """Baja como mucho `tope` bytes en TIEMPO_S en total (saltos, cabeceras y cuerpo). Vídeo: se corta y vale lo leído.
    Imagen: se pide sin rango y tiene que ser image/* y entera, o no vale."""
    comprobar_url(url)
    plazo = _Plazo(TIEMPO_S)
    try:
        _bajar(url, destino, tope, imagen, plazo)
    finally:
        plazo.reloj.cancel()


def _bajar(url: str, destino: Path, tope: int, imagen: bool, plazo: _Plazo) -> None:
    # sin build_opener: así no hay http:, file:, ftp: ni proxy del entorno (que se saltaría la IP validada)
    abridor = urllib.request.OpenerDirector()
    for manejador in (_Https(plazo), _Saltos(), urllib.request.HTTPDefaultErrorHandler(),
                      urllib.request.HTTPErrorProcessor()):
        abridor.add_handler(manejador)
    cabeceras = {"User-Agent": "Mozilla/5.0"}
    if not imagen:
        cabeceras["Range"] = f"bytes=0-{TOPE_VIDEO - 1}"
    peticion = urllib.request.Request(url, headers=cabeceras)
    try:
        respuesta = abridor.open(peticion, timeout=TIEMPO_S)
    except (urllib.error.URLError, OSError, http.client.HTTPException) as e:
        raise DescargaRechazada(f"{type(e).__name__}: {e}") from e
    with respuesta:
        if imagen and not (respuesta.headers.get("Content-Type") or "").lower().startswith("image/"):
            raise DescargaRechazada(f"no es una imagen: {respuesta.headers.get('Content-Type')!r}")
        leido, completo = 0, False
        try:
            with open(destino, "wb") as f:
                while not plazo.vencido.is_set() and leido < tope:
                    trozo = respuesta.read1(min(65536, tope - leido))
                    if not trozo:
                        # read1 no avisa si el servidor cierra antes del Content-Length: lo dice lo que queda por leer
                        completo = not plazo.vencido.is_set() and not respuesta.length
                        break
                    f.write(trozo)
                    leido += len(trozo)
                if imagen and not completo and (leido < tope or respuesta.read1(1)):
                    raise DescargaRechazada("la imagen pasa de su tope o tarda demasiado")
        except DescargaRechazada:
            destino.unlink(missing_ok=True)
            raise
        except (OSError, http.client.HTTPException) as e:
            # un recv que esperó TIEMPO_S también es tiempo agotado (puede ganarle por poco al reloj del plazo)
            if (plazo.vencido.is_set() or isinstance(e, TimeoutError)) and not imagen and leido:
                return  # el vídeo cortado por tiempo vale con lo leído
            destino.unlink(missing_ok=True)
            raise DescargaRechazada(f"{type(e).__name__}: {e}") from e


def sacar_fotograma(origen: Path, destino: Path, imagen: bool) -> None:
    """ffmpeg solo lee el archivo local: protocolo file y formato fijo (ni listas HLS ni concat que abran otra cosa)."""
    formato = ["-f", "image2pipe"] if imagen else ["-ss", "1", "-f", "mov"]
    motor.correr(["ffmpeg", "-v", "error", "-y", "-protocol_whitelist", "file", *formato, "-i", str(origen),
                  "-frames:v", "1", "-vf", "scale=360:-2", "-q:v", "4", str(destino)],
                 "video_ilegible", "No se pudo sacar el fotograma.", timeout=30)
    if not destino.is_file() or destino.stat().st_size == 0:
        raise DescargaRechazada("ffmpeg no dejó fotograma")


def fotograma_simulado(destino: Path) -> None:
    motor.correr(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "testsrc2=size=360x640", "-frames:v", "1",
                  str(destino)], "video_ilegible", "No se pudo preparar el fotograma de la simulación.")


def un_fotograma(item: dict, temporal: Path, salida: Path, simular: bool) -> str | None:
    """'video', 'imagen' o None. Nunca lanza: un reel que falla no tumba a los demás."""
    ident = item["id"]
    destino = salida / f"competencia-{ident}.jpg"
    for origen, url, tope_, imagen in (("video", item.get("video_url"), TOPE_VIDEO, False),
                                        ("imagen", item.get("imagen_url"), TOPE_IMAGEN, True)):
        if not isinstance(url, str) or not url:
            continue
        if simular:
            fotograma_simulado(destino)
            return origen
        bajado = temporal / f"{ident}-{origen}"
        try:
            bajar_seguro(url, bajado, tope_, imagen)
            sacar_fotograma(bajado, destino, imagen)
            return origen
        except (DescargaRechazada, motor.ErrorMotor, OSError, ValueError, subprocess.SubprocessError):
            destino.unlink(missing_ok=True)
        finally:
            bajado.unlink(missing_ok=True)
    return None


def fotogramas(ctx: motor.Contexto) -> None:
    items = ctx.opciones.get("items")
    if not isinstance(items, list) or not all(isinstance(i, dict) for i in items):
        raise motor.ErrorMotor("entrada_invalida", "La lista de reels no es válida.", "opciones.items no es una lista de objetos")
    simular = os.environ.get("MCLIPS_SIMULAR") == "1"
    validos: dict[str, dict] = {}
    for item in items:
        ident = item.get("id")
        if isinstance(ident, str) and ID_ITEM.match(ident):
            validos.setdefault(ident, item)  # un id repetido se hace una vez
    temporal = ctx.carpeta / "tmp-fotogramas"
    temporal.mkdir(exist_ok=True)
    inicio = time.monotonic()
    try:
        with ThreadPoolExecutor(max_workers=4) as hilos:
            hechos = dict(zip(validos, hilos.map(lambda it: un_fotograma(it, temporal, ctx.salida, simular),
                                                 validos.values())))
    finally:
        shutil.rmtree(temporal, ignore_errors=True)
    ctx.medir("fotogramas", inicio)
    resultado: dict[str, str | None] = {}
    for item in items:
        ident = str(item.get("id"))
        resultado[ident] = hechos.get(ident)
        if resultado[ident] and ident in validos:
            ctx.anadir_archivo(ctx.salida / f"competencia-{ident}.jpg", "imagen")
            validos.pop(ident)
    ctx.datos["fotogramas"] = resultado
    if simular:
        ctx.datos["simulado"] = True


def trabajo(ctx: motor.Contexto) -> None:
    if ctx.opciones.get("modo") == "fotogramas":
        fotogramas(ctx)
        return
    url = url_valida(ctx.opciones.get("url"))
    ident = id_de_drive(url)
    if os.environ.get("MCLIPS_SIMULAR") == "1" and urlsplit(url).hostname not in LOCALES:
        simulado(ctx, url)
        if ident:
            ctx.datos["fuente"] = "drive"
        return
    if ident:
        descargar_de_drive(ctx, url, ident)
        return
    motor.exigir_programa("yt-dlp")
    borrar_restos(ctx)
    inicio = time.monotonic()
    ctx.progreso(0.02, "descargando")
    proc = subprocess.Popen(
        ["yt-dlp", "--ignore-config", "--no-playlist", "--newline", "--socket-timeout", "30", "--retries", "3",
         "--force-overwrites",
         *(["--max-filesize", str(maximo)] if (maximo := tope(ctx)) is not None else []),
         "-f", "b[ext=mp4]/bv*+ba/b", "--merge-output-format", "mp4",
         "-o", str(ctx.salida / "video.%(ext)s"), "--", url],
        stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, errors="replace")
    assert proc.stdout is not None
    cola: list[str] = []  # salida y errores juntos (así ninguna tubería se llena); solo se guarda el final
    for linea in proc.stdout:
        cola = (cola + [linea])[-40:]
        m = PROGRESO.search(linea)
        if m:
            ctx.progreso(0.02 + 0.9 * float(m.group(1)) / 100, "descargando")
    proc.wait()
    archivos = sorted(p for p in ctx.salida.glob("video.*") if p.suffix not in (".part", ".ytdl", ".temp"))
    grande = MAS_DEL_TOPE.search("".join(cola))
    if grande:  # yt-dlp no lo trata como error: sale sin archivo y solo lo dice en la salida
        for resto in ctx.salida.glob("video.*"):
            resto.unlink(missing_ok=True)
        raise archivo_grande(int(grande.group(1)))
    if proc.returncode != 0 and SIN_RED.search("".join(cola)):
        raise motor.ErrorMotor("sin_conexion", "Sin conexión a internet: no se pudo descargar el vídeo. "
                               "Revisa la conexión y vuelve a intentarlo.",
                               f"yt-dlp salió con {proc.returncode}: {''.join(cola).strip()[-2000:]}")
    if proc.returncode != 0 or not archivos:
        raise motor.fallo_externo("descarga_fallida",
                                  "No se pudo descargar el vídeo. El enlace puede haber caducado, no ser público o no ser de un vídeo.",
                                  f"yt-dlp salió con {proc.returncode}: {''.join(cola).strip()[-2000:]}", "".join(cola))
    ctx.medir("descargar", inicio)
    video = archivos[0]
    duracion = motor.duracion_s(video)  # si no es un vídeo (p. ej. una página de «inicia sesión») lanza video_ilegible
    ctx.anadir_archivo(video, "video")
    ctx.datos.update({"url": url, "duracion_s": duracion})


if __name__ == "__main__":
    sys.exit(motor.ejecutar("descargar", trabajo))
