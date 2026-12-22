"""Réplica idéntica P8 (diseño 2026-12-22-replica-identica, «Fidelidad visual»): grosores 400–900, tamaño desde 24 px,
letra de titulares aparte, imagen con rangos más amplios, caja/contorno/sombra de rótulo y gancho, peso de la palabra
clave, mezcla «diferencia», entrada «fundido», zooms puntuales y sin acento. Y tres restos de P1/P2 con bucle y al
encoger. Sin estas claves todo sale igual (las huellas de test_estilo_replica no cambian)."""
from __future__ import annotations

import json
import re
import sys

import pytest

from test_estilo_replica import KIT, construir
from test_animaciones_registro import PIEZAS, _sin_red

sys.path.insert(0, str(KIT / "engine"))
import estilo  # noqa: E402

FRASES = [{"text": t, "start": i * 0.5, "end": i * 0.5 + 0.4}
          for i, t in enumerate(["Nadie", "te", "cuenta", "esto.", "Y", "es", "verdad."] + ["hola"] * 63)]


def _cta(**k):
    return dict(json.loads((KIT / "examples" / "spec.template.json").read_text(encoding="utf-8"))["cta"], **k)


def _dur(index):
    return float(re.search(r'data-composition-id="main" data-start="0" data-duration="([\d.]+)"', index).group(1))


# ------------------------------------------------------------------ saneado
def test_leer_acepta_lo_bueno_de_p8_y_quita_lo_malo():
    E = estilo.leer({"look": {"font": "Inter", "font_titulo": "Crimson Pro",
                              "caption": {"weight": 500, "size": 24, "weight_clave": 900, "mezcla": "diferencia",
                                          "anim": "fundido", "fundido_s": 0.12},
                              "video": {"brightness": 0.5, "contrast": 1.6, "saturation": 1.8}},
                     "hook": {"style": "box", "fondo_color": "#FF0055", "contorno": 4, "contorno_color": "#000000",
                              "sombra": "ninguna"},
                     "presenter": {"zooms": [{"en_frac": 0.5, "zoom": 1.3}]}})
    c = E["caption"]
    assert (c["weight"], c["size"], c["weight_clave"], c["mezcla"], c["anim"], c["fundido_s"]) == (500, 24, 900, "diferencia",
                                                                                                  "fundido", 0.12)
    assert E["titular"] == "Crimson Pro" and E["font"] == "Inter"
    assert (E["video"]["brightness"], E["video"]["contrast"], E["video"]["saturation"]) == (0.5, 1.6, 1.8)
    assert {k: E["hook"][k] for k in ("fondo_color", "contorno", "contorno_color", "sombra")} == {
        "fondo_color": "#FF0055", "contorno": 4, "contorno_color": "#000000", "sombra": "ninguna"}
    assert E["zooms"] == [(0.5, 1.3)]
    M = estilo.leer({"look": {"font_titulo": "Comic Sans", "caption": {"weight_clave": 550, "mezcla": "multiply",
                                                                       "fundido_s": 0.9}},
                     "hook": {"fondo_color": "rojo", "contorno": 20, "sombra": "x"},
                     "presenter": {"zooms": [{"en_frac": 2, "zoom": 1.3}]}})
    assert M["titular"] is None and not {"weight_clave", "mezcla", "fundido_s"} & set(M["caption"])
    assert not {"fondo_color", "contorno", "sombra"} & set(M["hook"]) and "zooms" not in M
    # La letra de la marca sigue mandando sobre la de titulares.
    assert estilo.leer({"brand": {"font": "Poppins"}, "look": {"font_titulo": "Tinos"}})["titular"] == "Poppins"


def test_rotulo_p8_saneado():
    R = estilo.leer({"rotulo": {"size": 24, "fondo": "caja", "fondo_color": "#112233", "contorno": 3,
                                "contorno_color": "#FFFFFF"}})["rotulo"]
    assert (R["size"], R["fondo_color"], R["contorno"], R["contorno_color"]) == (24, "#112233", 3, "#FFFFFF")
    assert estilo.leer({"rotulo": {}})["rotulo"] == estilo.ROTULO_DE_SERIE  # sin claves P8, el de antes


