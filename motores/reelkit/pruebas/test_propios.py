"""Color, letra y alejar pedidos en el chat (docs/superpowers/specs/2026-12-23-chat-lo-que-faltaba-design.md, trozo 1):
campos propios de una edición que mandan sobre la marca, el modo y el estilo y no cambian nada más."""
from __future__ import annotations

import re
import subprocess
from types import SimpleNamespace

import pytest

from conftest import hace_falta
from reelkit import ejecutar
from reelkit.kit.engine import core
from test_estilo_replica import construir, estilo

AMARILLO, ROJO = "#FFD400", "#E01020"
MARCA = {"accent": "#1F7AF5", "good": "#16A34A", "bad": "#E5322D", "ink": "#111111", "font": "Oswald", "estilo_accent": None}


def propio(**caption):
    return {"look": {"caption": caption}}


def css_nuevo(tmp_path, cambios, antes=None, **kw):
    """Las líneas del subtítulo que solo salen con `cambios` (y comprueba que no falta ninguna de las de antes)."""
    _, a = construir(tmp_path / "a", antes, **kw)
    _, b = construir(tmp_path / "b", {**(antes or {}), **cambios}, **kw)
    return a.splitlines(), b.splitlines()


# ------------------------------------------------------------------ leer
def test_mandan_sobre_marca_y_modo_sin_tocar_nada_mas():
    base = {"brand": MARCA, "look": {"font": "Anton", "caption": {"size": 70, "color": "#00FF00", "resaltado_color": "#0000FF"}}}
    con = {"brand": MARCA, "look": {"font": "Anton", "font_propia": "Poppins", "titular_propia": "Bangers", "caption": {
        **base["look"]["caption"], "color_propio": AMARILLO, "resaltado_propio": ROJO}}}
    ctx = SimpleNamespace(INK="#111111", BLUE="#1F7AF5")
    for modo in ("marca", "identico"):
        antes, E = estilo.leer({**base, "modo": modo}), estilo.leer({**con, "modo": modo})
        assert (E["font"], E["titular"]) == ("Poppins", "Bangers")
        assert estilo.color_texto(E, ctx) == AMARILLO and estilo.acento_subtitulo(E, ctx) == ROJO
        assert {k: v for k, v in E["caption"].items() if k != "verde"} == {k: v for k, v in antes["caption"].items() if k != "verde"}
        assert estilo.leer({**base, "modo": modo}) == antes


def test_un_look_solo_con_campos_propios_cuenta_como_si_no_estuviera():
    E = estilo.leer({"look": {"font_propia": "Poppins", "caption": {"color_propio": AMARILLO}}})
    assert E["caption"] is None and E["sin_barra"] is False and E["titular"] is None


@pytest.mark.parametrize("malo", ["red", "#FFF", "#FFD400;}</style>", 3, None, ["#FFD400"]])
def test_lo_mal_escrito_es_como_si_no_estuviera(malo):
    spec = {"look": {"font_propia": malo, "titular_propia": malo, "caption": {"color_propio": malo, "resaltado_propio": malo}}}
    assert estilo.leer(spec) == estilo.VACIO


def test_el_color_propio_apaga_la_diferencia_y_no_enciende_la_palabra_activa():
    spec = {"modo": "identico", "look": {"caption": {"mezcla": "diferencia", "color_propio": AMARILLO}}}
    E = estilo.leer(spec)
    assert "mezcla" not in E["caption"] and estilo.activa(E, spec) is False
    assert E["caption"]["hl"] == "text" and E["caption"]["resaltado"] == AMARILLO
    spec = {"modo": "identico", "look": {"caption": {"resaltado_propio": ROJO}}}
    assert estilo.activa(estilo.leer({**spec, "look": {"caption": {"size": 80, "resaltado_propio": ROJO}}}), {**spec}) is False


# ------------------------------------------------------------------ lo que se dibuja
def test_sin_look_el_color_solo_cambia_el_color(tmp_path):
    a, b = css_nuevo(tmp_path, propio(color_propio=AMARILLO))
    quitadas, puestas = [x for x in a if x not in b], [x.strip() for x in b if x not in a]
    assert puestas[0] == f".cap .in, .cap.solo .in, .cap.cta .in {{ color:{AMARILLO}; }}"
    # Lo demás que cambia es la palabra activa: al apagarse vuelve al color propio, no al blanco (el cierre, igual).
    assert [x.strip().replace('color:"#fff"', f'color:"{AMARILLO}"') for x in quitadas] == puestas[1:]


