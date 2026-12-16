"""Puntuación de tramos (adaptada de lib/clips/score.ts de Content-Dashboard-2, proyecto del dueño; solo reglas, sin IA)."""
from __future__ import annotations

import importlib.util

import pytest

from conftest import MOTORES

_spec = importlib.util.spec_from_file_location("recortar_puntuacion", MOTORES / "recortar" / "puntuacion.py")
p = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(p)


def palabras_de(texto: str, inicio: float = 0.0, ritmo: float = 0.4, pausa_frase: float = 0.6):
    """Palabras con tiempos: una cada `ritmo` s y una pausa tras cada punto."""
    out, t = [], inicio
    for w in texto.split():
        out.append({"texto": w, "inicio": round(t, 3), "fin": round(t + ritmo * 0.8, 3)})
        t += ritmo + (pausa_frase if p.termina_frase(w) else 0)
    return out


def test_norm_y_fin_de_frase():
    assert p.norm("¿Aprendí,") == "aprendi"
    assert p.termina_frase("fin.") and p.termina_frase("¿qué?»") and not p.termina_frase("y")


def test_frases_cortan_en_punto_y_en_pausa():
    ws = palabras_de("Hola a todos. Esto es otra frase")
    ws[-1]["inicio"] += 2  # pausa larga antes de la última palabra
    fr = p.frases(ws)
    assert [(f["desde"], f["hasta"]) for f in fr] == [(0, 2), (3, 5), (6, 6)]


@pytest.mark.parametrize("texto,tipo", [
    ("Tres errores que cometes al grabar", "lista"),
    ("¿Sabes por qué nadie te ve?", "pregunta"),
    ("Pasé de 0 a 10 mil seguidores", "resultado"),
    ("Cuando empecé hace cinco años", "historia"),
    ("Deja de publicar todos los días", "contraste"),
    ("Si te cuesta grabar esto es para ti", "dolor"),
    ("El secreto que nadie te cuenta", "curiosidad"),
    ("Hoy hablamos de cámaras", "otro"),
])
def test_tipo_de_gancho(texto, tipo):
    assert p.tipo_gancho(texto) == tipo


def test_partes_y_puntuacion_entre_0_y_1():
    ws = palabras_de(" ".join(["¿Sabes por qué nadie ve tus videos?"] + ["Esto es una frase de relleno normal."] * 12))
    stats = p.estadisticas(ws)
    f = p.analizar(ws, 0, len(ws) - 1)
    partes = p.partes(f, stats)
    assert set(partes) == set(p.PESOS)
    assert all(0 <= v <= 1 for v in partes.values())
    assert partes["questions"] > 0 and f["tipo_gancho"] == "pregunta"
    assert 0 <= p.puntuar(partes) <= 1


def test_un_conector_al_principio_baja_el_gancho():
    stats = {"palabras_s": 2.5, "duracion": 100}
    buena = p.analizar(palabras_de("El secreto que nadie te cuenta. " * 10), 0, 59)
    mala = p.analizar(palabras_de("Pero el secreto que nadie te cuenta. " * 10), 0, 69)
    assert p.partes(buena, stats)["hook"] > p.partes(mala, stats)["hook"]


def test_q8_tramos_cortos_ideal_20_a_45_s_y_maximo_60():
    """Q8 (docs/CALIDAD-MOTOR-2026-12-13.md): los tramos de 30–90 s (ideal 40–65) eran largos para un Reel."""
    assert (p.CLIP_MIN_S, p.CLIP_IDEAL, p.CLIP_MAX_S) == (15, (20, 45), 60)
    stats = {"palabras_s": 2.5, "duracion": 100}
    base = p.analizar(palabras_de("El secreto que nadie te cuenta. " * 10), 0, 59)

    def puntos(segundos):
        return p.partes(dict(base, segundos=segundos), stats)["duration"]

    assert puntos(20) == puntos(30) == puntos(45) == 1.0
    assert 0.6 <= puntos(15) < puntos(18) < 1.0
    assert 0.6 <= puntos(60) < puntos(50) < 1.0
    assert puntos(70) == puntos(10) == 0.3


def test_candidatos_de_15_a_60_s_sin_pisarse_y_ordenados():
    texto = " ".join([
        "¿Sabes por qué nadie ve tus videos?", "Te voy a contar tres errores.",
        "Primero, grabas sin luz.", "Segundo, hablas muy lento.", "Tercero, no cierras con una pregunta.",
    ] * 12)
    ws = palabras_de(texto)
    cands = p.candidatos(ws, limite=5)
    assert 1 <= len(cands) <= 5
    for c in cands:
        assert 15 <= c["fin"] - c["inicio"] <= 60
    for a, b in zip(cands, cands[1:]):
        assert a["fin"] <= b["inicio"]
    assert all(1 <= c["puntuacion"] <= 99 for c in cands)
    assert [c["id"] for c in cands] == [f"C{i + 1}" for i in range(len(cands))]


def test_pocas_palabras_no_dan_candidatos():
    assert p.candidatos(palabras_de("Hola."), limite=5) == []


def test_cuantos_clips_buscar():
    """SC-003: al menos 10 clips a partir de 20 min; 5 por debajo de 12; crece entre medias; nunca más de 20."""
    assert p.cuantos_clips(600) == 5 and p.cuantos_clips(11 * 60) == 5
    assert p.cuantos_clips(25 * 60) >= 10
    assert p.cuantos_clips(20 * 60) >= 10
    assert 5 <= p.cuantos_clips(16 * 60) < 10
    seguidos = [p.cuantos_clips(m * 60) for m in range(0, 300)]
    assert seguidos == sorted(seguidos)
    assert max(seguidos) == 20 and p.cuantos_clips(10 * 3600) == 20


def test_bordes_con_margen_sin_pisar_vecinas():
    ws = palabras_de("uno dos tres cuatro cinco")
    ini, fin = p.bordes(ws, 1, 3, duracion=10)
    assert ini <= ws[1]["inicio"] and ini >= ws[0]["fin"]
    assert fin >= ws[3]["fin"] and fin <= ws[4]["inicio"]
