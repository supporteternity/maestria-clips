"""Los campos que spec.md documenta como HTML (`header`, `teaser.html`, `unit_html`, `note_html`) solo admiten las
etiquetas que usan los estilos: `<b>` y `<span>` con, como mucho, una clase. Todo lo demás sale como texto (seguridad A8,
con el sí del dueño el 12-dic)."""
from __future__ import annotations

import json
import subprocess
import sys

import pytest

from conftest import MOTORES, hace_falta

KIT = MOTORES / "reelkit" / "kit"
sys.path.insert(0, str(KIT / "engine"))
import core  # noqa: E402
import layers  # noqa: E402


@pytest.mark.parametrize("entra, sale", [
    ("Comenta <b>PALABRA</b> ↓", "Comenta <b>PALABRA</b> ↓"),
    ('PRODUCTO · <span class="k g">GRATIS</span>', 'PRODUCTO · <span class="k g">GRATIS</span>'),
    ("<span>a</span>", "<span>a</span>"),
    ("A&amp;B &nbsp; &#8594;", "A&amp;B &nbsp; &#8594;"),
    ("A&B", "A&amp;B"),
    ("<script>alert(1)</script>", "&lt;script&gt;alert(1)&lt;/script&gt;"),
    ('<img src=x onerror="alert(1)">', '&lt;img src=x onerror="alert(1)"&gt;'),
    ('<b onclick="alert(1)">x</b>', '&lt;b onclick="alert(1)"&gt;x</b>'),
    ('<span class="k" onmouseover="x">a</span>', '&lt;span class="k" onmouseover="x"&gt;a</span>'),
    ('<span class="k&quot;x">a</span>', '&lt;span class="k&quot;x"&gt;a</span>'),
    ("<i>x</i>", "&lt;i&gt;x&lt;/i&gt;"),
    ("<B>x</B>", "&lt;B&gt;x&lt;/B&gt;"),
    ("a < b > c", "a &lt; b &gt; c"),
    ("<b", "&lt;b"),
    (5, "5"),
])
def test_html_limitado(entra, sale):
    assert core.html_limitado(entra) == sale


class Ctx:
    BLUE, GREEN, RED, INK = "#1", "#2", "#3", "#4"
    ON = "#fff"  # texto encima del acento (Ctx real, 18-dic)

    def rgba(self, alfa):
        return f"rgba(1,2,3,{alfa})"

    def m(self, t):
        return t

    def rnd(self):
        return 0.5

    def sfx(self, *a, **k):
        pass


MALO = '<b>ok</b><img src=x onerror="alert(1)">'
LIMPIO = '<b>ok</b>&lt;img src=x onerror="alert(1)"&gt;'


def test_las_capas_limitan_sus_campos_html():
    ctx = Ctx()
    h, _, _ = layers.LAYERS["counter"](ctx, "l0", {"at": 0, "to": 9, "unit_html": MALO, "note_html": MALO}, 0.0)
    assert h.count(LIMPIO) == 2 and "<img" not in h
    h, _, _ = layers.LAYERS["logos"](ctx, "l0", {"in": 0, "header": MALO, "tiles": []}, 0.0)
    assert LIMPIO in h and "<img" not in h
    lado = {"label": "a", "big": "b"}
    h, _, _ = layers.LAYERS["compare"](ctx, "l0", {"in": 0, "at": 1, "header": MALO, "left": lado, "right": lado}, 0.0)
    assert LIMPIO in h and "<img" not in h


def test_el_aviso_de_antes_del_cierre_se_limita(tmp_path):
    hace_falta("ffmpeg")
    (tmp_path / "assets" / "shots").mkdir(parents=True)
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "testsrc=size=1920x2400", "-frames:v", "1",
                    str(tmp_path / "assets" / "shots" / "producto.jpg")], check=True)
    spec = json.loads((KIT / "examples" / "spec.template.json").read_text(encoding="utf-8"))
    spec.pop("music", None)
    spec["teaser"]["html"] = MALO
    (tmp_path / "spec.json").write_text(json.dumps(spec), encoding="utf-8")
    (tmp_path / "segments.json").write_text(json.dumps({"speed": 1.08, "segments": [[0.0, 40.0]]}), encoding="utf-8")
    palabras = [{"text": "hola", "start": i * 0.5, "end": i * 0.5 + 0.4} for i in range(70)]
    (tmp_path / "transcript.json").write_text(json.dumps({"words": palabras}), encoding="utf-8")
    proc = subprocess.run([sys.executable, str(KIT / "reelkit.py"), "build"], cwd=tmp_path, capture_output=True, text=True)
    assert proc.returncode == 0, proc.stderr
    construido = "".join(p.read_text(encoding="utf-8") for p in tmp_path.rglob("*.html"))
    assert f'<span>{LIMPIO}</span>' in construido
    assert "<img src=x" not in construido
