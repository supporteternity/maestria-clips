"""Motor transcribir: whisper.cpp local -> transcripcion.json con segmentos y palabras con tiempos.

Las pruebas rápidas usan un whisper-cli falso que devuelve una salida real guardada
(whisper_ejemplo.json, sacada de large-v3-turbo con un clip de voz sintética).
La prueba `lento` usa el modelo de verdad si MCLIPS_WHISPER_MODELO apunta a uno.
"""
from __future__ import annotations

import json
import os
import shutil
import stat
import subprocess
import sys
from pathlib import Path

import jsonschema
import pytest

from conftest import MOTORES, ejecutar_motor, esquema, hace_falta

import importlib.util  # noqa: E402

_spec = importlib.util.spec_from_file_location("motor_transcribir", MOTORES / "transcribir" / "ejecutar.py")
transcribir = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(transcribir)

AQUI = Path(__file__).resolve().parent
EJEMPLO = AQUI / "whisper_ejemplo.json"


# --- traducir la salida de whisper ---------------------------------------------------

def test_palabras_juntan_trozos_y_saltan_marcas_especiales():
    t = transcribir.traducir(json.loads(EJEMPLO.read_text(encoding="utf-8")))
    textos = [p["texto"] for p in t["palabras"]]
    assert textos[:5] == ["Hola,", "soy", "Maestria", "Clips.", "Este"]
    assert not any(p["texto"].startswith("[_") for p in t["palabras"])
    maestria = t["palabras"][2]
    assert (maestria["inicio"], maestria["fin"]) == (0.7, 1.1)
    assert "micrófono" in textos and "cuánto" in textos


def test_palabras_ordenadas_y_con_tiempos_coherentes():
    t = transcribir.traducir(json.loads(EJEMPLO.read_text(encoding="utf-8")))
    anterior = 0.0
    for p in t["palabras"]:
        assert p["inicio"] <= p["fin"] and p["inicio"] >= anterior - 0.001
        anterior = p["inicio"]


def test_segmentos_y_texto():
    t = transcribir.traducir(json.loads(EJEMPLO.read_text(encoding="utf-8")))
    assert t["idioma"] == "es" and len(t["segmentos"]) == 3
    assert t["segmentos"][0] == {"inicio": 0.0, "fin": 5.6,
                                 "texto": "Hola, soy Maestria Clips. Este es un clip corto de prueba para medir cuánto tarda la"}
    assert t["texto"].startswith("Hola, soy Maestria Clips.") and t["texto"].endswith("frases cortas.")


def test_bytes_utf8_partidos_entre_trozos_se_reparan():
    # whisper.cpp puede partir una letra con tilde entre dos trozos: «ó» = c3 b3
    crudo = {"result": {"language": "es"}, "transcription": [{
        "offsets": {"from": 0, "to": 900}, "text": " micrÃ³fono",
        "tokens": [{"text": " micrÃ", "offsets": {"from": 0, "to": 400}},
                   {"text": "³fono", "offsets": {"from": 400, "to": 900}}]}]}
    t = transcribir.traducir(crudo)
    assert t["palabras"] == [{"texto": "micrófono", "inicio": 0.0, "fin": 0.9}]
    assert t["segmentos"][0]["texto"] == "micrófono"


@pytest.mark.parametrize("idioma,esperado", [("es-latino", "es"), ("es", "es"), ("neutro", "es"),
                                             ("en", "en"), ("pt-BR", "pt"), (None, "auto")])
def test_idioma_para_whisper(idioma, esperado):
    assert transcribir.idioma_whisper(idioma) == esperado


@pytest.mark.parametrize("idioma", [5, ["es"], {"codigo": "es"}, True])
def test_idioma_que_no_es_texto_da_un_error_de_datos(crear_trabajo, clip_sintetico, whisper_falso, idioma):
    entrada = crear_trabajo("transcribir", {"video": clip_sintetico}, {"idioma": idioma})
    proc, res = ejecutar_motor("transcribir", entrada, whisper_falso)
    assert proc.returncode == 1 and res["error"]["codigo"] == "idioma_invalido", res["error"]


# --- motor completo con un whisper-cli falso ---------------------------------------------

