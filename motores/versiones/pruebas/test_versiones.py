"""Motor versiones: 5 variantes del mismo clip, cada una con huella dHash distinta."""
from __future__ import annotations

import itertools
import json
import subprocess
from pathlib import Path

import jsonschema
import pytest

from comun import huella
from conftest import ejecutar_motor, esquema, hace_falta, preparar_trabajo


@pytest.fixture(scope="module")
def clip_vertical(tmp_path_factory):
    hace_falta("ffmpeg")
    ruta = tmp_path_factory.mktemp("v") / "clip.mp4"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "mandelbrot=size=540x960:rate=30",
                    "-f", "lavfi", "-i", "sine=frequency=440:duration=14", "-t", "14", "-c:v", "libx264", "-pix_fmt", "yuv420p",
                    "-c:a", "aac", "-metadata", "title=secreto", str(ruta)], check=True)
    return ruta


@pytest.fixture(scope="module")
def titulo_png(tmp_path_factory):
    """Título ya dibujado (PNG con transparencia): una caja blanca de 400x80."""
    hace_falta("ffmpeg")
    ruta = tmp_path_factory.mktemp("t") / "titulo.png"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "color=c=white:size=400x80",
                    "-frames:v", "1", "-pix_fmt", "rgba", str(ruta)], check=True)
    return ruta


@pytest.fixture(scope="module")
def resultado(tmp_path_factory, clip_vertical, titulo_png):
    """Una sola ejecución del motor (5 renders) para todas las pruebas que solo leen su salida."""
    hace_falta("ffmpeg", "ffprobe")
    entrada = preparar_trabajo(tmp_path_factory.mktemp("resultado"), "versiones", {"video": clip_vertical, "titulo": titulo_png}, {})
    proc, res = ejecutar_motor("versiones", entrada)
    return entrada.parent, proc, res


def gris(video: Path, segundo: float, ancho: int = 54, alto: int = 96) -> list[list[int]]:
    crudo = subprocess.run(["ffmpeg", "-v", "error", "-ss", str(segundo), "-i", str(video), "-frames:v", "1",
                            "-vf", f"scale={ancho}:{alto},format=gray", "-f", "rawvideo", "-"],
                           capture_output=True, check=True).stdout
    return [list(crudo[f * ancho:(f + 1) * ancho]) for f in range(alto)]


def media(filas) -> float:
    valores = [v for f in filas for v in f]
    return sum(valores) / len(valores)


def por_formato(carpeta, res) -> dict:
    return {v["formato"]: carpeta / v["archivo"] for v in res["datos"]["versiones"]}


def test_las_cinco_versiones_son_la_base_y_los_cuatro_formatos(resultado):
    _, proc, res = resultado
    assert proc.returncode == 0, proc.stderr
    assert [v["formato"] for v in res["datos"]["versiones"]] == [
        "base", "vertical_completo", "franjas_titulo", "titulo_subrayado", "titulo_desaparece"]


def test_franjas_titulo_tiene_franjas_negras_y_el_titulo_arriba(resultado):
    carpeta, _, res = resultado
    cuadro = gris(por_formato(carpeta, res)["franjas_titulo"], 5)
    assert media(cuadro[-8:]) < 20          # franja negra abajo
    # el título blanco en la franja de arriba (12 % del alto: filas 0-11 de 96; título de 80 px centrado en ella)
    assert media([f[8:46] for f in cuadro[3:9]]) > 200


def test_titulo_subrayado_sigue_y_titulo_desaparece_se_va(resultado):
    carpeta, _, res = resultado
    v = por_formato(carpeta, res)
    def zona(cuadro):                         # a la altura del título (14 % de arriba), solo bajo el título (x 6 %)
        return [f[4:42] for f in cuadro[15:18]]
    assert media(zona(gris(v["titulo_subrayado"], 6))) > 200
    assert media(zona(gris(v["vertical_completo"], 6))) > 200
    assert media(zona(gris(v["titulo_desaparece"], 1))) > 200
    assert media(zona(gris(v["titulo_desaparece"], 6))) < 200
    assert media(zona(gris(v["base"], 6))) < 200


def test_sin_titulo_avisa_y_crea_igual_las_cinco(crear_trabajo, clip_vertical):
    entrada = crear_trabajo("versiones", {"video": clip_vertical}, {})
    proc, res = ejecutar_motor("versiones", entrada)
    assert proc.returncode == 0 and len(res["archivos"]) == 5
    assert any("título" in a for a in res["avisos"])


