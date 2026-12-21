"""Motor parecido (Fase 7, R8) con vídeos sintéticos: planos de colores, un círculo que se mueve y un subtítulo."""
from __future__ import annotations

import subprocess
import sys
from pathlib import Path

import cv2
import jsonschema
import numpy as np
import pytest

from conftest import ejecutar_motor, esquema, hace_falta
from parecido import medir

ANCHO, ALTO, FPS = 360, 640, 25
COLORES = [(40, 40, 160), (160, 60, 30), (30, 140, 40), (150, 150, 40), (120, 30, 130), (40, 130, 150)]


def cuadro(t: float, plano_s: float, texto_y: float) -> np.ndarray:
    img = np.zeros((ALTO, ANCHO, 3), np.uint8)
    img[:] = COLORES[int(t / plano_s) % len(COLORES)]
    cv2.circle(img, (int(60 + 30 * t) % ANCHO, 200), 40, (200, 200, 200), -1)
    y = int(texto_y * ALTO)
    for grosor, color in ((9, (0, 0, 0)), (3, (255, 255, 255))):
        cv2.putText(img, "HOLA MUNDO", (40, y), cv2.FONT_HERSHEY_DUPLEX, 1.3, color, grosor, cv2.LINE_AA)
    return img


def hacer_video(ruta: Path, plano_s: float = 2.0, texto_y: float = 0.75, duracion: float = 12.0) -> Path:
    hace_falta("ffmpeg")
    proc = subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", f"{ANCHO}x{ALTO}",
                             "-r", str(FPS), "-i", "-", "-c:v", "libx264", "-pix_fmt", "yuv420p", str(ruta)],
                            stdin=subprocess.PIPE)
    for i in range(int(duracion * FPS)):
        proc.stdin.write(cuadro(i / FPS, plano_s, texto_y).tobytes())
    proc.stdin.close()
    assert proc.wait() == 0
    return ruta


@pytest.fixture(scope="module")
def videos(tmp_path_factory):
    d = tmp_path_factory.mktemp("parecido")
    return {
        "ref": hacer_video(d / "ref.mp4"),
        "rapido": hacer_video(d / "rapido.mp4", plano_s=1.0),
        "arriba": hacer_video(d / "arriba.mp4", texto_y=0.25),
    }


def comparar(ref: Path, ren: Path) -> dict:
    return medir.comparar(medir.medir_video(ref), medir.medir_video(ren), "identico")


def test_mismo_video_da_nota_alta(videos):
    p = comparar(videos["ref"], videos["ref"])
    assert p["nota"] >= 90, p
    assert p["afinable"] == []
    assert set(p["por_aspecto"]) == {"ritmo", "subtitulos", "color", "sonidos", "zooms"}
    assert p["medidas"]["referencia"]["ritmo"]["cortes"] == 5  # 12 s en planos de 2 s
    assert p["medidas"]["referencia"]["subtitulos"]["presencia"] > 0.8
    assert p["por_aspecto"]["sonidos"] is None  # sin audio


def test_cortes_al_doble_de_ritmo_bajan_el_ritmo(videos):
    p = comparar(videos["ref"], videos["rapido"])
    assert p["por_aspecto"]["ritmo"] < 60, p
    assert "ritmo" in p["afinable"]
    assert p["por_aspecto"]["subtitulos"] >= 85


def test_ritmo_con_el_mismo_criterio_de_cortes_que_el_analisis(tmp_path):
    """Prueba real del 20-dic: el análisis (30 fps) contó 62 cortes en el reel y el parecido (5 fps, umbral de todo el
    cuadro) 27, con otros cortes: un plano medio de 1,11 s frente a 2,49 s del mismo vídeo. El parecido usa ahora los
    cortes de analisis_reel: en pantalla partida, el cambio de plano de media pantalla cuenta y el scroll no."""
    sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "analisis_reel" / "pruebas"))
    import sinteticos
    from analisis_reel import video

    partido = sinteticos.video_partido(tmp_path)
    ritmo = medir.medir_video(partido)["ritmo"]
    assert ritmo["cortes"] == len(video.analizar(partido)[0].cortes) == 1, ritmo


def test_texto_en_otra_posicion_baja_los_subtitulos(videos):
    p = comparar(videos["ref"], videos["arriba"])
    assert p["por_aspecto"]["subtitulos"] < 70, p
    assert "subtitulos" in p["afinable"]
    assert p["por_aspecto"]["ritmo"] >= 90
    sub = p["medidas"]["referencia"]["subtitulos"]
    assert 0.65 < sub["y"] < 0.8 and sub["mayusculas"] is True and sub["palabras"] == 2


