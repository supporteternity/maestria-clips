"""Revisión 21-dic (EV-1): si el clip es la salida de una edición, ya lleva su gancho quemado (la caja de reelkit) en los
primeros `opciones.gancho_hasta_s` segundos del reel. El título de cada versión no se pinta encima: sale solo cuando ese
trozo (que el orden de los tramos puede mover) no está en pantalla, y la base no pinta nada."""
from __future__ import annotations

import pytest

from comun import motor


def ver():
    from versiones import ejecutar  # noqa: PLC0415
    return ejecutar


R = {"velocidad": 1.0, "escala": 1.0}


def test_sin_gancho_quemado_el_filtro_es_el_de_siempre():
    v = ver()
    for formato in v.FORMATOS:
        assert v.filtro(formato, R, 1080, 1920, (800, 120), tapado=None) == v.filtro(formato, R, 1080, 1920, (800, 120))
        assert "not(between" not in v.filtro(formato, R, 1080, 1920, (800, 120))


def test_ventanas_del_gancho_siguen_al_tramo_que_lo_lleva_y_la_velocidad():
    v = ver()
    tramos = [[0, 2], [2, 5], [5, 9], [9, 12]]
    assert v.ventanas_del_gancho(tramos, [0, 1, 2, 3], 12, 3.0, 1.0)[0] == (0.0, 3.0)  # seguidos: una sola
    # el tramo 1 va primero: el gancho (0–3 del original) sale en 0–1 (lo que queda de él en [2, 3]) y en 3–5
    assert v.ventanas_del_gancho(tramos, [1, 0, 2, 3], 12, 3.0, 1.0) == [(0.0, 1.0), (3.0, 5.0), (11.6, 12.0)]
    assert v.ventanas_del_gancho([[0, 6], [6, 9], [9, 12]], [0, 1, 2], 12, 3.0, 1.5) == [(0.0, 2.0), (7.733, 8.0)]


@pytest.mark.parametrize("formato", ["vertical_completo", "franjas_titulo", "titulo_subrayado"])
def test_el_titulo_fijo_no_sale_mientras_se_ve_el_gancho_quemado(formato):
    f = ver().filtro(formato, R, 1080, 1920, (800, 120), tapado=[(0.0, 2.5)])
    assert f.count("enable='not(between(t,0.000,2.500))'") == (2 if formato == "titulo_subrayado" else 1), f


def test_titulo_desaparece_empieza_cuando_acaba_el_gancho_quemado():
    f = ver().filtro("titulo_desaparece", R, 1080, 1920, (800, 120), tapado=[(0.0, 2.5)])
    assert "fade=t=out:st=5.1:" in f and "enable='between(t,2.500,5.500)*not(between(t,0.000,2.500))'" in f, f


def test_la_base_no_pinta_nada_encima_si_hay_gancho_quemado():
    v = ver()
    assert v.forma_de("base", ["g"] * 5, None) == "titulo_desaparece"
    assert v.forma_de("base", ["g"] * 5, 2.5) == "base"
    assert v.forma_de("base", None, 2.5) == "base"
    assert v.forma_de("vertical_completo", ["g"] * 5, 2.5) == "vertical_completo"


def test_gancho_hasta_s_de_opciones():
    v = ver()
    assert v.gancho_hasta_de_opciones({}) is None
    assert v.gancho_hasta_de_opciones({"gancho_hasta_s": 2.4}) == 2.4
    for malo in (0, -1, 31, True, "3", None):
        with pytest.raises(motor.ErrorMotor):
            v.gancho_hasta_de_opciones({"gancho_hasta_s": malo})


def test_ventanas_del_gancho_tapan_tambien_el_bucle_del_final():
    # el cierre en bucle de reelkit vuelve a sacar el gancho en los últimos 0,4 s del clip (build.py, t_loop)
    v = ver()
    tramos = [[0, 2], [2, 5], [5, 9], [9, 12]]
    assert v.ventanas_del_gancho(tramos, [0, 1, 2, 3], 12, 3.0, 1.0) == [(0.0, 3.0), (11.6, 12.0)]
    assert v.ventanas_del_gancho(tramos, [0, 1, 2, 3], 11.8, 3.0, 1.0) == [(0.0, 3.0), (11.6, 11.8)]  # r09
    assert v.ventanas_del_gancho(tramos, [3, 0, 1, 2], 12, 3.0, 1.0) == [(2.6, 6.0)]  # el final va justo antes
    assert v.ventanas_del_gancho(tramos, [0, 1, 2, 3], 11.4, 3.0, 1.0) == [(0.0, 3.0)]  # recortado: no se ve


