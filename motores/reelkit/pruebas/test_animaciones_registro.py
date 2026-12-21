"""Animaciones de hyperframes-registry en el vocabulario de réplica (T7d del plan de Competencia, 18-dic; diseño
2026-12-18 competencia §7.4).

Cada pieza elegida del catálogo está copiada en `kit/assets/hyperframes/<pieza>/` (su fuente y su licencia) y el motor la
pinta con el GSAP que ya va en línea: el render no abre red. Sus colores y su letra salen de `brand` (la marca)."""
from __future__ import annotations

import os
import re
import sys

import pytest

from test_estilo_replica import KIT, construir

sys.path.insert(0, str(KIT / "engine"))
import estilo  # noqa: E402

PIEZAS = KIT / "assets" / "hyperframes"
# clave del spec → pieza del catálogo
CASOS = {
    "wipe": ({"transitions": {"kinds": ["wipe"]}}, "directional-wipe"),
    "whip_pan": ({"transitions": {"kinds": ["whip_pan"]}}, "whip-pan-cut"),
    "zoom_through": ({"transitions": {"kinds": ["zoom_through"]}}, "zoom-through-transition"),
    "barrido": ({"look": {"caption": {"anim": "barrido"}}}, "caption-clip-wipe"),
    "golpe": ({"look": {"caption": {"anim": "golpe"}}}, "caption-kinetic-slam"),
    "desenfoque": ({"hook": {"words": 3, "anim": "desenfoque"}}, "blur-out-up"),
    "punch_in": ({"presenter": {"camara": "punch_in"}}, "yt-camera-move"),
    "paneo": ({"presenter": {"camara": "paneo"}}, "yt-camera-move"),
    "inclinacion": ({"presenter": {"camara": "inclinacion"}}, "yt-camera-move"),
    # R6 (Fase 7, 20-dic)
    "pildora": ({"look": {"caption": {"anim": "pildora"}}}, "caption-pill-karaoke"),
    "resalte": ({"look": {"caption": {"anim": "resalte"}}}, "caption-highlight"),
    "maquina": ({"look": {"caption": {"anim": "maquina"}}}, "typewriter"),
    "crece": ({"look": {"caption": {"anim": "crece"}}}, "caption-editorial-emphasis"),
    "rebote": ({"look": {"caption": {"anim": "rebote"}}}, "caption-gradient-fill"),
    "enfoque": ({"look": {"caption": {"anim": "enfoque"}}}, "blur-in"),
    "zoom_punch": ({"transitions": {"kinds": ["zoom_punch"]}}, "cinematic-zoom"),
    "flash_blanco": ({"transitions": {"kinds": ["flash_blanco"]}}, "flash-through-white"),
    "desenfoque_mov": ({"transitions": {"kinds": ["desenfoque_mov"]}}, "transitions-blur"),
}
MARCA = {"accent": "#F2E21B", "good": "#22C55E", "bad": "#EF4444", "ink": "#FFFFFF", "font": "Poppins"}


def test_leer_acepta_las_claves_nuevas():
    E = estilo.leer({"transitions": {"kinds": ["wipe", "whip_pan", "zoom_through"], "intro": "whip_pan"},
                     "look": {"caption": {"anim": "barrido"}}, "hook": {"anim": "desenfoque"},
                     "presenter": {"camara": "paneo"}})
    assert E["trans"]["kinds"] == ["wipe", "whip_pan", "zoom_through"] and E["trans"]["intro"] == "whip_pan"
    assert E["caption"]["anim"] == "barrido"
    assert E["hook"]["anim"] == "desenfoque"
    assert E["camara"] == "paneo"
    assert estilo.leer({"look": {"caption": {"anim": "golpe"}}})["caption"]["anim"] == "golpe"


def test_leer_quita_lo_desconocido():
    E = estilo.leer({"transitions": {"kinds": ["wipe", "<b>"]}, "hook": {"anim": "letras3d"},
                     "presenter": {"camara": "dron"}, "look": {"caption": {"anim": "</script>"}}})
    assert E["trans"]["kinds"] == ["wipe"]
    assert "anim" not in E["hook"]
    assert E["camara"] is None
    assert E["caption"]["anim"] == "pop"


