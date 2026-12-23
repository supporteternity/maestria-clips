"""PARCHE Maestria Clips (2026-12-14): gráficos animados del reel, adaptados de piezas del catálogo de HyperFrames.

Origen (npx hyperframes add …, hyperframes@0.10.10), recortadas y pasadas a 1080×1920, al formato de escena del motor
(<template>, #root transparente) y sin red (GSAP va en línea en index.html):
  nota   <- lt-dark-card      (tarjeta oscura, subrayado de acento que se dibuja, sube desde abajo)
  dato   <- mk-progress-stat  (número grande que cuenta, etiqueta y barra que se llena con la misma curva)
  lista  <- mk-specs-list     (filas que entran escalonadas con su barra, sobre un velo oscuro)
  golpe  <- headline-slam     (palabra que cae a escala, aterriza con tres fotogramas de sacudida)
  icono  <- spring-pop        (salta con back.out(1.7): pasa una vez de su tamaño y se asienta)
  versus <- success-check     (✗ y ✓ que aparecen con giro y desenfoque, el bueno se queda)
  objeto3d: vídeo de Blender (motores/objeto3d, fondo transparente) que salta sobre la cabeza, como el icono
  imagen <- spring-pop: tarjeta con una foto, una captura o el logo (solo la pone una edición, desde el chat; 23-dic)

D6 (20-dic), spec.trazo = "mano" (estilo.TRAZOS): adaptadas de las hw-* del catálogo (Apache-2.0) con trazos de
estilo.trazo_*: el dato va rodeado con un círculo (hw-callout-circle), el versus tacha y subraya (hw-underline), la nota y
el golpe llevan un subrayado, el icono una flecha (hw-arrow) y los textos cortos van en Caveat. Un `dato` con €, $ o £
en el sufijo cuenta dinero y suelta monedas (apple-money-count), con trazo limpio o a mano.

Spec: `graficos_clip` = [{tipo, t (segundo del clip original), dur, …campos}]. Todo se sanea aquí: textos escapados,
números acotados, tipos de una lista cerrada; lo que se pisa o cae en el gancho o en el cierre se descarta.
"""
import html
import math
import os
import random
import re

try:  # dentro del paquete reelkit (ejecutar.py) o con kit/engine en sys.path (build.py)
    from . import estilo
except ImportError:
    import estilo

TIPOS = ("nota", "dato", "lista", "golpe", "icono", "versus", "objeto3d", "imagen")
GANCHO_3D = 380  # alto del objeto 3D del gancho encima del texto (px)
GANCHO_3D_ABAJO = 560  # abajo hay más sitio: más grande (el dueño lo pidió, 14-dic)
_ARCHIVO_3D = re.compile(r"^assets/3d/obj3d_\d{1,2}\.webm$")
# Mientras salen, no hay subtítulo: el gráfico dice la frase (y la nota ocupa la franja del subtítulo).
TAPAN_SUBTITULO = ("nota", "lista", "golpe")
CAMPOS = {"nota": {"titulo": 40, "texto": 90, "resalta": 30}, "dato": {"sufijo": 4, "etiqueta": 40},
          "lista": {"titulo": 40}, "golpe": {"palabra": 16}, "icono": {"emoji": 8, "texto": 24},
          "versus": {"malo": 24, "bueno": 24}, "objeto3d": {"texto": 24}, "imagen": {"texto": 40}}
SONIDO = {"nota": "window", "lista": "window", "golpe": "impact", "icono": "hlpop", "versus": "hlpop", "dato": "hlpop",
          "objeto3d": "hlpop", "imagen": "hlpop"}

_ARCHIVO_IMAGEN = re.compile(r"^assets/imagenes/imagen_\d{1,2}\.png$")
MARCO_IMAGEN = 12
ANCHO_IMAGEN, ALTO_IMAGEN = 900, 600  # lo más que ocupa la foto (px)
ALTO_TEXTO_IMAGEN = 146  # el texto de debajo, con dos renglones y su separación


MONEDAS = "€$£"
N_MONEDAS = 12
TACHADO_MANO_MAX = 14  # letras que caben en una línea del versus a 60 px de Caveat (columna de ~416 px)


def es_dinero(x):
    return x["tipo"] == "dato" and any(c in x["sufijo"] for c in MONEDAS)


def _golpe_dinero(D):
    """Segundo de la escena en que la cuenta acaba y saltan las monedas (antes si el gráfico es corto)."""
    return round(min(1.4, max(0.2, D - 1.0)), 3)


def _svg(pid, d, color, w, h, estilo_css, grosor=7):
    """SVG que se estira a su caja (preserveAspectRatio none) sin engordar el trazo."""
    path = estilo.path_mano(pid, d, color, grosor).replace("/>", ' vector-effect="non-scaling-stroke"/>')
    return (f'<svg aria-hidden="true" viewBox="0 0 {w} {h}" preserveAspectRatio="none" style="{estilo_css};overflow:visible">'
            f'{path}</svg>')


