"""Fase 7 · R3 (docs/superpowers/specs/2026-12-20-replica-fiel-design.md): biblioteca CC0 propia, `audio.sfx_eventos`
colocados en los momentos del vídeo propio, cortes al pulso de la música y pico verdadero por debajo de 0 dBFS.
Todo con audio y vídeo sintéticos (lavfi): nada de terceros."""
from __future__ import annotations

import json
import re
import subprocess
import sys
import wave

import numpy as np
import pytest

from conftest import MOTORES, hace_falta
from reelkit import ritmo, sfx

KIT = MOTORES / "reelkit" / "kit"
sys.path.insert(0, str(KIT / "engine"))
import sonido  # noqa: E402

BIB = KIT / "assets" / "sfx"


def _muestras(ruta):
    with wave.open(str(ruta)) as w:
        assert (w.getnchannels(), w.getsampwidth(), w.getframerate()) == (1, 2, 44100)
        return np.frombuffer(w.readframes(w.getnframes()), "<i2").astype(np.int32)


# ------------------------------------------------------------------ biblioteca
def test_manifiesto_con_sha256_licencia_y_tipos():
    m = json.loads((BIB / "manifest.json").read_text(encoding="utf-8"))
    tipos = {}
    for s in m["sonidos"]:
        assert sfx.sha256(BIB / s["archivo"]) == s["sha256"], s["archivo"]
        assert s["licencia"] == "CC0-1.0" and (s["origen"].startswith("propio: sintetizado") or s["origen"].startswith("Kenney: https://kenney.nl/assets/"))
        assert 0 <= s["golpe_s"] < s["duracion_s"] <= 2.0
        assert abs(len(_muestras(BIB / s["archivo"])) / 44100 - s["duracion_s"]) < 0.002
        tipos[s["tipo"]] = tipos.get(s["tipo"], 0) + 1
    assert set(tipos) == set(sonido.TIPOS) and min(tipos.values()) >= 2  # variantes para no repetir
    assert {p.name for p in BIB.iterdir()} == {s["archivo"] for s in m["sonidos"]} | {"manifest.json", "LICENCIA.md"}
    assert sum(p.stat().st_size for p in BIB.iterdir()) < 1_500_000


def test_la_biblioteca_se_rehace_igual(tmp_path):
    sfx.construir_biblioteca(tmp_path)
    for s in json.loads((BIB / "manifest.json").read_text(encoding="utf-8"))["sonidos"]:
        if not s["origen"].startswith("propio"):
            continue  # los de Kenney no se sintetizan: se conservan (test_rehacer_conserva_kenney)
        nueva, guardada = _muestras(tmp_path / s["archivo"]), _muestras(BIB / s["archivo"])
        assert len(nueva) == len(guardada) and np.max(np.abs(nueva - guardada)) <= 1, s["archivo"]


def test_rehacer_conserva_kenney(tmp_path):
    # Sonidos CC0 de Kenney (decisión del dueño, 20-dic): rehacer la biblioteca no los borra del manifiesto.
    import shutil
    shutil.copytree(BIB, tmp_path / "bib")
    m = sfx.construir_biblioteca(tmp_path / "bib")
    kenney = [s for s in m["sonidos"] if s["origen"].startswith("Kenney")]
    assert len(kenney) == 9 and {s["tipo"] for s in kenney} == {"click", "pop", "impact"}
    assert m == json.loads((BIB / "manifest.json").read_text(encoding="utf-8"))


def test_copiar_biblioteca_salta_un_archivo_cambiado(tmp_path):
    origen = tmp_path / "bib"
    sfx.construir_biblioteca(origen)
    (origen / "pop-01.wav").write_bytes(b"RIFF cambiado")
    copiados = sfx.copiar_biblioteca(tmp_path / "proyecto", origen)
    assert "pop-01.wav" not in copiados and "pop-02.wav" in copiados
    assert not (tmp_path / "proyecto" / "pop-01.wav").exists()
    assert [s["archivo"] for s in sonido.leer_biblioteca(str(tmp_path / "proyecto"))] == sorted(copiados)


