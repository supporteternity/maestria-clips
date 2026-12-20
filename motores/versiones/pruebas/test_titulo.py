"""P3: el PNG del título lo dibuja HyperFrames (no Pillow). `comun/titulo.py` lo hace; `versiones` lo usa cuando recibe
`opciones.titulo_texto` y no llega ya un PNG en `entradas.titulo`.

Las pruebas rápidas sustituyen a HyperFrames por un programa falso (MCLIPS_HYPERFRAMES). La prueba `lento` usa el de verdad.
"""
from __future__ import annotations

import json
import os
import subprocess
import sys
from pathlib import Path

import pytest

from comun import motor, titulo
from conftest import ejecutar_motor, hace_falta

FALSO = '''#!{python}
import os, subprocess, sys
a = sys.argv[1:]
registro = os.environ.get("FALSO_REGISTRO")
if registro:
    open(registro, "a").write(" ".join(a) + "\\n")
if os.environ.get("FALSO_FALLA"):
    sys.stderr.write("boom de HyperFrames"); sys.exit(3)
assert a[0] == "render" and "png-sequence" in a, a
destino = a[a.index("-o") + 1]
os.makedirs(destino, exist_ok=True)
# lienzo transparente de 864x864 con un bloque blanco opaco de 300x100 en el centro
subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "color=c=white:size=300x100,format=rgba",
                "-vf", "pad=864:864:282:382:color=black@0.0", "-frames:v", "1", "-pix_fmt", "rgba",
                os.path.join(destino, "frame_000001.png")], check=True)
'''


@pytest.fixture()
def falso(tmp_path):
    ruta = tmp_path / "hf_falso.py"
    ruta.write_text(FALSO.format(python=sys.executable), encoding="utf-8")
    ruta.chmod(0o755)
    return ruta


def medida(png: Path) -> tuple[int, int]:
    proc = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v", "-show_entries", "stream=width,height",
                           "-of", "csv=p=0", str(png)], capture_output=True, text=True, check=True)
    a, b = proc.stdout.strip().split(",")[:2]
    return int(a), int(b)


def pixel(png: Path, x: int, y: int) -> tuple[int, int, int, int]:
    crudo = subprocess.run(["ffmpeg", "-v", "error", "-i", str(png), "-vf", f"crop=1:1:{x}:{y},format=rgba",
                            "-frames:v", "1", "-f", "rawvideo", "-"], capture_output=True, check=True).stdout
    return tuple(crudo[:4])  # type: ignore[return-value]


def test_el_html_escapa_el_texto():
    html = titulo.html_titulo('<script>alert(1)</script> & "uno"', 864)
    assert "<script>alert(1)" not in html
    assert "&lt;script&gt;" in html and "&amp;" in html
    assert 'width=864' in html


def test_un_texto_vacio_o_demasiado_largo_da_error():
    for malo in ("", "   \n ", "x" * (titulo.MAX_CARACTERES + 1)):
        with pytest.raises(motor.ErrorMotor) as e:
            titulo.html_titulo(malo, 864)
        assert e.value.codigo == "titulo_invalido"


