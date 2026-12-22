"""Motor analisis_reel (Fase 7 · R1, R2, R7) con vídeos y audios sintéticos de segundos conocidos."""
from __future__ import annotations

import json
import sys
from pathlib import Path

import jsonschema
import numpy as np
import pytest
from PIL import Image

from analisis_reel import audio, video
from analisis_reel.ejecutar import imagen, momento, musica, ritmo, sfx_eventos
from conftest import ejecutar_motor, esquema, hace_falta, preparar_trabajo

sys.path.insert(0, str(Path(__file__).resolve().parent))
import sinteticos as s  # noqa: E402

UN_FOTOGRAMA = 1 / s.FPS


@pytest.fixture(scope="module")
def carpeta(tmp_path_factory) -> Path:
    hace_falta("ffmpeg")
    return tmp_path_factory.mktemp("analisis_reel")


@pytest.fixture(scope="module")
def reel(carpeta) -> Path:
    return s.video_cortes(carpeta)


@pytest.fixture(scope="module")
def golpes_wav(carpeta) -> Path:
    return s.audio_golpes(carpeta / "golpes.wav")


def _golpes(ruta: Path) -> list[audio.Golpe]:
    return audio.analizar(audio.leer_audio(ruta))["golpes"]


# ------------------------------------------------------------------ R1 · vídeo

def test_cortes_clasificados_en_su_segundo(reel):
    r, _ = video.analizar(reel)
    assert [c["tipo"] for c in r.cortes] == [tipo for _, tipo in s.CORTES]
    for c, (t, tipo) in zip(r.cortes, s.CORTES):
        tolerancia = UN_FOTOGRAMA + 0.005 if tipo == "duro" else c["dur_s"] / 2 + UN_FOTOGRAMA
        assert abs(c["t"] - t) <= tolerancia, (c, t)
    assert r.duracion_s == pytest.approx(s.DURACION_VIDEO, abs=UN_FOTOGRAMA)


def test_el_flash_no_es_corte_y_el_punch_in_es_zoom(reel):
    r, _ = video.analizar(reel)
    assert r.flashes == [pytest.approx(s.FLASH_S, abs=UN_FOTOGRAMA)]
    assert all(abs(c["t"] - s.FLASH_S) > 0.2 for c in r.cortes)
    assert len(r.zooms) == 1
    assert r.zooms[0]["t"] == pytest.approx(s.ZOOM_S, abs=UN_FOTOGRAMA)
    assert r.zooms[0]["escala"] == pytest.approx(1.3, abs=0.05)


def test_pantalla_partida_solo_cuenta_el_cambio_de_plano(carpeta):
    """Prueba real del 20-dic (reel DFBcZuGxMOv): los cambios de subtítulo y el desplazamiento de la grabación de arriba
    salían como cortes «duros» (plano medio 1,11 s en vez de ~1,5). Un cambio que no tapa más de un cuarto del cuadro
    (un subtítulo, una mano, un desplazamiento) no es un corte; la mitad de la pantalla que cambia de plano, sí."""
    r, _ = video.analizar(s.video_partido(carpeta))
    assert [c["t"] for c in r.cortes] == [pytest.approx(s.CORTE_PARTIDA_S, abs=2 * UN_FOTOGRAMA)], r.cortes


def test_elegir_rafagas_respeta_el_tope_y_reparte():
    cortes = [1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 8.0]
    subs = [0.5, 1.1, 2.5, 4.5, 6.5, 8.5, 9.5]
    r = video.elegir_rafagas(cortes, subs, 6)
    assert len(r) == 6
    assert sum(1 for _, m in r if m == "corte") == 3
    assert (1.1, "subtitulo") not in r  # a 0,1 s de un corte: ya sale en la ráfaga del corte
    assert video.elegir_rafagas([], subs, 4) == [(t, "subtitulo") for t in video.repartir(sorted(subs), 4)]
    assert video.elegir_rafagas(cortes, [], 0) == []