def test_cada_pieza_esta_copiada_con_su_fuente_y_su_licencia():
    for _, pieza in CASOS.values():
        carpeta = PIEZAS / pieza
        assert (carpeta / "fuente.html").is_file(), pieza
        licencia = (carpeta / "LICENCIA.md").read_text(encoding="utf-8")
        assert "Apache-2.0" in licencia and "../LICENSE-APACHE-2.0.txt" in licencia, pieza
    # Apache-2.0 §4(a): al redistribuir va una copia del texto de la licencia, no solo el enlace.
    assert "0.10.10" in (PIEZAS / "caption-pill-karaoke" / "LICENCIA.md").read_text(encoding="utf-8")  # versión fijada
    texto = (PIEZAS / "LICENSE-APACHE-2.0.txt").read_text(encoding="utf-8")
    assert "Version 2.0, January 2004" in texto and "END OF TERMS AND CONDITIONS" in texto


def _sin_red(tmp_path):
    """sitecustomize que rompe cualquier socket del proceso de build: si algo abre red, la prueba falla."""
    d = tmp_path / "_sin_red"
    d.mkdir()
    (d / "sitecustomize.py").write_text(
        "import socket\n"
        "def _no(*a, **k):\n    raise OSError('red bloqueada en la prueba')\n"
        "socket.socket = _no\nsocket.create_connection = _no\nsocket.getaddrinfo = _no\n", encoding="utf-8")
    return {**os.environ, "PYTHONPATH": str(d)}


@pytest.mark.parametrize("clave", list(CASOS))
def test_cada_pieza_se_pinta_sin_red_y_solo_con_archivos_del_repo(tmp_path, clave):
    cambios, pieza = CASOS[clave]
    proyecto = tmp_path / "p"
    proyecto.mkdir()
    index, caps = construir(proyecto, {**cambios, "brand": MARCA}, env=_sin_red(tmp_path))
    todo = index + caps
    assert f"hyperframes-registry: {pieza}" in todo
    for nombre in re.findall(r"hyperframes-registry: ([a-z0-9-]+)", todo):
        assert (PIEZAS / nombre / "fuente.html").is_file(), nombre
    # Nada de fuera: ni CDN ni fuentes de Google (las piezas del catálogo las traen; aquí no entran).
    assert not re.search(r'(?:src|href)="https?://|url\(["\']?https?://|@import', todo)
    assert "fonts.googleapis" not in todo and "cdn.jsdelivr" not in todo
    assert "font-weight:800" not in todo.replace(" ", "")  # 800 no viene con HyperFrames (pediría la letra a la red)


def test_el_barrido_toma_el_color_de_la_marca(tmp_path):
    index, _ = construir(tmp_path, {"transitions": {"kinds": ["wipe"]}, "brand": MARCA})
    franja = re.search(r'<div id="fx-wipe"[^>]*>', index).group(0)
    assert "#F2E21B" in franja


def test_subtitulos_con_pieza_en_la_letra_de_la_marca(tmp_path):
    for anim in ("barrido", "golpe"):
        d = tmp_path / anim
        d.mkdir()
        _, caps = construir(d, {"look": {"font": "Oswald", "caption": {"anim": anim}}, "brand": MARCA})
        assert "font-family:'Poppins'" in caps
    assert 'clipPath:"inset(0 100% 0 0)"' in (tmp_path / "barrido" / "compositions" / "captions.html").read_text()