def test_cinco_versiones_con_huellas_distintas(resultado):
    carpeta, proc, res = resultado
    assert proc.returncode == 0, proc.stderr
    jsonschema.validate(res, esquema("resultado.schema.json"))
    assert len(res["archivos"]) == 5 and all(a["tipo"] == "video" for a in res["archivos"])
    huellas = [huella.huella_video(carpeta / a["ruta"]) for a in res["archivos"]]
    for (i, a), (j, b) in itertools.combinations(enumerate(huellas), 2):
        assert not huella.mismo_video(a, b), f"las versiones {i + 1} y {j + 1} se parecen demasiado"
    assert [v["huella_dhash"] for v in res["datos"]["versiones"]] == huellas


def test_con_su_entrada_de_ejemplo(crear_trabajo, clip_vertical, titulo_png):
    aqui = Path(__file__).resolve().parent
    ejemplo = json.loads((aqui / "entrada.json").read_text(encoding="utf-8"))
    esperado = json.loads((aqui / "resultado.esperado.json").read_text(encoding="utf-8"))
    entrada = crear_trabajo("versiones", {"video": clip_vertical, "titulo": titulo_png}, ejemplo["opciones"])
    proc, res = ejecutar_motor("versiones", entrada)
    assert proc.returncode == 0
    assert [a["ruta"] for a in res["archivos"]] == [a["ruta"] for a in esperado["archivos"]]
    assert set(res["datos"]["versiones"][0]) == set(esperado["datos"]["versiones"][0])


def test_cada_version_cambia_encuadre_ritmo_final_y_audio(resultado):
    _, _, res = resultado
    vs = res["datos"]["versiones"]
    for campo in ("encuadre", "velocidad", "recorte_final_s", "audio"):
        assert len({json.dumps(v["cambios"][campo]) for v in vs}) == 5, campo


def test_versiones_sin_metadatos_y_con_tiempos(resultado):
    carpeta, _, res = resultado
    for a in res["archivos"]:
        etiquetas = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format_tags", "-of", "json",
                                    str(carpeta / a["ruta"])], capture_output=True, text=True).stdout
        assert "secreto" not in etiquetas
    assert res["tiempos_s"]["total"] > 0 and "version_5" in res["tiempos_s"]
    assert res["avisos"] == []


def test_clip_demasiado_corto_da_error_claro(crear_trabajo, clip_sintetico, tmp_path):
    hace_falta("ffmpeg")
    corto = tmp_path / "corto.mp4"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(clip_sintetico), "-t", "5", "-c", "copy", str(corto)], check=True)
    entrada = crear_trabajo("versiones", {"video": corto}, {})
    proc, res = ejecutar_motor("versiones", entrada)
    assert proc.returncode == 1 and res["error"]["codigo"] == "video_corto"


def test_el_final_recortado_se_aplica_aunque_la_version_vaya_mas_rapida(resultado):
    """Duración esperada = (duración - recorte final) / velocidad, también cuando la velocidad es mayor que 1."""
    carpeta, _, res = resultado
    for v in res["datos"]["versiones"]:
        c = v["cambios"]
        esperada = (res["datos"]["duracion_s"] - c["recorte_final_s"]) / c["velocidad"]
        salida = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0",
                                 str(carpeta / v["archivo"])], capture_output=True, text=True).stdout
        assert abs(float(salida) - esperada) < 0.25, f"versión {v['numero']}: {float(salida):.2f} s, esperada {esperada:.2f} s"


def test_si_una_version_se_parece_a_otra_se_rehace_con_una_receta_de_reserva():
    from versiones import ejecutar as ver  # noqa: PLC0415
    igual, distinta = ["0" * 16, "0" * 16], ["f" * 16, "0" * 16]
    probadas = []

    def crear(receta):
        probadas.append(receta)
        return distinta if receta["escala"] < ver.RECETAS[1]["escala"] else igual

    receta, h, intentos = ver.elegir_receta(ver.RECETAS[1], [igual], crear)
    assert receta["escala"] < ver.RECETAS[1]["escala"] and h == distinta and intentos == len(probadas) >= 2


def test_sin_reserva_que_sirva_se_queda_con_la_ultima_y_lo_dice():
    from versiones import ejecutar as ver  # noqa: PLC0415
    igual = ["0" * 16, "0" * 16]
    receta, h, intentos = ver.elegir_receta(ver.RECETAS[1], [igual], lambda r: igual)
    assert intentos == 1 + len(ver.RESERVAS) and h == igual


