"""Réplica idéntica (diseño 2026-12-22-replica-identica): P2 fundidos a negro, P4 color por plano, P6 cierre opcional y
P7 sueltos (cursiva, mayúsculas en la palabra clave, ritmo que se acelera al final). Sin estas claves todo sale igual que
antes (las huellas de test_estilo_replica no cambian)."""
from __future__ import annotations

import json
import re
import sys

from test_estilo_replica import KIT, construir
from test_animaciones_registro import PIEZAS, _sin_red

sys.path.insert(0, str(KIT / "engine"))
import estilo  # noqa: E402

AUTO = {"presenter": {"face": [540, 600], "auto": {"every": 1, "zoom": 1.2}}}


def _cta(**k):
    return dict(json.loads((KIT / "examples" / "spec.template.json").read_text(encoding="utf-8"))["cta"], **k)


# ------------------------------------------------------------------ saneado
def test_leer_sin_las_claves_nuevas_sigue_vacio():
    assert estilo.leer({"look": {}, "cta": {"activo": True}, "captions": {"upper_clave": False}}) == estilo.leer({"look": {}})
    assert estilo.leer({}) == estilo.VACIO


def test_leer_acepta_lo_bueno_y_quita_lo_malo():
    E = estilo.leer({"transitions": {"kinds": ["fundido_negro", "flash"]},
                     "look": {"entrada_negro_s": 0.8, "salida_negro_s": 1.5, "planos_bn": 0.5, "oscurecer_antes_corte": True,
                              "caption": {"italic": True}},
                     "captions": {"upper_clave": True}})
    assert E["trans"]["kinds"] == ["fundido_negro", "flash"]
    assert E["negro"] == {"entrada": 0.8, "salida": 1.5}
    assert E["planos"] == {"bn": 0.5, "oscurecer": True}
    assert E["caption"]["italic"] is True and E["upper_clave"] is True
    # Fuera de rango o mal escrita = como si no estuviera (no se acota).
    M = estilo.leer({"look": {"entrada_negro_s": 1.6, "salida_negro_s": "1", "planos_bn": 1.2, "oscurecer_antes_corte": "sí",
                              "caption": {"italic": 1}}, "captions": {"upper_clave": "true"}})
    assert "negro" not in M and "planos" not in M and "upper_clave" not in M and "italic" not in M["caption"]
    assert estilo.leer({"look": {"salida_negro_s": 2}})["negro"] == {"entrada": 0, "salida": 2}
    assert estilo.ritmo({"ritmo": {"acelera_final": 0.4}}) == {"acelera_final": 0.4}
    assert estilo.ritmo({"ritmo": {"acelera_final": 1.5}}) is None


def test_cierre_activo_solo_lo_apaga_un_false():
    assert estilo.cierre_activo({}) and estilo.cierre_activo({"cta": {}}) and estilo.cierre_activo({"cta": {"activo": "no"}})
    assert not estilo.cierre_activo({"cta": {"activo": False}})


def test_listas_iguales_en_la_app():
    ts = (KIT.parents[2] / "app" / "src" / "lib" / "replica.ts").read_text(encoding="utf-8")
    trans = re.search(r"export const TRANSICIONES = \[([^\]]*)\]", ts).group(1)
    assert [x.strip().strip('"') for x in trans.split(",")] == list(estilo.TRANSICIONES)


# ------------------------------------------------------------------ P2 fundidos a negro
def test_p2_la_pieza_fade_through_esta_copiada():
    licencia = (PIEZAS / "fade-through" / "LICENCIA.md").read_text(encoding="utf-8")
    assert "Apache-2.0" in licencia and "0.10.10" in licencia and "../LICENSE-APACHE-2.0.txt" in licencia
    assert "hf-fade-through-wash" in (PIEZAS / "fade-through" / "fuente.html").read_text(encoding="utf-8")


