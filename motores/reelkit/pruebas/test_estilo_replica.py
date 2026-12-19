"""Vocabulario de réplica (2026-12-14, docs/superpowers/specs/2026-12-14-estilo-replica-design.md): letra y aspecto del
subtítulo, aspecto del vídeo, ritmo de cortes, transiciones, gancho y efectos de sonido propios.

Sin las claves nuevas, el render sale igual que antes (huella del 14-dic, antes de tocar build.py)."""
from __future__ import annotations

import hashlib
import json
import re
import subprocess
import sys

import pytest

from conftest import MOTORES, hace_falta
from reelkit import sfx

KIT = MOTORES / "reelkit" / "kit"
sys.path.insert(0, str(KIT / "engine"))
import estilo  # noqa: E402

# Rehechas el 18-dic (diseño 2026-12-18-marca-y-versiones-entre-estilos §3.2): la plantilla cambia solo por la zona
# segura de .cap.full, la palabra activa y el peso 800 → 900 del cierre (comprobado con un diff contra f94a11d2).
# Rehechas otra vez el 18-dic (revisión K3/K4): solo cambian .cap.full y .cap.cta, ahora anclados por abajo al mismo
# borde (1330 y 1285), y el color:#fff explícito sobre el verde (ON_G); diff comprobado contra 1759002b.
HUELLAS = {"plantilla": "2f2e6303114eaef7608623b7c103c9cc7ad9bcbc", "solo": "126da6558f90557b21352aacaee84537a2cd47b0"}


def construir(tmp_path, cambios=None, solo=True, palabras=None, con_sfx=False, env=None):
    hace_falta("ffmpeg")
    (tmp_path / "assets" / "shots").mkdir(parents=True)
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "testsrc=size=1920x2400", "-frames:v", "1",
                    str(tmp_path / "assets" / "shots" / "producto.jpg")], check=True)
    spec = json.loads((KIT / "examples" / "spec.template.json").read_text(encoding="utf-8"))
    spec.pop("music", None)
    if solo:
        spec["scenes"] = []
    spec.update(cambios or {})
    (tmp_path / "spec.json").write_text(json.dumps(spec), encoding="utf-8")
    (tmp_path / "segments.json").write_text(json.dumps({"speed": 1.08, "segments": [[0.0, 40.0]]}), encoding="utf-8")
    palabras = palabras or [{"text": "hola", "start": i * 0.5, "end": i * 0.5 + 0.4} for i in range(70)]
    (tmp_path / "transcript.json").write_text(json.dumps({"words": palabras}), encoding="utf-8")
    if con_sfx:
        sfx.generar(tmp_path / "assets" / "sfx")
    proc = subprocess.run([sys.executable, str(KIT / "reelkit.py"), "build"], cwd=tmp_path, capture_output=True,
                          text=True, env=env)
    assert proc.returncode == 0, proc.stderr + proc.stdout
    index = (tmp_path / "index.html").read_text(encoding="utf-8")
    caps = (tmp_path / "compositions" / "captions.html").read_text(encoding="utf-8")
    return index, caps


@pytest.mark.parametrize("caso", ["plantilla", "solo"])
def test_sin_claves_nuevas_sale_igual_que_antes(tmp_path, caso):
    construir(tmp_path, {"loop": False}, solo=caso == "solo")  # con loop:false, todo como antes
    todo = (tmp_path / "index.html").read_bytes() + b"".join(
        p.read_bytes() for p in sorted((tmp_path / "compositions").glob("*.html")))
    assert hashlib.sha1(todo).hexdigest() == HUELLAS[caso]


# ------------------------------------------------------------------ saneado
def test_leer_sin_claves_no_activa_nada():
    assert estilo.leer({}) == estilo.leer({"look": {}, "audio": {"sfx_gain": 0.7}}) == estilo.VACIO


