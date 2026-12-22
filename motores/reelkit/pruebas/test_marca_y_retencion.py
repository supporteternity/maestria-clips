"""Marca en cada vídeo y retención (diseño 2026-12-18-marca-y-versiones-entre-estilos, §3.1 y §3.2).

La marca manda en lo que es de la marca (acento validado, texto legible encima, sin el azul de Maestria fijo, @usuario en
el cierre, su letra solo en titulares) y cada estilo conserva su forma. Retención: gancho entero y opaco en t=0, subtítulos
dentro de la zona segura (≤ 1330 px), palabra activa, punch-in en las palabras resaltadas y nada de peso 800.
D4 (el dueño, 18-dic): la letra de la marca va también al subtítulo, como en estilo-replica."""
from __future__ import annotations

import json
import re
import sys

import pytest

from conftest import MOTORES
from reelkit import calidad
from test_estilo_replica import construir

KIT = MOTORES / "reelkit" / "kit"
ESTILOS = MOTORES / "reelkit" / "estilos"
sys.path.insert(0, str(KIT / "engine"))
import core  # noqa: E402
import estilo  # noqa: E402

MARCA = {"accent": "#1F7AF5", "good": "#16A34A", "bad": "#E5322D", "ink": "#111111"}
GRAFICOS = [
    {"tipo": "icono", "t": 3, "dur": 2, "emoji": "🔥", "texto": "Clave"},
    {"tipo": "nota", "t": 6, "dur": 3, "titulo": "La clave", "texto": "Aprender técnicas", "resalta": "técnicas"},
    {"tipo": "dato", "t": 13.2, "dur": 2.5, "valor": 87, "sufijo": "%", "etiqueta": "cierra más"},
    {"tipo": "lista", "t": 16.6, "dur": 3.5, "titulo": "Tres pasos", "items": ["Escucha", "Pregunta", "Cierra"]},
    {"tipo": "golpe", "t": 21.5, "dur": 1.5, "palabra": "VENDE"},
]


def ctx_de(tmp_path, brand):
    (tmp_path / "spec.json").write_text(json.dumps({"brand": brand}), encoding="utf-8")
    (tmp_path / "segments.json").write_text(json.dumps({"speed": 1.0, "segments": [[0.0, 10.0]]}), encoding="utf-8")
    return core.Ctx(str(tmp_path / "spec.json"))


def todo_el_html(tmp_path):
    return "".join(p.read_text(encoding="utf-8") for p in [tmp_path / "index.html",
                                                            *sorted((tmp_path / "compositions").glob("*.html"))])


def de_serie(slug):
    spec = json.loads((ESTILOS / slug / "spec.json").read_text(encoding="utf-8"))
    spec["cta"].update({"keyword": "GUIA", "t": 30.0, "box_at": 30.4, "type_at": 31.0, "dm_at": 31.6})
    spec["teaser"] = None  # construir parte de la plantilla, que trae teaser; los de serie no
    return spec


# ------------------------------------------------------------------ §3.1 colores de la marca
# None no: P8 (22-dic) brand.accent null = el reel no tiene acento (test_replica_identica_p8).
@pytest.mark.parametrize("malo", ["red", "#12345", "#1F7AF5;}", "#GGGGGG", 7, "#1f7af5 "])
def test_un_color_que_no_es_rrggbb_usa_el_de_serie(tmp_path, malo):
    ctx = ctx_de(tmp_path, {"accent": malo, "good": malo, "bad": malo, "ink": malo, "estilo_accent": malo})
    assert (ctx.BLUE, ctx.GREEN, ctx.RED, ctx.INK) == ("#1F7AF5", "#16A34A", "#E5322D", "#111111")


def test_un_brand_que_no_es_objeto_usa_los_de_serie(tmp_path):
    assert ctx_de(tmp_path, "rojo").BLUE == "#1F7AF5"


def test_los_colores_rrggbb_valen_en_mayusculas_y_minusculas(tmp_path):
    ctx = ctx_de(tmp_path, {"accent": "#f8f850", "good": "#00AA00", "bad": "#aa0000", "ink": "#222222"})
    assert (ctx.BLUE, ctx.GREEN, ctx.RED, ctx.INK) == ("#f8f850", "#00AA00", "#aa0000", "#222222")


