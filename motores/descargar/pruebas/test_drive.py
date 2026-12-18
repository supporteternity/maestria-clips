"""V2-FR-062: el motor descargar acepta enlaces compartidos de Google Drive (https://drive.google.com/file/d/<id>/view).

Ninguna descarga real: un servidor HTTP local hace de Google Drive con respuestas grabadas (`grabado/`) y el motor lo usa
porque MCLIPS_DRIVE_BASE apunta a él (solo se admite una dirección de esta máquina).
"""
from __future__ import annotations

import http.server
import shutil
import socketserver
import threading
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

import pytest

from conftest import ejecutar_motor, hace_falta
from test_descargar import yt_dlp_falso

AQUI = Path(__file__).resolve().parent
GRABADO = AQUI / "grabado"


@pytest.fixture()
def drive_local(clip_sintetico):
    """Servidor que responde como drive.usercontent.google.com/download: PUBLICO da el mp4, PRIVADO la página de
    «inicia sesión», GRANDE el aviso de virus (y el mp4 al confirmar con uuid) y NOEXISTE un 404."""
    pedidas: list[str] = []
    video = clip_sintetico.read_bytes()

    class Manejador(http.server.BaseHTTPRequestHandler):
        def log_message(self, *a):  # noqa: D401
            pass

        def do_GET(self):  # noqa: N802
            pedidas.append(self.path)
            partes = urlsplit(self.path)
            q = {k: v[0] for k, v in parse_qs(partes.query).items()}
            ident = q.get("id", "")
            if partes.path != "/download" or ident == "NOEXISTE":
                return self.responder(404, "text/html", b"<html>Not Found</html>")
            if ident == "PRIVADO":
                return self.responder(200, "text/html; charset=utf-8", (GRABADO / "drive_no_publico.html").read_bytes())
            if ident == "GRANDE" and "uuid" not in q:
                base = f"http://127.0.0.1:{self.server.server_address[1]}"
                html = (GRABADO / "drive_aviso_virus.html").read_text(encoding="utf-8")
                return self.responder(200, "text/html; charset=utf-8", html.replace("{base}", base).replace("{id}", ident).encode())
            if ident == "SINLARGO":  # sin Content-Length: el tope se mira por lo ya leído
                self.send_response(200)
                self.send_header("Content-Type", "video/mp4")
                self.send_header("Connection", "close")
                self.end_headers()
                self.wfile.write(video)
                return
            self.responder(200, "video/mp4", video, {"Content-Disposition": 'attachment; filename="bruto.mp4"'})

        def responder(self, codigo, tipo, cuerpo, extra=None):
            self.send_response(codigo)
            self.send_header("Content-Type", tipo)
            self.send_header("Content-Length", str(len(cuerpo)))
            for k, v in (extra or {}).items():
                self.send_header(k, v)
            self.end_headers()
            self.wfile.write(cuerpo)

    with socketserver.TCPServer(("127.0.0.1", 0), Manejador) as servidor:
        threading.Thread(target=servidor.serve_forever, daemon=True).start()
        yield f"http://127.0.0.1:{servidor.server_address[1]}", pedidas
        servidor.shutdown()


def lanzar(crear_trabajo, tmp_path, url, base, extra=None):
    entorno = yt_dlp_falso(tmp_path, escribir=b"x")
    entrada = crear_trabajo("descargar", {}, {"url": url})
    proc, res = ejecutar_motor("descargar", entrada, {"PATH": entorno["PATH"], "MCLIPS_DRIVE_BASE": base, **(extra or {})})
    return entrada, proc, res, Path(entorno["_ANOTADO"])


@pytest.mark.parametrize("url,esperado", [
    ("https://drive.google.com/file/d/1AbC-d_9xYz/view", "1AbC-d_9xYz"),
    ("https://drive.google.com/file/d/1AbC-d_9xYz/view?usp=sharing", "1AbC-d_9xYz"),
    ("https://drive.google.com/file/d/1AbC-d_9xYz", "1AbC-d_9xYz"),
    ("https://drive.google.com/open?id=1AbC-d_9xYz", "1AbC-d_9xYz"),
    ("https://drive.google.com/uc?id=1AbC-d_9xYz&export=download", "1AbC-d_9xYz"),
    ("https://www.instagram.com/reel/ABC/", None),
    ("https://drive.google.com/drive/folders/1AbC", None),
    ("https://drive.google.com.ejemplo.com/file/d/1AbC/view", None),
])
def test_reconoce_el_id_de_un_enlace_de_drive(url, esperado):
    from descargar import ejecutar as d  # noqa: PLC0415
    assert d.id_de_drive(url) == esperado


