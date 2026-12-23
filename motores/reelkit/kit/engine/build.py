"""ReelKit build: spec.json -> HyperFrames project (index.html + compositions/*.html)."""
import html, json, os, re, sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from core import Ctx, W, H, scene_html, pop, shake, html_limitado, logo_cierre, luminancia, cara_en_pantalla, desplazar, en_lo_alejado
from layers import LAYERS, CARD_TYPES, cursor_path
import bg as bgmod
import estilo  # PARCHE Maestria Clips: vocabulario de réplica (2026-12-14)
import graficos  # PARCHE Maestria Clips: gráficos animados de HyperFrames (2026-12-14)
import broll  # PARCHE Maestria Clips: B-roll a pantalla completa (2026-12-14)
import sonido  # PARCHE Maestria Clips: Fase 7 · R3, sonidos del spec y cortes al pulso (2026-12-20)

# GSAP en línea desde el archivo del repo (motores/comun/vendor): el render no abre red (regla 2).
GSAP_JS = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "..", "comun", "vendor", "gsap.min.js"), encoding="utf-8").read()

ENTER = 'tl.fromTo("#{lid} .card",{{y:70,scale:.92,opacity:0}},{{y:0,scale:1,opacity:1,duration:.3,ease:"power3.out"}},{t:.3f});'


# ------------------------------------------------------------------ words + caption groups
def load_words(ctx):
    raw = json.load(open(ctx.path(ctx.spec.get("transcript", "transcript.json"))))
    items = []
    if isinstance(raw, dict) and "transcription" in raw:  # whisper.cpp -ojf
        for s in raw["transcription"]:
            t = s["text"].strip()
            if t:
                items.append([t, s["offsets"]["from"] / 1000, s["offsets"]["to"] / 1000])
    else:  # hyperframes transcribe / generic [{text|word, start, end}]
        seq = raw.get("words", raw.get("segments", raw)) if isinstance(raw, dict) else raw
        for s in seq:
            t = (s.get("text") or s.get("word") or "").strip()
            if t:
                items.append([t, float(s["start"]), float(s["end"])])
    cap = ctx.spec.get("captions", {})
    for i, (word, a) in enumerate(cap.get("force_times", {}).items()):
        for w in items:
            if w[0] == word and abs(w[1] - a[0]) < 1.0:
                w[1], w[2] = a
                break
    fix = cap.get("fix", {})
    for i, w in enumerate(items):
        w[0] = fix.get(w[0], w[0])
        for a, b in cap.get("replace", []):
            w[0] = w[0].replace(a, b)
    for prev, word, new in cap.get("fix_after", []):  # e.g. ["Kimi", "3", "K3"]
        for i in range(1, len(items)):
            if items[i - 1][0] == prev and items[i][0] == word:
                items[i][0] = new
    out = []
    for w in items:
        a, b = ctx.m(w[1]), ctx.m(w[2])
        out.append([w[0], a, b if b > a else a + 0.08])
    return out


def clean(t):
    return t.strip(",.;:¿?¡!")


def group_words(ctx, words):
    cap = ctx.spec.get("captions", {})
    maxw = cap.get("max_words", 3)
    func = set(cap.get("function_words", ["de", "en", "a", "y", "o", "con", "por", "que", "el", "la", "lo", "tu", "para", "sin", "su", "te"]))
    join_next = set(cap.get("join_next", []))      # never break before these words
    no_break_after = set(cap.get("no_break_after", []))
    break_before = set(cap.get("break_before", []))
    groups, cur = [], []
    for i, w in enumerate(words):
        nxt = words[i + 1] if i + 1 < len(words) else None
        cur.append(w)
        if nxt and clean(nxt[0]) in break_before and len(cur) >= 2:
            groups.append(cur); cur = []; continue
        brk = len(cur) >= maxw or w[0][-1] in ",." or nxt is None or nxt[1] - w[2] >= 0.14
        if nxt and (clean(w[0]) in no_break_after or clean(nxt[0]) in join_next):
            brk = False
        if brk and len(cur) == maxw and maxw > 1 and nxt and w[0].lower() in func:  # PARCHE (22-dic): con 1, nunca un grupo vacío
            groups.append(cur[:-1]); cur = [cur[-1]]
        elif brk:
            groups.append(cur); cur = []
    if cur:
        groups.append(cur)
    return groups