def test_paneo_y_punch_in_mueven_la_camara_sin_salirse(tmp_path):
    for camara in ("punch_in", "paneo"):
        d = tmp_path / camara
        d.mkdir()
        index, _ = construir(d, {"presenter": {"face": [540, 600], "auto": {"every": 2, "zoom": 1.2}, "camara": camara}})
        movs = re.findall(r'tl\.to\("#pres-move",\{x:(-?[\d.]+),y:(-?[\d.]+),scale:([\d.]+),duration:([\d.]+)', index)
        assert len(movs) >= 3, camara
        for x, y, z, d_ in movs:
            x, y, z = float(x), float(y), float(z)
            assert 1080 - z * 1080 - 0.05 <= x <= 0 and 1920 - z * 1920 - 0.05 <= y <= 0
        cortes = [float(m[3]) for m in movs[:-2]]  # los 2 últimos son del cierre, como siempre
        if camara == "punch_in":
            assert max(cortes) <= 0.35
        else:
            assert max(cortes) > 0.35


def test_inclinacion_acerca_con_giro_3d_y_vuelve_recta(tmp_path):
    """R6: el gesto propio de yt-camera-move (su receta de prueba): acercar con una leve inclinación 3D (tilt 3°, pan −2°,
    perspectiva 1200, 1,2 s, power2.inOut). Al volver a zoom 1 vuelve recta: sin zoom, girar dejaría ver el fondo."""
    index, _ = construir(tmp_path, {"presenter": {"face": [540, 600], "auto": {"every": 2, "zoom": 1.2},
                                                  "camara": "inclinacion"}})
    movs = re.findall(r'tl\.to\("#pres-move",\{x:(-?[\d.]+),y:(-?[\d.]+),scale:([\d.]+),rotationX:(-?[\d.]+),'
                      r'rotationY:(-?[\d.]+),transformPerspective:1200,duration:([\d.]+),ease:"power2\.inOut"', index)
    assert len(movs) >= 3
    for x, y, z, rx, ry, d_ in movs:
        x, y, z = float(x), float(y), float(z)
        assert 1080 - z * 1080 - 0.05 <= x <= 0 and 1920 - z * 1920 - 0.05 <= y <= 0
        assert (float(rx), float(ry)) == ((3, -2) if z > 1.0001 else (0, 0)) and float(d_) <= 1.2
    assert {float(m[3]) for m in movs} == {0, 3}
    # el cierre pasa a pantalla completa con zoom 1: antes, la cámara vuelve recta (si no, se vería el fondo)
    recta = re.search(r'tl\.to\("#pres-move",\{rotationX:0,rotationY:0,duration:\.3,ease:"power3\.inOut"\},([\d.]+)\);', index)
    t_giros = [float(t) for t in re.findall(r'tl\.(?:to|set)\("#pres-move",\{[^}]*rotationX:3[^}]*\},([\d.]+)\);', index)]
    assert recta and t_giros and float(recta.group(1)) > max(t_giros)


def test_camaras_iguales_en_la_app():
    ts = (KIT.parents[2] / "app/src/lib/replica.ts").read_text(encoding="utf-8")
    assert tuple(re.findall(r'"([a-z_]+)"', re.search(r"export const CAMARAS = \[(.*?)\]", ts).group(1))) == estilo.CAMARAS


def test_el_gancho_con_desenfoque_sale_hacia_arriba_y_borroso(tmp_path):
    index, _ = construir(tmp_path, {"hook": {"words": 3, "anim": "desenfoque"}})
    assert re.search(r'tl\.to\("#hook",\{opacity:0,y:-40,filter:"blur\(10px\)"', index)


def test_el_desenfoque_no_quita_el_gancho_opaco_desde_el_fotograma_0(tmp_path):
    """Lo de main (retención, 18-dic) manda al entrar: golpe de escala en t=0 y sin fundido; el desenfoque solo al salir."""
    index, _ = construir(tmp_path, {"hook": {"words": 3, "anim": "desenfoque"}})
    assert 'tl.fromTo("#hook",{scale:1.12},{scale:1,duration:.25,ease:"power3.out"},0.000);' in index
    assert not re.search(r'#hook",\{[^}]*opacity:0[^}]*\},\{', index)  # ningún fromTo que lo haga aparecer
    assert not re.search(r'tl\.set\("#hook",\{[^}]*opacity:0', index)