def test_dibujar_recorta_el_png_al_texto(tmp_path, falso, monkeypatch):
    hace_falta("ffmpeg", "ffprobe")
    monkeypatch.setenv("MCLIPS_HYPERFRAMES", str(falso))
    destino = tmp_path / "titulo.png"
    titulo.dibujar("Tres errores", 864, tmp_path / "trabajo", destino)
    w, h = medida(destino)
    assert 300 <= w <= 300 + 2 * titulo.RELLENO + 4 and 100 <= h <= 100 + 2 * titulo.RELLENO + 4
    assert pixel(destino, 0, 0)[3] == 0                 # la esquina sigue transparente
    assert pixel(destino, w // 2, h // 2) == (255, 255, 255, 255)


def test_dibujar_no_deja_los_png_intermedios(tmp_path, falso, monkeypatch):
    """Auditoría 20-dic §6.7: la secuencia de PNG de HyperFrames (unos 15 por gancho) se quedaba en la salida."""
    hace_falta("ffmpeg", "ffprobe")
    monkeypatch.setenv("MCLIPS_HYPERFRAMES", str(falso))
    destino = tmp_path / "titulo.png"
    titulo.dibujar("Tres errores", 864, tmp_path / "trabajo", destino)
    assert destino.is_file()
    assert list((tmp_path / "trabajo").rglob("*.png")) == []


def test_hyperframes_va_sin_telemetria_ni_comprobar_versiones(tmp_path, monkeypatch):
    """Regla 2 de contracts/motores.md: un motor no abre red. HyperFrames 0.10 manda telemetría (PostHog) y busca
    versiones nuevas salvo que se le diga que no (visto en la prueba real del 12-dic)."""
    hace_falta("ffmpeg", "ffprobe")
    volcado = tmp_path / "entorno.json"
    falso = tmp_path / "hf_entorno.py"
    falso.write_text(f"#!{sys.executable}\nimport json, os, sys\n"
                     f"json.dump(dict(os.environ), open({str(volcado)!r}, 'w'))\nsys.exit(3)\n", encoding="utf-8")
    falso.chmod(0o755)
    monkeypatch.setenv("MCLIPS_HYPERFRAMES", str(falso))
    with pytest.raises(motor.ErrorMotor):
        titulo.dibujar("Tres errores", 864, tmp_path / "trabajo", tmp_path / "titulo.png")
    entorno = json.loads(volcado.read_text(encoding="utf-8"))
    for clave in ("HYPERFRAMES_NO_TELEMETRY", "DO_NOT_TRACK", "HYPERFRAMES_NO_UPDATE_CHECK", "npm_config_offline"):
        assert entorno.get(clave) in ("1", "true"), clave


def test_si_hyperframes_falla_da_error_claro(tmp_path, falso, monkeypatch):
    monkeypatch.setenv("MCLIPS_HYPERFRAMES", str(falso))
    monkeypatch.setenv("FALSO_FALLA", "1")
    with pytest.raises(motor.ErrorMotor) as e:
        titulo.dibujar("Hola", 864, tmp_path / "trabajo", tmp_path / "t.png")
    assert e.value.codigo == "titulo_fallido" and "boom" in e.value.detalle


@pytest.fixture(scope="module")
def clip(tmp_path_factory):
    hace_falta("ffmpeg")
    ruta = tmp_path_factory.mktemp("c") / "clip.mp4"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "mandelbrot=size=540x960:rate=30",
                    "-f", "lavfi", "-i", "sine=frequency=440:duration=14", "-t", "14", "-c:v", "libx264",
                    "-pix_fmt", "yuv420p", "-c:a", "aac", str(ruta)], check=True)
    return ruta


def test_versiones_dibuja_el_titulo_cuando_recibe_el_texto(crear_trabajo, clip, falso, tmp_path):
    hace_falta("ffmpeg", "ffprobe")
    registro = tmp_path / "registro.txt"
    entrada = crear_trabajo("versiones", {"video": clip}, {"titulo_texto": "Tres errores que frenan tus ventas"})
    proc, res = ejecutar_motor("versiones", entrada, {"MCLIPS_HYPERFRAMES": str(falso), "FALSO_REGISTRO": str(registro)})
    assert proc.returncode == 0, (proc.stderr, res)
    assert not any("No llegó el título" in a for a in res["avisos"]), res["avisos"]
    # V2-FR-061: del título salen 5 ganchos distintos, uno dibujado por versión (antes, un solo título para todas)
    assert registro.read_text().count("render") == 5
    assert all((entrada.parent / "salida" / "titulo" / f"gancho_{n}.png").is_file() for n in range(1, 6))


def test_si_ya_llega_un_png_no_se_llama_a_hyperframes(crear_trabajo, clip, falso, tmp_path):
    hace_falta("ffmpeg", "ffprobe")
    png = tmp_path / "titulo.png"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "color=c=white:size=400x80", "-frames:v", "1",
                    "-pix_fmt", "rgba", str(png)], check=True)
    registro = tmp_path / "registro.txt"
    entrada = crear_trabajo("versiones", {"video": clip, "titulo": png}, {"titulo_texto": "ignorado"})
    proc, res = ejecutar_motor("versiones", entrada, {"MCLIPS_HYPERFRAMES": str(falso), "FALSO_REGISTRO": str(registro)})
    assert proc.returncode == 0, (proc.stderr, res)
    assert not registro.exists()