def test_sin_look_la_barra_de_progreso_sigue(tmp_path):
    index, caps = construir(tmp_path, {"look": {"font_propia": "Poppins", "caption": {"color_propio": AMARILLO}}})
    assert "#prog { display:none; }" not in index
    assert ".cap .in { font-family:'Poppins', Inter, sans-serif; }" in caps


def test_color_oscuro_lleva_contorno_claro_y_el_claro_no_hereda_el_del_estilo(tmp_path):
    _, oscuro = construir(tmp_path / "a", propio(color_propio="#101010"))
    assert "-webkit-text-stroke:4px #fff" in oscuro
    _, claro = construir(tmp_path / "b", propio(color="#101010", color_propio=AMARILLO))
    assert "-webkit-text-stroke:4px #fff" not in claro and f"color:{AMARILLO};" in claro


def test_diferencia_con_color_propio_sale_tal_cual(tmp_path):
    index, caps = construir(tmp_path, {"modo": "identico", **propio(mezcla="diferencia", color="#FFFFFF", color_propio=AMARILLO)})
    assert "mix-blend-mode:difference" not in index and "background:none; text-shadow:none" not in caps
    assert f".cap .hl, .cap.solo .hl {{ background:none; color:{AMARILLO};" in caps


def test_pildora_resalte_y_dos_lineas(tmp_path):
    _, pildora = construir(tmp_path / "a", propio(anim="pildora", color_propio=AMARILLO))
    assert f'{{color:"{AMARILLO}",duration:.1' in pildora and ".cap .in, .cap.solo .in { background:#1C1E1D; }" in pildora
    _, resalte = construir(tmp_path / "b", propio(anim="resalte", color_propio=AMARILLO, resaltado_propio="#FFE000"))
    assert "linear-gradient(#111,#111)" in resalte  # una caja amarilla tapaba la letra amarilla
    _, dos = construir(tmp_path / "c", propio(lines=2, color_propio=AMARILLO))
    assert f".cap .l1 {{ color:{AMARILLO}; }}" in dos and f".cap .l2 .w:not(.hl) {{ color:{AMARILLO}; }}" in dos
    _, dos = construir(tmp_path / "d", propio(lines=2, resaltado_propio=ROJO))
    assert f".cap .l1 {{ color:{ROJO}" not in dos and f".cap .l2 .w:not(.hl) {{ color:{ROJO}; }}" in dos


def test_resaltado_propio_en_caja_deja_las_verdes(tmp_path):
    captions = {"max_words": 3, "highlight": ["hola"], "green": []}
    _, caps = construir(tmp_path, {"captions": captions, **propio(resaltado_propio=AMARILLO)})
    assert f".cap .hl:not(.g), .cap.solo .hl:not(.g) {{ background:{AMARILLO}; color:#111; }}" in caps


def test_letra_del_titulo_en_rotulo_gancho_a_mano_y_cierre(tmp_path):
    look = {"titular_propia": "Bangers"}
    index, _ = construir(tmp_path / "a", {"brand": MARCA, "look": look, "rotulo": {"texto": "gancho"}})
    assert "font-family:'Bangers', Inter, sans-serif; font-weight:900; font-size:64px" in index
    index, _ = construir(tmp_path / "b", {"look": look, "trazo": "mano", "hook": {"words": 3}})
    assert "font-family:'Bangers'" in re.search(r'<div id="hook".*?</div>', index, re.S).group(0)
    cierre = (tmp_path / "a" / "compositions" / "cta.html").read_text(encoding="utf-8")
    assert "#cta-box, #cta-dm { font-family:'Bangers', Inter, sans-serif; }" in cierre


def test_las_letras_propias_se_copian_al_proyecto(tmp_path):
    ejecutar.preparar_letras({"brand": MARCA, "look": {"font_propia": "Poppins", "titular_propia": "Bangers"}}, tmp_path)
    fuentes = tmp_path / "assets" / "fonts"
    assert list((fuentes / "poppins").glob("*.woff2")) and list((fuentes / "bangers").glob("*.woff2"))
    css = (fuentes / "letras.css").read_text(encoding="utf-8")
    assert '"Poppins"' in css and '"Bangers"' in css