def test_p2_fundido_negro_en_los_cortes_baja_y_sube_sin_whoosh(tmp_path):
    proyecto = tmp_path / "p"
    proyecto.mkdir()
    index, _ = construir(proyecto, {**AUTO, "transitions": {"kinds": ["fundido_negro"]}, "audio": {"sfx": "propios"}},
                         con_sfx=True, env=_sin_red(tmp_path))
    assert "hyperframes-registry: fade-through" in index
    capa = re.search(r'<div id="fx-negro"[^>]*>', index).group(0)
    assert "background:#000" in capa and "z-index:14" in capa  # por debajo del cierre (15), gráficos (19) y subtítulos (20)
    bajadas = re.findall(r'tl\.to\("#fx-negro",\{opacity:1,duration:([\d.]+),ease:"power2\.inOut"\},([\d.]+)\);', index)
    subidas = re.findall(r'tl\.to\("#fx-negro",\{opacity:0,duration:\.3,ease:"power2\.inOut"\},([\d.]+)\);', index)
    assert len(bajadas) >= 3 and len(bajadas) == len(subidas)
    for (d, a), t in zip(bajadas, subidas):
        assert 0.25 <= float(d) + 0.3 <= 0.6 and abs(float(a) + float(d) - float(t)) < 2e-3
    assert 'id="trans-' not in index  # un fundido no suena a whoosh


def test_p2_entrada_y_salida_de_negro(tmp_path):
    index, caps = construir(tmp_path, {"look": {"entrada_negro_s": 0.8, "salida_negro_s": 1.5}})
    dur = float(re.search(r'data-composition-id="main" data-start="0" data-duration="([\d.]+)"', index).group(1))
    assert 'tl.fromTo("#fx-negro",{opacity:1},{opacity:0,duration:0.800,ease:"power1.out"},0.000);' in index
    assert f'tl.to("#fx-negro",{{opacity:1,duration:1.500,ease:"power1.in"}},{dur - 1.5:.3f});' in index
    # Los subtítulos y el gancho quedan por encima del negro.
    assert 'data-composition-id="captions"' in index and "z-index:20" in index


# ------------------------------------------------------------------ P4 color por plano
def _filtros(index):
    return [(f, float(t)) for f, t in re.findall(r'tl\.set\("#talk",\{filter:"([^"]+)"\},([\d.]+)\);', index)]


def test_p4_planos_en_blanco_y_negro_desde_el_segundo_y_repartidos(tmp_path):
    index, _ = construir(tmp_path, {**AUTO, "look": {"video": {"contrast": 1.1}, "planos_bn": 0.5}})
    filtros = _filtros(index)
    planos = [f for f, t in filtros][:-1]  # el último vuelve al color en el cierre
    assert len(planos) >= 6
    bn = [i for i, f in enumerate(planos) if "saturate(0)" in f]
    assert bn[:3] == [1, 3, 5] and all("contrast(1.1)" in f for f in planos)
    assert "saturate(0)" not in filtros[-1][0]


def test_p4_oscurecer_antes_de_cada_corte(tmp_path):
    index, _ = construir(tmp_path, {**AUTO, "look": {"oscurecer_antes_corte": True}})
    cortes = [t for _, t in _filtros(index)][1:-1]
    bajan = [float(a) + float(d) for d, a in
             re.findall(r'tl\.to\("#talk",\{filter:"[^"]*brightness\(0\.5\)",duration:([\d.]+),ease:"power1\.in"\},([\d.]+)\);', index)]
    assert cortes and all(any(abs(b - c) < 2e-3 for b in bajan) for c in cortes)


# ------------------------------------------------------------------ P6 cierre opcional
def test_p6_sin_cierre_no_hay_escena_ni_sonido_ni_subtitulos_de_cierre(tmp_path):
    index, caps = construir(tmp_path, {"cta": _cta(activo=False), "audio": {"sfx_gain": 0.7, "sfx": "propios", "riser": True}},
                            con_sfx=True)
    assert not (tmp_path / "compositions" / "cta.html").exists()
    assert 'id="cta"' not in index and '"#cta"' not in index
    assert 'id="ding-' not in index and 'id="riser-' not in index and 'id="sting-' not in index
    assert 'id="cut-0"' not in index  # el corte del cierre tampoco suena
    assert " cta" not in re.findall(r'class="clip cap([^"]*)"', caps)[-1] and 'class="clip cap cta' not in caps
    # Los subtítulos siguen hasta la última palabra (34,9 s → 32,3 s a 1,08×), no hasta donde iría el cierre (25 s → 23,1 s).
    fin = max(float(a) + float(d) for a, d in re.findall(r'data-start="([\d.]+)" data-duration="([\d.]+)" data-track-index="1"', caps))
    assert fin > 32


