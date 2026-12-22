"""Motor huella: dHash de 64 bits de los segundos 3 y 8 (maestrials/fase2/ganadores.py)."""
from __future__ import annotations

import json
import re
import subprocess
from pathlib import Path

import jsonschema
import pytest

from comun import huella
from conftest import ejecutar_motor, esquema, hace_falta

AQUI = Path(__file__).resolve().parent


def test_distancia_cuenta_bits_distintos_de_media():
    assert huella.distancia(["0000000000000000", "ffffffffffffffff"],
                            ["0000000000000000", "ffffffffffffffff"]) == 0
    assert huella.distancia(["0000000000000000", "0000000000000000"],
                            ["00000000000000ff", "0000000000000000"]) == 4  # (8 + 0) / 2
    assert huella.distancia(["0000000000000000"], ["ffffffffffffffff"]) == 64


def test_mismo_video_con_umbral_8():
    a = ["0000000000000000", "0000000000000000"]
    assert huella.UMBRAL == 8
    assert huella.mismo_video(a, ["00000000000000ff", "00000000000000ff"])      # 8 -> mismo
    assert not huella.mismo_video(a, ["00000000000001ff", "00000000000001ff"])  # 9 -> distinto


def test_bits_se_calculan_como_en_maestrials():
    # fila 0: 9 píxeles decrecientes -> cada píxel es más claro que el de su derecha -> 8 bits a 1
    filas = [bytes([90, 80, 70, 60, 50, 40, 30, 20, 10])] + [bytes([10] * 9)] * 7
    assert huella.dhash_de_gris(b"".join(filas)) == 0xFF


def test_huella_de_un_clip_es_estable_y_distinta_de_otro(clip_sintetico, clip_distinto):
    a1 = huella.huella_video(clip_sintetico)
    a2 = huella.huella_video(clip_sintetico)
    b = huella.huella_video(clip_distinto)
    assert a1 == a2 and len(a1) == 2
    assert all(re.fullmatch(r"[0-9a-f]{16}", h) for h in a1)
    assert not huella.mismo_video(a1, b)


def test_huella_sobrevive_a_recomprimir(clip_sintetico, tmp_path):
    """Mismo vídeo recomprimido con otra calidad sigue siendo «el mismo» (distancia <= 8)."""
    hace_falta("ffmpeg")
    recomprimido = tmp_path / "recomprimido.mp4"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(clip_sintetico), "-c:v", "libx264",
                    "-crf", "35", str(recomprimido)], check=True)
    assert huella.mismo_video(huella.huella_video(clip_sintetico), huella.huella_video(recomprimido))


def test_motor_huella_con_su_entrada_de_ejemplo(crear_trabajo, clip_sintetico):
    ejemplo = json.loads((AQUI / "entrada.json").read_text(encoding="utf-8"))
    entrada = crear_trabajo("huella", {"video": clip_sintetico}, ejemplo["opciones"])
    proc, res = ejecutar_motor("huella", entrada)
    assert proc.returncode == 0, proc.stderr
    jsonschema.validate(res, esquema("resultado.schema.json"))
    esperado = json.loads((AQUI / "resultado.esperado.json").read_text(encoding="utf-8"))
    assert res["estado"] == esperado["estado"] and res["archivos"] == esperado["archivos"]
    assert set(res["datos"]) == set(esperado["datos"])
    assert res["datos"]["segundos"] == [3, 8]
    assert res["datos"]["huella_dhash"] == huella.huella_video(clip_sintetico)
    assert res["datos"]["huella_audio"] == huella.huella_audio(clip_sintetico)  # B1: el clip lleva un tono
    for linea in proc.stdout.splitlines():
        jsonschema.validate(json.loads(linea), esquema("evento.schema.json"))


def test_motor_huella_rechaza_video_demasiado_corto(crear_trabajo, tmp_path):
    hace_falta("ffmpeg")
    corto = tmp_path / "corto.mp4"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "testsrc=size=90x160:duration=5",
                    "-pix_fmt", "yuv420p", str(corto)], check=True)
    proc, res = ejecutar_motor("huella", crear_trabajo("huella", {"video": corto}))
    assert proc.returncode == 1 and res["estado"] == "error"
    assert res["error"]["codigo"] == "video_corto"


