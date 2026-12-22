"""B-roll (2026-12-14, docs/superpowers/specs/2026-12-14-broll-design.md): planos de recurso a pantalla completa sobre la
persona (que sigue hablando), en `broll_clip`, con archivos en assets/broll/ que copia ejecutar.py."""
from __future__ import annotations

import re
import subprocess
import sys

from conftest import MOTORES, hace_falta
from test_estilo_replica import construir

sys.path.insert(0, str(MOTORES / "reelkit" / "kit" / "engine"))
import broll  # noqa: E402


class Ctx:
    BLUE = "#1F7AF5"
    DUR = 37.0

    def __init__(self, proj):
        self.proj = str(proj)
        self.sfx_ev = []

    def m(self, t):
        return t

    def path(self, rel):
        return f"{self.proj}/{rel}"

    def sfx(self, *a, **k):
        self.sfx_ev.append(a)


def _archivos(carpeta):
    (carpeta / "assets" / "broll").mkdir(parents=True, exist_ok=True)
    for n in ("a.mp4", "b.jpg"):
        (carpeta / "assets" / "broll" / n).write_bytes(b"x")


def test_leer_sanea_y_descarta(tmp_path):
    _archivos(tmp_path)
    lista = [
        {"t": 5, "dur": 9, "archivo": "assets/broll/a.mp4", "mov": "in"},
        {"t": 6, "dur": 1, "archivo": "assets/broll/b.jpg"},                  # se pisa con el anterior
        {"t": 12, "dur": 1.5, "archivo": "assets/broll/b.jpg", "mov": "nada"},
        {"t": 15, "dur": 1.5, "archivo": "assets/broll/no.mp4"},               # no existe
        {"t": 18, "dur": 1.5, "archivo": "../../etc/passwd"},                  # fuera de assets/broll
        {"t": 1, "dur": 1.5, "archivo": "assets/broll/a.mp4"},                 # en el gancho
        {"t": 20, "dur": 1.5, "archivo": "assets/broll/a.mp4"},                # pisa un gráfico a pantalla completa
        {"t": 36, "dur": 2, "archivo": "assets/broll/a.mp4"},                  # en el cierre
    ]
    b = broll.leer({"broll_clip": lista}, Ctx(tmp_path), t_cta=35.0, fin_gancho=2.0, ocupado=[(19.5, 21.5)])
    assert [(x["st"], x["dur"], x["tipo"], x["mov"]) for x in b] == [(5, 4, "video", "in"), (12, 1.5, "imagen", "in")]


def test_render_pone_cada_plano_encima_de_la_persona(tmp_path):
    hace_falta("ffmpeg")
    (tmp_path / "assets" / "broll").mkdir(parents=True)
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "testsrc=size=1080x1920:duration=3:rate=30",
                    "-g", "30", str(tmp_path / "assets" / "broll" / "b0.mp4")], check=True)
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "testsrc=size=1080x1920", "-frames:v", "1",
                    str(tmp_path / "assets" / "broll" / "b1.jpg")], check=True)
    index, caps = construir(tmp_path, {
        "transitions": {"kinds": ["flash"]}, "audio": {"sfx": "propios"},
        "broll_clip": [{"t": 6, "dur": 2, "archivo": "assets/broll/b0.mp4", "mov": "in"},
                       {"t": 12, "dur": 1.5, "archivo": "assets/broll/b1.jpg", "mov": "izq"}]})
    v = re.search(r'<video id="b0"[^>]*>', index).group(0)
    assert 'class="clip"' in v and "muted" in v and 'src="assets/broll/b0.mp4"' in v and 'data-start="5.556"' in v
    assert re.search(r'<img id="b1" class="clip"[^>]*src="assets/broll/b1.jpg"', index)
    assert 'tl.fromTo("#bw0",{scale:1.0}' in index and 'tl.fromTo("#bw1",{x:0}' in index
    assert "z-index:8" in index
    # El dueño (14-dic): el B-roll entra con corte seco y whoosh, sin fogonazo (tapaba los gráficos). El fogonazo queda
    # solo en los cortes de la persona.
    sin = tmp_path / "sin"
    sin.mkdir()
    index_sin, _ = construir(sin, {"transitions": {"kinds": ["flash"]}, "audio": {"sfx": "propios"}})
    fogonazos = lambda i: re.findall(r'tl\.to\("#fx-flash",\{opacity:1,[^)]*\)', i)
    assert fogonazos(index) == fogonazos(index_sin)  # el B-roll no añade ninguno


def test_ejecutar_copia_solo_las_entradas_de_broll_con_nombre_y_extension_buenos(tmp_path):
    from reelkit import ejecutar
    origen = tmp_path / "o"
    origen.mkdir()
    for n in ("x.mp4", "y.jpg", "z.exe"):
        (origen / n).write_bytes(b"1")
    ejecutar.copiar_broll({"broll_0": origen / "x.mp4", "broll_1": origen / "y.jpg", "broll_2": origen / "z.exe",
                           "broll_../a": origen / "x.mp4"}, tmp_path / "p")
    assert sorted(p.name for p in (tmp_path / "p" / "assets" / "broll").iterdir()) == ["broll_0.mp4", "broll_1.jpg"]


def test_con_marco_de_franjas_el_broll_queda_debajo_de_las_franjas(tmp_path):
    # B3: franjas y B-roll iban los dos a z-index 8 y el B-roll, después en el HTML, tapaba el marco del reel.
    hace_falta("ffmpeg")
    (tmp_path / "assets" / "broll").mkdir(parents=True)
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "testsrc=size=1080x1920", "-frames:v", "1",
                    str(tmp_path / "assets" / "broll" / "b1.jpg")], check=True)
    index, _ = construir(tmp_path, {"marco": {"tipo": "franjas", "alto": 0.5625},
                                    "broll_clip": [{"t": 12, "dur": 1.5, "archivo": "assets/broll/b1.jpg"}]})
    z = lambda i: int(re.search(rf'<div id="{i}"[^>]*z-index:(\d+)', index).group(1))  # noqa: E731
    assert z("franja-a") > z("bw0") and z("franja-b") > z("bw0")
