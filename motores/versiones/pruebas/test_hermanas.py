"""Diseño 2026-12-18 §1: versiones distintas también entre estilos.

`opciones.hermanas` son las versiones ya hechas del mismo clip original con otros estilos. Con ellas, cada versión toma
una receta del catálogo, un orden de tramos y un gancho que las hermanas no hayan usado, y se compara también con ellas
(con las dos huellas, o solo con la de 2 fotogramas si la hermana no trae la amplia). Sin hermanas, todo como antes.
"""
from __future__ import annotations

import itertools
import subprocess
import sys

import pytest

from comun import motor
from conftest import ejecutar_motor, hace_falta
from test_titulo import FALSO

H2 = ["0" * 16, "0" * 16]
H8 = ["0" * 16] * 8


def ver():
    from versiones import ejecutar  # noqa: PLC0415
    return ejecutar


def hermana(**k):
    return {"huella_dhash": H2, "huella_amplia": None, "receta": None, "orden": None, "gancho": None, **k}


# --- catálogo de recetas ---------------------------------------------------------------------------------------------

def test_el_catalogo_tiene_al_menos_20_recetas_con_id_unico_y_dentro_de_los_limites():
    v = ver()
    assert len(v.CATALOGO) >= 20
    assert len({r["id"] for r in v.CATALOGO}) == len(v.CATALOGO)
    for r in v.CATALOGO:
        assert 0.74 <= r["escala"] <= 1.0, r
        assert r["posicion"] in ("arriba", "centro", "abajo"), r
        assert 0.96 <= r["velocidad"] <= 1.12, r
        assert 0.96 <= r["tono"] <= 1.04, r
        assert 0 <= r["recorte_final_s"] <= 1.6, r
        assert isinstance(r["color"], str) and isinstance(r["audio"], str), r


def test_las_5_recetas_de_siempre_son_las_5_primeras_del_catalogo():
    v = ver()
    assert v.RECETAS == v.CATALOGO[:5]
    assert [(r["escala"], r["posicion"], r["velocidad"], r["recorte_final_s"], r["tono"]) for r in v.RECETAS] == [
        (1.00, "centro", 1.00, 0.0, 1.0), (0.90, "arriba", 1.04, 0.4, 1.03), (0.76, "centro", 1.08, 0.8, 0.97),
        (0.84, "arriba", 0.96, 1.2, 1.04), (0.88, "abajo", 1.12, 1.6, 0.96)]


DIFERENCIA_MINIMA_DE_TONO = 0.03


def test_d1_mismo_filtro_de_audio_tono_separado_y_cada_tanda_de_5_con_tonos_distintos():
    """D1/V3: dos recetas con el mismo filtro de audio se separan en tono 0,03 o más (y el par filtro+tono no se repite);
    las 5 recetas de cada tanda que reparte el catálogo (r01–r05, r06–r10…) llevan tonos distintos."""
    v = ver()
    for a, b in itertools.combinations(v.CATALOGO, 2):
        if a["audio"] == b["audio"]:
            assert round(abs(a["tono"] - b["tono"]), 3) >= DIFERENCIA_MINIMA_DE_TONO, (a["id"], b["id"])
    for i in range(0, len(v.CATALOGO), 5):
        assert len({r["tono"] for r in v.CATALOGO[i:i + 5]}) == 5, i


def test_ninguna_receta_del_catalogo_recorta_ni_voltea():
    v = ver()
    for formato, receta in itertools.product(v.FORMATOS, v.CATALOGO):
        for extra in [{}] + v.RESERVAS:
            f = v.filtro(formato, v.aplicar_reserva(receta, extra), 1080, 1920, (800, 120))
            assert "crop" not in f and "hflip" not in f


def test_la_reserva_encoge_tambien_la_banda_de_franjas_titulo():
    """V5: «franjas_titulo» no usa la escala; la reserva encoge la banda (0,76 -> 0,70 y 0,64 del alto)."""
    v = ver()
    r = v.CATALOGO[0]
    assert "scale=-2:1458" in v.filtro("franjas_titulo", r, 1080, 1920, (800, 120))
    assert "scale=-2:1344" in v.filtro("franjas_titulo", v.aplicar_reserva(r, v.RESERVAS[0]), 1080, 1920, (800, 120))
    assert "scale=-2:1228" in v.filtro("franjas_titulo", v.aplicar_reserva(r, v.RESERVAS[1]), 1080, 1920, (800, 120))