def test_tiras_de_5_fotogramas_a_12_fps(reel, tmp_path):
    tiras = video.sacar_tiras(reel, [(2.0, "corte")], tmp_path, s.DURACION_VIDEO)
    assert len(tiras) == 1
    assert tiras[0]["tiempos"] == pytest.approx([2.0 - 2 / 12, 2.0 - 1 / 12, 2.0, 2.0 + 1 / 12, 2.0 + 2 / 12], abs=1e-3)
    img = Image.open(tmp_path / tiras[0]["archivo"])
    assert img.height == video.ALTO_TIRA
    assert img.width == 5 * 270 + 4 * 4
    # antes del corte, testsrc2 (colores vivos); después, mandelbrot: las mitades de la tira no se parecen
    a = np.asarray(img.crop((0, 0, 270, 480)), dtype=float)
    b = np.asarray(img.crop((4 * 274, 0, 4 * 274 + 270, 480)), dtype=float)
    assert np.abs(a - b).mean() > 30


# ------------------------------------------------------------------ subtítulos · palabras resaltadas

@pytest.mark.parametrize("cada, esperado", [(3, 1 / 3), (None, 0.0)])
def test_resaltado_frecuencia(carpeta, cada, esperado):
    ruta, palabras = s.video_subtitulos(carpeta, resaltar_cada=cada)
    assert video.resaltado_frecuencia(ruta, palabras) == pytest.approx(esperado, abs=0.07)


def test_resaltado_karaoke_cuenta_todas_las_palabras(carpeta):
    # 3 palabras en pantalla y la que se dice en amarillo: cada palabra sale resaltada a su tiempo → 1, no 1/3
    ruta, palabras = s.video_subtitulos(carpeta, karaoke=True)
    assert video.resaltado_frecuencia(ruta, palabras) == 1.0


def test_fotos_en_reduce_al_ancho_pedido(carpeta):
    ruta, _ = s.video_subtitulos(carpeta, resaltar_cada=None)
    (foto,) = video.fotos_en(ruta, [1.0], ancho=180)
    assert foto.shape[:2] == (320, 180)


def test_resaltado_sin_texto_es_null(carpeta):
    ruta, palabras = s.video_subtitulos(carpeta, con_texto=False)
    assert video.resaltado_frecuencia(ruta, palabras) is None
    assert video.resaltado_frecuencia(ruta, []) is None  # sin transcripción, muestras repartidas: tampoco hay texto


# ------------------------------------------------------------------ R2 · golpes

def test_golpes_por_tipo_en_su_segundo_sin_contar_la_voz(golpes_wav):
    g = _golpes(golpes_wav)
    assert [x.tipo for x in g] == [tipo for _, tipo, _ in s.GOLPES]
    for x, (t, tipo, forma) in zip(g, s.GOLPES):
        esperado = t + 1.8 if tipo == "riser" else t  # el riser cuenta donde acaba
        assert abs(x.t - esperado) <= 0.1, (x, t)
        assert x.forma == forma


def test_la_voz_sola_no_da_golpes_ni_pulso(carpeta):
    for semilla in (3, 11, 29):
        x = audio.leer_audio(s.audio_voz(carpeta / f"voz{semilla}.wav", semilla=semilla))
        r = audio.analizar(x)
        assert r["golpes"] == [], semilla
        assert r["pulso"] is None, semilla


@pytest.mark.parametrize("bpm", [75, 90, 120, 140])
def test_bpm_de_la_musica(carpeta, bpm):
    x = audio.leer_audio(s.audio_musica(carpeta / f"m{bpm}.wav", bpm))
    r = audio.analizar(x)
    assert r["pulso"]["bpm"] == pytest.approx(bpm, abs=2)
    assert r["golpes"] == []  # el bombo y el charles son la música, no efectos


def test_bpm_con_voz_encima_y_energia(carpeta):
    r = audio.analizar(audio.leer_audio(s.audio_musica(carpeta / "m120v.wav", 120, con_voz=True)))
    assert r["pulso"]["bpm"] == pytest.approx(120, abs=2)
    assert r["pulso"]["fase_s"] == pytest.approx(0.2, abs=0.03)  # primer bombo
    assert audio.energia(r["pulso"]) == "alta"
    assert audio.energia({"bpm": 80, "claridad": 0.9}) == "baja"
    assert audio.energia(None) is None


def test_musica_lleva_la_fase_del_primer_pulso():
    """audio.musica del contrato: bpm, energía, claridad y fase_s (primer pulso, s) del pulso medido."""
    assert musica({"bpm": 120.0, "claridad": 0.9, "fase_s": 0.2}) == {"bpm": 120.0, "energia": "alta", "claridad": 0.9,
                                                                       "fase_s": 0.2}
    assert musica(None) is None