@pytest.mark.parametrize("acento, sobre", [("#1F7AF5", "#fff"), ("#0050E0", "#fff"), ("#299046", "#fff"),
                                           ("#C4735C", "#fff"), ("#F8F850", "#111"), ("#2DD5F0", "#111"),
                                           ("#FFFFFF", "#111"), ("#000000", "#fff")])
def test_on_es_el_texto_legible_encima_del_acento(tmp_path, acento, sobre):
    assert ctx_de(tmp_path, {"accent": acento}).ON == sobre


def test_texto_encima_de_un_acento_claro_es_oscuro(tmp_path):
    construir(tmp_path, {"brand": {**MARCA, "accent": "#F8F850"}, "graficos_clip": GRAFICOS,
                         "hook": {"words": 3, "dur": 2.0, "style": "box", "y": 420}}, solo=False)
    caps = (tmp_path / "compositions" / "captions.html").read_text(encoding="utf-8")
    index = (tmp_path / "index.html").read_text(encoding="utf-8")
    assert ".cap .hl { background:#F8F850; color:#111;" in caps
    assert "background:#F8F850; color:#111;" in index  # teaser
    assert "background:#F8F850;color:#111;" in index  # caja del gancho
    cta = (tmp_path / "compositions" / "cta.html").read_text(encoding="utf-8")
    assert re.search(r"#dm-pill \{[^}]*background:#F8F850; color:#111;", cta)
    golpe = next(p.read_text(encoding="utf-8") for p in (tmp_path / "compositions").glob("g*.html")
                 if 'id="fo"' in p.read_text(encoding="utf-8"))
    assert re.search(r"#w \{[^}]*color:#111;", golpe)


def test_no_queda_el_azul_de_maestria_escrito_a_mano(tmp_path):
    construir(tmp_path, {"brand": {**MARCA, "accent": "#C4735C"}}, solo=False)
    todo = todo_el_html(tmp_path)
    assert "rgba(31,122,245" not in todo
    assert "rgba(196,115,92,.55)" in todo and "rgba(196,115,92,.45)" in todo  # las sombras salen del acento


def test_acepta_estilo_accent_sin_romper(tmp_path):
    index, _ = construir(tmp_path, {"brand": {**MARCA, "estilo_accent": "#F8F850"}})
    assert "#1F7AF5" in index


# ------------------------------------------------------------------ §3.1 @usuario
@pytest.mark.parametrize("estilo_cierre", [None, "texto"])
def test_el_usuario_sale_en_el_cierre(tmp_path, estilo_cierre):
    spec = json.loads((KIT / "examples" / "spec.template.json").read_text(encoding="utf-8"))
    cta = {**spec["cta"], **({"style": estilo_cierre} if estilo_cierre else {})}
    construir(tmp_path, {"brand": {**MARCA, "handle": "@mi.marca_2"}, "cta": cta})
    c = (tmp_path / "compositions" / "cta.html").read_text(encoding="utf-8")
    assert '<div id="cta-handle">@mi.marca_2</div>' in c
    assert 'tl.fromTo("#cta-handle"' in c
    assert "@mi.marca_2" not in (tmp_path / "index.html").read_text(encoding="utf-8")  # sin marca de agua


@pytest.mark.parametrize("malo", ["@a<b>", "sin_arroba", "@" + "x" * 31, "@a b", 5, "@"])
def test_un_usuario_no_valido_no_sale(tmp_path, malo):
    construir(tmp_path, {"brand": {**MARCA, "handle": malo}})
    c = (tmp_path / "compositions" / "cta.html").read_text(encoding="utf-8")
    assert "cta-handle" not in c and "<b>" not in c


# ------------------------------------------------------------------ §3.1 letra de la marca (D4: también subtítulos)
def test_la_letra_de_la_marca_va_a_los_titulares_y_al_subtitulo(tmp_path):
    spec = de_serie("viral2")  # subtítulo en Oswald, gancho plain, cierre en texto
    spec["brand"] = {**spec["brand"], "font": "Poppins"}
    spec["graficos_clip"] = GRAFICOS
    index, caps = construir(tmp_path, spec)
    assert "'Poppins'" in caps and "Oswald" not in caps
    gancho = re.search(r'<div id="hook".*?</div>', index, re.S).group()
    assert "'Poppins'" in gancho
    assert "'Poppins'" in (tmp_path / "compositions" / "cta.html").read_text(encoding="utf-8")
    for g in (tmp_path / "compositions").glob("g*.html"):
        assert "'Poppins'" in g.read_text(encoding="utf-8"), g.name


