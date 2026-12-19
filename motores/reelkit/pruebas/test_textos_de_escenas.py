"""Los textos normales de las escenas (títulos, filas, etiquetas…) salen como texto en el HTML del render, no como código.
Los campos que la guía del kit documenta como HTML (`header`, `teaser.html`, `unit_html`, `note_html`) se quedan como están:
los usan los estilos para negritas y colores (seguridad A8, con el sí del dueño el 12-dic)."""
from __future__ import annotations

import sys

from conftest import MOTORES

sys.path.insert(0, str(MOTORES / "reelkit" / "kit" / "engine"))
import layers  # noqa: E402

T = '<i>x</i>&'
ESCAPADO = "&lt;i&gt;x&lt;/i&gt;&amp;"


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


def construir(tipo, L):
    html_, _, _ = layers.LAYERS[tipo](Ctx(), "l0", L, 0.0)
    return html_


def sin_codigo(html_, veces):
    assert "<i>x</i>" not in html_
    assert html_.count(ESCAPADO) == veces, html_


def test_factura():
    sin_codigo(construir("invoice", {"count_end": 1, "reveal": 2, "prefix": T, "total": 5, "rows": [[T, T]],
                                     "kicker": T, "title": T, "title_after": T, "total_label": T, "new_value": T}), 8)


def test_contador_deja_su_html_y_escapa_el_resto():
    h = construir("counter", {"at": 0, "to": 9, "kicker": T, "unit_html": "<b>u</b>", "note_html": "<b>n</b>"})
    sin_codigo(h, 1)
    assert "<b>u</b>" in h and "<b>n</b>" in h


def test_logos_deja_su_cabecera():
    h = construir("logos", {"in": 0, "header": '<span class="k">H</span>', "tiles": [{"text": T}]})
    sin_codigo(h, 1)
    assert '<span class="k">H</span>' in h


def test_registro():
    sin_codigo(construir("signup", {"in": 0, "copy_at": 1, "step2_at": 0.5, "step1": T, "step2": T, "key_text": T,
                                    "copy_label": T, "copied_text": T}), 5)


def test_terminal():
    sin_codigo(construir("terminal", {"kicker": T, "lines": [{"text": T, "type": True, "at": 0}, {"text": T}],
                                      "chips": [[T, "g", 0]]}), 4)


def test_lista():
    sin_codigo(construir("checklist", {"in": 0, "kicker": T, "title": T, "items": [[T, 0]]}), 3)


def test_comparar_deja_su_cabecera():
    lado = {"label": T, "big": T, "sub": T}
    h = construir("compare", {"in": 0, "at": 1, "header": "<b>H</b>", "left": lado, "right": {**lado, "sub2": T}})
    sin_codigo(h, 7)
    assert "<b>H</b>" in h