def test_listas_p8_iguales_en_la_app():
    ts = (KIT.parents[2] / "app" / "src" / "lib" / "replica.ts").read_text(encoding="utf-8")
    anim = re.search(r"export const ANIM_SUBTITULO = \[([^\]]*)\]", ts).group(1)
    assert [x.strip().strip('"') for x in anim.split(",")] == list(estilo.ANIM_SUBTITULO)
    pesos = re.search(r"export const PESOS = \[([^\]]*)\]", ts).group(1)
    assert [int(x) for x in pesos.split(",")] == list(estilo.PESOS)
    karaoke = re.search(r"export const KARAOKE_PROPIO = \[([^\]]*)\]", ts).group(1)
    assert [x.strip().strip('"') for x in karaoke.split(",")] == list(estilo.KARAOKE_PROPIO)


def test_spec_md_trae_todo_el_vocabulario_de_replica():
    """P1 (auditoría): spec.md entra tal cual en el prompt de estilo-enlace.ts y dice que lo que no está en sus listas se
    ignora. Cada valor de las listas de replica.ts y cada clave P2–P8 tiene que salir en «Replicating a copied style»."""
    ts = (KIT.parents[2] / "app" / "src" / "lib" / "replica.ts").read_text(encoding="utf-8")
    md = (KIT / "skill" / "reel-maestria" / "references" / "spec.md").read_text(encoding="utf-8")
    md = md[md.index("Replicating a copied style"):]
    faltan = []
    for lista in ("TRANSICIONES", "ANIM_SUBTITULO", "CAMARAS", "ANIM_GANCHO", "ESTILOS_CIERRE"):
        valores = re.search(rf"export const {lista} = \[([^\]]*)\]", ts).group(1)
        faltan += [f"{lista}:{v}" for v in (x.strip().strip('"') for x in valores.split(",")) if f'"{v}"' not in md]
    claves = ["look.entrada_negro_s", "look.salida_negro_s", "look.planos_bn", "look.oscurecer_antes_corte",
              "captions.upper_clave", "cta.activo", "ritmo.acelera_final", "italic", "resaltado_color",
              "resaltado_frecuencia", "look.font_titulo", "weight_clave", "mezcla", "fundido_s", "presenter.zooms"]
    faltan += [k for k in claves if f"`{k}`" not in md]
    assert not faltan, faltan


def test_p8_piezas_copiadas_con_su_licencia():
    for pieza in ("caption-blend-difference", "per-word-crossfade"):
        licencia = (PIEZAS / pieza / "LICENCIA.md").read_text(encoding="utf-8")
        assert "Apache-2.0" in licencia and "0.10.10" in licencia and "../LICENSE-APACHE-2.0.txt" in licencia
        assert f"hyperframes-registry-item: {pieza}" in (PIEZAS / pieza / "fuente.html").read_text(encoding="utf-8")


# ------------------------------------------------------------------ render
def test_p8_subtitulo_grosores_mezcla_y_fundido(tmp_path):
    index, caps = construir(tmp_path, {"look": {"caption": {"weight": 400, "size": 24, "weight_clave": 900, "anim": "fundido",
                                                            "fundido_s": 0.12, "mezcla": "diferencia"}},
                                       "captions": {"max_words": 3, "highlight": ["hola"]}}, env=_sin_red(tmp_path))
    assert "font-size:24px; font-weight:400;" in caps
    assert ".cap .hl, .cap.solo .hl { font-weight:900; }" in caps
    assert re.search(r'tl\.fromTo\("#w\d+-\d+",\{opacity:0\},\{opacity:1,duration:0\.120,ease:"power3\.out"\}', caps)
    assert "hyperframes-registry: caption-blend-difference" in index
    assert "#root { isolation:isolate; } #captions { mix-blend-mode:difference; }" in index
    assert "backgroundColor" not in caps  # sin palabra activa: su caja se invertía con la mezcla (render del 22-dic)