def test_sin_letra_de_marca_los_titulares_siguen_con_la_del_estilo(tmp_path):
    index, caps = construir(tmp_path, de_serie("viral2"))
    assert "'Oswald'" in re.search(r'<div id="hook".*?</div>', index, re.S).group()
    assert "'Oswald'" in (tmp_path / "compositions" / "cta.html").read_text(encoding="utf-8")


def test_la_letra_de_la_marca_entra_en_el_cierre_con_caja(tmp_path):
    construir(tmp_path, {"brand": {**MARCA, "font": "Poppins"}})
    assert "'Poppins'" in (tmp_path / "compositions" / "cta.html").read_text(encoding="utf-8")
    assert "'Poppins'" in (tmp_path / "compositions" / "captions.html").read_text(encoding="utf-8")


def test_una_letra_de_marca_fuera_de_la_lista_no_entra(tmp_path):
    E = estilo.leer({"brand": {"font": "Comic Sans"}, "look": {"font": "Oswald"}})
    assert E["font"] == "Oswald" and E["titular"] == "Oswald"
    E = estilo.leer({"brand": {"font": "Poppins"}})
    assert E["font"] == "Poppins" and E["titular"] == "Poppins"


# ------------------------------------------------------------------ §3.2 gancho en el fotograma 0
@pytest.mark.parametrize("slug", ["albert-explosivo", "animationviral", "minecraft", "viral2", "edicion-claude-v2"])
def test_el_gancho_esta_entero_y_opaco_en_t0(tmp_path, slug):
    palabras = [{"text": "hola", "start": 0.6 + i * 0.5, "end": 0.6 + i * 0.5 + 0.4} for i in range(70)]
    index, _ = construir(tmp_path, de_serie(slug), palabras=palabras)
    div = re.search(r'<div id="hook"[^>]*>', index).group()
    assert "opacity:0" not in div
    js = re.findall(r'tl\.fromTo\("#hook",(\{[^}]*\}),(\{[^}]*\}),([\d.]+)\);', index)
    assert js and all("opacity" not in a + b for a, b, _ in js)  # golpe de escala, sin fundido
    assert float(js[0][2]) == 0.0
    assert calidad.momento_del_gancho(index) == 0.0


def test_calidad_mide_cuando_se_ve_el_gancho():
    viejo = ('<div id="hook" data-layout-ignore style="position:absolute;z-index:22;opacity:0">x</div>'
             '<script>tl.fromTo("#hook",{scale:.4,opacity:0},{scale:1,opacity:1,duration:.3,ease:"back.out(2.2)"},1.200);'
             '</script>')
    assert calidad.momento_del_gancho(viejo) == 1.5
    assert calidad.momento_del_gancho("<div id='otro'></div>") is None


def _proyecto(tmp_path, spec, index=None):
    (tmp_path / "spec.json").write_text(json.dumps(spec), encoding="utf-8")
    (tmp_path / "segments.json").write_text(json.dumps({"speed": 1.0, "segments": [[0.0, 10.0]]}), encoding="utf-8")
    (tmp_path / "transcript.json").write_text(json.dumps({"words": [{"text": "hola", "start": 0.1, "end": 0.4}]}),
                                              encoding="utf-8")
    if index is not None:
        (tmp_path / "index.html").write_text(index, encoding="utf-8")
    return {m["id"]: m for m in calidad.calcular(tmp_path / "no-existe.mp4", tmp_path)["medidas"]}


def test_calidad_no_da_verde_a_un_hook_que_no_se_ve_al_empezar(tmp_path):
    index = ('<div id="hook" style="opacity:0">x</div>'
             '<script>tl.fromTo("#hook",{scale:.4,opacity:0},{scale:1,opacity:1,duration:.3},1.700);</script>')
    res = _proyecto(tmp_path, {"hook": {"words": 3}}, index)
    assert res["gancho"]["valor"] == 2.0 and res["gancho"]["estado"] == "ambar"


def test_calidad_sin_index_no_inventa_el_gancho(tmp_path):
    assert _proyecto(tmp_path, {"hook": {"words": 3}})["gancho"]["estado"] == "sin_medir"


def test_calidad_spec_con_hook_que_no_se_monto_mira_el_teaser(tmp_path):
    res = _proyecto(tmp_path, {"hook": {"words": 3}, "teaser": {"html": "Comenta", "from": 0.2}}, "<div></div>")
    assert res["gancho"]["valor"] == 0.2


