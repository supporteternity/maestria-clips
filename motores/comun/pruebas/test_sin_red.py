"""Regla 2: el render no abre red. Con la letra de la marca, HyperFrames 0.10.10 pide a Google Fonts los pesos y letras
que no trae (fonts.googleapis.com/css2?family=…&text=…). Estas pruebas corren el código de verdad con la red observada
(red_hyperframes) y exigen cero peticiones, también en el HTML que abre Chrome. Se saltan si no hay node/npx/ffmpeg
o HyperFrames 0.10.10 no está en la caché de npx (o instalado)."""
from __future__ import annotations

import importlib.util
import json
import re
import shutil
import subprocess
import sys

import pytest

import red_hyperframes
from comun import motor, titulo
from conftest import MOTORES

_spec = importlib.util.spec_from_file_location("motor_reelkit_sin_red", MOTORES / "reelkit" / "ejecutar.py")
reelkit = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(reelkit)

KIT = MOTORES / "reelkit" / "kit"
HF = titulo.HYPERFRAMES


# ------------------------------------------------------------------ player vendorizado (D9, vista previa del estilo)
@pytest.mark.parametrize("archivo", ["hyperframes-player.global.js", "hyperframe.runtime.iife.js"])
def test_el_player_vendorizado_solo_nombra_cdn_como_respaldo(archivo):
    """test_sin_red del dist: sus únicas URL de red son el respaldo que no se usa (runtime y MotionPathPlugin, ver arriba),
    espacios de nombres y enlaces de comentarios; nada que cargue al abrirse."""
    texto = (MOTORES / "comun" / "vendor" / "hyperframes-player" / archivo).read_text(encoding="utf-8")
    assert red_hyperframes.urls_externas(MOTORES / "comun" / "vendor" / "hyperframes-player") == []
    conocidas = {"https://cdn.jsdelivr.net/npm/@hyperframes/core@0.10.10/dist/hyperframe.runtime.iife.js",
                 "https://cdn.jsdelivr.net/npm", "http://www.w3.org/2000/svg", "http://www.w3.org/1999/xhtml",
                 "http://www.w3.org/1999/xlink", "http://localhost/", "http://local.invalid",
                 "https://www.w3ctech.com/topic/2226", "https://evilmartians.com/chronicles/postcss-8-plugin-migration"}
    assert set(re.findall(r"https?://[A-Za-z0-9./_@-]+", texto)) <= conocidas


# ------------------------------------------------------------------ leer y urls_externas (sin HyperFrames)
HF_BIN = "/x/node/bin/hyperframes"


def registro(carpeta, *lineas):
    carpeta.mkdir(parents=True, exist_ok=True)
    (carpeta / "red.jsonl").write_text("".join(json.dumps(l) + "\n" for l in lineas), encoding="utf-8")
    return carpeta


def cargado(*argv, hilo="principal"):
    return {"via": "cargado", "destino": "", "hilo": hilo, "argv": list(argv)}


def test_leer_no_da_por_bueno_el_vigia_de_npx(tmp_path):
    registro(tmp_path, cargado("/x/bin/npx", "--yes", "hyperframes@0.10.10", "render"))
    with pytest.raises(AssertionError, match="no se cargó"):
        red_hyperframes.leer(tmp_path)


@pytest.mark.parametrize("binario", [HF_BIN, "/x/lib/node_modules/hyperframes/dist/cli.js"])
def test_leer_acepta_el_binario_de_hyperframes(tmp_path, binario):
    registro(tmp_path, cargado(binario, "render"), {"via": "fetch", "destino": "https://a.b/c", "hilo": "principal",
                                                    "argv": [binario]})
    assert red_hyperframes.leer(tmp_path) == ["https://a.b/c"]


def test_leer_falla_con_un_worker_desconocido(tmp_path):
    registro(tmp_path, cargado(HF_BIN), {"via": "worker", "destino": "file:///x/otro.js", "hilo": "principal",
                                         "argv": [HF_BIN]})
    with pytest.raises(AssertionError, match="worker desconocido"):
        red_hyperframes.leer(tmp_path)