# ------------------------------------------------------------------ colocación
def test_eventos_saneados():
    """Mismo criterio que el contrato (estilo.sfx_eventos, espejo de app/src/lib/replica.ts): lo que no cumple se quita
    entero (no se acota), ganancia_db de -40 a 6 y -12 si no viene, y hasta 20 eventos."""
    evs = sonido.eventos({"sfx_eventos": [
        {"tipo": "whoosh", "en": "corte", "frecuencia": 3, "ganancia_db": 6},
        {"tipo": "whoosh", "en": "corte", "frecuencia": 0.5, "ganancia_db": 6},
        {"tipo": "click", "en": "zoom", "frecuencia": 1, "ganancia_db": -40},
        {"tipo": "boom", "en": "corte"}, {"tipo": "pop", "en": "<script>"}, "x", {"tipo": "pop", "en": "corte"},
        {"tipo": "pop", "en": "corte", "frecuencia": 1, "archivo": "x.wav"},
        {"tipo": "pop", "en": "palabra_resaltada", "frecuencia": True, "ganancia_db": float("nan")},
        {"tipo": "pop", "en": "palabra_resaltada", "frecuencia": 1}]})
    assert evs == [{"tipo": "whoosh", "en": "corte", "frecuencia": 0.5, "ganancia_db": 6.0},
                   {"tipo": "click", "en": "zoom", "frecuencia": 1.0, "ganancia_db": -40.0},
                   {"tipo": "pop", "en": "palabra_resaltada", "frecuencia": 1.0, "ganancia_db": -12.0}]
    assert sonido.eventos({}) == sonido.eventos(None) == sonido.eventos({"sfx_eventos": "x"}) == []
    uno = {"tipo": "pop", "en": "corte", "frecuencia": 1}
    assert len(sonido.eventos({"sfx_eventos": [uno] * 30})) == 20


@pytest.mark.parametrize("f,esperado", [(1, 8), (0.5, 4), (0.25, 2), (0, 0), (0.34, 2)])
def test_frecuencia_respetada_y_repartida(f, esperado):
    idx = sonido.elegidos(8, f)
    assert len(idx) == esperado
    if len(idx) > 1:
        assert max(np.diff(idx)) - min(np.diff(idx)) <= 1


BIBLIO = [{"archivo": f"{t}-0{i}.wav", "tipo": t, "golpe_s": 0.1, "duracion_s": 0.5}
          for t in ("whoosh", "pop") for i in (1, 2, 3)]


def test_colocar_determinista_sin_repetir_seguido_y_sin_pisarse():
    momentos = {"corte": [1.0, 2.0, 3.0, 4.0, 5.0, 6.0], "zoom": [2.05, 7.0, 8.0]}
    evs = [{"tipo": "whoosh", "en": "corte", "frecuencia": 1.0, "ganancia_db": -12},
           {"tipo": "whoosh", "en": "zoom", "frecuencia": 1.0, "ganancia_db": -6}]
    a = sonido.colocar(evs, momentos, BIBLIO)
    assert a == sonido.colocar(evs, momentos, BIBLIO)
    assert [t for _, t, *_ in a] == [1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 8.0]  # 2.05 se pisa con el corte de 2.0
    archivos = [f for f, *_ in a]
    assert all(x != y for x, y in zip(archivos, archivos[1:]))
    assert a[0][3] == round(10 ** (-12 / 20), 4) and a[-1][3] == round(10 ** (-6 / 20), 4)