def test_cierre_desde_s_de_opciones():
    # EV-3: dónde empieza el cierre quemado de la edición (la píldora «Comenta: … DM»), en el reloj del clip
    v = ver()
    assert v.cierre_desde_de_opciones({}) is None
    assert v.cierre_desde_de_opciones({"cierre_desde_s": 18.5}) == 18.5
    for malo in (0, -1, True, "3", None):
        with pytest.raises(motor.ErrorMotor):
            v.cierre_desde_de_opciones({"cierre_desde_s": malo})


def test_ventanas_del_gancho_tapan_tambien_el_cierre_quemado():
    # EV-3: el título tampoco se pinta encima de la píldora del cierre; sigue al tramo del cierre (siempre el último)
    v = ver()
    tramos = [[0, 2], [2, 5], [5, 9], [9, 12]]
    assert v.ventanas_del_gancho(tramos, [0, 1, 2, 3], 12, 3.0, 1.0, 10.0) == [(0.0, 3.0), (10.0, 12.0)]
    assert v.ventanas_del_gancho(tramos, [1, 0, 2, 3], 12, 3.0, 2.0, 10.0) == [(0.0, 0.5), (1.5, 2.5), (5.0, 6.0)]
    # un cierre que empieza después del bucle no cambia nada
    assert v.ventanas_del_gancho(tramos, [0, 1, 2, 3], 12, 3.0, 1.0, 11.9) == [(0.0, 3.0), (11.6, 12.0)]


def test_con_gancho_quemado_no_se_recorta_el_final(crear_trabajo, tmp_path, monkeypatch):
    # EV-3: las recetas que recortan el final se comerían el gancho en bucle de reelkit (los últimos 0,4 s): con un clip
    # editado, ninguna versión recorta, dura lo del clip a su velocidad y el título no tapa el cierre quemado (trabajo()
    # pasa cierre_desde_s a ventanas_del_gancho en cada versión). Se corre en el proceso para espiar la llamada.
    import io  # noqa: PLC0415
    import json  # noqa: PLC0415
    import subprocess  # noqa: PLC0415
    from conftest import hace_falta  # noqa: PLC0415
    hace_falta("ffmpeg", "ffprobe")
    v = ver()
    llamadas = []
    original = v.ventanas_del_gancho

    def espia(*args, **kwargs):
        llamadas.append((args, kwargs))
        return original(*args, **kwargs)
    monkeypatch.setattr(v, "ventanas_del_gancho", espia)
    clip = tmp_path / "clip.mp4"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "mandelbrot=size=270x480:rate=30",
                    "-f", "lavfi", "-i", "sine=frequency=440:duration=12", "-t", "12", "-c:v", "libx264",
                    "-pix_fmt", "yuv420p", "-c:a", "aac", str(clip)], check=True)
    entrada = crear_trabajo("versiones", {"video": clip}, {"gancho_hasta_s": 2.5, "cierre_desde_s": 9.5,
                                                           "tramos": [[0, 3], [3, 6], [6, 9], [9, 12]]})
    codigo = motor.ejecutar("versiones", v.trabajo, ["--entrada", str(entrada)], flujo=io.StringIO())
    res = json.loads((entrada.parent / "resultado.json").read_text(encoding="utf-8"))
    assert codigo == 0, res
    assert len(llamadas) == 5  # una por versión
    assert all((a[5] if len(a) > 5 else k.get("cierre_desde")) == 9.5 for a, k in llamadas), llamadas
    for ver_ in res["datos"]["versiones"]:
        c = ver_["cambios"]
        assert c["recorte_final_s"] == 0, ver_
        salida = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0",
                                 str(entrada.parent / ver_["archivo"])], capture_output=True, text=True).stdout
        assert abs(float(salida) - 12 / c["velocidad"]) < 0.3, ver_["numero"]
    assert len({v_["cambios"]["receta"] for v_ in res["datos"]["versiones"]}) == 5
