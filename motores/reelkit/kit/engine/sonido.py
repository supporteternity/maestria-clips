"""PARCHE Maestria Clips · Fase 7 · R3 (agente B, 20-dic): sonidos del spec en los momentos del vídeo propio y cortes al
pulso de la música. Diseño: docs/superpowers/specs/2026-12-20-replica-fiel-design.md (contrato del spec).

- `audio.sfx_eventos`: [{tipo, en, frecuencia, ganancia_db}]. Cada uno pone un sonido de la biblioteca (assets/sfx,
  manifest.json: kit/assets/sfx, motores/reelkit/sfx.py) en los momentos de ese tipo del vídeo PROPIO, con su frecuencia
  repartida (1 de cada 1/frecuencia) y su ganancia. Mismo spec → mismo resultado; nunca el mismo archivo dos veces seguidas.
- `ritmo.cortes_al_ritmo` + `music.pulso` {bpm, fase, vuelta_s} (lo mide el motor en la pista elegida; vuelta_s = lo que
  dura la pista, que suena en bucle): los cortes de imagen van al pulso más cercano si está a ±80 ms. La voz no se toca: solo se mueve el instante del corte de imagen.

Sin esas claves no cambia nada. Todo lo del spec se sanea aquí con listas cerradas y números acotados.
"""
from __future__ import annotations

import json
import math
import os
import re

try:  # dentro del paquete reelkit (ejecutar.py) o con kit/engine en sys.path (build.py)
    from . import estilo
except ImportError:
    import estilo

TIPOS = ("whoosh", "pop", "impact", "riser", "click")
MOMENTOS = ("corte", "palabra_resaltada", "gancho", "cierre", "zoom")
SEPARACION_S = 0.15  # dos sonidos más juntos se pisan: queda el del primer evento del spec
TOLERANCIA_PULSO_S = 0.08
ARCHIVO = re.compile(r"^[a-z]+-\d{2}\.wav$")
# Momentos que con sfx_eventos pasan a sonar por el spec (los demás, de gráficos y ventanas, siguen como siempre).
SUSTITUIDOS = ("cut", "trans", "hlpop", "impact", "riser")


def _num(v, lo, hi, defecto):
    if isinstance(v, bool) or not isinstance(v, (int, float)) or not math.isfinite(v):
        return defecto
    return min(hi, max(lo, float(v)))


def eventos(audio) -> list[dict]:
    """Los `sfx_eventos` válidos según el contrato (estilo.sfx_eventos, espejo de app/src/lib/replica.ts: ganancia_db de
    −40 a 6, hasta 20); los que no lo cumplen se quitan enteros. Sin ganancia_db, −12 dB. limitar_pico evita saturar."""
    return [{"tipo": e["tipo"], "en": e["en"], "frecuencia": float(e["frecuencia"]),
             "ganancia_db": float(e.get("ganancia_db", -12.0))} for e in estilo.sfx_eventos({"audio": audio})]


def elegidos(n: int, frecuencia: float) -> list[int]:
    """Índices de los n momentos que suenan, repartidos a lo largo del vídeo (0,5 → 1 de cada 2; 0,25 → 1 de cada 4)."""
    return [i for i in range(n) if math.floor((i + 1) * frecuencia + 1e-9) > math.floor(i * frecuencia + 1e-9)]


def leer_biblioteca(carpeta: str) -> list[dict]:
    """Los sonidos de assets/sfx/manifest.json que están en la carpeta (nombres de una forma cerrada)."""
    try:
        with open(os.path.join(carpeta, "manifest.json"), encoding="utf-8") as f:
            sonidos = json.load(f).get("sonidos", [])
    except (OSError, ValueError, AttributeError):
        return []
    out = []
    for s in sonidos if isinstance(sonidos, list) else []:
        if (isinstance(s, dict) and s.get("tipo") in TIPOS and isinstance(s.get("archivo"), str)
                and ARCHIVO.match(s["archivo"]) and os.path.isfile(os.path.join(carpeta, s["archivo"]))):
            golpe, dur = _num(s.get("golpe_s"), 0, 10, None), _num(s.get("duracion_s"), 0.01, 10, None)
            if golpe is not None and dur is not None:
                out.append({"archivo": s["archivo"], "tipo": s["tipo"], "golpe_s": golpe, "duracion_s": dur})
    return sorted(out, key=lambda s: s["archivo"])