# ------------------------------------------------------------------ §3.2 zona segura
def _alto(size, lineas=1):
    # 1,2 por renglón: line-height 1,1 más lo que sobresalen la letra, el trazo y la caja (hyperframes check medía
    # 1333,8 px con 1,1 en minecraft).
    return round(size * 1.2 * (1.6 if lineas == 2 else 1))


@pytest.mark.parametrize("slug", ["maestria", "albert-explosivo", "animationviral", "minecraft", "viral2",
                                  "edicion-claude-v2"])
def test_ningun_subtitulo_baja_de_1330(tmp_path, slug):
    spec = de_serie(slug)
    construir(tmp_path, spec, solo=True)
    caps = (tmp_path / "compositions" / "captions.html").read_text(encoding="utf-8")
    c = (spec.get("look") or {}).get("caption") or {"size": 86, "lines": 1}
    # la última de cada selector es la que manda; por arriba (top) se cuenta un renglón, por abajo (K4) ya es el borde
    reglas = {s: ("top", int(v)) for s, v in re.findall(r"(\.cap[^{]*)\{\s*top:(\d+)px", caps)}
    reglas.update({s: ("bottom", int(v)) for s, v in re.findall(r"(\.cap[^{]*)\{\s*top:auto; bottom:(\d+)px", caps)})
    assert reglas
    for sel, (lado, v) in reglas.items():
        tam = 96 if ".cta" in sel else c["size"]
        borde = 1920 - v if lado == "bottom" else v + _alto(tam, 1 if ".cta" in sel else c["lines"])
        assert borde <= 1330, (sel, lado, v)


@pytest.mark.parametrize("slug", ["albert-explosivo", "animationviral", "minecraft", "viral2", "edicion-claude-v2"])
def test_la_altura_del_estilo_se_ve_tambien_sin_escenas(tmp_path, slug):
    """Sin escenas cada grupo lleva .full y .solo: la altura del estilo (acotada) es la que manda, no la de serie."""
    spec = de_serie(slug)
    construir(tmp_path, spec, solo=True)
    caps = (tmp_path / "compositions" / "captions.html").read_text(encoding="utf-8")
    c = spec["look"]["caption"]
    y = min(c["y"], 1330 - _alto(c["size"], c["lines"]))
    assert f".cap, .cap.solo {{ top:auto; bottom:{1920 - y - _alto(c['size'], c['lines'])}px; }}" in caps
    assert estilo.leer(spec)["caption"]["y"] == y


# ------------------------------------------------------------------ §3.2 palabra activa
PALABRAS = [{"text": t, "start": i * 0.5, "end": i * 0.5 + 0.4}
            for i, t in enumerate(("uno dos tres gratis cinco seis siete ocho " * 9).split())]


def test_palabra_activa_en_el_acento_y_la_anterior_vuelve_a_su_color(tmp_path):
    construir(tmp_path, de_serie("minecraft"), palabras=PALABRAS)
    caps = (tmp_path / "compositions" / "captions.html").read_text(encoding="utf-8")
    sets = re.findall(r'tl\.set\("#(w\d+-\d+)",\{color:"([^"]+)"\},([\d.]+)\);', caps)
    assert sets
    encendidas = {w for w, c, _ in sets if c == "#F8F850"}
    apagadas = {w for w, c, _ in sets if c == "#fff"}
    assert encendidas and apagadas and apagadas <= encendidas
    # la palabra se enciende al decirse y se apaga cuando entra la siguiente del mismo grupo
    on = {w: float(t) for w, c, t in sets if c == "#F8F850"}
    off = {w: float(t) for w, c, t in sets if c == "#fff"}
    for w, t in off.items():
        g, i = w[1:].split("-")
        assert t == on[f"w{g}-{int(i) + 1}"] and t > on[w]


def test_palabra_activa_no_pinta_las_resaltadas(tmp_path):
    spec = de_serie("maestria")
    spec["captions"]["highlight"] = ["gratis"]
    construir(tmp_path, spec, palabras=PALABRAS)
    caps = (tmp_path / "compositions" / "captions.html").read_text(encoding="utf-8")
    hl = set(re.findall(r'<span class="w hl" id="(w\d+-\d+)"', caps))
    assert hl
    pintadas = set(re.findall(r'tl\.set\("#(w\d+-\d+)",\{color:', caps))
    assert pintadas and not hl & pintadas