# ------------------------------------------------------------------ render (build.py)
PALABRAS = [{"text": "hola", "start": i * 0.5, "end": i * 0.5 + 0.4} for i in range(40)]
EVENTOS = [{"tipo": "whoosh", "en": "corte", "frecuencia": 1.0, "ganancia_db": -9},
           {"tipo": "pop", "en": "palabra_resaltada", "frecuencia": 0.5, "ganancia_db": -12},
           {"tipo": "impact", "en": "gancho", "frecuencia": 1.0, "ganancia_db": -6},
           {"tipo": "riser", "en": "cierre", "frecuencia": 1.0, "ganancia_db": -12}]


def construir(tmp_path, audio=None, extra=None, segmentos=([0.0, 6.0], [7.0, 13.0], [14.0, 21.0])):
    hace_falta("ffmpeg")
    spec = json.loads((KIT / "examples" / "spec.template.json").read_text(encoding="utf-8"))
    spec.pop("music", None)
    spec["scenes"] = []
    spec["captions"] = {**spec.get("captions", {}), "highlight": ["hola"]}
    if audio is not None:
        spec["audio"] = audio
    spec.update(extra or {})
    (tmp_path / "assets").mkdir(parents=True, exist_ok=True)
    (tmp_path / "spec.json").write_text(json.dumps(spec), encoding="utf-8")
    (tmp_path / "segments.json").write_text(json.dumps({"speed": 1.0, "segments": list(segmentos)}), encoding="utf-8")
    (tmp_path / "transcript.json").write_text(json.dumps({"words": PALABRAS}), encoding="utf-8")
    from reelkit import ejecutar
    ejecutar.preparar_efectos(spec, tmp_path)
    proc = subprocess.run([sys.executable, str(KIT / "reelkit.py"), "build"], cwd=tmp_path, capture_output=True,
                          text=True)
    assert proc.returncode == 0, proc.stderr + proc.stdout
    return (tmp_path / "index.html").read_text(encoding="utf-8")


def audios(index):
    return [dict(re.findall(r'data-([a-z-]+)="([^"]*)"', a), id=i, src=s)
            for i, a, s in re.findall(r'<audio id="([^"]+)"([^>]*)src="([^"]+)"', index)]


def test_sin_sfx_eventos_no_cambia_nada(tmp_path):
    a = construir(tmp_path / "a", {"sfx": "propios", "sfx_gain": 0.7})
    b = construir(tmp_path / "b", {"sfx": "propios", "sfx_gain": 0.7, "sfx_eventos": []})
    assert a == b
    assert not (tmp_path / "a" / "assets" / "sfx" / "manifest.json").exists()


def _mezcla(carpeta, index, dur):
    """Lo que suma el render: cada <audio> de efectos en su data-start, con su volumen (sin voz ni música)."""
    out = np.zeros(int(dur * 44100) + 44100)
    for a in audios(index):
        if not a["src"].startswith("assets/sfx/"):
            continue
        x = _muestras(carpeta / a["src"]) / 32768 * float(a["volume"])
        x = x[: int(float(a["duration"]) * 44100)]
        i = int(round(float(a["start"]) * 44100))
        out[i:i + len(x)] += x
    return out


def _energia(x, t, ancho=0.06):
    i, k = int(t * 44100), int(ancho * 44100)
    return float(np.sqrt(np.mean(x[max(0, i - k):i + k] ** 2)))


