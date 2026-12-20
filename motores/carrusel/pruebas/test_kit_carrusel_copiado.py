"""El motor de Carrusel Creator Pro copiado dentro del repositorio (decisión del dueño, 14-dic).

Se copia, no se reescribe: misma forma interna (`kit/motor/` lo común, `kit/mac/motor/` el motor de Mac) para que
sus rutas relativas sigan valiendo. Sin Windows, sin su app y sin rutas personales.
"""
from __future__ import annotations

import os
import re
import shutil
import subprocess
from pathlib import Path

import pytest

from conftest import MOTORES, hace_falta

KIT = MOTORES / "carrusel" / "kit"

# Pruebas del kit que usan `montar` (modo corto, retirado en la referencia el 03-12-2026) y piden el filtro
# drawtext de ffmpeg, que el ffmpeg de Homebrew ya no trae. Solo se aceptan en rojo si falta drawtext.
# La app no usa `montar` ni el CTA por plantilla (`cta_plantilla: si`): no se ofrecen en la ficha (diseño §1).
NECESITAN_DRAWTEXT = {
    "montar_carrusel_corto", "cta_cara_igual", "generar_cta_por_codigo", "elegir_con_cta_por_codigo",
    "pie_no_toca_las_pastillas", "video_vertical_en_recuadro_vertical", "video_ancho_llena_la_tarjeta",
    "cta_tildes_no_pisan", "portada_de_codex_con_pie", "portada_video", "cta_fondo_igual",
    "cta_pastilla_como_interiores",
}


def test_el_kit_trae_el_motor_entero():
    for ruta in ("mac/motor/carrusel.sh", "mac/motor/adaptar.sh", "mac/motor/leer_texto.swift",
                 "mac/motor/pruebas/correr.sh", "motor/ficha.py", "motor/bajar.py", "motor/en_curso.py",
                 "motor/montar.py", "motor/REGLAS.md", "motor/PROMPT_BASE.txt", "motor/PROMPT_BASE_CLARO.txt",
                 "motor/PROMPT_FICHA.txt", "motor/PROMPT_DESCRIPCION.txt", "motor/PROMPT_VARIACIONES.txt",
                 "motor/pruebas/datos/perfiles/prueba/marca/marca.txt"):
        assert (KIT / ruta).is_file(), f"falta {ruta} en el kit copiado"


def test_el_kit_no_trae_windows_ni_la_app_ni_datos():
    for ruta in ("windows", "app", "datos", "motor/migrar_perfiles.py", "motor/preparar_datos.py"):
        assert not (KIT / ruta).exists(), f"{ruta} no tiene que estar en el kit"


def test_las_pruebas_de_codex_traen_su_log():
    casos = sorted(p for p in (KIT / "motor" / "pruebas" / "codex").iterdir() if p.is_dir())
    assert casos
    for caso in casos:
        log = caso / "codex.log"
        assert log.is_file(), f"falta {log.relative_to(KIT)}"
        texto = log.read_text(encoding="utf-8")
        if caso.name != "sin_sesion":
            assert re.search(r"^session id: \S+", texto, re.M), caso.name
        else:
            assert "session id:" not in texto


def test_el_kit_no_lleva_rutas_personales():
    con_ruta = [str(p.relative_to(KIT)) for p in KIT.rglob("*")
                if p.is_file() and p.suffix in {".py", ".sh", ".md", ".txt", ".json", ".log", ".swift"}
                and "/Users/" in p.read_text(encoding="utf-8", errors="ignore")]
    assert con_ruta == []


def _tiene_drawtext() -> bool:
    r = subprocess.run(["ffmpeg", "-hide_banner", "-filters"], capture_output=True, text=True)
    return " drawtext " in r.stdout


@pytest.mark.lento
def test_las_pruebas_propias_del_kit_pasan():
    hace_falta("zsh", "ffmpeg", "sips", "exiftool", "swift")
    env = {k: v for k, v in os.environ.items() if k not in {"CODEX_SIMULADO", "CLAUDE_SIMULADO", "SC_RESPUESTA"}}
    r = subprocess.run(["zsh", str(KIT / "mac" / "motor" / "pruebas" / "correr.sh")], capture_output=True,
                       text=True, env=env, timeout=1200)
    salida = re.sub(r"\x1b\[[0-9;]*m", "", r.stdout + r.stderr)
    fallan = set(re.findall(r"^FALLA (\S+)", salida, re.M))
    permitidas = set() if _tiene_drawtext() else NECESITAN_DRAWTEXT
    assert fallan - permitidas == set(), salida[-3000:]
    assert re.search(r"Pasan (\d+)", salida) and int(re.search(r"Pasan (\d+)", salida).group(1)) >= 70


def test_claude_del_carrusel_va_sin_mcp_ni_mas_herramientas():
    # La ficha mira slides de un Instagram ajeno (texto que puede llevar instrucciones): Claude solo con Read y sin los
    # MCP de ~/.claude (Blender execute_code, mclips…), que -p carga por defecto.
    llamadas = [l for l in (KIT / "mac/motor/carrusel.sh").read_text(encoding="utf-8").splitlines() if '"$CLAUDE" -p' in l]
    assert len(llamadas) == 3
    for l in llamadas:
        assert "--strict-mcp-config" in l and ('--tools "Read"' in l or '--tools ""' in l), l


@pytest.mark.parametrize("url", ["file:///etc/hosts", "http://192.168.1.1/x.jpg", "ftp://x/y.jpg"])
def test_bajar_solo_abre_https(url, tmp_path, monkeypatch):
    # Los src vienen de la respuesta de ScrapeCreators: un file:// copiaba un archivo del equipo como slide (y de ahí a
    # Claude y Codex); un http:// iba a la red local.
    import importlib.util
    spec = importlib.util.spec_from_file_location("bajar_kit", KIT / "motor" / "bajar.py")
    bajar = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(bajar)
    monkeypatch.delenv("SC_SIN_IMAGENES", raising=False)
    with pytest.raises(ValueError):
        bajar.bajar(url, str(tmp_path / "slide_01.jpg"))
    assert not (tmp_path / "slide_01.jpg").exists()
