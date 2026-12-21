"""D10 (plan integración repos 20-dic): comprobar con el filtro signature de ffmpeg (MPEG-7) que las 5 versiones
son distintas de verdad. Umbral sin calibrar: «se parecen demasiado» = signature ve el vídeo entero igual."""
from __future__ import annotations

import shutil
import subprocess

import pytest
from conftest import hace_falta

_FUENTES = ["testsrc", "testsrc2", "rgbtestsrc", "smptehdbars", "yuvtestsrc"]


def _clips(tmp_path) -> list:
    rutas = []
    for i, f in enumerate(_FUENTES, start=1):
        ruta = tmp_path / f"version_{i}.mp4"
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", f"{f}=size=270x480:rate=25", "-t", "10",
                        "-c:v", "libx264", "-pix_fmt", "yuv420p", str(ruta)], check=True)
        rutas.append(ruta)
    return rutas


def test_cinco_distintas_dan_5_de_5(tmp_path):
    hace_falta("ffmpeg")
    from versiones import ejecutar as ver  # noqa: PLC0415
    r = ver.distintas_de_verdad(_clips(tmp_path), [])
    assert r["metodo"] == "signature+dhash"
    assert (r["distintas"], r["total"], r["pares_parecidos"]) == (5, 5, [])
    assert r["umbral"] == "sin calibrar"


def test_dos_iguales_dan_4_de_5_y_dicen_que_par(tmp_path):
    hace_falta("ffmpeg")
    from versiones import ejecutar as ver  # noqa: PLC0415
    rutas = _clips(tmp_path)
    shutil.copy(rutas[0], rutas[3])
    r = ver.distintas_de_verdad(rutas, [])
    assert (r["metodo"], r["distintas"], r["pares_parecidos"]) == ("signature+dhash", 4, [[1, 4]])


def test_sin_signature_cuenta_con_las_huellas_dhash(monkeypatch):
    from versiones import ejecutar as ver  # noqa: PLC0415
    monkeypatch.setattr(ver, "hay_signature", lambda: False)
    a = (["0" * 16, "f" * 16], ["0" * 16] * 8)
    b = (["0f" * 8, "f0" * 8], ["0f" * 8] * 8)
    r = ver.distintas_de_verdad(["v1", "v2", "v3"], [a, b, a])
    assert r["metodo"] == "dhash"
    assert (r["distintas"], r["total"], r["pares_parecidos"]) == (2, 3, [[1, 3]])


def test_suma_los_pares_de_signature_y_los_de_dhash(monkeypatch):
    from versiones import ejecutar as ver  # noqa: PLC0415
    monkeypatch.setattr(ver, "hay_signature", lambda: True)
    monkeypatch.setattr(ver, "pares_signature", lambda videos: [[1, 2]])
    a = (["0" * 16, "f" * 16], ["0" * 16] * 8)
    b = (["0f" * 8, "f0" * 8], ["0f" * 8] * 8)
    c = (["3c" * 8, "c3" * 8], ["3c" * 8] * 8)
    r = ver.distintas_de_verdad(["v1", "v2", "v3", "v4"], [a, b, c, a])
    assert (r["distintas"], r["pares_parecidos"]) == (2, [[1, 2], [1, 4]])


def test_si_signature_no_compara_nada_queda_solo_dhash(monkeypatch):
    from versiones import ejecutar as ver  # noqa: PLC0415
    monkeypatch.setattr(ver, "hay_signature", lambda: True)
    monkeypatch.setattr(ver, "pares_signature", lambda videos: None)
    a = (["0" * 16, "f" * 16], ["0" * 16] * 8)
    assert ver.distintas_de_verdad(["v1", "v2"], [a, a])["metodo"] == "dhash"


def test_grupos_cuenta_los_parecidos_en_cadena_como_uno():
    from versiones import ejecutar as ver  # noqa: PLC0415
    assert ver.cuantas_distintas(5, [[1, 2], [2, 3]]) == 3
    assert ver.cuantas_distintas(5, []) == 5


@pytest.mark.parametrize("fallo", [lambda: ver_error(), lambda: ValueError("carpeta")])
def test_si_signature_falla_no_tumba_el_trabajo_y_queda_dhash(monkeypatch, fallo):
    from versiones import ejecutar as ver  # noqa: PLC0415
    monkeypatch.setattr(ver, "hay_signature", lambda: True)

    def lanza(videos):
        raise fallo()
    monkeypatch.setattr(ver, "pares_signature", lanza)
    a = (["0" * 16, "f" * 16], ["0" * 16] * 8)
    r = ver.distintas_de_verdad(["v1", "v2"], [a, a])
    assert (r["metodo"], r["distintas"], r["pares_parecidos"]) == ("dhash", 1, [[1, 2]])


def ver_error():
    from comun import motor  # noqa: PLC0415
    return motor.ErrorMotor("signature_fallida", "No se pudo comparar las versiones.", "ffmpeg salió con 1")


def test_hay_signature_pasa_por_motor_correr_y_se_guarda(monkeypatch):
    from versiones import ejecutar as ver  # noqa: PLC0415
    llamadas = []

    def correr(args, codigo, mensaje, **kw):
        llamadas.append(args)
        return subprocess.CompletedProcess(args, 0, " .. signature         VV->V      Calculate the MPEG-7 signature\n", "")
    monkeypatch.setattr(ver.motor, "correr", correr)
    ver.hay_signature.cache_clear()
    try:
        assert ver.hay_signature() and ver.hay_signature()
        assert len(llamadas) == 1 and llamadas[0][0] == "ffmpeg"
    finally:
        ver.hay_signature.cache_clear()