def test_versiones_con_titulo_que_falla_no_sigue_sin_titulo(crear_trabajo, clip, falso):
    entrada = crear_trabajo("versiones", {"video": clip}, {"titulo_texto": "Hola"})
    proc, res = ejecutar_motor("versiones", entrada, {"MCLIPS_HYPERFRAMES": str(falso), "FALSO_FALLA": "1"})
    assert proc.returncode == 1 and res["error"]["codigo"] == "titulo_fallido"


@pytest.mark.lento
def test_titulo_de_verdad_con_hyperframes(tmp_path):
    """HyperFrames real (sin red: su caché de npx y su Chromium ya deben estar)."""
    hace_falta("ffmpeg", "ffprobe", "npx")
    if not list((Path.home() / ".cache" / "hyperframes" / "chrome").glob("*/*")):
        pytest.skip("HyperFrames no tiene su Chromium en ~/.cache/hyperframes/chrome")
    os.environ.pop("MCLIPS_HYPERFRAMES", None)
    destino = tmp_path / "titulo.png"
    titulo.dibujar("Tres errores que frenan tus ventas", 864, tmp_path / "trabajo", destino)
    w, h = medida(destino)
    assert 600 <= w <= 864 and 80 <= h <= 400
    assert pixel(destino, 0, 0)[3] == 0
    crudo = subprocess.run(["ffmpeg", "-v", "error", "-i", str(destino), "-vf", "format=rgba", "-f", "rawvideo", "-"],
                           capture_output=True, check=True).stdout
    opacos = sum(1 for i in range(3, len(crudo), 4) if crudo[i] > 200)
    assert opacos > 2000   # hay texto de verdad dibujado


SIN_RED = ('(version 1)(allow default)(deny network-outbound (remote ip "*:*"))'
           '(allow network-outbound (remote ip "localhost:*"))(allow network-outbound (remote unix-socket))')


def test_titulo_de_verdad_sin_red_sale_igual_que_con_red(tmp_path):
    """FR-045 (editar sin red): HyperFrames real con TODA la red de fuera cortada (sandbox-exec) dibuja el mismo PNG.
    Dentro de sandbox-exec el sandbox propio de Chrome no arranca (SIGTRAP), así que solo aquí se apaga con
    HYPERFRAMES_CHROME_SANDBOX=0; los motores no lo tocan."""
    hace_falta("ffmpeg", "ffprobe", "npx", "sandbox-exec")
    if not list((Path.home() / ".cache" / "hyperframes" / "chrome").glob("*/*")):
        pytest.skip("HyperFrames no tiene su Chromium en ~/.cache/hyperframes/chrome")
    programa = ("import sys; sys.path.insert(0, sys.argv[1]); from pathlib import Path; from comun import titulo; "
                "titulo.dibujar('Tres errores', 864, Path(sys.argv[2]), Path(sys.argv[3]))")
    entorno = {k: v for k, v in os.environ.items() if k != "MCLIPS_HYPERFRAMES"}
    pngs = []
    for nombre, prefijo in (("con_red", []), ("sin_red", ["sandbox-exec", "-p", SIN_RED])):
        destino = tmp_path / f"{nombre}.png"
        extra = {"HYPERFRAMES_CHROME_SANDBOX": "0"} if prefijo else {}
        proc = subprocess.run([*prefijo, sys.executable, "-c", programa, str(Path(titulo.__file__).parents[1]),
                               str(tmp_path / nombre), str(destino)], capture_output=True, text=True,
                              env={**entorno, **extra}, timeout=240)
        assert proc.returncode == 0, (nombre, proc.stderr[-1500:])
        pngs.append(destino.read_bytes())
    assert pngs[0] == pngs[1]


