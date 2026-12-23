"""PARCHE Maestria Clips (2026-12-14): vocabulario de réplica del estilo copiado de un Reel.

Claves opcionales del spec (spec.md, «Replicar un estilo»): `look` (letra, subtítulo, vídeo), `presenter.auto`,
`transitions`, `hook` y `audio.sfx: "propios"`. Todo se sanea aquí con listas cerradas y números acotados: nada del spec
entra crudo en el CSS ni en el JavaScript del render. Sin estas claves `leer` devuelve VACIO y build.py sale igual que
antes.
"""
import html
import json
import math
import random
import re
from pathlib import Path

# Letras OFL de motores/comun/letras (letras.json, mismo orden; test_letras): R5 (Fase 7, 20-dic) añade de Bebas Neue en adelante.
FUENTES = ("Inter", "Montserrat", "Outfit", "Nunito", "Oswald", "League Gothic", "Archivo Black", "Poppins", "Roboto",
           "Open Sans", "Source Sans 3", "Playfair Display", "EB Garamond", "Bebas Neue", "Anton", "Archivo", "Barlow",
           "Barlow Condensed", "Kanit", "Bangers", "Titan One", "Rubik", "Space Grotesk", "DM Sans", "Manrope", "Sora",
           "Work Sans", "Raleway", "Fjalla One", "Teko", "Jost", "Plus Jakarta Sans", "Figtree", "TikTok Sans",
           "Bricolage Grotesque", "Lexend", "Tinos", "Crimson Pro", "Inter Tight")  # P8 (22-dic): Times, Crimson, SF Pro Display
# R5: letra de pago o de sistema que sale en reels (en minúsculas) → la libre de FUENTES más parecida. La usa el análisis
# (app/src/lib/estilo-enlace.ts) para elegir y avisar al cliente; espejo de LETRAS_PARECIDAS en app/src/lib/replica.ts.
PARECIDAS = {
    "proxima nova": "Montserrat", "gotham": "Montserrat", "mont": "Montserrat", "helvetica": "Inter",
    "neue haas grotesk": "Inter", "arial": "Inter", "sf pro": "Inter", "sf pro display": "Inter Tight", "san francisco": "Inter",
    "graphik": "Inter", "coolvetica": "Inter Tight", "instagram sans": "Figtree", "avenir": "Figtree", "avenir next": "Figtree",
    "gilroy": "Plus Jakarta Sans", "circular": "DM Sans", "product sans": "DM Sans", "google sans": "DM Sans", "futura": "Jost",
    "impact": "Anton", "the bold font": "Anton", "druk": "Anton", "druk wide": "Archivo Black", "akira expanded": "Archivo Black",
    "arial black": "Archivo Black", "bebas": "Bebas Neue", "komika axis": "Bangers", "komika": "Bangers", "luckiest guy": "Bangers",
    "cooper black": "Titan One", "franklin gothic": "Archivo", "din": "Barlow", "din condensed": "Barlow Condensed",
    "trade gothic": "Fjalla One", "knockout": "Oswald", "eurostile": "Teko", "lato": "Source Sans 3", "garamond": "EB Garamond",
    "times new roman": "Tinos", "georgia": "Playfair Display",
    # P8 (22-dic): Times y Crimson tienen libre propia; Helvetica Neue y SF Pro Display, la apretada de Inter.
    "times": "Tinos", "crimson": "Crimson Pro", "crimson text": "Crimson Pro", "helvetica neue": "Inter Tight"}


def letra_parecida(nombre):
    """La letra de FUENTES tal cual (sin mirar mayúsculas), la libre más parecida de PARECIDAS, o None."""
    if not isinstance(nombre, str):
        return None
    n = nombre.strip().lower()
    return next((f for f in FUENTES if f.lower() == n), None) or PARECIDAS.get(n)


# PARCHE T7d (18-dic): wipe, whip_pan y zoom_through, más «barrido» y «golpe» en el subtítulo, hook.anim «desenfoque» y
# presenter.camara copian piezas de hyperframes-registry (kit/assets/hyperframes/<pieza>/, con su fuente y licencia).
# R6 (Fase 7, 20-dic): seis entradas de subtítulo y tres transiciones más, del mismo modo (HyperFrames 0.10.10).
TRANSICIONES = ("zoom_blur", "flash", "whip", "glitch", "shake", "wipe", "whip_pan", "zoom_through", "zoom_punch",
                "flash_blanco", "desenfoque_mov", "fundido_negro")  # P2 (22-dic): fundido_negro, de fade-through
ANIM_SUBTITULO = ("pop", "rise", "type", "none", "barrido", "golpe", "pildora", "resalte", "maquina", "crece", "rebote",
                  "enfoque", "fundido")  # P8 (22-dic): fundido, de per-word-crossfade
CAMARAS = ("punch_in", "paneo", "inclinacion")
PIEZAS = {"wipe": "directional-wipe", "whip_pan": "whip-pan-cut", "zoom_through": "zoom-through-transition",
          "barrido": "caption-clip-wipe", "golpe": "caption-kinetic-slam", "desenfoque": "blur-out-up",
          "camara": "yt-camera-move", "pildora": "caption-pill-karaoke", "resalte": "caption-highlight",
          "maquina": "typewriter", "crece": "caption-editorial-emphasis", "rebote": "caption-gradient-fill",
          "enfoque": "blur-in", "zoom_punch": "cinematic-zoom", "flash_blanco": "flash-through-white",
          "desenfoque_mov": "transitions-blur",
          # A4 (21-dic): cierre «sting», gancho «prisma» y versus en pantalla partida (HyperFrames 0.10.10)
          "sting": "logo-sting", "prisma": "yt-prism-title", "partida": "comparison-split",
          "fundido_negro": "fade-through",  # P2 (22-dic, réplica idéntica)
          "fundido": "per-word-crossfade", "diferencia": "caption-blend-difference"}  # P8 (22-dic)
ANIM_GANCHO = ("desenfoque", "prisma")
# Animaciones que traen su propia palabra activa (la de serie se apaga) y las que ya entran con su escala (sin el golpe
# de escala de la palabra resaltada).
KARAOKE_PROPIO = ("pildora", "resalte")
CON_ESCALA = ("golpe", "crece", "rebote")
HEX = re.compile(r"#[0-9A-Fa-f]{6}")
# Zona segura (HyperFrames, types/vertical.md): todo el texto por encima de 1330 px, debajo van los botones de la red.
ZONA_SEGURA = 1330
VACIO = {"font": None, "titular": None, "caption": None, "video": None, "auto": None, "trans": None, "hook": None, "audio": None,
         "sin_barra": False, "camara": None,
         "montaje": {"variar": False, "efectos_cortes": "todos", "adelanto_s": 0.04},  # D4: sin spec.montaje, lo de siempre
         "trazo": "limpio"}  # D6: sin spec.trazo, los gráficos limpios de siempre


def pieza(clave):
    """Comentario que dice de qué pieza copiada sale el movimiento («» si la clave no es de una pieza)."""
    return f"/* hyperframes-registry: {PIEZAS[clave]} */" if clave in PIEZAS else ""


def _dic(v):
    return v if isinstance(v, dict) else {}


def _num(v, lo, hi, defecto, entero=False):
    if isinstance(v, bool) or not isinstance(v, (int, float)) or v != v:
        return defecto
    v = min(hi, max(lo, v))
    return int(round(v)) if entero else round(float(v), 3)


def _uno(v, opciones, defecto):
    return v if v in opciones else defecto


def _si(v, defecto):
    return v if isinstance(v, bool) else defecto


def _hex(v):
    return v if isinstance(v, str) and HEX.fullmatch(v) else None


