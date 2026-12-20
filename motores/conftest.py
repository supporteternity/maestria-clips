"""Utilidades de prueba compartidas por todos los motores.

Los vídeos de prueba se generan con ffmpeg en una carpeta temporal: no se sube ningún
vídeo al repositorio ni se usa material de terceros.
"""
from __future__ import annotations

import json
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

MOTORES = Path(__file__).resolve().parent
if str(MOTORES) not in sys.path:
    sys.path.insert(0, str(MOTORES))

ID_TRABAJO = "01JZ0000000000000000000001"
ID_MARCA = "01JZ0000000000000000000002"


def pytest_configure(config):
    config.addinivalue_line("markers", "lento: usa Whisper con un modelo real (se salta si no hay modelo)")


def hace_falta(*programas: str) -> None:
    for p in programas:
        if shutil.which(p) is None:
            pytest.skip(f"falta el programa {p}")


@pytest.fixture(scope="session")
def clip_sintetico(tmp_path_factory) -> Path:
    """Clip vertical de 10 s con imagen de prueba, tono y metadatos «delatores»."""
    hace_falta("ffmpeg")
    ruta = tmp_path_factory.mktemp("clips") / "clip.mp4"
    subprocess.run([
        "ffmpeg", "-v", "error", "-y",
        "-f", "lavfi", "-i", "testsrc=size=180x320:rate=30:duration=10",
        "-f", "lavfi", "-i", "sine=frequency=440:duration=10",
        "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac",
        "-metadata", "title=Titulo secreto", "-metadata", "comment=comentario",
        "-metadata", "artist=Alguien", "-metadata", "location=+40.4168-003.7038/",
        "-metadata", "creation_time=2026-01-02T03:04:05Z",
        "-movflags", "+use_metadata_tags", str(ruta),
    ], check=True)
    return ruta


@pytest.fixture(scope="session")
def clip_distinto(tmp_path_factory) -> Path:
    """Otro clip de 10 s con imagen distinta, para comprobar que la huella cambia."""
    hace_falta("ffmpeg")
    ruta = tmp_path_factory.mktemp("clips") / "otro.mp4"
    subprocess.run([
        "ffmpeg", "-v", "error", "-y",
        "-f", "lavfi", "-i", "mandelbrot=size=180x320:rate=30",
        "-t", "10", "-c:v", "libx264", "-pix_fmt", "yuv420p", str(ruta),
    ], check=True)
    return ruta


def preparar_trabajo(base: Path, motor: str, archivos: dict[str, Path], opciones: dict | None = None) -> Path:
    """Crea base/trabajo con entrada.json y copia los archivos de entrada; devuelve la ruta de entrada.json.

    Para fixtures de módulo que ejecutan un motor caro una sola vez (con tmp_path_factory); en una prueba, crear_trabajo.
    """
    carpeta = base / "trabajo"
    (carpeta / "entrada").mkdir(parents=True, exist_ok=True)
    entradas = {}
    for clave, origen in archivos.items():
        destino = carpeta / "entrada" / Path(origen).name
        shutil.copyfile(origen, destino)
        entradas[clave] = f"entrada/{Path(origen).name}"
    entrada = {
        "version_contrato": 1,
        "trabajo_id": ID_TRABAJO,
        "motor": motor,
        "marca_id": ID_MARCA,
        "entradas": entradas,
        "opciones": opciones or {},
        "carpeta_salida": "salida/",
    }
    ruta = carpeta / "entrada.json"
    ruta.write_text(json.dumps(entrada, ensure_ascii=False), encoding="utf-8")
    return ruta


@pytest.fixture()
def crear_trabajo(tmp_path):
    """Crea una carpeta de trabajo con entrada.json y copia los archivos de entrada.

    Uso: crear_trabajo("huella", {"video": origen}, opciones={}) -> ruta de entrada.json
    """
    def _crear(motor: str, archivos: dict[str, Path], opciones: dict | None = None) -> Path:
        return preparar_trabajo(tmp_path, motor, archivos, opciones)
    return _crear


def ejecutar_motor(nombre: str, entrada: Path, entorno: dict | None = None, timeout: float = 600):
    """Lanza motores/<nombre>/ejecutar.py como lo hará el servidor y devuelve (proceso, resultado)."""
    import os
    env = dict(os.environ)
    if entorno:
        env.update(entorno)
    proc = subprocess.run(
        [sys.executable, str(MOTORES / nombre / "ejecutar.py"), "--entrada", str(entrada)],
        capture_output=True, text=True, env=env, timeout=timeout,
    )
    ruta = entrada.parent / "resultado.json"
    resultado = json.loads(ruta.read_text(encoding="utf-8")) if ruta.exists() else None
    return proc, resultado


def esquema(nombre: str) -> dict:
    return json.loads((MOTORES / "comun" / "esquemas" / nombre).read_text(encoding="utf-8"))