def _txt(v, n):
    return html.escape(str(v if isinstance(v, (str, int, float)) else "").strip()[:n])


def _num(v, lo, hi, defecto):
    if isinstance(v, bool) or not isinstance(v, (int, float)) or v != v:
        return defecto
    return min(hi, max(lo, v))


def _medidas_png(ruta):
    """(ancho, alto) de la cabecera de un PNG; None si no lo es."""
    try:
        with open(ruta, "rb") as f:
            b = f.read(24)
    except OSError:
        return None
    if len(b) < 24 or b[:8] != b"\x89PNG\r\n\x1a\n":
        return None
    w, h = int.from_bytes(b[16:20], "big"), int.from_bytes(b[20:24], "big")
    return (w, h) if w and h else None


def sitio_de_la_imagen(x, ctx, E):
    """(top, ancho, alto) de la foto: en el hueco de más arriba en el que cabe bien, entre la barra de Instagram y la zona
    segura, sin pisar el subtítulo, el rótulo ni el aviso del cierre. Encoge sin deformarse si el hueco es bajo."""
    ocupadas = [estilo.zona_subtitulos(E, ctx)]
    if E.get("rotulo"):
        R, top = estilo.sitio_del_rotulo(E, ctx, E["rotulo"])
        ocupadas.append((top, top + estilo.alto_rotulo(R)))
    if isinstance(ctx.spec.get("teaser"), dict) and estilo.cierre_activo(ctx.spec):
        top = estilo.sitio_del_aviso(E, ctx, 1162)  # el sitio de #teaser en build.py (BT + 22)
        ocupadas.append((top, top + estilo.ALTO_AVISO))
    if not E["sin_barra"]:
        ocupadas.append((262, 270))  # #prog en build.py: la barra de progreso cruzaba la foto
    huecos, y = [], 140
    for a, b in sorted(o for o in ocupadas if o):
        huecos.append((y, a - 20))
        y = max(y, b + 20)
    huecos.append((y, estilo.ZONA_SEGURA))
    resto = 2 * MARCO_IMAGEN + (ALTO_TEXTO_IMAGEN if x["texto"] else 0)
    a, b = next((h for h in huecos if h[1] - h[0] - resto >= 360), None) or max(huecos, key=lambda h: h[1] - h[0])
    w, h = x["medidas"]
    escala = min(ANCHO_IMAGEN / w, min(ALTO_IMAGEN, max(80, b - a - resto)) / h)
    return int(a), max(1, round(w * escala)), max(1, round(h * escala))


def leer(spec, ctx, t_cta, fin_gancho):
    """Lista saneada de gráficos con `st` (segundo del reel) y `dur`. [] si el spec no trae `graficos_clip`."""
    crudos = spec.get("graficos_clip") if isinstance(spec, dict) else None
    if not isinstance(crudos, list):
        return []
    out = []
    for g in crudos[:20]:
        if not isinstance(g, dict) or g.get("tipo") not in TIPOS or _num(g.get("t"), 0, 1e6, None) is None:
            continue
        tipo = g["tipo"]
        x = {"tipo": tipo, "st": round(ctx.m(g["t"]), 3), "dur": round(_num(g.get("dur"), 1.2, 5, 3), 3)}
        for campo, n in CAMPOS[tipo].items():
            x[campo] = _txt(g.get(campo, ""), n)
        if tipo == "dato":
            x["valor"] = _num(g.get("valor"), 0, 1e9, 0)
        if tipo == "lista":
            items = [_txt(i, 40) for i in (g.get("items") if isinstance(g.get("items"), list) else []) if str(i).strip()]
            if not 2 <= len(items) <= 4:
                continue
            x["items"] = items
        if tipo in ("golpe",) and not x["palabra"] or tipo == "versus" and not (x["malo"] and x["bueno"]):
            continue
        if tipo == "objeto3d":  # solo el vídeo que la app hizo con Blender y copió a assets/3d
            archivo = g.get("archivo")
            if not isinstance(archivo, str) or not _ARCHIVO_3D.match(archivo) or not os.path.isfile(ctx.path(archivo)):
                continue
            x["archivo"] = archivo
        if tipo == "imagen":  # solo el PNG que prepara ejecutar.py (copiar_imagenes)
            archivo = g.get("archivo")
            if not isinstance(archivo, str) or not _ARCHIVO_IMAGEN.match(archivo):
                continue
            x["medidas"] = _medidas_png(ctx.path(archivo))
            if not x["medidas"]:
                continue
            x["archivo"] = archivo
        out.append(x)
    out.sort(key=lambda x: x["st"])
    # Claude da los tiempos en el reloj del clip; en el reel (sin silencios, x1,08) quedan más juntos. Antes de quitar un
    # gráfico que se pisa con el anterior o con el cierre, se acorta (el anterior o él mismo) si queda ≥ MIN_DUR (14-dic).
    MIN_DUR = 1.2
    limpio = []
    for x in out:
        if (fin_gancho is not None and x["st"] < fin_gancho) or x["st"] > t_cta - 0.2 - MIN_DUR:
            continue
        x["dur"] = round(min(x["dur"], t_cta - 0.2 - x["st"]), 3)
        if limpio:
            prev = limpio[-1]
            if x["st"] < prev["st"] + prev["dur"] + 0.3:
                nueva = round(x["st"] - 0.3 - prev["st"], 3)
                if nueva < MIN_DUR:
                    continue
                prev["dur"] = nueva
        limpio.append(x)
    return limpio