def test_leer_acota_numeros_y_cierra_listas():
    E = estilo.leer({"look": {"font": "Comic Sans", "caption": {"size": 999, "weight": 500, "upper": "sí", "color": "red",
                                                                 "hl": "x", "stroke": -3, "shadow": "</style>",
                                                                 "y": 10, "lines": 7, "anim": "boom"},
                              "video": {"contrast": 9, "saturation": "1", "grain": 2}},
                     "presenter": {"auto": {"every": 0, "zoom": 3}},
                     "transitions": {"kinds": ["flash", "x", "flash", "glitch", "whip", "shake", "zoom_blur"],
                                     "intro": "nada", "every": 9},
                     "hook": {"words": 50, "dur": 0, "style": "<b>", "y": 5000},
                     "audio": {"sfx": "propios", "riser": "si"}})
    assert E["font"] is None
    c = E["caption"]
    assert (c["size"], c["weight"], c["upper"], c["color"], c["hl"], c["stroke"], c["shadow"], c["y"], c["lines"],
            c["anim"]) == (140, 900, False, "ink", "box", 0, "none", 300, 1, "pop")
    assert E["video"]["contrast"] == 1.4 and E["video"]["saturation"] == 1.0 and E["video"]["grain"] == 1
    assert E["auto"] == {"every": 1, "zoom": 1.35}
    assert E["trans"] == {"kinds": ["flash", "glitch", "whip", "shake"], "intro": None, "every": 6}
    assert E["hook"] == {"words": 8, "dur": 0.8, "style": "box", "y": 900}
    assert E["audio"] == {"whoosh": True, "pop": True, "riser": False, "impact": True}


def test_la_letra_de_la_marca_manda_en_subtitulos_y_titulares():
    # D4 (el dueño, 18-dic): como en estilo-replica (14-dic), la letra de la marca va también al subtítulo.
    E = estilo.leer({"brand": {"font": "Poppins"}, "look": {"font": "Oswald"}})
    assert E["titular"] == "Poppins" and E["font"] == "Poppins"
    assert estilo.leer({"brand": {"font": "x"}, "look": {"font": "Oswald"}})["font"] == "Oswald"


# ------------------------------------------------------------------ render
LOOK = {"font": "Montserrat", "caption": {"size": 72, "weight": 800, "upper": True, "color": "white", "hl": "text",
                                          "stroke": 6, "shadow": "soft", "y": 900, "lines": 2, "anim": "rise"},
        "video": {"contrast": 1.1, "saturation": 1.2, "brightness": 1.0, "gradient": 0.6, "vignette": 0.4, "grain": 0.3}}


def test_subtitulo_con_su_aspecto(tmp_path):
    _, caps = construir(tmp_path, {"look": LOOK, "brand": {"accent": "#F2E21B", "good": "#22C55E", "bad": "#EF4444",
                                                           "ink": "#FFFFFF"}})
    assert "font-family:'Montserrat'" in caps
    # 800 sale en 900 (diseño 2026-12-18 §3.2: HyperFrames no trae el 800 y el render no abre red).
    assert "font-size:72px" in caps and "font-weight:900" in caps and "text-transform:uppercase" in caps
    assert "-webkit-text-stroke:6px #000" in caps
    assert f"bottom:{1920 - 900 - estilo.alto_subtitulo(72, 2)}px" in caps  # y=900, anclado por abajo (K4)
    assert ".cap .hl, .cap.solo .hl { background:none; color:#F2E21B;" in caps
    assert caps.count('class="l1"') > 5 and caps.count('class="l2"') > 5
    assert "y:40" in caps  # entrada «rise»


def test_aspecto_del_video(tmp_path):
    index, _ = construir(tmp_path, {"look": LOOK})
    assert "contrast(1.1) saturate(1.2) brightness(1.0)" in index
    for id_ in ("fx-grad", "fx-vig", "fx-grain"):
        assert f'id="{id_}"' in index


def test_ritmo_y_transiciones_en_los_cortes(tmp_path):
    index, _ = construir(tmp_path, {"presenter": {"face": [540, 600], "auto": {"every": 2, "zoom": 1.2}},
                                    "transitions": {"kinds": ["zoom_blur", "flash"], "intro": "zoom_blur", "every": 1},
                                    "brand": {"accent": "#F2E21B"}})
    assert "scale:1.2000" in index
    assert 'id="fx-flash"' in index and "#F2E21B" in index
    assert index.count('"blur(16px)"') >= 3  # entrada + cortes con zoom_blur
    assert index.count('tl.to("#fx-flash",{opacity:1,') >= 2


def test_gancho_con_las_palabras_de_la_persona_escapadas(tmp_path):
    palabras = [{"text": t, "start": i * 0.5, "end": i * 0.5 + 0.4}
                for i, t in enumerate(["<b>Nadie", "te", "cuenta", "esto", "de", "verdad"] + ["hola"] * 64)]
    index, _ = construir(tmp_path, {"hook": {"words": 4, "dur": 2, "style": "box", "y": 400},
                                    "look": {"caption": {"upper": True}}}, palabras=palabras)
    gancho = re.search(r'<div id="hook"[^>]*>(.*?)</div>', index).group(1)
    assert "&lt;B&gt;NADIE TE CUENTA ESTO" in gancho and "<b>" not in gancho.lower().replace("&lt;b&gt;", "")


