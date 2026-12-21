"""D6 (20-dic): gráficos «a mano» (spec.trazo = "mano"), adaptados de las piezas hw-* del catálogo de HyperFrames
(hw-callout-circle, hw-underline, hw-arrow, hw-write-title) con la letra Caveat del repo; y el «dato» con € o $ como
contador de dinero (apple-money-count). Sin spec.trazo todo sale igual que antes (HUELLAS de test_estilo_replica)."""
from __future__ import annotations

import re
import sys

from conftest import MOTORES
from test_estilo_replica import construir
from test_graficos import MARCA, Ctx

sys.path.insert(0, str(MOTORES / "reelkit" / "kit" / "engine"))
import estilo  # noqa: E402
import graficos  # noqa: E402

MANO = {**estilo.VACIO, "trazo": "mano"}
LIMPIO = dict(estilo.VACIO)
TRAZO = re.compile(r'<path class="mano"[^>]*pathLength="1"')


def g(tipo, **campos):
    return {"tipo": tipo, "st": 5.0, "dur": 3.0, **campos}


DATO = g("dato", valor=87, sufijo="%", etiqueta="cierra más")
VERSUS = g("versus", malo="Improvisar", bueno="Técnica")
NOTA = g("nota", titulo="La clave", texto="Aprende técnicas", resalta="técnicas")
GOLPE = g("golpe", palabra="VENDE")
ICONO = g("icono", emoji="🔥", texto="Clave")
LISTA = g("lista", titulo="Pasos", items=["Escucha", "Cierra"])


def test_leer_trazo():
    assert estilo.VACIO["trazo"] == "limpio"
    assert estilo.leer({})["trazo"] == "limpio"
    assert estilo.leer({"trazo": "mano"})["trazo"] == "mano"
    assert estilo.leer({"trazo": "<b>"})["trazo"] == "limpio"


def test_limpio_no_lleva_nada_a_mano():
    for x in (DATO, VERSUS, NOTA, GOLPE, ICONO, LISTA):
        h = graficos.escena(x, "g0", Ctx(), LIMPIO)
        assert "Caveat" not in h and 'class="mano"' not in h


def test_dato_a_mano_rodea_la_cifra_con_un_circulo():
    h = graficos.escena(DATO, "g0", Ctx(), MANO)
    assert len(TRAZO.findall(h)) == 1 and 'id="mc"' in h
    assert "Caveat" in h and 'id="tr"' not in h  # la barra pasa a ser el círculo
    assert 'tl.fromTo("#mc",{strokeDashoffset:1}' in h


def test_versus_a_mano_tacha_y_subraya():
    h = graficos.escena(VERSUS, "g0", Ctx(), MANO)
    assert 'id="mt"' in h and 'id="ms"' in h and len(TRAZO.findall(h)) == 2
    assert "line-through" not in h  # el tachado lo dibuja la mano
    assert "#E5322D" in h and "#16A34A" in h


def test_nota_golpe_e_icono_a_mano():
    nota = graficos.escena(NOTA, "g0", Ctx(), MANO)
    assert 'id="mu"' in nota and len(TRAZO.findall(nota)) == 1 and 'id="u"' not in nota
    golpe = graficos.escena(GOLPE, "g0", Ctx(), MANO)
    assert 'id="mu"' in golpe and len(TRAZO.findall(golpe)) == 1
    icono = graficos.escena(ICONO, "g0", Ctx(), MANO)
    assert 'id="mf"' in icono and 'id="mp"' in icono and len(TRAZO.findall(icono)) == 2  # flecha y su punta
    sin_texto = graficos.escena({**ICONO, "texto": ""}, "g0", Ctx(), MANO)
    assert 'class="mano"' not in sin_texto  # sin texto no hay de dónde salir la flecha


def test_trazos_nacen_ocultos_y_son_iguales_cada_vez():
    h = graficos.escena(VERSUS, "g3", Ctx(), MANO)
    assert h == graficos.escena(VERSUS, "g3", Ctx(), MANO)
    for path in re.findall(r'<path class="mano"[^>]*>', h):
        assert 'opacity="0"' in path  # la punta redonda no asoma antes de dibujarse (hw-*: «no round-cap nub»)
    d = re.search(r'id="mt"[^>]*d="([^"]+)"', h).group(1)
    assert d.startswith("M") and len(d.split("L")) >= 10


