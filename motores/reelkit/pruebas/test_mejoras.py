"""F9 (carril B): mejoras del motor reelkit sin tocar build.py, core.py ni layers.py.

Q2 énfasis automático · Q3 muletillas y huecos · Q4 umbral de silencio por clip · Q5 cierre sincronizado ·
Q6 volumen normalizado. Todas activas por defecto y cada una se apaga con opciones.mejoras.{enfasis, muletillas,
umbral_auto, cierre_sync, volumen} = false.
"""
from __future__ import annotations

import importlib.util
import json
import subprocess

import pytest

from conftest import MOTORES, ejecutar_motor, hace_falta
from test_reelkit import KIT_FALSO

from reelkit import calidad


@pytest.fixture(scope="module")
def m():
    sp = importlib.util.spec_from_file_location("motor_reelkit_mejoras", MOTORES / "reelkit" / "ejecutar.py")
    mod = importlib.util.module_from_spec(sp)
    sp.loader.exec_module(mod)
    return mod


def p(texto, inicio, fin):
    return {"texto": texto, "inicio": inicio, "fin": fin}


# ------------------------------------------------------------------ opciones.mejoras

def test_mejoras_por_defecto_todas_activas(m):
    todas = {"enfasis": True, "muletillas": True, "umbral_auto": True, "cierre_sync": True, "volumen": True}
    assert m.leer_mejoras(None) == todas
    assert m.leer_mejoras({}) == todas
    assert m.leer_mejoras({"volumen": False}) == dict(todas, volumen=False)


@pytest.mark.parametrize("valor", [True, "no", [], {"volumen": "no"}, {"volumen": 0}, {"otra": False}])
def test_mejoras_malas(m, valor):
    with pytest.raises(m.motor.ErrorMotor) as e:
        m.leer_mejoras(valor)
    assert e.value.codigo == "opciones_invalidas"


# ------------------------------------------------------------------ Q2 énfasis

FRASE = [p("Te", 0.0, 0.2), p("regalo", 0.2, 0.6), p("20€", 0.6, 1.0), p("y", 1.0, 1.1), p("es", 1.1, 1.2),
         p("gratis.", 1.2, 1.6), p("Son", 6.0, 6.2), p("3", 6.2, 6.4), p("pasos", 6.4, 6.8), p("sencillos.", 6.8, 7.4),
         p("Comenta", 11.0, 11.4), p("GUIA", 11.4, 11.8)]


def test_enfasis_rellena_numeros_dinero_gratis_y_cierre(m):
    spec = {"captions": {"highlight": [], "green": []}, "cta": {"keyword": "GUIA"}}
    nuevo = m.enfasis_auto(spec, FRASE)
    hl, verde = nuevo["captions"]["highlight"], nuevo["captions"]["green"]
    assert "GUIA" in hl and "3" in hl
    assert {"20€", "gratis"} <= set(hl) and {"20€", "gratis"} <= set(verde)  # dinero y gratis, en verde
    assert spec["captions"]["highlight"] == []  # no cambia el spec de entrada


def test_enfasis_como_mucho_2_cada_5_s(m):
    muchas = [p(str(i), i * 0.3, i * 0.3 + 0.2) for i in range(1, 15)]  # 14 números en 4,4 s
    hl = m.enfasis_auto({"captions": {}}, muchas)["captions"]["highlight"]
    assert 1 <= len(hl) <= 2


def test_enfasis_pone_al_menos_una_cada_5_s_aunque_no_haya_numeros(m):
    palabras = [p("Hoy", 0.0, 0.3), p("aprendemos", 0.3, 0.9), p("algo", 0.9, 1.2), p("importante", 5.5, 6.1),
                p("sobre", 6.1, 6.4), p("productividad", 6.4, 7.2)]
    hl = m.enfasis_auto({"captions": {}}, palabras)["captions"]["highlight"]
    assert "aprendemos" in hl and "productividad" in hl


def test_enfasis_respeta_lo_que_ya_viene(m):
    spec = {"captions": {"highlight": ["Hola"], "green": []}}
    assert m.enfasis_auto(spec, FRASE) == spec
    spec = {"captions": {"highlight": [], "green": ["gratis"]}}
    assert m.enfasis_auto(spec, FRASE) == spec


