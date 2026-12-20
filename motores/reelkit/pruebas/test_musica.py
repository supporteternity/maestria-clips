"""Música de la marca (diseño 2026-12-14, parte B): `entradas.musica` del motor reelkit.

Con `entradas.musica`, el motor pasa el audio con ffmpeg a `proyecto/assets/music.m4a` (AAC, en bucle hasta cubrir el reel
y 15 s más) y el spec del proyecto lleva `music.src = "assets/music.m4a"`. Sin `entradas.musica`, el spec no lleva `music`
(como antes). Si ffmpeg no puede, `musica_fallida`. Kit falso (no renderiza con HyperFrames) y audio sintético.
"""
from __future__ import annotations

import json
import subprocess

import pytest

from conftest import ejecutar_motor, hace_falta
from test_reelkit import DETECTAR, KIT_FALSO  # noqa: F401 - DETECTAR: tramos [[0, 4], [5, 9]] = 8 s de voz

MUSIC = {"pista": "01JMUSICA0000000000000000A", "src": "lo-que-sea.mp3", "bed": 0.2, "intro": 0.2, "media_start": 0}


def escribir_kit(carpeta, extra_render: str = ""):
    carpeta.mkdir()
    cuerpo = KIT_FALSO.strip().replace('    os.makedirs("renders", exist_ok=True)',
                                       extra_render + '    os.makedirs("renders", exist_ok=True)')
    (carpeta / "reelkit.py").write_text(DETECTAR + "\nif __name__ == '__main__':\n" +
                                        "\n".join("    " + l for l in cuerpo.splitlines()) + "\n", encoding="utf-8")
    return carpeta


@pytest.fixture()
def kit(tmp_path):
    return escribir_kit(tmp_path / "kit")


@pytest.fixture(scope="module")
def pista(tmp_path_factory):
    """MP3 de 3 s: más corta que el reel, así que tiene que ir en bucle."""
    hace_falta("ffmpeg")
    ruta = tmp_path_factory.mktemp("musica") / "musica.mp3"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "sine=frequency=220:duration=3", str(ruta)],
                   check=True)
    return ruta


def archivos(tmp_path, clip, spec: dict, musica=None):
    ruta_spec = tmp_path / "spec.json"
    ruta_spec.write_text(json.dumps({"scenes": [], "footage": "assets/talk_tight.mp4", **spec}), encoding="utf-8")
    tr = tmp_path / "transcripcion.json"
    tr.write_text(json.dumps({"palabras": [{"texto": "Hola", "inicio": 0.1, "fin": 0.5},
                                           {"texto": "mundo.", "inicio": 0.6, "fin": 1.0}]}), encoding="utf-8")
    a = {"video": clip, "transcripcion": tr, "spec": ruta_spec}
    if musica is not None:
        a["musica"] = musica
    return a


def correr(crear_trabajo, a, kit, opciones=None, timeout=600):
    entrada = crear_trabajo("reelkit", a, {"velocidad": 1.0, **(opciones or {})})
    proc, res = ejecutar_motor("reelkit", entrada, {"MCLIPS_REELKIT": str(kit), "MCLIPS_REELKIT_CONSERVAR": "1"},
                               timeout=timeout)
    return entrada.parent / "salida" / "proyecto", proc, res


def sonda(ruta) -> dict:
    out = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration:stream=codec_name,codec_type",
                          "-of", "json", str(ruta)], capture_output=True, text=True, check=True).stdout
    return json.loads(out)