def test_dato_con_moneda_cuenta_dinero_con_monedas():
    sonidos = []

    class C(Ctx):
        def sfx(self, kind, t, **kw):
            sonidos.append((kind, round(t, 2)))

    for suf in ("€", "$", "K€"):
        h = graficos.escena({**DATO, "valor": 25000, "sufijo": suf}, "g0", Ctx(), LIMPIO)
        assert len(re.findall(r'class="mo"', h)) == 12 and 'id="tr"' not in h
    assert 'class="mo"' not in graficos.escena(DATO, "g0", Ctx(), LIMPIO)
    graficos.montar([{**DATO, "valor": 25000, "sufijo": "€"}], C(), LIMPIO)
    assert ("coin", 6.4) in sonidos


def test_gancho_a_mano_con_caveat_y_subrayado(tmp_path):
    index, _ = construir(tmp_path, {"trazo": "mano", "hook": {"words": 3, "dur": 2, "style": "box", "y": 400}})
    gancho = re.search(r'<div id="hook".*?</svg>', index, re.S).group(0)
    assert "Caveat" in gancho and 'id="hook-mano"' in gancho and 'pathLength="1"' in gancho
    assert 'tl.fromTo("#hook-mano",{strokeDashoffset:1}' in index
    # El gancho sigue entero y opaco desde el fotograma 0 (18-dic, retención): solo el subrayado se dibuja.
    assert 'tl.fromTo("#hook",{scale:1.12},{scale:1,duration:.25,ease:"power3.out"},0.000);' in index


def test_gancho_limpio_sin_caveat(tmp_path):
    index, _ = construir(tmp_path, {"hook": {"words": 3, "dur": 2, "style": "box", "y": 400}})
    assert "Caveat" not in index and "hook-mano" not in index


def test_golpe_del_dinero_no_agranda_la_cifra_desde_el_principio():
    """Revisión D6: fromTo aplica su «from» en el fotograma 0 si no lleva immediateRender:false."""
    h = graficos.escena({**DATO, "valor": 25000, "sufijo": "€"}, "g0", Ctx(), MANO)
    assert re.search(r'tl\.fromTo\("#n",\{scale:1\.18\},\{[^}]*immediateRender:false\}', h)


def test_versus_largo_se_tacha_con_css():
    largo = graficos.escena({**VERSUS, "malo": "Publicar sin revisar nada"}, "g0", Ctx(), MANO)
    assert 'id="mt"' not in largo and "line-through" in largo and 'id="ms"' in largo
    assert '"#mt"' not in largo


def test_bucle_esconde_el_subrayado_del_gancho(tmp_path):
    index, _ = construir(tmp_path, {"trazo": "mano", "hook": {"words": 3, "dur": 2, "style": "box", "y": 400}})
    assert re.search(r'tl\.to\("#hook-mano",\{opacity:0,duration:\.3\}', index)


def test_versus_partida_a_mano_tacha_y_subraya():
    # Auditoría 21-dic: con trazo «mano» y versus «partida», la pantalla partida también va a mano.
    partida = {**MANO, "versus": "partida"}
    h = graficos.escena(VERSUS, "g0", Ctx(), partida)
    assert "comparison-split" in h and 'id="mt"' in h and 'id="ms"' in h and len(TRAZO.findall(h)) == 2
    assert "Caveat" in h and "line-through" not in h
    assert 'tl.fromTo("#mt",{strokeDashoffset:1}' in h and 'tl.fromTo("#ms",{strokeDashoffset:1}' in h
    largo = graficos.escena({**VERSUS, "malo": "Publicar sin revisar nada"}, "g0", Ctx(), partida)
    assert 'id="mt"' not in largo and "line-through" in largo and '"#mt"' not in largo
    limpio = graficos.escena(VERSUS, "g0", Ctx(), {**LIMPIO, "versus": "partida"})
    assert "Caveat" not in limpio and 'class="mano"' not in limpio
