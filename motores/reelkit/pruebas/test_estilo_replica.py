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
# Rehechas el 22-dic: el subtítulo 16 cruzaba el cierre; ahora se parte ahí (2 palabras antes, 1 en el cierre) y los
# siguientes solo cambian de número; diff comprobado contra a8fcf466.
HUELLAS = {"plantilla": "74ffbe257d838d4f6b6feeb4b54223ef4cc945bf", "solo": "a6fd637a0c62a0ad7659c2a4ab77e9324e7083c0"}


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
    E = estilo.leer({"look": {"font": "Comic Sans", "caption": {"size": 999, "weight": 550, "upper": "sí", "color": "red",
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
    assert E["video"]["contrast"] == 1.6 and E["video"]["saturation"] == 1.0 and E["video"]["grain"] == 1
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
    # P8 (22-dic): 800 sale en 800 (comun/letras trae ya los grosores 400–900; antes salía en 900).
    assert "font-size:72px; font-weight:800;" in caps and "text-transform:uppercase" in caps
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


def _cambios_de_plano(index):
    return [float(t) for t in re.findall(r'tl\.set\("#pres-move",\{[^}]*\},([0-9.]+)\);', index)]


def test_ritmo_plano_medio_manda_en_los_cambios_de_plano(tmp_path):
    """Prueba real del 20-dic: con presenter.auto el plano cambiaba cada N grupos de subtítulo, sin mirar
    spec.ritmo.plano_medio_s. Con él, un cambio cuando el plano ya dura plano_medio_s (en el primer grupo que llegue)."""
    auto = {"presenter": {"face": [540, 600], "auto": {"every": 1, "zoom": 1.2}}}
    sin_ritmo, _ = construir(tmp_path / "sin", auto)
    con_ritmo, _ = construir(tmp_path / "con", {**auto, "ritmo": {"plano_medio_s": 3.0}})
    sin, con = _cambios_de_plano(sin_ritmo), _cambios_de_plano(con_ritmo)
    assert min(b - a for a, b in zip(sin, sin[1:])) < 3.0  # every 1: un cambio en cada grupo
    huecos = [b - a for a, b in zip(con, con[1:])]
    assert huecos and all(3.0 <= h < 3.0 + 1.4 for h in huecos), con  # 1,39 s por grupo de 3 palabras


def test_ritmo_zoom_cada_s_manda_en_los_zooms(tmp_path):
    """spec.ritmo.zoom_cada_s: los zooms de presenter.auto, uno cada zoom_cada_s (en el primer grupo que llegue)."""
    index, _ = construir(tmp_path, {"presenter": {"face": [540, 600], "auto": {"every": 1, "zoom": 1.2}},
                                    "ritmo": {"zoom_cada_s": 4.0}})
    zooms = [float(t) for t in re.findall(r'tl\.set\("#pres-move",\{[^}]*scale:1\.2000\},([0-9.]+)\);', index)]
    huecos = [b - a for a, b in zip(zooms, zooms[1:])]
    assert len(zooms) >= 4 and all(4.0 <= h < 4.0 + 1.4 for h in huecos), zooms


def test_ritmo_todo_cortes_secos_quita_las_transiciones_del_reel(tmp_path):
    base = {"presenter": {"face": [540, 600], "auto": {"every": 1, "zoom": 1.2}}, "transitions": {"kinds": ["flash"]}}
    con, _ = construir(tmp_path / "con", base)
    secos, _ = construir(tmp_path / "secos", {**base, "ritmo": {"tipos_corte": {"duro": 1.0}}})
    flash = 'tl.to("#fx-flash",{opacity:1,'
    assert con.count(flash) >= 3 and secos.count(flash) == 0


def test_ritmo_cuenta_los_cortes_que_ya_trae_el_video(tmp_path):
    """La muestra de la prueba real ya venía montada (un corte cada 0,94 s): reelkit no añade cambios de plano donde el
    vídeo ya corta más rápido que plano_medio_s; donde el vídeo tiene un plano largo, sí."""
    hace_falta("ffmpeg")
    (tmp_path / "assets").mkdir(parents=True)
    colores = ["red", "blue", "green", "yellow", "white", "purple", "orange", "cyan", "gray"]
    entradas = []
    for c in colores:  # 8 planos de 1 s y uno de 12 s (del segundo 8 al 20)
        entradas += ["-f", "lavfi", "-t", "12" if c == "gray" else "1", "-i", f"testsrc2=s=180x320:r=30,hue=s=0,drawbox=c={c}:t=fill:w=90"]
    subprocess.run(["ffmpeg", "-v", "error", "-y", *entradas, "-filter_complex",
                    "".join(f"[{i}]" for i in range(len(colores))) + f"concat=n={len(colores)}:v=1[v]", "-map", "[v]",
                    "-pix_fmt", "yuv420p", str(tmp_path / "assets" / "talk_tight.mp4")], check=True)
    index, _ = construir(tmp_path, {"presenter": {"face": [540, 600], "auto": {"every": 1, "zoom": 1.2}},
                                    "ritmo": {"plano_medio_s": 3.0}})
    cambios = _cambios_de_plano(index)
    assert cambios and all(t >= 8.0 + 3.0 for t in cambios if t > 0.05), cambios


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


# ------------------------------------------------------------------ Fase 7 · R4 y R5 (diseño 2026-12-20-replica-fiel)
@pytest.mark.parametrize("color, sale", [("ink", "ink"), ("white", "white"), ("#FFD400", "#FFD400"), ("#1a2b3c", "#1a2b3c"),
                                         ("#FFF", "ink"), ("red", "ink"), ("#FFD400;}", "ink"), ("#12345G", "ink"), (3, "ink")])
def test_r4_color_del_subtitulo_solo_hex_de_6(color, sale):
    assert estilo.leer({"look": {"caption": {"color": color}}})["caption"]["color"] == sale


def test_r4_resaltado_color_opcional_y_estricto():
    assert estilo.leer({"look": {"caption": {"resaltado_color": "#E11D48"}}})["caption"]["resaltado"] == "#E11D48"
    for malo in ("#E11D4", "ink", "</style>", None):
        assert estilo.leer({"look": {"caption": {"resaltado_color": malo}}})["caption"].get("resaltado") is None


def test_r4_con_la_marca_manda_la_marca_y_con_identico_el_reel():
    marca = {"accent": "#1F7AF5", "ink": "#111111"}
    claro = {"look": {"caption": {"color": "#FFE600", "resaltado_color": "#E11D48"}}}
    oscuro = {"look": {"caption": {"color": "#202020"}}}
    c = estilo.leer({**claro, "brand": marca})["caption"]
    assert (c["color"], c.get("resaltado")) == ("white", None)  # claro → blanco; el acento es el de la marca
    assert estilo.leer({**oscuro, "brand": marca, "modo": "marca"})["caption"]["color"] == "ink"
    c = estilo.leer({**claro, "brand": marca, "modo": "identico"})["caption"]
    assert (c["color"], c["resaltado"]) == ("#FFE600", "#E11D48")
    assert estilo.leer(claro)["caption"]["color"] == "#FFE600"  # sin colores de marca, los del estilo


def test_r4_contraste_minimo_sobre_el_video(tmp_path):
    """La plantilla trae brand.accent: con «identico» mandan los colores del reel."""
    claro, oscuro = tmp_path / "claro", tmp_path / "oscuro"
    claro.mkdir(), oscuro.mkdir()
    _, caps = construir(claro, {"look": {"caption": {"color": "#FFE600", "stroke": 0, "shadow": "none", "resaltado_color": "#E11D48"}}, "modo": "identico"})
    regla = re.search(r"\.cap \.in, \.cap\.solo \.in \{[^}]*\}", caps).group(0)
    assert "color:#FFE600" in regla and "text-shadow:0 4px 18px rgba(0,0,0,.55)" in regla  # claro: sombra oscura mínima
    assert re.search(r"\.cap \.hl, \.cap\.solo \.hl \{[^}]*background:#E11D48", caps)
    _, caps = construir(oscuro, {"look": {"caption": {"color": "#202020", "stroke": 0, "shadow": "hard"}}, "modo": "identico"})
    regla = re.search(r"\.cap \.in, \.cap\.solo \.in \{[^}]*\}", caps).group(0)
    assert "color:#202020" in regla and "-webkit-text-stroke:4px #fff" in regla  # oscuro: contorno claro
    # Sin resaltado_color, en «identico» no hay palabra activa: nada se enciende ni se apaga (antes, con el acento).
    assert not re.search(r'color:"#202020"', caps)


def test_ec1_identico_blanco_sin_resaltado_no_rompe(tmp_path):
    """Revisión 21-dic (EC-1): blanco y sin resaltado_color, el acento es «#fff» (3 cifras) y luminancia petaba."""
    construir(tmp_path, {"look": {"caption": {"color": "white"}}, "modo": "identico"})


def test_ec1_luminancia_acepta_tres_cifras():
    import core  # noqa: E402 (engine/ ya está en sys.path)
    for f in (estilo.luminancia, core.luminancia):
        assert f("#fff") == f("#ffffff") and f("#111") == f("#111111")


def test_r5_letras_nuevas_y_parecidas():
    assert estilo.FUENTES[:13][-1] == "EB Garamond" and len(estilo.FUENTES) == 39  # P8: + Tinos, Crimson Pro, Inter Tight
    assert estilo.leer({"look": {"font": "Bebas Neue"}})["font"] == "Bebas Neue"
    assert all(v in estilo.FUENTES and k == k.lower() and k.title() not in estilo.FUENTES for k, v in estilo.PARECIDAS.items())
    assert estilo.letra_parecida("Proxima Nova") == "Montserrat" and estilo.letra_parecida(" bebas neue ") == "Bebas Neue"
    assert estilo.letra_parecida("Comic Sans") is None and estilo.letra_parecida(None) is None


def test_r5_parecidas_iguales_en_la_app():
    ts = (MOTORES.parent / "app/src/lib/replica.ts").read_text(encoding="utf-8")
    cuerpo = re.search(r"LETRAS_PARECIDAS[^=]*= \{(.*?)\};", ts, re.S).group(1)
    app = {(a or b): c for a, b, c in re.findall(r'(?:"([^"]+)"|([a-z]+)): "([^"]+)"', cuerpo)}
    assert app == estilo.PARECIDAS


# ------------------------------------------------------------------ contrato Fase 7: ritmo, sfx_eventos y musica
def test_contrato_ritmo_espejo_de_replica_ts():
    bueno = {"plano_medio_s": 1.8, "zoom_cada_s": 4.0, "cortes_al_ritmo": True,
             "tipos_corte": {"duro": 0.7, "zoom": 0.2, "barrido": 0.05, "fundido": 0.05}}
    assert estilo.ritmo({"ritmo": bueno}) == bueno
    assert estilo.ritmo({}) is None and estilo.ritmo({"ritmo": []}) is None
    malo = {"plano_medio_s": 0, "zoom_cada_s": "4", "cortes_al_ritmo": 1, "tipos_corte": {"duro": 1.2}, "tempo": 3}
    assert estilo.ritmo({"ritmo": malo}) is None
    assert estilo.ritmo({"ritmo": {"plano_medio_s": 2, "tipos_corte": {"salto": 0.5}}}) == {"plano_medio_s": 2}


def test_contrato_sfx_eventos_y_musica():
    ev = [{"tipo": "whoosh", "en": "corte", "frecuencia": 0.8, "ganancia_db": -12},
          {"tipo": "pop", "en": "palabra_resaltada", "frecuencia": 1},
          {"tipo": "boom", "en": "corte", "frecuencia": 1}, {"tipo": "pop", "en": "corte", "frecuencia": 1.5},
          {"tipo": "pop", "en": "corte", "frecuencia": 1, "archivo": "x.wav"}, {"tipo": "pop", "en": "nunca", "frecuencia": 1},
          {"tipo": "pop", "en": "corte", "frecuencia": True}, {"tipo": "pop", "en": "corte", "frecuencia": 1, "ganancia_db": 20}]
    assert estilo.sfx_eventos({"audio": {"sfx_eventos": ev}}) == ev[:2]
    assert estilo.sfx_eventos({"audio": {"sfx_eventos": "pop"}}) == [] and estilo.sfx_eventos({}) == []
    assert estilo.sfx_eventos({"audio": {"sfx_eventos": ev[:1] * 30}}) == ev[:1] * 20
    m = {"bpm": 120, "energia": "alta", "claridad": 0.7, "fase_s": 0.31}
    assert estilo.musica({"audio": {"musica": m}}) == m
    for malo in ({"bpm": 500, "energia": "alta"}, {"bpm": 120, "energia": "fuerte"}, {"bpm": 120},
                 {"bpm": 120, "energia": "media", "fase_s": "0"}, {"bpm": 120, "energia": "media", "src": "https://x"}):
        assert estilo.musica({"audio": {"musica": malo}}) is None, malo


def test_d8_musica_desde_solo_fuerte_o_inicio():
    """Contrato común (espejo de replica.ts): audio.musica_desde «fuerte» (por defecto) o «inicio»; otro valor se quita."""
    assert estilo.musica_desde({"audio": {"musica_desde": "inicio"}}) == "inicio"
    for spec in ({}, {"audio": {"musica_desde": "fuerte"}}, {"audio": {"musica_desde": "medio"}}, {"audio": "x"}, None):
        assert estilo.musica_desde(spec) == "fuerte", spec


def test_r4_identico_las_palabras_verdes_salen_con_el_resaltado_del_reel():
    """Prueba real 20-dic («preuba 05»): el reel solo resalta en amarillo; con «identico» el verde de la marca
    (brand.good, el que pone enfasis_auto a «gratis» y al dinero) no entra: la palabra verde sale como las demás."""
    from types import SimpleNamespace
    ctx = SimpleNamespace(BLUE="#FFE81F", GREEN="#16A34A", INK="#111111")
    base = {"brand": {"accent": "#FFE81F", "good": "#16A34A"}, "modo": "identico"}
    texto = estilo.css_subtitulos(estilo.leer({**base, "look": {"caption": {"hl": "text", "resaltado_color": "#FFE81F"}}}), ctx)
    assert "#16A34A" not in texto and re.search(r"\.cap \.hl\.g, \.cap\.solo \.hl\.g \{[^}]*color:#FFE81F", texto)
    caja = estilo.css_subtitulos(estilo.leer({**base, "look": {"caption": {"hl": "box", "resaltado_color": "#FFE81F"}}}), ctx)
    assert re.search(r"\.cap \.hl\.g, \.cap\.solo \.hl\.g \{[^}]*background:#FFE81F", caja)
    # Con la marca, el verde sigue siendo el de la marca.
    marca = estilo.css_subtitulos(estilo.leer({**base, "modo": "marca", "look": {"caption": {"hl": "text", "resaltado_color": "#FFE81F"}}}), ctx)
    assert re.search(r"\.cap \.hl\.g, \.cap\.solo \.hl\.g \{[^}]*color:#16A34A", marca)

def test_una_linea_parte_el_grupo_que_no_cabe_en_un_renglon(tmp_path):
    """Prueba real del 20-dic (estilo «preuba 05», lines:1 a 80 px en mayúsculas): «OTRO COMENTARIO ESTÚPIDO» no cabía en
    los ~1000 px y saltaba a dos renglones, y en el cierre (96 px) «CONCIERTO DE GRATIS» también. Con lines:1 el grupo
    que no cabe se parte en grupos seguidos, cada uno desde su primera palabra; los que caben, como estaban."""
    palabras = [{"text": t, "start": a, "end": b} for t, a, b in [
        ("Otro", 0.2, 0.8), ("comentario", 0.9, 1.6), ("estúpido,", 1.6, 2.4),
        ("si", 3.0, 3.2), ("verdad", 3.2, 3.6), ("eres", 3.6, 4.0)]]
    cambios = {"captions": {"max_words": 3},
               "look": {"font": "Montserrat", "caption": {"size": 80, "weight": 900, "upper": True, "color": "white",
                                                          "y": 930, "lines": 1, "anim": "none"}}}
    _, caps = construir(tmp_path, cambios, palabras=palabras)
    grupos = [re.sub(r"<[^>]+>", "", g).split() for g in re.findall(r'<div class="in">(.*?)</div>', caps)]
    assert ["Otro", "comentario"] in grupos and ["estúpido"] in grupos, grupos
    assert ["si", "verdad", "eres"] in grupos, grupos
    tramos = [(float(a), float(a) + float(d)) for a, d in re.findall(r'class="clip cap[^"]*" data-start="([\d.]+)" data-duration="([\d.]+)"', caps)]
    assert all(tramos[i][0] >= tramos[i - 1][1] - 1e-9 for i in range(1, len(tramos))), tramos  # nunca dos a la vez


def test_partir_largos_sin_una_linea_no_toca_nada():
    g = [[["comentario", 0.0, 1.0], ["estúpidísimo", 1.0, 2.0], ["larguísimo", 2.0, 3.0]]]
    assert estilo.partir_largos(estilo.VACIO, g, 99) is g
    assert estilo.partir_largos(estilo.leer({"look": {"caption": {"lines": 2}}}), g, 99) is g


def test_identico_sin_resaltado_del_reel_no_enciende_la_palabra_activa():
    """Modo idéntico sin resaltado_color: ninguna palabra se colorea, tampoco la activa con el azul de la marca."""
    spec = {"modo": "identico", "look": {"caption": {"color": "white"}}}
    assert estilo.activa(estilo.leer(spec), spec) is False
    con_color = {"modo": "identico", "look": {"caption": {"color": "white", "resaltado_color": "#FFE600"}}}
    assert estilo.activa(estilo.leer(con_color), con_color) is True
    marca = {"modo": "marca", "look": {"caption": {"color": "white"}}}
    assert estilo.activa(estilo.leer(marca), marca) is True
    sin_caption = {"modo": "identico", "look": {"font": "Inter"}}
    assert estilo.activa(estilo.leer(sin_caption), sin_caption) is False


def test_identico_sin_resaltado_no_pinta_con_el_azul_de_la_marca():
    """lines:2 pintaba la línea grande y «resalte» barría cada palabra con ctx.BLUE: en idéntico, el color del texto."""
    from types import SimpleNamespace
    ctx = SimpleNamespace(BLUE="#1F7AF5", GREEN="#16A34A", INK="#111111")
    for caption in ({"color": "white", "lines": 2}, {"color": "white", "anim": "resalte"}):
        css = estilo.css_subtitulos(estilo.leer({"modo": "identico", "look": {"caption": caption}}), ctx)
        assert "#1F7AF5" not in css, caption
        assert "linear-gradient" not in css, caption  # ni una caja del color del texto que tape la palabra
        assert "#1F7AF5" in estilo.css_subtitulos(estilo.leer({"look": {"caption": caption}}), ctx)  # marca: como hoy


def test_resaltado_frecuencia_y_musica_desde_se_validan():
    leer = lambda v: estilo.leer({"look": {"caption": {"resaltado_frecuencia": v}}})["caption"].get("frecuencia")
    assert leer(0.4) == 0.4 and leer(0) == 0 and leer(1) == 1
    for malo in (1.2, -0.1, "0.3", True, None, float("nan")):
        assert leer(malo) is None, malo
    assert estilo.musica_desde({}) == "fuerte" and estilo.musica_desde({"audio": {"musica_desde": "inicio"}}) == "inicio"
    for malo in ("final", 0, ["inicio"], None):
        assert estilo.musica_desde({"audio": {"musica_desde": malo}}) == "fuerte", malo


def test_partir_largos_mide_con_la_letra_del_estilo():
    """Antes, un ancho medio fijo por letra: una letra estrecha (League Gothic) partía grupos que cabían y una ancha
    (Archivo Black) dejaba pasar grupos que saltaban a dos renglones. Ahora se mide con la letra del estilo."""
    g = [("ESTO", 1.0, 1.3), ("NO", 1.3, 1.5), ("CABE", 1.5, 1.8), ("NUNCA", 1.8, 2.1), ("MAS", 2.1, 2.3)]
    caption = {"size": 110, "upper": True, "lines": 1}
    estrecha = estilo.leer({"look": {"font": "League Gothic", "caption": caption}})
    ancha = estilo.leer({"look": {"font": "Archivo Black", "caption": caption}})
    assert estilo.partir_largos(estrecha, [g], 99) == [g]
    assert len(estilo.partir_largos(ancha, [g], 99)) == 2
    assert estilo.ancho_texto(estrecha, "ESTO NO CABE", 100) < 0.7 * estilo.ancho_texto(ancha, "ESTO NO CABE", 100)


def test_la_tabla_de_anchos_es_la_de_las_letras_del_repo():
    pytest.importorskip("fontTools.ttLib")
    import anchos_letras  # noqa: PLC0415
    assert json.loads(anchos_letras.SALIDA.read_text(encoding="utf-8")) == anchos_letras.calcular()


def test_partir_largos_cuenta_la_caja_de_las_resaltadas():
    """Revisión 21-dic: Montserrat 900 en mayúsculas a 86 px, un grupo de ~950 px con 2 palabras en caja (28 px cada
    una) ya no cabe en 1000 px y saltaba a dos renglones. Las cajas, «resalte», «crece» y «pildora» ocupan sitio."""
    caption = {"size": 86, "upper": True, "lines": 1, "weight": 900}
    E = estilo.leer({"look": {"font": "Montserrat", "caption": caption}})
    palabras = "NADIE TE LO DICE AL"
    g = [(w, i * 0.3, i * 0.3 + 0.3) for i, w in enumerate(palabras.split())]
    assert 920 < estilo.ancho_texto(E, palabras, 86) <= 960  # sin cajas cabe
    assert estilo.partir_largos(E, [g], 99) == [g]
    assert len(estilo.partir_largos(E, [g], 99, {"NADIE", "DICE"})) == 2
    # Con hl «text» las resaltadas no llevan caja: cabe igual.
    texto = estilo.leer({"look": {"font": "Montserrat", "caption": {**caption, "hl": "text"}}})
    assert estilo.partir_largos(texto, [g], 99, {"NADIE", "DICE"}) == [g]
    crece = estilo.leer({"look": {"font": "Montserrat", "caption": {**caption, "hl": "text", "anim": "crece"}}})
    assert len(estilo.partir_largos(crece, [g], 99, {"NADIE", "DICE"})) == 2
    for anim in ("resalte", "pildora"):
        otro = estilo.leer({"look": {"font": "Montserrat", "caption": {**caption, "anim": anim}}})
        assert len(estilo.partir_largos(otro, [g], 99)) == 2, anim
