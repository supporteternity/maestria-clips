"""ReelKit layer types. A scene is a time block; it shows layers one after another.

Each builder gets (ctx, lid, L, st) -- L is the layer's spec, st the scene's mapped start --
and returns (inner_html, js, css). Times inside L are ORIGINAL-clock seconds; loc(t) makes
them scene-local. The scene builder wraps each layer in <div class="layer" id=lid> and
switches it on at L["in"] and off at L["out"].
"""
import html, json, math, os, struct
from core import W, SEL, HANDLES, CURSOR_SVG, pop, counter, shake, html_limitado


def _t(v):
    """PARCHE Maestria Clips (seguridad A8): un texto normal de la escena sale como texto, no como HTML. Los campos que
    spec.md documenta como HTML (`header`, `unit_html`, `note_html`, y `teaser.html` en build.py) pasan por
    core.html_limitado."""
    return html.escape(str(v))


def _js(v):
    """PARCHE Maestria Clips (seguridad A8): un texto que entra en el código de la animación va como cadena de
    JavaScript con sus comillas; «<» va como \\u003c para que no cierre el <script>."""
    return json.dumps(str(v), ensure_ascii=False).replace("<", "\\u003c")


def _n(v, campo):
    """PARCHE Maestria Clips (seguridad A8): un tamaño, unos decimales o el valor de un contador tienen que ser números;
    si no, el spec no vale (un texto entraría tal cual en el estilo o en la animación)."""
    if isinstance(v, bool) or not isinstance(v, (int, float)):
        raise ValueError(f"el campo «{campo}» de la escena tiene que ser un número (llegó {v!r})")
    return v

VW, SPLIT_VH, FULL_VH = 1000, 574, 880


def jpeg_size(path):
    with open(path, "rb") as f:
        data = f.read()
    if data[:8] == b"\x89PNG\r\n\x1a\n":
        return struct.unpack(">II", data[16:24])
    i = 2
    while i < len(data):
        if data[i] != 0xFF:
            i += 1; continue
        mk = data[i + 1]
        if mk in (0xC0, 0xC1, 0xC2):
            h, w = struct.unpack(">HH", data[i + 5:i + 9])
            return w, h
        i += 2 + struct.unpack(">H", data[i + 2:i + 4])[0]
    raise ValueError("no size in " + path)


def cursor_path(ctx, cid, pts, st):
    """pts: [[t_orig, x, y, click]] in scene coordinates."""
    loc = lambda t: ctx.m(t) - st
    P = [(loc(t), x, y, c) for t, x, y, c in pts]
    js = [f'tl.set("#{cid}",{{opacity:1,x:{P[0][1]},y:{P[0][2]}}},{max(0, P[0][0] - 0.01):.3f});']
    for i, (t, x, y, click) in enumerate(P[1:], 1):
        pt = P[i - 1][0]
        js.append(f'tl.to("#{cid}",{{x:{x},y:{y},duration:{max(0.15, min(0.45, t - pt - 0.05)):.2f},ease:"power2.inOut"}},{pt + 0.05:.3f});')
        if click:
            js.append(f'tl.to("#{cid} svg",{{scale:.8,duration:.07,yoyo:true,repeat:1,transformOrigin:"10% 10%"}},{t:.3f});')
            js.append(f'tl.fromTo("#{cid} .ring",{{scale:.3,opacity:1}},{{scale:1.6,opacity:0,duration:.35,ease:"power2.out"}},{t:.3f});')
            ctx.clicks.append(st + t)
    return f'<div class="cur" id="{cid}"><div class="ring"></div>{CURSOR_SVG}</div>', "".join(js)