def test_p6_con_cierre_sale_como_siempre(tmp_path):
    con, _ = construir(tmp_path / "a", {"cta": _cta(activo=True)})
    sin_clave, _ = construir(tmp_path / "b", {})
    assert con == sin_clave and 'id="cta"' in con


# ------------------------------------------------------------------ P7 sueltos
def test_p7_cursiva_y_mayusculas_en_la_palabra_clave(tmp_path):
    _, caps = construir(tmp_path, {"look": {"caption": {"italic": True}}, "captions": {"max_words": 3, "highlight": ["hola"],
                                                                                     "upper_clave": True}})
    assert ".cap .in, .cap.solo .in { font-style:italic; }" in caps
    assert ".cap .hl, .cap.solo .hl { text-transform:uppercase; }" in caps


def _cambios(index):
    return [float(t) for t in re.findall(r'tl\.set\("#pres-move",\{[^}]*\},([0-9.]+)\);', index)]


def test_p7_el_ritmo_se_acelera_en_el_ultimo_tercio(tmp_path):
    base = {**AUTO, "ritmo": {"plano_medio_s": 3.0}}
    normal = _cambios(construir(tmp_path / "a", base)[0])
    rapido = _cambios(construir(tmp_path / "b", {**base, "ritmo": {"plano_medio_s": 3.0, "acelera_final": 0.5}})[0])
    t_cta = 25.0 / 1.08
    huecos = lambda xs: [b - a for a, b in zip(xs, xs[1:]) if a >= t_cta * 2 / 3 and b < t_cta]  # noqa: E731
    assert min(huecos(normal)) >= 3.0
    assert huecos(rapido) and all(1.5 <= h < 3.0 for h in huecos(rapido)), rapido
    assert [t for t in rapido if t < t_cta * 2 / 3] == [t for t in normal if t < t_cta * 2 / 3]


def test_p2_dos_fundidos_nunca_se_pisan(tmp_path):
    """hyperframes check (22-dic): con cortes a menos de 0,55 s los fundidos se encimaban (overlapping_gsap_tweens)."""
    index, _ = construir(tmp_path, {**AUTO, "transitions": {"kinds": ["fundido_negro"]},
                                    "look": {"entrada_negro_s": 1.0, "salida_negro_s": 1.5}})
    bajadas = [float(a) for a in re.findall(r'tl\.set\("#fx-negro",\{opacity:0\},([\d.]+)\);', index)]
    subidas = [float(t) + 0.3 for t in re.findall(r'tl\.to\("#fx-negro",\{opacity:0,duration:\.3,ease:"power2\.inOut"\},([\d.]+)\);', index)]
    tramos = sorted([(0.0, 1.0), *zip(bajadas, subidas)])
    assert all(b[0] >= a[1] - 1e-6 for a, b in zip(tramos, tramos[1:])), tramos


def test_p6_sin_cierre_ningun_cambio_de_plano_en_la_vuelta_del_bucle(tmp_path):
    index, _ = construir(tmp_path, {"cta": _cta(activo=False), "captions": {"max_words": 3, "highlight": ["hola"]}})
    dur = float(re.search(r'data-composition-id="main" data-start="0" data-duration="([\d.]+)"', index).group(1))
    assert all(t < dur - 0.4 for t in _cambios(index))


# Revisión adversarial (22-dic): sin cierre nada del cierre ni nada que entre en la vuelta del bucle (últimos 0,4 s).
def _dur(index):
    return float(re.search(r'data-composition-id="main" data-start="0" data-duration="([\d.]+)"', index).group(1))


def test_p6_sin_cierre_no_sale_el_teaser_del_cierre(tmp_path):
    index, _ = construir(tmp_path, {"cta": _cta(activo=False)})
    assert 'id="teaser"' not in index and '"#teaser span"' not in index


def test_p6_sin_cierre_la_camara_acaba_antes_de_la_vuelta_del_bucle(tmp_path):
    dur = round(40 / 1.08 - 0.05, 2)
    index, _ = construir(tmp_path, {"cta": _cta(activo=False), "presenter": {
        "face": [540, 600], "camara": "inclinacion", "cuts": [[0, 1.0], [(dur - 0.6) * 1.08, 1.2]]}})
    t_loop = _dur(index) - 0.4
    tweens = [(float(t), float(d)) for d, t in
              re.findall(r'tl\.to\("#pres-move",\{[^}]*duration:([\d.]+)[^}]*\},([\d.]+)\);', index)]
    # Solo la vuelta del bucle (y el enderezado, a la vez) empieza en t_loop; lo demás acaba antes.
    assert len(tweens) >= 3 and all(t + d <= t_loop + 2e-3 or abs(t - t_loop) < 2e-3 for t, d in tweens), tweens