def test_efectos_propios(tmp_path):
    index, _ = construir(tmp_path, {"transitions": {"kinds": ["zoom_blur", "glitch"]}, "hook": {"words": 3},
                                    "audio": {"sfx": "propios", "sfx_gain": 0.7, "riser": True}}, con_sfx=True)
    srcs = re.findall(r'<audio [^>]*src="assets/sfx/([a-z_0-9]+\.wav)"', index)
    assert {"impact.wav", "riser.wav", "ding.wav", "glitch.wav"} <= set(srcs)
    assert any(s.startswith("whoosh_") for s in srcs)


def test_sin_efectos_propios_no_hay_audio(tmp_path):
    index, _ = construir(tmp_path, {"transitions": {"kinds": ["zoom_blur"]}}, con_sfx=True)
    assert "<audio" not in index


def test_los_atributos_no_llevan_html_ni_comillas_dobles(tmp_path):
    index, _ = construir(tmp_path, {"look": LOOK, "transitions": {"kinds": ["flash", "glitch"]}, "hook": {"words": 3}})
    for estilo_ in re.findall(r'<div id="(?:fx-[a-z]+|hook)"[^>]*style="([^"]*)"', index):
        assert "<" not in estilo_ and ">" not in estilo_
    for linea in re.findall(r'<div id="fx-[a-z]+"[^\n]*', index):
        assert linea.count("<div") == 1 and linea.endswith("</div>"), linea
    assert "<svg xmlns='http" not in index  # el grano va codificado en el <style>


def test_el_video_siempre_cubre_la_pantalla(tmp_path):
    index, _ = construir(tmp_path, {"presenter": {"face": [840, 780], "auto": {"every": 2, "zoom": 1.15}}})
    for x, y, z in re.findall(r'"#pres-move",\{x:(-?[\d.]+),y:(-?[\d.]+),scale:([\d.]+)', index):
        x, y, z = float(x), float(y), float(z)
        assert 1080 - z * 1080 - 0.05 <= x <= 0 and 1920 - z * 1920 - 0.05 <= y <= 0, (x, y, z)


# ------------------------------------------------------------------ 14-dic tarde: lo que el dueño vio mal en la demo
def test_con_look_no_hay_barra_de_progreso_salvo_que_se_pida(tmp_path):
    index, _ = construir(tmp_path, {"look": {"caption": {"size": 70}}})
    assert "#prog { display:none; }" in index
    otro = tmp_path / "otro"
    otro.mkdir()
    index, _ = construir(otro, {"look": {"progress": True, "caption": {"size": 70}}})
    assert "#prog { display:none; }" not in index


def test_dos_lineas_con_grupos_cortos_solo_la_pequena(tmp_path):
    palabras = [{"text": t, "start": i * 0.5, "end": i * 0.5 + 0.4}
                for i, t in enumerate(["Es", "igual.", "Uno", "tirando", "cartas."] + ["hola"] * 65)]
    _, caps = construir(tmp_path, {"look": {"caption": {"lines": 2}}}, palabras=palabras)
    primero = re.search(r'id="cap-0".*?</div></div>', caps).group(0)
    assert 'class="l1"' in primero and 'class="l2"' not in primero
    segundo = re.search(r'id="cap-1".*?</div></div>', caps).group(0)
    assert re.search(r'class="l1">.*Uno.*</span><span class="l2">.*tirando.*cartas', segundo)


def test_gancho_como_el_subtitulo(tmp_path):
    palabras = [{"text": t, "start": i * 0.5, "end": i * 0.5 + 0.4}
                for i, t in enumerate(["¿Cómo", "se", "aprende", "a", "vender?"] + ["hola"] * 65)]
    index, _ = construir(tmp_path, {"look": {"font": "Montserrat", "caption": {"lines": 2}},
                                    "hook": {"words": 5, "style": "caption", "y": 300},
                                    "brand": {"accent": "#1F7AF5"}}, palabras=palabras)
    gancho = re.search(r'<div id="hook".*?</div>', index, re.S).group(0)
    assert '<span class="hl1">¿Cómo se aprende</span>' in gancho and '<span class="hl2">a vender?</span>' in gancho
    assert "#hook .hl2 { display:block; color:#1F7AF5;" in index