def test_urls_externas_mira_css_y_js_y_no_se_fia_de_un_host_que_empieza_por_127(tmp_path):
    (tmp_path / "a.css").write_text("@import url('https://x.com/a.css'); b{background:url(http://127.0.0.1:9/a.png)}")
    (tmp_path / "b.js").write_text('const i = new Image(); i.src = "http://127.0.0.1.evil.com/p.png";')
    (tmp_path / "c.html").write_text('<img src="http://localhost.evil.com/q.png"><img src="http://localhost/ok.png">'
                                     '<img srcset="http://192.168.1.41:8765/s.png 1x"><script>fetch("https://e.com/f")'
                                     '</script>')
    assert sorted(red_hyperframes.urls_externas(tmp_path)) == [
        "http://127.0.0.1.evil.com/p.png", "http://192.168.1.41:8765/s.png", "http://localhost.evil.com/q.png",
        "https://e.com/f", "https://x.com/a.css"]


@pytest.fixture(scope="module")
def hyperframes():
    for programa in ("node", "npx", "ffmpeg"):
        if not shutil.which(programa):
            pytest.skip(f"falta {programa}")
    # sin try: un tiempo agotado es un fallo de verdad, no un «no está instalado»
    if subprocess.run([*HF, "--version"], env=motor.entorno_hyperframes(), capture_output=True, timeout=180).returncode:
        pytest.skip("HyperFrames 0.10.10 no está en la caché de npx (sin red no se descarga)")


def test_el_vigia_ve_la_peticion_de_hoy(hyperframes, tmp_path):
    """La prueba de la prueba: un HTML con Oswald 900 sin archivo propio tiene que registrar fonts.googleapis.com."""
    proyecto = tmp_path / "proyecto"
    proyecto.mkdir()
    (proyecto / "index.html").write_text(
        '<!doctype html><html><head><meta charset="UTF-8"><style>html,body{margin:0;width:200px;height:200px}'
        '#t{font-family:"Oswald",sans-serif;font-weight:900;font-size:40px}</style></head><body>'
        '<div id="root" data-composition-id="main" data-start="0" data-duration="0.1" data-width="200" data-height="200">'
        '<div id="t" class="clip" data-start="0" data-duration="0.1" data-track-index="0">HOLA</div></div><script>'
        'window.__timelines={main:{duration:()=>0.1,seek(){},pause(){},play(){},time:()=>0}};</script></body></html>',
        encoding="utf-8")
    destinos = red_hyperframes.observar([*HF, "render", ".", "--format", "png-sequence", "-o", "f", "--fps", "10",
                                         "--quiet"], cwd=proyecto, carpeta=tmp_path / "vigia")
    assert any(d.startswith("https://fonts.googleapis.com/css2?family=Oswald") for d in destinos), destinos


# El host se arma en el JS: ni urls_externas (lee el texto) ni el proxy (el render acaba antes) lo veían.
ARMADAS = {
    "fetch": 'fetch("https://" + ["armada", "example"].join(".") + "/f").catch(() => {});',
    "imagen": 'new Image().src = "https://" + ["armada", "example"].join(".") + "/i.png";',
}


@pytest.mark.parametrize("como", ARMADAS)
def test_el_vigia_ve_una_url_que_arma_el_js_de_la_pagina(hyperframes, tmp_path, como):
    proyecto = tmp_path / "proyecto"
    proyecto.mkdir()
    (proyecto / "index.html").write_text(
        '<!doctype html><html><head><meta charset="UTF-8"><style>html,body{margin:0;width:200px;height:200px}</style>'
        '</head><body><div id="root" data-composition-id="main" data-start="0" data-duration="0.1" data-width="200" '
        'data-height="200"><div id="t" class="clip" data-start="0" data-duration="0.1" data-track-index="0">HOLA</div>'
        f'</div><script>{ARMADAS[como]}window.__timelines={{main:{{duration:()=>0.1,seek(){{}},pause(){{}},play(){{}},'
        'time:()=>0}};</script></body></html>', encoding="utf-8")
    assert red_hyperframes.urls_externas(proyecto) == []  # el texto no la delata: solo puede verla el vigía
    destinos = red_hyperframes.observar([*HF, "render", ".", "--format", "png-sequence", "-o", "f", "--fps", "10",
                                         "--quiet"], cwd=proyecto, carpeta=tmp_path / "vigia")
    assert any("armada.example" in d for d in destinos), destinos


