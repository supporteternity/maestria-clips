"""Motor reelkit (esqueleto): clip + transcripción + spec.json -> reel 1080x1920 con HyperFrames.

Las pruebas rápidas usan un kit falso (un reelkit.py mínimo que imita `init` y `render`).
La prueba `lento` usa el kit de verdad si MCLIPS_REELKIT apunta a él (renderiza con HyperFrames).
"""
from __future__ import annotations

import json
import os
import subprocess
import sys
from pathlib import Path

import jsonschema
import pytest

from conftest import MOTORES, ejecutar_motor, esquema, hace_falta

AQUI = Path(__file__).resolve().parent
CONSERVAR = {"MCLIPS_REELKIT_CONSERVAR": "1"}  # estas pruebas miran los intermedios de proyecto/

KIT_FALSO = r'''
import json, os, shutil, subprocess, sys
a = sys.argv[1:]
if a[0] == "init":
    os.makedirs(os.path.join(a[1], "assets"), exist_ok=True)
    open(os.path.join(a[1], "index.html"), "w").write("<html></html>")
elif a[0] == "render":
    spec = json.load(open("spec.json"))
    assert os.path.exists("assets/talk_tight.mp4") and os.path.exists("transcript.json") and os.path.exists("segments.json")
    assert os.environ.get("npm_config_offline") == "true"
    assert all(os.environ.get(k) == "1" for k in ("HYPERFRAMES_NO_TELEMETRY", "DO_NOT_TRACK", "HYPERFRAMES_NO_UPDATE_CHECK")), "HyperFrames con red"
    if spec.get("romper"):
        sys.exit("check con errores: corrígelos antes de renderizar")
    os.makedirs("renders", exist_ok=True)
    shutil.copy("assets/talk_tight.mp4", f"renders/{a[1]}.mp4")
    print(f"OK  renders/{a[1]}.mp4")
'''

DETECTAR = r'''
def detect_speech(src, noise=-35, min_sil=0.2, pad=0.06):
    return [[0.0, 4.0], [5.0, 9.0]]
'''


@pytest.fixture()
def kit(tmp_path):
    carpeta = tmp_path / "kit"
    carpeta.mkdir()
    (carpeta / "reelkit.py").write_text(DETECTAR + "\nif __name__ == '__main__':\n" +
                                        "\n".join("    " + l for l in KIT_FALSO.strip().splitlines()) + "\n",
                                        encoding="utf-8")
    return carpeta


@pytest.fixture()
def archivos(tmp_path, clip_sintetico):
    spec = tmp_path / "spec.json"
    spec.write_text(json.dumps({"scenes": [], "footage": "assets/talk_tight.mp4"}), encoding="utf-8")
    tr = tmp_path / "transcripcion.json"
    tr.write_text(json.dumps({"palabras": [{"texto": "Hola", "inicio": 0.1, "fin": 0.5},
                                           {"texto": "mundo.", "inicio": 0.6, "fin": 1.0}]}), encoding="utf-8")
    captura = tmp_path / "producto.jpg"
    captura.write_bytes(b"\xff\xd8\xff")
    return {"video": clip_sintetico, "transcripcion": tr, "spec": spec, "captura_producto": captura}


def test_reelkit_con_su_entrada_de_ejemplo(crear_trabajo, archivos, kit):
    hace_falta("ffmpeg")
    ejemplo = json.loads((AQUI / "entrada.json").read_text(encoding="utf-8"))
    esperado = json.loads((AQUI / "resultado.esperado.json").read_text(encoding="utf-8"))
    entrada = crear_trabajo("reelkit", archivos, ejemplo["opciones"])
    proc, res = ejecutar_motor("reelkit", entrada, {"MCLIPS_REELKIT": str(kit), **CONSERVAR})
    assert proc.returncode == 0, (proc.stderr, res)
    jsonschema.validate(res, esquema("resultado.schema.json"))
    assert [a["ruta"] for a in res["archivos"]] == [a["ruta"] for a in esperado["archivos"]]
    assert set(res["datos"]) == set(esperado["datos"])
    proyecto = entrada.parent / "salida" / "proyecto"
    t = json.loads((proyecto / "transcript.json").read_text(encoding="utf-8"))
    assert t == {"words": [{"text": "Hola", "start": 0.1, "end": 0.5}, {"text": "mundo.", "start": 0.6, "end": 1.0}]}
    assert json.loads((proyecto / "segments.json").read_text())["segments"] == [[0.0, 4.0], [5.0, 9.0]]
    assert (proyecto / "assets" / "shots" / "producto.jpg").exists()
    for linea in proc.stdout.splitlines():
        jsonschema.validate(json.loads(linea), esquema("evento.schema.json"))


