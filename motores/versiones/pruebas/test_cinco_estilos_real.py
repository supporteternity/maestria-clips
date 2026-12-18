"""Tanda 3 §14: prueba LOCAL con un bruto real, 5 estilos × 5 versiones, todo con HyperFrames (sin simular nada).

Solo corre con MCLIPS_BRUTO_REAL=<carpeta de un bruto con original.* y transcripcion.json> (la de la app: datos/brutos/<id>).
Toma los primeros 35 s del bruto, los edita con los 5 estilos de serie medidos (reelkit + HyperFrames, sin escenas: 0
llamadas a Claude) y saca las 5 versiones de cada reel (ganchos dibujados por HyperFrames): 25 vídeos. Comprueba que
ninguna pareja de las 300 se parece con la huella amplia (8 fotogramas), que dentro de cada estilo tampoco con la de la
app (2 fotogramas) y que cada versión de un estilo lleva otro tono. No sube nada ni gasta créditos. Tarda: ~5 renders.
"""
from __future__ import annotations

import itertools
import json
import os
import subprocess
from pathlib import Path

import pytest

from comun import huella
from conftest import ID_MARCA, ID_TRABAJO, MOTORES, ejecutar_motor, hace_falta

BRUTO = os.environ.get("MCLIPS_BRUTO_REAL")
ESTILOS = ["albert-explosivo", "animationviral", "minecraft", "viral2", "edicion-claude-v2"]
SEGUNDOS = 35.0

pytestmark = pytest.mark.skipif(not BRUTO, reason="prueba real: pon MCLIPS_BRUTO_REAL=<carpeta de un bruto>")


def _trabajo(carpeta: Path, motor: str, entradas: dict[str, Path], opciones: dict) -> Path:
    (carpeta / "entrada").mkdir(parents=True)
    rel = {}
    for clave, origen in entradas.items():
        destino = carpeta / "entrada" / origen.name
        destino.write_bytes(origen.read_bytes())
        rel[clave] = f"entrada/{origen.name}"
    ruta = carpeta / "entrada.json"
    ruta.write_text(json.dumps({"version_contrato": 1, "trabajo_id": ID_TRABAJO, "motor": motor, "marca_id": ID_MARCA,
                                "entradas": rel, "opciones": opciones, "carpeta_salida": "salida/"}), encoding="utf-8")
    return ruta


def test_cinco_estilos_por_cinco_versiones_con_un_bruto_real(tmp_path):
    hace_falta("ffmpeg", "ffprobe", "npx")
    carpeta = Path(BRUTO)
    original = next(carpeta.glob("original.*"))
    palabras = json.loads((carpeta / "transcripcion.json").read_text(encoding="utf-8"))["palabras"]
    clip = tmp_path / "clip.mp4"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(original), "-t", str(SEGUNDOS), "-c:v", "libx264",
                    "-pix_fmt", "yuv420p", "-c:a", "aac", str(clip)], check=True)
    tr = tmp_path / "transcripcion.json"
    tr.write_text(json.dumps({"palabras": [p for p in palabras if p["fin"] <= SEGUNDOS]}, ensure_ascii=False), encoding="utf-8")

    todas: list[tuple[str, dict]] = []
    for slug in ESTILOS:
        spec = json.loads((MOTORES / "reelkit" / "estilos" / slug / "spec.json").read_text(encoding="utf-8"))
        spec["cta"]["keyword"] = "GUIA"
        sp = tmp_path / f"spec-{slug}.json"
        sp.write_text(json.dumps(spec, ensure_ascii=False), encoding="utf-8")
        entrada = _trabajo(tmp_path / f"reel-{slug}", "reelkit", {"video": clip, "transcripcion": tr, "spec": sp}, {})
        proc, res = ejecutar_motor("reelkit", entrada)
        assert proc.returncode == 0 and res["estado"] == "ok", (slug, json.dumps(res.get("error"), ensure_ascii=False)[-1500:])
        reel = entrada.parent / next(a["ruta"] for a in res["archivos"] if a["tipo"] == "video")
        entrada_v = _trabajo(tmp_path / f"versiones-{slug}", "versiones", {"video": reel},
                             {"titulo_texto": "Tres claves para vender más", "idioma": "es-ES"})
        proc, res = ejecutar_motor("versiones", entrada_v)
        assert proc.returncode == 0 and res["estado"] == "ok", (slug, proc.stderr[-1500:], res.get("error"))
        vs = res["datos"]["versiones"]
        assert len(vs) == 5, slug
        assert not any("se parecen" in a for a in res["avisos"]), (slug, res["avisos"])
        assert len({v["cambios"]["tono"] for v in vs}) == 5, slug
        for a, b in itertools.combinations(vs, 2):
            assert not huella.mismo_video(a["huella_dhash"], b["huella_dhash"]), (slug, a["numero"], b["numero"])
        todas += [(slug, v) for v in vs]

    assert len(todas) == 25
    cerca = []
    for (sa, a), (sb, b) in itertools.combinations(todas, 2):
        d = huella.distancia(a["huella_amplia"], b["huella_amplia"])
        if d <= huella.UMBRAL:
            cerca.append((sa, a["numero"], sb, b["numero"], d))
    distancias = sorted(huella.distancia(a["huella_amplia"], b["huella_amplia"]) for (_, a), (_, b) in itertools.combinations(todas, 2))
    print(f"\n300 parejas, huella amplia: mínima {distancias[0]:.1f}, mediana {distancias[150]:.1f}, máxima {distancias[-1]:.1f}")
    assert cerca == [], cerca
