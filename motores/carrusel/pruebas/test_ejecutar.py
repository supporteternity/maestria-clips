"""Motor carrusel: el envoltorio (`motores/carrusel/ejecutar.py`) que cumple el contrato común y lanza el kit.

Se llama como lo hace la app: `python3 motores/carrusel/ejecutar.py --entrada <trabajo>/entrada.json`, con
`MCLIPS_DATOS=<tmp>/datos` y `MCLIPS_SIMULAR=1` (ni red ni gasto: ScrapeCreators, Claude y Codex simulados con las
respuestas guardadas del kit). Contrato: sección «Motor carrusel» de contracts/motores.md.
"""
from __future__ import annotations

import itertools
import json
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path

import jsonschema
import pytest

from conftest import ID_MARCA, ID_TRABAJO, MOTORES, esquema, hace_falta

KIT = MOTORES / "carrusel" / "kit"
FICHA_PY = KIT / "motor" / "ficha.py"
ID_CARRUSEL = "01JZ00000000000000000000C1"
NOMBRE = "c_" + ID_CARRUSEL.lower()
PERFIL = "m_" + ID_MARCA.lower()

GUION = """Tres pasos para ordenar tu semana

SLIDE 1
Tres pasos para ordenar tu semana de trabajo
sin perder la cabeza

SLIDE 2
Apunta todo lo pendiente en una sola lista.

SLIDE 3
Comenta GUIA y te mando la plantilla completa hoy mismo.
"""

UBICACION = {"ciudad": "Madrid", "estado": "Madrid", "pais": "Spain", "codigo": "ES", "lat": 40.4168, "lon": -3.7038}


def marca(**cambios) -> dict:
    m = {"handle": "@marca.prueba", "azul": "#1A79FB", "angulo": "Emprendedores que ordenan su trabajo",
         "ropa": "Americana azul marino y camiseta blanca. Sin corbata", "idioma": "español",
         "tope_imagenes_dia": 60, "fotos": ["a.jpg", "b.jpg"], "estilos": ["x.jpg"]}
    m.update(cambios)
    return m


class Carrusel:
    """Una carpeta de datos (MCLIPS_DATOS) y los trabajos que la app lanzaría sobre un carrusel."""

    def __init__(self, tmp: Path):
        self.tmp = tmp
        self.datos = tmp / "datos"
        self.perfil = self.datos / "carruseles" / "perfiles" / PERFIL
        self.salida = self.perfil / "salida" / NOMBRE
        self._n = itertools.count(1)
        # la app sube las fotos del personaje y las referencias de estilo antes de lanzar el motor
        for carpeta, nombres in (("fotos", ("a.jpg", "b.jpg")), ("estilo", ("x.jpg",))):
            (self.perfil / "marca" / carpeta).mkdir(parents=True, exist_ok=True)
            for n in nombres:
                shutil.copyfile(KIT / "motor" / "pruebas" / "slide_prueba.jpg", self.perfil / "marca" / carpeta / n)

    def correr(self, accion: str, /, entorno: dict | None = None, carrusel_id: str = ID_CARRUSEL, **opciones):
        trabajo = self.tmp / f"trabajo_{next(self._n)}"
        trabajo.mkdir()
        op = {"orden": accion, "carrusel_id": carrusel_id, "marca": marca(), "ubicacion": UBICACION}
        op.update(opciones)
        entrada = {"version_contrato": 1, "trabajo_id": ID_TRABAJO, "motor": "carrusel", "marca_id": ID_MARCA,
                   "entradas": {}, "opciones": op, "carpeta_salida": "salida/"}
        (trabajo / "entrada.json").write_text(json.dumps(entrada, ensure_ascii=False), encoding="utf-8")
        env = {k: v for k, v in os.environ.items()
               if k not in {"CODEX_SIMULADO", "CLAUDE_SIMULADO", "SC_RESPUESTA", "SC_SIN_IMAGENES", "GEN", "DATOS",
                            "PERFIL", "CCP_ESTADO", "SCRAPECREATORS_API_KEY"}}
        env.update({"MCLIPS_DATOS": str(self.datos), "MCLIPS_SIMULAR": "1"})
        env.update(entorno or {})
        proc = subprocess.run([sys.executable, str(MOTORES / "carrusel" / "ejecutar.py"), "--entrada",
                               str(trabajo / "entrada.json")], capture_output=True, text=True, env=env, timeout=600)
        ruta = trabajo / "resultado.json"
        res = json.loads(ruta.read_text(encoding="utf-8")) if ruta.exists() else None
        assert res is not None, proc.stderr[-3000:]
        jsonschema.validate(res, esquema("resultado.schema.json"))
        return proc, res

    def ok(self, accion: str, /, **kw) -> dict:
        proc, res = self.correr(accion, **kw)
        assert res["estado"] == "ok", (res["error"], res["datos"].get("salida"), proc.stderr[-2000:])
        assert proc.returncode == 0
        return res["datos"]

    def error(self, accion: str, /, **kw) -> dict:
        proc, res = self.correr(accion, **kw)
        assert res["estado"] == "error", res["datos"]
        assert proc.returncode == 1
        return res