# ------------------------------------------------------------------ window (real page screenshot)
def zoom_for(ih, rect, vh):
    x1, y1, x2, y2 = rect
    w, h = x2 - x1, y2 - y1
    s0 = max(VW / 1920, vh / ih)
    s = max(s0, min(VW / (w * 1.5), vh / (h * 2.6), 2.3))
    cx, cy = (x1 + x2) / 2, (y1 + y2) / 2
    tx = min(0, max(VW - s * 1920, VW / 2 - s * cx))
    ty = 0 if s * ih <= vh else min(0, max(vh - s * ih, vh / 2 - s * cy))
    return s, tx, ty, (tx + s * x1 - 12, ty + s * y1 - 10, s * w + 24, s * h + 20)


def layer_window(ctx, lid, L, st):
    loc = lambda t: round(ctx.m(t) - st, 3)
    img = L["img"]
    src = f"assets/shots/{img}.jpg"
    _, ih = jpeg_size(ctx.path(src))
    vh = FULL_VH if L.get("full") else SPLIT_VH
    t_in = loc(L["in"])
    t_out = loc(L["out"]) if L.get("out") is not None else None
    life = (t_out - t_in) if t_out is not None else 4.0
    js, hls = [], []
    js.append(f'tl.fromTo("#{lid} .win",{{y:50,scale:.9}},{{y:0,scale:1,duration:.28,ease:"back.out(1.6)"}},{t_in:.3f});')
    js.append(f'tl.fromTo("#{lid} .cam",{{scale:1}},{{scale:1.08,duration:{life:.3f},ease:"none"}},{t_in:.3f});')
    js.append(f'tl.fromTo("#{lid} .hdr",{{y:-20,opacity:0}},{{y:0,opacity:1,duration:.2,ease:"power3.out"}},{t_in + 0.05:.3f});')
    s0 = max(VW / 1920, vh / ih)
    steps = L.get("steps", [])
    instant = L.get("instant", False)
    if not instant:
        js.append(f'tl.set("#{lid} .pg",{{x:{(VW - s0 * 1920) / 2:.1f},y:0,scale:{s0:.4f}}},{t_in:.3f});')
    centers = []
    for i, (t, rect) in enumerate(steps):
        t = loc(t)
        s, tx, ty, (bx, by, bw, bh) = zoom_for(ih, rect, vh)
        centers.append((t, round(40 + bx + bw / 2), round(370 + 46 + by + bh / 2)))
        hid = f"{lid}-hl{i}"
        hls.append(f'<div class="hl" id="{hid}" style="left:{bx:.0f}px;top:{by:.0f}px;width:{bw:.0f}px;height:{bh:.0f}px">{HANDLES}</div>')
        if instant and i == 0:
            js.append(f'tl.set("#{lid} .pg",{{x:{tx:.1f},y:{ty:.1f},scale:{s:.4f}}},{t_in:.3f});')
            js.append(f'tl.fromTo("#{hid}",{{opacity:0,scale:1.25}},{{opacity:1,scale:1,duration:.18,ease:"power3.out"}},{t_in + 0.06:.3f});')
            continue
        js.append(f'tl.to("#{lid} .pg",{{x:{tx:.1f},y:{ty:.1f},scale:{s:.4f},duration:.45,ease:"power3.inOut"}},{t:.3f});')
        js.append(f'tl.fromTo("#{hid}",{{opacity:0,scale:1.25}},{{opacity:1,scale:1,duration:.2,ease:"power3.out"}},{t + 0.42:.3f});')
        if i + 1 < len(steps):
            js.append(f'tl.to("#{hid}",{{opacity:0,duration:.1}},{loc(steps[i + 1][0]):.3f});')
    extra, css = "", ""
    if L.get("header_pop") is not None:
        js.append(pop(f"#{lid} .hdr .k", loc(L["header_pop"])))
        ctx.sfx("pop", st + loc(L["header_pop"]))
        css += f"#{lid} .hdr .k {{ opacity:0; }}"
    b = L.get("badge")
    if b:
        bt = loc(b["at"])
        top = _n(b.get("top", 1090 if L.get("full") else 800), "badge.top")
        extra += (f'<div class="badge" id="{lid}-badge" style="top:{top}px"><span id="{lid}-bn">0</span>'
                  f'<small>{_t(b.get("label", ""))}</small></div>')
        suf = _js(b.get("suffix", ""))
        cto = _n(b["count_to"], "badge.count_to")
        js.append(counter(f"#{lid}-bn", 0, cto, bt, 0.45, f'(v)=>Math.round(v)+(v>{cto}-.5?{suf}:"")'))
        js.append(f'tl.fromTo("#{lid}-badge",{{scale:0,rotation:-8,opacity:0}},{{scale:1,rotation:-4,opacity:1,duration:.3,ease:"back.out(2.4)"}},{bt:.3f});')
        ctx.sfx("pop", st + bt)
        css += f"""
  .badge {{ position:absolute; left:640px; background:{ctx.BLUE}; color:{ctx.ON}; border-radius:24px; padding:10px 30px 16px;
           box-shadow:0 18px 40px {ctx.rgba(".45")}; border:5px solid #fff; opacity:0; text-align:center; }}
  .badge span {{ display:block; font-size:120px; font-weight:900; letter-spacing:-.04em; line-height:1.05; }}
  .badge small {{ font-size:34px; font-weight:900; }}"""
    if L.get("cursor") == "auto" and len(centers) >= 1:
        pts = [[None, 900, 1150, False]]
        for t, cx, cy in centers[1:] or centers:
            pts.append([t + 0.25, cx + 120, cy + 40, True])
        pts[0][0] = max(0.0, pts[1][0] - 0.6)
        # cursor_path wants original-clock times; convert back by passing mapped+st through identity
        h_, j_ = _cursor_mapped(ctx, f"{lid}-cur", pts, st)
        extra += h_; js.append(j_)
    if L.get("ladder") is not None:
        ctx.sfx("ladder", st + t_in, i=L["ladder"])
    html_ = f"""<div class="hdr">{html_limitado(L.get("header", ""))}</div>
      <div class="win"><div class="bar"><span class="dot" style="background:#FF5F57"></span><span class="dot" style="background:#FEBC2E"></span>
        <span class="dot" style="background:#28C840"></span><span class="url">{_t(L.get("url", ""))}</span></div>
        <div class="vp" style="height:{vh}px"><div class="cam"><img class="pg" src="{_t(src)}">{"".join(hls)}</div></div></div>
      {extra}"""
    return html_, "".join(js), css