def caption_scene(ctx, groups, t_cta):
    cap = ctx.spec.get("captions", {})
    HL, GR = set(cap.get("highlight", [])), set(w.lower() for w in cap.get("green", []))
    E = estilo.leer(ctx.spec)  # PARCHE Maestria Clips: aspecto y entrada del subtítulo (None = como siempre)
    anim = estilo.anim_subtitulo(E)
    activa = estilo.activa(E, ctx.spec)  # PARCHE Maestria Clips (18-dic): palabra activa en el acento de la marca
    groups = estilo.partir_largos(E, groups, t_cta, HL)  # PARCHE (20-dic): con lines:1, nunca dos renglones
    # PARCHE (22-dic): un grupo que cruza el cierre se parte ahí; si no, seguía en pantalla sobre «PALABRA» (content_overlap).
    groups = [p for g in groups for p in ([w for w in g if w[1] < t_cta], [w for w in g if w[1] >= t_cta]) if p]
    items, js = [], []
    if estilo.pieza(anim):  # PARCHE T7d: barrido o golpe, de hyperframes-registry
        js.append(estilo.pieza(anim))
    # PARCHE Maestria Clips: las palabras que Whisper oye antes del primer tramo de voz caen todas en el segundo 0 al
    # cortar los silencios. Con el mínimo de 0,1 s, un grupo acababa antes de empezar (data-duration negativa) y se
    # quedaba en pantalla. Los inicios van al menos 0,1 s tras el anterior: duraciones > 0, sin encimarse. M5 (21-dic): con
    # 0,3 s, una palabra por pantalla y habla rápida, el retraso se sumaba (3 s a los 9 s); ahora el anterior se acorta.
    starts = []
    adelanto = estilo.leer_montaje(ctx.spec)["adelanto_s"]  # PARCHE Maestria Clips (D4, 20-dic): 40 ms si no se dice
    for g in groups:
        starts.append(max(0.1, g[0][1] - adelanto, starts[-1] + 0.1 if starts else 0.1))
    fin_gancho = estilo.fin_del_gancho(E, [w for g in groups for w in g], t_cta)  # PARCHE: el gancho tapa estos
    for gi, g in enumerate(groups):
        start = starts[gi]
        if start >= ctx.DUR - 0.05:  # PARCHE M5: nunca un subtítulo que empieza al final (duración ≤ 0)
            continue
        if fin_gancho is not None and start < fin_gancho - 0.05:
            continue
        if any(a - 0.05 <= start < b - 0.05 for a, b in getattr(ctx, "sin_subtitulo", [])):
            continue  # PARCHE: una nota, lista o golpe dice la frase en ese momento
        nxt = starts[gi + 1] if gi + 1 < len(groups) else ctx.DUR
        end = min(nxt, max(g[-1][2] + 0.4, start + 0.3), ctx.DUR)
        for a_, _b in getattr(ctx, "sin_subtitulo", []):  # PARCHE: se corta al entrar una nota, lista o golpe
            if start < a_ < end:
                end = a_
        cta = start >= t_cta - 0.05
        if not cta:
            end = min(end, t_cta)  # PARCHE (22-dic): lo de antes del cierre nunca sigue tras él
        solo = getattr(ctx, "solo", False) and not cta
        full = any(a - 0.05 <= start and end <= b + 0.12 for a, b in ctx.fulls) or solo
        spans = []
        # Color de la palabra cuando deja de estar activa: el que le da el CSS de abajo a este grupo.
        base = "#fff" if cta else (estilo.color_texto(E, ctx, propio=False) if E["caption"] else "#fff" if solo else ctx.INK)
        acento = estilo.acento_subtitulo(E, ctx)  # PARCHE R4 (20-dic): resaltado_color del estilo o el acento de la marca
        inicios = [max(start, w[1]) for w in g]
        # K2: el acento como color de letra solo si contrasta ≥ 3:1 con lo que hay detrás: el #ECECEA de las escenas (también
        # bajo una ventana a pantalla completa, .full con escenas), o el vídeo (cierre y sin escenas; oscuro bajo texto
        # blanco con sombra). Texto oscuro sobre el vídeo no tiene fondo fiable: caja del acento.
        fondo = "#ECECEA" if not (cta or solo) else "#000000" if base == "#fff" else None
        base = E.get("color_propio") or base  # tras elegir el fondo: el color propio no cambia cómo se enciende la activa
        la, lb = sorted((luminancia(acento), luminancia(fondo or acento)))
        if fondo and (lb + 0.05) / (la + 0.05) >= 3:
            encender, apagar = f'color:"{acento}"', f'color:"{base}"'
        else:
            on = ctx.ON if acento == ctx.BLUE else estilo.texto_sobre(acento)
            encender = f'color:"{on}",backgroundColor:"{acento}",borderRadius:"10px"'
            apagar = f'color:"{base}",backgroundColor:"transparent"'
        for wi, w in enumerate(g):
            word = clean(w[0])
            cls = "w" + (" hl" if word in HL else "") + (" g" if word.lower() in GR else "")
            wid = f"w{gi}-{wi}"
            spans.append(f'<span class="{cls}" id="{wid}">{html.escape(word)}</span>')
            ws = max(start, w[1])
            if anim not in (None, "pop"):
                hasta = inicios[wi + 1] if wi + 1 < len(g) else end  # PARCHE R6: cuándo deja de decirse
                js.append(estilo.js_palabra(anim, wid, ws, wi == 0, gi + wi, hasta, len(word),
                                            (E["caption"] or {}).get("fundido_s", 0.2),
                                            E.get("color_propio") or "#1C1E1D"))
            elif wi > 0:
                js.append(f'tl.fromTo("#{wid}",{{opacity:0,y:14}},{{opacity:1,y:0,duration:.08,ease:"power2.out"}},{ws:.3f});')
            if "hl" in cls and anim not in estilo.CON_ESCALA:  # PARCHE T7d/R6: golpe, crece y rebote ya llevan su escala
                js.append(f'tl.fromTo("#{wid}",{{scale:.7}},{{scale:1,duration:.18,ease:"back.out(3)"}},{ws:.3f});')
            # la resaltada ya va en el acento; las demás se encienden al decirse y se apagan con la siguiente. K6: de varias
            # con el mismo inicio solo se enciende la última (si no, ninguna se apagaba).
            elif activa and not (wi + 1 < len(g) and inicios[wi + 1] <= ws):
                js.append(f'tl.set("#{wid}",{{{encender}}},{ws:.3f});')
                if wi + 1 < len(g):
                    js.append(f'tl.set("#{wid}",{{{apagar}}},{inicios[wi + 1]:.3f});')
        gid = f"cap-{gi}"
        items.append(f'<div id="{gid}" class="clip cap{" cta" if cta else ""}{" full" if full else ""}{" solo" if solo else ""}" data-start="{start:.3f}" '
                     f'data-duration="{end - start:.3f}" data-track-index="1"><div class="in">{estilo.juntar_palabras(E, spans)}</div></div>')
        if anim not in (None, "pop"):
            js.append(estilo.js_grupo(anim, gid, start))
        else:
            js.append(f'tl.fromTo("#{gid} .in",{{scale:.8,opacity:0}},{{scale:1,opacity:1,duration:.09,ease:"back.out(2)"}},{start:.3f});')
        js.append(f'tl.set("#{gid} .in",{{opacity:0}},{end - 0.001:.3f});')
    nl = "\n    "
    return f"""<template>
  <style>
  #root {{ position:absolute; inset:0; }}
  .cap {{ position:absolute; left:0; top:1012px; width:{W}px; text-align:center; overflow:visible; }}
  .cap .in {{ display:inline-block; font-family:Inter, sans-serif; font-weight:900; font-size:86px; letter-spacing:-.02em;
             color:{ctx.INK}; line-height:1.1; padding:0 40px; }}
  .cap .w {{ display:inline-block; }}
  .cap .hl {{ background:{ctx.BLUE}; color:{ctx.ON}; border-radius:12px; padding:0 14px 6px; }}
  .cap .hl.g {{ background:{ctx.GREEN}; color:{ctx.ON_G}; }}
  .cap.cta {{ {estilo.abajo(1170, 96)} }}
  .cap.full {{ {estilo.abajo(estilo.ZONA_SEGURA - estilo.alto_subtitulo(86), 86)} }}
  .cap.cta .in {{ color:#fff; font-size:96px; text-shadow:0 4px 0 #000, 0 0 24px rgba(0,0,0,.75); }}
  .cap.cta .hl {{ text-shadow:none; }}
  .cap.solo .in {{ color:#fff; text-shadow:0 4px 0 #000, 0 0 24px rgba(0,0,0,.75); }}
  .cap.solo .hl {{ text-shadow:none; }}{estilo.css_subtitulos(E, ctx)}{estilo.css_subtitulos_en_franja(E, ctx)}{estilo.css_identica(E)}{estilo.css_propios(E, ctx)}
  </style>
  <div id="root" data-composition-id="captions" data-width="{W}" data-height="{H}">
    {nl.join(items)}
  </div>
  <script>
    const tl = gsap.timeline({{ paused: true }});
    {nl.join(js)}
    window.__timelines["captions"] = tl;
  </script>
</template>
"""