@pytest.fixture()
def whisper_falso(tmp_path):
    carpeta = tmp_path / "bin"
    carpeta.mkdir()
    falso = carpeta / "whisper-cli"
    falso.write_text(f"""#!{sys.executable}
import shutil, sys
args = sys.argv
base = args[args.index("-of") + 1]
assert "-ojf" in args and "-m" in args and "-f" in args
sys.stderr.write("whisper_print_progress_callback: progress =  50%\\n")
shutil.copyfile({str(EJEMPLO)!r}, base + ".json")
""", encoding="utf-8")
    falso.chmod(falso.stat().st_mode | stat.S_IEXEC)
    modelo = tmp_path / "ggml-falso.bin"
    modelo.write_bytes(b"0")
    return {"PATH": f"{carpeta}{os.pathsep}{os.environ['PATH']}", "MCLIPS_WHISPER_MODELO": str(modelo)}


def test_transcribir_con_su_entrada_de_ejemplo(crear_trabajo, clip_sintetico, whisper_falso):
    ejemplo = json.loads((AQUI / "entrada.json").read_text(encoding="utf-8"))
    entrada = crear_trabajo("transcribir", {"video": clip_sintetico}, ejemplo["opciones"])
    proc, res = ejecutar_motor("transcribir", entrada, whisper_falso)
    assert proc.returncode == 0, (proc.stderr, res)
    jsonschema.validate(res, esquema("resultado.schema.json"))
    esperado = json.loads((AQUI / "resultado.esperado.json").read_text(encoding="utf-8"))
    assert res["archivos"][0]["ruta"] == esperado["archivos"][0]["ruta"]
    assert res["archivos"][0]["tipo"] == "json"
    assert set(res["datos"]) == set(esperado["datos"])
    assert res["datos"]["idioma"] == "es" and res["datos"]["palabras"] > 30
    t = json.loads((entrada.parent / "salida" / "transcripcion.json").read_text(encoding="utf-8"))
    assert set(t) == {"idioma", "modelo", "duracion_s", "texto", "segmentos", "palabras"}
    assert t["duracion_s"] == pytest.approx(10, abs=0.2)
    eventos = [json.loads(l) for l in proc.stdout.splitlines()]
    for ev in eventos:
        jsonschema.validate(ev, esquema("evento.schema.json"))
    assert any(ev["paso"] == "transcribiendo" and 0 < ev["progreso"] < 1 for ev in eventos)
    assert {"extraer_audio", "whisper", "total"} <= set(res["tiempos_s"])


def test_el_modelo_anotado_es_el_del_archivo_que_se_usa(crear_trabajo, clip_sintetico, whisper_falso, tmp_path):
    """P8: con MCLIPS_WHISPER_MODELO apuntando a ggml-small.bin se anota «small», no el modelo por defecto."""
    pequeno = tmp_path / "ggml-small.bin"
    pequeno.write_bytes(b"0")
    entorno = {**whisper_falso, "MCLIPS_WHISPER_MODELO": str(pequeno)}
    entrada = crear_trabajo("transcribir", {"video": clip_sintetico}, {})
    proc, res = ejecutar_motor("transcribir", entrada, entorno)
    assert proc.returncode == 0, (proc.stderr, res)
    assert res["datos"]["modelo"] == "small"
    assert json.loads((entrada.parent / "salida" / "transcripcion.json").read_text(encoding="utf-8"))["modelo"] == "small"


def test_sin_variable_ni_opcion_usa_small_de_la_carpeta_de_datos(crear_trabajo, clip_sintetico, whisper_falso, tmp_path):
    """P8 (decisión del dueño, 2026-12-09): el modelo por defecto es «small»; basta ggml-small.bin en <datos>/modelos/."""
    datos = tmp_path / "datos"
    _modelo(datos / "modelos", "small")
    entorno = {**whisper_falso, "MCLIPS_WHISPER_MODELO": "", "MCLIPS_WHISPER_MODELOS": "", "MCLIPS_DATOS": str(datos)}
    entrada = crear_trabajo("transcribir", {"video": clip_sintetico}, {})
    proc, res = ejecutar_motor("transcribir", entrada, entorno)
    assert proc.returncode == 0, (proc.stderr, res)
    assert res["datos"]["modelo"] == "small"