def _cursor_mapped(ctx, cid, P, st):
    """Like cursor_path but P already holds scene-local times."""
    js = [f'tl.set("#{cid}",{{opacity:1,x:{P[0][1]},y:{P[0][2]}}},{max(0, P[0][0] - 0.01):.3f});']
    for i, (t, x, y, click) in enumerate(P[1:], 1):
        pt = P[i - 1][0]
        js.append(f'tl.to("#{cid}",{{x:{x},y:{y},duration:{max(0.15, min(0.45, t - pt - 0.05)):.2f},ease:"power2.inOut"}},{pt + 0.05:.3f});')
        if click:
            js.append(f'tl.to("#{cid} svg",{{scale:.8,duration:.07,yoyo:true,repeat:1,transformOrigin:"10% 10%"}},{t:.3f});')
            js.append(f'tl.fromTo("#{cid} .ring",{{scale:.3,opacity:1}},{{scale:1.6,opacity:0,duration:.35,ease:"power2.out"}},{t:.3f});')
            ctx.clicks.append(st + t)
    return f'<div class="cur" id="{cid}"><div class="ring"></div>{CURSOR_SVG}</div>', "".join(js)


# ------------------------------------------------------------------ hook: invoice that flips to the offer
def layer_invoice(ctx, lid, L, st):
    loc = lambda t: round(ctx.m(t) - st, 3)
    B, G, R, INK = ctx.BLUE, ctx.GREEN, ctx.RED, ctx.INK
    t_cnt, t_rev = loc(L["count_end"]), loc(L["reveal"])
    pre, total = L.get("prefix", "$"), L["total"]
    cf_html, cf_js = [], []
    for i in range(26):
        ang = ctx.rnd() * math.pi * 2
        dist = 220 + ctx.rnd() * 260
        dx, dy = dist * math.cos(ang), dist * math.sin(ang) - 160
        col = [G, B, "#FFC531", R][i % 4]
        cf_html.append(f'<i class="cf" id="{lid}cf{i}" style="background:{col}"></i>')
        # PARCHE Maestria Clips: la caída empezaba en t_rev+0.6, justo donde acaba la salida (t_rev+0.05+0.55); con el
        # redondeo a 3 decimales a veces se solapaban una milésima y `hyperframes check` daba gsap_relative_value_second_writer.
        cf_js.append(f'tl.fromTo("#{lid}cf{i}",{{x:0,y:0,rotation:0,opacity:1}},{{x:{dx:.0f},y:{dy:.0f},rotation:{int(ctx.rnd() * 720 - 360)},'
                     f'duration:.55,ease:"power3.out",immediateRender:false}},{t_rev + 0.05:.3f});'
                     f'tl.to("#{lid}cf{i}",{{y:"+=260",opacity:0,duration:.45,ease:"power2.in"}},{t_rev + 0.62:.3f});')
    rows = "".join(f'<div class="row inv-r" id="{lid}-r{i}"><span>{_t(a)}</span><span>{_t(b)}</span></div>' for i, (a, b) in enumerate(L["rows"]))
    n = len(L["rows"])
    html_ = f"""<div class="card">{SEL}
      <div class="kicker">{_t(L.get("kicker", ""))}</div>
      <div style="position:relative;height:76px;margin-top:10px">
        <div class="title" id="{lid}-t1" style="position:absolute;left:0;top:0;margin:0;font-size:64px;white-space:nowrap;color:{R}">{_t(L["title"])}</div>
        <div id="{lid}-ul" style="position:absolute;left:0;top:72px;width:640px;height:8px;border-radius:4px;background:{R};transform-origin:0 50%"></div>
        <div class="title" id="{lid}-t2" style="position:absolute;left:0;top:0;margin:0;font-size:64px;white-space:nowrap;color:{G};opacity:0;transform-origin:0 50%">{_t(L["title_after"])}</div>
      </div>
      <div style="margin-top:40px">{rows}</div>
      <div style="position:relative;display:flex;justify-content:space-between;align-items:center;margin-top:30px;height:150px">
        <span style="font-size:54px;font-weight:900">{_t(L.get("total_label", "Total"))}</span>
        <span id="{lid}-old" style="position:relative;font-size:120px;font-weight:900;color:{R};letter-spacing:-.03em"><span id="{lid}-num">{_t(pre)}{total:.2f}</span><span
          id="{lid}-strike" style="position:absolute;left:-10px;right:-10px;top:50%;height:12px;background:{INK};border-radius:6px;transform-origin:0 50%"></span></span>
        <span id="{lid}-new" style="position:absolute;right:0;top:0;font-size:150px;font-weight:900;color:{G};letter-spacing:-.04em;opacity:0;transform-origin:100% 50%">{_t(L["new_value"])}</span>
        <div data-layout-ignore style="position:absolute;right:120px;top:70px;width:0;height:0">{"".join(cf_html)}</div>
      </div>
    </div>"""
    js = (f'tl.fromTo("#{lid}-t1",{{clipPath:"inset(0 100% 0 0)"}},{{clipPath:"inset(0 0% 0 0)",duration:.5,ease:"steps(18)"}},0.02);'
          f'tl.fromTo("#{lid}-ul",{{scaleX:0}},{{scaleX:1,duration:.3,ease:"power3.out"}},0.4);' +
          "".join(f'tl.fromTo("#{lid}-r{i}",{{x:-60,opacity:0}},{{x:0,opacity:1,duration:.2,ease:"back.out(1.8)"}},{0.08 + i * 0.12:.2f});' for i in range(n)) +
          f'tl.fromTo("#{lid}-old",{{opacity:0}},{{opacity:1,duration:.06}},0.42);' +
          counter(f"#{lid}-num", 0, total, 0.42, round(t_cnt - 0.42, 3), f'(v)=>{_js(pre)}+v.toFixed(2)') +
          f'tl.fromTo("#{lid}-old",{{scale:1}},{{scale:1.12,duration:.1,yoyo:true,repeat:1,ease:"power2.out"}},{t_cnt:.3f});'
          f'tl.fromTo(".inv-r",{{opacity:1}},{{opacity:.35,duration:.15}},{t_rev - 0.25:.3f});'
          f'tl.fromTo("#{lid}-strike",{{scaleX:0}},{{scaleX:1,duration:.16,ease:"power3.out"}},{t_rev - 0.22:.3f});'
          f'tl.to("#{lid}-old",{{y:-90,scale:.55,opacity:.45,duration:.22,ease:"power3.inOut"}},{t_rev:.3f});'
          f'tl.fromTo("#{lid}-new",{{scale:0,opacity:0,rotation:-12}},{{scale:1,opacity:1,rotation:0,duration:.32,ease:"back.out(2.6)"}},{t_rev + 0.05:.3f});'
          f'tl.set("#{lid}-t1",{{opacity:0}},{t_rev + 0.05:.3f});tl.to("#{lid}-ul",{{backgroundColor:"{G}",duration:.1}},{t_rev + 0.05:.3f});'
          f'tl.fromTo("#{lid}-t2",{{opacity:0,scale:.8}},{{opacity:1,scale:1,duration:.2,ease:"back.out(2)"}},{t_rev + 0.05:.3f});' +
          "".join(cf_js) + shake(f"#{lid} .card", t_rev + 0.08, 5, 4))
    css = """
  .inv-r { opacity:0; padding-top:22px !important; padding-bottom:22px !important; }
  .cf { position:absolute; left:0; top:0; width:18px; height:30px; border-radius:4px; opacity:0; }"""
    for i in range(n):
        ctx.sfx("row", st + 0.16 + i * 0.12, i=i)
    ctx.sfx("tick", st + 0.42, dur=t_cnt - 0.42 + 0.05)
    ctx.sfx("coin", st + t_cnt)
    ctx.sfx("reveal", st + t_rev + 0.05)
    ctx.reveal_t = st + t_rev
    return html_, js, css


