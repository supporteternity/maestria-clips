"""Tabla de anchos por letra de las letras OFL del repo (motores/comun/letras), para partir subtítulos sin medir en el
navegador. La calcula este script una vez con fontTools (que no va a los Mac de los clientes) y se guarda en
motores/reelkit/kit/engine/anchos_letras.json; test_estilo_replica comprueba que sigue al día. Vive en pruebas/ porque
fontTools es solo de desarrollo (viene con weasyprint), no de los motores que se instalan.

    python3 motores/reelkit/pruebas/anchos_letras.py
"""
import json
from pathlib import Path

LETRAS = Path(__file__).resolve().parents[2] / "comun" / "letras"
SALIDA = Path(__file__).resolve().parents[1] / "kit" / "engine" / "anchos_letras.json"
# Lo que sale en los subtítulos en español y lenguas cercanas; lo demás se mide con la media de las letras.
ALFABETO = ("".join(chr(c) for c in range(32, 127)) + "¡¿ÁÉÍÓÚÜÑáéíóúüñÀÈÌÒÙàèìòùÂÊÎÔÛâêîôûÄËÏÖäëïöÇç€")


def calcular():
    """{"alfabeto": ..., "familias": {familia: {peso: [ancho en milésimas de em por letra del alfabeto]}}}."""
    from fontTools.ttLib import TTFont  # noqa: PLC0415 (solo al regenerar la tabla)

    indice = json.loads((LETRAS / "letras.json").read_text(encoding="utf-8"))
    familias = {}
    for familia, datos in indice["familias"].items():
        familias[familia] = {}
        for peso in datos["pesos"]:
            f = TTFont(LETRAS / datos["slug"] / f"{peso}-latin.woff2")
            cmap, hmtx, em = f.getBestCmap(), f["hmtx"], f["head"].unitsPerEm
            familias[familia][str(peso)] = [round(1000 * hmtx[cmap[ord(c)]][0] / em) if ord(c) in cmap else None
                                            for c in ALFABETO]
    return {"alfabeto": ALFABETO, "familias": familias}


if __name__ == "__main__":
    SALIDA.write_text(json.dumps(calcular(), ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
