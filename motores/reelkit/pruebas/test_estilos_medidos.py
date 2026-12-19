"""Los 5 estilos medidos que vienen con la app (fase 5 del plan v2): Albert explosivo, Animationviral, Minecraft, Viral2 y
Edición Claude v2, pasados de su estilo.md (repo crear-videos-pro) al spec.json de reelkit.

Cada spec es como el de serie (sin escenas, sin relleno, la palabra la pone la persona) y usa solo el vocabulario de
réplica (kit/engine/estilo.py): lo que lee el motor es exactamente lo que dice el spec, sin valores acotados en silencio.
Lo que el estilo hace y reelkit no, va escrito en `_nota` («No reflejado: …»). Se construye el proyecto HyperFrames de
cada uno (`reelkit.py build`, sin render)."""
from __future__ import annotations

import json
import subprocess
import sys

import pytest

from conftest import MOTORES, hace_falta
from reelkit import ejecutar, sfx

KIT = MOTORES / "reelkit" / "kit"
sys.path.insert(0, str(KIT / "engine"))
import estilo  # noqa: E402

ESTILOS = MOTORES / "reelkit" / "estilos"
# slug -> (letra, acento) medidos en su estilo.md
MEDIDOS = {
    "albert-explosivo": ("Inter", "#299046"),
    "animationviral": ("Montserrat", "#2DD5F0"),
    "minecraft": ("Montserrat", "#F8F850"),
    "viral2": ("Oswald", "#C4735C"),
    "edicion-claude-v2": ("Inter", "#0050E0"),
}


def y_segura(c: dict) -> int:
    return min(c["y"], estilo.ZONA_SEGURA - estilo.alto_subtitulo(c["size"], c["lines"]))


def leer(slug: str) -> dict:
    return json.loads((ESTILOS / slug / "spec.json").read_text(encoding="utf-8"))


@pytest.mark.parametrize("slug", MEDIDOS)
def test_es_un_estilo_de_serie_sin_relleno(slug):
    spec = leer(slug)
    assert spec["scenes"] == [] and "teaser" not in spec and "music" not in spec
    assert spec["cta"]["keyword"] == "PALABRA"
    # el cierre cabe sin encoger los tiempos del spec (adaptar_spec): dm_at + margen <= desde_el_final
    assert spec["cta"]["desde_el_final"] >= spec["cta"]["dm_at"] + ejecutar.MARGEN_FINAL
    assert (spec["footage"], spec["segments"], spec["transcript"]) == ("assets/talk_tight.mp4", "segments.json",
                                                                       "transcript.json")
    assert "No reflejado" in spec["_nota"]
    for c in ("accent", "good", "bad", "ink"):
        assert spec["brand"][c].startswith("#") and len(spec["brand"][c]) == 7


@pytest.mark.parametrize("slug", MEDIDOS)
def test_el_motor_lee_lo_medido_sin_acotar(slug):
    spec = leer(slug)
    letra, acento = MEDIDOS[slug]
    assert spec["look"]["font"] == letra and spec["brand"]["accent"] == acento
    E = estilo.leer(spec)
    assert E["font"] == letra
    # Única excepción (diseño 2026-12-18 §3.2): el motor sube el subtítulo a la zona segura (nada por debajo de 1330).
    assert E["caption"] == {**spec["look"]["caption"], "y": y_segura(spec["look"]["caption"])}
    assert E["auto"] == spec["presenter"]["auto"]
    assert E["trans"] == {"intro": None, **spec["transitions"]}
    assert E["hook"] == spec["hook"]
    a = spec["audio"]
    assert E["audio"] == {k: a[k] for k in ("whoosh", "pop", "riser", "impact")}


def test_los_cinco_son_distintos():
    vistos = {json.dumps({k: v for k, v in leer(s).items() if k != "_nota"}, sort_keys=True) for s in MEDIDOS}
    assert len(vistos) == len(MEDIDOS)


@pytest.mark.parametrize("slug", MEDIDOS)
def test_se_construye_con_su_aspecto(slug, tmp_path):
    hace_falta("ffmpeg")
    spec = leer(slug)
    spec["cta"]["keyword"] = "GUIA"
    spec["cta"]["t"] = 30.0
    (tmp_path / "assets").mkdir()
    (tmp_path / "spec.json").write_text(json.dumps(spec), encoding="utf-8")
    (tmp_path / "segments.json").write_text(json.dumps({"speed": 1.08, "segments": [[0.0, 36.0]]}), encoding="utf-8")
    palabras = [{"text": f"palabra{i}", "start": i * 0.5, "end": i * 0.5 + 0.4} for i in range(70)]
    (tmp_path / "transcript.json").write_text(json.dumps({"words": palabras}), encoding="utf-8")
    sfx.generar(tmp_path / "assets" / "sfx")
    proc = subprocess.run([sys.executable, str(KIT / "reelkit.py"), "build"], cwd=tmp_path, capture_output=True, text=True)
    assert proc.returncode == 0, proc.stderr + proc.stdout
    index = (tmp_path / "index.html").read_text(encoding="utf-8")
    caps = (tmp_path / "compositions" / "captions.html").read_text(encoding="utf-8")
    c = spec["look"]["caption"]
    assert f"font-family:'{spec['look']['font']}'" in caps
    assert f"top:auto; bottom:{1920 - y_segura(c) - estilo.alto_subtitulo(c['size'], c['lines'])}px" in caps and f"font-size:{c['size']}px" in caps
    assert spec["brand"]["accent"] in caps
    assert 'id="hook"' in index
    todo = index + "".join(p.read_text(encoding="utf-8") for p in (tmp_path / "compositions").glob("*.html"))
    assert ">GUIA<" in todo  # la palabra del cierre (caja o texto)
    assert ("#prog { display:none; }" in index) is (spec["look"].get("progress") is not True)