# ------------------------------------------------------------------ big counter
def layer_counter(ctx, lid, L, st):
    loc = lambda t: round(ctx.m(t) - st, 3)
    at = loc(L["at"])
    dec = _n(L.get("decimals", 0), "decimals")
    fmt = f'(v)=>v.toLocaleString("en-US",{{minimumFractionDigits:{dec},maximumFractionDigits:{dec}}})'
    html_ = f"""<div class="card">{SEL}
      <div class="kicker">{_t(L.get("kicker", ""))}</div>
      <div style="position:relative;margin-top:60px">
        <div id="{lid}-n" style="font-size:{_n(L.get("size", 120), "size")}px;font-weight:900;letter-spacing:-.04em">0</div>
        <div class="hl2" id="{lid}-sel" style="left:-18px;top:-6px;right:-18px;bottom:-6px">{HANDLES}</div>
      </div>
      <div style="font-size:56px;font-weight:900;margin-top:4px">{html_limitado(L.get("unit_html", ""))}</div>
      <div style="height:46px;border-radius:23px;background:#EEF0F3;margin-top:64px;overflow:hidden">
        <div id="{lid}-bar" style="height:100%;width:100%;background:{ctx.GREEN};border-radius:23px;transform-origin:0 50%"></div>
      </div>
      <div id="{lid}-note" style="margin-top:44px;font-size:42px;font-weight:700;color:#6B6F76;opacity:0">{html_limitado(L.get("note_html", ""))}</div>
    </div>"""
    js = (counter(f"#{lid}-n", 0, _n(L["to"], "to"), at, _n(L.get("dur", 0.8), "dur"), fmt) +
          f'tl.fromTo("#{lid}-bar",{{scaleX:0}},{{scaleX:1,duration:.8,ease:"power2.out"}},{at:.3f});')
    if L.get("select_at") is not None:
        js += f'tl.fromTo("#{lid}-sel",{{opacity:0,scale:1.15}},{{opacity:1,scale:1,duration:.2,ease:"power3.out"}},{loc(L["select_at"]):.3f});'
    if L.get("note_at") is not None:
        js += pop(f"#{lid}-note", loc(L["note_at"]))
        ctx.sfx("pop", st + loc(L["note_at"]))
    return html_, js, ""