def test_si_el_archivo_no_sigue_el_patron_ggml_se_anota_el_modelo_pedido(crear_trabajo, clip_sintetico, whisper_falso, tmp_path):
    raro = tmp_path / "mi-modelo.bin"
    raro.write_bytes(b"0")
    entrada = crear_trabajo("transcribir", {"video": clip_sintetico}, {"modelo": "medium"})
    proc, res = ejecutar_motor("transcribir", entrada, {**whisper_falso, "MCLIPS_WHISPER_MODELO": str(raro)})
    assert proc.returncode == 0, (proc.stderr, res)
    assert res["datos"]["modelo"] == "medium"


@pytest.mark.parametrize("malo", ["../../etc/passwd", "gigante", "small/../x", 3, ["small"]])
def test_un_modelo_desconocido_da_error_claro(crear_trabajo, clip_sintetico, whisper_falso, malo):
    """Auditoría 20-dic §6.12: `opciones.modelo` acaba en el nombre de un archivo: solo vale un modelo conocido."""
    entrada = crear_trabajo("transcribir", {"video": clip_sintetico}, {"modelo": malo})
    proc, res = ejecutar_motor("transcribir", entrada, whisper_falso)
    assert proc.returncode == 1 and res["error"]["codigo"] == "opciones_invalidas", (proc.stderr, res)
    assert "small" in res["error"]["mensaje"]


def test_transcribir_sin_modelo_da_error_claro(crear_trabajo, clip_sintetico, tmp_path):
    entorno = {"MCLIPS_WHISPER_MODELO": str(tmp_path / "no-existe.bin")}
    proc, res = ejecutar_motor("transcribir", crear_trabajo("transcribir", {"video": clip_sintetico}), entorno)
    assert proc.returncode == 1 and res["error"]["codigo"] == "falta_modelo"


def test_transcribir_video_sin_sonido(crear_trabajo, clip_distinto, whisper_falso):
    proc, res = ejecutar_motor("transcribir", crear_trabajo("transcribir", {"video": clip_distinto}), whisper_falso)
    assert proc.returncode == 1 and res["error"]["codigo"] == "sin_audio"


def test_transcribir_whisper_que_falla(crear_trabajo, clip_sintetico, whisper_falso, tmp_path):
    falso = Path(whisper_falso["PATH"].split(os.pathsep)[0]) / "whisper-cli"
    falso.write_text(f"#!{sys.executable}\nimport sys\nsys.stderr.write('boom')\nsys.exit(3)\n", encoding="utf-8")
    proc, res = ejecutar_motor("transcribir", crear_trabajo("transcribir", {"video": clip_sintetico}), whisper_falso)
    assert proc.returncode == 1 and res["error"]["codigo"] == "transcripcion_fallida"
    assert "boom" in res["error"]["detalle"]


# --- con el modelo de verdad (opcional) -------------------------------------------------------

def _modelo_real() -> tuple[Path | None, str]:
    """MCLIPS_WHISPER_MODELO manda; si no, <repo>/datos/modelos/ggml-small.bin (la carpeta propia de la app)."""
    directo = os.environ.get("MCLIPS_WHISPER_MODELO")
    if directo:
        return (Path(directo) if Path(directo).is_file() else None), "small"
    propio = MOTORES.parent / "datos" / "modelos" / "ggml-small.bin"
    return (propio if propio.is_file() else None), "small"