def test_golpes_con_musica_debajo(carpeta, golpes_wav):
    """Golpes + voz + música a 100 bpm: los 6 golpes y ninguno de la música."""
    a = audio.leer_audio(golpes_wav)
    m = audio.leer_audio(s.audio_musica(carpeta / "m100.wav", 100))
    g = audio.analizar(a + 0.5 * m[: len(a)])["golpes"]
    assert [x.tipo for x in g] == [tipo for _, tipo, _ in s.GOLPES]


# ------------------------------------------------------------------ momentos, sfx_eventos y ritmo

def test_momento_de_cada_golpe():
    cortes, zooms, palabras = [2.0, 6.0], [4.0], [7.0, 8.5]
    assert momento(2.2, cortes, zooms, palabras, 20) == "corte"
    assert momento(3.9, cortes, zooms, palabras, 20) == "zoom"
    assert momento(8.6, cortes, zooms, palabras, 20) == "palabra_resaltada"
    assert momento(1.0, cortes, zooms, palabras, 20) == "gancho"
    assert momento(18.0, cortes, zooms, palabras, 20) == "cierre"
    assert momento(12.0, cortes, zooms, palabras, 20) is None


def test_sfx_eventos_frecuencia_y_ganancia():
    golpes = [{"tipo": "whoosh", "en": "corte", "nivel_db": -20.0}, {"tipo": "whoosh", "en": "corte", "nivel_db": -24.0},
              {"tipo": "pop", "en": "palabra_resaltada", "nivel_db": -30.0}, {"tipo": "riser", "en": None, "nivel_db": -5.0},
              {"tipo": "impact", "en": "gancho", "nivel_db": 10.0}]
    ev = sfx_eventos(golpes, n_cortes=4, n_zooms=0, n_palabras=40, referencia_db=-20.0)
    assert ev == [
        {"tipo": "impact", "en": "gancho", "frecuencia": 1.0, "ganancia_db": 6},
        {"tipo": "pop", "en": "palabra_resaltada", "frecuencia": 0.1, "ganancia_db": -10},
        {"tipo": "whoosh", "en": "corte", "frecuencia": 0.5, "ganancia_db": -2},
    ]
    # medido: 1 de cada 20 palabras resaltada → 2 momentos de 40 palabras, el pop cae en 1 de 2
    medido = sfx_eventos(golpes, n_cortes=4, n_zooms=0, n_palabras=40, referencia_db=-20.0, resaltado=0.05)
    assert {"tipo": "pop", "en": "palabra_resaltada", "frecuencia": 0.5, "ganancia_db": -10} in medido
    # sin palabras resaltadas sigue contando al menos un momento (no divide por cero)
    cero = sfx_eventos(golpes, n_cortes=4, n_zooms=0, n_palabras=40, referencia_db=-20.0, resaltado=0.0)
    assert {"tipo": "pop", "en": "palabra_resaltada", "frecuencia": 1.0, "ganancia_db": -10} in cero


def test_ritmo_y_cortes_al_pulso():
    pulso = {"bpm": 120.0, "claridad": 0.9, "fase_s": 0.25}
    al = [{"t": t, "tipo": "duro"} for t in (1.25, 2.75, 4.26, 6.0)]
    r = ritmo(10.0, al + [{"t": 8.1, "tipo": "barrido"}], [{"t": 3.0}, {"t": 7.0}], pulso)
    assert r == {"plano_medio_s": 1.67, "zoom_cada_s": 5.0, "cortes_al_ritmo": True,
                 "tipos_corte": {"barrido": 0.2, "duro": 0.8}, "cortes_en_pulso": 0.6}  # 3 de 5 al pulso
    fuera = ritmo(10.0, [{"t": t, "tipo": "duro"} for t in (1.0, 2.0, 3.0)], [], pulso)
    assert fuera["cortes_al_ritmo"] is False and fuera["cortes_en_pulso"] == 0
    assert ritmo(10.0, [], [], None) == {"plano_medio_s": 10.0, "cortes_al_ritmo": False}



