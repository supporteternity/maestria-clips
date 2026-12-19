"""Motor recortar: casos límite (vídeos sintéticos cortos, generados en la prueba)."""
from __future__ import annotations

import io
import json
import subprocess
from pathlib import Path

import pytest

from comun import motor
from conftest import ejecutar_motor, hace_falta


def palabras_de(segundos: float) -> list[dict]:
    """Frases de 6 palabras con punto, una palabra cada 0,5 s y una pausa de 0,6 s entre frases."""
    palabras, t, n = [], 0.0, 0
    while t < segundos - 4:
        for i in range(6):
            palabras.append({"texto": f"palabra{n}" + ("." if i == 5 else ""), "inicio": round(t, 3),
                             "fin": round(t + 0.4, 3)})
            t += 0.5
            n += 1
        t += 0.6
    return palabras


def video(tmp_path: Path, nombre: str, imagen_s: float, audio_s: float | None = None) -> Path:
    hace_falta("ffmpeg", "ffprobe")
    ruta = tmp_path / nombre
    args = ["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", f"testsrc=size=180x320:rate=15:duration={imagen_s}"]
    if audio_s:
        args += ["-f", "lavfi", "-i", f"sine=frequency=440:duration={audio_s}", "-c:a", "aac"]
    subprocess.run(args + ["-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", str(ruta)], check=True)
    return ruta


def duracion_imagen(ruta: Path) -> float:
    out = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-count_frames", "-show_entries",
                          "stream=nb_read_frames", "-of", "csv=p=0", str(ruta)], capture_output=True, text=True).stdout
    return int(out.strip() or 0) / 15


def transcripcion(tmp_path: Path, contenido) -> Path:
    ruta = tmp_path / "transcripcion.json"
    ruta.write_text(json.dumps(contenido), encoding="utf-8")
    return ruta


SIN_CARA = {"MCLIPS_YUNET_MODELO": "/no-existe.onnx"}


def test_ningun_clip_sale_de_donde_acaba_la_imagen(crear_trabajo, tmp_path):
    """La transcripción llega más lejos que la imagen (audio más largo que el vídeo, o una transcripción de otro
    archivo): antes salían clips sin fotogramas dados por buenos. Cada clip debe tener imagen de principio a fin."""
    v = video(tmp_path, "imagen_corta.mp4", imagen_s=9, audio_s=24)
    tr = transcripcion(tmp_path, {"palabras": palabras_de(24)})
    entrada = crear_trabajo("recortar", {"video": v, "transcripcion": tr}, {"min_s": 3, "max_s": 8})
    proc, res = ejecutar_motor("recortar", entrada, SIN_CARA)
    assert res["estado"] == "ok", res["error"]
    clips = res["datos"]["clips"]
    assert clips
    for c in clips:
        assert c["fin"] <= 9.05, c
        assert duracion_imagen(entrada.parent / c["archivo"]) >= (c["fin"] - c["inicio"]) - 0.2, c
    assert any("transcripción" in a and "imagen" in a for a in res["avisos"]), res["avisos"]


def test_un_archivo_solo_de_sonido_da_sin_imagen_y_ningun_clip(crear_trabajo, tmp_path):
    """Sin detector de caras, un .m4a (solo sonido) daba «clips» sin imagen como buenos."""
    hace_falta("ffmpeg")
    audio = tmp_path / "voz.m4a"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "sine=frequency=440:duration=24", "-c:a", "aac",
                    str(audio)], check=True)
    tr = transcripcion(tmp_path, {"palabras": palabras_de(24)})
    entrada = crear_trabajo("recortar", {"video": audio, "transcripcion": tr}, {"min_s": 3, "max_s": 8})
    proc, res = ejecutar_motor("recortar", entrada, SIN_CARA)
    assert proc.returncode == 1
    assert res["error"]["codigo"] == "sin_imagen", res["error"]
    assert not list((entrada.parent / "salida").glob("clip_*.mp4"))


def test_si_ningun_tramo_cabe_en_la_imagen_da_sin_candidatos(crear_trabajo, tmp_path):
    v = video(tmp_path, "imagen_cortisima.mp4", imagen_s=2, audio_s=24)
    tr = transcripcion(tmp_path, {"palabras": palabras_de(24)})
    entrada = crear_trabajo("recortar", {"video": v, "transcripcion": tr}, {"min_s": 3, "max_s": 8})
    proc, res = ejecutar_motor("recortar", entrada, SIN_CARA)
    assert proc.returncode == 1
    assert res["error"]["codigo"] == "sin_candidatos"
    assert not list((entrada.parent / "salida").glob("clip_*.mp4"))


class DetectorQueFalla:
    pass


