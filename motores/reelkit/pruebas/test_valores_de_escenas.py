"""Lo que no es texto visible de las escenas tampoco puede meter código en el render (seguridad A8, con el sí del dueño
el 12-dic): los valores que van dentro de una etiqueta (imágenes, colores, clases) salen escapados, los textos que acaban
en el código de la animación (el símbolo de la factura, el sufijo del contador) van como cadena de JavaScript y los
números (tamaños, decimales, contadores) tienen que ser números."""
from __future__ import annotations

import json
import struct
import sys
import zlib

import pytest

from conftest import MOTORES

sys.path.insert(0, str(MOTORES / "reelkit" / "kit" / "engine"))
import layers  # noqa: E402

ATR = 'x" onerror="alert(1)'
JS = '$";alert(2);"</script>'


def png(ruta, ancho=1920, alto=1080):
    fila = b"\x00" + b"\x00\x00\x00" * ancho
    datos = zlib.compress(fila * alto)
    trozo = lambda tipo, d: struct.pack(">I", len(d)) + tipo + d + struct.pack(">I", zlib.crc32(tipo + d) & 0xFFFFFFFF)
    ruta.write_bytes(b"\x89PNG\r\n\x1a\n" + trozo(b"IHDR", struct.pack(">IIBBBBB", ancho, alto, 8, 2, 0, 0, 0))
                     + trozo(b"IDAT", datos) + trozo(b"IEND", b""))


class Ctx:
    BLUE, GREEN, RED, INK = "#1", "#2", "#3", "#4"
    ON = "#fff"  # texto encima del acento (Ctx real, 18-dic)

    def rgba(self, alfa):
        return f"rgba(1,2,3,{alfa})"

    def __init__(self, carpeta=None):
        self.carpeta = carpeta
        self.clicks = []

    def m(self, t):
        return t

    def rnd(self):
        return 0.5

    def sfx(self, *a, **k):
        pass

    def path(self, rel):
        return str(self.carpeta / rel)


def construir(tipo, L, ctx=None):
    return layers.LAYERS[tipo](ctx or Ctx(), "l0", L, 0.0)


def sin_salida_de_atributo(h):
    assert 'onerror="alert(1)' not in h, h
    assert "x&quot; onerror=&quot;alert(1)" in h, h


def test_logos_escapa_la_imagen_y_el_fondo():
    h, _, _ = construir("logos", {"in": 0, "tiles": [{"img": ATR, "bg": ATR}]})
    sin_salida_de_atributo(h)
    assert h.count("x&quot; onerror=&quot;alert(1)") == 2


def test_registro_escapa_el_logo():
    h, _, _ = construir("signup", {"in": 0, "copy_at": 1, "step2_at": 0.5, "logo": ATR})
    sin_salida_de_atributo(h)


def test_terminal_escapa_el_color_y_la_clase_de_las_fichas():
    h, _, _ = construir("terminal", {"lines": [{"text": "a", "color": ATR}, {"text": "b", "type": True, "at": 0, "color": ATR}],
                                     "chips": [["c", ATR, 0]]})
    sin_salida_de_atributo(h)
    assert h.count("x&quot; onerror=&quot;alert(1)") == 3


def test_ventana_escapa_la_imagen_y_su_texto(tmp_path):
    (tmp_path / "assets" / "shots").mkdir(parents=True)
    nombre = 'p"q'
    png(tmp_path / "assets" / "shots" / f"{nombre}.jpg")
    h, _, _ = construir("window", {"in": 0, "out": 2, "img": nombre, "url": "<b>u</b>",
                                   "badge": {"at": 1, "count_to": 5, "label": "<b>l</b>"}}, Ctx(tmp_path))
    assert 'src="assets/shots/p&quot;q.jpg"' in h
    assert "&lt;b&gt;u&lt;/b&gt;" in h and "&lt;b&gt;l&lt;/b&gt;" in h


def test_factura_pone_el_simbolo_como_cadena_en_la_animacion():
    _, js, _ = construir("invoice", {"count_end": 1, "reveal": 2, "prefix": JS, "total": 5, "rows": [],
                                     "title": "a", "title_after": "b", "new_value": "c"})
    assert "alert(2);\"" not in js.replace('\\"', "")
    assert "</script>" not in js
    assert '(v)=>"$"+v.toFixed(2)' in construir("invoice", {"count_end": 1, "reveal": 2, "total": 5, "rows": [],
                                                            "title": "a", "title_after": "b", "new_value": "c"})[1]


def test_ventana_pone_el_sufijo_como_cadena_en_la_animacion(tmp_path):
    (tmp_path / "assets" / "shots").mkdir(parents=True)
    png(tmp_path / "assets" / "shots" / "p.jpg")
    _, js, _ = construir("window", {"in": 0, "out": 2, "img": "p", "badge": {"at": 1, "count_to": 5, "suffix": JS}},
                         Ctx(tmp_path))
    assert "alert(2);\"" not in js.replace('\\"', "")
    assert "</script>" not in js
    assert json.dumps(JS).replace("<", "\\u003c") in js


@pytest.mark.parametrize("tipo, L", [
    ("counter", {"at": 0, "to": "9;alert(3)"}),
    ("counter", {"at": 0, "to": 9, "decimals": "0});alert(3);({"}),
    ("counter", {"at": 0, "to": 9, "size": '1px"><script>alert(3)</script>'}),
    ("counter", {"at": 0, "to": True}),
])
def test_contador_exige_numeros(tipo, L):
    with pytest.raises(ValueError):
        construir(tipo, L)


def test_ventana_exige_numeros_en_la_insignia(tmp_path):
    (tmp_path / "assets" / "shots").mkdir(parents=True)
    png(tmp_path / "assets" / "shots" / "p.jpg")
    for badge in ({"at": 1, "count_to": "5;alert(3)"}, {"at": 1, "count_to": 5, "top": '1px"><b>x</b>'}):
        with pytest.raises(ValueError):
            construir("window", {"in": 0, "out": 2, "img": "p", "badge": badge}, Ctx(tmp_path))


def test_los_numeros_normales_salen_igual():
    h, js, _ = construir("counter", {"at": 0, "to": 1500, "decimals": 2, "size": 140})
    assert "font-size:140px" in h
    assert "minimumFractionDigits:2,maximumFractionDigits:2" in js and "v:1500" in js