@pytest.mark.parametrize("anim", ["pildora", "resalte"])
def test_p8_sin_mezcla_con_animaciones_que_pintan_su_palabra(tmp_path, anim):
    # pildora oscurece la palabra dicha y resalte barre una caja: con «diferencia» salían invertidas (revisión H1).
    assert "mezcla" not in estilo.leer({"look": {"caption": {"anim": anim, "mezcla": "diferencia"}}})["caption"]
    assert estilo.leer({"look": {"caption": {"anim": "fundido", "mezcla": "diferencia"}}})["caption"]["mezcla"] == "diferencia"
    index, _ = construir(tmp_path, {"modo": "identico", "look": {"caption": {"anim": anim, "mezcla": "diferencia",
                                                                            "color": "#FFFFFF"}},
                                    "captions": {"highlight": ["hola"]}})
    assert "mix-blend-mode:difference" not in index


def test_p8_rotulo_caja_contorno_y_marca(tmp_path):
    rotulo = {"fondo": "caja", "fondo_color": "#FFD400", "color": "#111111", "contorno": 3, "contorno_color": "#FFFFFF",
              "size": 24}
    idem, _ = construir(tmp_path / "a", {"modo": "identico", "rotulo": rotulo}, palabras=FRASES)
    css = re.search(r"#rotulo-t \{[^}]*\}", idem).group(0)
    assert "background:#FFD400" in css and "color:#111111" in css and "font-size:24px" in css
    assert "-webkit-text-stroke:3px #FFFFFF; paint-order:stroke fill;" in css
    # Con la marca, la caja es del acento de la marca y el texto, el que se lee encima.
    marca, _ = construir(tmp_path / "b", {"rotulo": rotulo, "brand": {"accent": "#7C3AED", "good": "#16A34A",
                                                                      "bad": "#E5322D", "ink": "#111111",
                                                                      "estilo_accent": None}}, palabras=FRASES)
    css = re.search(r"#rotulo-t \{[^}]*\}", marca).group(0)
    assert "background:#7C3AED" in css and "color:#fff" in css
    # Modo «marca» sin Mi marca (aplicarBranding no escribió estilo_accent): brand.accent es el del reel y la caja, la suya.
    sin, _ = construir(tmp_path / "c", {"rotulo": dict(rotulo, fondo_color="#000000", color="#FFD400"),
                                        "brand": {"accent": "#FFD400", "good": "#16A34A", "bad": "#E5322D",
                                                  "ink": "#111111"}}, palabras=FRASES)
    css = re.search(r"#rotulo-t \{[^}]*\}", sin).group(0)
    assert "background:#000000" in css and "color:#FFD400" in css


def test_p8_gancho_caja_contorno_y_sin_sombra(tmp_path):
    hook = {"style": "box", "words": 3, "dur": 2, "y": 400, "fondo_color": "#FF0055", "contorno": 2, "sombra": "ninguna"}
    index, _ = construir(tmp_path / "a", {"modo": "identico", "hook": hook})
    caja = re.search(r'<div id="hook"[^>]*><span style="([^"]*)"', index).group(1)
    assert "background:#FF0055" in caja and "text-shadow:none" in caja and "-webkit-text-stroke:2px #000000" in caja
    sin, _ = construir(tmp_path / "b", {"hook": hook})  # la plantilla trae brand.accent, pero sin Mi marca: la del reel
    assert "background:#FF0055" in re.search(r'<div id="hook"[^>]*><span style="([^"]*)"', sin).group(1)
    marca, _ = construir(tmp_path / "c", {"hook": hook, "brand": {"accent": "#1F7AF5", "good": "#16A34A", "bad": "#E5322D",
                                                                  "ink": "#111111", "estilo_accent": None}})
    assert "background:#1F7AF5" in re.search(r'<div id="hook"[^>]*><span style="([^"]*)"', marca).group(1)


def test_p8_letra_de_titulares_en_rotulo_y_cierre(tmp_path):
    index, _ = construir(tmp_path, {"look": {"font": "Inter", "font_titulo": "Tinos"}, "rotulo": {},
                                    "cta": _cta(style="texto")}, palabras=FRASES)
    assert "#rotulo-t { display:-webkit-inline-box" in index and "font-family:'Tinos', Inter, sans-serif" in index
    cta = (tmp_path / "compositions" / "cta.html").read_text(encoding="utf-8")
    assert "font-family:'Tinos', Inter, sans-serif" in cta