def test_con_sfx_eventos_suenan_en_sus_momentos(tmp_path):
    index = construir(tmp_path, {"sfx": "propios", "sfx_gain": 0.7, "sfx_eventos": EVENTOS})
    pistas = audios(index)
    srcs = [a["src"] for a in pistas]
    # los cortes y palabras ya no llevan los efectos de siempre (whoosh_N, pop.wav, impact.wav, riser.wav)
    assert not any(re.search(r"/(whoosh_\d|whoosh_suave|pop|impact|riser)\.wav$", s) for s in srcs)
    ev = [a for a in pistas if a["id"].startswith("ev-")]
    golpes = {}
    manif = {s["archivo"]: s for s in json.loads((BIB / "manifest.json").read_text(encoding="utf-8"))["sonidos"]}
    for a in ev:
        s = manif[a["src"].rsplit("/", 1)[1]]
        golpes.setdefault(s["tipo"], []).append(round(float(a["start"]) + s["golpe_s"] - 1 / 30, 3))
    # cortes: los dos saltos de la voz (6 s y 12 s en el reel); gancho en 0; cierre en su instante
    assert [t for t in golpes["whoosh"] if t < 12.5] == pytest.approx([6.0, 12.0], abs=0.01)
    assert golpes["impact"] == pytest.approx([0.0], abs=0.02) or golpes["impact"][0] < 0.05
    assert len(golpes["riser"]) == 1
    # palabra resaltada con frecuencia 0,5: la mitad (redondeo hacia abajo) de las palabras con punch-in
    assert 3 <= len(golpes["pop"]) <= 12
    for a in ev:  # volumen = la ganancia del evento, y nada por encima de −3 dB
        assert float(a["volume"]) <= 10 ** (-6 / 20) + 1e-3
    archivos = [a["src"] for a in sorted(ev, key=lambda a: float(a["start"]))]
    assert all(x != y for x, y in zip(archivos, archivos[1:]))
    assert construir(tmp_path / "otra", {"sfx": "propios", "sfx_gain": 0.7, "sfx_eventos": EVENTOS}) == index
    # energía: alta en cada corte, baja entre ellos
    mezcla = _mezcla(tmp_path, index, 21)
    for t in (6.0, 12.0):
        assert _energia(mezcla, t) > 10 * _energia(mezcla, t - 0.5) + 1e-4, t


def test_frecuencia_de_cortes_en_el_render(tmp_path):
    seg = [[i * 2.0, i * 2.0 + 1.8] for i in range(10)]  # 9 saltos de voz
    index = construir(tmp_path, {"sfx_eventos": [{"tipo": "click", "en": "corte", "frecuencia": 1 / 3}]}, segmentos=seg)
    clicks = [a for a in audios(index) if "click-" in a["src"]]
    assert len(clicks) == 3


def test_extremo_a_extremo_contrato_de_c_hasta_los_sonidos_colocados(tmp_path):
    """Costura C→B: un spec con ritmo, audio.sfx_eventos y audio.musica (lo que escribe el análisis) pasa por el espejo
    del contrato (estilo.py) y por build hasta los <audio> colocados, sin render. audio.musica (bpm/fase de la pista del
    reel de referencia) no lo lee el motor: con él sale lo mismo que sin él; el pulso sale de music.pulso (pista de la marca)."""
    import estilo
    evs = [{"tipo": "whoosh", "en": "corte", "frecuencia": 1, "ganancia_db": -40},
           {"tipo": "impact", "en": "gancho", "frecuencia": 1},
           {"tipo": "click", "en": "zoom", "frecuencia": 0.5, "ganancia_db": 6}]
    musica = {"bpm": 128, "energia": "alta", "fase_s": 0.31, "claridad": 0.8}
    ritmo_ = {"plano_medio_s": 2.5, "zoom_cada_s": 4, "cortes_al_ritmo": True, "tipos_corte": {"duro": 0.7, "zoom": 0.3}}
    spec = {"ritmo": ritmo_, "audio": {"sfx_eventos": evs, "musica": musica}}
    assert estilo.ritmo(spec) == ritmo_ and estilo.musica(spec) == musica and estilo.sfx_eventos(spec) == evs
    assert [(e["tipo"], e["en"]) for e in sonido.eventos(spec["audio"])] == [(e["tipo"], e["en"]) for e in evs]

    extra = {"ritmo": ritmo_, "presenter": {"auto": {"every": 2, "zoom": 1.2}}}
    con = construir(tmp_path / "con", {"sfx_eventos": evs, "musica": musica}, extra=extra)
    assert con == construir(tmp_path / "sin", {"sfx_eventos": evs}, extra=extra)
    ev = [a for a in audios(con) if a["id"].startswith("ev-")]
    manif = {s["archivo"]: s for s in json.loads((BIB / "manifest.json").read_text(encoding="utf-8"))["sonidos"]}
    por_tipo = {}
    for a in ev:
        por_tipo.setdefault(manif[a["src"].rsplit("/", 1)[1]]["tipo"], []).append(float(a["volume"]))
    assert set(por_tipo) == {"whoosh", "impact", "click"}
    # la ganancia del contrato llega tal cual: −40 dB no sube a −30, −12 por defecto
    assert set(por_tipo["whoosh"]) == {round(10 ** (-40 / 20), 3)} and set(por_tipo["impact"]) == {round(10 ** (-12 / 20), 3)}
    assert set(por_tipo["click"]) == {round(10 ** (6 / 20), 3)}
    # sin music.pulso medido, cortes_al_ritmo no mueve nada: los cortes de imagen salen como con cortes_al_ritmo false
    sin_ritmo = construir(tmp_path / "base", {"sfx_eventos": evs},
                          extra={**extra, "ritmo": {**ritmo_, "cortes_al_ritmo": False}})
    assert re.findall(r'tl\.set\("#pres-move".*', sin_ritmo) == re.findall(r'tl\.set\("#pres-move".*', con)