def test_cada_transicion_de_pieza_tiene_su_movimiento(tmp_path):
    """Que el comentario de la pieza no baste: cada transición deja su gesto propio en la línea de tiempo."""
    gestos = {"wipe": r'tl\.to\("#fx-wipe",\{clipPath:"inset\(0% 0% 0% 0%\)"',
              "whip_pan": r'tl\.to\("#talk",\{x:-420,.*tl\.to\("#pres-clip",\{filter:"blur\(28px\)"',
              "zoom_through": r'tl\.to\("#talk",\{scale:1\.5,.*tl\.to\("#pres-clip",\{filter:"blur\(14px\)"'}
    for kind, gesto in gestos.items():
        d = tmp_path / kind
        d.mkdir()
        index, _ = construir(d, {"transitions": {"kinds": [kind]}})
        assert re.search(gesto, index), kind
        for otro, g in gestos.items():
            if otro != kind:
                assert not re.search(g, index), (kind, otro)


def test_el_golpe_entra_por_turnos_desde_lados_distintos(tmp_path):
    _, caps = construir(tmp_path, {"look": {"caption": {"anim": "golpe"}}})
    lados = set(re.findall(r'tl\.fromTo\("#[\w-]+",\{(y:-60|x:-120|x:120|scale:\.4),opacity:0\}', caps))
    assert len(lados) >= 3, lados


def test_la_camara_nunca_pasa_del_corte_siguiente_ni_del_cierre():
    cortes = [(0.0, 1.0), (1.0, 1.2), (1.3, 1.0), (4.0, 1.2), (5.4, 1.1)]
    fin = 5.5
    for camara_ in estilo.CAMARAS:
        lineas = estilo.camara({"camara": camara_}, cortes, lambda z: "{scale:%s" % z, fin)
        movs = [(float(d), float(t)) for d, t in
                (re.search(r'duration:([\d.]+),ease:"[^"]+"\},([\d.]+)\);', l).groups() for l in lineas
                 if "tl.to(" in l and "{rotationX:0,rotationY:0," not in l)]  # esa va con el cierre, desde fin
        assert movs, camara_
        siguientes = [c[0] for c in cortes[1:]] + [fin]
        for dur, t in movs:
            hasta = min(next(s for s in siguientes if s > t), fin)
            assert t + dur <= hasta + 1e-6, (camara_, t, dur, hasta)


GESTOS_R6 = {
    "pildora": r'tl\.fromTo\("#w[\d-]+:not\(\.hl\)",\{color:"#A6A6A6"\},\{color:"#1C1E1D",duration:\.1,ease:"none"\}',
    "resalte": r'tl\.to\("#w[\d-]+",\{backgroundSize:"100% 100%",duration:\.12,ease:"power2\.out"\}.*backgroundSize:"0% 100%"',
    "maquina": r'clipPath:"inset\(0 0% 0 0\)",duration:[\d.]+,ease:"steps\(4\)".*"--caret":\.2',
    "crece": r'tl\.to\("#w[\d-]+",\{scale:1\.15,duration:\.08\}.*tl\.to\("#w[\d-]+",\{scale:1,duration:\.15,ease:"power2\.out"\}',
    "rebote": r'\{y:40,scale:\.6,opacity:0\},\{y:0,scale:1,opacity:1,duration:\.5,ease:"elastic\.out\(1,0\.5\)"\}',
    "enfoque": r'\{opacity:0,y:8,filter:"blur\(10px\)"\},\{opacity:1,y:0,filter:"blur\(0px\)",duration:\.36,ease:"power3\.out"\}',
}


@pytest.mark.parametrize("anim", list(GESTOS_R6))
def test_r6_cada_subtitulo_nuevo_tiene_su_gesto(tmp_path, anim):
    _, caps = construir(tmp_path, {"look": {"caption": {"anim": anim}}})
    assert re.search(GESTOS_R6[anim], caps, re.S), anim
    for otro, g in GESTOS_R6.items():
        if otro != anim:
            assert not re.search(g, caps, re.S), (anim, otro)