# ------------------------------------------------------------------ logo grid ("+ muchos más")
def layer_logos(ctx, lid, L, st):
    loc = lambda t: round(ctx.m(t) - st, 3)
    at = loc(L["in"])
    tiles = []
    for i, t in enumerate(L["tiles"]):
        if "img" in t:
            tiles.append(f'<div class="lt" id="{lid}-t{i}" style="background:{_t(t.get("bg", "#fff"))}"><img src="{_t(t["img"])}"></div>')
        else:
            tiles.append(f'<div class="lt tx" id="{lid}-t{i}">{_t(t["text"])}</div>')
    js = "".join(pop(f"#{lid}-t{i}", at + 0.05 + i * 0.06) for i in range(len(tiles)))
    html_ = f'<div class="hdr">{html_limitado(L.get("header", ""))}</div><div class="lgrid">{"".join(tiles)}</div>'
    css = f"""
  .lgrid {{ position:absolute; left:130px; top:400px; width:820px; display:grid; grid-template-columns:repeat(3,1fr); gap:30px; }}
  .lt {{ height:240px; border-radius:30px; display:flex; align-items:center; justify-content:center;
         box-shadow:0 16px 40px rgba(0,0,0,.14); border:1px solid #E2E2E2; opacity:0; }}
  .lt img {{ width:120px; height:120px; object-fit:contain; }}
  .lt.tx {{ background:#fff; font-size:60px; font-weight:900; color:{ctx.INK}; }}"""
    ctx.sfx("ladder", st + at, i=5)
    return html_, js, css