def test_palabra_activa_apagada_con_dos_lineas(tmp_path):
    construir(tmp_path, de_serie("edicion-claude-v2"), palabras=PALABRAS)
    caps = (tmp_path / "compositions" / "captions.html").read_text(encoding="utf-8")
    assert not re.search(r'tl\.set\("#w\d+-\d+",\{color:', caps)


# ------------------------------------------------------------------ §3.2 punch-in en las resaltadas
@pytest.mark.parametrize("slug", ["minecraft", "viral2", "maestria"])
def test_punch_in_en_cada_palabra_resaltada(tmp_path, slug):
    spec = de_serie(slug)
    spec["captions"]["highlight"] = ["gratis"]
    index, _ = construir(tmp_path, spec, palabras=PALABRAS)
    sets = re.findall(r'tl\.set\("#pres-move",\{x:[-\d.]+,y:[-\d.]+,scale:([\d.]+)\},([\d.]+)\);', index)
    momentos = [round(w["start"] / 1.08, 3) for w in PALABRAS if w["text"] == "gratis" and w["start"] / 1.08 < 27.4]
    punch = {float(t): float(s) for s, t in sets}
    for t in momentos:
        assert punch.get(t, 0) >= 1.1 - 1e-6, (t, sorted(punch.items())[:8])
        # vuelve al encuadre de ese momento, antes del paso al cierre (t_cta − 0,15; HF-3)
        assert round(min(t + 0.5, 30.0 / 1.08 - 0.16), 3) in punch


def test_sin_resaltadas_no_hay_punch_nuevo(tmp_path):
    index, _ = construir(tmp_path, de_serie("minecraft"), palabras=PALABRAS)
    assert not re.search(r'tl\.set\("#pres-move",\{[^}]*scale:1\.1', index)


# ------------------------------------------------------------------ §3.2 letras sin red
def test_no_queda_peso_800(tmp_path):
    construir(tmp_path, {"brand": MARCA, "graficos_clip": GRAFICOS}, solo=False)
    assert not re.search(r"font-weight:\s*800", todo_el_html(tmp_path))


def test_animationviral_sale_en_900(tmp_path):
    construir(tmp_path, de_serie("animationviral"))
    todo = todo_el_html(tmp_path)
    assert not re.search(r"font-weight:\s*800", todo) and "font-weight:900" in todo
    assert estilo.leer(de_serie("animationviral"))["caption"]["weight"] == 900


def test_el_usuario_va_al_lado_del_logo_sin_tarjeta(tmp_path):
    """Con main (cierre-logo-sin-fondo): el logo sale solo, sin tarjeta, y el @usuario en la misma fila."""
    from test_logo_cierre import LOGO, logo_png
    logo_png(tmp_path / LOGO)
    construir(tmp_path, {"brand": {**MARCA, "logo": LOGO, "handle": "@mi.marca"}})
    c = (tmp_path / "compositions" / "cta.html").read_text(encoding="utf-8")
    fila = re.search(r'<div id="cta-logo-fila".*?</div></div>', c, re.S).group()
    assert fila.index('id="cta-logo"') < fila.index('<div id="cta-handle">@mi.marca</div>')
    regla = re.search(r"#cta-logo \{[^}]*\}", c).group()
    assert "background" not in regla and "box-shadow" not in regla


# ------------------------------------------------------------------ revisión 18-dic (K2–K9, D4)
def test_d4_la_letra_de_la_marca_tambien_va_al_subtitulo(tmp_path):
    """D4 (el dueño, 18-dic): como en estilo-replica, la letra de la marca manda también en los subtítulos."""
    spec = de_serie("viral2")  # subtítulo en Oswald
    spec["brand"] = {**spec["brand"], "font": "Poppins"}
    _, caps = construir(tmp_path, spec)
    assert ".cap .in { font-family:'Poppins', Inter, sans-serif; }" in caps and "Oswald" not in caps
    assert estilo.leer({"brand": {"font": "Comic Sans"}, "look": {"font": "Oswald"}})["font"] == "Oswald"