def test_r6_pildora_y_resalte_llevan_su_karaoke_y_no_el_de_serie(tmp_path):
    for anim in ("pildora", "resalte"):
        d = tmp_path / anim
        d.mkdir()
        _, caps = construir(d, {"look": {"caption": {"anim": anim}}, "brand": MARCA})
        assert 'backgroundColor:"#F2E21B",borderRadius' not in caps and 'tl.set("#w0-1",{color:' not in caps
    assert "border-radius:22px" in (tmp_path / "pildora" / "compositions" / "captions.html").read_text()


def test_r6_el_resalte_usa_el_resaltado_del_estilo(tmp_path):
    _, caps = construir(tmp_path, {"look": {"caption": {"anim": "resalte", "resaltado_color": "#E11D48"}}, "modo": "identico"})
    assert "linear-gradient(#E11D48,#E11D48)" in caps


GESTOS_TRANS = {
    "zoom_punch": r'tl\.to\("#talk",\{scale:1\.18,duration:\.1,ease:"expo\.in"\}',
    "flash_blanco": r'tl\.to\("#fx-blanco",\{opacity:1,',
    "desenfoque_mov": r'tl\.to\("#talk",\{x:-80,skewX:-4,scale:1\.25,',
}


@pytest.mark.parametrize("kind", list(GESTOS_TRANS))
def test_r6_cada_transicion_nueva_tiene_su_gesto(tmp_path, kind):
    index, _ = construir(tmp_path, {"transitions": {"kinds": [kind], "intro": kind}})
    assert re.search(GESTOS_TRANS[kind], index), kind
    for otro, g in GESTOS_TRANS.items():
        if otro != kind:
            assert not re.search(g, index), (kind, otro)


# ------------------------------------------------------------------ A4 (21-dic): sting, prisma y pantalla partida
def _template_cta():
    import json
    return json.loads((KIT / "examples" / "spec.template.json").read_text(encoding="utf-8"))["cta"]


A4 = {  # clave → (cambios del spec, pieza, archivo donde se pinta)
    "sting": (lambda: {"cta": dict(_template_cta(), style="sting")}, "logo-sting", "compositions/cta.html"),
    "prisma": (lambda: {"hook": {"words": 3, "anim": "prisma"}}, "yt-prism-title", "index.html"),
    "partida": (lambda: {"graficos": {"cada_s": 6, "tipos": ["versus"], "versus": "partida"},
                         "graficos_clip": [{"tipo": "versus", "t": 10, "dur": 2.5, "malo": "Improvisar <b>",
                                            "bueno": "Técnica"}]}, "comparison-split", "compositions/g0.html"),
}


def test_a4_leer_acepta_las_claves_nuevas_y_quita_lo_desconocido():
    assert estilo.leer({"hook": {"anim": "prisma"}})["hook"]["anim"] == "prisma"
    assert estilo.leer({"graficos": {"versus": "partida"}})["versus"] == "partida"
    assert "versus" not in estilo.leer({"graficos": {"versus": "<b>"}})
    assert estilo.leer({"graficos": {"versus": "partida"}, "hook": {"anim": "prisma"}}) != estilo.VACIO


@pytest.mark.parametrize("clave", list(A4))
def test_a4_cada_pieza_copiada_y_pintada_sin_red(tmp_path, clave):
    cambios, pieza, archivo = A4[clave]
    licencia = (PIEZAS / pieza / "LICENCIA.md").read_text(encoding="utf-8")
    assert "Apache-2.0" in licencia and "0.10.10" in licencia and (PIEZAS / pieza / "fuente.html").is_file()
    proyecto = tmp_path / "p"
    proyecto.mkdir()
    construir(proyecto, {**cambios(), "brand": MARCA}, env=_sin_red(tmp_path))
    texto = (proyecto / archivo).read_text(encoding="utf-8")
    assert f"hyperframes-registry: {pieza}" in texto
    assert not re.search(r'(?:src|href)="https?://|url\(["\']?https?://|@import', texto)
    assert "fonts.googleapis" not in texto and "cdn.jsdelivr" not in texto