# --- validación ------------------------------------------------------------------------------------------------------

def test_sin_hermanas_lista_vacia():
    assert ver().hermanas_de_opciones({}) == []


@pytest.mark.parametrize("dadas", [
    "no",
    [{"huella_dhash": ["0" * 16]}],                                      # 1 parte
    [hermana(huella_dhash=["xyz" * 5 + "z", "0" * 16])],                 # no es hex
    [hermana(huella_amplia=["0" * 16] * 3)],                             # amplia que no es de 8
    [hermana(receta=5)],
    [hermana(orden=["a"])],
    [hermana(gancho=7)],
    [hermana(numero=0)],
    [hermana(numero=6)],
    [hermana(numero=True)],
    [hermana()] * 41,                                                    # más de 40
    ["no es un objeto"],
])
def test_hermanas_invalidas_dan_opciones_invalidas(dadas):
    with pytest.raises(motor.ErrorMotor) as e:
        ver().hermanas_de_opciones({"hermanas": dadas})
    assert e.value.codigo == "opciones_invalidas"


def test_hermanas_validas_salen_tal_cual():
    dadas = [hermana(huella_amplia=H8, receta="r02", orden=[1, 0, 2], gancho="Hola", numero=3)]
    assert ver().hermanas_de_opciones({"hermanas": dadas}) == dadas


# --- comparación -----------------------------------------------------------------------------------------------------

def test_una_hermana_sin_huella_amplia_se_compara_solo_con_la_de_2_fotogramas():
    v = ver()
    lejos = ["f" * 16] * 8
    assert v.huellas_dobles_iguales((H2, lejos), (H2, None)) is True
    assert v.huellas_dobles_iguales((["f" * 16] * 2, H8), (H2, None)) is False


# --- reparto ---------------------------------------------------------------------------------------------------------

def repartir(v, hermanas):
    """Lo que hace el motor si cada versión se queda con la primera receta que prueba."""
    tomadas = []
    for i in range(5):
        tomadas.append(v.recetas_de_version(i, hermanas, tomadas)[0]["id"])
    return tomadas


def test_sin_hermanas_cada_version_lleva_su_receta_de_siempre():
    v = ver()
    assert [v.recetas_de_version(i, [], []) for i in range(5)] == [[r] for r in v.RECETAS]


def test_con_hermanas_cada_version_toma_la_primera_receta_libre_y_la_base_tambien():
    v = ver()
    usadas = [hermana(receta=r["id"]) for r in v.CATALOGO[:5]]
    assert repartir(v, usadas) == [r["id"] for r in v.CATALOGO[5:10]]
    # cada versión tiene otras recetas libres con las que probar si la primera se parece a una previa
    probar = v.recetas_de_version(0, usadas, [])
    assert len(probar) >= 2 and not any(r["id"] in {h["receta"] for h in usadas} for r in probar)
    # una receta ya tomada en la tanda (la primera o una alternativa) no se repite
    assert v.recetas_de_version(1, usadas, ["r07"])[0]["id"] == "r06"


def test_mientras_quede_alguna_libre_no_se_prueba_una_usada():
    """D1: con 23 recetas usadas por otros estilos, la versión prueba solo las 2 libres (y luego las reservas): una receta
    usada sonaría igual que la hermana que la usó."""
    v = ver()
    usadas = [hermana(receta=r["id"]) for r in v.CATALOGO[:23]]
    assert [r["id"] for r in v.recetas_de_version(0, usadas, [])] == ["r24", "r25"]
    assert [r["id"] for r in v.recetas_de_version(1, usadas, ["r24"])] == ["r25"]


def test_con_todas_las_recetas_usadas_se_reparten_las_menos_usadas():
    v = ver()
    usadas = [hermana(receta=r["id"]) for r in v.CATALOGO] + [hermana(receta=v.CATALOGO[0]["id"])]
    elegidas = repartir(v, usadas)
    assert v.CATALOGO[0]["id"] not in elegidas and len(set(elegidas)) == 5