def test_enfasis_no_resalta_la_palabra_de_relleno_del_cierre(m):
    palabras = [p("Comenta", 0.0, 0.4), p("PALABRA", 0.4, 0.9)]
    hl = m.enfasis_auto({"captions": {}, "cta": {"keyword": "PALABRA"}}, palabras)["captions"]["highlight"]
    assert "PALABRA" not in hl


def test_enfasis_en_identico_sin_resaltado_del_reel_no_inventa(m):
    """Modo idéntico: si el reel no resalta (sin look.caption.resaltado_color), ninguna palabra sale resaltada."""
    spec = {"modo": "identico", "captions": {}, "cta": {"keyword": "GUIA"}, "look": {"caption": {"color": "white"}}}
    assert m.enfasis_auto(spec, FRASE) == spec
    con_marca = {**spec, "modo": "marca"}  # en modo marca, como siempre
    assert m.enfasis_auto(con_marca, FRASE)["captions"]["highlight"]


def _charla(n=100):
    largas = ["sencillamente", "importante", "diferencia", "resultado", "problema", "historia", "momento", "persona"]
    return [p(largas[i % 8] if i % 3 == 0 else "la", i * 0.4, i * 0.4 + 0.35) for i in range(n)]


def _resaltadas(hl, palabras):
    return sum(1 for w in palabras if m_limpia(w["texto"]) in hl)


def m_limpia(t):
    return t.strip().strip(",.;:¿?¡!")


@pytest.mark.parametrize("frecuencia, esperado", [(None, 25), (0.1, 10), (0.3, 30), (0.0, 0)])
def test_enfasis_en_identico_sigue_la_frecuencia_del_reel(m, frecuencia, esperado):
    """Con resaltado_color, cuántas palabras salen resaltadas lo dice resaltado_frecuencia (0,25 si no viene)."""
    caption = {"resaltado_color": "#FFE600", **({} if frecuencia is None else {"resaltado_frecuencia": frecuencia})}
    palabras = _charla()
    nuevo = m.enfasis_auto({"modo": "identico", "captions": {}, "look": {"caption": caption}}, palabras)
    hl = nuevo.get("captions", {}).get("highlight", [])
    assert abs(_resaltadas(hl, palabras) - esperado) <= 3, (hl, _resaltadas(hl, palabras))


# ------------------------------------------------------------------ Q3 muletillas y huecos

def test_muletillas_y_huecos(m):
    palabras = [p("Eh,", 0.0, 0.3), p("hoy", 0.35, 0.6), p("te", 0.6, 0.7), p("em", 0.75, 1.0), p("cuento", 1.0, 1.4),
                p("algo.", 1.4, 1.7), p("Este", 1.8, 2.0), p("truco", 2.0, 2.4), p("es", 3.0, 3.2), p("este.", 3.2, 3.5)]
    cortes = m.cortes_de_muletillas(palabras)
    assert [0.0, 0.3] in cortes          # «Eh,» al principio
    assert [0.75, 1.0] in cortes         # «em»
    assert [1.8, 2.0] not in cortes      # «Este truco…»: «Este» sin coma ni pausa es una palabra de verdad
    assert [3.2, 3.5] not in cortes      # «este.» en mitad de frase es una palabra de verdad
    assert [2.46, 2.94] in cortes        # hueco de 0,6 s entre «truco» y «es», con 0,06 s de margen a cada lado
    assert not any(a < 1.7 < b for a, b in cortes)  # 0,1 s entre «algo.» y «Este»: no es un hueco



@pytest.mark.parametrize("este, siguiente_en, cortado", [
    ("Este,", 2.1, True),     # con coma
    ("Este…", 2.1, True),     # con puntos suspensivos
    ("Este", 2.5, True),      # pausa de 0,5 s detrás
    ("Este", 2.25, False),    # pausa de 0,25 s: no
    ("Este", 2.0, False),     # «Este truco»: palabra de verdad
])
def test_este_al_inicio_solo_es_muletilla_con_coma_o_pausa(m, este, siguiente_en, cortado):
    palabras = [p("algo.", 1.4, 1.7), p(este, 1.8, 2.0), p("truco", siguiente_en, siguiente_en + 0.3), p("ya.", 3.0, 3.2)]
    assert ([1.8, 2.0] in m.cortes_de_muletillas(palabras)) is cortado

# ------------------------------------------------------------------ Q4 umbral por clip