# ------------------------------------------------------------------ scenes
def build_scene(ctx, sc):
    st, en = ctx.m(sc["start"]), ctx.m(sc["end"])
    body, js, css = [], [], ""
    layers = sc["layers"]
    for i, L in enumerate(layers):
        L.setdefault("in", sc["start"] if i == 0 else None)
        if L["in"] is None:
            raise SystemExit(f'scene {sc["id"]}: layer {i} needs "in"')
        if L.get("out") is None and i + 1 < len(layers) and not L.get("keep"):
            L["out"] = layers[i + 1]["in"]
    for i, L in enumerate(layers):
        lid = L.get("id") or f'{sc["id"]}-{i}'
        t_in = round(ctx.m(L["in"]) - st, 3)
        h, j, c = LAYERS[L["type"]](ctx, lid, L, st)
        js.append(f'tl.set("#{lid}",{{opacity:1}},{t_in:.3f});')
        if L.get("out") is not None:
            js.append(f'tl.set("#{lid}",{{opacity:0}},{ctx.m(L["out"]) - st:.3f});')
        if L["type"] in CARD_TYPES:
            js.append(ENTER.format(lid=lid, t=t_in))
        if L.get("type") == "window" and L.get("full"):
            ctx.fulls.append((ctx.m(L["in"]), ctx.m(L["out"]) if L.get("out") is not None else en))
        if isinstance(L.get("cursor"), list):
            ch, cj = cursor_path(ctx, f"{lid}-cur", L["cursor"], st)
            h += ch; j += cj
        if i > 0 and not L.get("silent"):
            ctx.sfx("window", st + t_in)
        body.append(f'<div class="layer" id="{lid}">{h}</div>')
        js.append(j)
        css += c
    ctx.sfx("cut", st)
    return st, en - st, scene_html(ctx, sc["id"], "\n    ".join(body), "".join(js), css)


def merge_fulls(fulls):
    out = []
    for a, b in sorted(fulls):
        if out and a <= out[-1][1] + 0.05:
            out[-1] = (out[-1][0], max(out[-1][1], b))
        else:
            out.append((a, b))
    return out


def cta_scene(ctx, C):
    # Parche de Maestria Clips: palabra, etiqueta y texto del DM los escribe la persona; van escapados (seguridad A8).
    st = ctx.m(C["t"])
    loc = lambda t: round(ctx.m(t) - st, 3)
    B = ctx.BLUE
    box, typ, dm = loc(C["box_at"]), loc(C["type_at"]), loc(C["dm_at"])
    E = estilo.leer(ctx.spec)
    titular = estilo.familia_titular(E)
    texto = C.get("style") in ("texto", "sting")  # A4: el sting es el cierre en texto con la entrada de logo-sting
    sting = C.get("style") == "sting"
    # PARCHE Maestria Clips (19-dic): el bloque del cierre (logo + texto o caja) se mueve entero si tapa la cara.
    cara = cara_en_pantalla(ctx.spec)
    dy = desplazar((540, 972) if texto else (150, 520), cara) if cara else 0
    if texto:  # PARCHE Maestria Clips: cierre en texto, con el aspecto del estilo copiado
        body, js, css = estilo.cta_texto(E, ctx, C, box, typ, dm, top=700 + dy, sting=sting)
        lb, lj, lc = logo_cierre(ctx, 540 + dy, box, titular)  # PARCHE Maestria Clips: logo y @usuario encima del texto
        body, js, css = body + lb, js + lj, css + lc
        ctx.sfx("cut", st)
        if sting:  # su propio tipo: «impact» no suena en la ruta por defecto y sfx_eventos lo sustituye
            ctx.sfx("sting", st + estilo.golpe_sting(typ))
        else:
            ctx.sfx("ding", st + typ)
        return st, ctx.DUR - st, scene_html(ctx, "cta", body, js, css)
    body = f"""
    <div id="cta-box" style="position:absolute;left:90px;top:{300 + dy}px;width:900px;height:124px;background:#fff;border-radius:62px;
         box-shadow:0 18px 40px rgba(0,0,0,.28);display:flex;align-items:center;padding:0 36px;font-size:44px;font-weight:900;opacity:0">
      <span style="color:#6B6F76">{html.escape(str(C.get("label", "Comenta:")))}&nbsp;</span>
      <span id="cta-type" style="display:inline-block;white-space:nowrap;clip-path:inset(0 100% 0 0)"><span class="chip">{html.escape(str(C["keyword"]))}</span></span>
      <span style="margin-left:auto;color:{ctx.SOBRE_BLANCO};font-size:48px">➤</span>
    </div>
    <div id="cta-dm" style="position:absolute;left:0;top:{450 + dy}px;width:{W}px;text-align:center;font-size:46px;font-weight:900;color:#fff;opacity:0">
      <span id="dm-pill" data-layout-ignore>➤&nbsp; {html.escape(str(C.get("dm_text", "y te mando el link por DM")))}<i id="dm-shine"></i></span></div>
    <div id="cta-arrow" data-layout-ignore style="position:absolute;left:880px;top:1380px;width:120px;height:120px;opacity:0">
      <svg viewBox="0 0 100 100" width="120" height="120">
        <path d="M20 15 L72 62 M72 62 L72 30 M72 62 L40 62" stroke="#fff" stroke-width="16" stroke-linecap="round" stroke-linejoin="round" fill="none"/>
        <path d="M20 15 L72 62 M72 62 L72 30 M72 62 L40 62" stroke="{B}" stroke-width="8" stroke-linecap="round" stroke-linejoin="round" fill="none"/>
      </svg>
    </div>"""
    js = (f'tl.fromTo("#cta-box",{{y:-140,opacity:0}},{{y:0,opacity:1,duration:.35,ease:"back.out(1.6)"}},{box:.3f});'
          f'tl.fromTo("#cta-type",{{clipPath:"inset(0 100% 0 0)"}},{{clipPath:"inset(0 0% 0 0)",duration:.25,ease:"steps(3)"}},{typ:.3f});'
          f'tl.fromTo("#cta-dm",{{opacity:0}},{{opacity:1,duration:.05}},{dm:.3f});'
          f'tl.fromTo("#dm-pill",{{scale:0,rotation:-6}},{{scale:1,rotation:0,duration:.34,ease:"back.out(2.6)"}},{dm:.3f});'
          f'tl.fromTo("#dm-shine",{{x:-160}},{{x:760,duration:.5,ease:"power2.inOut"}},{dm + 0.3:.3f});'
          f'tl.to("#dm-pill",{{scale:1.07,duration:.18,yoyo:true,repeat:3,ease:"sine.inOut"}},{dm + 0.4:.3f});'
          f'tl.fromTo("#dm-shine",{{x:-160}},{{x:760,duration:.5,ease:"power2.inOut"}},{dm + 1.1:.3f});'
          f'tl.fromTo("#cta-arrow",{{scale:0,opacity:0}},{{scale:1,opacity:1,duration:.25,ease:"back.out(2)"}},{typ:.3f});'
          f'tl.to("#cta-arrow",{{x:16,y:16,duration:.22,yoyo:true,repeat:5,ease:"sine.inOut"}},{typ + 0.3:.3f});')
    css = f"""
  #dm-pill {{ position:relative; display:inline-block; overflow:hidden; background:{B}; color:{ctx.ON}; border-radius:18px;
             padding:10px 28px; box-shadow:0 0 0 4px #fff, 0 12px 30px {ctx.rgba(".55")}; }}
  #dm-shine {{ position:absolute; left:0; top:-20px; width:70px; height:140px; transform:skewX(-20deg);
              background:linear-gradient(90deg, transparent, rgba(255,255,255,.75), transparent); }}"""
    if E["titular"]:  # PARCHE Maestria Clips (18-dic, K5): la letra de la marca (o la del estilo) en el cierre con caja
        css += f"\n  #cta-box, #cta-dm {{ font-family:{titular}; }}"
    lb, lj, lc = logo_cierre(ctx, 150 + dy, box, titular)  # PARCHE Maestria Clips: logo y @usuario encima de la caja
    body, js, css = body + lb, js + lj, css + lc
    ctx.sfx("cut", st)
    ctx.sfx("ding", st + typ)
    return st, ctx.DUR - st, scene_html(ctx, "cta", body, js, css)