def test_p8_zoom_puntual_una_vez(tmp_path):
    index, _ = construir(tmp_path, {"presenter": {"face": [540, 600], "zooms": [{"en_frac": 0.5, "zoom": 1.3}]}})
    t_cta = 25.0 / 1.08
    t = round(0.5 * (t_cta - 0.3), 3)
    assert re.search(rf'tl\.set\("#pres-move",\{{x:[-\d.]+,y:[-\d.]+,scale:1\.3000\}},{t:.3f}\);', index), t


def test_p8_zoom_puntual_dura_hasta_el_corte_siguiente_aunque_haya_punches(tmp_path):
    # La vuelta de un punch posterior vuelve al zoom, no a 1,0, y el punch sale sobre el zoom (1,10 × 1,3).
    index, _ = construir(tmp_path, {"presenter": {"face": [540, 600], "cuts": [[0, 1.0]],
                                                  "zooms": [{"en_frac": 0.3, "zoom": 1.3}]},
                                    "captions": {"highlight": ["hola"]}})
    sets = [(float(t), float(z)) for z, t in re.findall(r'tl\.set\("#pres-move",\{x:[-\d.]+,y:[-\d.]+,scale:([\d.]+)\},([\d.]+)\);', index)]
    t_zoom = round(0.3 * (25.0 / 1.08 - 0.3), 3)
    despues = [z for t, z in sets if t_zoom < t < 25.0 / 1.08 - 0.3]  # el cierre lleva su propio encuadre
    assert despues and min(despues) >= 1.3 and 1.43 in despues, sets


def test_p8_sin_acento_el_reel_no_colorea_nada(tmp_path):
    index, caps = construir(tmp_path, {"modo": "identico", "brand": {"accent": None, "good": "#16A34A", "bad": "#E5322D",
                                                                     "ink": "#111111"},
                                       "look": {"caption": {"color": "#FFFFFF", "hl": "text"}},
                                       "captions": {"max_words": 3, "highlight": ["hola"]}})
    assert "#1F7AF5" not in index + caps  # ni el azul de serie
    assert ".cap .hl, .cap.solo .hl { background:none; color:#FFFFFF;" in caps


def test_p8_sin_acento_el_cierre_caja_y_las_escenas_se_ven_sobre_blanco(tmp_path):
    # Sin acento (BLUE blanco), lo que va sobre la caja o la tarjeta blanca toma la tinta (revisión R3/H2).
    construir(tmp_path, {"modo": "identico", "brand": {"accent": None, "good": "#16A34A", "bad": "#E5322D", "ink": "#111111"}},
              solo=False)
    cta = (tmp_path / "compositions" / "cta.html").read_text(encoding="utf-8")
    assert 'background:#fff;border-radius:62px' in cta  # el cierre de serie, con su caja blanca
    assert re.search(r'<span style="margin-left:auto;color:#111111;font-size:48px">➤</span>', cta)
    assert ".chip { display:inline-block; background:#111111; color:#fff;" in cta
    assert "border:3px solid #FFFFFF" not in cta and "#1F7AF5" not in cta


# ------------------------------------------------------------------ restos de P1/P2
def test_resto_p2_salida_a_negro_con_bucle_empieza_en_negro(tmp_path):
    index, _ = construir(tmp_path, {"look": {"salida_negro_s": 1.0}, "cta": _cta(activo=False)})
    assert 'tl.fromTo("#fx-negro",{opacity:1},{opacity:0,duration:0.300,ease:"power1.out"},0.000);' in index
    sin_bucle, _ = construir(tmp_path / "b", {"look": {"salida_negro_s": 1.0}, "loop": False})
    assert 'tl.fromTo("#fx-negro",{opacity:1}' not in sin_bucle  # sin bucle no hace falta


def test_resto_p1_rotulo_con_salida_y_bucle_no_se_desvanece_en_la_vuelta(tmp_path):
    spec = {"cta": _cta(activo=False), "rotulo": {"hasta": "final", "salida_s": 0.5}}
    index, _ = construir(tmp_path / "a", spec, palabras=FRASES)
    assert 'tl.to("#rotulo-t",{opacity:0' not in index  # en el último fotograma sigue como en t=0
    sin_bucle, _ = construir(tmp_path / "b", {**spec, "loop": False}, palabras=FRASES)
    assert 'tl.to("#rotulo-t",{opacity:0,duration:0.500' in sin_bucle