def luminancia(color):
    """Luminancia relativa WCAG de un #RRGGBB o #RGB."""
    if len(color) == 4:  # #rgb (p. ej. el «#fff» de color_texto) → #rrggbb
        color = "#" + "".join(x * 2 for x in color[1:])
    c = [int(color[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    c = [x / 12.92 if x <= 0.03928 else ((x + 0.055) / 1.055) ** 2.4 for x in c]
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]


def contraste(a, b):
    """Contraste WCAG entre dos colores (1 a 21)."""
    a, b = sorted((luminancia(a), luminancia(b)))
    return (b + 0.05) / (a + 0.05)


def es_claro(color):
    """Por encima de 0,179 el negro contrasta más que el blanco (punto medio WCAG)."""
    return luminancia(color) > 0.179


def leer(spec):
    spec = _dic(spec)
    look, propios = separar_propios(_dic(spec.get("look")))
    E = dict(VACIO)
    # D4 (el dueño, 18-dic): la letra de la marca, si es válida, manda en subtítulos y titulares (gancho, cierre y gráficos),
    # como decidió estilo-replica el 14-dic; si no, la del estilo.
    marca = _dic(spec.get("brand")).get("font")
    E["font"] = marca if marca in FUENTES else _uno(look.get("font"), FUENTES, None)
    E["titular"] = E["font"]
    # Con un aspecto copiado no hay barra de progreso (es de la plantilla de serie), salvo look.progress: true.
    E["sin_barra"] = bool(look) and look.get("progress") is not True
    if isinstance(look.get("caption"), dict):
        c = look["caption"]
        E["caption"] = {
            # P8 (22-dic): 400–900 (comun/letras trae cada grosor que tiene la letra; sale el más cercano) y desde 24 px.
            "size": _num(c.get("size"), 24, 140, 86, True), "weight": _uno(c.get("weight"), PESOS, 900),
            "upper": _si(c.get("upper"), False), "color": _uno(c.get("color"), ("ink", "white"), None) or _hex(c.get("color")) or "ink",
            "hl": _uno(c.get("hl"), ("box", "text"), "box"), "stroke": _num(c.get("stroke"), 0, 12, 0, True),
            "shadow": _uno(c.get("shadow"), ("none", "soft", "hard"), "none"), "y": _num(c.get("y"), 300, 1650, 1012, True),
            "lines": _uno(c.get("lines"), (1, 2), 1), "anim": _uno(c.get("anim"), ANIM_SUBTITULO, "pop")}
        if _hex(c.get("resaltado_color")):  # R4: solo si viene, así lo leído de los estilos de antes no cambia
            E["caption"]["resaltado"] = c["resaltado_color"]
        if _es_num(c.get("resaltado_frecuencia"), 0, 1):  # fracción de palabras resaltadas en el reel (enfasis_auto)
            E["caption"]["frecuencia"] = c["resaltado_frecuencia"]
        # R4: con los colores de la marca puestos (modo «marca», lib/branding.ts) manda la marca: un hex del reel pasa a
        # blanco o tinta según lo claro que sea y el resaltado es el acento. Con «identico», los del reel.
        if spec.get("modo") != "identico" and _hex(_dic(spec.get("brand")).get("accent")):
            if _hex(E["caption"]["color"]):
                E["caption"]["color"] = "white" if es_claro(E["caption"]["color"]) else "ink"
            E["caption"].pop("resaltado", None)
        elif spec.get("modo") == "identico" and "resaltado" in E["caption"]:
            E["caption"]["verde"] = E["caption"]["resaltado"]  # el reel tiene un solo resaltado: el verde de la marca no entra
        elif spec.get("modo") == "identico":
            E["caption"]["sin_acento"] = True  # el reel no colorea palabras: nada sale con el azul de la marca
        E["caption"]["y"] = min(E["caption"]["y"], ZONA_SEGURA - alto_subtitulo(E["caption"]["size"], E["caption"]["lines"]))
    if isinstance(look.get("video"), dict):
        v = look["video"]
        E["video"] = {"contrast": _num(v.get("contrast"), *VIDEO["contrast"], 1.0),  # P8: rangos de lo medido
                      "saturation": _num(v.get("saturation"), *VIDEO["saturation"], 1.0),
                      "brightness": _num(v.get("brightness"), *VIDEO["brightness"], 1.0), "gradient": _num(v.get("gradient"), 0, 1, 0),
                      "vignette": _num(v.get("vignette"), 0, 1, 0), "grain": _num(v.get("grain"), 0, 1, 0)}
    auto = _dic(spec.get("presenter")).get("auto")
    if isinstance(auto, dict):
        E["auto"] = {"every": _num(auto.get("every"), 1, 6, 3, True), "zoom": _num(auto.get("zoom"), 1.0, 1.35, 1.15)}
    E["camara"] = _uno(_dic(spec.get("presenter")).get("camara"), CAMARAS, None)
    if isinstance(spec.get("transitions"), dict):
        T = spec["transitions"]
        kinds = []
        for k in T.get("kinds") if isinstance(T.get("kinds"), list) else []:
            if k in TRANSICIONES and k not in kinds and len(kinds) < 4:
                kinds.append(k)
        E["trans"] = {"kinds": kinds, "intro": _uno(T.get("intro"), TRANSICIONES, None),
                      "every": _num(T.get("every"), 1, 6, 1, True)}
    if isinstance(spec.get("hook"), dict):
        h = spec["hook"]
        E["hook"] = {"words": _num(h.get("words"), 2, 8, 5, True), "dur": _num(h.get("dur"), 0.8, 4, 2.0),
                     "style": _uno(h.get("style"), ("box", "plain", "caption"), "box"), "y": _num(h.get("y"), 250, 900, 420, True)}
        if h.get("anim") in ANIM_GANCHO:  # PARCHE T7d: solo si se pide, así lo leído de los estilos de serie no cambia
            E["hook"]["anim"] = h["anim"]
    a = _dic(spec.get("audio"))
    if a.get("sfx") == "propios":
        E["audio"] = {k: _si(a.get(k), True) for k in ("whoosh", "pop", "impact")}
        E["audio"]["riser"] = _si(a.get("riser"), False)
        E["audio"] = {k: E["audio"][k] for k in ("whoosh", "pop", "riser", "impact")}
    if _dic(spec.get("graficos")).get("versus") == "partida":  # A4: solo si se pide (E de los estilos de antes, igual)
        E["versus"] = "partida"
    E["montaje"] = leer_montaje(spec)  # D4 (20-dic)
    E["trazo"] = _uno(spec.get("trazo"), TRAZOS, "limpio")  # D6 (20-dic)
    nuevas = leer_replica_identica(spec)  # 22-dic: P1, P3 y P5; sin sus claves no añade nada a E
    if nuevas and look.get("progress") is not True:
        E["sin_barra"] = True  # la barra de la plantilla de serie quedaba encima del rótulo y de la franja de arriba
    E.update(nuevas)
    leer_identica(spec, look, E)  # P2/P4/P7 (22-dic)
    leer_propios(spec, propios, E)
    return E


# ------------------------------------------------------------------ campos propios (23-dic, chat-lo-que-faltaba)
# Color y letra que pide la persona en el chat: solo los pone una edición y mandan sobre la marca, el modo y el estilo.
def separar_propios(look):
    """(look sin los campos propios, los que vienen bien). Se apartan antes de leer: un `look` o un `look.caption` que solo
    lleva campos propios cuenta como si no estuviera (si no, cambiarían el tamaño, la altura o la barra de progreso)."""
    c = _dic(look.get("caption"))
    propios = {k: look[f"{k}_propia"] for k in ("font", "titular") if look.get(f"{k}_propia") in FUENTES}
    propios.update({k: c[f"{k}_propio"] for k in ("color", "resaltado") if _hex(c.get(f"{k}_propio"))})
    look = {k: v for k, v in look.items() if k not in ("font_propia", "titular_propia")}
    if "color_propio" in c or "resaltado_propio" in c:
        look["caption"] = {k: v for k, v in c.items() if k not in ("color_propio", "resaltado_propio")}
        if not look["caption"]:
            del look["caption"]
    return look, propios


def leer_propios(spec, propios, E):
    if "font" in propios:
        E["font"] = propios["font"]
    if "titular" in propios:
        E["titular"] = E["titular_propia"] = propios["titular"]
    color, resaltado = propios.get("color"), propios.get("resaltado")
    if not color and not resaltado:
        return
    E["activa"] = activa(E, spec)  # la palabra activa sigue encendida o apagada como la tenía el estilo
    c = E["caption"] or {}
    if c.pop("mezcla", None):  # con «diferencia» el color saldría invertido; sus resaltadas iban sin caja, como el resto
        color = color or "#FFFFFF"
        c.update(hl="text", resaltado=resaltado or color, verde=resaltado or color)
    elif resaltado and "verde" in c:  # idéntico: el reel tiene un solo color de resaltado
        c["verde"] = resaltado
    if resaltado:
        c.pop("sin_acento", None)
        E["resaltado_propio"] = resaltado
    if color:
        E["color_propio"] = color


def css_propios(E, ctx):
    """Lo que css_subtitulos no cubre: el estilo sin look.caption, los subtítulos del cierre (van en blanco), la línea
    doble, la píldora y la caja de las resaltadas. «» sin campos propios."""
    color, resaltado, c = E.get("color_propio"), E.get("resaltado_propio"), E["caption"] or {}
    if not color and not resaltado:
        return ""
    out = []
    if color:
        out.append(f".cap .in, .cap.solo .in, .cap.cta .in {{ color:{color}; }}")
        if not c and not es_claro(color):  # R4: el mismo contraste mínimo que con look.caption
            out.append(".cap .in { -webkit-text-stroke:4px #fff; paint-order:stroke fill; }")
        elif not c and not getattr(ctx, "solo", False):
            out.append(f".cap:not(.cta) .in {{ text-shadow:{SOMBRAS['soft']}; }}")
        if c.get("anim") == "pildora" and es_claro(color):  # la píldora es clara: con letra clara, oscura
            out.append(".cap .in, .cap.solo .in { background:#1C1E1D; }")
        if c.get("anim") == "resalte" and contraste(color, acento_subtitulo(E, ctx)) < 1.5:  # la caja taparía la palabra
            caja = texto_sobre(color)
            out.append(f".cap .w {{ background-image:linear-gradient({caja},{caja}); }}")
    if c.get("lines") == 2:
        if color:
            out.append(f".cap .l1 {{ color:{color}; }}")
        out.append(f".cap .l2 .w:not(.hl) {{ color:{resaltado or color}; }}")
    if resaltado and c.get("hl") != "text" and c.get("anim") not in KARAOKE_PROPIO:
        out.append(f".cap .hl:not(.g), .cap.solo .hl:not(.g) {{ background:{resaltado}; color:{texto_sobre(resaltado)}; }}")
    return "".join("\n  " + x for x in out)


# ------------------------------------------------------------------ réplica idéntica (22-dic): P2, P4, P6, P7 y P8
# Diseño 2026-12-22-replica-identica. Cada clave entra en E solo si viene bien (fuera de rango o mal escrita = como si no
# estuviera, sin acotar): E de los estilos de antes, igual. Espejo de app/src/lib/replica.ts.
def leer_identica(spec, look, E):
    entrada, salida = look.get("entrada_negro_s"), look.get("salida_negro_s")
    entrada, salida = (entrada if _es_num(entrada, 0, 1.5) else 0), (salida if _es_num(salida, 0, 2) else 0)
    if entrada or salida:  # P2: la imagen sale de negro al empezar y baja a negro al acabar
        E["negro"] = {"entrada": entrada, "salida": salida}
    bn, oscurecer = look.get("planos_bn"), look.get("oscurecer_antes_corte") is True
    bn = bn if _es_num(bn, 0, 1) else 0
    if bn or oscurecer:  # P4: color por plano
        E["planos"] = {"bn": bn, "oscurecer": oscurecer}
    if E["caption"] and _dic(look.get("caption")).get("italic") is True:  # P7
        E["caption"]["italic"] = True
    if _dic(spec.get("captions")).get("upper_clave") is True:  # P7: la palabra resaltada en mayúsculas
        E["upper_clave"] = True
    leer_fidelidad(spec, look, E)


# P8 (22-dic, fidelidad visual): espejo de app/src/lib/replica.ts. Igual que arriba: solo entra lo que viene bien.
PESOS = (400, 500, 600, 700, 800, 900)
VIDEO = {"contrast": (0.6, 1.6), "saturation": (0, 1.8), "brightness": (0.5, 1.3)}
MEZCLAS = ("diferencia",)
FUNDIDO_PALABRA_S = (0.05, 0.4)
ZOOMS_MAX = 8
ZOOM_PUNTUAL = (1.0, 1.5)


def con_marca(spec):
    """Modo «marca» con los colores de Mi marca puestos (lib/branding.ts): mandan sobre los del reel. aplicarBranding
    siempre escribe brand.estilo_accent (null si el reel no tenía acento); sin él, brand.accent es el del reel."""
    b = _dic(_dic(spec).get("brand"))
    return _dic(spec).get("modo") != "identico" and "estilo_accent" in b and bool(_hex(b.get("accent")))


def _texto_p8(d, sombras):
    """fondo_color, contorno (px) y contorno_color de rotulo/hook y, en el gancho, sombra: solo lo que viene bien."""
    out = {k: d[k] for k in ("fondo_color", "contorno_color") if _hex(d.get(k))}
    if _bien(d.get("contorno"), 0, 12, True) is not None:
        out["contorno"] = int(d["contorno"])
    if sombras and d.get("sombra") in sombras:
        out["sombra"] = d["sombra"]
    return out


def leer_fidelidad(spec, look, E):
    if look.get("font_titulo") in FUENTES and _dic(spec.get("brand")).get("font") not in FUENTES:
        E["titular"] = look["font_titulo"]  # rótulo, gancho y cierre; la letra de la marca sigue mandando
    c = _dic(look.get("caption"))
    if E["caption"]:
        if c.get("weight_clave") in PESOS:
            E["caption"]["weight_clave"] = c["weight_clave"]
        # pildora y resalte pintan su propia palabra dicha (color o caja): con «diferencia» salían invertidas (H1)
        if c.get("mezcla") in MEZCLAS and E["caption"].get("anim") not in KARAOKE_PROPIO:
            E["caption"]["mezcla"] = c["mezcla"]
        if _es_num(c.get("fundido_s"), *FUNDIDO_PALABRA_S):
            E["caption"]["fundido_s"] = c["fundido_s"]
        b = _dic(spec.get("brand"))
        if "accent" in b and b["accent"] is None and "resaltado" not in E["caption"]:
            E["caption"]["sin_acento"] = True  # brand.accent null: el reel no tiene color de acento
    if E["hook"]:
        E["hook"].update(_texto_p8(_dic(spec.get("hook")), SOMBRAS_ROTULO))
    z = _dic(spec.get("presenter")).get("zooms")
    if isinstance(z, list) and 0 < len(z) <= ZOOMS_MAX and all(
            isinstance(x, dict) and set(x) == {"en_frac", "zoom"} and _es_num(x["en_frac"], 0, 1)
            and _es_num(x["zoom"], *ZOOM_PUNTUAL) for x in z):
        E["zooms"] = [(x["en_frac"], x["zoom"]) for x in z]


def cierre_activo(spec):
    """P6: `cta.activo: false` quita el cierre (escena, sonido y subtítulos de cierre). Sin la clave, con cierre."""
    return _dic(_dic(spec).get("cta")).get("activo") is not False


FUNDIDO_S = 0.55  # P2: 0,25 s bajando a negro y 0,3 s subiendo al plano nuevo
N_SALIDA = lambda E: (E.get("negro") or {}).get("salida", 0)  # noqa: E731
NEGRO_Z = 14  # P2: tapa el vídeo, el B-roll (8) y las escenas (10); por debajo del cierre (15), gráficos (19), subtítulos (20) y gancho (22)
OSCURO = 0.5  # P4: brillo al que baja el plano en su último 0,4 s
ENTRADA_BUCLE_S = 0.3  # salida a negro sin entrada y con bucle: el fotograma 0 ya es negro (como la intro fundido_negro)


def _filtro(V, sat, brillo):
    return f"contrast({V['contrast']}) saturate({sat}) brightness({brillo})"


def js_planos(E, cortes, fin):
    """P4 con el mismo mecanismo que look.video (el filtro CSS de #talk), ahora por tramos con GSAP: cada plano pone su
    filtro al empezar; los de blanco y negro (planos_bn, desde el segundo y repartidos) con saturate(0); con
    oscurecer_antes_corte, el brillo baja en su último 0,4 s. En `fin` (el cierre o el final) vuelve el color."""
    P = E["planos"]
    V = E["video"] or {"contrast": 1.0, "saturation": 1.0, "brightness": 1.0}
    bordes = sorted({0.0, *(round(t, 3) for t in cortes if 0.05 < t < fin - 0.05)}) + [fin]
    out = []
    for i, (a, b) in enumerate(zip(bordes, bordes[1:])):
        j = i - 1  # el segundo plano es el primero que puede ir en blanco y negro
        en_bn = j >= 0 and math.ceil((j + 1) * P["bn"] - 1e-9) > math.ceil(j * P["bn"] - 1e-9)
        sat = 0 if en_bn else V["saturation"]
        out.append(f'tl.set("#talk",{{filter:"{_filtro(V, sat, V["brightness"])}"}},{a:.3f});')
        if P["oscurecer"] and b < fin:
            d = min(0.4, (b - a) / 2)
            out.append(f'tl.to("#talk",{{filter:"{_filtro(V, sat, round(V["brightness"] * OSCURO, 3))}",duration:{d:.3f},'
                       f'ease:"power1.in"}},{b - d:.3f});')
    out.append(f'tl.set("#talk",{{filter:"{_filtro(V, V["saturation"], V["brightness"])}"}},{fin:.3f});')
    return out


def entrada_negro(E, ctx):
    """Segundos de la entrada desde negro. Resto P2: con salida a negro, bucle y sin entrada, la vuelta empezaba en la
    imagen tras acabar en negro; ahora el fotograma 0 también es negro (salvo con la intro fundido_negro, que ya lo es)."""
    N, T = E.get("negro") or {}, E["trans"] or {}
    if N.get("entrada") or not N.get("salida") or not bucle(ctx) or T.get("intro") == "fundido_negro":
        return N.get("entrada", 0)
    return ENTRADA_BUCLE_S


def css_identica(E):
    """P7: cursiva del subtítulo y la palabra resaltada en mayúsculas («» sin ellas)."""
    out = []
    if (E["caption"] or {}).get("italic"):
        out.append(".cap .in, .cap.solo .in { font-style:italic; }")
    if E.get("upper_clave"):
        out.append(".cap .hl, .cap.solo .hl { text-transform:uppercase; }")
    c = E["caption"] or {}
    if c.get("weight_clave"):  # P8: la palabra clave en otro grosor (negrita con el resto fino)
        out.append(f".cap .hl, .cap.solo .hl {{ font-weight:{c['weight_clave']}; }}")
    if c.get("mezcla") == "diferencia":  # caption-blend-difference: texto blanco que invierte lo que tiene detrás
        # HF-1: también las verdes (.hl.g) y la línea grande de lines:2 (.l2 .w), que ganaban por especificidad
        out.append(".cap .in, .cap.solo .in, .cap .hl, .cap.solo .hl, .cap .hl.g, .cap.solo .hl.g, .cap .l2 .w "
                   "{ color:#fff; background:none; text-shadow:none; "
                   "-webkit-text-stroke:0; }")
    return "".join("\n  " + x for x in out)


# ------------------------------------------------------------------ contrato Fase 7 (espejo de app/src/lib/replica.ts)
# Lo escriben el análisis (ritmo, audio.musica) y los sonidos (audio.sfx_eventos); aquí solo se sanean, con las mismas
# listas y rangos, para quien los lea en el motor. Fuera de leer() para no cambiar E de los estilos de antes.
TIPOS_SFX = ("whoosh", "pop", "impact", "riser", "click")
MOMENTOS_SFX = ("corte", "palabra_resaltada", "gancho", "cierre", "zoom")
ENERGIAS = ("baja", "media", "alta")
TIPOS_CORTE = ("duro", "zoom", "barrido", "fundido")
MAX_EVENTOS = 20


def _es_num(v, lo, hi):
    return not isinstance(v, bool) and isinstance(v, (int, float)) and v == v and lo <= v <= hi


def ritmo(spec):
    """spec.ritmo con solo lo que vale (None si no queda nada)."""
    r = _dic(_dic(spec).get("ritmo"))
    out = {k: r[k] for k, lo, hi in (("plano_medio_s", 0.2, 30), ("zoom_cada_s", 0.5, 60), ("acelera_final", 0, 1))  # P7
           if _es_num(r.get(k), lo, hi)}
    if isinstance(r.get("cortes_al_ritmo"), bool):
        out["cortes_al_ritmo"] = r["cortes_al_ritmo"]
    t = r.get("tipos_corte")
    if isinstance(t, dict) and t and all(k in TIPOS_CORTE and _es_num(x, 0, 1) for k, x in t.items()):
        out["tipos_corte"] = t
    return out or None


def _evento_valido(ev):
    reglas = {"tipo": lambda v: v in TIPOS_SFX, "en": lambda v: v in MOMENTOS_SFX,
              "frecuencia": lambda v: _es_num(v, 0, 1), "ganancia_db": lambda v: _es_num(v, -40, 6)}
    return (isinstance(ev, dict) and {"tipo", "en", "frecuencia"} <= set(ev)
            and all(k in reglas and reglas[k](v) for k, v in ev.items()))


def sfx_eventos(spec):
    """audio.sfx_eventos válidos (como mucho MAX_EVENTOS); [] si no hay."""
    ev = _dic(_dic(spec).get("audio")).get("sfx_eventos")
    return [e for e in ev if _evento_valido(e)][:MAX_EVENTOS] if isinstance(ev, list) else []


def musica(spec):
    """audio.musica {bpm 40–240, energia, claridad? 0–1, fase_s? 0–10} entera o None (a medias no sirve)."""
    m = _dic(_dic(spec).get("audio")).get("musica")
    reglas = {"bpm": lambda v: _es_num(v, 40, 240), "energia": lambda v: v in ENERGIAS,
              "claridad": lambda v: _es_num(v, 0, 1), "fase_s": lambda v: _es_num(v, 0, 10)}
    ok = isinstance(m, dict) and {"bpm", "energia"} <= set(m) and all(k in reglas and reglas[k](v) for k, v in m.items())
    return m if ok else None


MUSICA_DESDE = ("fuerte", "inicio")


def musica_desde(spec):
    """audio.musica_desde: «inicio» (la pista desde el segundo 0) o «fuerte» (por defecto: los 4 compases más fuertes)."""
    return _uno(_dic(_dic(spec).get("audio")).get("musica_desde"), MUSICA_DESDE, "fuerte")


def _familia(E):
    return f"'{E['font']}', Inter, sans-serif"


# ------------------------------------------------------------------ D6 (20-dic): trazos «a mano»
# Adaptados de hw-callout-circle, hw-underline y hw-arrow (catálogo de HyperFrames, Apache-2.0): en vez de sus trazos
# horneados, una línea quebrada con temblor que siempre sale igual para el mismo gráfico (semilla fija). Se dibuja con
# pathLength=1 y strokeDashoffset 1 → 0; nace con opacity 0 para que la punta redonda no asome antes de tiempo.
TRAZOS = ("limpio", "mano")
LETRA_MANO = "'Caveat', cursive"  # motores/comun/letras/caveat (OFL), extra de letras.json


def _puntos(pts):
    return "M" + "L".join(f"{x:.1f},{y:.1f}" for x, y in pts)


def trazo_elipse(w, h, semilla):
    """Óvalo a mano de w×h que da algo más de una vuelta (como quien rodea una cifra con rotulador)."""
    r = random.Random(semilla)
    a0, f1, f2 = r.uniform(3.6, 4.2), r.uniform(0, 6.3), r.uniform(0, 6.3)
    pts = []
    for i in range(49):
        a = a0 + 2 * math.pi * 1.1 * i / 48
        k = 1 + 0.035 * math.sin(3 * a + f1) + 0.02 * math.sin(5 * a + f2) + 0.04 * i / 48
        pts.append((w / 2 + (w / 2 - 8) * k * math.cos(a) * 0.96, h / 2 + (h / 2 - 8) * k * math.sin(a) * 0.92))
    return _puntos(pts)


def trazo_linea(w, semilla, alto=14):
    """Raya a mano de w de largo en una caja de alto `alto`: ondula un poco y sube al final."""
    r = random.Random(semilla)
    f, amp = r.uniform(0, 6.3), r.uniform(2.0, 3.5)
    return _puntos([(4 + (w - 8) * i / 20, alto / 2 + amp * math.sin(i / 20 * 2 * math.pi * 1.3 + f) - 3 * (i / 20) ** 2)
                    for i in range(21)])


def trazo_flecha(w, h, semilla):
    """(cuerpo, punta): curva de abajo a la izquierda hacia arriba a la derecha, y su punta en V."""
    r = random.Random(semilla)
    cx, cy = w * r.uniform(0.25, 0.4), h * r.uniform(0.05, 0.2)
    pts = [((1 - s) ** 2 * 6 + 2 * (1 - s) * s * cx + s * s * (w - 8), (1 - s) ** 2 * (h - 6) + 2 * (1 - s) * s * cy + s * s * 10)
           for s in (i / 16 for i in range(17))]
    (x1, y1), (x2, y2) = pts[-2], pts[-1]
    a = math.atan2(y2 - y1, x2 - x1)
    punta = [(x2 + 26 * math.cos(a + d), y2 + 26 * math.sin(a + d)) for d in (2.6, -2.6)]
    return _puntos(pts), _puntos([punta[0], (x2, y2), punta[1]])


def path_mano(pid, d, color, grosor=7):
    return (f'<path class="mano" id="{pid}" d="{d}" pathLength="1" fill="none" stroke="{color}" stroke-width="{grosor}" '
            f'stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="1" stroke-dashoffset="1" opacity="0"/>')


def js_mano(pid, t, dur=0.45):
    return (f'tl.set("#{pid}",{{opacity:1}},{t:.3f});'
            f'tl.fromTo("#{pid}",{{strokeDashoffset:1}},{{strokeDashoffset:0,duration:{dur:.3f},ease:"power2.inOut"}},{t:.3f});')


def familia_titular(E):
    return f"'{E['titular']}', Inter, sans-serif" if E.get("titular") else "Inter, sans-serif"


def alto_subtitulo(size, lineas=1):
    """Alto de un renglón del subtítulo con margen (line-height 1,1 más lo que sobresalen la letra, el trazo y la caja:
    con 1,1 hyperframes check medía 1333,8 px); con dos líneas, la pequeña (0,6 em) más la grande."""
    return round(size * 1.2 * (1.6 if lineas == 2 else 1))


def abajo(top, size, lineas=1):
    """K4 (18-dic): el subtítulo se ancla por abajo donde acabaría un renglón puesto en `top`; si el grupo salta de renglón,
    los de más crecen hacia arriba y el borde de abajo no baja de la zona segura."""
    return f"top:auto; bottom:{1920 - top - alto_subtitulo(size, lineas)}px;"


def activa(E, spec):
    """Palabra activa (karaoke), por estilo: encendida salvo con el subtítulo de dos líneas, que ya pinta su línea grande en
    el acento. `look.caption.activa: false` la apaga (diseño 18-dic §3.2)."""
    if "activa" in E:  # con color propio: lo que valía antes de ponerlo (leer_propios)
        return E["activa"]
    if _dic(_dic(_dic(spec).get("look")).get("caption")).get("activa") is False:
        return False
    if _dic(spec).get("modo") == "identico" and not (E["caption"] or {}).get("resaltado"):
        return False  # el reel no colorea palabras: tampoco la activa (con el acento de la marca)
    if E["caption"] and E["caption"]["anim"] in KARAOKE_PROPIO:  # R6: la pieza ya enciende la palabra a su manera
        return False
    if (E["caption"] or {}).get("mezcla"):  # P8: con «diferencia» el color lo da lo de detrás; una caja se invertía
        return False
    return not (E["caption"] and E["caption"]["lines"] == 2)


# ------------------------------------------------------------------ subtítulos
SOMBRAS = {"none": "none", "soft": "0 4px 18px rgba(0,0,0,.55)", "hard": "0 5px 0 #000, 0 0 14px rgba(0,0,0,.6)"}


def _sombra_y_trazo(E):
    c = E["caption"] or {}
    trazo = f"-webkit-text-stroke:{c['stroke']}px #000; paint-order:stroke fill;" if c.get("stroke") else ""
    return f"{trazo} text-shadow:{SOMBRAS[c.get('shadow', 'hard')]};"


def css_subtitulos(E, ctx):
    if not E["font"] and not E["caption"]:
        return ""
    out = []
    if E["font"]:
        out.append(f".cap .in {{ font-family:{_familia(E)}; }}")
    c = E["caption"]
    if c:
        color, acento = color_texto(E, ctx), acento_subtitulo(E, ctx)
        trazo_px, sombra, contorno = c["stroke"], SOMBRAS[c["shadow"]], "#000"
        if libre := E.get("color_propio") or _hex(c["color"]):  # R4: contraste mínimo de un color libre sobre el vídeo
            if es_claro(libre):
                sombra = SOMBRAS["soft"] if not trazo_px and c["shadow"] == "none" else sombra
            else:
                trazo_px, contorno = max(trazo_px, 4), "#fff"
        trazo = f"-webkit-text-stroke:{trazo_px}px {contorno}; paint-order:stroke fill;" if trazo_px else ""
        mayus = "text-transform:uppercase;" if c["upper"] else ""
        # Sin escenas todos los grupos llevan .full y .solo: la altura del estilo manda también ahí (antes ganaba .full).
        out.append(f".cap.full {{ {abajo(ZONA_SEGURA - alto_subtitulo(c['size'], c['lines']), c['size'], c['lines'])} }}")
        out.append(f".cap, .cap.solo {{ {abajo(c['y'], c['size'], c['lines'])} }}")
        out.append(f".cap .in, .cap.solo .in {{ font-size:{c['size']}px; font-weight:{c['weight']}; color:{color}; {mayus}"
                   f"{trazo} text-shadow:{sombra}; }}")
        if c["hl"] == "text":
            out.append(f".cap .hl, .cap.solo .hl {{ background:none; color:{acento}; padding:0; text-shadow:{sombra}; }}")
            out.append(f".cap .hl.g, .cap.solo .hl.g {{ background:none; color:{c.get('verde') or ctx.GREEN}; }}")
        elif c.get("resaltado") and c["anim"] != "resalte":
            out.append(f".cap .hl, .cap.solo .hl {{ background:{acento}; color:{texto_sobre(acento)}; }}")
            if c.get("verde"):
                out.append(f".cap .hl.g, .cap.solo .hl.g {{ background:{c['verde']}; color:{texto_sobre(c['verde'])}; }}")
        out.extend(_css_anim(c, color, acento))
        if c["lines"] == 2:
            out.append(".cap .l1, .cap .l2 { display:block; }")
            out.append(".cap .l1 { font-size:.6em; color:#fff; }")  # el dueño los quiso más grandes (14-dic)
            out.append(".cap .in > .l1:only-child { font-size:.85em; }")  # grupo corto solo: que se lea
            out.append(f".cap .l2 .w {{ color:{acento}; }} .cap .l2 .hl {{ color:#fff; }}")
            out.append(".cap .l2 { white-space:nowrap; }")  # la grande nunca salta de renglón
    return "\n  " + "\n  ".join(out)


def color_texto(E, ctx, propio=True):
    """Color de la letra del subtítulo: el propio de la edición, blanco, la tinta de la marca o el #RRGGBB del estilo (R4)."""
    if propio and E.get("color_propio"):
        return E["color_propio"]
    c = E["caption"] or {}
    return "#fff" if c.get("color") == "white" else c["color"] if _hex(c.get("color")) else ctx.INK


def acento_subtitulo(E, ctx):
    """Color de la palabra resaltada y de la activa: resaltado_color del estilo (R4), el del texto en idéntico sin él, o el
    acento de la marca."""
    c = E["caption"] or {}
    return E.get("resaltado_propio") or c.get("resaltado") or (color_texto(E, ctx) if c.get("sin_acento") else ctx.BLUE)


def texto_sobre(fondo):
    """#fff o #111 encima de un color (la misma regla que comun/titulo.texto_sobre: blanco si la luminancia es ≤ 0,30)."""
    return "#fff" if luminancia(fondo) <= 0.30 else "#111"


def _css_anim(c, color, acento):
    """CSS propio de las animaciones de R6 que lo necesitan (píldora, resalte, máquina y crece)."""
    if c["anim"] == "pildora":  # caption-pill-karaoke: el grupo en una píldora clara; la palabra dicha, oscura
        return [".cap .in, .cap.solo .in { background:#E7E5E7; border-radius:22px; padding:18px 60px 20px; "
                "box-shadow:0 2px 8px rgba(0,0,0,.12); color:#1C1E1D; text-shadow:none; -webkit-text-stroke:0; }",
                f".cap .in .hl, .cap.solo .in .hl {{ background:none; color:{acento}; padding:0; text-shadow:none; }}"]
    if c["anim"] == "resalte":  # caption-highlight: una caja del acento barre detrás de la palabra mientras se dice
        if c.get("sin_acento"):  # idéntico sin resaltado: sin caja (del color del texto taparía la palabra)
            return [".cap .w { padding:0 .12em; }", ".cap .hl, .cap.solo .hl { background-color:transparent; color:inherit; padding:0 .12em; }"]
        return [f".cap .w {{ background-image:linear-gradient({acento},{acento}); background-repeat:no-repeat; "
                "background-size:0% 100%; border-radius:10px; padding:0 .12em; }",
                ".cap .hl, .cap.solo .hl { background-color:transparent; color:inherit; padding:0 .12em; }"]
    if c["anim"] == "maquina":  # typewriter: letra a letra con el cursor parpadeando al final de lo escrito
        # Las palabras por decir no ocupan sitio (display:none hasta su momento): el cursor va pegado al texto.
        return [".cap .w { display:none; }", f".cap .in::after {{ content:''; display:inline-block; width:.08em; height:.9em; margin-left:.08em; "
                f"vertical-align:-.08em; border-radius:999px; background:{color}; opacity:var(--caret,1); }}"]
    if c["anim"] == "crece":  # caption-editorial-emphasis: las resaltadas, más grandes que el resto
        return [".cap .hl, .cap.solo .hl { font-size:1.3em; }"]
    return []


def juntar_sueltas(E, groups):
    """Con subtítulo de dos líneas, una palabra suelta (el motor corta en cada pausa) se junta con el grupo siguiente:
    sola salía diminuta y no se leía (demo del 14-dic)."""
    c = E["caption"]
    if not c or c["lines"] != 2:
        return groups
    out, i = [], 0
    while i < len(groups):
        g = groups[i]
        if len(g) == 1 and i + 1 < len(groups) and groups[i + 1][0][1] - g[-1][2] < 0.8:
            out.append(g + groups[i + 1]); i += 2
        else:
            out.append(g); i += 1
    return out


_ANCHOS = json.loads((Path(__file__).resolve().parent / "anchos_letras.json").read_text(encoding="utf-8"))
ESPACIADO_SUBTITULO = -0.02  # letter-spacing de .cap .in en build.py (em)


def ancho_texto(E, texto, size, peso=None):
    """Ancho en px del subtítulo con la letra y el peso del estilo, o `peso` (anchos_letras.json, sin kerning)."""
    c = E["caption"] or {}
    pesos = _ANCHOS["familias"][E["font"] or "Inter"]  # Inter: la letra de serie del subtítulo (build.py)
    tabla = pesos[min(pesos, key=lambda p: (abs(int(p) - (peso or c.get("weight", 900))), -int(p)))]
    media = sum(tabla[_ANCHOS["alfabeto"].index(x)] for x in "aeiosnrtl") / 9
    texto = texto.upper() if c.get("upper") else texto
    por_letra = [tabla[i] if (i := _ANCHOS["alfabeto"].find(x)) >= 0 else media for x in texto]
    return size * (sum(por_letra) / 1000 + ESPACIADO_SUBTITULO * len(texto))


def partir_largos(E, groups, t_cta, hl=frozenset()):
    """lines 1 (prueba real del 20-dic): un grupo que no cabe en un renglón saltaba a dos y parecían dos grupos a la vez.
    Se parte por la palabra que deja las dos mitades más parejas, cada mitad con sus tiempos. El cierre va a 96 px.
    `hl`: las palabras resaltadas (captions.highlight), que con caja o «crece» ocupan más que su texto."""
    c = E["caption"]
    if not c or c["lines"] != 1:
        return groups
    tope = 960 - (40 if c["anim"] == "pildora" else 0)  # .cap .in deja 1000 px (1080 − 2×40); la píldora, 960 (2×60)

    def ancho(g, size):
        palabras = [w[0].strip(",.;:¿?¡!") for w in g]
        px = ancho_texto(E, " ".join(p.upper() if E.get("upper_clave") and p in hl else p for p in palabras), size)  # P7
        for p in palabras:
            if c["anim"] == "resalte":  # .cap .w con padding 0 .12em en cada palabra
                px += 0.24 * size
            elif p in hl and c["hl"] == "box" and c["anim"] != "pildora":  # .cap .hl: padding 0 14px
                px += 28
            if p in hl and c.get("weight_clave"):  # B2: .hl se pinta con weight_clave (P8)
                q = p.upper() if E.get("upper_clave") else p
                px += ancho_texto(E, q, size, c["weight_clave"]) - ancho_texto(E, q, size)
            if p in hl and c["anim"] == "crece":  # las resaltadas a 1,3 em
                px += 0.3 * ancho_texto(E, p, size)
        return px

    out, pend = [], list(groups)
    while pend:
        g = pend.pop(0)
        if len(g) < 2 or ancho(g, 96 if g[0][1] >= t_cta - 0.05 else c["size"]) <= tope:
            out.append(g)
            continue
        k = min(range(1, len(g)), key=lambda k: max(ancho(g[:k], c["size"]), ancho(g[k:], c["size"])))
        pend[:0] = [g[:k], g[k:]]
    return out


_TEXTO = re.compile(r"<[^>]*>")


def juntar_palabras(E, spans):
    c = E["caption"]
    if not c or c["lines"] != 2:
        return " ".join(spans)
    if len(spans) < 3:  # grupo corto: solo la línea pequeña, como en los Reels de dos líneas
        return f'<span class="l1">{" ".join(spans)}</span>'
    # La línea grande lleva solo lo que cabe en un renglón (~960 px, ~0,58 em por letra); lo demás sube a la línea pequeña.
    # A 120 px «un pinche esclavo» se partía en dos renglones (pedido del dueño, 14-dic).
    cabe = int(960 / (c["size"] * 0.58))
    largo = lambda xs: len(" ".join(_TEXTO.sub("", x) for x in xs))
    k = len(spans) // 2
    while k < len(spans) - 1 and largo(spans[k:]) > cabe:
        k += 1
    return f'<span class="l1">{" ".join(spans[:k])}</span><span class="l2">{" ".join(spans[k:])}</span>'


def fin_del_gancho(E, words, t_cta):
    """Segundo en que acaba el gancho (None si no hay): mientras dura, el gancho ES el subtítulo y abajo no sale nada."""
    H = E["hook"]
    if not H or not words:
        return None
    t0 = max(0.05, words[0][1])
    fin = min(t0 + H["dur"], t_cta - 0.3)
    if E.get("rotulo") and E["rotulo"]["desde_s"] < fin:
        return None  # P1 (22-dic): mientras se ve el rótulo no sale el gancho (es el mismo texto)
    return fin if fin > t0 + 0.3 else None


def anim_subtitulo(E):
    return E["caption"]["anim"] if E["caption"] else None


def js_grupo(anim, gid, start):
    if anim == "maquina":  # typewriter: el cursor parpadea 0,24 s arriba y abajo
        return (f'tl.set("#{gid} .in",{{opacity:1}},{start:.3f});'
                f'tl.fromTo("#{gid} .in",{{"--caret":1}},{{"--caret":.2,duration:.24,repeat:7,yoyo:true,ease:"none"}},{start:.3f});')
    if anim == "rise":
        return f'tl.fromTo("#{gid} .in",{{y:40,opacity:0}},{{y:0,opacity:1,duration:.14,ease:"power3.out"}},{start:.3f});'
    return f'tl.set("#{gid} .in",{{opacity:1}},{start:.3f});'


def js_palabra(anim, wid, ws, primera, n=0, hasta=None, letras=1, fundido_s=0.2, dicha="#1C1E1D"):
    """Entrada de una palabra. `hasta`: cuándo deja de decirse (la siguiente o el final del grupo); `letras`: su largo."""
    hasta = ws + 0.3 if hasta is None else max(hasta, ws + 0.13)
    if anim == "fundido":  # P8, per-word-crossfade: solo su fundido (opacidad, power3.out) en look.caption.fundido_s
        return f'tl.fromTo("#{wid}",{{opacity:0}},{{opacity:1,duration:{fundido_s:.3f},ease:"power3.out"}},{ws:.3f});'

    if anim == "pildora":  # caption-pill-karaoke: gris claro hasta que se dice, luego oscura (las resaltadas, del acento)
        return f'tl.fromTo("#{wid}:not(.hl)",{{color:"#A6A6A6"}},{{color:"{dicha}",duration:.1,ease:"none"}},{max(0, ws - 0.05):.3f});'
    if anim == "resalte":  # caption-highlight: la caja entra en 0,12 s y se va al acabar la palabra
        return (f'tl.to("#{wid}",{{backgroundSize:"100% 100%",duration:.12,ease:"power2.out"}},{ws:.3f});'
                f'tl.to("#{wid}",{{backgroundSize:"0% 100%",duration:.1,ease:"power2.in"}},{hasta - 0.1:.3f});')
    if anim == "maquina":  # typewriter: letra a letra (steps), como mucho lo que dura la palabra
        dur = min(0.045 * max(1, letras), hasta - ws)
        return (f'tl.set("#{wid}",{{display:"inline-block"}},{ws:.3f});'
                f'tl.fromTo("#{wid}",{{clipPath:"inset(0 100% 0 0)"}},{{clipPath:"inset(0 0% 0 0)",duration:{dur:.3f},ease:"steps({max(1, letras)})"}},{ws:.3f});')
    if anim == "crece":  # caption-editorial-emphasis: la palabra dicha crece un 15 % y vuelve al acabar
        return (f'tl.to("#{wid}",{{scale:1.15,duration:.08}},{ws:.3f});'
                f'tl.to("#{wid}",{{scale:1,duration:.15,ease:"power2.out"}},{hasta:.3f});')
    if anim == "rebote":  # caption-gradient-fill: entrada elástica desde abajo
        return f'tl.fromTo("#{wid}",{{y:40,scale:.6,opacity:0}},{{y:0,scale:1,opacity:1,duration:.5,ease:"elastic.out(1,0.5)"}},{ws:.3f});'
    if anim == "enfoque":  # blur-in: de borrosa a nítida subiendo 8 px
        return f'tl.fromTo("#{wid}",{{opacity:0,y:8,filter:"blur(10px)"}},{{opacity:1,y:0,filter:"blur(0px)",duration:.36,ease:"power3.out"}},{ws:.3f});'
    if anim == "barrido":  # caption-clip-wipe: cada palabra se descubre de izquierda a derecha
        return f'tl.fromTo("#{wid}",{{clipPath:"inset(0 100% 0 0)"}},{{clipPath:"inset(0 0% 0 0)",duration:.3,ease:"power2.out"}},{ws:.3f});'
    if anim == "golpe":  # caption-kinetic-slam: cada palabra golpea desde un lado distinto, por turnos
        desde, dur, ease = (("y:-60", .22, "back.out(1.7)"), ("x:-120", .2, "expo.out"), ("x:120", .2, "expo.out"),
                            ("scale:.4", .24, "back.out(2.2)"))[n % 4]
        hacia = desde.split(":")[0] + (":1" if desde.startswith("scale") else ":0")
        return f'tl.fromTo("#{wid}",{{{desde},opacity:0}},{{{hacia},opacity:1,duration:{dur},ease:"{ease}"}},{ws:.3f});'
    if anim == "type":
        return f'tl.fromTo("#{wid}",{{opacity:0}},{{opacity:1,duration:.01}},{ws:.3f});'
    if anim == "rise" and not primera:
        return f'tl.fromTo("#{wid}",{{opacity:0,y:14}},{{opacity:1,y:0,duration:.08,ease:"power2.out"}},{ws:.3f});'
    return ""


# ------------------------------------------------------------------ vídeo, transiciones y gancho
# Sin «<», «>» ni comillas dobles: va en el <style> de index.html y el comprobador de HyperFrames no lo confunde con HTML.
_GRANO = ("url(\"data:image/svg+xml;utf8,%3Csvg xmlns='http://www.w3.org/2000/svg' width='256' height='256'%3E"
          "%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.9' numOctaves='2' stitchTiles='stitch'/%3E"
          "%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E\")")


# D4 (20-dic, reglas de montaje de Cinetic): spec.montaje. Sin él, todo como antes (rueda fija, whoosh en cada corte y
# el subtítulo 40 ms antes de la voz).
EFECTOS_CORTES = ("todos", "algunos", "ninguno")
ADELANTOS_MS = (0, 40, 80, 120)
SEMILLA_TRANSICIONES = 7  # fija: el mismo reel sale siempre igual
SEPARACION_TRANSICIONES_S = 0.8  # con «variar», dos transiciones más juntas que esto: la segunda se salta
SEPARACION_EFECTOS_S = 0.5  # con «algunos», un corte a menos de esto del anterior va sin efecto


def leer_montaje(spec):
    m = _dic(_dic(spec).get("montaje"))
    ms = m.get("adelanto_ms")
    ms = ms if isinstance(ms, int) and not isinstance(ms, bool) and ms in ADELANTOS_MS else 40
    return {"variar": m.get("variar") is True, "efectos_cortes": _uno(m.get("efectos_cortes"), EFECTOS_CORTES, "todos"),
            "adelanto_s": ms / 1000}


SECOS_MAYORIA = 0.8  # ritmo.tipos_corte con al menos esta fracción de cortes secos: transición solo en el resto


def tiempos_de_transicion(E, cortes, t_cta, tipos=None):
    """`tipos`: ritmo.tipos_corte del reel. Si los secos (duro) son mayoría, transición solo en la fracción de cortes
    que no son secos, repartida a lo largo del vídeo (manda sobre transitions.every); el resto, corte seco."""
    T = E["trans"]
    if not T or not T["kinds"]:
        return []
    ts = sorted({round(t, 3) for t in cortes if 0.3 <= t <= t_cta - 0.3})
    total = sum((tipos or {}).values())
    if total and tipos.get("duro", 0) / total >= SECOS_MAYORIA - 1e-9:
        p = 1 - tipos.get("duro", 0) / total
        ts = [t for i, t in enumerate(ts) if math.floor((i + 1) * p + 1e-9) > math.floor(i * p + 1e-9)]
    else:
        ts = ts[::T["every"]]
    if not (E.get("montaje") or {}).get("variar"):
        return [(t, T["kinds"][i % len(T["kinds"])]) for i, t in enumerate(ts)]
    azar, salida = random.Random(SEMILLA_TRANSICIONES), []
    for t in ts:
        if salida and t - salida[-1][0] < SEPARACION_TRANSICIONES_S:
            continue
        previa = salida[-1][1] if salida else None
        salida.append((t, azar.choice([k for k in T["kinds"] if k != previa] or T["kinds"])))
    return salida


def filtrar_efectos_cortes(eventos, modo):
    """Efectos de sonido de cortes y transiciones según montaje.efectos_cortes: «todos» como antes; «algunos» quita uno
    de cada tres y los que van a menos de 0,5 s del corte anterior; «ninguno» los quita. El resto de efectos y el
    sonido del glitch (es parte de esa transición) se quedan."""
    if modo == "todos":
        return eventos
    salida, n, anterior = [], 0, None
    for e in sorted(eventos, key=lambda e: e[1]):
        kind, t, kw = e
        if kind not in ("cut", "trans") or kw.get("glitch"):
            salida.append(e)
            continue
        cerca = anterior is not None and t - anterior < SEPARACION_EFECTOS_S
        anterior, n = t, n + 1
        if modo == "algunos" and not cerca and n % 3 != 0:
            salida.append(e)
    return salida


def _js_transicion(kind, t, ctx):
    if kind == "fundido_negro":  # P2, fade-through con lavado negro: sin whoosh (un fundido no suena)
        a = max(0.0, t - 0.25)
        return (pieza(kind) + f'tl.set("#fx-negro",{{opacity:0}},{a:.3f});'
                f'tl.to("#fx-negro",{{opacity:1,duration:{t - a:.3f},ease:"power2.inOut"}},{a:.3f});'
                f'tl.to("#fx-negro",{{opacity:0,duration:.3,ease:"power2.inOut"}},{t:.3f});')
    if kind in PIEZAS:
        return pieza(kind) + _js_pieza(kind, t, ctx)
    if kind == "zoom_blur":
        ctx.sfx("trans", t)
        return (f'tl.set("#pres-clip",{{filter:"blur(16px)"}},{t:.3f});'
                f'tl.to("#pres-clip",{{filter:"blur(0px)",duration:.3,ease:"power2.out"}},{t:.3f});'
                f'tl.set("#talk",{{scale:1.3}},{t:.3f});tl.to("#talk",{{scale:1,duration:.32,ease:"power3.out"}},{t:.3f});')
    if kind == "whip":
        ctx.sfx("trans", t)
        return (f'tl.set("#pres-clip",{{filter:"blur(12px)"}},{t:.3f});'
                f'tl.to("#pres-clip",{{filter:"blur(0px)",duration:.26,ease:"power2.out"}},{t:.3f});'
                f'tl.set("#talk",{{x:-260}},{t:.3f});tl.to("#talk",{{x:0,duration:.26,ease:"power3.out"}},{t:.3f});')
    if kind == "flash":
        ctx.sfx("trans", t)
        a = max(0.0, t - 0.1)
        # Fogonazo de luz de película: entra rápido, tapa casi todo el cuadro y se va desplazándose (0,6 s).
        return (f'tl.set("#fx-flash",{{x:-160,y:60}},{a:.3f});'
                f'tl.to("#fx-flash",{{opacity:1,duration:.14,ease:"power2.out"}},{a:.3f});'
                f'tl.to("#fx-flash",{{x:160,y:-60,duration:.6,ease:"none"}},{a:.3f});'
                f'tl.to("#fx-flash",{{opacity:0,duration:.42,ease:"power2.in"}},{t + 0.12:.3f});')
    if kind == "glitch":
        ctx.sfx("trans", t, glitch=True)
        pasos = [(0, 18, .6), (.04, -14, 0), (.08, 10, .5), (.12, 0, 0)]
        return "".join(f'tl.set("#talk",{{x:{x}}},{t + d:.3f});tl.set("#fx-glitch",{{opacity:{o}}},{t + d:.3f});'
                       for d, x, o in pasos)
    ctx.sfx("trans", t)
    from core import shake
    return shake("#pres-clip", t, 14, 6)


def _js_pieza(kind, t, ctx):
    """Transiciones copiadas de hyperframes-registry (tiempos y curvas de cada pieza, más cortos: van en un corte)."""
    ctx.sfx("trans", t)
    if kind == "wipe":  # directional-wipe: una franja del acento de la marca barre el corte y el plano nuevo empuja
        a = max(0.0, t - 0.22)
        return (f'tl.set("#fx-wipe",{{clipPath:"inset(0% 100% 0% 0%)"}},{a:.3f});'
                f'tl.to("#fx-wipe",{{clipPath:"inset(0% 0% 0% 0%)",duration:{t - a:.3f},ease:"power3.in"}},{a:.3f});'
                f'tl.to("#fx-wipe",{{clipPath:"inset(0% 0% 0% 100%)",duration:.26,ease:"power3.out"}},{t:.3f});'
                f'tl.set("#talk",{{x:60,scale:1.04}},{t:.3f});tl.to("#talk",{{x:0,scale:1,duration:.4,ease:"power3.out"}},{t:.3f});')
    if kind == "zoom_punch":  # cinematic-zoom: golpe de zoom hacia dentro con desenfoque radial y el plano nuevo se asienta
        a = max(0.0, t - 0.1)
        return (f'tl.set("#talk",{{scale:1}},{a:.3f});tl.to("#talk",{{scale:1.18,duration:.1,ease:"expo.in"}},{a:.3f});'
                f'tl.set("#pres-clip",{{filter:"blur(0px)"}},{a:.3f});tl.to("#pres-clip",{{filter:"blur(6px)",duration:.1}},{a:.3f});'
                f'tl.to("#talk",{{scale:1,duration:.45,ease:"expo.out"}},{t:.3f});'
                f'tl.to("#pres-clip",{{filter:"blur(0px)",duration:.2,ease:"power2.out"}},{t:.3f});')
    if kind == "flash_blanco":  # flash-through-white: sube a blanco (0,45 del tramo) y baja del blanco al plano nuevo
        a = max(0.0, t - 0.12)
        return (f'tl.set("#fx-blanco",{{opacity:0}},{a:.3f});tl.to("#fx-blanco",{{opacity:1,duration:{t - a:.3f},ease:"power2.in"}},{a:.3f});'
                f'tl.to("#fx-blanco",{{opacity:0,duration:.2,ease:"power2.out"}},{t + 0.02:.3f});')
    if kind == "desenfoque_mov":  # transitions-blur (motion blur): sale de lado torcido y borroso, entra por el otro
        # La pieza mueve 200 px y tuerce 8°; con un solo vídeo eso dejaba ver el fondo: 80 px, 4° y un 25 % de zoom que tapa.
        a = max(0.0, t - 0.14)
        return (f'tl.set("#talk",{{x:0,skewX:0,scale:1}},{a:.3f});tl.to("#talk",{{x:-80,skewX:-4,scale:1.25,duration:{t - a:.3f},ease:"power3.in"}},{a:.3f});'
                f'tl.set("#pres-clip",{{filter:"blur(0px)"}},{a:.3f});tl.to("#pres-clip",{{filter:"blur(12px)",duration:{t - a:.3f},ease:"power3.in"}},{a:.3f});'
                f'tl.set("#talk",{{x:80,skewX:4,scale:1.25}},{t:.3f});tl.to("#talk",{{x:0,skewX:0,scale:1,duration:.3,ease:"power3.out"}},{t:.3f});'
                f'tl.to("#pres-clip",{{filter:"blur(0px)",duration:.3,ease:"power3.out"}},{t:.3f});')
    if kind == "whip_pan":  # whip-pan-cut: sale de lado acelerando, con el desenfoque en el pico, y entra por el otro
        a = max(0.0, t - 0.12)
        return (f'tl.set("#talk",{{x:0}},{a:.3f});tl.to("#talk",{{x:-420,duration:{t - a:.3f},ease:"power3.in"}},{a:.3f});'
                f'tl.set("#pres-clip",{{filter:"blur(0px)"}},{a:.3f});'
                f'tl.to("#pres-clip",{{filter:"blur(28px)",duration:{t - a:.3f},ease:"power3.in"}},{a:.3f});'
                f'tl.set("#talk",{{x:420}},{t:.3f});tl.to("#talk",{{x:0,duration:.16,ease:"power3.out"}},{t:.3f});'
                f'tl.to("#pres-clip",{{filter:"blur(0px)",duration:.16,ease:"power3.out"}},{t:.3f});')
    # zoom_through (zoom-through-transition): entra en el plano hasta atravesarlo y el siguiente se asienta
    a = max(0.0, t - 0.16)
    return (f'tl.set("#talk",{{scale:1}},{a:.3f});tl.to("#talk",{{scale:1.5,duration:{t - a:.3f},ease:"power3.in"}},{a:.3f});'
            f'tl.set("#pres-clip",{{filter:"blur(0px)"}},{a:.3f});'
            f'tl.to("#pres-clip",{{filter:"blur(14px)",duration:{t - a:.3f},ease:"power3.in"}},{a:.3f});'
            f'tl.set("#talk",{{scale:1.12}},{t:.3f});tl.to("#talk",{{scale:1,duration:.3,ease:"power3.out"}},{t:.3f});'
            f'tl.to("#pres-clip",{{filter:"blur(0px)",duration:.3,ease:"power2.out"}},{t:.3f});')


def camara(E, cortes, tf, fin):
    """presenter.camara (yt-camera-move): el zoom de cada corte llega con un movimiento de cámara en vez de saltar.
    punch_in, rápido (0,35 s, como la pieza con una cara); paneo, lento hasta el corte siguiente (2,5 s como mucho);
    inclinacion (R6), la receta de la pieza: acercar con una leve inclinación 3D (tilt 3°, pan −2°, 1,2 s) y volver recta
    al zoom 1 (sin zoom, el giro dejaría ver el fondo). Nunca pasa del corte siguiente ni del cierre. None si el spec no
    la pide."""
    if not E["camara"]:
        return None
    largo, ease = {"punch_in": (0.35, "power2.inOut"), "inclinacion": (1.2, "power2.inOut")}.get(E["camara"],
                                                                                              (2.5, "sine.inOut"))
    out = [pieza("camara")]
    for i, (t, z) in enumerate(cortes):
        hasta = min(cortes[i + 1][0] if i + 1 < len(cortes) else fin, fin)
        dur = min(largo, hasta - t - 0.01)
        giro = ""
        if E["camara"] == "inclinacion":
            giro = ",rotationX:%d,rotationY:%d,transformPerspective:1200" % ((3, -2) if z > 1.0001 else (0, 0))
        if t < 0.05 or dur < 0.05:
            out.append(f'tl.set("#pres-move",{tf(z)}{giro}}},{t:.3f});')
        else:
            out.append(f'tl.to("#pres-move",{tf(z)}{giro},duration:{dur:.2f},ease:"{ease}"}},{t:.3f});')
    if E["camara"] == "inclinacion":  # el cierre va a pantalla completa con zoom 1: recta a la vez, como su paso a 1
        out.append(f'tl.to("#pres-move",{{rotationX:0,rotationY:0,duration:.3,ease:"power3.inOut"}},{fin:.3f});')
    return out


def _prisma(blur, franja, alfa):
    """Filtro de yt-prism-title: desenfoque y las dos copias (roja a la izquierda, azul a la derecha) como sombras."""
    return (f"blur({blur}px) drop-shadow(-{franja}px 0 0 rgba(255,42,77,{alfa})) "
            f"drop-shadow({franja}px 0 0 rgba(42,127,255,{alfa}))")


def _js_prisma(fin):
    """yt-prism-title en el gancho: enfoca desde 12 px con las franjas abiertas (18 px) que se asientan en 4 px, con el arco
    3D de la pieza (6°) y su deriva lenta de escala. Sin su fundido de entrada (retención: opaco desde el fotograma 0) y
    sin su desenfoque de reposo (2,5 px): el gancho tiene que leerse."""
    sale = max(0.3, fin - 0.25)
    return (f'tl.set("#hook",{{rotationX:6,transformPerspective:950}},0.000);'
            f'tl.fromTo("#hook",{{filter:"{_prisma(12, 18, .45)}"}},{{filter:"{_prisma(0, 4, .85)}",duration:.72,'
            f'ease:"power2.out"}},0.000);'
            f'tl.to("#hook",{{scale:1.035,duration:{max(0.1, sale - 0.25):.3f},ease:"sine.out"}},0.250);'
            f'tl.to("#hook",{{opacity:0,filter:"{_prisma(12, 4, .85)}",duration:{fin - sale:.3f},ease:"power2.in"}},'
            f'{sale:.3f});')


def palabras_del_gancho(E, words):
    texto = " ".join(w[0].strip() for w in words[:E["hook"]["words"]])
    if E["caption"] and E["caption"]["upper"]:
        texto = texto.upper()
    return html.escape(texto)


def index(E, ctx, cortes, t_cta, words):
    """Devuelve (css, html, js) para index.html. Vacío si el spec no trae nada de esto."""
    css, body, js = [], [], []
    if E["sin_barra"]:
        css.append("#prog { display:none; }")
    V = E["video"]
    if V:
        css.append(f"#talk {{ filter:contrast({V['contrast']}) saturate({V['saturation']}) brightness({V['brightness']}); }}")
        if V["gradient"]:
            body.append(f'<div id="fx-grad" data-layout-ignore aria-hidden="true" style="position:absolute;inset:0;z-index:7;'
                        f'pointer-events:none;background:linear-gradient(to top, rgba(0,0,0,{0.8 * V["gradient"]:.2f}) 0%, '
                        f'rgba(0,0,0,0) 48%)"></div>')
        if V["vignette"]:
            body.append(f'<div id="fx-vig" data-layout-ignore aria-hidden="true" style="position:absolute;inset:0;z-index:7;'
                        f'pointer-events:none;background:radial-gradient(ellipse at 50% 45%, rgba(0,0,0,0) 50%, '
                        f'rgba(0,0,0,{0.7 * V["vignette"]:.2f}) 100%)"></div>')
        if V["grain"]:
            body.append(f'<div id="fx-grain" data-layout-ignore aria-hidden="true" style="position:absolute;left:-200px;top:-200px;'
                        f'width:{1080 + 400}px;height:{1920 + 400}px;z-index:7;pointer-events:none;opacity:{0.14 * V["grain"]:.3f};'
                        f'mix-blend-mode:overlay"></div>')
            css.append(f"#fx-grain {{ background-image:{_GRANO}; }}")
            js.append(f'tl.fromTo("#fx-grain",{{x:0,y:0}},{{x:-128,y:-96,duration:.25,ease:"steps(3)",'
                      f'repeat:{int(ctx.DUR / 0.25)}}},0);')
    T = E["trans"]
    if T and (T["kinds"] or T["intro"]):
        css.append("#talk { transform-origin:50% 40%; }")
        body.append('<div id="fx-flash" data-layout-ignore aria-hidden="true" style="position:absolute;left:-25%;top:-15%;'
                    'width:150%;height:130%;z-index:18;pointer-events:none;opacity:0;mix-blend-mode:screen;'
                    'background:radial-gradient(ellipse at 42% 45%, #FFFFFF 0%, #FFF1C9 18%, #FFE3A3 30%, #FF9A3C 50%, '
                    '#FF5E8A 70%, rgba(255,94,138,0) 92%)"></div>')
        body.append(f'<div id="fx-glitch" data-layout-ignore aria-hidden="true" style="position:absolute;inset:0;z-index:18;'
                    f'pointer-events:none;opacity:0;mix-blend-mode:difference;background:repeating-linear-gradient(0deg, '
                    f'{ctx.BLUE} 0 18px, transparent 18px 74px)"></div>')
        if "flash_blanco" in T["kinds"] or T["intro"] == "flash_blanco":
            body.append('<div id="fx-blanco" data-layout-ignore aria-hidden="true" style="position:absolute;inset:0;z-index:18;'
                        'pointer-events:none;opacity:0;background:#FFFFFF"></div>')
        if "wipe" in T["kinds"] or T["intro"] == "wipe":
            body.append(f'<div id="fx-wipe" data-layout-ignore aria-hidden="true" style="position:absolute;inset:0;z-index:18;'
                        f'pointer-events:none;clip-path:inset(0% 100% 0% 0%);background:{ctx.BLUE}"></div>')
        # P2: un fundido dura 0,55 s; uno que caería encima del anterior (o de la entrada de negro) se queda en corte seco.
        entrada = entrada_negro(E, ctx)
        negro = 0.05 if T["intro"] == "fundido_negro" else entrada - 0.35 if entrada else -1.0
        if T["intro"] == "fundido_negro" and not entrada:  # sale de negro desde el fotograma 0 (bajar a negro parpadeaba)
            js.append(pieza("fundido_negro") + 'tl.fromTo("#fx-negro",{opacity:1},{opacity:0,duration:.3,ease:"power1.out"},0);')
        elif T["intro"] and T["intro"] != "fundido_negro":  # con entrada de negro ya sale de negro
            js.append(_js_transicion(T["intro"], 0.05, ctx))
        tipos = (ritmo(getattr(ctx, "spec", None)) or {}).get("tipos_corte")
        for t, kind in tiempos_de_transicion(E, cortes, t_cta, tipos):
            if kind == "fundido_negro":
                if t - negro < FUNDIDO_S + 0.05 or t > ctx.DUR - (N_SALIDA(E) + 0.35):
                    continue
                negro = t
            js.append(_js_transicion(kind, t, ctx))
    # P2 y P4 (22-dic, réplica idéntica): solo con sus claves.
    if E.get("negro") or (T and "fundido_negro" in (*T["kinds"], T["intro"])):
        body.append(f'<div id="fx-negro" data-layout-ignore aria-hidden="true" style="position:absolute;inset:0;z-index:{NEGRO_Z};'
                    f'pointer-events:none;opacity:0;background:#000"></div>')
    N = E.get("negro") or {}
    if entrada_negro(E, ctx):
        js.append(f'tl.fromTo("#fx-negro",{{opacity:1}},{{opacity:0,duration:{entrada_negro(E, ctx):.3f},ease:"power1.out"}},0.000);')
    if N.get("salida"):
        js.append(f'tl.to("#fx-negro",{{opacity:1,duration:{N["salida"]:.3f},ease:"power1.in"}},{ctx.DUR - N["salida"]:.3f});')
    if E.get("planos"):
        js.extend(js_planos(E, cortes, t_cta))
    if (E["caption"] or {}).get("mezcla") == "diferencia":  # P8: caption-blend-difference contra el vídeo
        css.append(f"{pieza('diferencia')} #root {{ isolation:isolate; }} #captions {{ mix-blend-mode:difference; }}")
    H = E["hook"]
    fin = fin_del_gancho(E, words, t_cta)
    if fin is not None:
        if True:
            mano = E.get("trazo") == "mano"  # D6: el gancho con la letra a mano y un subrayado que se dibuja
            familia = LETRA_MANO if mano and not E.get("titular_propia") else familia_titular(E)
            if H["style"] == "caption":
                # Como el subtítulo de dos líneas: las primeras palabras pequeñas y blancas, el resto grande en el acento.
                n = min(H["words"], len(words))
                todas = palabras_del_gancho(E, words).split(" ")
                k = max(1, (n + 1) // 2) if n > 1 else 0
                peso = E["caption"]["weight"] if E["caption"] else 900
                trazo = (f"text-shadow:{SOMBRAS_ROTULO[H['sombra']]};" if H.get("sombra") else "") + contorno_css(H)
                css.append(f"#hook span {{ font-family:{familia}; font-weight:{peso}; line-height:1.0; letter-spacing:-.01em; "
                           f"{_sombra_y_trazo(E)}{trazo} }}")
                css.append("#hook .hl1 { display:block; color:#fff; font-size:52px; }")
                css.append(f"#hook .hl2 {{ display:block; color:{ctx.BLUE}; font-size:118px; margin-top:-4px; }}")
                dentro = (f'<span class="hl1">{" ".join(todas[:k])}</span>' if k else "") + \
                         f'<span class="hl2">{" ".join(todas[k:])}</span>'
            else:
                caja = ctx.BLUE if not H.get("fondo_color") or con_marca(getattr(ctx, "spec", None)) else H["fondo_color"]
                fondo = (f"background:{caja};color:{ctx.ON if caja == ctx.BLUE else texto_sobre(caja)};border-radius:20px;padding:10px 30px;"
                         if H["style"] == "box" else f"color:#fff;text-shadow:{SOMBRAS['hard']};")
                if H.get("sombra"):  # P8: ninguna, suave o dura
                    fondo += f"text-shadow:{SOMBRAS_ROTULO[H['sombra']]};"
                fondo += contorno_css(H).strip()
                dentro = (f'<span style="display:inline-block;font-family:{familia};font-size:88px;font-weight:900;'
                          f'line-height:1.05;letter-spacing:-.01em;{fondo}">{palabras_del_gancho(E, words)}</span>')
            if mano:
                dentro += (f'<svg aria-hidden="true" width="620" height="34" viewBox="0 0 620 34" style="display:block;margin:4px auto 0;'
                           f'overflow:visible">{path_mano("hook-mano", trazo_linea(620, "hook", 34), ctx.BLUE, 9)}</svg>')
            body.append(f'<div id="hook" data-layout-ignore style="position:absolute;left:60px;top:{H["y"]}px;width:960px;'
                        f'text-align:center;z-index:22">{dentro}</div>')
            # 18-dic (retención): entero y opaco desde el fotograma 0, con un golpe de escala y sin fundido.
            js.append('tl.fromTo("#hook",{scale:1.12},{scale:1,duration:.25,ease:"power3.out"},0.000);')
            if H.get("anim") == "desenfoque":  # blur-out-up: se va hacia arriba y desenfocándose
                sale = max(0.3, fin - 0.3)
                js.append(f'{pieza("desenfoque")}tl.to("#hook",{{opacity:0,y:-40,filter:"blur(10px)",duration:{fin - sale:.3f},'
                          f'ease:"power2.in"}},{sale:.3f});')
            elif H.get("anim") == "prisma":
                js.append(pieza("prisma") + _js_prisma(fin))
            else:
                js[-1] += f'tl.to("#hook",{{opacity:0,duration:.15}},{fin - 0.15:.3f});'
            if mano:
                js.append(js_mano("hook-mano", 0.05, min(0.4, max(0.1, fin - 0.3))))
            ctx.sfx("impact", 0.0)
    A = E["audio"]
    if A and A["riser"] and t_cta > 1.5 and cierre_activo(getattr(ctx, "spec", None)):  # P6: sin cierre, sin su riser
        ctx.sfx("riser", t_cta)
    if banda(E, ctx):  # P3 (22-dic): franjas encima del vídeo (por debajo de rótulo, subtítulos y gráficos)
        body.extend(franjas(E))
    if E.get("rotulo"):  # P1 (22-dic)
        for lista, x in zip((css, body, js), rotulo_index(E, ctx, words, t_cta)):
            if x:
                lista.append(x)
    return "\n      ".join(css), "\n      ".join(body), "\n      ".join(js)


# ------------------------------------------------------------------ sonido propio (motores/reelkit/sfx.py)
PROPIOS = {"whoosh": [("whoosh_1.wav", .30, .6), ("whoosh_2.wav", .25, .6), ("whoosh_3.wav", .35, .6)],
           "window": ("whoosh_suave.wav", .28, .45), "pop": ("pop.wav", .01, .5), "click": ("click.wav", .003, .7),
           "typing": ("typing.wav", .003, .3), "coin": ("sparkle.wav", .15, .4), "ding": ("ding.wav", .01, .6),
           "sparkle": ("sparkle.wav", .15, .4), "impact": ("impact.wav", .02, .7), "riser": ("riser.wav", 1.18, .45),
           "glitch": ("glitch.wav", .02, .4)}


def audio_propio(E, ctx, add):
    A = E["audio"]
    n = {}
    for kind, t, kw in filtrar_efectos_cortes(sorted(ctx.sfx_events, key=lambda e: e[1]), E["montaje"]["efectos_cortes"]):
        k = n[kind] = n.get(kind, -1) + 1
        if kind in ("cut", "trans"):
            if t < 0.05 and kind == "cut":
                continue
            if kw.get("glitch"):
                f, p, v = PROPIOS["glitch"]
            elif A["whoosh"]:
                f, p, v = PROPIOS["whoosh"][k % 3]
            else:
                continue
            add(f"{kind}-{k}", f, t + 0.04, p, v, 1.0)
        elif kind == "window":
            if A["whoosh"]:
                f, p, v = PROPIOS["window"]; add(f"win-{k}", f, t + 0.03, p, v, 0.8)
        elif kind in ("row", "ladder"):
            f, p, v = PROPIOS["pop"]; add(f"{kind}-{k}", f, t, p, v, 0.2)
        elif kind == "tick":
            f, p, v = PROPIOS["typing"]; add(f"tick-{k}", f, t, p, v, min(0.5, kw.get("dur", 0.5)))
        elif kind == "reveal":
            f, p, v = PROPIOS["sparkle"]; add(f"rev-{k}", f, t, p, v, 0.7)
        elif kind == "hlpop":
            if A["pop"]:
                f, p, v = PROPIOS["pop"]; add(f"hl-{k}", f, t, p, v * 0.7, 0.15)
        elif kind == "sting":  # A4: el cierre sting suena siempre (el golpe propio o, si está quitado, el ding)
            f, p, v = PROPIOS["impact" if A["impact"] else "ding"]; add(f"sting-{k}", f, t, p, v, 1.0)
        elif kind == "impact":
            if A["impact"]:
                f, p, v = PROPIOS["impact"]; add(f"imp-{k}", f, t, p, v, 1.0)
        elif kind in PROPIOS:
            f, p, v = PROPIOS[kind]
            add(f"{kind}-{k}", f, t, p, v, {"ding": 1.4, "riser": 1.25}.get(kind, 0.5))
    for i, t in enumerate(sorted(ctx.clicks)):
        f, p, v = PROPIOS["click"]; add(f"click-{i}", f, t, p, v, 0.06)


# ------------------------------------------------------------------ cierre en texto (cta.style "texto")
def cta_texto(E, ctx, C, box, typ, dm, top=700, sting=False):
    """Cierre sin caja blanca ni flecha: «Comenta» pequeño y blanco, la palabra grande en el acento y el texto del DM debajo,
    con la letra y la sombra del subtítulo copiado. Los textos los escribe la persona: van escapados.
    `sting` (A4, cta.style "sting"): la palabra entra como logo-sting y se queda quieta."""
    familia = familia_titular(E)
    peso = E["caption"]["weight"] if E["caption"] else 900
    anillo = '<i id="cta-ring" aria-hidden="true"></i>' if sting else ""
    body = (f'<div id="cta-txt" style="position:absolute;left:60px;top:{top}px;width:960px;text-align:center;opacity:0">'
            f'<div id="cta-l">{html.escape(str(C.get("label", "Comenta")))}</div>'
            f'<div id="cta-k">{anillo}{html.escape(str(C["keyword"]))}</div>'
            f'<div id="cta-d">{html.escape(str(C.get("dm_text", "y te mando el link por DM")))}</div></div>')
    css = (f"\n  #cta-txt div {{ font-family:{familia}; font-weight:{peso}; line-height:1.0; {_sombra_y_trazo(E)} }}"
           f"\n  #cta-l {{ color:#fff; font-size:56px; }}"
           f"\n  #cta-k {{ color:{ctx.BLUE}; font-size:150px; margin:6px 0 14px; }}"
           f"\n  #cta-d {{ color:#fff; font-size:46px; }}")
    if sting:
        return body + '<div id="cta-flash" aria-hidden="true"></div>', pieza("sting") + _js_sting(box, typ, dm), css + (
            f"\n  #cta-k {{ position:relative; }}"
            f"\n  #cta-ring {{ position:absolute; left:50%; top:50%; width:420px; height:420px; margin:-210px 0 0 -210px; "
            f"border:9px solid {ctx.BLUE}; border-radius:50%; opacity:0; }}"
            f"\n  #cta-flash {{ position:absolute; inset:0; z-index:30; background:#fff; opacity:0; }}")
    js = (f'tl.fromTo("#cta-txt",{{opacity:0,y:40}},{{opacity:1,y:0,duration:.3,ease:"power3.out"}},{box:.3f});'
          f'tl.fromTo("#cta-k",{{scale:.4}},{{scale:1,duration:.32,ease:"back.out(2.4)"}},{typ:.3f});'
          f'tl.fromTo("#cta-d",{{opacity:0}},{{opacity:1,duration:.2}},{dm:.3f});'
          f'tl.to("#cta-k",{{scale:1.08,duration:.18,yoyo:true,repeat:3,ease:"sine.inOut"}},{dm + 0.3:.3f});')
    return body, js, css


def golpe_sting(typ):
    """Segundo (de la escena del cierre) en que la palabra de logo-sting aterriza: anillo, fotograma blanco y sonido."""
    return typ + 0.55


def _js_sting(box, typ, dm):
    """logo-sting: la palabra cae de 1,15 a 1 (0,55 s, expo.out); al aterrizar, un anillo del acento se abre (0,4 s) y un
    solo fotograma blanco; luego, quieta hasta el final."""
    g = golpe_sting(typ)
    return (f'tl.fromTo("#cta-txt",{{opacity:0}},{{opacity:1,duration:.2,ease:"power2.out"}},{box:.3f});'
            f'tl.set("#cta-k",{{opacity:0}},0);tl.set("#cta-k",{{opacity:1}},{typ:.3f});'
            f'tl.fromTo("#cta-k",{{scale:1.15}},{{scale:1,duration:.55,ease:"expo.out"}},{typ:.3f});'
            f'tl.set("#cta-ring",{{scale:.34,opacity:.92}},{g:.3f});'
            f'tl.to("#cta-ring",{{scale:2.4,opacity:0,duration:.4,ease:"power3.out"}},{g:.3f});'
            f'tl.set("#cta-flash",{{opacity:1}},{g:.3f});tl.set("#cta-flash",{{opacity:0}},{g + 1 / 30:.3f});'
            f'tl.fromTo("#cta-d",{{opacity:0}},{{opacity:1,duration:.2}},{max(dm, g):.3f});')


# ------------------------------------------------------------------ réplica idéntica (22-dic): P1, P3 y P5
# docs/superpowers/specs/2026-12-22-replica-identica-design.md. Espejo de ROTULO, MARCO, FORMATOS y VOCES de
# app/src/lib/replica.ts: mismas listas y rangos. Aquí, lo mal escrito o fuera de rango vale lo de serie (como si no
# estuviera); un `rotulo` que no es objeto, un `marco` que no es de franjas o un `formato` desconocido, no existen.
TEXTOS_ROTULO = ("gancho", "primera_frase")
HASTAS_ROTULO = ("final", "cierre")
FONDOS_ROTULO = ("ninguno", "caja", "franja")
SOMBRAS_ROTULO = {"ninguna": "none", "suave": SOMBRAS["soft"], "dura": SOMBRAS["hard"]}
ROTULO_DE_SERIE = {"texto": "gancho", "desde_s": 0, "hasta": "final", "y": 300, "size": 64, "lineas": 2,
                   "color": "#FFFFFF", "fondo": "ninguno", "sombra": "suave", "upper": False, "italic": False,
                   "salida_s": 0}
# clave: (mínimo, máximo, entero)
RANGOS_ROTULO = {"desde_s": (0, 30, False), "y": (120, 1650, True), "size": (24, 120, True), "lineas": (1, 4, True),
                 "salida_s": (0, 2, False)}  # P8: desde 24 px
MAX_PROPIO = 80
ENCOGER_HASTA = 36  # sitio_del_rotulo no encoge un rótulo por debajo de esto (el de antes de P8)
HASTA_S = (0.5, 60)
FORMATOS = ("texto_musica",)
VOCES = ("silenciar", "mantener")
VOLUMEN_VOZ_MANTENIDA = 0.3
ALTO_MARCO = (0.4, 0.9)
MARCO_DE_SERIE = {"tipo": "franjas", "alto": 0.5625, "color": "#000000"}  # 0,5625 = vídeo 1:1 en 1080×1920
MARGEN_ARRIBA = 120  # la barra de arriba de Instagram: el rótulo no sube de aquí


def _bien(v, lo, hi, entero):
    if not _es_num(v, lo, hi) or (entero and v != int(v)):
        return None
    return int(v) if entero else v


def _rotulo(r):
    out = dict(ROTULO_DE_SERIE)
    out["texto"] = _uno(r.get("texto"), TEXTOS_ROTULO, out["texto"])
    out["fondo"] = _uno(r.get("fondo"), FONDOS_ROTULO, out["fondo"])
    out["sombra"] = _uno(r.get("sombra"), tuple(SOMBRAS_ROTULO), out["sombra"])
    out["color"] = _hex(r.get("color")) or out["color"]
    for k in ("upper", "italic"):
        out[k] = _si(r.get(k), out[k])
    for k, (lo, hi, entero) in RANGOS_ROTULO.items():
        v = _bien(r.get(k), lo, hi, entero)
        out[k] = out[k] if v is None else v
    h = r.get("hasta")
    out["hasta"] = h if h in HASTAS_ROTULO else h if _es_num(h, *HASTA_S) else out["hasta"]
    out.update(_texto_p8(r, None))  # P8
    p = r.get("propio")  # 22-dic: el título que escribe la persona en el chat (nunca un estilo copiado); lo escapa rotulo_index
    if isinstance(p, str) and p.strip() and len(p) <= MAX_PROPIO and p.isprintable():
        out["propio"] = p.strip()
    return out


def leer_replica_identica(spec):
    """rotulo (P1), marco (P3), formato y audio.voz (P5), saneados. {} si el spec no trae ninguna."""
    out = {}
    if isinstance(spec.get("rotulo"), dict):
        out["rotulo"] = _rotulo(spec["rotulo"])
    m = spec.get("marco")
    if isinstance(m, dict) and m.get("tipo") == "franjas":
        out["marco"] = {"tipo": "franjas", "alto": _bien(m.get("alto"), *ALTO_MARCO, False) or MARCO_DE_SERIE["alto"],
                        "color": _hex(m.get("color")) or MARCO_DE_SERIE["color"]}
    if spec.get("formato") in FORMATOS:
        out["formato"] = spec["formato"]
        out["voz"] = _uno(_dic(spec.get("audio")).get("voz"), VOCES, "silenciar")
        out.setdefault("rotulo", dict(ROTULO_DE_SERIE))  # rótulo obligatorio: el gancho hasta el final
    return out


# Las mismas reglas que frasesDe y ganchoDeFrases de app/src/lib/versiones-opciones.ts (el gancho de la versión sin
# título): así el rótulo «gancho» dice lo mismo que la versión pintaría encima.
PAUSA_FRASE_S = 0.7
FIN_DE_FRASE = re.compile(r"[.?!…][\"»”)]*$")
MAX_GANCHO = 120
PALABRAS_MINIMAS_GANCHO = 4


def frases(words):
    out, actual = [], []
    for i, w in enumerate(words):
        if not w[0].strip():
            continue
        actual.append(w[0].strip())
        sig = words[i + 1] if i + 1 < len(words) else None
        if FIN_DE_FRASE.search(w[0].strip()) or not sig or sig[1] - w[2] >= PAUSA_FRASE_S:
            out.append(" ".join(actual))
            actual = []
    return out + ([" ".join(actual)] if actual else [])


def texto_del_rotulo(R, words):
    """Texto del rótulo con la voz del clip (nunca el del reel original); «» sin palabras. Sin escapar.
    Con `propio`, el que escribió la persona."""
    if R.get("propio"):
        return R["propio"]
    fs = frases(words)
    if not fs:
        return ""
    if R["texto"] == "primera_frase":
        texto = fs[0]
    else:
        texto = ""
        for f in fs:
            texto = f"{texto} {f}".strip()
            if len(texto.split()) >= PALABRAS_MINIMAS_GANCHO:
                break
    if len(texto) <= MAX_GANCHO:
        return texto
    corto = ""
    for w in texto.split():
        if len(f"{corto} {w}".strip()) > MAX_GANCHO - 1:
            break
        corto = f"{corto} {w}".strip()
    return f"{corto or texto[:MAX_GANCHO - 1]}…"


def banda(E, ctx):
    """P3: (arriba, abajo) en px de la banda del vídeo, centrada; None sin marco o con escenas (el marco es de los
    estilos copiados, que van sin escenas)."""
    M = E.get("marco")
    if not M or not getattr(ctx, "solo", False):
        return None
    alto = round(M["alto"] * 1920)
    arriba = (1920 - alto) // 2
    return arriba, arriba + alto


def franjas(E):  # B3: z-index 9, encima del B-roll (8) y debajo de subtítulos y gráficos (18+)
    a, b = (1920 - round(E["marco"]["alto"] * 1920)) // 2, (1920 + round(E["marco"]["alto"] * 1920)) // 2
    pie = f'z-index:9;pointer-events:none;background:{E["marco"]["color"]}"></div>'
    return [f'<div id="franja-a" data-layout-ignore aria-hidden="true" style="position:absolute;left:0;top:0;width:1080px;'
            f'height:{a}px;{pie}',
            f'<div id="franja-b" data-layout-ignore aria-hidden="true" style="position:absolute;left:0;top:{b}px;'
            f'width:1080px;height:{1920 - b}px;{pie}']


def alto_rotulo(R):
    return R["size"] * 1.15 * R["lineas"] + (24 if R["fondo"] != "ninguno" else 0)


def zona_subtitulos(E, ctx):
    """(arriba, abajo) en px de donde salen los subtítulos (antes del cierre); None si no hay."""
    if E.get("sin_subtitulos"):
        return None
    c = E["caption"] or {"size": 86, "lines": 1}
    alto = alto_subtitulo(c["size"], c["lines"])
    b = banda(E, ctx)
    if css_subtitulos_en_franja(E, ctx):
        arriba = b[1] + 24
    elif E["caption"]:
        arriba = E["caption"]["y"]
    elif getattr(ctx, "solo", False):  # .cap.full de serie: anclado por abajo a la zona segura
        arriba = ZONA_SEGURA - alto_subtitulo(86)
    else:
        arriba = 1012
    return arriba, arriba + alto


ALTO_AVISO = 64  # #teaser span: un renglón de 32 px con su relleno y su borde


def sitio_del_aviso(E, ctx, top):
    """22-dic: el aviso del cierre (#teaser), encima de los subtítulos si los pisa (el check para el render)."""
    zona = zona_subtitulos(E, ctx) if getattr(ctx, "solo", False) else None
    if zona and top < zona[1] and top + ALTO_AVISO > zona[0]:
        return int(max(MARGEN_ARRIBA, zona[0] - 20 - ALTO_AVISO))
    return top


def sitio_del_rotulo(E, ctx, R):
    """(R, top): con marco, en la franja de arriba si cabe; si pisa los subtítulos, sube por encima de ellos y, si arriba
    no cabe, con menos líneas y luego más pequeño (el check no lo ve: el rótulo lleva data-layout-ignore)."""
    R = dict(R)
    zona = zona_subtitulos(E, ctx)
    b = banda(E, ctx)
    while True:
        alto = alto_rotulo(R)
        top = min(R["y"], ZONA_SEGURA - alto)
        if b and MARGEN_ARRIBA + alto + 20 <= b[0]:
            top = MARGEN_ARRIBA + (b[0] - MARGEN_ARRIBA - alto) / 2
        if zona and top < zona[1] + 20 and top + alto + 20 > zona[0]:
            top = zona[0] - 20 - alto
        if top >= MARGEN_ARRIBA or (R["lineas"] == 1 and R["size"] <= ENCOGER_HASTA):
            return R, int(max(top, MARGEN_ARRIBA))
        if R["lineas"] > 1:
            R["lineas"] -= 1
        else:
            R["size"] = max(ENCOGER_HASTA, R["size"] - 8)


def rotulo_index(E, ctx, words, t_cta):
    """(css, html, js) del rótulo: texto quieto y opaco desde `desde_s` hasta el final, el cierre o `hasta` s; con
    salida_s, se desvanece al acabar. Con marco, en la franja de arriba si cabe."""
    R = E["rotulo"]
    # «final» con cierre en pantalla acaba donde entra el cierre: encima de él se pisaban (content_overlap, el render no sale).
    # Sin cierre (cta.activo false, P6) llega al final.
    texto = html.escape(texto_del_rotulo(R, words))
    if not texto.strip():
        return "", "", ""  # sin palabras no hay rótulo (un #rotulo-t vacío contaba como gancho)
    con_cierre = _si(_dic(_dic(getattr(ctx, "spec", None)).get("cta")).get("activo"), True)
    final = t_cta if con_cierre else ctx.DUR
    fin = final if R["hasta"] == "final" else t_cta if R["hasta"] == "cierre" else min(R["hasta"], t_cta)
    a = min(R["desde_s"], max(0.0, fin - 0.5))
    R, top = sitio_del_rotulo(E, ctx, R)
    claro = es_claro(R["color"])
    fondo = "rgba(0,0,0,.6)" if claro else "rgba(255,255,255,.88)"
    color = R["color"]
    if R.get("fondo_color") and R["fondo"] != "ninguno":  # P8: la caja del color del reel; con la marca, su acento
        fondo = ctx.BLUE if con_marca(getattr(ctx, "spec", None)) else R["fondo_color"]
        color = ctx.ON if fondo == ctx.BLUE else color
    css = (f"#rotulo-t {{ display:-webkit-inline-box; -webkit-box-orient:vertical; -webkit-line-clamp:{R['lineas']}; "
           f"overflow:hidden; max-width:960px; font-family:{familia_titular(E)}; font-weight:900; font-size:{R['size']}px; "
           f"line-height:1.15; letter-spacing:-.01em; color:{color}; text-shadow:{SOMBRAS_ROTULO[R['sombra']]};"
           + contorno_css(R)
           + (" text-transform:uppercase;" if R["upper"] else "") + (" font-style:italic;" if R["italic"] else "")
           + (f" background:{fondo}; border-radius:18px; padding:12px 28px;" if R["fondo"] == "caja" else "") + " }")
    caja = (f"left:0;width:1080px;padding:12px 60px;background:{fondo};" if R["fondo"] == "franja"
            else "left:60px;width:960px;")
    # data-layout-ignore como #hook: el comprobador no ve la sombra y, quieto sobre un vídeo claro, el blanco «falla»
    # el contraste en todas sus muestras (error que para el render).
    body = (f'<div id="rotulo" class="clip" data-start="{a:.3f}" data-duration="{fin - a:.3f}" data-track-index="6" '
            f'data-layout-ignore style="position:absolute;top:{top}px;{caja}text-align:center;z-index:21"><div id="rotulo-t">{texto}</div></div>')
    js = ""
    # Con bucle, un rótulo que se ve en t=0 y llega al final no se desvanece: la vuelta saltaba a él (resto P1).
    vuelta = bucle(ctx) and a < 0.05 and fin >= ctx.DUR - 0.05
    if R["salida_s"] and fin - a > R["salida_s"] and not vuelta:
        js = f'tl.to("#rotulo-t",{{opacity:0,duration:{R["salida_s"]:.3f},ease:"power2.in"}},{fin - R["salida_s"]:.3f});'
    return css, body, js


def contorno_css(d):
    """P8: contorno del texto (rotulo/hook) en px y color (negro si no se dice); «» sin contorno."""
    if not d.get("contorno"):
        return ""
    return f" -webkit-text-stroke:{d['contorno']}px {d.get('contorno_color', '#000000')}; paint-order:stroke fill;"


def bucle(ctx):
    return _dic(getattr(ctx, "spec", None)).get("loop", True) is not False


def voz_del_video(E, hay_musica):
    """P5: atributos de sonido de #talk. Sin pista no se calla la voz (saldría un reel mudo)."""
    if E.get("formato") != "texto_musica" or not hay_musica:
        return 'data-has-audio="true" data-volume="1"'
    return "muted" if E["voz"] == "silenciar" else f'data-has-audio="true" data-volume="{VOLUMEN_VOZ_MANTENIDA}"'


def css_subtitulos_en_franja(E, ctx):
    """P3: los subtítulos, en la franja de abajo si caben por encima de la zona segura; si no, donde siempre («»)."""
    b = banda(E, ctx)
    c = E["caption"] or {"size": 86, "lines": 1}
    if not b or b[1] + 24 + alto_subtitulo(c["size"], c["lines"]) > ZONA_SEGURA:
        return ""
    return f"\n  .cap, .cap.solo, .cap.full {{ {abajo(b[1] + 24, c['size'], c['lines'])} }}"