def del_gancho(spec, ctx, t0, fin):
    """Objeto 3D del gancho (spec.hook.archivo, 14-dic): el vídeo de Blender de t0 a fin, encima del texto del gancho
    (o debajo si el texto va muy arriba). Solo un assets/3d/obj3d_NN.webm que exista; si no, nada."""
    h = spec.get("hook") if isinstance(spec.get("hook"), dict) else {}
    archivo = h.get("archivo")
    if fin is None or not isinstance(archivo, str) or not _ARCHIVO_3D.match(archivo) or not os.path.isfile(ctx.path(archivo)):
        return []
    y = h.get("y") if isinstance(h.get("y"), (int, float)) and not isinstance(h.get("y"), bool) else 420
    y = min(900, max(250, int(y)))
    # Encima del texto, sin subir a la barra de Instagram (140 px). Si no caben 200 px, abajo (1040–1600): justo debajo del
    # texto tapaba la cara (prueba real 14-dic); mientras dura el gancho no hay subtítulo abajo.
    lado = min(GANCHO_3D, y - 20 - 140)
    top, lado = (y - 20 - lado, lado) if lado >= 200 else (1040, GANCHO_3D_ABAJO)
    return [{"tipo": "objeto3d", "st": round(t0, 3), "dur": round(fin - t0, 3), "texto": "", "archivo": archivo,
             "gancho": True, "top": top, "lado": lado}]


def sin_subtitulo(lista):
    return [(x["st"], x["st"] + x["dur"]) for x in lista if x["tipo"] in TAPAN_SUBTITULO]


def _familia(E):
    """Los gráficos son titulares: la letra de la marca si la hay, si no la del estilo (18-dic)."""
    return f"'{E['titular']}', Inter, sans-serif" if E and E.get("titular") else "Inter, sans-serif"


def _rebotes(D):
    """Repeticiones impares del vaivén del icono: con yoyo, acaba donde empezó."""
    n = max(1, int((D - 1.0) / 0.5))
    return n if n % 2 else n - 1


def _escena(cid, dur, css, body, js):
    return f"""<template>
  <style>
  #root {{ position:absolute; inset:0; overflow:hidden; }}{css}
  </style>
  <div id="root" data-composition-id="{cid}" data-width="1080" data-height="1920" data-layout-allow-overlap>
    {body}
  </div>
  <script>
    const tl = gsap.timeline({{ paused: true }});
    {js}
    tl.set("#root", {{ opacity: 0 }}, {dur - 0.02:.3f});
    window.__timelines["{cid}"] = tl;
  </script>
</template>
"""