# ------------------------------------------------------------------ signup + API key (+ 3D key)
def layer_signup(ctx, lid, L, st):
    loc = lambda t: round(ctx.m(t) - st, 3)
    t_in = loc(L["in"])
    logo = f'<div style="margin-bottom:34px"><img src="{_t(L["logo"])}" style="height:84px;border-radius:14px"></div>' if L.get("logo") else ""
    key3d = ""
    if L.get("key3d_at") is not None:
        k = loc(L["key3d_at"])
        key3d = (f'<video id="{lid}-key" class="clip" data-start="{k:.2f}" data-duration="0.8" data-track-index="2" muted playsinline '
                 f'src="assets/3d/key3d.webm" data-layout-allow-occlusion '
                 f'style="position:absolute;left:350px;top:665px;width:330px;height:330px;z-index:5"></video>')
    html_ = f"""<div class="card">{SEL}{logo}
      <div class="row" id="{lid}-s1" style="border:none;padding:0 0 6px"><span>{_t(L.get("step1", "1 · Te registras"))}</span><span class="chip g">✓</span></div>
      <div id="{lid}-s2" style="margin-top:22px;opacity:0">
        <div style="font-size:46px;font-weight:700">{_t(L.get("step2", "2 · Copias tu API key"))}</div>
        <div style="margin-top:14px;background:#F4F6F9;border:2px solid #DDE2EA;border-radius:14px;padding:18px 22px;display:flex;
             font-family:'JetBrains Mono', monospace;font-size:40px">{_t(L.get("key_text", "sk-••••••"))}<span id="{lid}-copy" style="margin-left:auto;font-family:Inter;font-size:30px;
             font-weight:900;color:{ctx.ON};background:{ctx.BLUE};border-radius:10px;padding:4px 14px">{_t(L.get("copy_label", "Copiar"))}</span></div>
        <div id="{lid}-ok" style="margin-top:16px;font-size:36px;font-weight:900;color:{ctx.GREEN};opacity:0">{_t(L.get("copied_text", "✓ Copiada"))}</div>
      </div>
    </div>{key3d}"""
    c = loc(L["copy_at"])
    js = (pop(f"#{lid}-s1", t_in + 0.12) +
          f'tl.fromTo("#{lid}-s2",{{y:30,opacity:0}},{{y:0,opacity:1,duration:.22,ease:"power3.out"}},{loc(L["step2_at"]):.3f});'
          f'tl.fromTo("#{lid}-copy",{{scale:1}},{{scale:.85,duration:.07,yoyo:true,repeat:1}},{c:.3f});' + pop(f"#{lid}-ok", c + 0.05))
    ctx.sfx("pop", st + t_in + 0.12)
    return html_, js, ""