@pytest.fixture()
def car(tmp_path) -> Carrusel:
    hace_falta("zsh", "python3")
    return Carrusel(tmp_path)


def con_herramientas():
    hace_falta("zsh", "ffmpeg", "sips", "exiftool", "swift")


def generado(car: Carrusel, **kw) -> dict:
    car.ok("guion", guion=GUION, titulo="Tres pasos")
    return car.ok("generar", **kw)


# --- marca y perfil --------------------------------------------------------------

def test_escribe_marca_txt_y_perfil_json_en_su_perfil(car):
    car.ok("guion", guion=GUION, titulo="Tres pasos")
    marca_txt = (car.perfil / "marca" / "marca.txt").read_text(encoding="utf-8")
    lineas = marca_txt.splitlines()
    # el orden de escribirMarca de la referencia
    assert [l.split(":", 1)[0] for l in lineas] == ["handle", "azul", "angulo", "ropa", "idioma", "fotos",
                                                     "tipografia", "tope_imagenes_dia"]
    assert "fotos: fotos/a.jpg, fotos/b.jpg" in lineas
    assert "tipografia: estilo/x.jpg" in lineas
    assert "handle: @marca.prueba" in lineas and "tope_imagenes_dia: 60" in lineas
    perfil = json.loads((car.perfil / "perfil.json").read_text(encoding="utf-8"))
    assert perfil["ubicacion"] == UBICACION
    assert (car.datos / "carruseles" / "CUENTA_ACTUAL.txt").read_text(encoding="utf-8").strip() == "codex"


# --- guion, ficha y comprobación ----------------------------------------------------

def test_guion_crea_la_ficha_desde_los_bloques_slide(car):
    d = car.ok("guion", guion=GUION, titulo="Tres pasos")
    ficha = (car.perfil / "fichas" / f"{NOMBRE}.md").read_text(encoding="utf-8")
    assert ficha.startswith(f"carrusel: {NOMBRE}\nslides: 3\ncta: GUIA\nviral: ninguno\n")
    assert "cifras_confirmadas: todas (guion propio)" in ficha
    assert "texto: Tres pasos para ordenar tu semana de trabajo sin perder la cabeza" in ficha
    e = d["estado_carrusel"]
    # los nombres exactos que guarda y lee la API (más ficha_ok)
    assert set(e) == {"fase", "slides", "ficha", "ficha_ok", "avisos_ficha", "imagenes", "para_elegir", "originales",
                      "descripcion", "variaciones", "cerrado", "gastadas_24h", "tope"}
    assert set(d) == {"orden", "codigo_kit", "salida", "estado_carrusel"}
    assert d["orden"] == "guion" and e["slides"] == 3 and e["fase"] == "ficha"
    assert e["ficha"]["cabecera"]["cta"] == "GUIA" and len(e["ficha"]["slides"]) == 3
    assert e["avisos_ficha"] == [] and e["imagenes"] == [] and e["cerrado"] is False
    assert e["descripcion"] is None and e["variaciones"] == [] and e["tope"] == 60 and e["gastadas_24h"] == 0