def test_reel_con_letra_de_marca_oswald_no_abre_red(hyperframes, tmp_path, clip_sintetico):
    proyecto = tmp_path / "proyecto"
    (proyecto / "assets").mkdir(parents=True)
    spec = json.loads((KIT / "examples" / "spec.template.json").read_text(encoding="utf-8"))
    spec.pop("music", None)
    spec["scenes"] = []
    spec["brand"] = {**spec.get("brand", {}), "font": "Oswald"}
    (proyecto / "spec.json").write_text(json.dumps(spec), encoding="utf-8")
    (proyecto / "segments.json").write_text(json.dumps({"speed": 1.0, "segments": [[0.0, 10.0]]}), encoding="utf-8")
    (proyecto / "transcript.json").write_text(json.dumps(
        {"words": [{"text": "hola", "start": i * 0.5, "end": i * 0.5 + 0.4} for i in range(20)]}), encoding="utf-8")
    reelkit.preparar_letras(spec, proyecto)  # como el motor (ejecutar.trabajo) antes de build
    proc = subprocess.run([sys.executable, str(KIT / "reelkit.py"), "build"], cwd=proyecto, capture_output=True, text=True)
    assert proc.returncode == 0, proc.stderr + proc.stdout
    shutil.copyfile(clip_sintetico, proyecto / spec["footage"])
    # render como el motor (no snapshot: va por otro camino), solo el primer segundo
    destinos = red_hyperframes.observar([*HF, "render", ".", "--format", "png-sequence", "-o", "f", "--fps", "10",
                                         "--end", "1", "--quiet"], cwd=proyecto, carpeta=tmp_path / "vigia")
    assert destinos + red_hyperframes.urls_externas(proyecto) == []


def test_titulo_de_versiones_con_letra_league_gothic_no_abre_red(hyperframes, tmp_path, monkeypatch):
    for k, v in red_hyperframes.variables(tmp_path / "vigia").items():
        monkeypatch.setenv(k, v)
    monkeypatch.delenv("MCLIPS_HYPERFRAMES", raising=False)
    titulo.dibujar("Así se cierra una venta", 400, tmp_path / "t", tmp_path / "titulo.png",
                   marca={"accent": "#1F7AF5", "letra": "League Gothic"})
    destinos = red_hyperframes.leer(tmp_path / "vigia") + red_hyperframes.urls_externas(tmp_path / "t" / "proyecto")
    assert destinos == []


def test_reel_con_las_piezas_de_a4_no_abre_red(hyperframes, tmp_path, clip_sintetico):
    """A4 (21-dic): gancho «prisma», versus en pantalla partida y cierre «sting», renderizados enteros (a 5 fps)."""
    proyecto = tmp_path / "proyecto"
    (proyecto / "assets").mkdir(parents=True)
    spec = json.loads((KIT / "examples" / "spec.template.json").read_text(encoding="utf-8"))
    spec.pop("music", None)
    spec.update(scenes=[], hook={"words": 3, "anim": "prisma"}, graficos={"cada_s": 6, "tipos": ["versus"], "versus": "partida"},
                graficos_clip=[{"tipo": "versus", "t": 4, "dur": 2.5, "malo": "Improvisar", "bueno": "Técnica"}],
                cta=dict(spec["cta"], style="sting", t=6.5, box_at=6.9, type_at=7.4, dm_at=8.0))  # dentro de los 10 s
    spec.pop("teaser", None)
    (proyecto / "spec.json").write_text(json.dumps(spec), encoding="utf-8")
    (proyecto / "segments.json").write_text(json.dumps({"speed": 1.0, "segments": [[0.0, 10.0]]}), encoding="utf-8")
    (proyecto / "transcript.json").write_text(json.dumps(
        {"words": [{"text": "hola", "start": i * 0.5, "end": i * 0.5 + 0.4} for i in range(20)]}), encoding="utf-8")
    reelkit.preparar_letras(spec, proyecto)
    proc = subprocess.run([sys.executable, str(KIT / "reelkit.py"), "build"], cwd=proyecto, capture_output=True, text=True)
    assert proc.returncode == 0, proc.stderr + proc.stdout
    shutil.copyfile(clip_sintetico, proyecto / spec["footage"])
    destinos = red_hyperframes.observar([*HF, "render", ".", "--format", "png-sequence", "-o", "f", "--fps", "5",
                                         "--quiet"], cwd=proyecto, carpeta=tmp_path / "vigia")
    assert destinos + red_hyperframes.urls_externas(proyecto) == []