def test_p8_las_letras_del_proyecto_traen_cada_grosor_pedido(tmp_path):
    import importlib.util  # noqa: PLC0415
    sp = importlib.util.spec_from_file_location("motor_reelkit_p8", KIT.parent / "ejecutar.py")
    m = importlib.util.module_from_spec(sp)
    sp.loader.exec_module(m)
    m.preparar_letras({"look": {"font": "Montserrat", "font_titulo": "Tinos",
                                "caption": {"weight": 500, "weight_clave": 800}}}, tmp_path)
    css = (tmp_path / "assets" / "fonts" / "letras.css").read_text(encoding="utf-8")
    caras = set(re.findall(r'font-family:"([^"]+)";src:url\("[^"]+"\) format\("woff2"\);font-weight:(\d+)', css))
    assert {("Montserrat", "500"), ("Montserrat", "800"), ("Tinos", "700")} <= caras
    assert ("Tinos", "900") not in caras  # Tinos llega a 700: sale el más cercano
    assert (tmp_path / "assets" / "fonts" / "tinos" / "700-latin.woff2").is_file()


def test_p8_zoom_en_el_fotograma_0_la_vuelta_del_bucle_vuelve_a_el(tmp_path):
    # B1: con un zoom en en_frac 0, el fotograma 0 sale a 1,3 y la vuelta del bucle iba a 1,0: la repetición saltaba.
    index, _ = construir(tmp_path, {"presenter": {"face": [540, 600], "cuts": [[0, 1.0]],
                                                  "zooms": [{"en_frac": 0, "zoom": 1.3}]}})
    vuelta = re.findall(r'tl\.to\("#pres-move",\{x:[-\d.]+,y:[-\d.]+,scale:([\d.]+),duration:\.4,ease:"power2\.inOut"\}', index)
    assert vuelta == ["1.3000"], vuelta


def test_vuelta_del_punch_no_cae_en_el_paso_al_cierre(tmp_path):
    # HF-3: una palabra resaltada a t_cta − 0,4 ponía su vuelta (+0,5 s) dentro del tween del cierre en #pres-move
    # (c0 = t_cta − 0,15, 0,3 s): HyperFrames lo marca overlapping_gsap_tweens y el encuadre salta un fotograma.
    t_cta = 25.0 / 1.08
    palabras = [{"text": "clave" if abs(i * 0.5 - (t_cta - 0.4) * 1.08) < 0.25 else "hola", "start": i * 0.5,
                 "end": i * 0.5 + 0.4} for i in range(70)]
    index, _ = construir(tmp_path, {"presenter": {"face": [540, 600], "cuts": [[0, 1.0]]},
                                    "captions": {"highlight": ["clave"]}}, palabras=palabras)
    sets = [float(t) for t in re.findall(r'tl\.set\("#pres-move",\{x:[-\d.]+,y:[-\d.]+,scale:[\d.]+\},([\d.]+)\);', index)]
    c0 = t_cta - 0.15
    assert any(t_cta - 0.7 < t < c0 - 0.2 for t in sets), sets  # el punch sale
    assert not [t for t in sets if c0 - 0.005 <= t <= c0 + 0.3], sets


def test_p8_partir_largos_mide_las_clave_con_su_grosor():
    # B2: la palabra clave se pinta con weight_clave (900) y se medía a weight (400): ~8 % más ancha de lo calculado.
    E = estilo.leer({"look": {"font": "Inter", "caption": {"size": 86, "lines": 1, "weight": 400, "weight_clave": 900,
                                                           "hl": "text"}}})
    palabras = "Esto nadie lo cuenta hoy"
    g = [(w, i * 0.3, i * 0.3 + 0.3) for i, w in enumerate(palabras.split())]
    assert 920 < estilo.ancho_texto(E, palabras, 86) <= 960  # todo a 400 cabe
    assert estilo.partir_largos(E, [g], 99) == [g]
    assert len(estilo.partir_largos(E, [g], 99, {"nadie", "cuenta"})) == 2
    assert estilo.ancho_texto(E, "cuenta", 86, 900) > estilo.ancho_texto(E, "cuenta", 86)