def test_guion_sin_bloques_slide_es_guion_sin_slides(car):
    res = car.error("guion", guion="Un texto sin bloques de slides", titulo="x")
    assert res["error"]["codigo"] == "guion_sin_slides"


def test_guardar_ficha_y_comprobar_devuelven_los_avisos(car):
    d = car.ok("guion", guion=GUION, titulo="Tres pasos")
    ficha = d["estado_carrusel"]["ficha"]
    ficha["slides"][1] = {"idea": "una lista"}  # sin titular ni texto
    d = car.ok("guardar_ficha", ficha=ficha)
    avisos = d["estado_carrusel"]["avisos_ficha"]
    assert any("Slide 2: falta 'titular' o 'texto'" in a for a in avisos), avisos
    assert d["estado_carrusel"]["ficha_ok"] is False
    d = car.ok("comprobar")
    assert d["estado_carrusel"]["avisos_ficha"] == avisos


def test_guardar_ficha_confirma_las_cifras_que_escribe_la_persona(car):
    car.ok("bajar", enlace="https://www.instagram.com/p/PRUEBA/")
    d = car.ok("ficha_ia")
    ficha = d["estado_carrusel"]["ficha"]
    assert d["estado_carrusel"]["avisos_ficha"] == []
    ficha["slides"][1]["debajo"] = "Lo usan 345 personas cada semana."
    d = car.ok("guardar_ficha", ficha=ficha)
    assert d["estado_carrusel"]["avisos_ficha"] == [], d["estado_carrusel"]["avisos_ficha"]
    assert "345" in d["estado_carrusel"]["ficha"]["cabecera"]["cifras_confirmadas"]


def test_guardar_ficha_no_deja_cambiar_la_ruta_del_original(car):
    d = car.ok("guion", guion=GUION, titulo="Tres pasos")
    ficha = d["estado_carrusel"]["ficha"]
    ficha["cabecera"]["viral"] = "/etc"
    d = car.ok("guardar_ficha", ficha=ficha)
    assert d["estado_carrusel"]["ficha"]["cabecera"]["viral"] == "ninguno"


# --- copiar de Instagram (simulado) -----------------------------------------------------

def test_bajar_simulado_deja_los_originales_y_ficha_ia_la_ficha(car):
    d = car.ok("bajar", enlace="https://www.instagram.com/p/PRUEBA/")
    # la respuesta guardada de ScrapeCreators que casa con la de Claude (la misma pareja que usa correr.sh)
    assert d["estado_carrusel"]["originales"] == [1, 2, 3, 4, 5, 6]
    assert (car.perfil / "virales" / NOMBRE / "slide_06.jpg").is_file()
    d = car.ok("ficha_ia")
    e = d["estado_carrusel"]
    assert (car.perfil / "fichas" / f"{NOMBRE}.md").is_file()
    assert e["slides"] == 6 and e["fase"] == "ficha" and e["ficha"]["cabecera"]["cta"] == "ORO"
    assert e["avisos_ficha"] == [] and e["ficha_ok"] is True  # se puede generar sin tocar la ficha


def test_bajar_un_reel_es_no_es_carrusel(car):
    res = car.error("bajar", enlace="https://www.instagram.com/reel/PRUEBA/")
    assert res["error"]["codigo"] == "no_es_carrusel"
    assert res["datos"]["codigo_kit"] == 6 and "NO_ES_CARRUSEL" in res["datos"]["salida"]


# --- generar, elegir, corregir (Codex simulado) -------------------------------------------

def test_generar_simulado_deja_los_slides_y_fase_revision(car):
    con_herramientas()
    d = generado(car)
    e = d["estado_carrusel"]
    assert d["codigo_kit"] == 0 and e["fase"] == "revision"
    assert [i["n"] for i in e["imagenes"]] == [1, 2, 3]
    for i in e["imagenes"]:
        assert not Path(i["archivo"]).is_absolute() and i["version"] == 1
        assert (car.datos / i["archivo"]).is_file()
        assert i["archivo"] == f"carruseles/perfiles/{PERFIL}/salida/{NOMBRE}/{i['n']}.png"
    assert e["gastadas_24h"] == 3 and e["para_elegir"] == []
    # «una generación a la vez»: el candado queda cerrado al terminar
    assert (car.salida / "_estado.json.fin").is_file()


