"""Cierre sin tapar la cara (diseño 2026-12-19-cierre-sin-tapar-la-cara): `desplazar`, el kit con `cta.cara` y el motor."""
from __future__ import annotations

import json
import re

from test_estilo_replica import KIT, construir
from test_logo_cierre import LOGO, cierre, logo_png
from reelkit.kit.engine import core


# ------------------------------------------------------------------ desplazar
def test_sin_cruce_no_se_mueve():
    assert core.desplazar((540, 972), (300, 1010, 780, 1300)) == 0


def test_encima_si_cabe():
    # Cara 700–1000: el bloque de 300 px cabe encima (≥ 140) y acaba 30 px antes de la cara.
    assert core.desplazar((540, 840), (300, 700, 780, 1000)) == (700 - 30 - 300) - 540


def test_debajo_si_encima_no_cabe():
    # Cara 200–500: encima no cabe; debajo sí (empieza 30 px después y acaba antes de 1140).
    assert core.desplazar((300, 600), (300, 200, 780, 500)) == (500 + 30) - 300


def test_si_no_cabe_va_donde_menos_tapa():
    # Bloque de 432 px y cara 560–940: ni encima (140–530 = 390) ni debajo (970–1140 = 170). Arriba del todo tapa menos.
    assert core.desplazar((540, 972), (300, 560, 780, 940)) == 140 - 540


# ------------------------------------------------------------------ kit
def _tops(html):
    return {m.group(1): int(m.group(2)) for m in re.finditer(r'id="(cta-[a-z-]+)" style="position:absolute;left:\d+(?:px)?;top:(\d+)px', html)}


def _cta(**extra):
    spec = json.loads((KIT / "examples" / "spec.template.json").read_text(encoding="utf-8"))
    return dict(spec["cta"], **extra)


def test_cierre_en_texto_sube_entero_con_la_cara_debajo(tmp_path):
    logo_png(tmp_path / "a" / LOGO)
    construir(tmp_path / "a", {"cta": _cta(style="texto"), "brand": {"accent": "#1F7AF5", "logo": LOGO}})
    antes = _tops(cierre(tmp_path / "a"))
    logo_png(tmp_path / "b" / LOGO)
    # Cara en 900–1300 de la pantalla: el bloque (540–972) cabe encima.
    construir(tmp_path / "b", {"cta": _cta(style="texto", cara=[380, 900, 700, 1300]), "brand": {"accent": "#1F7AF5", "logo": LOGO}})
    despues = _tops(cierre(tmp_path / "b"))
    assert antes == {"cta-txt": 700, "cta-logo-fila": 540}
    d = despues["cta-txt"] - 700
    assert d < 0 and despues["cta-logo-fila"] == 540 + d


def test_cierre_con_caja_baja_con_la_cara_arriba(tmp_path):
    logo_png(tmp_path / LOGO)
    construir(tmp_path, {"cta": _cta(cara=[380, 160, 700, 470]), "brand": {"accent": "#1F7AF5", "logo": LOGO}})
    c = cierre(tmp_path)
    t = _tops(c)
    assert t["cta-logo-fila"] > 150 and t["cta-box"] - t["cta-logo-fila"] == 150 and t["cta-dm"] - t["cta-box"] == 150


def test_cara_mala_no_mueve_nada(tmp_path):
    for i, cara in enumerate([[1, 2], "x", [0, 0, "a", 4], None]):
        construir(tmp_path / str(i), {"cta": _cta(style="texto", cara=cara)})
        assert _tops(cierre(tmp_path / str(i)))["cta-txt"] == 700, cara


# ------------------------------------------------------------------ motor
def test_cara_del_cierre_une_las_caras_y_la_pasa_a_pixeles():
    from reelkit import ejecutar

    class Falso:
        def __init__(self):
            self.n = 0

        def detect(self, frame):
            self.n += 1
            # (x, y, w, h, score) relativos: una cara grande y una chica que no cuenta;
            # una mano grande con poca confianza (prueba real 19-dic: 0,67) tampoco
            return [(0.4, 0.3 + 0.01 * self.n, 0.2, 0.15, 0.9), (0.0, 0.0, 0.05, 0.05, 0.9), (0.1, 0.3, 0.5, 0.4, 0.67)]

    falso = Falso()
    caja = ejecutar.caja_de_caras([falso.detect(None) for _ in range(3)], 1080, 1920)
    assert caja == [432, round(0.31 * 1920), 648, round((0.33 + 0.15) * 1920)]


def test_sin_caras_no_hay_caja():
    from reelkit import ejecutar

    assert ejecutar.caja_de_caras([[], []], 1080, 1920) is None


def test_sin_detector_quita_la_cara_que_traiga_el_spec(tmp_path, monkeypatch):
    # La app puede volver a mandar el spec del proyecto (con la cara de la edición anterior): sin detector no se fía.
    from reelkit import ejecutar

    monkeypatch.setenv("MCLIPS_YUNET_MODELO", str(tmp_path / "no-existe.onnx"))
    spec = {"cta": {"t": 1.0, "keyword": "X", "cara": [1, 2, 3, 4]}}
    assert "cara" not in ejecutar.cara_del_cierre(spec, tmp_path / "v.mp4", 5.0)["cta"]