def test_con_marca_el_color_no_cuenta():
    a = {"hist": [1.0] + [0.0] * 191}
    b = {"hist": [0.0] * 191 + [1.0]}
    ritmo = {"plano_medio_s": 2, "variacion": 0}
    base = {"ritmo": ritmo, "zooms": {"zooms_min": 0}, "subtitulos": {"presencia": 0, "y": None}, "sonidos": None}
    marca = medir.comparar({**base, "color": a}, {**base, "color": b}, "marca")
    identico = medir.comparar({**base, "color": a}, {**base, "color": b}, "identico")
    assert marca["por_aspecto"]["color"] == identico["por_aspecto"]["color"] == 0
    assert marca["nota"] == 100 and marca["afinable"] == [] and not marca["cuenta_color"]
    assert any("marca" in n for n in marca["notas"])
    assert identico["nota"] < 100 and "color" in identico["afinable"]


def test_la_voz_no_cuenta_como_golpes_y_la_subida_si(tmp_path):
    """Con el detector de analisis_reel: la voz sola no da golpes; un riser cuenta como subida y los efectos como golpes."""
    sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "analisis_reel" / "pruebas"))
    import sinteticos as s
    from analisis_reel import audio as a
    voz = a.leer_audio(s.audio_voz(tmp_path / "voz.wav"))
    assert medir.golpes_y_subidas(voz) == {"golpes_min": 0.0, "subidas_min": 0.0}
    g = medir.golpes_y_subidas(a.leer_audio(s.audio_golpes(tmp_path / "golpes.wav")))
    assert g == {"golpes_min": 25.0, "subidas_min": 5.0}  # 5 golpes y 1 riser en 12 s
    assert medir.golpes_y_subidas(np.zeros(0, np.float32)) == {"golpes_min": 0.0, "subidas_min": 0.0}


def test_motor_sin_mp4_de_referencia_usa_los_fotogramas(crear_trabajo, videos, tmp_path):
    fotos, tiempos = {}, {}
    for i, t in enumerate(np.arange(0, 12, 0.5)):
        ruta = tmp_path / f"f_{i:02d}_{t:.2f}s.jpg"
        cv2.imwrite(str(ruta), cuadro(float(t), 2.0, 0.75))
        fotos[f"fotograma_{i:02d}"] = ruta
        tiempos[f"fotograma_{i:02d}"] = float(t)
    entrada = crear_trabajo("parecido", {"render": videos["ref"], **fotos}, {"fotogramas": tiempos, "duracion_s": 12, "modo": "marca"})
    proc, res = ejecutar_motor("parecido", entrada)
    assert proc.returncode == 0, (proc.stderr, res)
    jsonschema.validate(res, esquema("resultado.schema.json"))
    p = res["datos"]["parecido"]
    assert p["desde"] == "fotogramas"
    assert p["nota"] >= 85, p
    assert p["medidas"]["referencia"]["ritmo"]["cortes"] == 5
    assert p["por_aspecto"]["sonidos"] is None and not p["cuenta_color"]


def test_motor_con_mp4_de_referencia(crear_trabajo, videos):
    proc, res = ejecutar_motor("parecido", crear_trabajo("parecido", {"render": videos["rapido"], "referencia": videos["ref"]}, {"modo": "identico"}))
    assert proc.returncode == 0, (proc.stderr, res)
    p = res["datos"]["parecido"]
    assert p["desde"] == "video" and "ritmo" in p["afinable"]


def test_motor_sin_referencia_ni_fotogramas(crear_trabajo, videos):
    proc, res = ejecutar_motor("parecido", crear_trabajo("parecido", {"render": videos["ref"]}))
    assert proc.returncode == 1 and res["error"]["codigo"] == "entrada_falta"


def test_motor_con_opciones_que_no_valen(crear_trabajo, videos):
    proc, res = ejecutar_motor("parecido", crear_trabajo("parecido", {"render": videos["ref"], "referencia": videos["ref"]}, {"modo": "otro"}))
    assert proc.returncode == 1 and res["error"]["codigo"] == "opciones_invalidas"


def test_caja_de_texto_distingue_mayusculas_y_cuenta_palabras():
    def con(texto: str) -> np.ndarray:
        img = np.zeros((ALTO, ANCHO, 3), np.uint8)
        img[:] = COLORES[0]
        for grosor, color in ((9, (0, 0, 0)), (3, (255, 255, 255))):
            cv2.putText(img, texto, (30, 480), cv2.FONT_HERSHEY_DUPLEX, 1.0, color, grosor, cv2.LINE_AA)
        return cv2.resize(img, (medir.ANCHO, medir.ALTO), interpolation=cv2.INTER_AREA)
    alta, baja = medir.caja_de_texto(con("ESTO ES UNA PRUEBA")), medir.caja_de_texto(con("hola mundo"))
    assert alta["mayusculas"] is True and alta["palabras"] == 4
    assert baja["mayusculas"] is False and baja["palabras"] == 2
    assert medir.caja_de_texto(np.full((medir.ALTO, medir.ANCHO, 3), 90, np.uint8)) is None