def test_elegir_receta_prueba_las_otras_recetas_libres_antes_que_las_reservas():
    v = ver()
    igual, distinta = H2, ["f" * 16, "0" * 16]
    probadas = []

    def crear(r):
        probadas.append(r["id"])
        return distinta if r["id"] == v.CATALOGO[7]["id"] else igual

    r, h, intentos = v.elegir_receta(v.CATALOGO[6], [igual], crear, alternativas=[v.CATALOGO[7]])
    assert r["id"] == v.CATALOGO[7]["id"] and h == distinta and intentos == 2 and probadas == [r["id"] for r in v.CATALOGO[6:8]]


def test_sin_hermanas_los_ordenes_son_los_de_siempre():
    v = ver()
    for n in range(3, 9):
        assert v.ordenes_con_cierre(n, [], 0) == v.ordenes_con_cierre(n)


def test_con_hermanas_los_ordenes_son_los_primeros_que_no_usaron():
    v = ver()
    usados = v.ordenes_con_cierre(5)  # 4! = 24 órdenes con el cierre fijo
    nuevos = v.ordenes_con_cierre(5, usados, 1)
    assert len({tuple(o) for o in nuevos}) == 5 and not any(o in usados for o in nuevos)
    assert all(o[-1] == 4 for o in nuevos)


def test_con_todos_los_ordenes_usados_se_reparten_por_turnos():
    v = ver()
    todos = v.ordenes_con_cierre(4)  # 3! = 6 órdenes, 5 por tanda
    libre = [list(p) + [3] for p in itertools.permutations(range(3)) if list(p) + [3] not in todos]
    nuevos = v.ordenes_con_cierre(4, todos, 1)
    assert nuevos[0] == libre[0]
    assert nuevos != todos and len({tuple(o) for o in nuevos}) == 5


def test_v2_con_4_tramos_5_estilos_no_repiten_orden_en_el_mismo_puesto():
    """V2 (revisión 18-dic): con 4 tramos hay 6 órdenes y 5 puestos; un orden que ya usó otro estilo no vuelve a su puesto."""
    v = ver()
    hermanas = []
    for estilo in range(5):
        puestos = {}
        for h in hermanas:
            puestos.setdefault(tuple(h["orden"]), set()).add(h["numero"] - 1)
        ordenes = v.ordenes_con_cierre(4, [h["orden"] for h in hermanas], len(hermanas) // 5, puestos)
        assert len({tuple(o) for o in ordenes}) == 5, estilo
        for i, o in enumerate(ordenes):
            assert i not in puestos.get(tuple(o), set()), (estilo, i, o)
        hermanas += [hermana(orden=o, numero=i + 1) for i, o in enumerate(ordenes)]


def test_d11_solo_cuentan_los_ordenes_con_el_mismo_numero_de_tramos():
    """D11: los tramos salen de cada reel; un orden de una hermana con otro número de tramos no cuenta como usado."""
    v = ver()
    assert v.ordenes_con_cierre(4, [[0, 1, 2, 3, 4], [1, 0, 2, 3, 4]], 1) == v.ordenes_con_cierre(4)


def test_v4_los_ganchos_se_comparan_sin_el_corte_ni_las_mayusculas():
    """V4: Classic acorta el título con «…»; Maestria lo deja entero. Es la misma plantilla: cuenta como usada."""
    v = ver()
    t = "Las tres claves para vender más en Instagram"
    maestria, classic = v.ganchos_de_titulo(t, "es", "maestria"), v.ganchos_de_titulo(t, "es", "classic")
    assert classic != maestria
    for a, b in zip(classic, maestria):
        assert v.mismo_gancho(a, b), (a, b)
    assert not v.mismo_gancho(classic[1], maestria[2])
    hermanas = [hermana(gancho=g, numero=i + 1) for i, g in enumerate(maestria)]
    elegidos = v.ganchos_libres(classic, hermanas, 1)
    assert sorted(elegidos) == sorted(classic)
    for i, g in enumerate(elegidos):
        assert not v.mismo_gancho(g, maestria[i]), (i, g)


def test_los_ganchos_que_no_usaron_las_hermanas_van_primero_y_los_usados_por_turnos():
    v = ver()
    g = ["A", "B", "C", "D", "E"]
    assert v.por_turnos(g, set(), 5, 0) == g
    assert v.por_turnos(g, {"A", "B"}, 5, 0) == ["C", "D", "E", "B", "A"]
    assert v.por_turnos(g, set(g), 5, 1) == ["B", "C", "D", "E", "A"]


# --- avisos ----------------------------------------------------------------------------------------------------------

def test_aviso_si_una_version_se_parece_a_una_de_otro_estilo():
    v = ver()
    versiones = [{"numero": 1, "huella_dhash": H2, "huella_amplia": H8},
                 {"numero": 2, "huella_dhash": ["f" * 16] * 2, "huella_amplia": ["f" * 16] * 8}]
    avisos = v.avisos_de_hermanas(versiones, [hermana(), hermana(huella_amplia=H8)])
    assert len(avisos) == 1 and "versión 1 se parece a una de otro estilo" in avisos[0]
    assert v.avisos_de_hermanas(versiones, []) == []


# --- de punta a punta ------------------------------------------------------------------------------------------------

@pytest.fixture(scope="module")
def clip(tmp_path_factory):
    hace_falta("ffmpeg")
    ruta = tmp_path_factory.mktemp("h") / "clip.mp4"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "mandelbrot=size=540x960:rate=30",
                    "-f", "lavfi", "-i", "sine=frequency=440:duration=14", "-t", "14", "-c:v", "libx264",
                    "-pix_fmt", "yuv420p", "-c:a", "aac", str(ruta)], check=True)
    return ruta