@pytest.mark.parametrize("media, umbral", [(-20.0, -38), (-15.0, -33), (-5.0, -28), (-40.0, -50), (-80.0, -50)])
def test_umbral_de_silencio(m, media, umbral):
    assert m.umbral_silencio(media) == umbral


# ------------------------------------------------------------------ Q5 cierre sincronizado

CIERRE = {"desde_el_final": 5.0, "t": 0.0, "keyword": "GUIA", "box_at": 0.4, "type_at": 1.0, "dm_at": 1.6}


def test_cierre_entra_0_3_s_antes_de_comenta(m):
    spec = {"cta": dict(CIERRE)}
    palabras = [p("Hola", 0.2, 0.5), p("Comenta", 20.0, 20.4), p("GUIA", 20.4, 20.9)]
    nuevo = m.cierre_sincronizado(spec, palabras, 23.0)
    assert nuevo["cta"]["t"] == pytest.approx(19.7)
    assert nuevo["cta"]["box_at"] == pytest.approx(20.1) and nuevo["cta"]["dm_at"] == pytest.approx(21.3)
    assert "desde_el_final" not in nuevo["cta"]
    assert spec["cta"]["desde_el_final"] == 5.0


def test_cierre_con_comenta_muy_al_final_entra_antes_para_caber(m):
    """Si el cierre entero (hasta dm_at) no cabe antes del margen final, adaptar_spec encogería TODOS los tiempos del
    spec: el cierre entra antes de «comenta» lo justo para caber."""
    spec = {"cta": dict(CIERRE)}
    nuevo = m.cierre_sincronizado(spec, [p("Hola", 0.2, 0.5), p("Comenta", 21.5, 21.9)], 23.0)
    assert nuevo["cta"]["dm_at"] <= 23.0 - m.MARGEN_FINAL + 1e-9
    assert nuevo["cta"]["t"] == pytest.approx(23.0 - m.MARGEN_FINAL - 1.6)
    assert m.adaptar_spec(nuevo, 23.0)[1] == 1.0


def test_cierre_sin_comenta_sigue_desde_el_final(m):
    spec = {"cta": dict(CIERRE)}
    assert m.cierre_sincronizado(spec, [p("Hola", 0.2, 0.5)], 23.0) == spec


def test_cierre_con_comenta_al_principio_no_se_mueve(m):
    """Un «comenta» en la primera mitad no es el cierre (taparía medio vídeo)."""
    spec = {"cta": dict(CIERRE)}
    assert m.cierre_sincronizado(spec, [p("comenta", 3.0, 3.4), p("y", 3.4, 3.5)], 23.0) == spec


def test_cierre_con_tiempo_fijo_no_se_toca(m):
    spec = {"cta": {"t": 10.0, "keyword": "GUIA", "box_at": 10.4, "type_at": 11.0, "dm_at": 11.6}}
    assert m.cierre_sincronizado(spec, [p("Comenta", 20.0, 20.4)], 23.0) == spec


# ------------------------------------------------------------------ de punta a punta (kit falso)

DETECTAR_ANOTA = r'''
import json, os
def detect_speech(src, noise=-35, min_sil=0.2, pad=0.06):
    open(os.environ["MCLIPS_PRUEBA_RUIDO"], "w").write(json.dumps(noise))
    return [[0.0, 4.0], [5.0, 9.0]]
'''


@pytest.fixture()
def kit(tmp_path):
    carpeta = tmp_path / "kit"
    carpeta.mkdir()
    (carpeta / "reelkit.py").write_text(DETECTAR_ANOTA + "\nif __name__ == '__main__':\n" +
                                        "\n".join("    " + l for l in KIT_FALSO.strip().splitlines()) + "\n",
                                        encoding="utf-8")
    return carpeta


@pytest.fixture(scope="module")
def clip_bajo(tmp_path_factory):
    """10 s con un tono a −30 dB (voz baja)."""
    hace_falta("ffmpeg")
    ruta = tmp_path_factory.mktemp("bajo") / "bajo.mp4"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "testsrc=size=180x320:rate=30:duration=10",
                    "-f", "lavfi", "-i", "sine=frequency=440:duration=10", "-af", "volume=-30dB",
                    "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-c:a", "aac", str(ruta)],
                   check=True)
    return ruta