@pytest.fixture(scope="module")
def clip_girado(tmp_path_factory):
    """Clip vertical como los graba un móvil: guardado en horizontal (320x180) con giro de 90° en los metadatos."""
    hace_falta("ffmpeg")
    carpeta = tmp_path_factory.mktemp("g")
    plano = carpeta / "plano.mp4"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "mandelbrot=size=320x180:rate=30",
                    "-f", "lavfi", "-i", "sine=frequency=440:duration=12", "-t", "12", "-c:v", "libx264",
                    "-pix_fmt", "yuv420p", "-c:a", "aac", str(plano)], check=True)
    girado = carpeta / "girado.mp4"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-display_rotation:v:0", "90", "-i", str(plano), "-c", "copy",
                    str(girado)], check=True)
    return girado


def test_el_tamano_de_un_video_girado_es_el_que_se_ve(clip_girado):
    from versiones import ejecutar as ver  # noqa: PLC0415
    hace_falta("ffprobe")
    assert ver.tamano(clip_girado) == (180, 320)


def test_el_tamano_con_dos_pistas_de_video_es_el_de_la_primera(tmp_path):
    from versiones import ejecutar as ver  # noqa: PLC0415
    hace_falta("ffmpeg", "ffprobe")
    doble = tmp_path / "doble.mp4"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "testsrc=size=180x320:rate=30:duration=1",
                    "-f", "lavfi", "-i", "testsrc=size=64x64:rate=30:duration=1", "-map", "0", "-map", "1",
                    "-c:v", "libx264", "-pix_fmt", "yuv420p", str(doble)], check=True)
    assert ver.tamano(doble) == (180, 320)


def test_un_clip_vertical_girado_da_versiones_verticales(crear_trabajo, clip_girado):
    hace_falta("ffmpeg", "ffprobe")
    entrada = crear_trabajo("versiones", {"video": clip_girado}, {})
    proc, res = ejecutar_motor("versiones", entrada)
    assert proc.returncode == 0, res
    medida = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height",
                             "-of", "csv=p=0", str(entrada.parent / res["archivos"][0]["ruta"])],
                            capture_output=True, text=True).stdout.strip()
    assert medida.split(",")[:2] == ["180", "320"]


def test_el_video_de_entrada_se_mira_con_ffprobe_una_sola_vez(crear_trabajo, clip_vertical, titulo_png, tmp_path):
    """Duración, tamaño (con giro) y si hay audio salen de una sola llamada a ffprobe."""
    hace_falta("ffmpeg", "ffprobe")
    import os
    import shutil
    import stat
    import sys
    real = shutil.which("ffprobe")
    bin_ = tmp_path / "bin"
    bin_.mkdir()
    anotado = tmp_path / "llamadas.txt"
    envoltorio = bin_ / "ffprobe"
    envoltorio.write_text(f"""#!{sys.executable}
import os, sys
with open({str(anotado)!r}, "a") as f:
    f.write(" ".join(sys.argv[1:]) + "\\n")
os.execv({real!r}, [{real!r}] + sys.argv[1:])
""", encoding="utf-8")
    envoltorio.chmod(envoltorio.stat().st_mode | stat.S_IEXEC)
    entrada = crear_trabajo("versiones", {"video": clip_vertical, "titulo": titulo_png}, {})
    proc, res = ejecutar_motor("versiones", entrada, {"PATH": f"{bin_}{os.pathsep}{os.environ['PATH']}"})
    assert proc.returncode == 0, res
    sobre_la_entrada = [l for l in anotado.read_text(encoding="utf-8").splitlines() if "entrada/clip.mp4" in l]
    assert len(sobre_la_entrada) == 1, sobre_la_entrada
    assert res["datos"]["duracion_s"] == pytest.approx(14, abs=0.1)


def test_ninguna_version_recorta_ni_da_la_vuelta_al_cuadro():
    """R3-11: las versiones hacían zoom de hasta 1,65 hacia un borde y, de reserva, espejo. Con los subtítulos y el
    cierre ya incrustados en el reel, cortaban a la persona y los textos (y el espejo los dejaba al revés). Ahora el
    cuadro entero cabe siempre: solo se encoge (escala <= 1), sin recortar ni voltear."""
    from versiones import ejecutar as ver  # noqa: PLC0415
    for formato, receta in zip(ver.FORMATOS, ver.RECETAS):
        for extra in [{}] + ver.RESERVAS:
            r = ver.aplicar_reserva(receta, extra)
            for titulo in (None, (800, 120)):
                f = ver.filtro(formato, r, 1080, 1920, titulo)
                assert "crop" not in f and "hflip" not in f, (formato, extra, f)
            assert 0.6 <= r["escala"] <= 1.0, (formato, extra, r)