def test_generar_emite_progreso_en_json(car):
    con_herramientas()
    car.ok("guion", guion=GUION, titulo="Tres pasos")
    proc, res = car.correr("generar")
    eventos = [json.loads(l) for l in proc.stdout.splitlines() if l.strip()]
    assert eventos and all(set(e) == {"progreso", "paso"} for e in eventos)
    assert eventos[-1]["progreso"] == 1


def test_codex_rehace_imagenes_deja_fase_elegir_y_elegir_la_resuelve(car):
    con_herramientas()
    d = generado(car, entorno={"MCLIPS_CARRUSEL_SIM_CODEX": "rehizo_sin_final"})
    e = d["estado_carrusel"]
    assert d["codigo_kit"] == 4 and e["fase"] == "elegir" and e["para_elegir"] == [1, 2, 3, 4, 5]
    d = car.ok("elegir", lista=[2, 4, 5])
    e = d["estado_carrusel"]
    assert e["fase"] == "revision" and [i["n"] for i in e["imagenes"]] == [1, 2, 3] and e["para_elegir"] == []


def test_plantilla_hace_los_slides_gratis_sin_codex(car, tmp_path):
    from PIL import Image
    car.ok("guion", guion=GUION, titulo="Tres pasos")
    logo = car.datos / "marca" / "logo.png"
    logo.parent.mkdir(parents=True)
    Image.new("RGBA", (120, 60), (255, 0, 0, 255)).save(logo)
    d = car.ok("plantilla", logo=str(logo), letra="Montserrat")
    e = d["estado_carrusel"]
    assert e["fase"] == "revision" and [i["n"] for i in e["imagenes"]] == [1, 2, 3]
    assert e["gastadas_24h"] == 0
    for i in e["imagenes"]:
        with Image.open(car.datos / i["archivo"]) as im:
            assert im.size == (1080, 1350)


def test_plantilla_y_cerrar_deja_los_jpg(car):
    con_herramientas()
    car.ok("guion", guion=GUION, titulo="Tres pasos")
    car.ok("plantilla")
    e = car.ok("cerrar")["estado_carrusel"]
    assert e["fase"] == "cerrado" and [i["n"] for i in e["imagenes"]] == [1, 2, 3]


def test_corregir_un_slide_de_la_plantilla_sube_su_version(car):
    # el kit corrige sobre _sin_pie/<n>.png: la plantilla también tiene que dejarlo ahí
    con_herramientas()
    car.ok("guion", guion=GUION, titulo="Tres pasos")
    car.ok("plantilla")
    d = car.ok("corregir", n=2, cambio="sube el texto", rediseno=False)
    assert {i["n"]: i["version"] for i in d["estado_carrusel"]["imagenes"]} == {1: 1, 2: 2, 3: 1}


@pytest.mark.parametrize("opciones,codigo", [({"letra": "Comic Sans"}, "opciones_invalidas"),
                                             ({"logo": "/etc/passwd"}, "entrada_invalida")])
def test_plantilla_con_letra_o_logo_que_no_valen_es_error(car, opciones, codigo):
    car.ok("guion", guion=GUION, titulo="Tres pasos")
    res = car.error("plantilla", **opciones)
    assert res["error"]["codigo"] == codigo and "plantilla" in res["datos"]["orden"]


def test_elegir_con_numeros_que_no_valen_es_opciones_invalidas(car):
    res = car.error("elegir", lista=["1; rm", 2])
    assert res["error"]["codigo"] == "opciones_invalidas"


def test_corregir_simulado_sube_la_version_del_slide(car):
    con_herramientas()
    generado(car)
    d = car.ok("corregir", n=2, cambio="sube el texto", rediseno=False)
    versiones = {i["n"]: i["version"] for i in d["estado_carrusel"]["imagenes"]}
    assert versiones == {1: 1, 2: 2, 3: 1}