def test_p8_mezcla_tambien_pone_en_blanco_las_verdes_y_la_linea_grande(tmp_path):
    # HF-1: `.cap .hl.g` (verdes de enfasis_auto) y `.cap .l2 .w` (acento con lines:2) ganaban por especificidad a la
    # regla de la mezcla y salían con su color o su caja, invertidos.
    _, caps = construir(tmp_path, {"look": {"caption": {"lines": 2, "hl": "box", "anim": "fundido", "mezcla": "diferencia"}},
                                   "captions": {"max_words": 4, "highlight": ["hola"], "green": ["hola"]}},
                        env=_sin_red(tmp_path))
    reglas = re.findall(r"([^{}]+)\{([^}]*)\}", caps)
    for sel in (".cap .hl.g", ".cap.solo .hl.g", ".cap .l2 .w"):
        ultima = [cuerpo for s, cuerpo in reglas if sel in [x.strip() for x in s.split(",")]][-1]
        assert "color:#fff" in ultima and "background:none" in ultima, (sel, ultima)


# ------------------------------------------------------------------ punta a punta (regla «todo en el flujo de la app» §6)
def _hyperframes_check(proyecto):
    """`hyperframes check --json` del proyecto; None si no hay npx (la prueba lo salta). Sin JSON (sin red, npx caído) se
    salta con lo que dijo npx; un check con errores también da JSON, aunque acabe con código 1."""
    import shutil  # noqa: PLC0415
    import subprocess  # noqa: PLC0415
    if not shutil.which("npx"):
        return None
    for _intento in range(2):  # con la máquina muy cargada Chromium a veces no cierra a tiempo: es del navegador, no del reel
        r = subprocess.run(["npx", "--yes", "hyperframes@0.10.10", "check", "--json"], cwd=proyecto, capture_output=True,
                           text=True, timeout=600)
        try:
            informe = json.loads(r.stdout)
        except json.JSONDecodeError:
            pytest.skip(f"hyperframes check no corrió (¿sin red?): {r.stderr[-500:]}")
        codigos = {f.get("code") for v in informe.values() if isinstance(v, dict)
                   for f in v.get("findings", []) if f.get("severity") == "error"}
        if not codigos or not codigos <= {"check_runtime_failure", "check_cleanup_failure"}:
            return informe
    return informe


def test_hyperframes_check_sin_red_se_salta_con_motivo(tmp_path, monkeypatch):
    # T6: con npx pero sin red (o si npx se cae) stdout llega vacío: daba JSONDecodeError en vez de saltarse.
    import shutil  # noqa: PLC0415
    import subprocess  # noqa: PLC0415
    monkeypatch.setattr(shutil, "which", lambda _p: "/usr/bin/npx")
    monkeypatch.setattr(subprocess, "run", lambda *a, **k: subprocess.CompletedProcess(a, 1, "", "npm ERR! network"))
    with pytest.raises(pytest.skip.Exception, match="network"):
        _hyperframes_check(tmp_path)


def _informe(*codigos):
    return {"ok": not codigos, "runtime": {"errorCount": len(codigos),
                                           "findings": [{"code": c, "severity": "error"} for c in codigos]}}


def _check_con_respuestas(monkeypatch, *informes):
    import shutil  # noqa: PLC0415
    import subprocess  # noqa: PLC0415
    cola, llamadas = list(informes), []
    monkeypatch.setattr(shutil, "which", lambda _p: "/usr/bin/npx")

    def correr(*a, **k):
        llamadas.append(a)
        return subprocess.CompletedProcess(a, 1, json.dumps(cola.pop(0)), "")
    monkeypatch.setattr(subprocess, "run", correr)
    return llamadas


def test_hyperframes_check_repite_si_solo_no_cerro_el_navegador(tmp_path, monkeypatch):
    # Con la máquina muy cargada Chromium no cierra a tiempo: es del navegador, no del reel; se repite una vez.
    llamadas = _check_con_respuestas(monkeypatch, _informe("check_runtime_failure", "check_cleanup_failure"), _informe())
    assert _hyperframes_check(tmp_path)["ok"] and len(llamadas) == 2


def test_hyperframes_check_no_repite_con_un_error_de_verdad(tmp_path, monkeypatch):
    llamadas = _check_con_respuestas(monkeypatch, _informe("check_runtime_failure", "lint_error"), _informe())
    assert not _hyperframes_check(tmp_path)["ok"] and len(llamadas) == 1