def test_fogonazo_de_luz_calida_que_tapa_el_cuadro(tmp_path):
    index, _ = construir(tmp_path, {"transitions": {"kinds": ["flash"]}})
    assert "#FF9A3C" in index and "#FF5E8A" in index
    assert 'tl.to("#fx-flash",{opacity:1,duration:.14' in index


def test_cierre_en_texto_sin_caja(tmp_path):
    spec = json.loads((KIT / "examples" / "spec.template.json").read_text(encoding="utf-8"))
    cta = dict(spec["cta"], style="texto", label="Comenta", dm_text="y te mando la guía <b>gratis</b>")
    _construir = construir(tmp_path, {"cta": cta, "look": {"caption": {"lines": 2}}, "brand": {"accent": "#1F7AF5"}})
    cierre = (tmp_path / "compositions" / "cta.html").read_text(encoding="utf-8")
    assert 'id="cta-box"' not in cierre and 'id="cta-arrow"' not in cierre
    assert 'id="cta-txt"' in cierre and "#1F7AF5" in cierre
    assert "&lt;b&gt;gratis&lt;/b&gt;" in cierre


def test_mientras_dura_el_gancho_no_salen_los_subtitulos(tmp_path):
    palabras = [{"text": t, "start": i * 0.5, "end": i * 0.5 + 0.4}
                for i, t in enumerate(["Otro", "comentario", "estúpido,", "si", "verdad."] + ["hola"] * 65)]
    _, caps = construir(tmp_path, {"look": {"caption": {"lines": 2}}, "hook": {"words": 5, "dur": 2, "style": "caption"}},
                        palabras=palabras)
    inicios = [float(x) for x in re.findall(r'class="clip cap[^"]*" data-start="([\d.]+)"', caps)]
    assert inicios and min(inicios) >= 1.9, inicios[:3]
    assert "Otro" not in caps.split("</style>")[1].split("hola")[0]


def test_grupos_cortos_legibles(tmp_path):
    _, caps = construir(tmp_path, {"look": {"caption": {"lines": 2, "size": 80}}})
    # El dueño pidió subtítulos más grandes (14-dic): la línea pequeña al 60 % y las sueltas al 85 % de la grande.
    assert ".cap .l1 { font-size:.6em; color:#fff; }" in caps
    assert ".cap .in > .l1:only-child { font-size:.85em; }" in caps


def test_con_dos_lineas_una_palabra_suelta_se_junta_con_la_siguiente(tmp_path):
    palabras = [{"text": "dile", "start": 0.5, "end": 0.8}, {"text": "a", "start": 1.2, "end": 1.3},
                {"text": "Peso", "start": 1.35, "end": 1.6}, {"text": "Pluma.", "start": 1.65, "end": 2.0}]
    palabras += [{"text": "hola", "start": 3 + i * 0.5, "end": 3 + i * 0.5 + 0.4} for i in range(66)]
    _, caps = construir(tmp_path, {"look": {"caption": {"lines": 2}}}, palabras=palabras)
    primero = re.search(r'id="cap-0".*?</div></div>', caps).group(0)
    assert "dile" in primero and "Pluma" in primero


def test_con_letra_grande_la_linea_grande_no_se_parte(tmp_path):
    # El dueño (14-dic): a 120 px «un pinche esclavo» se partía en dos renglones. La línea grande lleva solo lo que cabe
    # en un renglón (~960 px); lo demás sube a la línea pequeña, y la grande no salta de línea.
    textos = "wey Eres un pinche esclavo y no lo sabes todavía amigo mío".split()
    palabras = [{"text": t, "start": i * 0.3, "end": i * 0.3 + 0.25} for i, t in enumerate(textos * 7)]
    _, caps = construir(tmp_path, {"look": {"font": "Poppins", "caption": {"lines": 2, "size": 120, "weight": 800}},
                                   "captions": {"max_words": 5}}, palabras=palabras)
    assert ".cap .l2 { white-space:nowrap; }" in caps
    for l2 in re.findall(r'<span class="l2">(.*?)</span></div>', caps):
        texto = " ".join(re.findall(r'>([^<>]+)</span>', l2))
        assert len(texto) <= 14, texto