def test_con_musica_la_pasa_a_aac_en_bucle_y_el_spec_apunta_a_ella(tmp_path, crear_trabajo, clip_sintetico, pista, kit):
    hace_falta("ffmpeg", "ffprobe")
    proyecto, proc, res = correr(crear_trabajo, archivos(tmp_path, clip_sintetico, {"music": MUSIC}, pista), kit)
    assert res["estado"] == "ok", (proc.stderr, res)
    spec = json.loads((proyecto / "spec.json").read_text(encoding="utf-8"))
    assert spec["music"] == {**MUSIC, "src": "assets/music.m4a"}
    m4a = proyecto / "assets" / "music.m4a"
    assert m4a.is_file()
    info = sonda(m4a)
    assert [s["codec_name"] for s in info["streams"]] == ["aac"]
    # 8 s de voz a velocidad 1.0 + 15 s de margen: la pista de 3 s se repite hasta cubrirlo.
    assert abs(float(info["format"]["duration"]) - 23.0) < 0.5


def test_sin_music_en_el_spec_pone_la_de_por_defecto_al_20(tmp_path, crear_trabajo, clip_sintetico, pista, kit):
    hace_falta("ffmpeg", "ffprobe")
    proyecto, proc, res = correr(crear_trabajo, archivos(tmp_path, clip_sintetico, {}, pista), kit)
    assert res["estado"] == "ok", (proc.stderr, res)
    spec = json.loads((proyecto / "spec.json").read_text(encoding="utf-8"))
    assert spec["music"] == {"src": "assets/music.m4a", "bed": 0.2, "intro": 0.2, "media_start": 0}


def test_sin_entradas_musica_el_spec_no_lleva_music(tmp_path, crear_trabajo, clip_sintetico, kit):
    hace_falta("ffmpeg")
    proyecto, proc, res = correr(crear_trabajo, archivos(tmp_path, clip_sintetico, {"music": MUSIC}), kit)
    assert res["estado"] == "ok", (proc.stderr, res)
    spec = json.loads((proyecto / "spec.json").read_text(encoding="utf-8"))
    assert "music" not in spec
    assert not (proyecto / "assets" / "music.m4a").exists()


def test_musica_ilegible_da_musica_fallida(tmp_path, crear_trabajo, clip_sintetico, kit):
    hace_falta("ffmpeg")
    mala = tmp_path / "musica.mp3"
    mala.write_bytes(b"ID3 esto no es audio")
    _, proc, res = correr(crear_trabajo, archivos(tmp_path, clip_sintetico, {"music": MUSIC}, mala), kit)
    assert res["estado"] == "error", (proc.stderr, res)
    assert res["error"]["codigo"] == "musica_fallida"
    assert "música" in res["error"]["mensaje"]


def test_pista_sin_muestras_sigue_sin_musica_y_avisa_sin_colgarse(tmp_path, crear_trabajo, clip_sintetico, kit):
    """Con `-stream_loop -1`, una pista de duración 0 deja a ffmpeg en bucle para siempre (auditoría 20-dic §6.6)."""
    hace_falta("ffmpeg", "ffprobe")
    vacia = tmp_path / "vacia.wav"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "anullsrc=r=44100:cl=mono", "-frames:a", "0",
                    str(vacia)], check=True)
    proyecto, proc, res = correr(crear_trabajo, archivos(tmp_path, clip_sintetico, {"music": MUSIC}, vacia), kit,
                                 timeout=120)
    assert res["estado"] == "ok", (proc.stderr, res)
    assert "music" not in json.loads((proyecto / "spec.json").read_text(encoding="utf-8"))
    assert not (proyecto / "assets" / "music.m4a").exists()
    assert any("música" in a for a in res["avisos"]), res["avisos"]


def test_los_avisos_del_kit_sobre_la_musica_ya_no_se_tapan(tmp_path, crear_trabajo, clip_sintetico, pista):
    hace_falta("ffmpeg")
    kit = escribir_kit(tmp_path / "kit_aviso", '    print("AVISO: no encuentro la música assets/music.m4a")\n')
    _, proc, res = correr(crear_trabajo, archivos(tmp_path, clip_sintetico, {"music": MUSIC}, pista), kit)
    assert res["estado"] == "ok", (proc.stderr, res)
    assert "no encuentro la música assets/music.m4a" in res["avisos"]