@pytest.mark.lento
def test_transcribir_con_whisper_de_verdad(crear_trabajo, tmp_path, monkeypatch):
    """Voz sintética de macOS (`say`): comprueba la tubería con el modelo real, NO la calidad con voz humana con ruido."""
    modelo, nombre = _modelo_real()
    if modelo is None:
        pytest.skip("falta el modelo: define MCLIPS_WHISPER_MODELO o deja ggml-small.bin en <repo>/datos/modelos/")
    hace_falta("whisper-cli", "ffmpeg", "say")
    monkeypatch.setenv("MCLIPS_WHISPER_MODELO", str(modelo))
    voz = tmp_path / "voz.aiff"
    subprocess.run(["say", "-v", "Paulina", "-o", str(voz),
                    "Hola, esto es una prueba de transcripción con luz de frente y frases cortas."], check=True)
    clip = tmp_path / "voz.mp4"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "color=c=black:size=90x160:rate=10",
                    "-i", str(voz), "-shortest", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac",
                    str(clip)], check=True)
    proc, res = ejecutar_motor("transcribir", crear_trabajo("transcribir", {"video": clip}, {"idioma": "es-latino", "modelo": nombre}))
    assert proc.returncode == 0, res
    t = json.loads((tmp_path / "trabajo" / "salida" / "transcripcion.json").read_text(encoding="utf-8"))
    texto = t["texto"].lower()
    assert "prueba" in texto and "frases cortas" in texto, texto
    palabras = t["palabras"]
    assert len(palabras) >= 8, palabras
    assert all(p["fin"] >= p["inicio"] for p in palabras)
    assert all(b["inicio"] >= a["inicio"] for a, b in zip(palabras, palabras[1:])), "los tiempos no crecen"
    assert palabras[-1]["fin"] <= t["duracion_s"] + 0.5
    assert t["modelo"] == "small" and t["idioma"] == "es"
    print(f"\n[medido] duracion={t['duracion_s']}s tiempos={res.get('tiempos_s')}")


# --- orden de búsqueda del modelo (decisión del orquestador, ronda 2) -------------------------

def _modelo(carpeta: Path, nombre: str = "small") -> Path:
    carpeta.mkdir(parents=True, exist_ok=True)
    ruta = carpeta / f"ggml-{nombre}.bin"
    ruta.write_bytes(b"0")
    return ruta


@pytest.fixture()
def sin_variables(monkeypatch, tmp_path):
    for v in ("MCLIPS_WHISPER_MODELO", "MCLIPS_WHISPER_MODELOS", "MCLIPS_DATOS"):
        monkeypatch.delenv(v, raising=False)
    monkeypatch.setenv("HOME", str(tmp_path / "casa"))
    monkeypatch.setattr(transcribir, "RAIZ_REPO", tmp_path / "repo")
    return monkeypatch


def test_modelo_1_ruta_completa_manda(sin_variables, tmp_path):
    directo = _modelo(tmp_path / "x", "otro")
    _modelo(tmp_path / "datos" / "modelos")
    sin_variables.setenv("MCLIPS_WHISPER_MODELO", str(directo))
    sin_variables.setenv("MCLIPS_DATOS", str(tmp_path / "datos"))
    assert transcribir.buscar_modelo("small") == directo


def test_modelo_2_carpeta_de_modelos(sin_variables, tmp_path):
    esperado = _modelo(tmp_path / "carpeta")
    _modelo(tmp_path / "datos" / "modelos")
    sin_variables.setenv("MCLIPS_WHISPER_MODELOS", str(tmp_path / "carpeta"))
    sin_variables.setenv("MCLIPS_DATOS", str(tmp_path / "datos"))
    assert transcribir.buscar_modelo("small") == esperado


def test_modelo_3_carpeta_de_datos(sin_variables, tmp_path):
    esperado = _modelo(tmp_path / "datos" / "modelos")
    _modelo(tmp_path / "casa" / ".cache" / "hyperframes" / "whisper" / "models")
    sin_variables.setenv("MCLIPS_DATOS", str(tmp_path / "datos"))
    assert transcribir.buscar_modelo("small") == esperado


def test_modelo_3b_datos_del_repo_si_no_hay_mclips_datos(sin_variables, tmp_path):
    esperado = _modelo(tmp_path / "repo" / "datos" / "modelos")
    _modelo(tmp_path / "casa" / ".cache" / "hyperframes" / "whisper" / "models")
    assert transcribir.buscar_modelo("small") == esperado


def test_modelo_4_carpeta_antigua_como_ultimo_recurso(sin_variables, tmp_path):
    esperado = _modelo(tmp_path / "casa" / ".cache" / "hyperframes" / "whisper" / "models")
    assert transcribir.buscar_modelo("small") == esperado


def test_modelo_que_no_esta_en_ningun_sitio(sin_variables):
    with pytest.raises(transcribir.motor.ErrorMotor) as e:
        transcribir.buscar_modelo("small")
    assert e.value.codigo == "falta_modelo"