def test_corregir_un_slide_que_no_existe_es_opciones_invalidas(car):
    car.ok("guion", guion=GUION, titulo="Tres pasos")
    res = car.error("corregir", n=9, cambio="x", rediseno=False)
    assert res["error"]["codigo"] == "opciones_invalidas"


# --- descripción y cierre -----------------------------------------------------------------

def test_descripcion_simulada_pasa_las_comprobaciones_de_ficha_py(car):
    car.ok("guion", guion=GUION, titulo="Tres pasos")
    d = car.ok("descripcion")
    e = d["estado_carrusel"]
    desc = car.salida / "descripcion.txt"
    var = car.salida / "variaciones.txt"
    assert len(re.findall(r"#\w+", desc.read_text(encoding="utf-8"))) == 5
    assert e["descripcion"] == desc.read_text(encoding="utf-8").strip() and len(e["variaciones"]) == 5
    ficha = car.perfil / "fichas" / f"{NOMBRE}.md"
    env = dict(os.environ, DATOS_PERFIL=str(car.perfil))
    for args in (["comprobar_descripcion", ficha, desc], ["comprobar_variaciones", ficha, var]):
        r = subprocess.run(["python3", str(FICHA_PY), *map(str, args)], capture_output=True, text=True, env=env)
        assert r.returncode == 0, r.stdout


def test_cerrar_deja_jpg_de_1080x1350_y_fase_cerrado(car):
    con_herramientas()
    generado(car)
    d = car.ok("cerrar")
    e = d["estado_carrusel"]
    assert e["fase"] == "cerrado" and e["cerrado"] is True
    assert [i["archivo"] for i in e["imagenes"]] == [
        f"carruseles/perfiles/{PERFIL}/salida/{NOMBRE}/{n}.jpg" for n in (1, 2, 3)]
    for i in e["imagenes"]:
        r = subprocess.run(["sips", "-g", "pixelWidth", "-g", "pixelHeight", str(car.datos / i["archivo"])],
                           capture_output=True, text=True)
        assert "pixelWidth: 1080" in r.stdout and "pixelHeight: 1350" in r.stdout
    assert not list(car.salida.glob("*.png"))


# --- errores --------------------------------------------------------------------------------

def test_marca_sin_fotos_es_marca_incompleta(car):
    con_herramientas()
    car.ok("guion", guion=GUION, titulo="Tres pasos")
    res = car.error("generar", marca=marca(fotos=[], estilos=[]))
    assert res["error"]["codigo"] == "marca_incompleta"
    assert res["datos"]["estado_carrusel"]["fase"] == "ficha"  # datos también tras el error


def test_foto_de_marca_que_no_esta_subida_es_marca_incompleta(car):
    con_herramientas()
    car.ok("guion", guion=GUION, titulo="Tres pasos")
    res = car.error("generar", marca=marca(fotos=["no_subida.jpg"]))
    assert res["error"]["codigo"] == "marca_incompleta"


def test_sin_cupo_es_codex_sin_cupo(car):
    con_herramientas()
    car.ok("guion", guion=GUION, titulo="Tres pasos")
    res = car.error("generar", marca=marca(tope_imagenes_dia=2))
    assert res["error"]["codigo"] == "codex_sin_cupo" and res["datos"]["codigo_kit"] == 3


def test_limite_de_uso_es_codex_limite(car):
    con_herramientas()
    car.ok("guion", guion=GUION, titulo="Tres pasos")
    res = car.error("generar", entorno={"MCLIPS_CARRUSEL_SIM_CODEX": "limite"})
    assert res["error"]["codigo"] == "codex_limite"


def test_otra_generacion_en_curso_es_codex_ocupado(car):
    con_herramientas()
    car.ok("guion", guion=GUION, titulo="Tres pasos")
    otra = car.perfil / "salida" / "c_otro"
    otra.mkdir(parents=True)
    (otra / "_estado.json").write_text(json.dumps({"estado": "en_curso", "orden": ["generar", "c_otro"],
                                                   "inicio": "2026-12-14T10:00:00.000Z", "pid": os.getpid()}))
    res = car.error("generar")
    assert res["error"]["codigo"] == "codex_ocupado"
    assert not list(car.salida.glob("*.png"))