def test_si_falla_la_cara_de_un_clip_ese_clip_sale_centrado(crear_trabajo, tmp_path, monkeypatch):
    """FR-019 / docstring del motor: si el detector falla, el encuadre es el centro (con aviso), no un fallo_interno."""
    from recortar import ejecutar as rec  # noqa: PLC0415
    from recortar import reencuadre  # noqa: PLC0415

    def revienta(*a, **k):
        raise RuntimeError("cv2.error: fallo simulado de YuNet")

    monkeypatch.setattr(rec, "preparar_detector", lambda ctx: DetectorQueFalla())
    monkeypatch.setattr(reencuadre, "analyze_window", revienta)
    v = video(tmp_path, "v.mp4", imagen_s=24, audio_s=24)
    tr = transcripcion(tmp_path, {"palabras": palabras_de(24)})
    entrada = crear_trabajo("recortar", {"video": v, "transcripcion": tr}, {"min_s": 3, "max_s": 8, "max_clips": 2})
    codigo = motor.ejecutar("recortar", rec.trabajo, ["--entrada", str(entrada)], io.StringIO())
    res = json.loads((entrada.parent / "resultado.json").read_text(encoding="utf-8"))
    assert codigo == 0, res["error"]
    assert [c["encuadre"] for c in res["datos"]["clips"]] == ["centrado", "centrado"]
    assert any("cara" in a and "centro" in a for a in res["avisos"]), res["avisos"]
@pytest.mark.parametrize("contenido", [
    [1, 2, 3],
    {"palabras": None},
    {"palabras": "hola"},
    {"palabras": [{"texto": "a"}] * 20},
    {"palabras": [{"texto": "a", "inicio": "0", "fin": 1}] * 20},
], ids=["lista", "palabras_nulas", "palabras_texto", "sin_tiempos", "tiempo_en_texto"])
def test_transcripcion_malformada_da_transcripcion_invalida(crear_trabajo, tmp_path, contenido):
    v = video(tmp_path, "v.mp4", imagen_s=2, audio_s=2)
    entrada = crear_trabajo("recortar", {"video": v, "transcripcion": transcripcion(tmp_path, contenido)}, {})
    proc, res = ejecutar_motor("recortar", entrada, SIN_CARA)
    assert proc.returncode == 1
    assert res["error"]["codigo"] == "transcripcion_invalida", res["error"]
    assert "Traceback" not in res["error"]["mensaje"]


@pytest.mark.parametrize("opciones", [
    {"min_s": "abc"}, {"max_s": None}, {"max_clips": "x"}, {"max_clips": -1}, {"max_clips": 0}, {"max_clips": 21},
    {"max_clips": 2.5}, {"min_s": 0}, {"min_s": 40, "max_s": 30}, {"max_clips": True},
], ids=["min_texto", "max_nulo", "clips_texto", "clips_negativo", "clips_cero", "clips_21", "clips_decimal",
        "min_cero", "min_mayor_que_max", "clips_booleano"])
def test_opciones_invalidas_dan_un_error_de_datos(crear_trabajo, tmp_path, opciones):
    v = video(tmp_path, "v.mp4", imagen_s=2, audio_s=2)
    tr = transcripcion(tmp_path, {"palabras": palabras_de(24)})
    entrada = crear_trabajo("recortar", {"video": v, "transcripcion": tr}, opciones)
    proc, res = ejecutar_motor("recortar", entrada, SIN_CARA)
    assert proc.returncode == 1
    assert res["error"]["codigo"] == "opciones_invalidas", res["error"]



def test_tanda3_ganchos_medidos_se_validan_y_dan_notas():
    from recortar import ejecutar as rec  # noqa: PLC0415
    assert rec.leer_ganchos_medidos({}) == {}
    notas = rec.leer_ganchos_medidos({"ganchos_medidos": {"mejores": ["¿Sabes por qué?"] * 6, "peores": ["Cuando empecé"]}})
    assert notas == pytest.approx({"pregunta": 1.0})  # R2: 1 sola medida de historia no llega a 3
    for malo in ("x", {"mejores": "no"}, {"mejores": [1]}, {"mejores": ["a"] * 30}):
        with pytest.raises(motor.ErrorMotor) as e:
            rec.leer_ganchos_medidos({"ganchos_medidos": malo})
        assert e.value.codigo == "opciones_invalidas"


def test_r4_datos_ganchos_medidos_siempre_que_llega_la_opcion(crear_trabajo, tmp_path):
    """Con 6 mejores y 4 peores «otro», no hay notas, pero queda constancia de cuántos llegaron."""
    v = video(tmp_path, "r4.mp4", imagen_s=24, audio_s=24)
    tr = transcripcion(tmp_path, {"palabras": palabras_de(24)})
    medidos = {"mejores": [f"Hoy toca {i}" for i in range(6)], "peores": [f"Hoy va {i}" for i in range(4)]}
    entrada = crear_trabajo("recortar", {"video": v, "transcripcion": tr},
                            {"min_s": 3, "max_s": 8, "max_clips": 1, "ganchos_medidos": medidos})
    proc, res = ejecutar_motor("recortar", entrada, SIN_CARA)
    assert res["estado"] == "ok", res["error"]
    assert res["datos"]["ganchos_medidos"] == {"mejores": 6, "peores": 4, "notas": {}}