def test_k7_palabra_activa_por_estilo_con_caption_activa(tmp_path):
    spec = de_serie("minecraft")
    spec["look"]["caption"]["activa"] = False
    construir(tmp_path, spec, palabras=PALABRAS)
    caps = (tmp_path / "compositions" / "captions.html").read_text(encoding="utf-8")
    assert not re.search(r'tl\.set\("#w\d+-\d+",\{color:', caps)
    assert estilo.activa(estilo.leer({}), {}) is True  # encendida por defecto


def _sets_de_color(tmp_path):
    caps = (tmp_path / "compositions" / "captions.html").read_text(encoding="utf-8")
    return caps, re.findall(r'tl\.set\("#(w\d+-\d+)",\{([^}]*)\},([\d.]+)\);', caps)


def test_k2_un_acento_claro_sobre_fondo_claro_no_se_pinta_como_texto(tmp_path):
    spec = de_serie("maestria")  # subtítulo en INK sobre el fondo claro de las escenas
    spec["brand"] = {**MARCA, "accent": "#F8F850"}
    spec.pop("scenes", None)  # con las escenas de la plantilla
    construir(tmp_path, spec, solo=False, palabras=PALABRAS)
    caps, sets = _sets_de_color(tmp_path)
    claros = set(re.findall(r'<div id="cap-(\d+)" class="clip cap" ', caps))  # texto oscuro sobre el fondo de las escenas
    sets = [(w, v) for w, v, _ in sets if w[1:].split("-")[0] in claros]
    assert sets
    assert not any(v == 'color:"#F8F850"' for _, v in sets)  # amarillo sobre #ECECEA no se lee (1,04:1)
    assert any('backgroundColor:"#F8F850"' in v and 'color:"#111"' in v for _, v in sets)  # caja con ON


def test_k2_un_acento_que_contrasta_sigue_como_texto(tmp_path):
    spec = de_serie("maestria")
    spec["brand"] = MARCA  # #1F7AF5 sobre #ECECEA da 3,44:1
    spec.pop("scenes", None)
    construir(tmp_path, spec, solo=False, palabras=PALABRAS)
    _, sets = _sets_de_color(tmp_path)
    assert any(v == 'color:"#1F7AF5"' for _, v, _ in sets)


def test_k3_texto_sobre_el_verde_con_su_propio_on(tmp_path):
    ctx = ctx_de(tmp_path, {"accent": "#1F7AF5", "good": "#22C55E"})  # blanco sobre #22C55E da 2,28:1
    assert ctx.ON == "#fff" and ctx.ON_G == "#111"
    css = ctx.card_css()
    assert ".chip.g { background:#22C55E; color:#111; }" in css
    assert ".hdr .k.g { background:#22C55E; color:#111; }" in css
    construir(tmp_path / "r", {"brand": {"accent": "#1F7AF5", "good": "#22C55E"}})
    caps = (tmp_path / "r" / "compositions" / "captions.html").read_text(encoding="utf-8")
    assert ".cap .hl.g { background:#22C55E; color:#111; }" in caps


@pytest.mark.parametrize("slug", ["maestria", "minecraft", "viral2", "albert-explosivo", "animationviral"])
def test_k4_los_subtitulos_cerca_de_la_zona_segura_se_anclan_por_abajo(tmp_path, slug):
    """Si un grupo salta de renglón, crece hacia arriba: el borde de abajo no pasa de 1330 (1920 − 590)."""
    spec = de_serie(slug)
    _, caps = construir(tmp_path, spec, solo=True)
    reglas = dict(re.findall(r"(\.cap[^{]*)\{\s*top:auto; bottom:(\d+)px", caps))
    assert any(".full" in s for s in reglas) and any(".cta" in s for s in reglas)
    for sel, abajo in reglas.items():
        assert 1920 - int(abajo) <= 1330, (sel, abajo)
    if spec.get("look"):  # la altura del estilo (sin escenas) también va por abajo
        assert any(s.strip() == ".cap, .cap.solo" for s in reglas)


def test_k4_un_grupo_largo_de_minecraft_no_baja_de_1330(tmp_path):
    palabras = [{"text": t, "start": 0.5 + i * 0.4, "end": 0.8 + i * 0.4}
                for i, t in enumerate(("aprender técnicas nuevas " * 30).split())]
    _, caps = construir(tmp_path, de_serie("minecraft"), solo=True, palabras=palabras)
    assert "TÉCNICAS" in caps.upper()
    assert re.search(r"\.cap, \.cap\.solo \{ top:auto; bottom:(\d+)px", caps)