def test_ficha_con_fallos_no_genera(car):
    con_herramientas()
    d = car.ok("guion", guion=GUION, titulo="Tres pasos")
    ficha = d["estado_carrusel"]["ficha"]
    ficha["slides"][1] = {"idea": "una lista"}
    car.ok("guardar_ficha", ficha=ficha)
    res = car.error("generar")
    assert res["error"]["codigo"] == "ficha_con_fallos"
    assert "falta 'titular' o 'texto'" in res["error"]["detalle"]


@pytest.mark.parametrize("carrusel_id", ["../../fuera", "01JZ00000000000000000000C1/../x", "", "a b"])
def test_carrusel_id_que_sale_de_la_carpeta_es_entrada_invalida(car, carrusel_id):
    res = car.error("comprobar", carrusel_id=carrusel_id)
    assert res["error"]["codigo"] == "entrada_invalida"
    assert not (car.datos / "fuera").exists() and not (car.datos / "carruseles" / "fuera").exists()


@pytest.mark.parametrize("campo, valor", [("fotos", ["../../../secreto.jpg"]), ("estilos", ["/etc/passwd"]),
                                          ("fotos", ["a.jpg, ../b.jpg"])])
def test_foto_con_ruta_que_sale_de_la_marca_es_entrada_invalida(car, campo, valor):
    res = car.error("comprobar", marca=marca(**{campo: valor}))
    assert res["error"]["codigo"] == "entrada_invalida"


@pytest.mark.parametrize("accion", ["montar", "cta_plantilla", "zip"])
def test_orden_desconocida_es_opciones_invalidas(car, accion):
    res = car.error(accion)
    assert res["error"]["codigo"] == "opciones_invalidas"


def test_enlace_que_no_es_de_instagram_es_url_invalida(car):
    res = car.error("bajar", enlace="-o /tmp/x")
    assert res["error"]["codigo"] == "url_invalida"


# --- arreglos de la revisión independiente (14-dic) ----------------------------------------

def test_cerrar_con_ubicacion_sin_estado_ni_codigo_no_rompe(car):
    """La tabla ubicacion deja estado y codigo en null: el kit hacía '\\n'.join con None (TypeError) y el carrusel
    quedaba a medias (cmd_cerrar ya había movido _sin_pie a la papelera)."""
    con_herramientas()
    sin = {**UBICACION, "estado": None, "codigo": None}
    generado(car, ubicacion=sin)
    d = car.ok("cerrar", ubicacion=sin)
    assert d["estado_carrusel"]["fase"] == "cerrado"
    perfil = json.loads((car.perfil / "perfil.json").read_text(encoding="utf-8"))
    assert perfil["ubicacion"]["estado"] == "" and perfil["ubicacion"]["codigo"] == ""
    assert perfil["ubicacion"]["ciudad"] == "Madrid"


def test_cerrar_con_ubicacion_sin_coordenadas_no_rompe(car):
    """Las coordenadas son opcionales (ubicaciones.ts): lat/lon en null daban «--lat None» y adaptar.sh fallaba en
    float('None') después de mover _sin_pie a la papelera: el carrusel no se podía cerrar nunca. Sin coordenadas, sin GPS."""
    con_herramientas()
    sin = {**UBICACION, "lat": None, "lon": None}
    generado(car, ubicacion=sin)
    d = car.ok("cerrar", ubicacion=sin)
    assert d["estado_carrusel"]["fase"] == "cerrado"
    jpg = car.salida / "1.jpg"
    gps = subprocess.run(["exiftool", "-s", "-GPSLatitude", "-XMP:City", str(jpg)], capture_output=True, text=True).stdout
    assert "GPSLatitude" not in gps and "Madrid" in gps


def test_guion_con_el_texto_en_la_misma_linea_que_slide(car):
    d = car.ok("guion", guion="SLIDE 1: Tres errores\nSLIDE 2: El primero\nSLIDE 3 - Sígueme", titulo="x")
    e = d["estado_carrusel"]
    assert e["slides"] == 3
    assert [s["texto"] for s in e["ficha"]["slides"]] == ["Tres errores", "El primero", "Sígueme"]


