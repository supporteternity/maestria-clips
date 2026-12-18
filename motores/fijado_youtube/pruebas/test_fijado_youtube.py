"""Motor fijado_youtube (v2, F8, V2-FR-063): un frame (foto o fotograma de un vídeo) + un bloc de frases → una imagen
1080×1350 por frase con el aspecto de tarjeta de YouTube, dibujada con HyperFrames y sin metadatos."""
from __future__ import annotations

import hashlib
import json
import os
import struct
import subprocess
import sys
from pathlib import Path

import pytest

from conftest import MOTORES, hace_falta

EJECUTAR = MOTORES / "fijado_youtube" / "ejecutar.py"
ID_TRABAJO = "01JZ0000000000000000000001"
ID_MARCA = "01JZ0000000000000000000002"


def correr(tmp_path: Path, entradas: dict[str, Path], opciones: dict) -> dict:
    (tmp_path / "entrada").mkdir(exist_ok=True)
    relativas = {}
    for clave, origen in entradas.items():
        destino = tmp_path / "entrada" / f"{clave}{origen.suffix}"
        destino.write_bytes(origen.read_bytes())
        relativas[clave] = f"entrada/{destino.name}"
    entrada = {"version_contrato": 1, "trabajo_id": ID_TRABAJO, "motor": "fijado_youtube", "marca_id": ID_MARCA,
               "entradas": relativas, "opciones": opciones, "carpeta_salida": "salida/"}
    (tmp_path / "entrada.json").write_text(json.dumps(entrada, ensure_ascii=False), encoding="utf-8")
    proc = subprocess.run([sys.executable, str(EJECUTAR), "--entrada", str(tmp_path / "entrada.json")],
                          capture_output=True, text=True, env=dict(os.environ), timeout=600)
    ruta = tmp_path / "resultado.json"
    assert ruta.exists(), proc.stderr[-2000:]
    return json.loads(ruta.read_text(encoding="utf-8"))


def jpg_con_exif(carpeta: Path) -> Path:
    """Un JPG de prueba (ffmpeg) con un bloque EXIF «delator» metido a mano tras el SOI."""
    hace_falta("ffmpeg")
    base = carpeta / "base.jpg"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "testsrc=size=640x360", "-frames:v", "1",
                    str(base)], check=True)
    datos = base.read_bytes()
    carga = b"Exif\x00\x00" + b"MM\x00\x2a\x00\x00\x00\x08" + b"GPS-SECRETO-Canon-EOS"
    app1 = b"\xff\xe1" + struct.pack(">H", len(carga) + 2) + carga
    ruta = carpeta / "frame.jpg"
    ruta.write_bytes(datos[:2] + app1 + datos[2:])
    assert b"Exif" in ruta.read_bytes()
    return ruta


def medidas(ruta: Path) -> tuple[int, int]:
    salida = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "stream=width,height", "-of", "json", str(ruta)],
                            capture_output=True, text=True, check=True).stdout
    s = json.loads(salida)["streams"][0]
    return s["width"], s["height"]


def pixel(ruta: Path, x: int, y: int) -> tuple[int, int, int]:
    crudo = subprocess.run(["ffmpeg", "-v", "error", "-i", str(ruta), "-vf", f"crop=1:1:{x}:{y}", "-f", "rawvideo",
                            "-pix_fmt", "rgb24", "-"], capture_output=True, check=True).stdout
    return crudo[0], crudo[1], crudo[2]