def test_ritmo_dentro_del_contrato():
    """Rangos de RITMO en app/src/lib/replica.ts: plano_medio_s 0,2–30 y zoom_cada_s 0,5–60."""
    largo = ritmo(90.0, [], [{"t": 40.0}], None)
    assert largo["plano_medio_s"] == 30 and largo["zoom_cada_s"] == 60
    rafaga = ritmo(1.0, [{"t": i / 10, "tipo": "duro"} for i in range(1, 10)], [{"t": 0.1 * i} for i in range(1, 9)], None)
    assert rafaga["plano_medio_s"] == 0.2 and rafaga["zoom_cada_s"] == 0.5


def test_sfx_eventos_tope_del_contrato():
    """Como mucho 20 eventos (MAX_EVENTOS en replica.ts): se quedan los más frecuentes."""
    tipos, momentos = ["whoosh", "pop", "impact", "riser", "click"], ["corte", "zoom", "palabra_resaltada", "gancho", "cierre"]
    golpes = [{"tipo": t, "en": m, "nivel_db": -20.0} for t in tipos for m in momentos]
    golpes += [{"tipo": "whoosh", "en": "corte", "nivel_db": -20.0}]
    ev = sfx_eventos(golpes, n_cortes=10, n_zooms=10, n_palabras=40, referencia_db=-20.0)
    assert len(ev) == 20
    assert {"tipo": "whoosh", "en": "corte", "frecuencia": 0.2, "ganancia_db": 0} in ev

# ------------------------------------------------------------------ el motor entero

@pytest.fixture(scope="module")
def corrida(carpeta, golpes_wav, tmp_path_factory):
    """El reel sintético con el audio de golpes y una transcripción con una palabra en el click (7,0 s)."""
    con_audio = s.video_cortes(carpeta / "con_audio", audio=golpes_wav)
    tr = carpeta / "transcripcion.json"
    palabras = [{"texto": f"p{i}", "inicio": t, "fin": t + 0.3} for i, t in enumerate([0.5, 3.0, 5.0, 7.0, 8.4, 12.0])]
    tr.write_text(json.dumps({"idioma": "es", "palabras": palabras}), encoding="utf-8")
    entrada = preparar_trabajo(tmp_path_factory.mktemp("motor"), "analisis_reel", {"video": con_audio, "transcripcion": tr},
                               {"rafagas_max": 6})
    proc, res = ejecutar_motor("analisis_reel", entrada)
    assert proc.returncode == 0, (proc.stderr, res)
    return entrada.parent, res


def test_motor_resultado_valido_con_su_esquema(corrida):
    _, res = corrida
    jsonschema.validate(res, esquema("resultado.schema.json"))
    assert res["estado"] == "ok"
    d = res["datos"]
    assert [c["tipo"] for c in d["cortes"]] == ["duro", "zoom", "barrido", "fundido"]
    assert d["duracion_s"] == pytest.approx(s.DURACION_AUDIO, abs=0.05)  # el vídeo se corta con el audio (12 s)
    assert d["ritmo"]["plano_medio_s"] == pytest.approx(d["duracion_s"] / 5, abs=0.01)
    assert d["ritmo"]["zoom_cada_s"] == pytest.approx(d["duracion_s"], abs=0.01)
    assert d["ritmo"]["tipos_corte"] == {"barrido": 0.25, "duro": 0.25, "fundido": 0.25, "zoom": 0.25}
    assert d["ritmo"]["cortes_al_ritmo"] is False
    assert d["audio"]["musica"] is None
    assert d["resaltado_frecuencia"] == 0.0  # testsrc2 lleva números blancos con borde: texto sin resaltar
    assert set(d["imagen"]) == {"brillo", "contraste", "saturacion"} and all(0 <= x <= 1 for x in d["imagen"].values())


def test_motor_golpes_en_su_momento(corrida):
    _, res = corrida
    en = {(g["tipo"], g["en"]) for g in res["datos"]["audio"]["golpes"]}
    assert {("whoosh", "corte"), ("pop", "zoom"), ("impact", "corte"), ("click", "palabra_resaltada")} <= en
    ev = {(e["tipo"], e["en"]): e for e in res["datos"]["audio"]["sfx_eventos"]}
    assert ev[("whoosh", "corte")]["frecuencia"] == 0.25  # 1 de 4 cortes
    assert ev[("impact", "corte")]["ganancia_db"] > ev[("whoosh", "corte")]["ganancia_db"]  # el impacto va más fuerte
    assert all(-30 <= e["ganancia_db"] <= 6 for e in ev.values())