def test_a4_sting_golpe_anillo_y_un_solo_fotograma_blanco(tmp_path):
    construir(tmp_path, {"cta": dict(_template_cta(), style="sting", dm_text="<i>x</i>"), "brand": MARCA})
    cierre = (tmp_path / "compositions" / "cta.html").read_text(encoding="utf-8")
    assert re.search(r'tl\.fromTo\("#cta-k",\{scale:1\.15\},\{scale:1,duration:\.55,ease:"expo\.out"\}', cierre)
    assert re.search(r'tl\.to\("#cta-ring",\{scale:2\.4,opacity:0,duration:\.4,ease:"power3\.out"\}', cierre)
    flash = [float(t) for t in re.findall(r'tl\.set\("#cta-flash",\{opacity:[01]\},([\d.]+)\);', cierre)]
    assert len(flash) == 2 and 0 < flash[1] - flash[0] <= 1 / 30 + 1e-3
    assert "#F2E21B" in cierre and "&lt;i&gt;x&lt;/i&gt;" in cierre
    assert 'repeat:3' not in cierre  # el sting se queda quieto: sin el latido del cierre en texto


def test_a4_prisma_entra_enfocando_con_franjas_y_opaco_desde_el_fotograma_0(tmp_path):
    index, _ = construir(tmp_path, {"hook": {"words": 3, "anim": "prisma"}})
    assert 'tl.fromTo("#hook",{scale:1.12},{scale:1,duration:.25,ease:"power3.out"},0.000);' in index
    assert re.search(r'tl\.fromTo\("#hook",\{filter:"blur\(12px\) drop-shadow\(-18px', index)
    assert "rotationX:6" in index and "rgba(255,42,77," in index and "rgba(42,127,255," in index
    assert not re.search(r'#hook",\{[^}]*opacity:0[^}]*\},\{', index)


def test_a4_prisma_el_bucle_vuelve_al_fotograma_0(tmp_path):
    # Auditoría 21-dic: en t=0 el gancho está desenfocado, con franjas y a escala 1,12; el bucle no puede acabar nítido.
    index, _ = construir(tmp_path, {"hook": {"words": 3, "anim": "prisma"}})  # loop por defecto: sí
    t0 = estilo._prisma(12, 18, .45)
    assert f'tl.fromTo("#hook",{{filter:"{t0}"}}' in index
    assert re.search(r'tl\.to\("#hook",\{opacity:1,y:0,filter:"' + re.escape(t0) + r'",scale:1\.12,duration:\.3\}', index)
    assert 'filter:"none"' not in index


def test_a4_pantalla_partida_barre_el_bueno_sobre_el_malo(tmp_path):
    cambios, _, _ = A4["partida"]
    construir(tmp_path, {**cambios(), "brand": MARCA})
    g = (tmp_path / "compositions" / "g0.html").read_text(encoding="utf-8")
    assert re.search(r'tl\.fromTo\("#csb",\{clipPath:"inset\(0 100% 0 0\)"\},\{clipPath:"inset\(0 50% 0 0\)"', g)
    assert re.search(r'tl\.fromTo\("#csd",\{x:0\},\{x:470,', g)
    assert "Improvisar &lt;b&gt;" in g and 'id="vs"' not in g


def test_a4_sin_la_clave_el_versus_sigue_en_tarjetas(tmp_path):
    construir(tmp_path, {"graficos_clip": A4["partida"][0]()["graficos_clip"], "brand": MARCA})
    g = (tmp_path / "compositions" / "g0.html").read_text(encoding="utf-8")
    assert 'id="vs"' in g and "comparison-split" not in g


def test_a4_listas_iguales_en_la_app():
    ts = (KIT.parents[2] / "app/src/lib/replica.ts").read_text(encoding="utf-8")
    assert tuple(re.findall(r'"([a-z_]+)"', re.search(r"export const ANIM_GANCHO = \[(.*?)\]", ts).group(1))) == estilo.ANIM_GANCHO