def test_titulo_de_verdad_sin_red_ni_cache_de_letras_usa_la_inter_del_repo(tmp_path):
    """Auditoría 15-dic (R3-07, `font-family:Inter`): en un Mac recién instalado no hay caché de letras
    (~/.cache/hyperframes/fonts). Sin red ni caché, el título usa la Inter del repo (comun/letras, declarada con
    @font-face; regla 2) y el PNG sale igual que con red y caché, también con acentos. HYPERFRAMES_FONT_CACHE_DIR apunta a una carpeta vacía."""
    hace_falta("ffmpeg", "ffprobe", "npx", "sandbox-exec")
    if not list((Path.home() / ".cache" / "hyperframes" / "chrome").glob("*/*")):
        pytest.skip("HyperFrames no tiene su Chromium en ~/.cache/hyperframes/chrome")
    programa = ("import sys; sys.path.insert(0, sys.argv[1]); from pathlib import Path; from comun import titulo; "
                "titulo.dibujar('Cómo gané mi PRIMER cliente: ¿suerte?', 864, Path(sys.argv[2]), Path(sys.argv[3]))")
    entorno = {k: v for k, v in os.environ.items() if k not in ("MCLIPS_HYPERFRAMES", "HYPERFRAMES_FONT_CACHE_DIR")}
    vacia = tmp_path / "cache_vacia"
    vacia.mkdir()
    pngs = []
    for nombre, prefijo, extra in (("con_red", [], {}),
                                   ("sin_red_ni_cache", ["sandbox-exec", "-p", SIN_RED],
                                    {"HYPERFRAMES_CHROME_SANDBOX": "0", "HYPERFRAMES_FONT_CACHE_DIR": str(vacia)})):
        destino = tmp_path / f"{nombre}.png"
        proc = subprocess.run([*prefijo, sys.executable, "-c", programa, str(Path(titulo.__file__).parents[1]),
                               str(tmp_path / nombre), str(destino)], capture_output=True, text=True,
                              env={**entorno, **extra}, timeout=240)
        assert proc.returncode == 0, (nombre, proc.stderr[-1500:])
        pngs.append(destino.read_bytes())
    assert not [f for f in vacia.rglob("*.woff2")], "no debería haber bajado ninguna letra"
    assert pngs[0] == pngs[1]


def test_html_del_titulo_lleva_gsap_en_linea_sin_red():
    pagina = titulo.html_titulo("Hola", 1080)
    assert "cdn.jsdelivr" not in pagina and "<script src=" not in pagina
    assert "GSAP 3.15.0" in pagina and "gsap.timeline" in pagina


def test_el_titulo_lleva_contorno_oscuro_para_leerse_sobre_un_cielo_claro():
    """Menor de la auditoría 43 §6: el blanco con sombra suave se leía mal sobre un cielo claro. Lleva contorno."""
    html = titulo.html_titulo("Tres errores", 864)
    assert "-webkit-text-stroke" in html and "paint-order:stroke fill" in html


@pytest.mark.lento
def test_titulo_de_verdad_se_lee_sobre_blanco(tmp_path):
    """Sobre blanco puro, el título tiene que tener un borde oscuro de verdad (no solo un gris claro de sombra)."""
    hace_falta("ffmpeg", "ffprobe", "npx")
    if not list((Path.home() / ".cache" / "hyperframes" / "chrome").glob("*/*")):
        pytest.skip("HyperFrames no tiene su Chromium en ~/.cache/hyperframes/chrome")
    os.environ.pop("MCLIPS_HYPERFRAMES", None)
    destino = tmp_path / "titulo.png"
    titulo.dibujar("Tres errores que frenan tus ventas", 864, tmp_path / "trabajo", destino)
    w, h = medida(destino)
    # el título encima de un fondo blanco, en gris (luma)
    crudo = subprocess.run(["ffmpeg", "-v", "error", "-f", "lavfi", "-i", f"color=c=white:size={w}x{h}", "-i", str(destino),
                            "-filter_complex", "[0][1]overlay=format=auto,format=gray", "-frames:v", "1", "-f", "rawvideo", "-"],
                           capture_output=True, check=True).stdout
    oscuros = sum(1 for b in crudo if b < 70)
    claros_texto = sum(1 for b in crudo if b > 240)
    assert oscuros >= 0.04 * len(crudo), f"solo {oscuros} de {len(crudo)} píxeles oscuros: el blanco se pierde sobre blanco"
    assert claros_texto > 0
