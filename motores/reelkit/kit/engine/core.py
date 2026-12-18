"""ReelKit core: spec loading, time map, shared CSS and GSAP helpers.

Every time in a spec is written on the ORIGINAL recording's clock (seconds, as the
transcript shows them). Ctx.m(t) maps it onto the tightened footage (silences cut,
sped up) that the HyperFrames project plays.
"""
import html, json, os, re

# PARCHE Maestria Clips (seguridad A8): los campos que spec.md documenta como HTML (`header`, `teaser.html`, `unit_html`,
# `note_html`) solo admiten las etiquetas que usan los estilos: <b>, </b>, <span>, <span class="…"> y </span>.
_ETIQUETA = re.compile(r"<[^<>]*>")
_PERMITIDA = re.compile(r'<b>|</b>|<span>|<span class="[A-Za-z0-9 _-]*">|</span>')
_AMP_SUELTO = re.compile(r"&(?!(?:[A-Za-z][A-Za-z0-9]*|#[0-9]+|#[xX][0-9A-Fa-f]+);)")


def _texto_html(t):
    return _AMP_SUELTO.sub("&amp;", t).replace("<", "&lt;").replace(">", "&gt;")


def html_limitado(v):
    """Deja las etiquetas permitidas y saca todo lo demás como texto (las entidades como &amp; o &nbsp; se respetan)."""
    s, fuera, i = str(v), [], 0
    for m in _ETIQUETA.finditer(s):
        fuera.append(_texto_html(s[i:m.start()]))
        fuera.append(m.group() if _PERMITIDA.fullmatch(m.group()) else _texto_html(m.group()))
        i = m.end()
    fuera.append(_texto_html(s[i:]))
    return "".join(fuera)

W, H = 1080, 1920
_LOGO = re.compile(r"assets/brand/logo\.(?:png|jpg|jpeg|webp)")


def logo_cierre(ctx, top, at):
    """PARCHE Maestria Clips: el logo de la marca en el cierre, solo (sin tarjeta), centrado a `top` px y entrando en
    `at` (reloj de la escena). Sin logo, ("", "", "")."""
    if not ctx.LOGO:
        return "", "", ""
    body = (f'<div id="cta-logo-fila" style="position:absolute;left:0;top:{top}px;width:{W}px;text-align:center">'
            f'<div id="cta-logo"><img src="{ctx.LOGO}" alt=""></div></div>')
    # Sin recuadro: contorno fino claro + oscuro y halo claro + sombra oscura suaves; así se lee un logo blanco sobre
    # fondo claro y uno oscuro sobre fondo oscuro (probado sobre gris claro, gris medio y casi negro).
    css = ("\n  #cta-logo { display:inline-block; opacity:0; }"
           "\n  #cta-logo img { display:block; height:96px; max-width:420px; object-fit:contain;"
           " filter:drop-shadow(0 0 1.5px rgba(255,255,255,.9)) drop-shadow(0 0 1.5px rgba(0,0,0,.75))"
           " drop-shadow(0 0 12px rgba(255,255,255,.35)) drop-shadow(0 6px 16px rgba(0,0,0,.45)); }")
    js = f'tl.fromTo("#cta-logo",{{y:-40,opacity:0}},{{y:0,opacity:1,duration:.35,ease:"back.out(1.6)"}},{max(at, 0):.3f});'
    return body, js, css