def test_musica_sola_no_cambia_el_reel(tmp_path):
    a = construir(tmp_path / "a", {"sfx": "propios", "sfx_gain": 0.7})
    b = construir(tmp_path / "b", {"sfx": "propios", "sfx_gain": 0.7, "musica": {"bpm": 90, "energia": "baja"}})
    assert a == b


# ------------------------------------------------------------------ ritmo
@pytest.fixture(scope="module")
def clics(tmp_path_factory):
    hace_falta("ffmpeg")
    ruta = tmp_path_factory.mktemp("ritmo") / "clics.m4a"  # 120 bpm, primer golpe en 0,25 s
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i",
                    "aevalsrc='(random(0)*2-1)*exp(-mod(t-0.25+5,0.5)/0.01)*gte(t,0.25)':s=44100:d=20",
                    "-c:a", "aac", str(ruta)], check=True)
    return ruta


def test_medir_bpm_y_fase(clics):
    m = ritmo.medir(str(clics))
    assert m["bpm"] == pytest.approx(120, abs=0.5)
    assert min(abs(m["fase"] - 0.25), abs(m["fase"] - 0.75)) < 0.03


def test_medir_da_la_energia_con_la_escala_del_analisis(clics):
    """R7: la energía de la pista con la misma heurística y escala que audio.musica.energia del análisis del reel."""
    import importlib
    audio = importlib.import_module("analisis_reel.audio")
    x = audio.leer_audio(clics)
    assert ritmo.medir(str(clics))["energia"] == audio.energia(audio.pulso(x)) == "alta"


@pytest.mark.parametrize("fuente", ["anullsrc=d=8", "sine=frequency=440:duration=8", "anoisesrc=d=8:c=pink",
                                    "aevalsrc='sin(2*PI*220*t)*(0.6+0.4*sin(2*PI*0.3*t))':d=12"])
def test_sin_golpes_no_hay_pulso(tmp_path, fuente):
    hace_falta("ffmpeg")
    ruta = tmp_path / "sin_pulso.wav"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", fuente, "-ar", "44100", str(ruta)], check=True)
    assert ritmo.medir(str(ruta)) == {"bpm": None, "fase": None, "energia": None}


def test_al_pulso_mueve_solo_dentro_de_80_ms():
    spec = {"ritmo": {"cortes_al_ritmo": True}, "music": {"pulso": {"bpm": 120, "fase": 0.25}}}
    cuts = [(0.0, 1.0), (1.30, 1.15), (2.0, 1.0), (3.06, 1.15), (9.9, 1.0)]
    assert sonido.al_pulso(spec, cuts, 10.0) == [(0.0, 1.0), (1.25, 1.15), (2.0, 1.0), (3.06, 1.15), (9.9, 1.0)]
    assert sonido.al_pulso({**spec, "ritmo": {"cortes_al_ritmo": False}}, cuts, 10.0) == cuts
    assert sonido.al_pulso({"ritmo": {"cortes_al_ritmo": True}}, cuts, 10.0) == cuts


