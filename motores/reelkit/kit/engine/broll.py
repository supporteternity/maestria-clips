"""PARCHE Maestria Clips (2026-12-14): B-roll, planos de recurso a pantalla completa sobre la persona, que sigue
hablando (su voz y sus subtítulos quedan encima). Diseño: docs/superpowers/specs/2026-12-14-broll-design.md.

Spec `broll_clip` = [{t (segundo del clip original), dur, archivo ("assets/broll/<nombre>"), mov}]. Los archivos los
pone la app (entradas `broll_<n>`, que ejecutar.py copia a assets/broll/), ya en 1080×1920 y con un fotograma clave por
segundo (HyperFrames congela vídeos con claves muy separadas). Se sanea todo: solo archivos que existen dentro de
assets/broll, duraciones acotadas, movimientos de una lista cerrada; lo que se pisa o cae en el gancho, en el cierre o
encima de un gráfico a pantalla completa se descarta.
Los márgenes de `leer` tienen su espejo en app/src/lib/apoyo-sitio.ts: si cambian aquí, también allí.
"""
import os
import re

MOVIMIENTOS = ("in", "out", "izq", "der")
_ARCHIVO = re.compile(r"^assets/broll/[A-Za-z0-9_.-]+\.(mp4|mov|webm|jpg|jpeg|png|webp)$")
_VIDEO = (".mp4", ".mov", ".webm")


def _num(v, lo, hi, defecto):
    if isinstance(v, bool) or not isinstance(v, (int, float)) or v != v:
        return defecto
    return min(hi, max(lo, v))


def leer(spec, ctx, t_cta, fin_gancho, ocupado=()):
    crudos = spec.get("broll_clip") if isinstance(spec, dict) else None
    if not isinstance(crudos, list):
        return []
    out = []
    for b in crudos[:30]:
        if not isinstance(b, dict) or _num(b.get("t"), 0, 1e6, None) is None:
            continue
        archivo = b.get("archivo")
        if not isinstance(archivo, str) or not _ARCHIVO.match(archivo) or ".." in archivo:
            continue
        if not os.path.isfile(ctx.path(archivo)):
            continue
        out.append({"st": round(ctx.m(b["t"]), 3), "dur": round(_num(b.get("dur"), 0.8, 4, 1.5), 3), "archivo": archivo,
                    "tipo": "video" if archivo.lower().endswith(_VIDEO) else "imagen",
                    "mov": b.get("mov") if b.get("mov") in MOVIMIENTOS else "in"})
    out.sort(key=lambda x: x["st"])
    limpio, fin = [], -1.0
    for x in out:
        a, z = x["st"], x["st"] + x["dur"]
        if a < fin + 0.3 or (fin_gancho is not None and a < fin_gancho) or z > t_cta - 0.2:
            continue
        if any(a < ob and oa < z for oa, ob in ocupado):
            continue
        limpio.append(x)
        fin = z
    return limpio


def _movimiento(i, x):
    w, st, d = f"#bw{i}", x["st"], x["dur"]
    if x["mov"] == "in":
        return f'tl.fromTo("{w}",{{scale:1.0}},{{scale:1.12,duration:{d:.3f},ease:"none"}},{st:.3f});'
    if x["mov"] == "out":
        return f'tl.fromTo("{w}",{{scale:1.12}},{{scale:1.0,duration:{d:.3f},ease:"none"}},{st:.3f});'
    hacia = -60 if x["mov"] == "izq" else 60
    return (f'tl.set("{w}",{{scale:1.1}},{st:.3f});'
            f'tl.fromTo("{w}",{{x:0}},{{x:{hacia},duration:{d:.3f},ease:"none"}},{st:.3f});')


def montar(lista, ctx, E):
    """(html, js) para index.html. Cada plano entra con corte seco y whoosh: sin fogonazo, que tapaba los gráficos
    (decisión del dueño, 14-dic); el fogonazo del estilo queda en los cortes de la persona."""
    html, js = [], []
    for i, x in enumerate(lista):
        st, d = x["st"], x["dur"]
        comun = (f'id="b{i}" class="clip" data-start="{st:.3f}" data-duration="{d:.3f}" data-track-index="{11 + i % 2}" '
                 f'src="{x["archivo"]}" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover"')
        media = (f'<video {comun} muted playsinline></video>' if x["tipo"] == "video" else f'<img {comun} alt="">')
        html.append(f'<div id="bw{i}" data-layout-ignore style="position:absolute;inset:0;z-index:8;overflow:hidden;'
                    f'transform-origin:50% 50%">{media}</div>')
        js.append(_movimiento(i, x))
        ctx.sfx("trans", st)
    return "\n      ".join(html), "".join(js)