def test_motor_huella_mide_la_imagen_y_no_el_audio_mas_largo(crear_trabajo, tmp_path):
    """Vídeo de 7 s con 10 s de audio: la duración del formato es 10 s, pero el segundo 8 no tiene imagen."""
    hace_falta("ffmpeg", "ffprobe")
    mixto = tmp_path / "mixto.mp4"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "testsrc=size=90x160:duration=7",
                    "-f", "lavfi", "-i", "sine=frequency=440:duration=10", "-pix_fmt", "yuv420p", "-c:a", "aac",
                    str(mixto)], check=True)
    proc, res = ejecutar_motor("huella", crear_trabajo("huella", {"video": mixto}))
    assert proc.returncode == 1 and res["error"]["codigo"] == "video_corto", res
    assert "7.0 s" in res["error"]["mensaje"]


def test_motor_huella_con_video_roto(crear_trabajo, tmp_path):
    roto = tmp_path / "roto.mp4"
    roto.write_bytes(b"esto no es un video")
    proc, res = ejecutar_motor("huella", crear_trabajo("huella", {"video": roto}))
    assert proc.returncode == 1 and res["error"]["codigo"] == "video_ilegible"


def test_motor_huella_con_un_archivo_solo_de_sonido_da_sin_imagen(crear_trabajo, tmp_path):
    """Antes: «No se pudo leer un fotograma del vídeo…»; ahora dice que el archivo no tiene imagen."""
    hace_falta("ffmpeg")
    audio = tmp_path / "voz.m4a"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "sine=frequency=440:duration=12", "-c:a", "aac",
                    str(audio)], check=True)
    proc, res = ejecutar_motor("huella", crear_trabajo("huella", {"video": audio}))
    assert proc.returncode == 1 and res["error"]["codigo"] == "sin_imagen", res["error"]
    assert "imagen" in res["error"]["mensaje"]


def test_motor_huella_avisa_si_un_fotograma_es_liso(crear_trabajo, tmp_path):
    """Un fotograma liso da 0000… o ffff…: dos vídeos distintos podrían parecer el mismo."""
    hace_falta("ffmpeg")
    negro = tmp_path / "negro.mp4"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "color=c=black:size=90x160:duration=10",
                    "-pix_fmt", "yuv420p", str(negro)], check=True)
    proc, res = ejecutar_motor("huella", crear_trabajo("huella", {"video": negro}))
    assert proc.returncode == 0 and res["estado"] == "ok"
    assert res["datos"]["huella_dhash"] == ["0000000000000000", "0000000000000000"]  # el cálculo no cambia
    assert len(res["avisos"]) == 1 and "liso" in res["avisos"][0]


def test_huella_liso_detecta_ceros_y_unos():
    assert huella.es_lisa("0000000000000000") and huella.es_lisa("ffffffffffffffff")
    assert not huella.es_lisa("00000000000000ff")


def test_motor_huella_sin_aviso_en_video_normal(crear_trabajo, clip_sintetico):
    _, res = ejecutar_motor("huella", crear_trabajo("huella", {"video": clip_sintetico}))
    assert res["avisos"] == []


# --- B1 · CLIP-15: huella de audio (idea de dpwe/audfprint, MIT) ---

def _audio(destino: Path, fuente: str, filtro: str | None = None) -> Path:
    """8 s de audio de lavfi en AAC (como sale de las versiones)."""
    hace_falta("ffmpeg")
    args = ["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", fuente]
    if filtro:
        args += ["-af", filtro]
    subprocess.run(args + ["-c:a", "aac", "-b:a", "128k", str(destino)], check=True)
    return destino


@pytest.fixture(scope="module")
def audios(tmp_path_factory):
    carpeta = tmp_path_factory.mktemp("audios")
    ruido = "anoisesrc=color=pink:seed={}:duration=8:sample_rate=44100"
    return {"a": _audio(carpeta / "a.m4a", ruido.format(1)),
            "a_menos_3db": _audio(carpeta / "a3.m4a", ruido.format(1), "volume=-3dB"),
            "b": _audio(carpeta / "b.m4a", ruido.format(2))}