def test_al_pulso_vuelve_a_empezar_en_cada_vuelta_de_la_pista():
    """La música va en bucle: tras cada vuelta (vuelta_s, lo que dura la pista) la rejilla del pulso empieza de nuevo
    en su fase; los pulsos no siguen la rejilla de la primera vuelta."""
    pulso = {"bpm": 120, "fase": 0.25, "vuelta_s": 10.1}  # pulsos en 0,25 … 9,75 y luego en 10,35, 10,85…
    spec = {"ritmo": {"cortes_al_ritmo": True}, "music": {"pulso": pulso}}
    cuts = [(9.70, 1.0), (10.05, 1.0), (10.40, 1.0), (10.80, 1.0), (20.50, 1.0)]
    assert sonido.al_pulso(spec, cuts, 30.0) == [(9.75, 1.0), (10.05, 1.0), (10.35, 1.0), (10.85, 1.0), (20.45, 1.0)]
    # con media_start, la vuelta se cuenta en el reloj de la pista: el reel empieza 2 s dentro de ella
    spec["music"]["media_start"] = 2
    assert sonido.al_pulso(spec, [(8.40, 1.0)], 30.0) == [(8.35, 1.0)]


def test_cortes_al_pulso_en_el_render(tmp_path):
    # Con zoom automático cada 2 grupos: sin pulso, los cortes caen en el inicio de palabra (múltiplos de 0,5);
    # con pulso a 0,45 + k·0,5 (±80 ms), todos los cortes de imagen se mueven a ese pulso.
    base = {"presenter": {"auto": {"every": 2, "zoom": 1.2}}}
    sin = construir(tmp_path / "sin", extra=base)
    con = construir(tmp_path / "con", extra={**base, "ritmo": {"cortes_al_ritmo": True},
                                             "music": {"src": "no-existe.m4a", "pulso": {"bpm": 120, "fase": 0.45}}})
    t_sin = [float(t) for t in re.findall(r'tl\.set\("#pres-move",\{[^}]*\},([\d.]+)\)', sin)]
    t_con = [float(t) for t in re.findall(r'tl\.set\("#pres-move",\{[^}]*\},([\d.]+)\)', con)]
    movidos = [(a, b) for a, b in zip(t_sin, t_con) if a != b]
    assert movidos and len(t_sin) == len(t_con)
    for a, b in movidos:
        assert abs(a - b) <= 0.08 + 1e-9 and round((b - 0.45) / 0.5, 6) % 1 == 0


# ------------------------------------------------------------------ mezcla sin saturar
def test_limitar_pico_deja_el_pico_verdadero_bajo_cero(tmp_path):
    hace_falta("ffmpeg")
    reel = tmp_path / "reel.mp4"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "color=c=black:s=320x568:d=6:r=30",
                    "-f", "lavfi", "-i", "aevalsrc='1.6*sin(2*PI*220*t)+0.8*(random(0)*2-1)*lt(mod(t,0.5),0.02)':s=48000:d=6",
                    "-c:v", "libx264", "-c:a", "aac", "-shortest", str(reel)], check=True)
    from reelkit import ejecutar
    ejecutar.limitar_pico(reel)
    r = subprocess.run(["ffmpeg", "-hide_banner", "-nostats", "-i", str(reel), "-af", "ebur128=peak=true", "-f", "null",
                        "-"], capture_output=True, text=True).stderr
    pico = float(re.findall(r"Peak:\s+(-?[\d.]+) dBFS", r)[-1])
    assert pico < 0, pico
    assert subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v", "-show_entries", "stream=codec_name",
                           "-of", "csv=p=0", str(reel)], capture_output=True, text=True).stdout.strip() == "h264"


