"""Motor recortar: vídeo largo + transcripción -> clips puntuados en 9:16."""
from __future__ import annotations

import json
import subprocess
from pathlib import Path

import jsonschema
import pytest

from conftest import ejecutar_motor, esquema, hace_falta, preparar_trabajo


def transcripcion_de(segundos: int) -> dict:
    """Frases de 6 palabras con punto, una palabra cada 0,5 s y una pausa de 0,6 s entre frases."""
    palabras, t, n = [], 0.0, 0
    while t < segundos - 4:
        for i in range(6):
            texto = "palabra" + str(n) + ("." if i == 5 else "")
            palabras.append({"texto": texto, "inicio": round(t, 3), "fin": round(t + 0.4, 3)})
            t += 0.5
            n += 1
        t += 0.6
    return {"idioma": "es", "modelo": "prueba", "duracion_s": float(segundos), "texto": " ".join(p["texto"] for p in palabras),
            "segmentos": [], "palabras": palabras}


@pytest.fixture(scope="module")
def video_largo(tmp_path_factory) -> Path:
    hace_falta("ffmpeg")
    ruta = tmp_path_factory.mktemp("largo") / "largo.mp4"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "testsrc=size=320x180:rate=15:duration=130",
                    "-f", "lavfi", "-i", "sine=frequency=440:duration=130", "-c:v", "libx264", "-pix_fmt", "yuv420p",
                    "-c:a", "aac", str(ruta)], check=True)
    return ruta


def tamano(ruta: Path) -> tuple[int, int]:
    out = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v", "-show_entries", "stream=width,height",
                          "-of", "csv=p=0", str(ruta)], capture_output=True, text=True, check=True).stdout.strip()
    ancho, alto = out.split(",")
    return int(ancho), int(alto)


@pytest.fixture(scope="module")
def resultado(tmp_path_factory, video_largo):
    """Una sola ejecución del motor para las pruebas que solo leen su salida."""
    hace_falta("ffmpeg", "ffprobe")
    base = tmp_path_factory.mktemp("resultado")
    tr = base / "transcripcion.json"
    tr.write_text(json.dumps(transcripcion_de(130)), encoding="utf-8")
    entrada = preparar_trabajo(base, "recortar", {"video": video_largo, "transcripcion": tr}, {"max_clips": 2})
    # Sin detector a propósito, aunque MCLIPS_YUNET_MODELO apunte al modelo real (las pruebas de abajo miran el centro).
    proc, res = ejecutar_motor("recortar", entrada, {"MCLIPS_YUNET_MODELO": str(base / "no-existe.onnx")})
    return entrada.parent, proc, res


def test_recortar_devuelve_clips_puntuados_y_vertical(resultado):
    carpeta, proc, res = resultado
    assert proc.returncode == 0, proc.stderr
    jsonschema.validate(res, esquema("resultado.schema.json"))
    assert res["estado"] == "ok"
    clips = res["datos"]["clips"]
    assert len(clips) == 2
    for c in clips:
        assert 15 <= c["fin"] - c["inicio"] <= 62  # Q8: tramos de 15–60 s (más el margen de bordes)
        assert 1 <= c["puntuacion"] <= 99
        assert c["archivo"].startswith("salida/")
        ancho, alto = tamano(carpeta / c["archivo"])
        assert (ancho, alto) == (1080, 1920)
    assert len(res["archivos"]) == 2 and all(a["tipo"] == "video" for a in res["archivos"])


def test_recortar_avisa_de_que_encuadra_al_centro(resultado):
    _, _, res = resultado
    assert any("centro" in a for a in res["avisos"])


def test_recortar_sin_palabras_suficientes_da_error_claro(crear_trabajo, video_largo, tmp_path):
    hace_falta("ffmpeg")
    tr = tmp_path / "t.json"
    tr.write_text(json.dumps({"palabras": []}), encoding="utf-8")
    entrada = crear_trabajo("recortar", {"video": video_largo, "transcripcion": tr}, {})
    proc, res = ejecutar_motor("recortar", entrada)
    assert proc.returncode == 1
    assert res["estado"] == "error" and res["error"]["codigo"] == "sin_candidatos"
    # R3-11: el mensaje dice qué hace falta (un tramo de al menos 15 s de habla desde Q8), no solo que no hay tramos.
    assert res["error"]["mensaje"] == ("No hay ningún tramo de al menos 15 s hablando para hacer un clip. "
                                       "Sube un vídeo en el que hables 15 s o más.")