# ------------------------------------------------------------------ terminal + chips
def layer_terminal(ctx, lid, L, st):
    loc = lambda t: round(ctx.m(t) - st, 3)
    lines, js = [], []
    for i, ln in enumerate(L["lines"]):
        col = _t(ln.get("color", "#E6E6E6"))
        if ln.get("type"):
            lines.append(f'<div><span style="color:{ctx.BLUE}">$</span> <span id="{lid}-l{i}" style="display:inline-block;white-space:nowrap;'
                         f'vertical-align:bottom;clip-path:inset(0 100% 0 0);color:{col}">{_t(ln["text"])}</span></div>')
            js.append(f'tl.fromTo("#{lid}-l{i}",{{clipPath:"inset(0 100% 0 0)"}},{{clipPath:"inset(0 0% 0 0)",duration:.45,ease:"steps(28)"}},{loc(ln["at"]):.3f});')
            ctx.sfx("typing", st + loc(ln["at"]))
        else:
            lines.append(f'<div id="{lid}-l{i}" style="color:{col}">{_t(ln["text"])}</div>')
            if ln.get("at") is not None:
                js.append(pop(f"#{lid}-l{i}", loc(ln["at"])))
    chips = []
    for i, (txt, style, t) in enumerate(L.get("chips", [])):
        chips.append(f'<span id="{lid}-c{i}" class="chip {_t(style)}" style="font-size:40px">{_t(txt)}</span>')
        js.append(pop(f"#{lid}-c{i}", loc(t)))
        ctx.sfx("pop", st + loc(t))
    html_ = f"""<div class="card">{SEL}
      <div class="kicker">{_t(L.get("kicker", ""))}</div>
      <div style="margin-top:20px;background:#0F1115;border-radius:18px;padding:24px 26px;color:#E6E6E6;
           font-family:'JetBrains Mono', monospace;font-size:32px;height:300px;line-height:1.6">{"".join(lines)}</div>
      <div style="display:flex;gap:16px;margin-top:40px;flex-wrap:wrap">{"".join(chips)}</div>
    </div>"""
    return html_, "".join(js), ""