def test_mas_6_db_no_satura_tras_limitar_pico(tmp_path):
    """ganancia_db 6 → data-volume 1,995. HyperFrames 0.10.10 acepta hasta +12 dB (MAX_AUDIO_GAIN_DB) y mezcla en coma
    flotante (amix → pcm_f32le), así que lo que pasa de 1 no se recorta en la mezcla: llega entero a limitar_pico,
    que lo baja por debajo de 0 dBFS. +6 dB es «el doble de fuerte que el sonido tal cual», sin tope en el motor."""
    evs = [{"tipo": t, "en": en, "frecuencia": 1, "ganancia_db": 6}
           for t, en in (("impact", "gancho"), ("whoosh", "corte"), ("click", "palabra_resaltada"))]
    index = construir(tmp_path / "p", {"sfx_eventos": evs})
    assert {a["volume"] for a in audios(index) if a["id"].startswith("ev-")} == {str(round(10 ** (6 / 20), 3))}
    mezcla = _mezcla(tmp_path / "p", index, 22)
    t = np.arange(len(mezcla)) / 44100
    mezcla = mezcla + 0.5 * np.sin(2 * np.pi * 220 * t)  # la voz y la música debajo, a −6 dBFS
    assert np.abs(mezcla).max() > 1  # en enteros esto se recortaría
    crudo = tmp_path / "mezcla.f32"
    mezcla.astype("<f4").tofile(crudo)
    reel = tmp_path / "reel.mp4"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "color=c=black:s=320x568:d=22:r=30",
                    "-f", "f32le", "-ar", "44100", "-ac", "1", "-i", str(crudo), "-c:v", "libx264", "-c:a", "aac",
                    "-shortest", str(reel)], check=True)
    from reelkit import ejecutar
    ejecutar.limitar_pico(reel)
    r = subprocess.run(["ffmpeg", "-hide_banner", "-nostats", "-i", str(reel), "-af", "ebur128=peak=true", "-f", "null",
                        "-"], capture_output=True, text=True).stderr
    assert float(re.findall(r"Peak:\s+(-?[\d.]+) dBFS", r)[-1]) < 0


class _Ctx:
    def __init__(self, musica):
        self.entrada, self.avisos, self._m = {"entradas": {"musica": "m"}}, [], musica

    def ruta_entrada(self, _clave):
        return self._m

    def aviso(self, texto):
        self.avisos.append(texto)


def test_preparar_musica_mide_el_pulso_solo_con_cortes_al_ritmo(tmp_path, clics):
    from reelkit import ejecutar
    spec = {"music": {"pulso": {"bpm": 200, "fase": 0}}}  # un pulso que venga en el spec nunca se usa
    s = ejecutar.preparar_musica(_Ctx(clics), spec, tmp_path, 10.0)
    assert "pulso" not in s["music"]
    s = ejecutar.preparar_musica(_Ctx(clics), {**spec, "ritmo": {"cortes_al_ritmo": True}}, tmp_path, 10.0)
    assert s["music"]["pulso"]["bpm"] == pytest.approx(120, abs=0.5)
    # D8: el bucle va en compases enteros (9 de 2 s) desde 30 ms antes del primer golpe: la fase es esos 30 ms
    assert s["music"]["pulso"]["fase"] == pytest.approx(0.03, abs=0.03)
    assert s["music"]["pulso"]["vuelta_s"] == pytest.approx(18, abs=0.02)


# ------------------------------------------------------------------ auditoría 21-dic: cierre sting y efectos_cortes
STING = {"cta": {"t": 18.0, "keyword": "PALABRA", "label": "Comenta:", "box_at": 18.2, "type_at": 18.5, "dm_at": 19.0,
                 "style": "sting"}}


