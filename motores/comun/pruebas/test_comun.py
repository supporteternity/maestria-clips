"""Pruebas de motores/comun: entrada, resultado, progreso y cierre inesperado."""
from __future__ import annotations

import io
import json
import sys
import textwrap
from pathlib import Path

import jsonschema
import pytest

from comun import motor
from conftest import ID_MARCA, ID_TRABAJO, esquema

EJEMPLOS = Path(__file__).resolve().parents[1] / "ejemplos"


def _entrada(carpeta: Path, **cambios) -> Path:
    datos = json.loads((EJEMPLOS / "entrada.ejemplo.json").read_text(encoding="utf-8"))
    datos.update(cambios)
    carpeta.mkdir(parents=True, exist_ok=True)
    ruta = carpeta / "entrada.json"
    ruta.write_text(json.dumps(datos), encoding="utf-8")
    return ruta


# --- leer_entrada -----------------------------------------------------------

def test_lee_entrada_valida(tmp_path):
    datos = motor.leer_entrada(_entrada(tmp_path))
    assert datos["motor"] == "reelkit"


def test_entrada_que_no_cumple_el_esquema_da_error_en_espanol(tmp_path):
    ruta = _entrada(tmp_path, carpeta_salida="/fuera/")
    with pytest.raises(motor.ErrorMotor) as e:
        motor.leer_entrada(ruta)
    assert e.value.codigo == "entrada_invalida"
    assert "carpeta_salida" in e.value.detalle


def test_entrada_que_no_es_json(tmp_path):
    ruta = tmp_path / "entrada.json"
    ruta.write_text("{roto", encoding="utf-8")
    with pytest.raises(motor.ErrorMotor) as e:
        motor.leer_entrada(ruta)
    assert e.value.codigo == "entrada_invalida"


def test_entrada_que_no_existe(tmp_path):
    with pytest.raises(motor.ErrorMotor) as e:
        motor.leer_entrada(tmp_path / "no.json")
    assert e.value.codigo == "entrada_invalida"


# --- progreso ---------------------------------------------------------------

def test_progreso_es_una_linea_json_valida():
    flujo = io.StringIO()
    motor.emitir_progreso(0.4, "transcribiendo", flujo=flujo)
    linea = flujo.getvalue()
    assert linea.endswith("\n") and linea.count("\n") == 1
    jsonschema.validate(json.loads(linea), esquema("evento.schema.json"))


def test_progreso_se_limita_entre_0_y_1():
    flujo = io.StringIO()
    motor.emitir_progreso(1.7, "x", flujo=flujo)
    motor.emitir_progreso(-1, "x", flujo=flujo)
    valores = [json.loads(l)["progreso"] for l in flujo.getvalue().splitlines()]
    assert valores == [1.0, 0.0]


# --- ejecutar (envoltorio de cada motor) ------------------------------------

def _correr(tmp_path, funcion, nombre="reelkit", **cambios):
    ruta = _entrada(tmp_path / "trabajo", **cambios)
    salida = io.StringIO()
    codigo = motor.ejecutar(nombre, funcion, argv=["--entrada", str(ruta)], flujo=salida)
    res = json.loads((ruta.parent / "resultado.json").read_text(encoding="utf-8"))
    jsonschema.validate(res, esquema("resultado.schema.json"))
    eventos = [json.loads(l) for l in salida.getvalue().splitlines()]
    for ev in eventos:
        jsonschema.validate(ev, esquema("evento.schema.json"))
    return codigo, res, eventos, ruta.parent


def test_motor_que_va_bien_escribe_ok_y_sale_con_0(tmp_path):
    def trabajo(ctx):
        archivo = ctx.salida / "v1.txt"
        archivo.write_text("hola", encoding="utf-8")
        ctx.anadir_archivo(archivo, "texto")
        ctx.datos["n"] = 1
        ctx.aviso("algo menor")
    codigo, res, eventos, carpeta = _correr(tmp_path, trabajo)
    assert codigo == 0 and res["estado"] == "ok" and res["error"] is None
    assert res["archivos"] == [{"ruta": "salida/v1.txt", "tipo": "texto", "bytes": 4}]
    assert res["datos"] == {"n": 1} and res["avisos"] == ["algo menor"]
    assert res["tiempos_s"]["total"] >= 0
    assert eventos[0]["progreso"] == 0 and eventos[-1]["progreso"] == 1