# Lo que dice la voz en la de punta a punta: con dinero, «gratis» y un número, para que enfasis_auto (Q2) resalte.
FRASES_E2E = [{"text": t, "start": i * 0.5, "end": i * 0.5 + 0.4} for i, t in enumerate(
    ["Nadie", "te", "cuenta", "esto.", "La", "guía", "es", "gratis", "y", "gané", "500€", "en"] + ["hola"] * 10
    + ["tres", "días."] + ["hola"] * 46)]


def _regla(caps, selector, prop="color"):
    """El cuerpo de la última regla de caps con `selector` que pone `prop`: la que manda (gana la de después)."""
    return [c for s, c in re.findall(r"([^{}]+)\{([^}]*)\}", caps)
            if selector in [x.strip() for x in s.split(",")] and re.search(rf"(^|[;\s]){prop}:", c)][-1]


def test_punta_a_punta_todas_las_claves_con_y_sin_marca(tmp_path):
    """La fixtura la escribe app/pruebas/api/estilos-enlace.test.ts («punta a punta P1–P8»): el spec que deja estilo_enlace
    con un análisis que trae todas las claves P1–P8, y el mismo con la marca puesta. El motor lo prepara como trabajo()
    (receta_del_reel: cierre a «comenta», énfasis automático, cierre al final y tiempos a la voz; letras del repo), lo
    construye sin red y hyperframes check no da errores. El rótulo empieza a los 3 s para que se vea el gancho (T1)."""
    import copy  # noqa: PLC0415
    import importlib.util  # noqa: PLC0415
    import subprocess  # noqa: PLC0415
    sp = importlib.util.spec_from_file_location("motor_reelkit_p8e2e", KIT.parent / "ejecutar.py")
    m = importlib.util.module_from_spec(sp)
    sp.loader.exec_module(m)
    fixtura = json.loads((KIT.parent / "pruebas" / "p8_punta_a_punta.json").read_text(encoding="utf-8"))
    # T2: con la mezcla el subtítulo es blanco (lo de detrás le da color); el color de la marca se mira sin ella.
    fixtura["con_marca_sin_mezcla"] = copy.deepcopy(fixtura["con_marca"])
    del fixtura["con_marca_sin_mezcla"]["look"]["caption"]["mezcla"]
    pal = [{"inicio": w["start"], "fin": w["end"], "texto": w["text"]} for w in FRASES_E2E]
    hechos, sin_red = {}, _sin_red(tmp_path)
    for caso, spec in fixtura.items():
        p = tmp_path / caso
        p.mkdir()
        spec, _ = m.receta_del_reel(spec, pal, 37.0, m.leer_mejoras(None))  # el camino de trabajo(), mejoras de serie
        m.preparar_letras(spec, p)
        index, caps = construir(p, {**spec, "teaser": None}, palabras=FRASES_E2E, env=sin_red)
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "testsrc2=size=270x480:rate=30:d=37", "-f", "lavfi",
                        "-i", "sine=frequency=300:duration=37", "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p",
                        "-c:a", "aac", "-shortest", str(p / "assets" / "talk_tight.mp4")], check=True)
        hechos[caso] = (spec, index, caps, (p / "assets" / "fonts" / "letras.css").read_text(encoding="utf-8"))
    spec, index, caps, letras = hechos["sin_marca"]
    assert spec["captions"]["highlight"], spec["captions"]  # enfasis_auto resaltó con el resaltado del reel
    hook = re.search(r'<div id="hook"[^>]*><span style="([^"]*)"', index)
    assert hook and "background:#FF0055" in hook.group(1) and "-webkit-text-stroke:2px #000000" in hook.group(1)
    rotulo = re.search(r"#rotulo-t \{[^}]*\}", index).group(0)
    assert "background:#FFD400" in rotulo and "'Crimson Pro'" in rotulo and "-webkit-text-stroke:1px #FFFFFF" in rotulo
    assert "font-family:'Inter'" in caps and "font-size:56px; font-weight:500;" in caps and "font-weight:900; }" in caps
    assert "#captions { mix-blend-mode:difference; }" in index and 'id="franja-a"' in index and 'id="fx-negro"' in index
    assert 'ease:"power3.out"},' in caps and "font-style:italic" in caps and "text-transform:uppercase" in caps
    assert re.search(r'class="w hl', caps)  # las palabras resaltadas salen en el subtítulo
    for sel in (".cap .hl", ".cap .hl.g"):  # con la mezcla, en blanco (HF-1)
        assert "color:#fff" in _regla(caps, sel) and "background:none" in _regla(caps, sel, "background"), sel
    assert "scale:1.3000" in index and "#1F7AF5" not in index  # zoom puntual y sin el azul de serie (accent null)
    assert '"Crimson Pro"' in letras and 'font-weight:500' in letras
    spec, index, caps, letras = hechos["con_marca"]
    rotulo = re.search(r"#rotulo-t \{[^}]*\}", index).group(0)
    assert "background:#7C3AED" in rotulo and "'Poppins'" in rotulo  # la caja y la letra de la marca
    hook = re.search(r'<div id="hook"[^>]*><span style="([^"]*)"', index)
    assert hook and "background:#7C3AED" in hook.group(1)  # el gancho, con la caja del acento de la marca
    assert "font-family:'Poppins'" in caps and '"Poppins"' in letras
    spec, index, caps, letras = hechos["con_marca_sin_mezcla"]
    assert "tres" in spec["captions"]["highlight"], spec["captions"]  # modo marca: el número, resaltado con el acento
    assert re.search(r'class="w hl"[^>]*>tres<', caps), "falta «tres» resaltada"
    assert "color:#7C3AED" in _regla(caps, ".cap .hl")  # la regla que manda lleva el acento de la marca
    for caso, (spec, *_r) in hechos.items():
        informe = _hyperframes_check(tmp_path / caso)
        if informe is None:
            pytest.skip("sin npx: hyperframes check no se puede pasar")
        errores = {k: v["errorCount"] for k, v in informe.items() if isinstance(v, dict) and "errorCount" in v}
        assert informe["ok"] and not any(errores.values()), (caso, errores)