# ------------------------------------------------------------------ checklist
def layer_checklist(ctx, lid, L, st):
    loc = lambda t: round(ctx.m(t) - st, 3)
    t_in = loc(L["in"])
    rows = "".join(f'<div class="row" id="{lid}-k{i}" style="font-size:56px;padding:40px 0"><span>{_t(txt)}</span>'
                   f'<span class="chip g" style="font-size:52px">✓</span></div>' for i, (txt, _) in enumerate(L["items"]))
    js = "".join(pop(f"#{lid}-k{i}", max(t_in + 0.14, loc(t))) for i, (_, t) in enumerate(L["items"]))
    for _, t in L["items"]:
        ctx.sfx("pop", st + max(t_in + 0.14, loc(t)))
    html_ = f"""<div class="card">{SEL}
      <div class="kicker">{_t(L.get("kicker", ""))}</div>
      <div class="title">{_t(L.get("title", ""))}</div>
      <div style="margin-top:40px">{rows}</div>
    </div>"""
    return html_, js, ""


# ------------------------------------------------------------------ before / after slider
def layer_compare(ctx, lid, L, st):
    loc = lambda t: round(ctx.m(t) - st, 3)
    t_in, at = loc(L["in"]), loc(L["at"])
    l, r = L["left"], L["right"]
    html_ = f"""<div class="hdr">{html_limitado(L.get("header", ""))}</div>
      <div class="cmp">
        <div class="side l"><div class="lab">{_t(l["label"])}</div><div class="big" style="color:{ctx.RED}">{_t(l["big"])}</div><div class="sub">{_t(l.get("sub", ""))}</div></div>
        <div class="side r" id="{lid}-r"><div class="lab">{_t(r["label"])}</div><div class="big" style="color:{ctx.GREEN}">{_t(r["big"])}</div><div class="sub">{_t(r.get("sub", ""))}</div>
          <div class="sub" style="font-size:28px;margin-top:10px;text-align:center">{_t(r.get("sub2", ""))}</div></div>
        <div class="handle" id="{lid}-h"><b></b></div>
      </div>"""
    js = (f'tl.fromTo("#{lid} .cmp",{{y:50,scale:.92}},{{y:0,scale:1,duration:.26,ease:"back.out(1.6)"}},{t_in:.3f});'
          f'tl.fromTo("#{lid} .hdr",{{y:-20,opacity:0}},{{y:0,opacity:1,duration:.2}},{t_in:.3f});'
          f'tl.fromTo("#{lid}-r",{{clipPath:"inset(0 0 0 100%)"}},{{clipPath:"inset(0 0 0 0%)",duration:.7,ease:"power3.inOut"}},{at:.3f});'
          f'tl.fromTo("#{lid}-h",{{x:860}},{{x:430,duration:.7,ease:"power3.inOut"}},{at:.3f});')
    css = f"""
  .cmp {{ position:absolute; left:110px; top:370px; width:860px; height:610px; border-radius:24px; overflow:hidden;
          box-shadow:0 24px 60px rgba(0,0,0,.2); background:#fff; }}
  .side {{ position:absolute; top:0; height:100%; width:430px; display:flex; flex-direction:column; align-items:center; justify-content:center; }}
  .side.l {{ left:0; background:#FFF1F0; }}
  .side.r {{ left:430px; background:#ECFDF3; }}
  .lab {{ font-size:36px; font-weight:900; color:#555; }}
  .big {{ font-size:92px; font-weight:900; letter-spacing:-.04em; }}
  .sub {{ font-size:32px; font-weight:700; color:#666; }}
  .handle {{ position:absolute; left:0; top:0; width:6px; height:100%; background:{ctx.BLUE}; margin-left:-3px; }}
  .handle b {{ position:absolute; left:-19px; top:283px; width:44px; height:44px; border-radius:22px; background:{ctx.BLUE}; border:5px solid #fff; }}"""
    return html_, js, css


LAYERS = {"window": layer_window, "invoice": layer_invoice, "counter": layer_counter, "logos": layer_logos,
          "signup": layer_signup, "terminal": layer_terminal, "checklist": layer_checklist, "compare": layer_compare}
CARD_TYPES = {"invoice", "counter", "signup", "terminal", "checklist"}
