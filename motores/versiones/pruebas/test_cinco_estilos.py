"""Historia 6 / V2-SC-005 en simulación: el mismo bruto sale en 5 estilos × 5 versiones.

Simulación: el clip editado de cada estilo lo hace aquí ffmpeg (5 aspectos distintos del mismo bruto) en vez de reelkit,
y HyperFrames es el programa falso de test_titulo.py. Lo que se prueba es lo de este motor: de cada estilo salen 5
versiones con huella, gancho y orden de tramos distintos; 25 vídeos en total. Diseño 2026-12-18 §1: cada estilo recibe como
`hermanas` las versiones de los anteriores, como hace la app, y (D1/V3) ninguna pareja de versiones de estilos distintos
suena igual (parecido_audio: espectro medio por bandas, más de UMBRAL_AUDIO_DB). El audio del bruto lleva armónicos y
ruido rosa para que se noten el tono y el filtro.
"""
from __future__ import annotations

import itertools
import subprocess
import sys
from pathlib import Path

import pytest

from comun import huella
from conftest import ejecutar_motor, hace_falta

sys.path.insert(0, str(Path(__file__).resolve().parent))
from parecido_audio import UMBRAL_AUDIO_DB, distancia_audio, espectro  # noqa: E402
from test_titulo import FALSO  # noqa: E402

# Lo que cambia cada «estilo» simulado sobre el mismo bruto (color, contraste, viñeta, nitidez…).
ESTILOS = {
    "viral": "eq=saturation=1.6:contrast=1.15",
    "motion": "hue=h=90,eq=brightness=0.04",
    "talking_head": "eq=saturation=0.6,vignette",
    "clientes_hugo": "colorchannelmixer=rr=0.9:gg=1.1:bb=0.8,unsharp",
    "minimal": "format=gray,format=yuv420p",
}


@pytest.fixture(scope="module")
def bruto(tmp_path_factory):
    hace_falta("ffmpeg", "ffprobe")
    ruta = tmp_path_factory.mktemp("bruto") / "bruto.mp4"
    armonicos = "+".join(f"{a}*sin(2*PI*{f}*t)" for a, f in ((0.2, 220), (0.15, 440), (0.1, 660), (0.08, 1320), (0.05, 2640)))
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "mandelbrot=size=540x960:rate=30",
                    "-f", "lavfi", "-i", f"aevalsrc={armonicos}:s=48000:d=14", "-f", "lavfi",
                    "-i", "anoisesrc=color=pink:amplitude=0.05:d=14", "-filter_complex", "[1:a][2:a]amix=inputs=2[a]",
                    "-map", "0:v", "-map", "[a]", "-t", "14", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", str(ruta)],
                   check=True)
    return ruta


def test_el_mismo_bruto_en_5_estilos_por_5_versiones(bruto, crear_trabajo, tmp_path, tmp_path_factory):
    falso = tmp_path / "hf_falso.py"
    falso.write_text(FALSO.format(python=sys.executable), encoding="utf-8")
    falso.chmod(0o755)
    salidas, sonidos = [], []
    for nombre, look in ESTILOS.items():
        editado = tmp_path_factory.mktemp(nombre) / "clip.mp4"
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(bruto), "-vf", look, "-c:v", "libx264", "-pix_fmt", "yuv420p",
                        "-c:a", "copy", str(editado)], check=True)
        hermanas = [{"huella_dhash": v["huella_dhash"], "huella_amplia": v["huella_amplia"], "receta": v["cambios"]["receta"],
                     "orden": v["cambios"]["orden_tramos"], "gancho": v["gancho"], "numero": v["numero"]}
                    for _, v in sonidos]
        entrada = crear_trabajo("versiones", {"video": editado}, {"titulo_texto": f"Así edita el estilo {nombre}",
                                                                  **({"hermanas": hermanas} if hermanas else {})})
        proc, res = ejecutar_motor("versiones", entrada, {"MCLIPS_HYPERFRAMES": str(falso)})
        assert proc.returncode == 0, (nombre, proc.stderr, res)
        vs = res["datos"]["versiones"]
        assert len(vs) == 5 and all((entrada.parent / v["archivo"]).is_file() for v in vs), nombre
        assert len({v["gancho"] for v in vs}) == 5, nombre
        assert len({tuple(v["cambios"]["orden_tramos"]) for v in vs}) == 5, nombre
        for a, b in itertools.combinations(vs, 2):
            assert not huella.mismo_video(a["huella_dhash"], b["huella_dhash"]), (nombre, a["numero"], b["numero"])
        salidas.append(vs)
        sonidos += [(nombre, dict(v, espectro=espectro(entrada.parent / v["archivo"]))) for v in vs]
        # la carpeta de trabajo de crear_trabajo se reutiliza: se aparta la salida de este estilo
        (entrada.parent / "salida").rename(tmp_path / f"salida_{nombre}")
    assert sum(len(vs) for vs in salidas) == 25
    assert len({v["gancho"] for vs in salidas for v in vs}) == 25
    assert len({v["cambios"]["receta"] for vs in salidas for v in vs}) == 25
    sonido = sorted((round(distancia_audio(a["espectro"], b["espectro"]), 2), sa, a["numero"], sb, b["numero"])
                    for (sa, a), (sb, b) in itertools.combinations(sonidos, 2) if sa != sb)
    print(f"\n{len(sonido)} parejas de estilos distintos, sonido: mínima {sonido[0][0]:.2f} dB, mediana "
          f"{sonido[len(sonido) // 2][0]:.2f} dB (umbral {UMBRAL_AUDIO_DB})")
    assert [x for x in sonido if x[0] <= UMBRAL_AUDIO_DB] == []