@pytest.mark.lento
def test_punta_a_punta_render_de_verdad_con_todas_las_claves(crear_trabajo, tmp_path):
    """T3 (§6 «render hecho»): el spec sin marca de la fixtura por trabajo() entero (motor reelkit, kit de verdad, mejoras
    de serie) hasta reel.mp4, con un clip de 8 s. Sin red: HyperFrames y su Chromium ya deben estar en la caché."""
    import subprocess  # noqa: PLC0415
    from pathlib import Path  # noqa: PLC0415
    from conftest import ejecutar_motor, hace_falta  # noqa: PLC0415
    hace_falta("ffmpeg", "ffprobe", "npx")
    if not list((Path.home() / ".cache" / "hyperframes" / "chrome").glob("*/*")):
        pytest.skip("HyperFrames no tiene su Chromium en ~/.cache/hyperframes/chrome (la primera vez lo descarga)")
    clip = tmp_path / "clip.mp4"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "testsrc2=size=1080x1920:rate=30:d=8", "-f", "lavfi",
                    "-i", "sine=frequency=300:duration=8", "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p",
                    "-c:a", "aac", "-shortest", str(clip)], check=True)
    tr, sp = tmp_path / "transcripcion.json", tmp_path / "spec.json"
    tr.write_text(json.dumps({"palabras": [{"texto": w["text"], "inicio": w["start"], "fin": w["end"]}
                                           for w in FRASES_E2E[:16]]}, ensure_ascii=False), encoding="utf-8")
    sp.write_text((KIT.parent / "pruebas" / "p8_punta_a_punta.json").read_text(encoding="utf-8"), encoding="utf-8")
    spec = json.loads(sp.read_text(encoding="utf-8"))["sin_marca"]
    sp.write_text(json.dumps(spec, ensure_ascii=False), encoding="utf-8")
    proc, res = ejecutar_motor("reelkit", crear_trabajo("reelkit", {"video": clip, "transcripcion": tr, "spec": sp}),
                               {"MCLIPS_REELKIT": ""}, timeout=900)
    assert proc.returncode == 0, ((res or {}).get("error"), proc.stderr[-2000:])
    reel = tmp_path / "trabajo" / res["archivos"][0]["ruta"]
    assert reel.is_file() and 5 < res["datos"]["duracion_s"] < 9, res["datos"]