def test_k5_cierre_con_caja_en_la_letra_de_la_marca_aunque_coincida_con_la_del_estilo(tmp_path):
    spec = de_serie("animationviral")  # look.font Montserrat
    spec["brand"] = {**spec["brand"], "font": "Montserrat"}
    spec["cta"].pop("style", None)  # cierre con caja
    construir(tmp_path, spec)
    cta = (tmp_path / "compositions" / "cta.html").read_text(encoding="utf-8")
    assert "#cta-box, #cta-dm { font-family:'Montserrat', Inter, sans-serif; }" in cta


def test_k6_palabras_con_el_mismo_inicio_no_se_quedan_encendidas(tmp_path):
    palabras = [{"text": t, "start": 0.0, "end": 0.0} for t in ("antes", "de", "hablar")] + PALABRAS[6:]
    spec = de_serie("minecraft")
    spec.pop("hook")  # solo pasa sin gancho
    construir(tmp_path, spec, palabras=palabras)
    _, sets = _sets_de_color(tmp_path)
    encendidas = {w for w, v, _ in sets if v == 'color:"#F8F850"'}
    apagadas = {w for w, v, _ in sets if v == 'color:"#fff"'}
    grupo0 = {w for w in encendidas if w.startswith("w0-")}
    assert len(grupo0 - apagadas) <= 1  # como mucho la última del grupo se queda encendida


def test_k8_el_pop_y_el_3d_del_gancho_van_con_el_fotograma_0(tmp_path):
    palabras = [{"text": t, "start": 0.6 + i * 0.5, "end": 0.6 + i * 0.5 + 0.4}
                for i, t in enumerate(("gratis uno dos tres cuatro cinco seis siete " * 8).split())]
    spec = de_serie("minecraft")  # audio propio con pop, gancho de 4 palabras
    spec["captions"]["highlight"] = ["gratis"]
    construir(tmp_path, spec, palabras=palabras, con_sfx=True)
    index = (tmp_path / "index.html").read_text(encoding="utf-8")
    # la primera «gratis» (0,6 s, a 0,56 s del impact en 0,0) ya no se calla: suena su pop
    pops = [float(t) for t in re.findall(r'<audio id="hl-\d+" class="clip" data-start="([\d.]+)"', index)]
    assert any(t < 0.6 for t in pops), pops


def test_k9_un_usuario_largo_no_salta_de_renglon(tmp_path):
    from test_logo_cierre import LOGO, logo_png
    logo_png(tmp_path / LOGO)
    largo = "@" + "x" * 30
    construir(tmp_path, {"brand": {**MARCA, "logo": LOGO, "handle": largo}})
    c = (tmp_path / "compositions" / "cta.html").read_text(encoding="utf-8")
    assert re.search(r'id="cta-logo-fila" style="[^"]*white-space:nowrap', c)
    size = int(re.search(r"#cta-handle \{[^}]*font-size:(\d+)px", c).group(1))
    assert 18 + len(largo) * size * 0.62 <= 1080 - 80 - 420  # cabe al lado de un logo de 420 px
    corto = construir(tmp_path / "b", {"brand": {**MARCA, "handle": "@yo"}}) and \
        (tmp_path / "b" / "compositions" / "cta.html").read_text(encoding="utf-8")
    assert "font-size:46px" in re.search(r"#cta-handle \{[^}]*\}", corto).group()


def test_k2_texto_oscuro_sobre_el_video_se_enciende_en_caja(tmp_path):
    """Sin escenas el subtítulo va sobre el vídeo: con texto oscuro no hay fondo fiable para medir, así que caja."""
    spec = de_serie("minecraft")
    spec["look"]["caption"]["color"] = "ink"
    spec["brand"] = {**spec["brand"], "accent": "#1F7AF5"}  # contrasta con #ECECEA (3,44:1), pero aquí no hay #ECECEA detrás
    construir(tmp_path, spec, solo=True, palabras=PALABRAS)
    caps, sets = _sets_de_color(tmp_path)
    oscuros = set(re.findall(r'<div id="cap-(\d+)" class="clip cap full solo" ', caps))  # los del cierre van en blanco
    sets = [(w, v) for w, v, _ in sets if w[1:].split("-")[0] in oscuros]
    assert sets and not any(v == 'color:"#1F7AF5"' for _, v in sets)
    assert any('backgroundColor:"#1F7AF5"' in v for _, v in sets)