def test_reelkit_borra_los_intermedios_y_deja_los_tres_json(crear_trabajo, archivos, kit):
    """M5-1: el reel no queda dos veces y talk_tight.mp4, capturas, B-roll, 3D y música se borran tras la calidad.
    La app solo lee spec.json, segments.json y transcript.json de proyecto/ (cambiar-edicion.ts, versiones-opciones.ts)."""
    hace_falta("ffmpeg")
    entrada = crear_trabajo("reelkit", archivos)
    proc, res = ejecutar_motor("reelkit", entrada, {"MCLIPS_REELKIT": str(kit)})
    assert res["estado"] == "ok", (proc.stderr, res)
    salida = entrada.parent / "salida"
    assert (salida / "reel.mp4").is_file()
    assert sorted(p.name for p in (salida / "proyecto").iterdir()) == ["segments.json", "spec.json", "transcript.json"]


def test_reelkit_convierte_las_capturas_a_jpg(crear_trabajo, archivos, kit, tmp_path):
    """La capa `window` del kit lee siempre assets/shots/<nombre>.jpg: una captura PNG, WebP o .jpeg llega como JPG de
    verdad (con su tamaño), y no queda la de la otra extensión."""
    from PIL import Image
    hace_falta("ffmpeg")
    entradas = dict(archivos)
    for nombre, ext in (("web", "png"), ("logo", "webp"), ("foto", "jpeg")):
        ruta = tmp_path / f"{nombre}.{ext}"
        Image.new("RGBA" if ext != "jpeg" else "RGB", (320, 180), (200, 30, 30, 255) if ext != "jpeg" else (200, 30, 30)).save(ruta)
        entradas[f"captura_{nombre}"] = ruta
    entrada = crear_trabajo("reelkit", entradas)
    proc, res = ejecutar_motor("reelkit", entrada, {"MCLIPS_REELKIT": str(kit), **CONSERVAR})
    assert proc.returncode == 0, (proc.stderr, res)
    shots = entrada.parent / "salida" / "proyecto" / "assets" / "shots"
    for nombre in ("web", "logo", "foto"):
        jpg = shots / f"{nombre}.jpg"
        assert jpg.exists(), sorted(p.name for p in shots.iterdir())
        with Image.open(jpg) as im:
            assert (im.format, im.size) == ("JPEG", (320, 180))
    assert sorted(p.suffix for p in shots.iterdir()) == [".jpg"] * 4  # las 3 más producto.jpg


def test_reelkit_captura_que_no_es_imagen_da_captura_ilegible(crear_trabajo, archivos, kit, tmp_path):
    rota = tmp_path / "web.png"
    rota.write_bytes(b"no soy una imagen")
    proc, res = ejecutar_motor("reelkit", crear_trabajo("reelkit", dict(archivos, captura_web=rota)),
                               {"MCLIPS_REELKIT": str(kit)})
    assert proc.returncode == 1 and res["error"]["codigo"] == "captura_ilegible", res["error"]


@pytest.mark.parametrize("nombre", ["../../../../fuera", "a/b", "..", "", "con espacio"])
def test_reelkit_captura_con_nombre_raro_da_error_y_no_escribe_fuera(crear_trabajo, archivos, kit, tmp_path, nombre):
    """Auditoría 20-dic §6.12: `captura_<nombre>` acaba en assets/shots/<nombre>.jpg; el nombre no puede salir de ahí."""
    entrada = crear_trabajo("reelkit", dict(archivos, **{f"captura_{nombre}": archivos["captura_producto"]}))
    proc, res = ejecutar_motor("reelkit", entrada, {"MCLIPS_REELKIT": str(kit)})
    assert proc.returncode == 1 and res["error"]["codigo"] == "entrada_invalida", (proc.stderr, res)
    assert not (entrada.parent / "fuera.jpg").exists()


def test_reelkit_sin_kit_da_error_claro(crear_trabajo, archivos, tmp_path):
    proc, res = ejecutar_motor("reelkit", crear_trabajo("reelkit", archivos),
                               {"MCLIPS_REELKIT": str(tmp_path / "no-existe")})
    assert proc.returncode == 1 and res["error"]["codigo"] == "falta_reelkit"


def test_reelkit_spec_roto(crear_trabajo, archivos, kit, tmp_path):
    malo = tmp_path / "malo.json"
    malo.write_text("{roto", encoding="utf-8")
    archivos = dict(archivos, spec=malo)
    proc, res = ejecutar_motor("reelkit", crear_trabajo("reelkit", archivos), {"MCLIPS_REELKIT": str(kit)})
    assert proc.returncode == 1 and res["error"]["codigo"] == "spec_invalido"


def test_reelkit_render_que_falla(crear_trabajo, archivos, kit, tmp_path):
    spec = tmp_path / "spec2.json"
    spec.write_text(json.dumps({"scenes": [], "romper": True}), encoding="utf-8")
    proc, res = ejecutar_motor("reelkit", crear_trabajo("reelkit", dict(archivos, spec=spec)),
                               {"MCLIPS_REELKIT": str(kit)})
    assert proc.returncode == 1 and res["error"]["codigo"] == "render_fallido"
    assert "check con errores" in res["error"]["detalle"]


@pytest.mark.parametrize("velocidad", ["rápido", True, 0.1, 200, [1.1]])
def test_reelkit_velocidad_mala_da_un_error_de_datos(crear_trabajo, archivos, kit, velocidad):
    proc, res = ejecutar_motor("reelkit", crear_trabajo("reelkit", archivos, {"velocidad": velocidad}),
                               {"MCLIPS_REELKIT": str(kit)})
    assert proc.returncode == 1 and res["error"]["codigo"] == "velocidad_invalida", res["error"]
    assert "0.5" in res["error"]["mensaje"]