# ------------------------------------------------------------------ audio
SFX_FILES = {  # file, peak offset (s), base volume
    "whoosh": [("sfx_001.mp3", .613, .6), ("whoosh_b.mp3", .52, .6), ("sfx_003.mp3", .326, .6), ("whoosh_c.mp3", .388, .6), ("whoosh_d.mp3", .541, .95)],
    "window": ("whoosh_d.mp3", .541, .55), "pop": ("sfx_004.mp3", .034, .5), "click": ("click.mp3", .228, .9),
    "typing": ("sfx_005.mp3", .043, .3), "coin": ("sfx_014.mp3", .04, .55), "ding": ("sfx_010.mp3", .287, .7),
    "sparkle": ("sfx_013.mp3", .725, .4),
}


def build_audio(ctx):
    A = ctx.spec.get("audio", {})
    gain = A.get("sfx_gain", 0.7)
    out = []

    def add(id_, f, hit, peak, vol, dur):
        # PARCHE Maestria Clips: sin la carpeta assets/sfx (no se copia) no se pone ningún audio que no exista.
        if not os.path.exists(ctx.path(f"assets/sfx/{f}")):
            return
        start = max(0.0, hit - peak + 1 / 30)
        dur = min(dur, ctx.DUR - start)
        if dur > 0.05:
            out.append(f'<audio id="{id_}" class="clip" data-start="{start:.3f}" data-duration="{dur:.3f}" data-track-index="10" '
                       f'data-volume="{round(vol * gain, 3)}" src="assets/sfx/{f}"></audio>')
    n = {}
    # PARCHE Fase 7 · R3: con `audio.sfx_eventos`, los cortes, palabras resaltadas, gancho y cierre suenan como dice el spec
    # (biblioteca de assets/sfx); el resto de efectos (gráficos, ventanas) sigue igual. Volumen = la ganancia del evento.
    evs = sonido.eventos(A)
    if evs and gain > 0:
        ctx.sfx_events = [e for e in ctx.sfx_events if e[0] not in sonido.SUSTITUIDOS]
        for i, (f, hit, peak, vol, dur) in enumerate(sonido.colocar(evs, getattr(ctx, "momentos", {}),
                                                                    sonido.leer_biblioteca(ctx.path("assets/sfx")))):
            add(f"ev-{i}", f, hit, peak, vol / gain, dur)  # add() multiplica por sfx_gain
    E = estilo.leer(ctx.spec)  # PARCHE Maestria Clips: efectos propios (motores/reelkit/sfx.py) si el spec los pide
    # PARCHE Maestria Clips (D4, 20-dic): montaje.efectos_cortes decide cuántos cortes suenan (sin él, todos).
    eventos = [] if E["audio"] else estilo.filtrar_efectos_cortes(sorted(ctx.sfx_events, key=lambda e: e[1]),
                                                                  E["montaje"]["efectos_cortes"])
    if E["audio"]:
        estilo.audio_propio(E, ctx, add)
    for kind, t, kw in eventos:
        k = n[kind] = n.get(kind, -1) + 1
        if kind == "cut":
            if t < 0.05:
                continue
            f, p, v = SFX_FILES["whoosh"][k % 5]
            add(f"wh-{k}", f, t + 0.04, p, v, 1.3)
        elif kind == "window":
            f, p, v = SFX_FILES["window"]; add(f"win-{k}", f, t + 0.03, p, v, 1.0)
        elif kind == "row":
            add(f"row-{k}", f"pop_{kw['i'] % 6}.mp3", t, 0.03, 0.35, 0.35)
        elif kind == "ladder":
            add(f"lad-{k}", f"pop_{kw['i'] % 6}.mp3", t, 0.03, 0.6, 0.45)
        elif kind == "tick":
            add(f"tick-{k}", "sfx_005.mp3", t, 0.043, 0.22, round(kw["dur"], 3))
        elif kind == "reveal":
            f, p, v = SFX_FILES["sparkle"]; add(f"rev-sp-{k}", f, t, p, v, 2.2)
            add(f"rev-pop-{k}", "pop_3.mp3", t, 0.03, 0.5, 0.35)
        elif kind == "sting":  # A4: con lo que haya, un impacto de la biblioteca (sfx_eventos) o el ding de siempre
            imp = [s for s in sonido.leer_biblioteca(ctx.path("assets/sfx")) if s["tipo"] == "impact"]
            if imp:
                add(f"sting-{k}", imp[0]["archivo"], t, imp[0]["golpe_s"], 0.7, imp[0]["duracion_s"])
            else:
                f, p, v = SFX_FILES["ding"]; add(f"sting-{k}", f, t, p, v, 1.6)
        elif kind in SFX_FILES:
            f, p, v = SFX_FILES[kind]
            add(f"{kind}-{k}", f, t, p, v, {"ding": 1.6, "coin": 1.2}.get(kind, 0.45))
    for i, t in enumerate([] if E["audio"] else sorted(ctx.clicks)):
        f, p, v = SFX_FILES["click"]; add(f"click-{i}", f, t, p, v, 0.3)
    for i, (t, f, v) in enumerate(A.get("extra", [])):
        add(f"x-{i}", f, ctx.m(t), 0.0, v, 2.0)
    M = ctx.spec.get("music")
    if M and not hay_musica(ctx.spec):
        print(f"AVISO: no encuentro la música {M.get('src')} — el reel sale sin música (copia tu mp3 ahí y vuelve a correr build)")
        M = None
    if M:
        q = lambda d: json.dumps(d, separators=(",", ":")).replace('"', "&quot;")
        bed, intro = M.get("bed", 0.17), M.get("intro", 0.34)
        if E.get("formato") == "texto_musica":  # PARCHE (P5, 22-dic): la música es lo que se oye, no va de fondo
            bed = intro = 0.9 if E["voz"] == "silenciar" else 0.7
        v0 = ctx.m(M.get("voice_start", ctx.SEGS[0][0]))
        pts = [(0, intro), (max(0.05, v0 - 0.12), intro), (v0 + 0.1, bed)]
        rt = getattr(ctx, "reveal_t", None)
        if M.get("dip_before_reveal", True) and rt:
            pts += [(rt - 0.32, bed), (rt - 0.22, 0.03), (rt + 0.02, 0.03), (rt + 0.14, bed * 1.1), (rt + 0.6, bed)]
        # PARCHE Maestria Clips (18-dic, bucle): con loop la música acaba en el fondo y corta en seco, sin hueco mudo al repetir.
        pts += [(ctx.DUR, bed)] if ctx.spec.get("loop", True) is not False else [(ctx.DUR - M.get("fade_out", 1.2), bed), (ctx.DUR, 0.0)]
        pts = sorted(pts)
        lane = {"version": 1, "lanes": [{"target": "volume", "points": [{"t": round(t, 3), "v": round(v, 3)} for t, v in pts]}]}
        fx = {"version": 1, "nodes": [
            {"type": "highpass", "id": "m1", "label": "Room for voice lows", "params": {"frequency": 110}},
            {"type": "peaking", "id": "m2", "label": "Carve voice presence", "params": {"frequency": 2500, "gain": -5, "q": 0.9}},
            {"type": "peaking", "id": "m3", "label": "Carve voice body", "params": {"frequency": 400, "gain": -2.5, "q": 1}}]}
        out.append(f'<audio id="music" class="clip" data-start="0" data-duration="{ctx.DUR:.3f}" data-track-index="9" '
                   f'data-media-start="{M.get("media_start", 0)}" data-volume="1" data-automation="{q(lane)}" '
                   f'data-fx-chain="{q(fx)}" src="{M["src"]}"></audio>')
    return out