@pytest.fixture()
def archivos(tmp_path, clip_bajo):
    spec = tmp_path / "spec.json"
    spec.write_text(json.dumps({"scenes": [], "footage": "assets/talk_tight.mp4",
                                "captions": {"highlight": [], "green": []}, "cta": dict(CIERRE, keyword="GUIA")}),
                    encoding="utf-8")
    tr = tmp_path / "transcripcion.json"
    tr.write_text(json.dumps({"palabras": [p("Eh,", 0.1, 0.4), p("tengo", 0.45, 0.8), p("3", 0.8, 1.0),
                                           p("trucos.", 1.0, 1.5), p("Comenta", 6.0, 6.4), p("GUIA", 6.4, 6.9)]}),
                  encoding="utf-8")
    return {"video": clip_bajo, "transcripcion": tr, "spec": spec}


def correr(crear_trabajo, archivos, kit, tmp_path, opciones):
    entrada = crear_trabajo("reelkit", archivos, opciones)
    ruido = tmp_path / "ruido.json"
    proc, res = ejecutar_motor("reelkit", entrada, {"MCLIPS_REELKIT": str(kit), "MCLIPS_PRUEBA_RUIDO": str(ruido), "MCLIPS_REELKIT_CONSERVAR": "1"})
    assert res["estado"] == "ok", (proc.stderr, res)
    proyecto = entrada.parent / "salida" / "proyecto"
    leer = lambda n: json.loads((proyecto / n).read_text(encoding="utf-8"))  # noqa: E731
    return {"spec": leer("spec.json"), "segments": leer("segments.json")["segments"],
            "palabras": [w["text"] for w in leer("transcript.json")["words"]], "ruido": json.loads(ruido.read_text()),
            "volumen": calidad.medir_volumen(proyecto / "assets" / "talk_tight.mp4"), "res": res,
            "canales": canales(proyecto / "assets" / "talk_tight.mp4")}


def canales(video) -> int:
    out = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "a", "-show_entries", "stream=channels",
                          "-of", "csv=p=0", str(video)], capture_output=True, text=True, check=True).stdout
    return int(out.strip())


APAGADAS = {"mejoras": {"enfasis": False, "muletillas": False, "umbral_auto": False, "cierre_sync": False,
                        "volumen": False}}


def test_con_las_mejoras(crear_trabajo, archivos, kit, tmp_path):
    hace_falta("ffmpeg", "ffprobe")
    r = correr(crear_trabajo, archivos, kit, tmp_path, {})
    # Q2: énfasis en el número y en la palabra del cierre
    assert {"3", "GUIA"} <= set(r["spec"]["captions"]["highlight"])
    # Q3: «Eh,» fuera del audio y de los subtítulos
    assert r["palabras"] == ["tengo", "3", "trucos.", "Comenta", "GUIA"]
    assert not any(a < 0.25 < b for a, b in r["segments"]), r["segments"]
    # Q3: el hueco de 5,5 s entre «trucos.» y «Comenta» también sale
    assert not any(a < 4.5 < b for a, b in r["segments"]), r["segments"]
    # Q4: el tono a −30 dB da una media de unos −39 dB: umbral = media − 18, con el tope de −50
    assert r["ruido"] == -50 or -60 < r["ruido"] < -40, r["ruido"]
    # Q5: el cierre entra 0,3 s antes de «Comenta»
    assert r["spec"]["cta"]["t"] == pytest.approx(5.7)
    # Q6: −14 LUFS
    lufs, pico = r["volumen"]
    assert abs(lufs - (-14)) < 2 and pico <= -0.5, r["volumen"]
    # El render de HyperFrames sale en estéreo: una voz mono medida a −14 subía a −11 LUFS al duplicarse (+3 LU).
    # Se normaliza ya en estéreo para que el reel quede en −14.
    assert r["canales"] == 2


def test_sin_las_mejoras_todo_como_antes(crear_trabajo, archivos, kit, tmp_path):
    hace_falta("ffmpeg", "ffprobe")
    r = correr(crear_trabajo, archivos, kit, tmp_path, APAGADAS)
    assert r["spec"]["captions"]["highlight"] == []
    assert r["palabras"] == ["Eh,", "tengo", "3", "trucos.", "Comenta", "GUIA"]
    assert r["segments"] == [[0.0, 4.0], [5.0, 9.0]]
    assert r["ruido"] == -35                                   # el de siempre del kit
    assert r["spec"]["cta"]["t"] == pytest.approx(9.0 - 5.0)    # desde_el_final, como hoy
    lufs, _ = r["volumen"]
    assert lufs < -30, r["volumen"]                             # sin normalizar