def _sting(index):
    return [a["src"] for a in audios(index) if a["id"].startswith("sting-")]


def test_sting_suena_en_la_ruta_por_defecto_con_el_ding(tmp_path):
    (tmp_path / "assets" / "sfx").mkdir(parents=True)  # la biblioteca de siempre (aquí, solo el ding)
    (tmp_path / "assets" / "sfx" / "sfx_010.mp3").write_bytes(b"")
    assert _sting(construir(tmp_path, extra=STING)) == ["assets/sfx/sfx_010.mp3"]


def test_sting_suena_con_sfx_eventos_con_un_impacto_de_la_biblioteca(tmp_path):
    index = construir(tmp_path, {"sfx_eventos": [{"tipo": "whoosh", "en": "corte", "frecuencia": 1.0}]}, extra=STING)
    assert len(_sting(index)) == 1 and re.fullmatch(r"assets/sfx/impact-\d{2}\.wav", _sting(index)[0])


@pytest.mark.parametrize("eventos", [None, EVENTOS])
def test_sting_suena_con_el_golpe_propio(tmp_path, eventos):
    audio = {"sfx": "propios", "sfx_gain": 0.7, **({"sfx_eventos": eventos} if eventos else {})}
    assert _sting(construir(tmp_path, audio, extra=STING)) == ["assets/sfx/impact.wav"]


def test_efectos_cortes_ninguno_quita_los_whoosh_de_sfx_eventos(tmp_path):
    ev = {"sfx_eventos": [{"tipo": "whoosh", "en": "corte", "frecuencia": 1.0}]}
    todos = [a for a in audios(construir(tmp_path / "a", ev)) if "whoosh-" in a["src"]]
    assert len(todos) >= 2
    ninguno = audios(construir(tmp_path / "b", ev, extra={"montaje": {"efectos_cortes": "ninguno"}}))
    assert not [a for a in ninguno if "whoosh-" in a["src"]]


def _golpes(index):
    manif = {s["archivo"]: s for s in json.loads((BIB / "manifest.json").read_text(encoding="utf-8"))["sonidos"]}
    golpes = {}
    for a in audios(index):
        if a["id"].startswith("ev-"):
            s = manif[a["src"].rsplit("/", 1)[1]]
            golpes.setdefault(s["tipo"], []).append(round(float(a["start"]) + s["golpe_s"] - 1 / 30, 3))
    return golpes


def test_zooms_puntuales_suenan_en_zoom_y_no_como_palabra_resaltada(tmp_path):
    # M2/HF-2: los zooms de P8 iban sueltos en `punches` (que va por parejas palabra/vuelta) y momentos() tomaba
    # punches[::2]: el 1.º y el 3.º zoom sonaban como palabra resaltada y el 2.º no sonaba en «zoom».
    eventos = [{"tipo": "pop", "en": "palabra_resaltada", "frecuencia": 1.0, "ganancia_db": -12},
               {"tipo": "whoosh", "en": "zoom", "frecuencia": 1.0, "ganancia_db": -9}]
    index = construir(tmp_path, {"sfx": "propios", "sfx_gain": 0.7, "sfx_eventos": eventos},
                      {"captions": {"highlight": []},
                       "presenter": {"face": [540, 600], "cuts": [[0, 1.0]],
                                     "zooms": [{"en_frac": 0.2, "zoom": 1.3}, {"en_frac": 0.5, "zoom": 1.2},
                                               {"en_frac": 0.8, "zoom": 1.4}]}})
    zooms = [float(t) for t in re.findall(r'tl\.set\("#pres-move",\{x:[-\d.]+,y:[-\d.]+,scale:1\.[234]000\},([\d.]+)\);', index)]
    golpes = _golpes(index)
    assert len(zooms) == 3 and "pop" not in golpes, golpes
    assert golpes["whoosh"] == pytest.approx(zooms, abs=0.02), (golpes, zooms)