# ------------------------------------------------------------------ alejar
def test_alejar_en_rango_y_el_punto_en_su_sitio():
    for malo in (0.4, 0.96, 1, True, "0.7", None):
        assert core.alejar({"presenter": {"alejar": malo}}) is None
    assert core.alejar({"presenter": "x"}) is None
    s = {"presenter": {"alejar": 0.5}}
    assert core.en_lo_alejado(s, 540, 960) == [540, 960] and core.en_lo_alejado(s, 340, 560) == [440, 760]
    assert core.en_lo_alejado({}, 340, 560) == [340, 560]


def test_la_cara_del_cierre_y_los_zooms_van_al_sitio_nuevo(tmp_path):
    cta = {"cara": [340, 360, 740, 760]}
    assert core.cara_en_pantalla({"cta": cta, "presenter": {"face": [540, 560], "alejar": 0.5}}) == \
        core.cara_en_pantalla({"cta": {"cara": [440, 660, 640, 860]}, "presenter": {"face": [540, 760]}})
    cortes = {"cuts": [[0, 1.0], [5, 1.3]]}
    a, _ = construir(tmp_path / "a", {"presenter": {"face": [340, 1260], "alejar": 0.5, **cortes}})
    b, _ = construir(tmp_path / "b", {"presenter": {"face": [440, 1110], **cortes}})
    assert a == b
    marco = {"tipo": "franjas", "alto": 0.5625}  # la banda encuadra la cara ya alejada
    a, _ = construir(tmp_path / "c", {"marco": marco, "presenter": {"face": [340, 1260], "alejar": 0.5, **cortes}})
    b, _ = construir(tmp_path / "d", {"marco": marco, "presenter": {"face": [440, 1110], **cortes}})
    assert a == b and 'id="franja-a"' in a


def _talk(tmp_path, nombre, **kw):
    v = tmp_path / "v.mp4"
    if not v.exists():
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "color=white:s=1080x1920:r=30:d=1", "-f", "lavfi",
                        "-i", "sine=d=1", "-pix_fmt", "yuv420p", str(v)], check=True)
    (tmp_path / nombre / "assets").mkdir(parents=True)
    rk = SimpleNamespace(detect_speech=lambda *a, **k: [[0.0, 0.9]])
    ejecutar.preparar_video(rk, v, tmp_path / nombre, 1.0, **kw)
    cruda = subprocess.run(["ffmpeg", "-v", "error", "-i", str(tmp_path / nombre / "assets" / "talk_tight.mp4"), "-frames:v", "1",
                            "-f", "rawvideo", "-pix_fmt", "gray", "-"], check=True, capture_output=True).stdout
    assert len(cruda) == 1080 * 1920
    return lambda x, y: cruda[y * 1080 + x]


def test_alejar_deja_el_video_pequeno_sobre_un_fondo_oscuro(tmp_path):
    hace_falta("ffmpeg", "ffprobe")
    px = _talk(tmp_path, "a", alejar=0.7)
    assert px(540, 960) > 230 and px(540, 300) > 230  # el vídeo va de y 288 a 1632 y de x 162 a 918
    assert 90 < px(540, 270) < 150 and 90 < px(150, 960) < 150
    px = _talk(tmp_path, "b")
    assert px(5, 5) > 230


def test_sin_alejar_el_comando_de_ffmpeg_es_el_de_siempre(tmp_path, monkeypatch):
    ordenes = []
    monkeypatch.setattr(ejecutar.motor, "correr", lambda orden, *a: ordenes.append(orden))
    monkeypatch.setattr(ejecutar.motor, "duracion_imagen_s", lambda v: 5.0)
    monkeypatch.setattr(ejecutar.color, "filtro_a_normal", lambda v, c: "TABLA")
    rk = SimpleNamespace(detect_speech=lambda *a, **k: [[0.0, 2.0]])
    for f in (None, 0.7):
        ejecutar.preparar_video(rk, tmp_path / "v.mp4", tmp_path, 1.08, alejar=f)
    sin, con = (o[o.index("-filter_complex") + 1] for o in ordenes)
    base = "scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,fps=30,TABLA"
    assert f"{base}[vo];" in sin and "split" not in sin
    assert f"{base},format=yuv420p,split" in con  # en HDR, el color normal va antes de alejar