def test_huella_audio_del_mismo_audio_coincide(audios):
    a1, a2 = huella.huella_audio(audios["a"]), huella.huella_audio(audios["a"])
    assert a1 == a2 and len(a1) > 50 and all(isinstance(x, int) for x in a1)
    assert huella.parecido_audio(a1, a2) == pytest.approx(1.0)
    assert huella.mismo_audio(a1, a2)


def test_huella_audio_de_un_ruido_distinto_no_coincide(audios):
    a, b = huella.huella_audio(audios["a"]), huella.huella_audio(audios["b"])
    assert huella.parecido_audio(a, b) < huella.UMBRAL_AUDIO / 2
    assert not huella.mismo_audio(a, b)


def test_huella_audio_a_menos_3_db_sigue_coincidiendo(audios):
    """Bajar el volumen no cambia el audio de verdad: el hueco de CLIP-14 (volumen y ecualización no bastan)."""
    a, a3 = huella.huella_audio(audios["a"]), huella.huella_audio(audios["a_menos_3db"])
    assert huella.mismo_audio(a, a3), huella.parecido_audio(a, a3)


def test_huella_audio_coincide_aunque_empiece_mas_tarde(audios, tmp_path):
    """El recuento va por desfase: el mismo audio sin su primer segundo sigue siendo el mismo."""
    hace_falta("ffmpeg")
    tarde = tmp_path / "tarde.m4a"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", "1", "-i", str(audios["a"]), "-c:a", "aac", str(tarde)], check=True)
    assert huella.mismo_audio(huella.huella_audio(audios["a"]), huella.huella_audio(tarde))


def test_huella_audio_sin_pista_de_audio_es_none(clip_distinto):
    assert huella.huella_audio(clip_distinto) is None


def test_parecido_audio_de_huellas_vacias_es_cero():
    assert huella.parecido_audio([], [1, 2]) == 0.0 and not huella.mismo_audio([], [])


def test_motor_huella_sin_audio_da_huella_audio_null(crear_trabajo, clip_distinto):
    proc, res = ejecutar_motor("huella", crear_trabajo("huella", {"video": clip_distinto}))
    assert proc.returncode == 0, proc.stderr
    assert res["datos"]["huella_audio"] is None


def test_picos_de_audio_largo_no_disparan_la_memoria():
    """Revisión B1: el motor huella también mira vídeos largos (encargos de Drive); 2 min no pueden pedir casi 1 GB."""
    import tracemalloc

    import numpy as np
    muestras = np.random.default_rng(1).standard_normal(huella.MUESTREO_AUDIO * 120).astype(np.float32) * 3000
    tracemalloc.start()
    try:
        picos = huella._picos(muestras)
        pico_mb = tracemalloc.get_traced_memory()[1] / 1e6
    finally:
        tracemalloc.stop()
    assert len(picos) > 1000
    assert pico_mb < 150, pico_mb


def test_motor_huella_guarda_el_dhash_aunque_falle_el_audio(tmp_path, clip_sintetico, monkeypatch):
    """Revisión B1: un audio ilegible no puede tirar la huella de imagen (encargos.ts la guarda para la regla de 4 días)."""
    from comun import motor
    from huella import ejecutar as motor_huella  # noqa: PLC0415

    def falla(_video):
        raise motor.ErrorMotor("video_ilegible", "No se pudo leer el audio del vídeo para calcular su huella.")
    monkeypatch.setattr(huella, "huella_audio", falla)
    (tmp_path / "v.mp4").write_bytes(Path(clip_sintetico).read_bytes())
    ctx = motor.Contexto(entrada={"entradas": {"video": "v.mp4"}}, carpeta=tmp_path, salida=tmp_path / "salida")
    motor_huella.trabajo(ctx)
    assert ctx.datos["huella_dhash"] == huella.huella_video(clip_sintetico)
    assert ctx.datos["huella_audio"] is None
    assert any("audio" in a for a in ctx.avisos)