def test_motor_con_error_previsto_escribe_error_y_sale_con_1(tmp_path):
    def trabajo(ctx):
        raise motor.ErrorMotor("video_ilegible", "No se pudo leer el vídeo.", "ffprobe: basura")
    codigo, res, _, _ = _correr(tmp_path, trabajo)
    assert codigo == 1 and res["estado"] == "error"
    assert res["error"] == {"codigo": "video_ilegible", "mensaje": "No se pudo leer el vídeo.",
                            "detalle": "ffprobe: basura"}
    assert res["archivos"] == []


def test_fallo_no_previsto_da_mensaje_para_personas_y_detalle_tecnico(tmp_path):
    def trabajo(ctx):
        raise ZeroDivisionError("division by zero")
    codigo, res, _, _ = _correr(tmp_path, trabajo)
    assert codigo == 1 and res["error"]["codigo"] == "fallo_interno"
    assert "ZeroDivisionError" in res["error"]["detalle"]
    assert "ZeroDivisionError" not in res["error"]["mensaje"]


SIN_ESPACIO = "No queda espacio en el disco: libera espacio o limpia lo publicado en Sistema."


def test_n5_disco_lleno_enospc_sale_como_sin_espacio(tmp_path):
    import errno

    def trabajo(ctx):
        raise OSError(errno.ENOSPC, "No space left on device", str(ctx.salida / "v1.mp4"))
    codigo, res, _, _ = _correr(tmp_path, trabajo)
    assert codigo == 1 and res["estado"] == "error"
    assert res["error"]["codigo"] == "sin_espacio"
    assert res["error"]["mensaje"] == SIN_ESPACIO
    assert "No space left on device" in res["error"]["detalle"]


def test_n5_programa_externo_sin_espacio_sale_como_sin_espacio(tmp_path):
    script = "import sys; sys.stderr.write('v1.mp4: No space left on device\\n'); sys.exit(1)"

    def trabajo(ctx):
        motor.correr([sys.executable, "-c", script], "render_fallido", "No se pudo renderizar.")
    codigo, res, _, _ = _correr(tmp_path, trabajo)
    assert codigo == 1
    assert res["error"]["codigo"] == "sin_espacio"
    assert res["error"]["mensaje"] == SIN_ESPACIO
    assert "No space left on device" in res["error"]["detalle"]


def test_motor_equivocado_se_rechaza(tmp_path):
    codigo, res, _, _ = _correr(tmp_path, lambda ctx: None, nombre="huella")
    assert codigo == 1 and res["error"]["codigo"] == "entrada_invalida"


def test_entrada_invalida_tambien_deja_resultado(tmp_path):
    codigo, res, _, _ = _correr(tmp_path, lambda ctx: None, opciones={"api_key": "x"})
    assert codigo == 1 and res["error"]["codigo"] == "entrada_invalida"


def test_archivo_de_entrada_que_falta(tmp_path):
    def trabajo(ctx):
        ctx.ruta_entrada("video")
    codigo, res, _, _ = _correr(tmp_path, trabajo)
    assert res["error"]["codigo"] == "entrada_falta"


def test_clave_de_entrada_no_declarada(tmp_path):
    def trabajo(ctx):
        ctx.ruta_entrada("audio")
    _, res, _, _ = _correr(tmp_path, trabajo)
    assert res["error"]["codigo"] == "entrada_falta"


def test_archivo_fuera_de_la_carpeta_de_salida_no_se_anota(tmp_path):
    def trabajo(ctx):
        fuera = ctx.carpeta.parent / "fuera.txt"
        fuera.write_text("x", encoding="utf-8")
        ctx.anadir_archivo(fuera, "texto")
    _, res, _, _ = _correr(tmp_path, trabajo)
    assert res["error"]["codigo"] == "fallo_interno"


# --- lanzar: lo que hará el servidor -----------------------------------------

def _script(tmp_path, cuerpo: str) -> Path:
    ruta = tmp_path / "motor_prueba.py"
    ruta.write_text(textwrap.dedent(cuerpo), encoding="utf-8")
    return ruta


