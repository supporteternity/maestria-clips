"""F10 · Windows: programas externos y Blender sin rutas de macOS. Se simula Windows (motor.es_windows) en este Mac;
no se lanza nada. [sin probar en un PC real]"""
from __future__ import annotations

import importlib.util
import os
import subprocess
from pathlib import Path

import pytest

from comun import motor, titulo
from conftest import MOTORES


def _cargar(ruta: Path, nombre: str):
    spec = importlib.util.spec_from_file_location(nombre, ruta)
    modulo = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(modulo)
    return modulo


def _windows(monkeypatch, rutas: dict[str, str]):
    monkeypatch.setattr(motor, "es_windows", lambda: True)
    monkeypatch.setattr(motor.shutil, "which", lambda n: rutas.get(n))


def test_ejecutable_en_macos_es_el_nombre_tal_cual(monkeypatch):
    monkeypatch.setattr(motor, "es_windows", lambda: False)
    assert motor.ejecutable("npx") == "npx"


def test_ejecutable_en_windows_da_la_ruta_del_cmd(monkeypatch):
    _windows(monkeypatch, {"npx": r"C:\Program Files\nodejs\npx.CMD"})
    assert motor.ejecutable("npx") == r"C:\Program Files\nodejs\npx.CMD"
    assert motor.ejecutable("no-esta") == "no-esta"


def test_correr_en_windows_lanza_la_ruta_completa(monkeypatch):
    _windows(monkeypatch, {"ffmpeg": r"C:\ffmpeg\bin\ffmpeg.exe"})
    vistos = []
    monkeypatch.setattr(motor.subprocess, "run", lambda args, **kw: vistos.append(args) or subprocess.CompletedProcess(args, 0, "", ""))
    motor.correr(["ffmpeg", "-version"], "x", "y")
    assert vistos == [[r"C:\ffmpeg\bin\ffmpeg.exe", "-version"]]


def test_correr_en_macos_igual_que_siempre(monkeypatch):
    monkeypatch.setattr(motor, "es_windows", lambda: False)
    monkeypatch.setattr(motor.shutil, "which", lambda n: "/opt/homebrew/bin/ffmpeg")
    vistos = []
    monkeypatch.setattr(motor.subprocess, "run", lambda args, **kw: vistos.append(args) or subprocess.CompletedProcess(args, 0, "", ""))
    motor.correr(["ffmpeg", "-version"], "x", "y")
    assert vistos == [["ffmpeg", "-version"]]


def test_comando_de_hyperframes_en_windows(monkeypatch):
    _windows(monkeypatch, {"npx": r"C:\nodejs\npx.cmd"})
    monkeypatch.delenv("MCLIPS_HYPERFRAMES", raising=False)
    assert titulo.comando() == [r"C:\nodejs\npx.cmd", "--yes", "hyperframes@0.10.10"]
    # Una ruta de Windows en MCLIPS_HYPERFRAMES no pierde las «\» (shlex en modo POSIX las quitaría).
    monkeypatch.setenv("MCLIPS_HYPERFRAMES", r'"C:\Program Files\hf\hyperframes.exe" --x')
    assert titulo.comando() == [r"C:\Program Files\hf\hyperframes.exe", "--x"]


def test_comando_de_hyperframes_en_macos_igual(monkeypatch):
    monkeypatch.setattr(motor, "es_windows", lambda: False)
    monkeypatch.delenv("MCLIPS_HYPERFRAMES", raising=False)
    assert titulo.comando() == ["npx", "--yes", "hyperframes@0.10.10"]


def test_reelkit_lanza_npx_cmd_en_windows(monkeypatch):
    rk = _cargar(MOTORES / "reelkit" / "kit" / "reelkit.py", "reelkit_windows")
    monkeypatch.setattr(rk.shutil, "which", lambda n: r"C:\nodejs\npx.cmd" if n == "npx" else None)
    monkeypatch.setattr(rk.os, "name", "nt")
    try:
        assert rk._programa(rk.HF + ["render"]) == [r"C:\nodejs\npx.cmd", "--yes", "hyperframes@0.10.10", "render"]
    finally:
        monkeypatch.undo()
    assert rk._programa(rk.HF + ["render"]) == rk.HF + ["render"]


def test_blender_de_windows_el_mas_nuevo(monkeypatch, tmp_path):
    o3d = _cargar(MOTORES / "objeto3d" / "ejecutar.py", "objeto3d_windows")
    fundacion = tmp_path / "Blender Foundation"
    for v in ("Blender 3.6", "Blender 4.2", "Blender 4.10"):
        (fundacion / v).mkdir(parents=True)
        (fundacion / v / "blender.exe").write_bytes(b"")
    monkeypatch.setenv("ProgramFiles", str(tmp_path))
    monkeypatch.delenv("ProgramFiles(x86)", raising=False)
    monkeypatch.delenv("MCLIPS_BLENDER", raising=False)
    monkeypatch.setattr(o3d.motor, "es_windows", lambda: True)
    assert o3d.buscar_blender() == str(fundacion / "Blender 4.10" / "blender.exe")


def test_sin_blender_en_windows_error_claro_sin_ruta_de_macos(monkeypatch, tmp_path):
    o3d = _cargar(MOTORES / "objeto3d" / "ejecutar.py", "objeto3d_windows2")
    monkeypatch.setenv("ProgramFiles", str(tmp_path))
    monkeypatch.delenv("MCLIPS_BLENDER", raising=False)
    monkeypatch.setattr(o3d.motor, "es_windows", lambda: True)
    with pytest.raises(motor.ErrorMotor) as e:
        o3d.buscar_blender()
    assert e.value.codigo == "falta_blender"
    assert "/Applications" not in e.value.detalle