def escena(x, cid, ctx, E):
    """(html de la escena) del gráfico x. Los colores salen de la marca (ctx.BLUE/GREEN/RED)."""
    t, D, F = x["tipo"], x["dur"], _familia(E)
    fin = D - 0.4
    mano = bool(E) and E.get("trazo") == "mano"
    FM = estilo.LETRA_MANO
    if t == "nota":  # lt-dark-card
        texto = x["texto"]
        if x["resalta"] and x["resalta"] in texto:
            texto = texto.replace(x["resalta"], f'<span class="hl">{x["resalta"]}</span>', 1)
        css = f"""
  #card {{ position:absolute; left:90px; right:90px; top:1110px; background:#16181d; border-radius:22px;
          padding:30px 40px 34px; box-shadow:0 18px 50px rgba(0,0,0,.45); font-family:{F}; }}
  #k {{ font-size:34px; font-weight:900; color:#aeb6c2; letter-spacing:.02em; text-transform:uppercase; }}
  #u {{ height:6px; background:{ctx.BLUE}; border-radius:3px; margin:14px 0 16px; transform-origin:0 50%; }}
  #tx {{ font-size:54px; font-weight:900; color:#fff; line-height:1.12; }}
  #tx .hl {{ color:{ctx.BLUE}; }}"""
        if mano:
            css += f"\n  #k {{ font-family:{FM}; font-size:50px; font-weight:700; text-transform:none; letter-spacing:0; color:#fff; }}"
        raya = (_svg("mu", estilo.trazo_linea(420, cid + "nota", 22), ctx.BLUE, 420, 22,
                     "display:block;width:420px;height:22px;margin:6px 0 10px") if mano else '<div id="u"></div>')
        body = f'<div id="card"><div id="k">{x["titulo"]}</div>{raya}<div id="tx">{texto}</div></div>'
        js = ('tl.fromTo("#card",{y:80,opacity:0},{y:0,opacity:1,duration:.5,ease:"power3.out"},.05);'
              'tl.fromTo("#k",{y:14,opacity:0},{y:0,opacity:1,duration:.45,ease:"power3.out"},.2);'
              + (estilo.js_mano("mu", .36, .5) if mano else 'tl.fromTo("#u",{scaleX:0},{scaleX:1,duration:.5,ease:"power4.out"},.36);')
              + 'tl.fromTo("#tx",{opacity:0},{opacity:1,duration:.45,ease:"power2.out"},.5);'
              f'tl.to("#card",{{y:30,opacity:0,duration:.35,ease:"power2.in"}},{fin:.3f});')
    elif t == "dato":  # mk-progress-stat
        v = x["valor"]
        entero = float(v).is_integer()
        css = f"""
  #g {{ position:absolute; left:0; right:0; top:220px; text-align:center; font-family:{F}; }}
  #n {{ font-size:200px; font-weight:900; line-height:1; letter-spacing:-.03em; color:#fff;
        text-shadow:0 6px 30px rgba(0,0,0,.55); font-variant-numeric:tabular-nums; }}
  #l {{ margin-top:6px; font-size:54px; font-weight:900; color:#fff; text-shadow:0 4px 18px rgba(0,0,0,.6); }}
  #tr {{ margin:26px auto 0; width:520px; height:12px; border-radius:6px; background:rgba(255,255,255,.25); overflow:hidden; }}
  #fi {{ width:100%; height:100%; background:{ctx.BLUE}; border-radius:6px; transform-origin:0 50%; }}"""
        dinero = es_dinero(x)
        cifra = '<div id="n">0</div>'
        if mano:  # hw-callout-circle: la cifra, rodeada; el ancho sale de lo largo que acaba siendo el número
            letras = len(f"{v:,.0f}" if entero else f"{v:,.1f}") + len(html.unescape(x["sufijo"]))
            ancho = min(1000, 120 * letras + 140)
            cifra = (f'<div id="nw" style="position:relative;display:inline-block;width:{ancho}px">{cifra}'
                     + _svg("mc", estilo.trazo_elipse(400, 200, cid + "dato"), ctx.BLUE, 400, 200,
                            "position:absolute;left:-20px;right:-20px;top:-40px;bottom:-40px;width:calc(100% + 40px);"
                            "height:calc(100% + 80px)", 8) + "</div>")
            css += f"\n  #l {{ font-family:{estilo.LETRA_MANO}; font-weight:700; font-size:70px; margin-top:34px; }}"
        barra = "" if mano or dinero else '<div id="tr"><div id="fi"></div></div>'
        monedas = ""
        if dinero:  # apple-money-count: al acabar la cuenta, el número da un golpe, se pone verde y saltan monedas
            r = random.Random(cid + "monedas")
            simbolo = next(c for c in x["sufijo"] if c in MONEDAS)
            monedas = "".join(f'<div class="mo" id="mo{i}">{simbolo}</div>' for i in range(N_MONEDAS))
            css += """
  .mo { position:absolute; left:50%; top:100px; width:68px; height:68px; margin:-34px 0 0 -34px; border-radius:34px;
        background:radial-gradient(circle at 35% 30%, #ffe58a, #f2b51c 60%, #b97f05); color:#7a4f00; opacity:0;
        font:900 36px/68px Inter, sans-serif; text-align:center; box-shadow:0 6px 16px rgba(0,0,0,.35); }"""
        body = f'<div id="g">{cifra}<div id="l">{x["etiqueta"]}</div>{barra}{monedas}</div>'
        fmt = "Math.round(o.v)" if entero else "o.v.toFixed(1)"
        suf = x["sufijo"].replace("\\", "").replace('"', "")
        js = ('tl.fromTo("#g",{opacity:0,y:28},{opacity:1,y:0,duration:.5,ease:"power3.out"},.05);'
              f'(function(){{const o={{v:0}};const el=document.querySelector("#n");el.textContent="0{suf}";'
              f'tl.to(o,{{v:{v},duration:1.2,ease:"power2.out",onUpdate:()=>{{el.textContent={fmt}.toLocaleString("es-ES")+"{suf}"}}}},.2);}})();'
              + ('' if not barra else 'tl.fromTo("#fi",{scaleX:0},{scaleX:1,duration:1.2,ease:"power2.out"},.2);')
              + (estilo.js_mano("mc", .7, .6) if mano else ""))
        if dinero:
            b = _golpe_dinero(D)
            js += (f'tl.fromTo("#n",{{scale:1.18}},{{scale:1,duration:.3,ease:"back.out(2)",immediateRender:false}},{b:.3f});'
                   f'tl.to("#n",{{color:"{ctx.GREEN}",duration:.2}},{b:.3f});')
            for i in range(N_MONEDAS):
                a = 2 * math.pi * i / N_MONEDAS + r.uniform(-0.2, 0.2)
                dist = r.uniform(300, 470)
                dx, dy, giro = round(dist * math.cos(a)), round(dist * math.sin(a) * 0.75), r.randint(-200, 200)
                js += (f'tl.fromTo("#mo{i}",{{x:0,y:0,scale:.2,opacity:0,rotation:0}},{{x:{dx},y:{dy},scale:1,opacity:1,'
                       f'rotation:{giro},duration:.55,ease:"power3.out"}},{b:.3f});'
                       f'tl.to("#mo{i}",{{y:{dy + 90},opacity:0,duration:.4,ease:"power2.in"}},{min(b + 0.6, fin):.3f});')
        js += f'tl.to("#g",{{opacity:0,y:-20,duration:.35,ease:"power2.in"}},{fin:.3f});'
    elif t == "lista":  # mk-specs-list
        filas = "".join(f'<div class="r" id="r{i}"><span class="c">✓</span><span>{it}</span><i class="b" id="b{i}"></i></div>'
                        for i, it in enumerate(x["items"]))
        css = f"""
  #vel {{ position:absolute; inset:0; background:rgba(8,9,12,.72); }}
  #col {{ position:absolute; left:90px; right:90px; top:520px; font-family:{F}; }}
  #ti {{ font-size:72px; font-weight:900; color:#fff; margin-bottom:34px; line-height:1.05; }}
  .r {{ position:relative; display:flex; align-items:center; gap:24px; font-size:58px; font-weight:900; color:#fff;
        padding:22px 0 26px; }}
  .c {{ display:inline-flex; align-items:center; justify-content:center; width:72px; height:72px; border-radius:36px;
        background:{ctx.BLUE}; color:{ctx.ON}; font-size:42px; flex:none; }}
  .b {{ position:absolute; left:0; right:0; bottom:0; height:4px; background:rgba(255,255,255,.18); transform-origin:0 50%; }}"""
        body = f'<div id="vel"></div><div id="col"><div id="ti">{x["titulo"]}</div>{filas}</div>'
        paso = min(0.45, (D - 1.2) / max(1, len(x["items"])))
        js = ('tl.fromTo("#vel",{opacity:0},{opacity:1,duration:.3,ease:"power2.out"},0);'
              'tl.fromTo("#ti",{opacity:0,y:30},{opacity:1,y:0,duration:.45,ease:"power3.out"},.1);'
              + "".join(f'tl.fromTo("#r{i}",{{opacity:0,x:-36}},{{opacity:1,x:0,duration:.5,ease:"power3.out"}},{0.35 + i * paso:.3f});'
                        f'tl.fromTo("#b{i}",{{scaleX:0}},{{scaleX:1,duration:.6,ease:"power2.inOut"}},{0.5 + i * paso:.3f});'
                        for i in range(len(x["items"])))
              + f'tl.to("#col",{{opacity:0,y:-20,duration:.35,ease:"power2.in"}},{fin:.3f});'
              f'tl.to("#vel",{{opacity:0,duration:.35,ease:"power2.in"}},{fin:.3f});')
    elif t == "golpe":  # headline-slam
        css = f"""
  #fo {{ position:absolute; inset:0; background:{ctx.BLUE}; }}
  #st {{ position:absolute; inset:0; display:flex; align-items:center; justify-content:center; }}
  #w {{ font-family:{F}; font-size:190px; font-weight:900; color:{ctx.ON}; letter-spacing:-.03em; text-transform:uppercase;
        text-align:center; line-height:.95; padding:0 50px; text-shadow:0 10px 0 rgba(0,0,0,.18); }}"""
        raya = (_svg("mu", estilo.trazo_linea(700, cid + "golpe", 40), ctx.ON, 700, 40,
                     "display:block;width:700px;height:40px;margin:14px auto 0", 12) if mano else "")
        body = f'<div id="fo"></div><div id="st"><div id="w">{x["palabra"]}{raya}</div></div>'
        js = ('tl.fromTo("#fo",{opacity:0},{opacity:1,duration:.08},0);'
              'tl.fromTo("#w",{scale:2.6,opacity:0},{scale:1,opacity:1,duration:.32,ease:"expo.out"},.04);'
              'tl.to("#st",{x:14,y:-8,duration:.033,ease:"power2.out"},.36);tl.to("#st",{x:-10,y:6,duration:.033},.393);'
              'tl.to("#st",{x:0,y:0,duration:.033},.426);'
              + (estilo.js_mano("mu", .5, .35) if mano else "") +
              f'tl.fromTo("#w",{{scale:1}},{{scale:1.05,duration:{max(0.1, D - 0.9):.3f},ease:"sine.inOut"}},.46);'
              f'tl.to("#w",{{y:-1400,duration:.3,ease:"power4.in"}},{D - 0.35:.3f});'
              f'tl.to("#fo",{{opacity:0,duration:.2}},{D - 0.22:.3f});')
    elif t == "icono":  # spring-pop
        css = f"""
  #ic {{ position:absolute; left:0; right:0; top:230px; text-align:center; font-family:{F}; }}
  #e {{ display:inline-block; font-size:170px; line-height:1; filter:drop-shadow(0 12px 24px rgba(0,0,0,.45)); }}
  #it {{ margin-top:10px; display:inline-block; font-size:50px; font-weight:900; color:{ctx.ON}; background:{ctx.BLUE};
         padding:8px 26px; border-radius:16px; }}"""
        texto = f'<br><div id="it">{x["texto"]}</div>' if x["texto"] else ""
        flecha = ""
        if mano and texto:  # hw-arrow: del texto sube al emoji (dibujada al revés: de abajo a la derecha hacia arriba)
            cuerpo, punta = estilo.trazo_flecha(190, 150, cid + "icono")
            flecha = (f'<svg aria-hidden="true" width="190" height="150" viewBox="0 0 190 150" style="position:absolute;'
                      f'left:calc(50% + 95px);top:70px;transform:scaleX(-1);overflow:visible">'
                      f'{estilo.path_mano("mf", cuerpo, "#fff", 7)}{estilo.path_mano("mp", punta, "#fff", 7)}</svg>')
            css += (f"\n  #it {{ font-family:{estilo.LETRA_MANO}; font-weight:700; font-size:62px; }}"
                    "\n  #ic svg {{ filter:drop-shadow(0 4px 10px rgba(0,0,0,.5)); }}".replace("{{", "{").replace("}}", "}"))
        body = f'<div id="ic"><div id="e">{x["emoji"] or "✨"}</div>{texto}{flecha}</div>'
        js = ('tl.fromTo("#e",{scale:.4},{scale:1,duration:.45,ease:"back.out(1.7)"},.05);'
              'tl.fromTo("#ic",{opacity:0},{opacity:1,duration:.2,ease:"power2.out"},.05);'
              + ('tl.fromTo("#it",{scale:.6,opacity:0},{scale:1,opacity:1,duration:.35,ease:"back.out(1.7)"},.25);' if texto else "")
              + (estilo.js_mano("mf", .55, .35) + estilo.js_mano("mp", .9, .15) if flecha else "")
              + f'tl.to("#e",{{y:-12,duration:.5,yoyo:true,repeat:{_rebotes(D)},ease:"sine.inOut"}},.6);'
              f'tl.to("#ic",{{opacity:0,scale:.8,duration:.3,ease:"power2.in"}},{fin:.3f});')
    elif t == "objeto3d":
        top, lado = (x["top"], x["lado"]) if x.get("gancho") else (80, 600)  # más grandes (dueño, 14-dic; antes 120, 520)
        if E and E.get("rotulo") and not x.get("gancho"):  # tapaba el título fijo (prueba real, 23-dic)
            top, lado, _ = sitio_de_la_imagen({**x, "medidas": (1, 1)}, ctx, E)
        css = f"""
  #ob {{ position:absolute; left:0; right:0; top:{top}px; text-align:center; font-family:{F}; }}
  #vw {{ display:inline-block; width:{lado}px; height:{lado}px; }}
  #v {{ width:{lado}px; height:{lado}px; }}
  #ot {{ display:inline-block; margin-top:-20px; font-size:50px; font-weight:900; color:{ctx.ON}; background:{ctx.BLUE};
         padding:8px 26px; border-radius:16px; }}"""
        texto = f'<br><div id="ot">{x["texto"]}</div>' if x["texto"] else ""
        body = (f'<div id="ob"><div id="vw"><video id="v" class="clip" data-start="0" data-duration="{min(D, 6):.3f}" '
                f'data-track-index="0" muted playsinline src="{x["archivo"]}"></video></div>{texto}</div>')
        js = ('tl.fromTo("#ob",{opacity:0},{opacity:1,duration:.15,ease:"power2.out"},0);'
              + ('tl.fromTo("#vw",{scale:.3},{scale:1,duration:.35,ease:"back.out(2.2)"},0);' if x.get("gancho") else "")
              + ('tl.fromTo("#ot",{scale:.6,opacity:0},{scale:1,opacity:1,duration:.35,ease:"back.out(1.7)"},.35);' if texto else "")
              + f'tl.to("#ob",{{opacity:0,scale:.85,duration:.3,ease:"power2.in"}},{fin:.3f});')
    elif t == "imagen":  # spring-pop
        top, w, h = sitio_de_la_imagen(x, ctx, E)
        css = f"""
  #im {{ position:absolute; left:0; right:0; top:{top}px; text-align:center; font-family:{F}; }}
  #ta {{ display:inline-block; padding:{MARCO_IMAGEN}px; background:#fff; border-radius:28px;
         box-shadow:0 18px 50px rgba(0,0,0,.5); }}
  #ft {{ display:block; width:{w}px; height:{h}px; border-radius:18px; }}
  #it {{ display:inline-block; max-width:900px; margin-top:14px; font-size:44px; line-height:1.15; font-weight:900;
         color:{ctx.ON}; background:{ctx.BLUE}; padding:8px 26px; border-radius:16px; }}"""
        texto = f'<br><div id="it">{x["texto"]}</div>' if x["texto"] else ""
        body = f'<div id="im"><div id="ta"><img id="ft" src="{x["archivo"]}" alt=""></div>{texto}</div>'
        js = ('tl.fromTo("#im",{opacity:0},{opacity:1,duration:.2,ease:"power2.out"},.05);'
              'tl.fromTo("#ta",{scale:.4},{scale:1,duration:.45,ease:"back.out(1.7)"},.05);'
              + ('tl.fromTo("#it",{scale:.6,opacity:0},{scale:1,opacity:1,duration:.35,ease:"back.out(1.7)"},.3);' if texto else "")
              + f'tl.to("#im",{{opacity:0,scale:.85,duration:.3,ease:"power2.in"}},{fin:.3f});')
    elif E and E.get("versus") == "partida":  # versus <- comparison-split (A4, graficos.versus "partida")
        css, body, js = _partida(x, ctx, F, fin, cid if mano else None)
    else:  # versus <- success-check
        css = f"""
  #vs {{ position:absolute; left:70px; right:70px; top:230px; display:flex; gap:28px; font-family:{F}; }}
  .p {{ flex:1; border-radius:24px; padding:26px 20px 28px; text-align:center; background:rgba(15,16,22,.82); }}
  .s {{ display:inline-flex; width:96px; height:96px; border-radius:48px; align-items:center; justify-content:center;
        font-size:60px; font-weight:900; color:#fff; }}
  #pm .s {{ background:{ctx.RED}; }} #pb .s {{ background:{ctx.GREEN}; }}
  .x {{ margin-top:14px; font-size:48px; font-weight:900; color:#fff; line-height:1.05; }}
  #pm .x {{ text-decoration:line-through; text-decoration-color:{ctx.RED}; text-decoration-thickness:6px; }}"""
        malo, bueno = x["malo"], x["bueno"]
        if mano:  # hw-underline: el malo se tacha y el bueno se subraya, a mano
            css = css.replace(f"\n  #pm .x {{ text-decoration:line-through; text-decoration-color:{ctx.RED}; "
                              "text-decoration-thickness:6px; }", "")
            mcss, malo, bueno = _versus_mano(x, ctx, cid, "#pm")
            css += mcss
        body = (f'<div id="vs"><div class="p" id="pm"><div class="s">✗</div><div class="x">{malo}</div></div>'
                f'<div class="p" id="pb"><div class="s">✓</div><div class="x">{bueno}</div></div></div>')
        js = ('tl.fromTo("#pm",{opacity:0,scale:.72,rotation:-8,filter:"blur(7px)"},{opacity:1,scale:1,rotation:0,filter:"blur(0px)",duration:.4,ease:"back.out(1.7)"},.05);'
              'tl.fromTo("#pb",{opacity:0,scale:.72,rotation:8,filter:"blur(7px)"},{opacity:1,scale:1,rotation:0,filter:"blur(0px)",duration:.4,ease:"back.out(1.7)"},.55);'
              'tl.to("#pm",{opacity:.45,scale:.92,duration:.3,ease:"power2.out"},1.0);'
              'tl.to("#pb",{scale:1.08,duration:.3,ease:"back.out(2)"},1.0);'
              + ((estilo.js_mano("mt", .5, .35) if 'id="mt"' in malo else "") + estilo.js_mano("ms", 1.05, .4) if mano else "") +
              f'tl.to("#vs",{{opacity:0,y:-20,duration:.3,ease:"power2.in"}},{fin:.3f});')
    return _escena(cid, D, css, body, js)