def test_la_base_de_drive_solo_se_cambia_por_una_de_esta_maquina(monkeypatch):
    from descargar import ejecutar as d  # noqa: PLC0415
    monkeypatch.setenv("MCLIPS_DRIVE_BASE", "https://otro-servidor.com")
    assert d.base_drive() == d.BASE_DRIVE
    monkeypatch.setenv("MCLIPS_DRIVE_BASE", "http://127.0.0.1:9/")
    assert d.base_drive() == "http://127.0.0.1:9"


def test_un_enlace_publico_de_drive_se_descarga_sin_yt_dlp(crear_trabajo, tmp_path, drive_local, clip_sintetico):
    hace_falta("ffprobe")
    base, pedidas = drive_local
    url = "https://drive.google.com/file/d/PUBLICO/view?usp=sharing"
    entrada, proc, res, anotado = lanzar(crear_trabajo, tmp_path, url, base)
    assert proc.returncode == 0, (proc.stderr, res)
    assert not anotado.exists(), "Drive no pasa por yt-dlp"
    assert pedidas and "id=PUBLICO" in pedidas[0]
    assert (entrada.parent / "salida" / "video.mp4").read_bytes() == clip_sintetico.read_bytes()
    assert res["datos"]["fuente"] == "drive" and res["datos"]["url"] == url and res["datos"]["duracion_s"] > 5


def test_un_archivo_grande_pasa_el_aviso_de_virus(crear_trabajo, tmp_path, drive_local):
    hace_falta("ffprobe")
    base, pedidas = drive_local
    _, proc, res, _ = lanzar(crear_trabajo, tmp_path, "https://drive.google.com/file/d/GRANDE/view", base)
    assert proc.returncode == 0, (proc.stderr, res)
    assert len(pedidas) == 2 and "uuid=" in pedidas[1]


@pytest.mark.parametrize("ident", ["PUBLICO", "SINLARGO"])
def test_mas_del_tope_da_archivo_grande_sin_dejar_nada(crear_trabajo, tmp_path, drive_local, ident):
    """M5-2: el tope de 5 GB se mira antes de llenar el disco (Content-Length o lo ya leído), no después."""
    base, _ = drive_local
    entrada, proc, res, _ = lanzar(crear_trabajo, tmp_path, f"https://drive.google.com/file/d/{ident}/view", base,
                                   {"MCLIPS_PRUEBA_TOPE_BYTES": "1000"})
    assert proc.returncode == 1 and res["error"]["codigo"] == "archivo_grande", res
    assert "GB" in res["error"]["mensaje"]
    assert not list((entrada.parent / "salida").glob("video.*"))


def test_aceptar_grande_quita_el_tope(crear_trabajo, tmp_path, drive_local):
    hace_falta("ffprobe")
    base, _ = drive_local
    entorno = yt_dlp_falso(tmp_path, escribir=b"x")
    entrada = crear_trabajo("descargar", {}, {"url": "https://drive.google.com/file/d/SINLARGO/view", "aceptar_grande": True})
    proc, res = ejecutar_motor("descargar", entrada, {"PATH": entorno["PATH"], "MCLIPS_DRIVE_BASE": base,
                                                     "MCLIPS_PRUEBA_TOPE_BYTES": "1000"})
    assert proc.returncode == 0, (proc.stderr, res)


@pytest.mark.parametrize("ident", ["PRIVADO", "NOEXISTE"])
def test_un_enlace_no_publico_da_un_error_claro(crear_trabajo, tmp_path, drive_local, ident):
    base, _ = drive_local
    entrada, proc, res, _ = lanzar(crear_trabajo, tmp_path, f"https://drive.google.com/file/d/{ident}/view", base)
    assert proc.returncode == 1 and res["error"]["codigo"] == "drive_no_publico", res
    assert "Cualquier persona con el enlace" in res["error"]["mensaje"]
    assert not list((entrada.parent / "salida").glob("video.*"))


def test_en_simulacion_un_enlace_de_drive_no_sale_a_internet(crear_trabajo, tmp_path, clip_sintetico):
    hace_falta("ffprobe")
    datos = tmp_path / "datos"
    (datos / "simulacion").mkdir(parents=True)
    shutil.copyfile(clip_sintetico, datos / "simulacion" / "version-simulada.mp4")
    url = "https://drive.google.com/file/d/CUALQUIERA/view"
    _, proc, res, anotado = lanzar(crear_trabajo, tmp_path, url, "http://127.0.0.1:9",
                                   {"MCLIPS_SIMULAR": "1", "MCLIPS_DATOS": str(datos)})
    assert proc.returncode == 0, (proc.stderr, res)
    assert res["datos"]["simulado"] is True and res["datos"]["fuente"] == "drive" and not anotado.exists()