class Ctx:
    def __init__(self, spec_path):
        self.spec_path = os.path.abspath(spec_path)
        self.proj = os.path.dirname(self.spec_path)
        self.spec = json.load(open(self.spec_path))
        b = self.spec.get("brand", {})
        self.BLUE = b.get("accent", "#1F7AF5")
        self.GREEN = b.get("good", "#16A34A")
        self.RED = b.get("bad", "#E5322D")
        self.INK = b.get("ink", "#111111")
        # PARCHE Maestria Clips (logo en el cierre, 2026-12-14): solo el archivo que copia el motor; nada de rutas del spec.
        logo = b.get("logo")
        self.LOGO = logo if isinstance(logo, str) and _LOGO.fullmatch(logo) else None
        seg = json.load(open(self.path(self.spec.get("segments", "segments.json"))))
        self.SP, self.SEGS = seg["speed"], seg["segments"]
        self.DUR = round(self.m(self.SEGS[-1][1]) - 0.05, 2)
        self.audio = []        # <audio> tags
        self.sfx_events = []   # (kind, t_mapped, extra)
        self.clicks = []       # mapped times of cursor clicks
        self.fulls = []        # mapped (a, b) where a full-screen window hides the presenter
        self._seed = [7]

    def path(self, rel):
        return rel if os.path.isabs(rel) else os.path.join(self.proj, rel)

    def m(self, t):
        o = 0.0
        for a, b in self.SEGS:
            if t < a:
                return round(o, 3)
            if t <= b:
                return round(o + (t - a) / self.SP, 3)
            o += (b - a) / self.SP
        return round(o, 3)

    def rnd(self):
        self._seed[0] = (self._seed[0] * 1103515245 + 12345) % 2147483648
        return self._seed[0] / 2147483648

    def sfx(self, kind, t, **kw):
        self.sfx_events.append((kind, t, kw))

    # ---------------------------------------------------------------- shared look
    def card_css(self):
        B, G, INK = self.BLUE, self.GREEN, self.INK
        return f"""
  #root {{ position:absolute; inset:0; font-family:Inter, sans-serif; color:{INK}; }}
  .layer {{ position:absolute; inset:0; opacity:0; }}
  .card {{ position:absolute; left:110px; top:300px; width:860px; height:690px; background:#fff;
          border:1px solid #E2E2E2; border-radius:26px; box-shadow:0 22px 50px rgba(0,0,0,.14);
          padding:44px 48px; overflow:visible; }}
  .sel {{ position:absolute; inset:-12px; border:3px solid {B}; border-radius:30px; pointer-events:none; }}
  .h {{ position:absolute; width:18px; height:18px; background:#fff; border:3px solid {B}; border-radius:3px; }}
  .h.tl {{ left:-10px; top:-10px; }} .h.tr {{ right:-10px; top:-10px; }}
  .h.bl {{ left:-10px; bottom:-10px; }} .h.br {{ right:-10px; bottom:-10px; }}
  .kicker {{ font-size:34px; font-weight:700; color:#6B6F76; }}
  .title {{ font-size:74px; font-weight:900; letter-spacing:-.02em; margin-top:8px; line-height:1.05; }}
  .chip {{ display:inline-block; background:{B}; color:#fff; font-weight:900; border-radius:10px; padding:4px 16px; }}
  .chip.g {{ background:{G}; }}
  .chip.dark {{ background:#111; }}
  .chip.line {{ background:#fff; color:#111; border:3px solid #111; }}
  .row {{ display:flex; justify-content:space-between; align-items:center; font-size:46px; font-weight:700;
         padding:26px 0; border-bottom:2px solid #EFEFEF; }}
  .hl2 {{ position:absolute; border:4px solid {B}; border-radius:8px; opacity:0; }}
  .hl2 i, .hl i {{ position:absolute; width:14px; height:14px; background:#fff; border:3px solid {B}; border-radius:3px; }}
  .hdr {{ position:absolute; left:0; top:296px; width:{W}px; text-align:center; font-size:50px; font-weight:900;
          letter-spacing:-.02em; color:{INK}; }}
  .hdr .k {{ display:inline-block; background:{B}; color:#fff; border-radius:10px; padding:0 14px 4px; }}
  .hdr .k.g {{ background:{G}; }}
  .hdr img {{ height:64px; vertical-align:middle; border-radius:12px; margin-top:-8px; }}
  .win {{ position:absolute; left:40px; top:370px; width:1000px; background:#fff; border-radius:18px; overflow:hidden;
          box-shadow:0 24px 60px rgba(0,0,0,.2); border:1px solid #DADADA; }}
  .bar {{ height:46px; background:#F3F3F3; border-bottom:1px solid #E2E2E2; display:flex; align-items:center; padding:0 16px; gap:8px; }}
  .dot {{ width:14px; height:14px; border-radius:7px; }}
  .url {{ margin-left:16px; flex:1; height:30px; border-radius:8px; background:#fff; border:1px solid #E2E2E2; font-size:20px;
          color:#555; display:flex; align-items:center; padding:0 12px; font-family:Inter, sans-serif; }}
  .vp {{ position:relative; width:1000px; overflow:hidden; background:#fff; }}
  .cam {{ position:absolute; inset:0; transform-origin:50% 50%; }}
  .pg {{ position:absolute; left:0; top:0; width:1920px; transform-origin:0 0; }}
  .hl {{ position:absolute; border:4px solid {B}; border-radius:6px; opacity:0; box-shadow:0 0 0 3000px rgba(15,17,21,.42); }}
  .cur {{ position:absolute; left:0; top:0; width:46px; height:46px; z-index:40; opacity:0; }}
  .ring {{ position:absolute; left:-22px; top:-22px; width:44px; height:44px; border-radius:22px; border:4px solid {B}; opacity:0; }}
"""


SEL = '<div class="sel"><div class="h tl"></div><div class="h tr"></div><div class="h bl"></div><div class="h br"></div></div>'
HANDLES = ('<i style="left:-9px;top:-9px"></i><i style="right:-9px;top:-9px"></i>'
           '<i style="left:-9px;bottom:-9px"></i><i style="right:-9px;bottom:-9px"></i>')
CURSOR_SVG = ('<svg viewBox="0 0 24 24" width="46" height="46"><path d="M3 2 L3 19 L8 14.5 L11.5 22 L14.5 20.6 L11 13.3 L17.5 13.3 Z" '
              'fill="#111" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>')


def scene_html(ctx, cid, body, js, css=""):
    return f"""<template>
  <style>{ctx.card_css()}{css}
  </style>
  <div id="root" data-composition-id="{cid}" data-width="{W}" data-height="{H}">
    {body}
  </div>
  <script>
    const tl = gsap.timeline({{ paused: true }});
    {js}
    window.__timelines["{cid}"] = tl;
  </script>
</template>
"""


def pop(sel, t, ease="back.out(2.2)"):
    return f'tl.fromTo("{sel}",{{scale:0,opacity:0}},{{scale:1,opacity:1,duration:.26,ease:"{ease}"}},{t:.3f});'


def counter(sel, frm, to, t, d, fmt):
    return (f'(function(){{const o={{v:{frm}}};const el=document.querySelector("{sel}");const f={fmt};'
            f'el.textContent=f({frm});tl.to(o,{{v:{to},duration:{d},ease:"power2.out",'
            f'onUpdate:()=>{{el.textContent=f(o.v)}}}},{t:.3f});}})();')


def shake(sel, t, amp=14, n=6):
    out, step = [], 0.035
    for i in range(n):
        dx = amp * (1 - i / n) * (1 if i % 2 == 0 else -1)
        out.append(f'tl.to("{sel}",{{x:{dx:.1f},y:{-dx * .5:.1f},duration:{step},ease:"none"}},{t + i * step:.3f});')
    out.append(f'tl.to("{sel}",{{x:0,y:0,duration:{step},ease:"none"}},{t + n * step:.3f});')
    return "".join(out)