# comparison-split en vertical: el panel mide 940 px y la raya se para en la mitad (split 50 de la pieza).
PARTIDA_ANCHO = 940


def _versus_mano(x, ctx, cid, malo_sel):
    """hw-underline en el versus: (css, malo, bueno) con Caveat, el malo tachado y el bueno subrayado a mano."""
    malo, bueno = x["malo"], x["bueno"]
    css = (f"\n  .x {{ position:relative; display:inline-block; font-family:{estilo.LETRA_MANO}; font-weight:700; "
           "font-size:60px; }")
    # El tachado a mano es una sola raya: un texto largo (dos líneas) se tacha con CSS, línea a línea.
    if len(html.unescape(malo)) > TACHADO_MANO_MAX:
        css += (f"\n  {malo_sel} .x {{ text-decoration:line-through; text-decoration-color:{ctx.RED}; "
                "text-decoration-thickness:6px; }")
    else:
        malo += _svg("mt", estilo.trazo_linea(300, cid + "malo", 24), ctx.RED, 300, 24,
                     "position:absolute;left:-6%;top:38%;width:112%;height:24px", 8)
    bueno += _svg("ms", estilo.trazo_linea(300, cid + "bueno", 24), ctx.GREEN, 300, 24,
                  "position:absolute;left:-4%;bottom:-14px;width:108%;height:24px", 8)
    return css, malo, bueno