def test_lanzar_detecta_motor_que_muere_sin_resultado(tmp_path):
    entrada = _entrada(tmp_path / "trabajo")
    script = _script(tmp_path, """
        import json, os, sys
        print(json.dumps({"progreso": 0.2, "paso": "empezando"}), flush=True)
        os._exit(9)
    """)
    eventos = []
    codigo, res = motor.lanzar(script, entrada, al_progreso=eventos.append)
    assert codigo == 9
    assert res["estado"] == "error" and res["error"]["codigo"] == "cierre_inesperado"
    assert "9" in res["error"]["detalle"]
    assert eventos == [{"progreso": 0.2, "paso": "empezando"}]
    jsonschema.validate(res, esquema("resultado.schema.json"))
    # el servidor guarda lo que ve: el resultado sintético queda escrito
    assert json.loads((entrada.parent / "resultado.json").read_text(encoding="utf-8")) == res


def test_lanzar_no_se_fia_de_un_resultado_viejo(tmp_path):
    entrada = _entrada(tmp_path / "trabajo")
    viejo = json.loads((EJEMPLOS / "resultado.ok.json").read_text(encoding="utf-8"))
    (entrada.parent / "resultado.json").write_text(json.dumps(viejo), encoding="utf-8")
    import os, time
    antes = time.time() - 3600
    os.utime(entrada.parent / "resultado.json", (antes, antes))
    script = _script(tmp_path, "import sys; sys.exit(0)\n")
    codigo, res = motor.lanzar(script, entrada)
    assert res["error"]["codigo"] == "cierre_inesperado"


def test_lanzar_detecta_resultado_que_no_cumple_el_contrato(tmp_path):
    entrada = _entrada(tmp_path / "trabajo")
    script = _script(tmp_path, f"""
        from pathlib import Path
        Path({str(entrada.parent / 'resultado.json')!r}).write_text('{{"estado": "ok"}}')
    """)
    _, res = motor.lanzar(script, entrada)
    assert res["error"]["codigo"] == "cierre_inesperado"


def test_lanzar_ignora_lineas_que_no_son_eventos(tmp_path):
    entrada = _entrada(tmp_path / "trabajo")
    script = _script(tmp_path, """
        print("ruido de una librería")
        print('{"progreso": 2, "paso": "x"}')
        print('{"progreso": 0.5, "paso": "mitad"}')
    """)
    eventos = []
    motor.lanzar(script, entrada, al_progreso=eventos.append)
    assert eventos == [{"progreso": 0.5, "paso": "mitad"}]


def test_lanzar_corta_un_motor_colgado(tmp_path):
    entrada = _entrada(tmp_path / "trabajo")
    script = _script(tmp_path, "import time; time.sleep(30)\n")
    codigo, res = motor.lanzar(script, entrada, limite_s=1)
    assert res["error"]["codigo"] == "tiempo_agotado"
    jsonschema.validate(res, esquema("resultado.schema.json"))


def test_lanzar_no_se_bloquea_con_mucho_stderr(tmp_path):
    """M5-6: stderr se leía tras wait(); con más de lo que cabe en la tubería (64 KB) el motor se quedaba parado
    escribiendo y lanzar() lo daba por colgado."""
    entrada = _entrada(tmp_path / "trabajo")
    script = _script(tmp_path, """
        import sys
        sys.stderr.write("x" * 300_000)
        sys.exit(3)
    """)
    codigo, res = motor.lanzar(script, entrada, limite_s=10)
    assert res["error"]["codigo"] == "cierre_inesperado", res["error"]
    assert codigo == 3


def test_duracion_de_la_imagen_mismo_criterio_en_todos_los_motores():
    """P3-2: la de la pista de vídeo, pero nunca más que la del archivo (min); sin la de la pista, la del archivo."""
    assert motor.duracion_de_la_imagen(12.5, 7.0) == 7.0      # audio más largo que la imagen: la imagen
    assert motor.duracion_de_la_imagen(7.0, 7.4) == 7.0       # la pista dice más de lo que tiene el archivo: el archivo
    assert motor.duracion_de_la_imagen(9.25, None) == 9.25    # mkv/webm: la pista no dice su duración
    assert motor.duracion_de_la_imagen(None, 6.5) == 6.5
    assert motor.duracion_de_la_imagen(None, None) is None
    assert motor.duracion_de_la_imagen(10.12345, None) == 10.123


def test_sin_imagen_es_un_error_comun_con_su_mensaje():
    e = motor.error_sin_imagen()
    assert isinstance(e, motor.ErrorMotor)
    assert e.codigo == "sin_imagen"
    assert e.mensaje == "El archivo no tiene imagen (es solo sonido). Sube un vídeo."