def hay_musica(S):
    """La pista de spec.music existe en el proyecto (si no, el reel sale sin música)."""
    M = S.get("music")
    return bool(M) and os.path.exists(M.get("src", ""))


# ------------------------------------------------------------------ root
def cortes_del_material(ctx, S):
    """PARCHE Fase 7 (20-dic): segundos de los cortes que ya trae el vídeo (una muestra ya montada), con el criterio de
    motores/analisis_reel, el mismo que midió spec.ritmo. [] si no hay vídeo o no se puede leer."""
    ruta = ctx.path(S.get("footage", "assets/talk_tight.mp4"))
    if not os.path.exists(ruta):
        return []
    sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", ".."))
    try:
        from analisis_reel import video
        return [c["t"] for c in video.analizar(ruta)[0].cortes]
    except (ImportError, ValueError):
        return []


def build(spec_path):
    ctx = Ctx(spec_path)
    S = ctx.spec
    # PARCHE Maestria Clips: sin escenas no hay nada que poner arriba; la persona va a pantalla completa todo el
    # vídeo (sin caja ni marco) en vez de dejar media pantalla vacía hasta el cierre (R3-11).
    ctx.solo = not S["scenes"]
    scenes = {}
    for sc in S["scenes"]:
        scenes[sc["id"]] = build_scene(ctx, sc)
    ctx.fulls = merge_fulls(ctx.fulls)
    C = S["cta"]
    cierre = estilo.cierre_activo(S)  # PARCHE P6 (22-dic): con cta.activo false no hay cierre y todo sigue hasta el final
    if cierre:
        scenes["cta"] = cta_scene(ctx, C)
    t_cta = ctx.m(C["t"]) if cierre else ctx.DUR
    words = load_words(ctx)
    E = estilo.leer(S)  # PARCHE Maestria Clips: ritmo, transiciones, gancho y efectos (vacío = como siempre)
    groups = estilo.juntar_sueltas(E, group_words(ctx, words))
    if E.get("formato") == "texto_musica" and hay_musica(S):
        E["sin_subtitulos"] = True  # PARCHE (P5, 22-dic): texto y música sin subtítulos; sin pista, la voz y sus subtítulos

    P = S.get("presenter", {})
    FACE = en_lo_alejado(S, *P.get("face", [540, 560]))
    BT = 1140
    tf_split = lambda z: "{x:%.1f,y:%.1f,scale:%.4f" % (540 - .85 * z * FACE[0], 1500 - .85 * z * FACE[1], .85 * z)
    # PARCHE Maestria Clips: el vídeo siempre cubre la pantalla; con la cara lejos del centro el encuadre se quedaba
    # corto y se veía el fondo (visto el 14-dic con un estilo copiado, cara en x 840).
    _dentro = lambda v, z, lado: min(0.0, max(lado - z * lado, v))
    tf_full = lambda z: "{x:%.1f,y:%.1f,scale:%.4f" % (_dentro(540 - z * FACE[0], z, W), _dentro(560 - z * FACE[1], z, H), z)
    banda = estilo.banda(E, ctx)  # PARCHE Maestria Clips (P3, 22-dic): vídeo en una banda centrada entre franjas
    if banda:  # la cara al centro de la banda y el vídeo siempre tapando la banda entera
        tf_full = lambda z: "{x:%.1f,y:%.1f,scale:%.4f" % (_dentro(540 - z * FACE[0], z, W),
                                                          min(banda[0], max(banda[1] - z * H, 960 - z * FACE[1])), z)
    if ctx.solo:
        tf_split = tf_full
    cuts = P.get("cuts")
    if not cuts and E["auto"]:  # PARCHE Maestria Clips: ritmo copiado del Reel (cada N grupos, zoom Z y vuelta a 1.0)
        cuts = [[sc["start"], 1.0] for sc in S["scenes"]]
        inv = {round(ctx.m(c[0]), 2) for c in cuts}
        dentro = False
        plano = (estilo.ritmo(S) or {}).get("plano_medio_s")
        acelera = (estilo.ritmo(S) or {}).get("acelera_final")
        zoom_cada = (estilo.ritmo(S) or {}).get("zoom_cada_s")  # un zoom cada zoom_cada_s, vuelta a medio camino
        ultimo_zoom = 0.0
        material = cortes_del_material(ctx, S) if plano else []
        cambios = sorted([0.0, *(ctx.m(c[0]) for c in cuts), *material])
        for gi, g in enumerate(groups):
            t = g[0][1]
            if gi == 0 or round(t, 2) in inv or t >= t_cta:
                continue
            if plano:  # PARCHE Fase 7 (20-dic): un cambio cuando el plano (del vídeo o propio) ya dura plano_medio_s
                antes = max(c for c in cambios if c <= t)
                despues = min([c for c in material if c > t] + [t_cta])
                p_t = plano  # PARCHE P7 (22-dic): ritmo.acelera_final acorta el plano en el último tercio (mínimo 0,4 s)
                if acelera and t >= t_cta * 2 / 3:
                    p_t = min(plano, max(0.4, plano * (1 - acelera)))
                if t - antes < p_t or despues - t < p_t / 2:
                    continue
                cambios.append(t)
                cambios.sort()
            elif zoom_cada:
                if t - ultimo_zoom < (zoom_cada / 2 if dentro else zoom_cada):
                    continue
            elif gi % E["auto"]["every"]:
                continue
            if zoom_cada and not dentro and t - ultimo_zoom < zoom_cada:
                cuts.append([None, 1.0, t])  # cambio de plano sin zoom: aún no toca
                continue
            dentro = not dentro
            ultimo_zoom = t if dentro else ultimo_zoom
            cuts.append([None, E["auto"]["zoom"] if dentro else 1.0, t])
        cuts = [(ctx.m(c[0]) if c[0] is not None else c[2], c[1]) for c in cuts]
    elif not cuts:  # auto: reset at every scene start, punch in at every 3rd caption group
        cuts = [[sc["start"], 1.0] for sc in S["scenes"]]
        inv = {round(ctx.m(c[0]), 2) for c in cuts}
        for gi, g in enumerate(groups):
            if gi % 3 == 1 and round(g[0][1], 2) not in inv and g[0][1] < t_cta:
                cuts.append([None, 1.15, g[0][1]])
            elif ctx.solo and gi % 3 == 2 and g[0][1] < t_cta:  # sin escenas, el punch vuelve a 1.0
                cuts.append([None, 1.0, g[0][1]])
        cuts = [(ctx.m(c[0]) if c[0] is not None else c[2], c[1]) for c in cuts]
    else:
        cuts = [(ctx.m(t), z) for t, z in cuts]
    # PARCHE Maestria Clips (18-dic, retención): punch-in corto (×1,10 sobre el encuadre de ese momento) en cada palabra
    # resaltada, y vuelta al encuadre a los 0,5 s. Va aparte de `cuts`: no son cortes y no llevan transición.
    resaltadas, punches, ultimo = set(S.get("captions", {}).get("highlight", [])), [], -1.0
    # PARCHE P8 (22-dic): presenter.zooms, un zoom puntual en cada fracción del vídeo (como el reel, una vez); dura hasta
    # el corte siguiente, así que cuenta como encuadre para los punches. No son cortes ni llevan transición.
    tope_zoom = t_cta - 0.3 if cierre else ctx.DUR - 0.95
    zooms = [(round(f * tope_zoom, 3), z) for f, z in E.get("zooms") or []]
    zoom_en = lambda t: max([(tc, zc) for tc, zc in cuts + zooms if tc <= t] or [(0, 1.0)])[1]
    for w in (w for g in groups for w in g):
        # PARCHE P6: sin cierre, el punch (y su vuelta a los 0,5 s) acaba antes de la vuelta del bucle (últimos 0,4 s)
        if clean(w[0]) in resaltadas and w[1] < (t_cta - 0.3 if cierre else ctx.DUR - 0.95) and w[1] - ultimo >= 0.6:
            ultimo = w[1]
            # HF-3: la vuelta acaba antes del paso al cierre (tween de #pres-move desde t_cta − 0,15)
            vuelta = round(min(w[1] + 0.5, t_cta - 0.16) if cierre else w[1] + 0.5, 3)
            punches += [(w[1], round(zoom_en(w[1]) * 1.10, 4)), (vuelta, zoom_en(vuelta))]
    cuts = sonido.al_pulso(S, cuts, t_cta)  # PARCHE Fase 7 · R3: cortes de imagen al pulso de la música (±80 ms)
    if not cierre:  # PARCHE P6: sin cierre, ningún cambio de plano cae en la vuelta del bucle (los últimos 0,4 s)
        cuts = [(t, z) for t, z in cuts if t < ctx.DUR - 0.45]
    loop = S.get("loop", True) is not False
    t_loop = ctx.DUR - 0.4
    # PARCHE T7d: presenter.camara (yt-camera-move) mueve la cámara en cada corte en vez de saltar.
    # M2: los zooms van aparte de `punches`, que va por parejas (palabra, vuelta) para sonido.momentos.
    pres = estilo.camara(E, sorted(cuts + punches + zooms), tf_split, t_cta - 0.15 if cierre else t_loop) or \
        [f'tl.set("#pres-move",{tf_split(z)}}},{t:.3f});' for t, z in sorted(cuts + punches + zooms)]
    if banda:  # P3: encuadrado en la banda desde el fotograma 0
        pres.insert(0, f'tl.set("#pres-move",{tf_split(1.0)}}},0.000);')
    if E["audio"] and E["audio"]["pop"] and not E.get("sin_subtitulos"):  # pop en las palabras clave (P5: sin subtítulos, sin pop)
        HL = set(S.get("captions", {}).get("highlight", [])) | {w.lower() for w in S.get("captions", {}).get("green", [])}
        # PARCHE Maestria Clips (14-dic, el dueño): la palabra resaltada que entra con el gancho no suena encima de su impact.
        # K8: el gancho y su impact salen en el fotograma 0 (no con la primera palabra).
        t_gancho = 0.0 if words and estilo.fin_del_gancho(E, words, t_cta) is not None else None
        for g in groups:
            for w in g:
                if t_gancho is not None and abs(w[1] - t_gancho) < 0.3:
                    continue
                if clean(w[0]) in HL or clean(w[0]).lower() in HL:
                    ctx.sfx("hlpop", w[1])
    fx_css, fx_html, fx_js = estilo.index(E, ctx, [t for t, _ in cuts], t_cta, words)
    # PARCHE Maestria Clips: gráficos animados (graficos.py), cada uno su escena; tapan el subtítulo si dicen la frase.
    # PARCHE P6: sin cierre y con bucle, gráficos y B-roll acaban (fin - 0,2) antes de la vuelta del bucle.
    t_piezas = t_loop + 0.2 if not cierre and loop else t_cta
    lista_g = graficos.leer(S, ctx, t_piezas, estilo.fin_del_gancho(E, words, t_cta))
    # PARCHE Maestria Clips (14-dic): el objeto 3D del gancho, del fotograma 0 (K8, como el gancho) al fin del gancho.
    if words:
        lista_g = graficos.del_gancho(S, ctx, 0.0, estilo.fin_del_gancho(E, words, t_cta)) + lista_g
    ctx.sin_subtitulo = graficos.sin_subtitulo(lista_g)
    montados = graficos.montar(lista_g, ctx, E)
    for cid, st_g, dur_g, _ in montados:
        fx_html += (f'\n      <div id="{cid}" data-composition-id="{cid}" data-composition-src="compositions/{cid}.html" '
                    f'data-start="{st_g:.3f}" data-duration="{dur_g:.3f}" data-track-index="{4 + int(cid[1:]) % 2}" '
                    f'data-track-kind="graphics" data-width="{W}" data-height="{H}" style="z-index:19"></div>')
    # PARCHE Maestria Clips: B-roll (broll.py) sobre la persona, sin pisar gráficos a pantalla completa.
    llenos = [(x["st"], x["st"] + x["dur"]) for x in lista_g if x["tipo"] in ("lista", "golpe")]
    b_html, b_js = broll.montar(broll.leer(S, ctx, t_piezas, estilo.fin_del_gancho(E, words, t_cta), llenos), ctx, E)
    if b_html:
        fx_html += "\n      " + b_html
        fx_js += "\n      " + b_js
    fx_css = "\n      " + fx_css if fx_css else ""
    fx_html = "\n      " + fx_html if fx_html else ""
    fx_js = "\n      " + fx_js if fx_js else ""
    ctx.momentos = sonido.momentos(ctx, cuts + zooms, punches, t_cta)  # PARCHE Fase 7 · R3: dónde suenan los sfx_eventos
    audio = build_audio(ctx)
    teaser = S.get("teaser") if cierre else None  # PARCHE P6: «Comenta PALABRA» anuncia el cierre; sin él, no sale
    for a, b in ctx.fulls:
        pres.append(f'hide({a:.3f}); show({b:.3f});')
        if teaser:
            pres.append(f'tl.to("#teaser span",{{opacity:0,duration:.12}},{a - 0.2:.3f});tl.to("#teaser span",{{opacity:1,duration:.15}},{b:.3f});')
    if cierre:  # PARCHE P6: sin cierre, ni el paso a pantalla completa ni el golpe del cierre
        c0 = t_cta - 0.15
        punch = ctx.m(C.get("punch_at", C["type_at"]))
        pres += [f'tl.to("#pres-clip",{{clipPath:FULL,duration:.3,ease:"power3.inOut"}},{c0:.3f});',
                 f'tl.to("#pres-move",{tf_full(1.0)},duration:.3,ease:"power3.inOut"}},{c0:.3f});',
                 f'tl.to("#pres-frame",{{opacity:0,duration:.12}},{c0:.3f});',
                 f'tl.to("#pres-move",{tf_full(1.15)},duration:.16,ease:"power4.out"}},{punch:.3f});']
    # PARCHE Maestria Clips (18-dic, bucle): en los últimos 0,4 s el encuadre vuelve al de t=0 para que la repetición no
    # salte. Va lo último sobre #pres-move: el set de después del punch del cierre no puede caer dentro.
    if cierre and (not loop or punch + 0.9 < t_loop):
        pres.append(f'tl.set("#pres-move",{tf_full(1.04)}}},{punch + 0.9:.3f});')
    if cierre:
        pres.append(shake("#pres-clip", punch + 0.02, 12, 5))
    if loop:
        en0 = [z for t, z in sorted(cuts + zooms) if t <= 0]  # B1: un zoom P8 en en_frac 0 también es el encuadre de t=0
        pres.append(f'tl.to("#pres-move",{tf_split(en0[-1]) if en0 else tf_split(1.0) if banda else "{x:0.0,y:0.0,scale:1.0000"},duration:.4,'
                    f'ease:"power2.inOut"}},{t_loop:.3f});')
        # PARCHE Maestria Clips (19-dic, bucle sin salto): el último fotograma lleva lo que hay en t=0: sin cierre ni
        # subtítulo y, si hay gancho, con el gancho.
        pres.append((f'tl.to("#cta",{{opacity:0,duration:.3}},{t_loop:.3f});' if cierre else "") +
                    f'tl.to("#captions",{{opacity:0,duration:.3}},{t_loop:.3f});')
        if estilo.fin_del_gancho(E, words, t_cta) is not None:
            # A4: el prisma empieza desenfocado, con franjas y a escala 1,12: el último fotograma vuelve a eso.
            t0 = f'"{estilo._prisma(12, 18, .45)}",scale:1.12' if E["hook"].get("anim") == "prisma" else '"none"'
            pres.append(f'tl.to("#hook",{{opacity:1,y:0,filter:{t0},duration:.3}},{t_loop:.3f});')
            if E.get("trazo") == "mano":  # D6: en t=0 el subrayado del gancho aún no está dibujado
                pres.append(f'tl.to("#hook-mano",{{opacity:0,duration:.3}},{t_loop:.3f});')

    paper = bgmod.paper_svg()
    arc_a, _ = bgmod.arc_svg("arc-a", 760, "R10")
    arc_b, _ = bgmod.arc_svg("arc-b", 680, "R8")
    hosts = []
    for i, (cid, (st, dur, _)) in enumerate(scenes.items()):
        hosts.append(f'<div id="{cid}" data-composition-id="{cid}" data-composition-src="compositions/{cid}.html" '
                     f'data-start="{st:.3f}" data-duration="{dur:.3f}" data-track-index="{2 + (i % 2)}" data-track-kind="graphics" '
                     f'data-width="{W}" data-height="{H}" style="z-index:{15 if cid == "cta" else 10}"></div>')
    NL = "\n      "
    B, DUR = ctx.BLUE, ctx.DUR
    full0 = "inset(0px 0px 0px 0px round 0px)"
    split = full0 if ctx.solo else f"inset({BT}px 110px 0px 110px round 0px)"
    split0 = full0 if ctx.solo else f"inset({BT}px 960px {1920 - BT - 10}px 110px round 0px)"
    marco = 0 if ctx.solo else 1
    # PARCHE Maestria Clips (18-dic, regla 2): HyperFrames 0.10.10 (injectDeterministicFontFaces) no pide a Google Fonts una
    # familia que ya tenga un @font-face en la página compuesta (extractExistingFontFaces) o en una hoja local enlazada
    # con su archivo dentro del proyecto (projectFontFamilies); si no, completa los pesos con fonts.googleapis.com.
    # El motor deja en assets/fonts/letras.css el @font-face local de cada familia que usa el reel; va en la página.
    letras = ctx.path("assets/fonts/letras.css")
    letras = "\n      " + open(letras, encoding="utf-8").read() if os.path.exists(letras) else ""
    teaser_html, teaser_js = "", ""
    if teaser:
        tt = ctx.m(teaser["from"])
        teaser_html = (f'<div id="teaser" class="clip" data-start="{tt:.3f}" data-duration="{t_cta - tt - 0.2:.3f}" '
                       f'data-track-index="7"><span>{html_limitado(teaser["html"])}</span></div>')
        teaser_js = f'tl.fromTo("#teaser span", {{ scale: 0 }}, {{ scale: 1, duration: .25, ease: "back.out(2)" }}, {tt + 0.2:.3f});'
    index = f"""<!doctype html>
<html lang="es">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width={W}, height={H}" />
    <script>{GSAP_JS}</script>
    <style>
      * {{ margin:0; padding:0; box-sizing:border-box; }}
      html, body {{ width:{W}px; height:{H}px; overflow:hidden; background:#ECECEA; }}
      #root {{ position:relative; width:100%; height:100%; font-family:Inter, sans-serif; }}
      #bg {{ position:absolute; inset:0; background-color:#ECECEA; overflow:hidden; }}
      #bg-move {{ position:absolute; left:0; top:0; width:{W}px; height:2520px; }}
      #bg-paper {{ position:absolute; left:0; top:0; }}
      #arc-a {{ position:absolute; left:330px; top:-670px; }}
      #arc-b {{ position:absolute; left:-860px; top:960px; }}
      #bg-light {{ position:absolute; left:-300px; top:200px; width:1300px; height:1300px; border-radius:50%;
                  background:radial-gradient(circle, rgba(255,255,255,.55), rgba(255,255,255,0) 65%); }}
      #bg-vig {{ position:absolute; inset:0; background:radial-gradient(ellipse at 50% 42%, rgba(0,0,0,0) 55%, rgba(0,0,0,.07) 100%); }}
      #pres-clip {{ position:absolute; inset:0; z-index:5; }}
      #pres-move {{ position:absolute; left:0; top:0; width:{W}px; height:{H}px; transform-origin:0 0; }}
      #talk {{ position:absolute; left:0; top:0; width:{W}px; height:{H}px; object-fit:cover; }}
      #pres-frame {{ position:absolute; left:110px; top:{BT}px; width:860px; height:{1920 - BT + 30}px; z-index:6; transform-origin:0 0;
                    border:3px solid {B}; pointer-events:none; }}
      #pres-frame .h {{ position:absolute; width:18px; height:18px; background:#fff; border:3px solid {B}; border-radius:3px; }}
      #prog {{ position:absolute; left:110px; top:262px; width:860px; height:8px; border-radius:5px; background:rgba(0,0,0,.1); z-index:30; overflow:hidden; }}
      #prog-fill {{ width:100%; height:100%; background:{B}; border-radius:5px; transform-origin:0 50%; }}
      #teaser {{ position:absolute; left:132px; top:{estilo.sitio_del_aviso(E, ctx, BT + 22)}px; z-index:30; }}
      #teaser span {{ display:inline-block; background:{B}; color:{ctx.ON}; font-size:32px; font-weight:900; padding:8px 22px; border-radius:24px; box-shadow:0 6px 18px {ctx.rgba(".45")}; border:3px solid #fff; }}
      #teaser b {{ color:{ctx.ON}; text-decoration:underline; }}{fx_css}{letras}
    </style>
  </head>
  <body>
    <div id="root" data-composition-id="main" data-start="0" data-duration="{DUR}" data-width="{W}" data-height="{H}">
      <div id="bg" data-layout-ignore aria-hidden="true"><div id="bg-light"></div><div id="bg-move">{paper}{arc_a}{arc_b}</div><div id="bg-vig"></div></div>
      <div id="pres-clip">
        <div id="pres-move">
          <video id="talk" class="clip" data-start="0" data-duration="{DUR}" data-track-index="0" {estilo.voz_del_video(E, hay_musica(S))}
                 playsinline src="{S.get("footage", "assets/talk_tight.mp4")}"></video>
        </div>
      </div>
      <div id="pres-frame"><div class="h" style="left:-11px;top:-11px"></div><div class="h" style="right:-11px;top:-11px"></div></div>{fx_html}
      <div id="rcur" data-layout-ignore style="position:absolute;left:0;top:0;width:46px;height:46px;z-index:31;opacity:0"><svg viewBox="0 0 24 24" width="46" height="46"><path d="M3 2 L3 19 L8 14.5 L11.5 22 L14.5 20.6 L11 13.3 L17.5 13.3 Z" fill="#111" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg></div>
      <div id="prog" data-layout-ignore><div id="prog-fill"></div></div>
      {teaser_html}
      {NL.join(hosts)}
      <div id="captions" data-composition-id="captions" data-composition-src="compositions/captions.html" data-start="0"
           data-duration="{DUR}" data-track-index="8" data-track-kind="captions" data-width="{W}" data-height="{H}" style="z-index:20"></div>
      {NL.join(audio)}
    </div>
    <script>
      const tl = gsap.timeline({{ paused: true }});
      const SPLIT = "{split}";
      const CLOSED = "inset(1920px 110px 0px 110px round 0px)";
      const FULL = "inset(0px 0px 0px 0px round 0px)";
      tl.fromTo("#pres-clip", {{ clipPath: "{split0}" }}, {{ clipPath: SPLIT, duration: .45, ease: "power3.inOut" }}, 0.05);
      tl.fromTo("#pres-frame", {{ scaleX: 0, scaleY: 0, opacity: {marco}, y: 0 }}, {{ scaleX: 1, scaleY: 1, duration: .45, ease: "power3.inOut" }}, 0.05);
      tl.fromTo("#rcur", {{ x: 120, y: {BT + 10}, opacity: {marco} }}, {{ x: 960, y: 1640, opacity: {marco}, duration: .45, ease: "power3.inOut" }}, 0.05);
      tl.to("#rcur", {{ opacity: 0, duration: .15 }}, 0.75);
      tl.fromTo("#bg-move", {{ y: 0 }}, {{ y: -560, duration: {DUR}, ease: "none" }}, 0);
      tl.fromTo("#arc-a", {{ rotation: 0 }}, {{ rotation: 16, duration: {DUR}, ease: "none", transformOrigin: "50% 50%" }}, 0);
      tl.fromTo("#arc-b", {{ rotation: 0 }}, {{ rotation: -12, duration: {DUR}, ease: "none", transformOrigin: "50% 50%" }}, 0);
      tl.fromTo("#bg-light", {{ x: 0, y: 0 }}, {{ x: 420, y: 260, duration: {DUR}, ease: "sine.inOut" }}, 0);
      tl.fromTo("#prog-fill", {{ scaleX: 0 }}, {{ scaleX: 1, duration: {DUR}, ease: "none" }}, 0);
      {teaser_js}
      function hide(t) {{
        tl.to("#pres-clip", {{ clipPath: CLOSED, duration: .2, ease: "power3.in" }}, t - .2);
        tl.to("#pres-frame", {{ y: 840, duration: .2, ease: "power3.in" }}, t - .2);
      }}
      function show(t) {{
        tl.to("#pres-clip", {{ clipPath: SPLIT, duration: .24, ease: "power3.out" }}, t);
        tl.to("#pres-frame", {{ y: 0, duration: .24, ease: "power3.out" }}, t);
      }}
      {NL.join(pres)}{fx_js}
      window.__timelines["main"] = tl;
    </script>
  </body>
</html>
"""
    proj = ctx.proj
    os.makedirs(os.path.join(proj, "compositions"), exist_ok=True)
    open(os.path.join(proj, "index.html"), "w").write(index)
    for cid, (_, _, h) in scenes.items():
        open(os.path.join(proj, "compositions", f"{cid}.html"), "w").write(h)
    for cid, _, _, h in montados:
        open(os.path.join(proj, "compositions", f"{cid}.html"), "w").write(h)
    # PARCHE Maestria Clips (P5, 22-dic): «texto y música» con pista va sin subtítulos (los grupos siguen dando los cortes).
    open(os.path.join(proj, "compositions", "captions.html"), "w").write(caption_scene(ctx, [] if E.get("sin_subtitulos") else groups, t_cta))
    print(f"OK  duración {DUR}s · {len(scenes)} escenas · {len(groups)} grupos de subtítulos · {len(audio)} audios · cortes a pantalla completa {len(ctx.fulls)}")


if __name__ == "__main__":
    build(sys.argv[1] if len(sys.argv) > 1 else "spec.json")