def _partida(x, ctx, F, fin, mano_cid=None):
    """comparison-split: el malo, apagado, ocupa todo el panel; el bueno, vivo, lo barre desde la izquierda hasta la mitad
    con la raya y su tirador encima. Tiempos de la pieza (entra 0,3 s, el barrido aterriza en 1,3 s) acortados si el
    gráfico dura poco; luego se queda quieto hasta salir."""
    mitad = PARTIDA_ANCHO // 2
    llega = min(1.3, max(0.6, fin - 0.1))
    css = f"""
  #cs {{ position:absolute; left:70px; top:230px; width:{PARTIDA_ANCHO}px; height:420px; border-radius:24px; overflow:hidden;
         font-family:{F}; box-shadow:0 24px 60px rgba(0,0,0,.35); }}
  .cp {{ position:absolute; inset:0; }}
  .cl {{ position:absolute; top:0; bottom:0; width:{mitad}px; display:flex; flex-direction:column; align-items:center;
         justify-content:center; text-align:center; padding:0 26px; }}
  #csm {{ background:rgba(15,16,22,.86); }} #csm .cl {{ right:0; color:rgba(255,255,255,.55); }}
  #csb {{ background:{ctx.GREEN}; }} #csb .cl {{ left:0; color:{estilo.texto_sobre(ctx.GREEN)}; }}
  .s {{ display:inline-flex; width:96px; height:96px; border-radius:48px; align-items:center; justify-content:center;
        font-size:60px; font-weight:900; color:#fff; }}
  #csm .s {{ background:{ctx.RED}; opacity:.6; }} #csb .s {{ background:rgba(0,0,0,.22); }}
  .x {{ margin-top:14px; font-size:48px; font-weight:900; line-height:1.05; }}
  #csm .x {{ text-decoration:line-through; text-decoration-color:{ctx.RED}; text-decoration-thickness:6px; }}
  #csd {{ position:absolute; left:-4px; top:0; bottom:0; width:8px; background:#fff; box-shadow:0 0 18px rgba(0,0,0,.45); }}
  #csd b {{ position:absolute; left:-24px; top:182px; width:56px; height:56px; border-radius:28px; background:#fff;
           border:6px solid #07111f; }}"""
    malo, bueno, mano_js = x["malo"], x["bueno"], ""
    if mano_cid is not None:  # D6 a mano: tachado cuando el panel ya está, subrayado cuando el barrido aterriza
        css = css.replace(f"\n  #csm .x {{ text-decoration:line-through; text-decoration-color:{ctx.RED}; "
                          "text-decoration-thickness:6px; }", "")
        mcss, malo, bueno = _versus_mano(x, ctx, mano_cid, "#csm")
        css += mcss
        mano_js = (estilo.js_mano("mt", .35, .35) if 'id="mt"' in malo else "") + estilo.js_mano("ms", llega, .4)
    body = (f'<div id="cs"><div class="cp" id="csm"><div class="cl"><div class="s">✗</div><div class="x">{malo}</div></div></div>'
            f'<div class="cp" id="csb"><div class="cl"><div class="s">✓</div><div class="x">{bueno}</div></div></div>'
            f'<div id="csd" data-layout-allow-overflow><b></b></div></div>')
    js = ('tl.fromTo("#cs",{opacity:0,y:30},{opacity:1,y:0,duration:.3,ease:"power3.out"},0);'
          f'tl.fromTo("#csb",{{clipPath:"inset(0 100% 0 0)"}},{{clipPath:"inset(0 50% 0 0)",duration:{llega - 0.3:.3f},'
          f'ease:"power3.inOut"}},.3);'
          f'tl.fromTo("#csd",{{x:0}},{{x:{mitad},duration:{llega - 0.3:.3f},ease:"power3.inOut"}},.3);'
          + mano_js + f'tl.to("#cs",{{opacity:0,duration:.3,ease:"power2.in"}},{fin:.3f});')
    return css, body, estilo.pieza("partida") + js


def montar(lista, ctx, E):
    """[(cid, st, dur, html)] y registra el sonido de cada gráfico."""
    out = []
    for i, x in enumerate(lista):
        cid = f"g{i}"
        if not x.get("gancho"):  # el objeto 3D del gancho entra con el gancho, que ya suena (impact): sin doble sonido
            ctx.sfx(SONIDO[x["tipo"]], x["st"] + 0.05)
            if es_dinero(x):  # D6: suenan las monedas cuando saltan
                ctx.sfx("coin", x["st"] + _golpe_dinero(x["dur"]))
        out.append((cid, x["st"], x["dur"], escena(x, cid, ctx, E)))
    return out