def test_p6_sin_cierre_graficos_y_broll_acaban_antes_de_la_vuelta_del_bucle(tmp_path):
    (tmp_path / "assets" / "broll").mkdir(parents=True)
    import subprocess
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "testsrc=size=1080x1920", "-frames:v", "1",
                    str(tmp_path / "assets" / "broll" / "b1.jpg")], check=True)
    index, _ = construir(tmp_path, {"cta": _cta(activo=False),
                                    "graficos_clip": [{"tipo": "dato", "t": 37.0, "dur": 3, "valor": 5, "etiqueta": "x"}],
                                    "broll_clip": [{"t": 38.0, "dur": 1.5, "archivo": "assets/broll/b1.jpg"}]})
    t_loop = _dur(index) - 0.4
    piezas = re.findall(r' id="(g\d+|b\d+)"[^>]*?data-start="([\d.]+)" data-duration="([\d.]+)"', index)
    assert [p for p, _, _ in piezas] == ["g0"], piezas  # el gráfico se acorta; el B-roll, que no cabe, no sale
    assert all(float(a) + float(d) <= t_loop + 2e-3 for _, a, d in piezas), piezas


def test_p6_sin_cierre_el_pulso_no_mete_un_corte_en_la_vuelta_del_bucle(tmp_path):
    dur = round(40 / 1.08 - 0.05, 2)
    fase = round((dur - 0.40) % 1, 3)  # un pulso justo dentro de la vuelta del bucle
    index, _ = construir(tmp_path, {"cta": _cta(activo=False), "presenter": {"face": [540, 600],
                                                                             "cuts": [[0, 1.0], [(dur - 0.47) * 1.08, 1.2]]},
                                    "ritmo": {"cortes_al_ritmo": True}, "music": {"pulso": {"bpm": 60, "fase": fase}}})
    assert _dur(index) == dur
    assert all(t < dur - 0.4 for t in _cambios(index)), _cambios(index)


def test_p2_intro_fundido_negro_sin_entrada_sale_de_negro(tmp_path):
    index, _ = construir(tmp_path, {**AUTO, "transitions": {"kinds": ["fundido_negro"], "intro": "fundido_negro"}})
    assert 'tl.fromTo("#fx-negro",{opacity:1},{opacity:0,duration:.3,ease:"power1.out"},0);' in index
    assert 'tl.set("#fx-negro",{opacity:0},0.000);' not in index  # sin parpadeo: el fotograma 0 ya es negro


# ------------------------------------------------------------------ A × B (merge 22-dic): P1/P3 con P6 y P2
FRASES = [{"text": t, "start": i * 0.5, "end": i * 0.5 + 0.4}
          for i, t in enumerate(["Nadie", "te", "cuenta", "esto.", "Y", "es", "verdad."] + ["hola"] * 63)]


def test_sin_cierre_el_rotulo_hasta_el_cierre_o_el_final_llega_al_final(tmp_path):
    for hasta in ("cierre", "final"):
        index, _ = construir(tmp_path / hasta, {"cta": _cta(activo=False), "rotulo": {"hasta": hasta}}, palabras=FRASES)
        a, d = re.search(r'<div id="rotulo" class="clip" data-start="([\d.]+)" data-duration="([\d.]+)"', index).groups()
        assert abs(float(a) + float(d) - _dur(index)) < 0.01, hasta


def test_sin_cierre_con_marco_la_vuelta_del_bucle_sigue_en_la_banda(tmp_path):
    index, _ = construir(tmp_path, {"cta": _cta(activo=False), "marco": {"tipo": "franjas"},
                                    "look": {"salida_negro_s": 1}, **AUTO})
    assert 'id="franja-a"' in index
    for _x, y, z in re.findall(r'"#pres-move",\{x:(-?[\d.]+),y:(-?[\d.]+),scale:([\d.]+)', index):
        assert float(y) <= 420 + 0.05 and float(y) + float(z) * 1920 >= 1500 - 0.05, (y, z)
    assert "clipPath:FULL" not in index  # sin cierre no hay paso a pantalla completa que se salga de la banda
