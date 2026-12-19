"""Modo `fotogramas` del motor descargar (diseño de Competencia §6): la foto del gancho de cada reel.

Sin red real: un servidor HTTP local hace de CDN, el resolvedor de nombres es falso (da IP públicas o privadas a
voluntad) y `abrir_socket` se cambia por uno que conecta al servidor local y anota a qué IP le pidieron conectar.
"""
from __future__ import annotations

import http.server
import importlib.util
import io
import json
import socket
import socketserver
import ssl
import subprocess
import threading
import time
from pathlib import Path

import jsonschema
import pytest

from conftest import ejecutar_motor, esquema, hace_falta

AQUI = Path(__file__).resolve().parent
_spec = importlib.util.spec_from_file_location("descargar_ejecutar", AQUI.parent / "ejecutar.py")
mod = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(mod)
ABRIR_SOCKET_REAL = mod.abrir_socket

DIEZ_MB = 10 * 1024 * 1024


@pytest.fixture(scope="module")
def imagen_jpg(tmp_path_factory) -> bytes:
    hace_falta("ffmpeg")
    ruta = tmp_path_factory.mktemp("img") / "portada.jpg"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "testsrc2=size=200x356", "-frames:v", "1",
                    str(ruta)], check=True)
    return ruta.read_bytes()