def test_motor_con_hermanas_usa_otras_recetas_otros_ordenes_y_lo_dice_en_cambios(crear_trabajo, clip, tmp_path):
    hace_falta("ffmpeg", "ffprobe")
    falso = tmp_path / "hf_falso.py"
    falso.write_text(FALSO.format(python=sys.executable), encoding="utf-8")
    falso.chmod(0o755)
    entorno = {"MCLIPS_HYPERFRAMES": str(falso)}
    opciones = {"titulo_texto": "Las tres claves para vender más"}
    entrada = crear_trabajo("versiones", {"video": clip}, opciones)
    proc, res = ejecutar_motor("versiones", entrada, entorno)
    assert proc.returncode == 0, (proc.stderr, res)
    primeras = res["datos"]["versiones"]
    v = ver()
    assert [p["cambios"]["receta"] for p in primeras] == [r["id"] for r in v.RECETAS]
    (entrada.parent / "salida").rename(tmp_path / "salida_1")

    hermanas = [{"huella_dhash": p["huella_dhash"], "huella_amplia": p["huella_amplia"], "receta": p["cambios"]["receta"],
                 "orden": p["cambios"]["orden_tramos"], "gancho": p["gancho"], "numero": p["numero"]} for p in primeras]
    entrada = crear_trabajo("versiones", {"video": clip}, {**opciones, "hermanas": hermanas})
    proc, res = ejecutar_motor("versiones", entrada, entorno)
    assert proc.returncode == 0, (proc.stderr, res)
    segundas = res["datos"]["versiones"]
    usadas = {h["receta"] for h in hermanas}
    assert all(s["cambios"]["receta"] not in usadas for s in segundas)
    assert len({s["cambios"]["receta"] for s in segundas}) == 5
    assert segundas[0]["cambios"]["tono"] != 1.0  # la base también cambia si tiene hermanas
    # V5: ni el orden de tramos ni el gancho vuelven al puesto que tenían en la otra tanda
    for s, p in zip(segundas, primeras):
        assert s["cambios"]["orden_tramos"] != p["cambios"]["orden_tramos"], s["numero"]
        assert s["gancho"] and not v.mismo_gancho(s["gancho"], p["gancho"]), s["numero"]
    for a, b in itertools.product(segundas, primeras):
        assert not v.huellas_dobles_iguales((a["huella_dhash"], a["huella_amplia"]), (b["huella_dhash"], b["huella_amplia"])), \
            (a["numero"], b["numero"], res["avisos"])


def test_motor_con_hermanas_invalidas_falla_con_opciones_invalidas(crear_trabajo, clip):
    hace_falta("ffmpeg", "ffprobe")
    entrada = crear_trabajo("versiones", {"video": clip}, {"hermanas": [{"huella_dhash": "no"}]})
    proc, res = ejecutar_motor("versiones", entrada)
    assert proc.returncode == 1 and res["error"]["codigo"] == "opciones_invalidas"