@pytest.mark.parametrize("palabras", [
    [{"inicio": 0.1, "fin": 0.5}],
    [{"texto": "Hola", "fin": 0.5}],
    [{"texto": "Hola", "inicio": 0.1}],
    [{"texto": "Hola", "inicio": "a", "fin": 0.5}],
    ["Hola"],
    "Hola mundo",
])
def test_reelkit_palabra_incompleta_da_transcripcion_invalida(crear_trabajo, archivos, kit, tmp_path, palabras):
    tr = tmp_path / "mala.json"
    tr.write_text(json.dumps({"palabras": palabras}), encoding="utf-8")
    proc, res = ejecutar_motor("reelkit", crear_trabajo("reelkit", dict(archivos, transcripcion=tr)),
                               {"MCLIPS_REELKIT": str(kit)})
    assert proc.returncode == 1 and res["error"]["codigo"] == "transcripcion_invalida", res["error"]


def test_reelkit_clip_sin_audio_da_sin_audio(crear_trabajo, archivos, kit, clip_distinto):
    hace_falta("ffmpeg", "ffprobe")
    proc, res = ejecutar_motor("reelkit", crear_trabajo("reelkit", dict(archivos, video=clip_distinto)),
                               {"MCLIPS_REELKIT": str(kit)})
    assert proc.returncode == 1 and res["error"]["codigo"] == "sin_audio", res["error"]


@pytest.mark.lento
def test_reelkit_de_verdad_con_voz_corta_y_la_plantilla_sin_tocar(crear_trabajo, tmp_path):
    """Flujo real (kit copiado + HyperFrames con `check` + render): voz sintética de ~7 s, plantilla SIN editar
    (P6: el motor ajusta los tiempos) y una captura inventada. Sin red: HyperFrames y su Chromium ya deben estar."""
    hace_falta("ffmpeg", "npx", "say", "whisper-cli")
    modelo = Path(os.environ.get("MCLIPS_WHISPER_MODELO") or MOTORES.parent / "datos" / "modelos" / "ggml-small.bin")
    if not modelo.is_file():
        pytest.skip("falta el modelo de Whisper (datos/modelos/ggml-small.bin)")
    if not list((Path.home() / ".cache" / "hyperframes" / "chrome").glob("*/*")):
        pytest.skip("HyperFrames no tiene su Chromium en ~/.cache/hyperframes/chrome (la primera vez lo descarga)")
    voz = tmp_path / "voz.aiff"
    subprocess.run(["say", "-v", "Paulina", "-o", str(voz), "Hola, soy Maestria Clips. Tres consejos para grabar mejor: "
                    "luz de frente y frases cortas."], check=True)
    clip = tmp_path / "clip.mp4"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "testsrc2=size=1080x1920:rate=30", "-i", str(voz),
                    "-shortest", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", str(clip)], check=True)
    captura = tmp_path / "producto.jpg"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "testsrc=size=1920x2400", "-frames:v", "1",
                    str(captura)], check=True)
    wav = tmp_path / "voz.wav"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(clip), "-ar", "16000", "-ac", "1", str(wav)], check=True)
    subprocess.run(["whisper-cli", "-m", str(modelo), "-l", "es", "-ml", "1", "-ojf", "-of", str(tmp_path / "w"), "-f", str(wav)],
                   check=True, capture_output=True)
    import importlib.util  # noqa: PLC0415
    sp_tr = importlib.util.spec_from_file_location("motor_transcribir_rk", MOTORES / "transcribir" / "ejecutar.py")
    tr_mod = importlib.util.module_from_spec(sp_tr)
    sp_tr.loader.exec_module(tr_mod)
    palabras = tr_mod.traducir(json.loads((tmp_path / "w.json").read_text(encoding="utf-8")))["palabras"]
    tr = tmp_path / "transcripcion.json"
    tr.write_text(json.dumps({"palabras": palabras}, ensure_ascii=False), encoding="utf-8")
    sp = tmp_path / "spec.json"
    sp.write_text((MOTORES / "reelkit" / "kit" / "examples" / "spec.template.json").read_text(encoding="utf-8"), encoding="utf-8")
    entradas = {"video": clip, "transcripcion": tr, "spec": sp, "captura_producto": captura}
    proc, res = ejecutar_motor("reelkit", crear_trabajo("reelkit", entradas), {"MCLIPS_REELKIT": ""})
    assert proc.returncode == 0, ((res or {}).get("error"), proc.stderr[-2000:])
    assert any("se ajustaron los tiempos" in a for a in res["avisos"]), res["avisos"]
    reel = tmp_path / "trabajo" / res["archivos"][0]["ruta"]
    medidas = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v", "-show_entries", "stream=width,height",
                              "-of", "csv=p=0", str(reel)], capture_output=True, text=True).stdout.strip()
    assert medidas == "1080,1920"
    assert 4 < res["datos"]["duracion_s"] < 9