def test_un_video_mas_estrecho_que_9_16_se_llena_sin_deformar(crear_trabajo, tmp_path):
    """Un cuadrado blanco en un vídeo vertical de iPhone (más estrecho que 9:16) debe seguir siendo cuadrado."""
    hace_falta("ffmpeg", "ffprobe")
    estrecho = tmp_path / "estrecho.mp4"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "color=c=black:s=234x506:r=15:d=70",
                    "-f", "lavfi", "-i", "sine=frequency=440:duration=70",
                    "-vf", "drawbox=x=17:y=153:w=200:h=200:color=white:t=fill", "-c:v", "libx264", "-pix_fmt", "yuv420p",
                    "-c:a", "aac", str(estrecho)], check=True)
    tr = tmp_path / "t.json"
    tr.write_text(json.dumps(transcripcion_de(70)), encoding="utf-8")
    entrada = crear_trabajo("recortar", {"video": estrecho, "transcripcion": tr}, {"max_clips": 1})
    proc, res = ejecutar_motor("recortar", entrada)
    assert proc.returncode == 0, proc.stderr
    clip = entrada.parent / res["datos"]["clips"][0]["archivo"]
    assert tamano(clip) == (1080, 1920)
    deteccion = subprocess.run(["ffmpeg", "-v", "info", "-i", str(clip), "-vf", "cropdetect=limit=40:round=2", "-frames:v", "20", "-f", "null", "-"],
                               capture_output=True, text=True).stderr
    ancho, alto = [int(x) for x in deteccion.strip().split("crop=")[-1].split(":")[:2]]
    assert abs(ancho / alto - 1.0) < 0.03, f"el cuadrado salió de {ancho}x{alto}: está deformado"


def test_recortar_sin_detector_de_caras_encuadra_centrado(resultado):
    _, _, res = resultado
    assert all(c["encuadre"] == "centrado" for c in res["datos"]["clips"])
    assert any("detector de caras" in a for a in res["avisos"])


def test_recortar_con_su_entrada_de_ejemplo(crear_trabajo, video_largo, tmp_path):
    hace_falta("ffmpeg")
    aqui = Path(__file__).resolve().parent
    ejemplo = json.loads((aqui / "entrada.json").read_text(encoding="utf-8"))
    esperado = json.loads((aqui / "resultado.esperado.json").read_text(encoding="utf-8"))
    tr = tmp_path / "transcripcion.json"
    tr.write_text(json.dumps(transcripcion_de(130)), encoding="utf-8")
    entrada = crear_trabajo("recortar", {"video": video_largo, "transcripcion": tr}, ejemplo["opciones"])
    proc, res = ejecutar_motor("recortar", entrada, {"MCLIPS_YUNET_MODELO": str(tmp_path / "no-existe.onnx")})
    assert proc.returncode == 0, proc.stderr
    assert set(res["datos"]) == set(esperado["datos"])
    assert set(res["datos"]["clips"][0]) == set(esperado["datos"]["clips"][0])
    assert len(res["archivos"]) == len(esperado["archivos"])


def test_modelo_yunet_se_busca_en_datos_modelos(monkeypatch, tmp_path):
    from recortar import ejecutar as rec  # noqa: PLC0415
    monkeypatch.delenv("MCLIPS_YUNET_MODELO", raising=False)
    monkeypatch.setenv("MCLIPS_DATOS", str(tmp_path / "datos"))
    assert rec.buscar_yunet() is None
    modelo = tmp_path / "datos" / "modelos" / "face_detection_yunet_2023mar.onnx"
    modelo.parent.mkdir(parents=True)
    modelo.write_bytes(b"0")
    assert rec.buscar_yunet() == modelo


class DetectorFalso:
    """Una cara fija a la derecha del cuadro (sustituye a YuNet en la prueba)."""

    def detect(self, frame):
        return [(0.72, 0.3, 0.1, 0.18, 0.9)]


def test_con_cara_el_recorte_sigue_a_la_cara_y_ffmpeg_lo_acepta(video_largo, tmp_path):
    hace_falta("ffmpeg")
    from recortar import ejecutar as rec  # noqa: PLC0415
    filtro, encuadre = rec.filtro_con_cara(video_largo, 10.0, 16.0, 320, 180, DetectorFalso(), [])
    assert encuadre == "cara" and "crop=w=102:h=180" in filtro
    salida = tmp_path / "cara.mp4"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", "10", "-to", "16", "-i", str(video_largo), "-vf", filtro,
                    "-c:v", "libx264", "-preset", "ultrafast", str(salida)], check=True)
    assert tamano(salida) == (1080, 1920)


def test_el_tamano_de_un_video_girado_es_el_que_se_ve(tmp_path):
    """Un vertical de móvil guardado en horizontal (320x180) con giro de 90°: el 9:16 se calcula con 180x320."""
    from recortar import ejecutar as rec  # noqa: PLC0415
    hace_falta("ffmpeg", "ffprobe")
    plano = tmp_path / "plano.mp4"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "testsrc=size=320x180:rate=30:duration=1",
                    "-c:v", "libx264", "-pix_fmt", "yuv420p", str(plano)], check=True)
    girado = tmp_path / "girado.mp4"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-display_rotation:v:0", "90", "-i", str(plano), "-c", "copy",
                    str(girado)], check=True)
    assert rec.tamano(girado) == (180, 320)


def test_el_tamano_con_dos_pistas_de_video_es_el_de_la_primera(tmp_path):
    from recortar import ejecutar as rec  # noqa: PLC0415
    hace_falta("ffmpeg", "ffprobe")
    doble = tmp_path / "doble.mp4"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "testsrc=size=180x320:rate=30:duration=1",
                    "-f", "lavfi", "-i", "testsrc=size=64x64:rate=30:duration=1", "-map", "0", "-map", "1",
                    "-c:v", "libx264", "-pix_fmt", "yuv420p", str(doble)], check=True)
    assert rec.tamano(doble) == (180, 320)