def test_un_frame_y_tres_frases_dan_tres_imagenes_distintas_sin_exif(tmp_path):
    hace_falta("ffmpeg", "ffprobe", "npx")
    frame = jpg_con_exif(tmp_path)
    frases = ["Cómo monté una agencia de AI en 6 meses", "Dejé mi trabajo por esto", "Por qué el 90 % falla con la AI"]
    r = correr(tmp_path, {"frame": frame}, {"frases": frases, "canal": "Hugo"})
    assert r["estado"] == "ok", r
    imagenes = [a for a in r["archivos"] if a["tipo"] == "imagen"]
    assert len(imagenes) == 3
    huellas = set()
    for a in imagenes:
        ruta = tmp_path / a["ruta"]
        assert medidas(ruta) == (1080, 1350)
        crudo = ruta.read_bytes()
        assert crudo[:2] == b"\xff\xd8"  # JPG
        assert b"Exif" not in crudo and b"GPS-SECRETO" not in crudo and b"Lavc" not in crudo
        huellas.add(hashlib.sha256(crudo).hexdigest())
    assert len(huellas) == 3
    assert [f["frase"] for f in r["datos"]["fijados"]] == frases
    assert [f["ruta"] for f in r["datos"]["fijados"]] == [a["ruta"] for a in imagenes]
    # Los intermedios (proyecto de HyperFrames y fotogramas PNG) no se quedan en la salida.
    assert not list((tmp_path / "salida").glob("**/*.png"))


def test_101_frases_dan_un_error_claro(tmp_path):
    hace_falta("ffmpeg")
    frame = jpg_con_exif(tmp_path)
    r = correr(tmp_path, {"frame": frame}, {"frases": [f"Frase {i}" for i in range(101)], "canal": "Hugo"})
    assert r["estado"] == "error"
    assert r["error"]["codigo"] == "demasiadas_frases"
    assert "100" in r["error"]["mensaje"] and "101" in r["error"]["mensaje"]


@pytest.mark.parametrize("opciones, codigo", [
    ({"frases": [], "canal": "Hugo"}, "sin_frases"),
    ({"frases": ["  ", ""], "canal": "Hugo"}, "sin_frases"),
    ({"frases": ["Hola"], "canal": "  "}, "opciones_invalidas"),
    ({"frases": ["x" * 151], "canal": "Hugo"}, "frase_larga"),
    ({"frases": "Hola", "canal": "Hugo"}, "opciones_invalidas"),
])
def test_opciones_malas(tmp_path, opciones, codigo):
    hace_falta("ffmpeg")
    r = correr(tmp_path, {"frame": jpg_con_exif(tmp_path)}, opciones)
    assert r["estado"] == "error" and r["error"]["codigo"] == codigo, r


def test_sin_frame_ni_video_da_error(tmp_path):
    r = correr(tmp_path, {}, {"frases": ["Hola"], "canal": "Hugo"})
    assert r["estado"] == "error" and r["error"]["codigo"] == "sin_frame"


def video_rojo_y_azul(carpeta: Path) -> Path:
    """4 s de vídeo: rojo los dos primeros segundos y azul los dos últimos."""
    hace_falta("ffmpeg")
    ruta = carpeta / "bruto.mp4"
    subprocess.run(["ffmpeg", "-v", "error", "-y",
                    "-f", "lavfi", "-i", "color=c=red:size=640x360:rate=30:duration=2",
                    "-f", "lavfi", "-i", "color=c=blue:size=640x360:rate=30:duration=2",
                    "-filter_complex", "[0:v][1:v]concat=n=2:v=1[v]", "-map", "[v]",
                    "-c:v", "libx264", "-pix_fmt", "yuv420p", str(ruta)], check=True)
    return ruta


def test_fotograma_del_video_en_el_segundo_pedido(tmp_path):
    hace_falta("ffmpeg", "ffprobe", "npx")
    video = video_rojo_y_azul(tmp_path)
    (tmp_path / "a").mkdir()
    (tmp_path / "b").mkdir()
    rojo = correr(tmp_path / "a", {"video": video}, {"frases": ["Uno"], "canal": "Hugo", "segundo": 0.5})
    azul = correr(tmp_path / "b", {"video": video}, {"frases": ["Uno"], "canal": "Hugo", "segundo": 3})
    assert rojo["estado"] == "ok" and azul["estado"] == "ok", (rojo, azul)
    # Un punto en el centro de la zona del frame (siempre dentro, mida lo que mida el título).
    r, _, b = pixel(tmp_path / "a" / rojo["archivos"][0]["ruta"], 540, 500)
    assert r > 180 and b < 80
    r, _, b = pixel(tmp_path / "b" / azul["archivos"][0]["ruta"], 540, 500)
    assert b > 180 and r < 80