def colocar(evs: list[dict], momentos: dict, biblioteca: list[dict]) -> list[tuple]:
    """[(archivo, t_golpe, golpe_s, volumen_lineal, duracion_s)] por orden de tiempo. Las variantes de cada tipo van por
    turno (en orden de tiempo): con dos o más variantes nunca suena el mismo archivo dos veces seguidas."""
    puestos = []
    for ev in evs:
        ts = sorted({round(float(t), 3) for t in momentos.get(ev["en"], [])})
        for i in elegidos(len(ts), ev["frecuencia"]):
            if all(abs(ts[i] - p[1]) >= SEPARACION_S for p in puestos):
                puestos.append((ev["tipo"], ts[i], 10 ** (ev["ganancia_db"] / 20)))
    turno, out = {}, []
    for tipo, t, vol in sorted(puestos, key=lambda p: (p[1], p[0])):
        variantes = [s for s in biblioteca if s["tipo"] == tipo]
        if not variantes:
            continue
        k = turno[tipo] = turno.get(tipo, -1) + 1
        s = variantes[k % len(variantes)]
        out.append((s["archivo"], t, s["golpe_s"], round(vol, 4), s["duracion_s"]))
    return out


def momentos(ctx, cuts, punches, t_cta) -> dict:
    """Los momentos del vídeo propio (reloj del reel): `corte` = los saltos de la voz (silencios quitados) y los cortes de
    escena o transición; `zoom` = cambios de encuadre y punch-ins; `palabra_resaltada` = las palabras con punch-in;
    `gancho` = el fotograma 0 (K8); `cierre` = la entrada del cierre."""
    fin = t_cta - 0.05
    o, saltos = 0.0, []
    for a, b in ctx.SEGS[:-1]:
        o += (b - a) / ctx.SP
        saltos.append(o)
    cortes = saltos + [t for k, t, _ in ctx.sfx_events if k in ("cut", "trans")]
    zs = sorted(cuts)
    zoom = [t for (t, z), (_, z0) in zip(zs[1:], zs) if z != z0] + [t for t, _ in punches[::2]]
    dentro = lambda ts: sorted({round(t, 3) for t in ts if 0.05 <= t < fin})  # noqa: E731
    # D4: montaje.efectos_cortes también decide cuántos de estos cortes suenan (sin él, todos).
    modo = estilo.leer(ctx.spec)["montaje"]["efectos_cortes"]
    cortes = [t for _, t, _ in estilo.filtrar_efectos_cortes([("cut", t, {}) for t in dentro(cortes)], modo)]
    return {"corte": cortes, "zoom": dentro(zoom), "palabra_resaltada": dentro(t for t, _ in punches[::2]),
            "gancho": [0.0], "cierre": [round(t_cta, 3)] if estilo.cierre_activo(ctx.spec) else []}  # P6: sin cierre, sin su sonido


def al_pulso(spec: dict, cuts: list, t_cta: float) -> list:
    """Con `ritmo.cortes_al_ritmo` true y `music.pulso`, cada corte de imagen a ±80 ms de un pulso va al pulso."""
    r, m = spec.get("ritmo"), spec.get("music")
    if not (isinstance(r, dict) and r.get("cortes_al_ritmo") is True and isinstance(m, dict)
            and isinstance(m.get("pulso"), dict)):
        return cuts
    bpm, fase = _num(m["pulso"].get("bpm"), 40, 240, None), _num(m["pulso"].get("fase"), 0, 10, None)
    if bpm is None or fase is None:
        return cuts
    paso, desde = 60 / bpm, _num(m.get("media_start"), 0, 3600, 0.0)
    # La pista va en bucle: en cada vuelta (lo que dura la pista) la rejilla vuelve a empezar en su fase.
    vuelta = _num(m["pulso"].get("vuelta_s"), 0.5, 36000, math.inf)

    def pulsos(tm):
        """Los pulsos (reloj de la pista en bucle) alrededor de tm: los de esta vuelta, la anterior y la siguiente."""
        k0 = math.floor(tm / vuelta) if math.isfinite(vuelta) else 0
        for k in (k0 - 1, k0, k0 + 1):
            base = k * vuelta if math.isfinite(vuelta) else 0.0
            n = round((tm - base - fase) / paso)
            for j in (n - 1, n, n + 1):
                if j >= 0 and fase + j * paso < vuelta:
                    yield base + fase + j * paso

    def mover(t):
        if t < 0.05 or t > t_cta - 0.3:
            return t
        pulso = min(pulsos(t + desde), key=lambda p: abs(p - t - desde), default=math.inf) - desde
        return round(pulso, 3) if abs(pulso - t) <= TOLERANCIA_PULSO_S else t
    return [(mover(t), z) for t, z in cuts]