def test_candado_entre_procesos_es_codex_ocupado(car):
    """Comprobar y escribir el _estado.json no era atómico: dos trabajos a la vez podían pasar los dos."""
    import fcntl
    con_herramientas()
    car.ok("guion", guion=GUION, titulo="Tres pasos")
    candado = car.datos / "carruseles" / ".codex.lock"
    with open(candado, "w") as f:
        fcntl.flock(f, fcntl.LOCK_EX | fcntl.LOCK_NB)
        res = car.error("generar")
    assert res["error"]["codigo"] == "codex_ocupado"
    assert not list(car.salida.glob("*.png"))
    generado(car)  # suelto el candado, ya se puede


# --- Codex sin generador de imágenes (prueba real del 14-dic) ---------------------------------

CODEX_SIN_GENERADOR = """#!/bin/sh
# Como el Codex de la prueba real del 14-dic: sin la herramienta image_gen, prueba los conectores y no hace ninguna imagen.
printf '%s\\n' "$@" > "$CODEX_ARGS"
cat > /dev/null
echo "Reading prompt from stdin..."
echo "OpenAI Codex v0.158.0"
echo "session id: 01a276ec-1de1-7f42-b4f5-0276f2e9fd5d"
echo "mcp: codex_apps/canva.generate-image (failed)"
echo "MCP tool call requires approval, but approval policy is never"
echo "codex"
echo "No pude generar las imágenes: la herramienta de generación no tiene autorización en este entorno."
echo "tokens used"
echo "38,906"
exit 0
"""


def test_codex_sin_generador_de_imagenes_es_codex_sin_imagenes_y_va_sin_conectores(car, tmp_path):
    con_herramientas()
    car.ok("guion", guion=GUION, titulo="Tres pasos")
    bin_ = tmp_path / "bin"
    bin_.mkdir()
    falso = bin_ / "codex"
    falso.write_text(CODEX_SIN_GENERADOR, encoding="utf-8")
    falso.chmod(0o755)
    args = tmp_path / "args.txt"
    res = car.error("generar", entorno={"MCLIPS_SIMULAR": "0", "PATH": f"{bin_}:{os.environ['PATH']}",
                                        "CODEX_ARGS": str(args)})
    assert res["error"]["codigo"] == "codex_sin_imagenes"
    assert "codex login" in res["error"]["mensaje"]
    # Los conectores de la cuenta (Canva…) no entran: piden aprobación y Codex se rinde con ellos.
    lista = args.read_text(encoding="utf-8").splitlines()
    assert "--disable" in lista and lista[lista.index("--disable") + 1] == "apps"


@pytest.mark.parametrize("cobro, marcado", [(0, True), (1, False), (None, False)])
def test_bajar_marca_el_error_de_scrapecreators_que_no_cobro(monkeypatch, cobro, marcado):
    """Con credits_charged: 0 en el cuerpo del error, la salida lleva SIN_COBRO_SCRAPECREATORS (la app deshace el gasto)."""
    import importlib.util
    import io
    import urllib.error
    spec = importlib.util.spec_from_file_location("bajar_kit", MOTORES / "carrusel" / "kit" / "motor" / "bajar.py")
    bajar = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(bajar)
    cuerpo = {"success": False, "message": "This post is age restricted"}
    if cobro is not None:
        cuerpo["credits_charged"] = cobro

    def falla(*_a, **_k):
        raise urllib.error.HTTPError("https://api", 403, "Forbidden", {}, io.BytesIO(json.dumps(cuerpo).encode()))
    monkeypatch.delenv("SC_RESPUESTA", raising=False)
    monkeypatch.setenv("SC_KEY", "x")
    monkeypatch.setattr(bajar.urllib.request, "urlopen", falla)
    with pytest.raises(SystemExit) as e:
        bajar.respuesta("https://www.instagram.com/p/X/")
    assert str(e.value).startswith("FALLO_SCRAPECREATORS:")
    assert ("SIN_COBRO_SCRAPECREATORS" in str(e.value)) is marcado