def test_segundo_fuera_del_video_da_error_claro(tmp_path):
    hace_falta("ffmpeg", "ffprobe")
    r = correr(tmp_path, {"video": video_rojo_y_azul(tmp_path)}, {"frases": ["Uno"], "canal": "Hugo", "segundo": 9})
    assert r["estado"] == "error" and r["error"]["codigo"] == "segundo_fuera"
    assert "4" in r["error"]["mensaje"]


def test_html_escapa_la_frase_y_el_canal():
    sys.path.insert(0, str(MOTORES / "fijado_youtube"))
    try:
        import tarjeta
    finally:
        sys.path.pop(0)
    pagina = tarjeta.html_tarjetas(["<script>alert(1)</script>"], canal="<b>yo</b>", meta_de=lambda i: "1 · 2")
    assert "<script>alert(1)</script>" not in pagina and "&lt;script&gt;" in pagina
    assert "<b>yo</b>" not in pagina
    assert "https://" not in pagina.replace("https://gsap.com", "")  # sin red: ni CDN ni fuentes de fuera


def test_el_contrato_comun_conoce_el_motor_sin_parches():
    from conftest import esquema
    assert "fijado_youtube" in esquema("entrada.schema.json")["properties"]["motor"]["enum"]
    assert "_admitir_este_motor_en_el_contrato" not in EJECUTAR.read_text(encoding="utf-8")


def test_sin_cifras_inventadas():
    """Auditoría 18-dic: la app no manda visualizaciones ni días; la tarjeta lleva solo el canal, nunca «1,2 M · hace 2 días»."""
    sys.path.insert(0, str(MOTORES / "fijado_youtube"))
    import ejecutar as fijado
    import tarjeta
    canal, meta_de = fijado.leer_meta({"canal": "  Hugo   Digital "})
    assert canal == "Hugo Digital"
    assert meta_de(0) == "Hugo Digital"
    html = tarjeta.html_tarjetas(["Hola"], canal, meta_de)
    for inventado in ("visualizaciones", "views", "1,2 M", "hace 2"):
        assert inventado not in html


def _leer_meta():
    import importlib.util
    spec = importlib.util.spec_from_file_location("fijado_ejecutar", EJECUTAR)
    modulo = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(modulo)
    return modulo.leer_meta


@pytest.mark.parametrize("opciones, linea", [
    ({"canal": "Hugo"}, "Hugo"),
    ({"canal": "Hugo", "idioma": "en"}, "Hugo"),
    ({"canal": "Hugo", "visualizaciones": "3 K"}, "Hugo · 3 K visualizaciones"),
    ({"canal": "Hugo", "visualizaciones": "3 K", "idioma": "en"}, "Hugo · 3 K views"),
    ({"canal": "Hugo", "dias": 1}, "Hugo · hace 1 día"),
    ({"canal": "Hugo", "dias": 5, "idioma": "en"}, "Hugo · 5 days ago"),
    ({"canal": "Hugo", "visualizaciones": "1,2 M", "dias": 2}, "Hugo · 1,2 M visualizaciones · hace 2 días"),
    ({"canal": "Hugo", "visualizaciones": "10", "dias": 1, "idioma": "en"}, "Hugo · 10 views · 1 day ago"),
])
def test_la_linea_solo_lleva_las_cifras_que_llegan(opciones, linea):
    canal, meta_de = _leer_meta()(opciones)
    assert canal == "Hugo" and meta_de(0) == linea


@pytest.mark.parametrize("opciones", [
    {"canal": "Hugo", "visualizaciones": ""},
    {"canal": "Hugo", "visualizaciones": "x" * 21},
    {"canal": "Hugo", "visualizaciones": 5},
    {"canal": "Hugo", "dias": 0},
    {"canal": "Hugo", "dias": 366},
    {"canal": "Hugo", "dias": True},
    {"canal": "Hugo", "dias": "2"},
])
def test_cifras_que_llegan_mal_dan_opciones_invalidas(opciones):
    with pytest.raises(Exception) as e:
        _leer_meta()(opciones)
    assert getattr(e.value, "codigo", None) == "opciones_invalidas"
