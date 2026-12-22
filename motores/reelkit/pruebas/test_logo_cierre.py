"""Logo de la marca en el cierre (diseño 2026-12-14-logo-en-el-cierre): kit y motor.

Kit: con `brand.logo` en assets/brand/, el cierre (los dos: caja y texto) lleva #cta-logo; una ruta fuera de ahí se
ignora; sin logo, el HTML sale igual que antes (huellas de test_estilo_replica). Motor: `entradas.logo` va a
assets/brand/logo.<ext> y al spec; sin la entrada, el spec del proyecto no lleva `brand.logo`."""
from __future__ import annotations

import json
import subprocess

from conftest import hace_falta
from test_estilo_replica import KIT, construir
from test_musica import archivos, correr, kit  # noqa: F401 - kit: fixture del kit falso

LOGO = "assets/brand/logo.png"


def logo_png(ruta):
    hace_falta("ffmpeg")
    ruta.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "color=c=red:size=200x80", "-frames:v", "1",
                    str(ruta)], check=True)
    return ruta


def cierre(tmp_path):
    return (tmp_path / "compositions" / "cta.html").read_text(encoding="utf-8")


def test_cierre_con_caja_lleva_el_logo_encima(tmp_path):
    logo_png(tmp_path / LOGO)
    construir(tmp_path, {"brand": {"accent": "#1F7AF5", "logo": LOGO}})
    c = cierre(tmp_path)
    assert 'id="cta-logo"' in c and f'src="{LOGO}"' in c
    assert 'id="cta-box"' in c
    assert 'tl.fromTo("#cta-logo"' in c


def test_cierre_en_texto_lleva_el_logo_encima(tmp_path):
    logo_png(tmp_path / LOGO)
    spec = json.loads((KIT / "examples" / "spec.template.json").read_text(encoding="utf-8"))
    construir(tmp_path, {"cta": dict(spec["cta"], style="texto"), "brand": {"accent": "#1F7AF5", "logo": LOGO}})
    c = cierre(tmp_path)
    assert 'id="cta-txt"' in c and 'id="cta-logo"' in c and f'src="{LOGO}"' in c


def test_ruta_del_logo_fuera_de_assets_brand_no_sale(tmp_path):
    for i, ruta in enumerate(["/etc/passwd", "assets/brand/../../x.png", 'assets/brand/logo.png" onload="x']):
        carpeta = tmp_path / str(i)
        construir(carpeta, {"brand": {"accent": "#1F7AF5", "logo": ruta}})
        assert 'id="cta-logo"' not in cierre(carpeta), ruta


def test_sin_logo_no_hay_logo(tmp_path):
    construir(tmp_path, {"brand": {"accent": "#1F7AF5"}})
    assert 'cta-logo' not in cierre(tmp_path)


# ------------------------------------------------------------------ motor
def test_motor_con_entrada_logo_lo_copia_y_lo_pone_en_el_spec(tmp_path, crear_trabajo, clip_sintetico, kit):
    a = archivos(tmp_path, clip_sintetico, {})
    a["logo"] = logo_png(tmp_path / "marca" / "logo-01ABC.png")
    proyecto, proc, res = correr(crear_trabajo, a, kit)
    assert res["estado"] == "ok", (proc.stderr, res)
    spec = json.loads((proyecto / "spec.json").read_text(encoding="utf-8"))
    assert spec["brand"]["logo"] == LOGO
    assert (proyecto / LOGO).read_bytes() == a["logo"].read_bytes()


def test_motor_sin_entrada_logo_quita_el_del_spec(tmp_path, crear_trabajo, clip_sintetico, kit):
    hace_falta("ffmpeg")
    a = archivos(tmp_path, clip_sintetico, {"brand": {"accent": "#123456", "logo": "assets/brand/logo.png"}})
    proyecto, proc, res = correr(crear_trabajo, a, kit)
    assert res["estado"] == "ok", (proc.stderr, res)
    spec = json.loads((proyecto / "spec.json").read_text(encoding="utf-8"))
    assert spec["brand"] == {"accent": "#123456"}


def test_motor_con_cta_logo_false_no_pone_el_logo(tmp_path, crear_trabajo, clip_sintetico, kit):
    hace_falta("ffmpeg")
    a = archivos(tmp_path, clip_sintetico, {"cta": {"t": 4.0, "box_at": 4.4, "type_at": 4.8, "dm_at": 5.2, "keyword": "GUIA", "logo": False}})
    a["logo"] = logo_png(tmp_path / "marca" / "logo-01ABC.png")
    proyecto, proc, res = correr(crear_trabajo, a, kit)
    assert res["estado"] == "ok", (proc.stderr, res)
    assert "logo" not in json.loads((proyecto / "spec.json").read_text(encoding="utf-8")).get("brand", {})
    assert not (proyecto / LOGO).exists()


def test_logo_del_cierre_sin_tarjeta_blanca_y_con_halo(tmp_path):
    """Diseño 2026-12-18: solo el logo, sin tarjeta; un halo claro fino y una sombra oscura suave lo hacen legible
    sobre cualquier fondo, sin deformarlo."""
    logo_png(tmp_path / LOGO)
    construir(tmp_path, {"brand": {"accent": "#1F7AF5", "logo": LOGO}})
    c = cierre(tmp_path)
    regla = c[c.index("#cta-logo {"):c.index("}", c.index("#cta-logo {"))]
    for tarjeta in ("background", "border-radius", "padding", "box-shadow"):
        assert tarjeta not in regla, tarjeta
    img = c[c.index("#cta-logo img {"):c.index("}", c.index("#cta-logo img {"))]
    assert "drop-shadow(" in img and "object-fit:contain" in img