def test_motor_rafagas_en_archivos(corrida):
    carpeta, res = corrida
    rafagas = res["datos"]["rafagas"]
    assert len(rafagas) == 6
    assert {r["motivo"] for r in rafagas} == {"corte", "subtitulo"}
    imagenes = {a["ruta"] for a in res["archivos"] if a["tipo"] == "imagen"}
    assert imagenes == {f"salida/rafagas/{r['archivo']}" for r in rafagas}
    for r in imagenes:
        assert (carpeta / r).is_file()
    guardado = json.loads((carpeta / "salida" / "analisis_reel.json").read_text(encoding="utf-8"))
    assert guardado == res["datos"]


def test_motor_sin_audio_ni_transcripcion(reel, tmp_path):
    entrada = preparar_trabajo(tmp_path, "analisis_reel", {"video": reel}, {"rafagas_max": 0})
    proc, res = ejecutar_motor("analisis_reel", entrada)
    assert proc.returncode == 0, res
    assert res["datos"]["audio"] is None
    assert res["datos"]["rafagas"] == []
    assert len(res["datos"]["cortes"]) == 4


@pytest.mark.parametrize("valor", [-1, 21, 2.5, True, "6"])
def test_motor_rafagas_max_invalido(reel, tmp_path, valor):
    entrada = preparar_trabajo(tmp_path, "analisis_reel", {"video": reel}, {"rafagas_max": valor})
    proc, res = ejecutar_motor("analisis_reel", entrada)
    assert proc.returncode == 1
    assert res["error"]["codigo"] == "opciones_invalidas"


def test_motor_con_un_archivo_que_no_es_video(tmp_path):
    malo = tmp_path / "malo.mp4"
    malo.write_bytes(b"esto no es un video")
    entrada = preparar_trabajo(tmp_path, "analisis_reel", {"video": malo})
    proc, res = ejecutar_motor("analisis_reel", entrada)
    assert proc.returncode == 1
    assert res["error"]["codigo"] == "video_ilegible"


# ------------------------------------------------------------------ P8: imagen medida con signalstats
@pytest.mark.parametrize("color, brillo, saturado", [("gray", (0.45, 0.55), False), ("red", (0.2, 0.4), True),
                                                     ("black", (0.0, 0.1), False)])
def test_imagen_brillo_y_saturacion(tmp_path, color, brillo, saturado):
    hace_falta("ffmpeg")
    ruta = tmp_path / f"{color}.mp4"
    s._ffmpeg("-f", "lavfi", "-i", f"color=c={color}:size=360x640:rate=10:d=2", "-pix_fmt", "yuv420p", str(ruta))
    m = imagen(ruta)
    assert brillo[0] <= m["brillo"] <= brillo[1] and m["contraste"] < 0.05
    assert (m["saturacion"] > 0.3) is saturado


def test_imagen_contraste_de_un_degradado(tmp_path):
    hace_falta("ffmpeg")
    ruta = tmp_path / "grad.mp4"
    s._ffmpeg("-f", "lavfi", "-i", "gradients=size=360x640:rate=10:d=2:c0=black:c1=white:speed=0", "-pix_fmt", "yuv420p",
              str(ruta))
    assert imagen(ruta)["contraste"] > 0.5
    assert imagen(tmp_path / "no_existe.mp4") is None


def test_imagen_de_10_bits_mide_igual_que_la_de_8(tmp_path):
    # M1: un bruto HDR del iPhone (HEVC de 10 bits) da signalstats de 0 a 1023; salía 4 veces más brillante.
    hace_falta("ffmpeg")
    medidas = []
    for pix, nombre in (("yuv420p", "ocho.mkv"), ("yuv420p10le", "diez.mkv")):
        s._ffmpeg("-f", "lavfi", "-i", "testsrc=size=360x640:rate=10:d=2", "-c:v", "ffv1", "-pix_fmt", pix,
                  str(tmp_path / nombre))
        medidas.append(imagen(tmp_path / nombre))
    ocho, diez = medidas
    assert all(abs(ocho[k] - diez[k]) < 0.03 for k in ocho), medidas
    assert all(0 <= v <= 1 for v in diez.values())
