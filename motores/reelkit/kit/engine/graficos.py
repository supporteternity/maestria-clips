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

Spec: `graficos_clip` = [{tipo, t (segundo del clip original), dur, …campos}]. Todo se sanea aquí: textos escapados,
números acotados, tipos de una lista cerrada; lo que se pisa o cae en el gancho o en el cierre se descarta.
"""
import html
import os
import re

TIPOS = ("nota", "dato", "lista", "golpe", "icono", "versus", "objeto3d")
GANCHO_3D = 380  # alto del objeto 3D del gancho encima del texto (px)
GANCHO_3D_ABAJO = 560  # abajo hay más sitio: más grande (el dueño lo pidió, 14-dic)
_ARCHIVO_3D = re.compile(r"^assets/3d/obj3d_\d{1,2}\.webm$")
# Mientras salen, no hay subtítulo: el gráfico dice la frase (y la nota ocupa la franja del subtítulo).
TAPAN_SUBTITULO = ("nota", "lista", "golpe")
CAMPOS = {"nota": {"titulo": 40, "texto": 90, "resalta": 30}, "dato": {"sufijo": 4, "etiqueta": 40},
          "lista": {"titulo": 40}, "golpe": {"palabra": 16}, "icono": {"emoji": 8, "texto": 24},
          "versus": {"malo": 24, "bueno": 24}, "objeto3d": {"texto": 24}}
SONIDO = {"nota": "window", "lista": "window", "golpe": "impact", "icono": "hlpop", "versus": "hlpop", "dato": "hlpop",
          "objeto3d": "hlpop"}


def _txt(v, n):
    return html.escape(str(v if isinstance(v, (str, int, float)) else "").strip()[:n])


def _num(v, lo, hi, defecto):
    if isinstance(v, bool) or not isinstance(v, (int, float)) or v != v:
        return defecto
    return min(hi, max(lo, v))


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
        body = f'<div id="card"><div id="k">{x["titulo"]}</div><div id="u"></div><div id="tx">{texto}</div></div>'
        js = ('tl.fromTo("#card",{y:80,opacity:0},{y:0,opacity:1,duration:.5,ease:"power3.out"},.05);'
              'tl.fromTo("#k",{y:14,opacity:0},{y:0,opacity:1,duration:.45,ease:"power3.out"},.2);'
              'tl.fromTo("#u",{scaleX:0},{scaleX:1,duration:.5,ease:"power4.out"},.36);'
              'tl.fromTo("#tx",{opacity:0},{opacity:1,duration:.45,ease:"power2.out"},.5);'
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
        body = f'<div id="g"><div id="n">0</div><div id="l">{x["etiqueta"]}</div><div id="tr"><div id="fi"></div></div></div>'
        fmt = "Math.round(o.v)" if entero else "o.v.toFixed(1)"
        suf = x["sufijo"].replace("\\", "").replace('"', "")
        js = ('tl.fromTo("#g",{opacity:0,y:28},{opacity:1,y:0,duration:.5,ease:"power3.out"},.05);'
              f'(function(){{const o={{v:0}};const el=document.querySelector("#n");el.textContent="0{suf}";'
              f'tl.to(o,{{v:{v},duration:1.2,ease:"power2.out",onUpdate:()=>{{el.textContent={fmt}.toLocaleString("es-ES")+"{suf}"}}}},.2);}})();'
              'tl.fromTo("#fi",{scaleX:0},{scaleX:1,duration:1.2,ease:"power2.out"},.2);'
              f'tl.to("#g",{{opacity:0,y:-20,duration:.35,ease:"power2.in"}},{fin:.3f});')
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
        body = f'<div id="fo"></div><div id="st"><div id="w">{x["palabra"]}</div></div>'
        js = ('tl.fromTo("#fo",{opacity:0},{opacity:1,duration:.08},0);'
              'tl.fromTo("#w",{scale:2.6,opacity:0},{scale:1,opacity:1,duration:.32,ease:"expo.out"},.04);'
              'tl.to("#st",{x:14,y:-8,duration:.033,ease:"power2.out"},.36);tl.to("#st",{x:-10,y:6,duration:.033},.393);'
              'tl.to("#st",{x:0,y:0,duration:.033},.426);'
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
        body = f'<div id="ic"><div id="e">{x["emoji"] or "✨"}</div>{texto}</div>'
        js = ('tl.fromTo("#e",{scale:.4},{scale:1,duration:.45,ease:"back.out(1.7)"},.05);'
              'tl.fromTo("#ic",{opacity:0},{opacity:1,duration:.2,ease:"power2.out"},.05);'
              + ('tl.fromTo("#it",{scale:.6,opacity:0},{scale:1,opacity:1,duration:.35,ease:"back.out(1.7)"},.25);' if texto else "")
              + f'tl.to("#e",{{y:-12,duration:.5,yoyo:true,repeat:{_rebotes(D)},ease:"sine.inOut"}},.6);'
              f'tl.to("#ic",{{opacity:0,scale:.8,duration:.3,ease:"power2.in"}},{fin:.3f});')
    elif t == "objeto3d":
        top, lado = (x["top"], x["lado"]) if x.get("gancho") else (80, 600)  # más grandes (dueño, 14-dic; antes 120, 520)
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
    else:  # versus <- success-check
        css = f"""
  #vs {{ position:absolute; left:70px; right:70px; top:230px; display:flex; gap:28px; font-family:{F}; }}
  .p {{ flex:1; border-radius:24px; padding:26px 20px 28px; text-align:center; background:rgba(15,16,22,.82); }}
  .s {{ display:inline-flex; width:96px; height:96px; border-radius:48px; align-items:center; justify-content:center;
        font-size:60px; font-weight:900; color:#fff; }}
  #pm .s {{ background:{ctx.RED}; }} #pb .s {{ background:{ctx.GREEN}; }}
  .x {{ margin-top:14px; font-size:48px; font-weight:900; color:#fff; line-height:1.05; }}
  #pm .x {{ text-decoration:line-through; text-decoration-color:{ctx.RED}; text-decoration-thickness:6px; }}"""
        body = (f'<div id="vs"><div class="p" id="pm"><div class="s">✗</div><div class="x">{x["malo"]}</div></div>'
                f'<div class="p" id="pb"><div class="s">✓</div><div class="x">{x["bueno"]}</div></div></div>')
        js = ('tl.fromTo("#pm",{opacity:0,scale:.72,rotation:-8,filter:"blur(7px)"},{opacity:1,scale:1,rotation:0,filter:"blur(0px)",duration:.4,ease:"back.out(1.7)"},.05);'
              'tl.fromTo("#pb",{opacity:0,scale:.72,rotation:8,filter:"blur(7px)"},{opacity:1,scale:1,rotation:0,filter:"blur(0px)",duration:.4,ease:"back.out(1.7)"},.55);'
              'tl.to("#pm",{opacity:.45,scale:.92,duration:.3,ease:"power2.out"},1.0);'
              'tl.to("#pb",{scale:1.08,duration:.3,ease:"back.out(2)"},1.0);'
              f'tl.to("#vs",{{opacity:0,y:-20,duration:.3,ease:"power2.in"}},{fin:.3f});')
    return _escena(cid, D, css, body, js)


def montar(lista, ctx, E):
    """[(cid, st, dur, html)] y registra el sonido de cada gráfico."""
    out = []
    for i, x in enumerate(lista):
        cid = f"g{i}"
        if not x.get("gancho"):  # el objeto 3D del gancho entra con el gancho, que ya suena (impact): sin doble sonido
            ctx.sfx(SONIDO[x["tipo"]], x["st"] + 0.05)
        out.append((cid, x["st"], x["dur"], escena(x, cid, ctx, E)))
    return out