@pytest.fixture()
def cdn(clip_sintetico, imagen_jpg, monkeypatch):
    """Servidor local que hace de CDN y resolvedor falso. Devuelve un objeto con lo pedido y las IP conectadas."""
    video = clip_sintetico.read_bytes()
    estado = type("Estado", (), {})()
    estado.pedidas, estado.conectadas, estado.rangos = [], [], []

    class Manejador(http.server.BaseHTTPRequestHandler):
        def log_message(self, *a):
            pass

        def do_GET(self):  # noqa: N802
            estado.pedidas.append((self.headers.get("Host"), self.path))
            estado.rangos.append(self.headers.get("Range"))
            ruta = self.path.split("?")[0]
            saltos = {"/a-local": "https://127.0.0.1/video.mp4", "/a-meta": "https://169.254.169.254/latest/meta-data",
                      "/a-fuera": "https://malo.example.com/video.mp4", "/a-http": "http://a.cdninstagram.com/video.mp4",
                      "/a-bien": "https://b.fbcdn.net/video.mp4", "/a-privado": "https://privado.cdninstagram.com/video.mp4",
                      "/bucle": "https://a.cdninstagram.com/bucle"}
            if ruta in saltos:
                self.send_response(302)
                self.send_header("Location", saltos[ruta])
                self.send_header("Content-Length", "0")
                self.end_headers()
                return
            if ruta == "/video.mp4":
                return self.responder("video/mp4", video)
            if ruta == "/grande":  # 10 MB sin hacer caso del rango
                self.send_response(200)
                self.send_header("Content-Type", "video/mp4")
                self.send_header("Content-Length", str(DIEZ_MB))
                self.end_headers()
                trozo = b"\0" * 65536
                try:
                    for _ in range(DIEZ_MB // len(trozo)):
                        self.wfile.write(trozo)
                except OSError:
                    pass
                return
            if ruta == "/lento":
                self.send_response(200)
                self.send_header("Content-Type", "video/mp4")
                self.end_headers()
                try:
                    for _ in range(100):
                        self.wfile.write(b"x" * 10)
                        self.wfile.flush()
                        time.sleep(0.2)
                except OSError:
                    pass
                return
            if ruta == "/cabeceras-lentas":  # cabeceras de 1 en 1 byte: cada recv llega a tiempo, el total no
                try:
                    for byte in b"HTTP/1.1 200 OK\r\nContent-Type: video/mp4\r\nX-Relleno: " + b"x" * 200:
                        self.wfile.write(bytes([byte]))
                        self.wfile.flush()
                        time.sleep(0.1)
                except OSError:
                    pass
                return
            if ruta == "/parado":  # un trozo y luego nada
                self.send_response(200)
                self.send_header("Content-Type", "video/mp4")
                self.send_header("Content-Length", "100000")
                self.end_headers()
                try:
                    self.wfile.write(b"y" * 500)
                    self.wfile.flush()
                    time.sleep(15)
                except OSError:
                    pass
                return
            if ruta == "/portada-cortada.jpg":  # promete 10000 bytes, manda 3000 y cierra
                self.send_response(200)
                self.send_header("Content-Type", "image/jpeg")
                self.send_header("Content-Length", "10000")
                self.end_headers()
                self.wfile.write(imagen_jpg[:3000])
                self.close_connection = True
                return
            if ruta == "/portada.jpg":
                return self.responder("image/jpeg", imagen_jpg)
            if ruta == "/pagina":
                return self.responder("text/html", b"<html>hola</html>")
            if ruta == "/roto.mp4":
                return self.responder("video/mp4", b"no es un video")
            self.responder("text/plain", b"no", 404)

        def responder(self, tipo, cuerpo, codigo=200):
            self.send_response(codigo)
            self.send_header("Content-Type", tipo)
            self.send_header("Content-Length", str(len(cuerpo)))
            self.end_headers()
            try:
                self.wfile.write(cuerpo)
            except OSError:
                pass

    class Servidor(socketserver.ThreadingMixIn, http.server.HTTPServer):
        daemon_threads = True

    estado.servidor_clase = Servidor
    estado.manejador = Manejador
    servidor = Servidor(("127.0.0.1", 0), Manejador)
    puerto = servidor.server_address[1]
    hilo = threading.Thread(target=servidor.serve_forever, daemon=True)
    hilo.start()

    nombres = {"a.cdninstagram.com": ["157.240.1.10"], "b.fbcdn.net": ["157.240.1.11"],
               "c.tiktokcdn.com": ["23.1.2.3"], "privado.cdninstagram.com": ["10.0.0.5"],
               "mezcla.cdninstagram.com": ["157.240.1.12", "192.168.1.1"]}
    rebind = iter([["157.240.1.13"], ["127.0.0.1"], ["127.0.0.1"]])

    def resolver(host):
        if host == "rebind.cdninstagram.com":
            return next(rebind)
        if host not in nombres:
            raise OSError(f"no resuelve {host}")
        return nombres[host]

    def abrir_socket(ip, puerto_, host, timeout):
        estado.conectadas.append((ip, host, puerto_))
        return socket.create_connection(("127.0.0.1", puerto), timeout)

    monkeypatch.setattr(mod, "resolver", resolver)
    monkeypatch.setattr(mod, "abrir_socket", abrir_socket)
    monkeypatch.delenv("MCLIPS_SIMULAR", raising=False)
    yield estado
    servidor.shutdown()
    servidor.server_close()


# --- descarga segura -------------------------------------------------------------------------------------------------

@pytest.mark.parametrize("url", [
    "http://a.cdninstagram.com/video.mp4",
    "file:///etc/passwd",
    "ftp://a.cdninstagram.com/video.mp4",
    "https://malo.example.com/video.mp4",
    "https://cdninstagram.com.malo.example.com/video.mp4",
    "https://127.0.0.1/video.mp4",
    "https://privado.cdninstagram.com/video.mp4",
    "https://mezcla.cdninstagram.com/video.mp4",
])
def test_rechaza_esquema_host_fuera_de_lista_e_ip_privada(cdn, tmp_path, url):
    with pytest.raises(mod.DescargaRechazada):
        mod.bajar_seguro(url, tmp_path / "x", mod.TOPE_VIDEO)
    assert not any(ip.startswith(("10.", "127.", "192.168.")) for ip, *_ in cdn.conectadas)
    assert not (tmp_path / "x").exists()


@pytest.mark.parametrize("url", ["https://a..cdninstagram.com/v.mp4", f"https://{'x' * 64}.cdninstagram.com/v.mp4"])
def test_host_mal_formado_se_rechaza_sin_escapar_otro_error(tmp_path, url):
    # sin el CDN falso: el resolvedor real tropieza con idna antes de cualquier DNS
    with pytest.raises(mod.DescargaRechazada):
        mod.bajar_seguro(url, tmp_path / "x", mod.TOPE_VIDEO)


def test_baja_de_un_host_permitido_con_rango_y_conecta_a_la_ip_validada(cdn, tmp_path, clip_sintetico):
    mod.bajar_seguro("https://a.cdninstagram.com/video.mp4", tmp_path / "x", mod.TOPE_VIDEO)
    assert (tmp_path / "x").read_bytes() == clip_sintetico.read_bytes()
    assert cdn.conectadas == [("157.240.1.10", "a.cdninstagram.com", 443)]
    assert cdn.pedidas[0][0] == "a.cdninstagram.com"
    assert cdn.rangos[0] == "bytes=0-3000000"


@pytest.mark.parametrize("salto", ["/a-local", "/a-meta", "/a-fuera", "/a-http", "/a-privado"])
def test_redireccion_a_sitio_no_permitido_se_rechaza(cdn, tmp_path, salto):
    with pytest.raises(mod.DescargaRechazada):
        mod.bajar_seguro(f"https://a.cdninstagram.com{salto}", tmp_path / "x", mod.TOPE_VIDEO)
    assert [ip for ip, *_ in cdn.conectadas] == ["157.240.1.10"]  # nunca conectó al destino del salto
    assert len(cdn.pedidas) == 1


def test_redireccion_permitida_se_sigue_validando_el_nuevo_host(cdn, tmp_path, clip_sintetico):
    mod.bajar_seguro("https://a.cdninstagram.com/a-bien", tmp_path / "x", mod.TOPE_VIDEO)
    assert (tmp_path / "x").read_bytes() == clip_sintetico.read_bytes()
    assert [(ip, host) for ip, host, _ in cdn.conectadas] == [("157.240.1.10", "a.cdninstagram.com"),
                                                             ("157.240.1.11", "b.fbcdn.net")]
    assert cdn.rangos == ["bytes=0-3000000"] * 2


def test_mas_de_3_saltos_se_rechaza(cdn, tmp_path):
    with pytest.raises(mod.DescargaRechazada):
        mod.bajar_seguro("https://a.cdninstagram.com/bucle", tmp_path / "x", mod.TOPE_VIDEO)
    assert len(cdn.pedidas) <= 4


def test_rebinding_nunca_conecta_a_la_ip_privada(cdn, tmp_path, clip_sintetico):
    mod.bajar_seguro("https://rebind.cdninstagram.com/video.mp4", tmp_path / "x", mod.TOPE_VIDEO)
    assert (tmp_path / "x").read_bytes() == clip_sintetico.read_bytes()
    assert [ip for ip, *_ in cdn.conectadas] == ["157.240.1.13"]


def test_respuesta_de_10_mb_sin_rango_se_corta_en_3_mb(cdn, tmp_path):
    mod.bajar_seguro("https://a.cdninstagram.com/grande", tmp_path / "x", mod.TOPE_VIDEO)
    assert (tmp_path / "x").stat().st_size == mod.TOPE_VIDEO <= 3_000_001


def test_servidor_lento_se_corta_por_tiempo(cdn, tmp_path, monkeypatch):
    monkeypatch.setattr(mod, "TIEMPO_S", 1)
    inicio = time.monotonic()
    mod.bajar_seguro("https://a.cdninstagram.com/lento", tmp_path / "x", mod.TOPE_VIDEO)
    assert time.monotonic() - inicio < 3
    assert (tmp_path / "x").stat().st_size < 1000


def test_cabeceras_gota_a_gota_se_cortan_en_el_tope_total(cdn, tmp_path, monkeypatch):
    monkeypatch.setattr(mod, "TIEMPO_S", 1)
    inicio = time.monotonic()
    with pytest.raises(mod.DescargaRechazada):
        mod.bajar_seguro("https://a.cdninstagram.com/cabeceras-lentas", tmp_path / "x", mod.TOPE_VIDEO)
    assert time.monotonic() - inicio < 2
    assert not (tmp_path / "x").exists()


def test_dns_que_no_responde_entra_en_el_tope_total(cdn, tmp_path, monkeypatch):
    monkeypatch.setattr(mod, "TIEMPO_S", 1)
    monkeypatch.setattr(mod, "resolver", lambda host: time.sleep(4) or ["157.240.1.10"])
    inicio = time.monotonic()
    with pytest.raises(mod.DescargaRechazada):
        mod.bajar_seguro("https://a.cdninstagram.com/video.mp4", tmp_path / "x", mod.TOPE_VIDEO)
    assert time.monotonic() - inicio < 2
    assert cdn.conectadas == []


def test_cuerpo_parado_se_corta_en_el_tope_total_y_vale_lo_leido(cdn, tmp_path, monkeypatch):
    monkeypatch.setattr(mod, "TIEMPO_S", 1)
    inicio = time.monotonic()
    mod.bajar_seguro("https://a.cdninstagram.com/parado", tmp_path / "x", mod.TOPE_VIDEO)
    assert time.monotonic() - inicio < 2
    assert (tmp_path / "x").read_bytes() == b"y" * 500


def test_imagen_cortada_por_tiempo_no_vale(cdn, tmp_path, monkeypatch):
    monkeypatch.setattr(mod, "TIEMPO_S", 1)
    with pytest.raises(mod.DescargaRechazada):
        mod.bajar_seguro("https://a.cdninstagram.com/parado", tmp_path / "x", mod.TOPE_IMAGEN, imagen=True)
    assert not (tmp_path / "x").exists()


def test_imagen_cortada_por_el_servidor_no_vale(cdn, tmp_path):
    with pytest.raises(mod.DescargaRechazada):
        mod.bajar_seguro("https://a.cdninstagram.com/portada-cortada.jpg", tmp_path / "x", mod.TOPE_IMAGEN, imagen=True)
    assert not (tmp_path / "x").exists()


def test_la_imagen_se_pide_entera_sin_rango(cdn, tmp_path):
    mod.bajar_seguro("https://a.cdninstagram.com/portada.jpg", tmp_path / "i", mod.TOPE_IMAGEN, imagen=True)
    assert cdn.rangos == [None]


@pytest.mark.parametrize("ip", ["64:ff9b::7f00:1", "64:ff9b::a9fe:a9fe", "64:ff9b::a00:5", "2002:7f00:1::1"])
def test_ipv6_que_traduce_a_ipv4_privada_no_es_publica(ip):
    assert not mod.ip_publica(ip)


def test_imagen_tiene_que_ser_imagen_y_no_pasar_de_su_tope(cdn, tmp_path, imagen_jpg):
    mod.bajar_seguro("https://a.cdninstagram.com/portada.jpg", tmp_path / "i", mod.TOPE_IMAGEN, imagen=True)
    assert (tmp_path / "i").read_bytes() == imagen_jpg
    with pytest.raises(mod.DescargaRechazada):
        mod.bajar_seguro("https://a.cdninstagram.com/pagina", tmp_path / "p", mod.TOPE_IMAGEN, imagen=True)
    with pytest.raises(mod.DescargaRechazada):
        mod.bajar_seguro("https://a.cdninstagram.com/portada.jpg", tmp_path / "c", 100, imagen=True)
    assert not (tmp_path / "p").exists() and not (tmp_path / "c").exists()


# --- el camino TLS de verdad (abrir_socket sin cambiar) ----------------------------------------------------------------

@pytest.fixture()
def cdn_tls(cdn, tmp_path_factory, monkeypatch):
    """El mismo CDN detrás de TLS con un certificado propio de a.cdninstagram.com. Todo connect va a 127.0.0.1."""
    hace_falta("openssl")
    carpeta = tmp_path_factory.mktemp("tls")
    cert, clave = carpeta / "cert.pem", carpeta / "clave.pem"
    subprocess.run(["openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1", "-subj",
                    "/CN=a.cdninstagram.com", "-addext", "subjectAltName=DNS:a.cdninstagram.com",
                    "-keyout", str(clave), "-out", str(cert)], check=True, capture_output=True)
    contexto = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    contexto.load_cert_chain(cert, clave)
    cdn.sni = []
    contexto.sni_callback = lambda sock, nombre, ctx: cdn.sni.append(nombre)
    servidor = cdn.servidor_clase(("127.0.0.1", 0), cdn.manejador)
    servidor.socket = contexto.wrap_socket(servidor.socket, server_side=True)
    threading.Thread(target=servidor.serve_forever, daemon=True).start()
    cdn.destino = servidor.server_address[1]
    conectar, contexto_cliente = socket.create_connection, ssl.create_default_context
    monkeypatch.setattr(mod, "abrir_socket", ABRIR_SOCKET_REAL)
    monkeypatch.setattr(mod.socket, "create_connection",
                        lambda dir_, timeout=None: conectar(("127.0.0.1", cdn.destino), timeout))
    cdn.confiar = lambda: monkeypatch.setattr(mod.ssl, "create_default_context",
                                              lambda: contexto_cliente(cafile=str(cert)))
    yield cdn
    servidor.shutdown()
    servidor.server_close()


def test_tls_verifica_el_certificado(cdn_tls, tmp_path):
    with pytest.raises(mod.DescargaRechazada):  # sin confiar en el certificado propio
        mod.bajar_seguro("https://a.cdninstagram.com/video.mp4", tmp_path / "x", mod.TOPE_VIDEO)
    assert not (tmp_path / "x").exists()


def test_tls_con_sni_y_certificado_del_nombre(cdn_tls, tmp_path, clip_sintetico):
    cdn_tls.confiar()
    mod.bajar_seguro("https://a.cdninstagram.com/video.mp4", tmp_path / "x", mod.TOPE_VIDEO)
    assert (tmp_path / "x").read_bytes() == clip_sintetico.read_bytes()
    assert cdn_tls.sni == ["a.cdninstagram.com"]
    with pytest.raises(mod.DescargaRechazada):  # el certificado es de otro nombre
        mod.bajar_seguro("https://b.fbcdn.net/video.mp4", tmp_path / "y", mod.TOPE_VIDEO)


def test_tls_cuerpo_parado_se_corta_en_el_tope_total(cdn_tls, tmp_path, monkeypatch):
    cdn_tls.confiar()
    monkeypatch.setattr(mod, "TIEMPO_S", 1)
    inicio = time.monotonic()
    mod.bajar_seguro("https://a.cdninstagram.com/parado", tmp_path / "x", mod.TOPE_VIDEO)
    assert time.monotonic() - inicio < 2
    assert (tmp_path / "x").read_bytes() == b"y" * 500


def test_tls_saludo_sin_respuesta_se_corta_en_el_tope_total(cdn_tls, tmp_path, monkeypatch):
    mudo = socket.create_server(("127.0.0.1", 0))  # acepta la conexión y nunca contesta al saludo
    cdn_tls.destino = mudo.getsockname()[1]
    plazo_real = mod._Plazo  # el plazo total de 1 s; cada socket sigue con su timeout de TIEMPO_S (10 s)
    monkeypatch.setattr(mod, "_Plazo", lambda segundos: plazo_real(1))
    inicio = time.monotonic()
    try:
        with pytest.raises(mod.DescargaRechazada):
            mod.bajar_seguro("https://a.cdninstagram.com/video.mp4", tmp_path / "x", mod.TOPE_VIDEO)
    finally:
        mudo.close()
    assert time.monotonic() - inicio < 2


# --- el modo entero --------------------------------------------------------------------------------------------------

def correr(crear_trabajo, items):
    entrada = crear_trabajo("descargar", {}, {"modo": "fotogramas", "items": items})
    codigo = mod.motor.ejecutar("descargar", mod.trabajo, argv=["--entrada", str(entrada)], flujo=io.StringIO())
    res = json.loads((entrada.parent / "resultado.json").read_text(encoding="utf-8"))
    return entrada.parent, codigo, res


def test_fotogramas_de_video_portada_de_reserva_y_fallos_sin_tumbar_a_los_demas(cdn, crear_trabajo):
    hace_falta("ffmpeg")
    items = [
        {"id": "r1", "video_url": "https://a.cdninstagram.com/video.mp4", "imagen_url": None},
        {"id": "r2", "video_url": "https://a.cdninstagram.com/roto.mp4",
         "imagen_url": "https://a.cdninstagram.com/portada.jpg"},
        {"id": "r3", "video_url": None, "imagen_url": "https://a.cdninstagram.com/portada.jpg"},
        {"id": "r4", "video_url": "https://a.cdninstagram.com/a-local", "imagen_url": "https://malo.example.com/x.jpg"},
        {"id": "r5", "video_url": None, "imagen_url": None},
        {"id": "../malo", "video_url": "https://a.cdninstagram.com/video.mp4", "imagen_url": None},
        {"id": "r 6", "video_url": "https://a.cdninstagram.com/video.mp4", "imagen_url": None},
    ]
    carpeta, codigo, res = correr(crear_trabajo, items)
    assert codigo == 0, res
    jsonschema.validate(res, esquema("resultado.schema.json"))
    assert res["datos"]["fotogramas"] == {"r1": "video", "r2": "imagen", "r3": "imagen", "r4": None, "r5": None,
                                          "../malo": None, "r 6": None}
    rutas = sorted(a["ruta"] for a in res["archivos"])
    assert rutas == ["salida/competencia-r1.jpg", "salida/competencia-r2.jpg", "salida/competencia-r3.jpg"]
    assert all(a["tipo"] == "imagen" and a["bytes"] > 0 for a in res["archivos"])
    # todo queda dentro de salida/: ni temporales ni nada fuera
    fuera = sorted(p.relative_to(carpeta).as_posix() for p in carpeta.rglob("*") if p.is_file())
    assert fuera == ["entrada.json", "resultado.json", *rutas]
    assert not (carpeta / "tmp-fotogramas").exists()
    assert not (carpeta.parent / "malo.jpg").exists()


def test_un_host_mal_formado_no_tumba_a_los_demas(cdn, crear_trabajo, monkeypatch):
    hace_falta("ffmpeg")
    falso = mod.resolver
    monkeypatch.setattr(mod, "resolver", lambda host: (host.encode("idna"), falso(host))[1])  # como getaddrinfo
    _, codigo, res = correr(crear_trabajo, [
        {"id": "bueno", "video_url": "https://a.cdninstagram.com/video.mp4", "imagen_url": None},
        {"id": "malo", "video_url": "https://a..cdninstagram.com/v.mp4", "imagen_url": None},
    ])
    assert codigo == 0, res
    assert res["datos"]["fotogramas"] == {"bueno": "video", "malo": None}


def test_entrada_sin_lista_de_items_es_invalida(cdn, crear_trabajo):
    entrada = crear_trabajo("descargar", {}, {"modo": "fotogramas", "items": "no"})
    codigo = mod.motor.ejecutar("descargar", mod.trabajo, argv=["--entrada", str(entrada)], flujo=io.StringIO())
    res = json.loads((entrada.parent / "resultado.json").read_text(encoding="utf-8"))
    assert codigo == 1 and res["error"]["codigo"] == "entrada_invalida"


def test_simulacion_crea_jpg_sin_red(crear_trabajo):
    hace_falta("ffmpeg")
    entrada = crear_trabajo("descargar", {}, {"modo": "fotogramas", "items": [
        {"id": "s1", "video_url": "https://a.cdninstagram.com/v.mp4", "imagen_url": None},
        {"id": "s2", "video_url": None, "imagen_url": "https://a.cdninstagram.com/p.jpg"},
        {"id": "s3", "video_url": None, "imagen_url": None},
    ]})
    proc, res = ejecutar_motor("descargar", entrada, {"MCLIPS_SIMULAR": "1"})
    assert proc.returncode == 0, proc.stderr
    jsonschema.validate(res, esquema("resultado.schema.json"))
    assert res["datos"]["fotogramas"] == {"s1": "video", "s2": "imagen", "s3": None}
    assert res["datos"]["simulado"] is True
    for ruta in ("salida/competencia-s1.jpg", "salida/competencia-s2.jpg"):
        assert (entrada.parent / ruta).stat().st_size > 0


def test_connect_que_se_cuelga_usa_lo_que_queda_del_tope_total(tmp_path, monkeypatch):
    # El DNS gasta casi todo el plazo y la IP no contesta al SYN: el connect solo puede esperar lo que queda.
    monkeypatch.setattr(mod, "TIEMPO_S", 1)
    monkeypatch.setattr(mod, "resolver", lambda host: time.sleep(0.8) or ["157.240.1.10"])

    def conectar_colgado(direccion, timeout=None, *a, **k):
        time.sleep(timeout or 0)
        raise socket.timeout("connect timed out")

    monkeypatch.setattr(mod.socket, "create_connection", conectar_colgado)
    inicio = time.monotonic()
    with pytest.raises(mod.DescargaRechazada):
        mod.bajar_seguro("https://a.cdninstagram.com/video.mp4", tmp_path / "x", mod.TOPE_VIDEO)
    assert time.monotonic() - inicio < 1.4


# T15 (prueba real, 19-dic): desde Europa, TikTok sirve vídeos y portadas desde *.tiktokcdn-eu.com y *.tiktokv.eu.
@pytest.mark.parametrize("url", [
    "https://v16m.tiktokcdn-eu.com/a/video.mp4",
    "https://p16-common-sign.tiktokcdn-eu.com/a/portada.jpeg",
    "https://api16-normal-no1a.tiktokv.eu/aweme/v1/play/?video_id=1",
])
def test_acepta_los_cdn_reales_de_tiktok_en_europa(url):
    mod.comprobar_url(url)


def test_no_acepta_un_dominio_que_solo_se_parece_al_de_europa():
    with pytest.raises(mod.DescargaRechazada):
        mod.comprobar_url("https://v16m.mitiktokcdn-eu.com/video.mp4")
