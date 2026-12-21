"""Efectos de sonido propios de Maestria Clips (2026-12-14).

Los efectos del kit original no tenían derechos y no se copiaron (P5). Estos se sintetizan con ffmpeg (`aevalsrc`):
son nuestros, salen iguales en cualquier equipo y no hace falta red ni dependencias nuevas.

    generar(carpeta) -> lista de los archivos que ha creado (los que ya estaban no se rehacen)

EFECTOS: nombre -> (archivo, segundo del golpe dentro del archivo, volumen base). `build_audio` coloca cada efecto para
que su golpe caiga en el instante del corte, la palabra o la transición.
"""
from __future__ import annotations

import hashlib
import json
import re
import shutil
import subprocess
import wave
from pathlib import Path

FRECUENCIA = 44100
PICO_DB = -3.0
N = "(random(0)*2-1)"


def _campana(centro: float, ancho: float) -> str:
    return f"exp(-pow((t-{centro})/{ancho},2))"


# nombre: (archivo, golpe_s, volumen, duración_s, expresión, filtros)
_RECETAS = {
    "whoosh_1": ("whoosh_1.wav", 0.30, 0.6, 0.70, f"{N}*{_campana(0.30, 0.10)}", "highpass=f=300,lowpass=f=4000"),
    "whoosh_2": ("whoosh_2.wav", 0.25, 0.6, 0.55, f"{N}*{_campana(0.25, 0.07)}", "highpass=f=500,lowpass=f=6000"),
    "whoosh_3": ("whoosh_3.wav", 0.35, 0.6, 0.80, f"{N}*{_campana(0.35, 0.14)}", "highpass=f=200,lowpass=f=2500"),
    "whoosh_suave": ("whoosh_suave.wav", 0.28, 0.45, 0.65, f"{N}*{_campana(0.28, 0.12)}",
                     "highpass=f=400,lowpass=f=2200"),
    "pop": ("pop.wav", 0.01, 0.5, 0.15, "sin(2*PI*(700*t-1500*t*t))*exp(-t/0.04)*min(1,t/0.002)", None),
    "click": ("click.wav", 0.003, 0.7, 0.06, f"{N}*exp(-t/0.004)", "highpass=f=2000"),
    "ding": ("ding.wav", 0.01, 0.6, 1.40,
             "(sin(2*PI*1318*t)+0.4*sin(2*PI*2637*t)+0.2*sin(2*PI*3955*t))*exp(-t/0.35)*min(1,t/0.003)", None),
    "impact": ("impact.wav", 0.02, 0.7, 1.00,
               f"sin(2*PI*(90*t-30*t*t))*exp(-t/0.25)+0.6*{N}*exp(-t/0.03)", "lowpass=f=3000"),
    "riser": ("riser.wav", 1.18, 0.45, 1.25,
              f"(0.5*{N}+sin(2*PI*(200*t+400*t*t)))*pow(t/1.2,2)*lt(t,1.2)", "lowpass=f=5000"),
    "glitch": ("glitch.wav", 0.02, 0.4, 0.35,
               f"(0.6*sgn(sin(2*PI*220*t))*lt(mod(t,0.06),0.03)+{N}*lt(mod(t,0.045),0.012))*exp(-t/0.2)", None),
    "sparkle": ("sparkle.wav", 0.15, 0.4, 0.70,
                "sin(2*PI*2093*t)*exp(-t/0.15)+gte(t,0.07)*sin(2*PI*2637*(t-0.07))*exp(-(t-0.07)/0.15)"
                "+gte(t,0.14)*sin(2*PI*3136*(t-0.14))*exp(-(t-0.14)/0.2)", None),
    "typing": ("typing.wav", 0.003, 0.3, 0.50, f"{N}*exp(-mod(t,0.085)/0.005)", "highpass=f=1500"),
}

EFECTOS = {nombre: (archivo, golpe, vol) for nombre, (archivo, golpe, vol, *_resto) in _RECETAS.items()}

_EXACTO = ["-fflags", "+bitexact", "-flags:a", "+bitexact", "-map_metadata", "-1"]


def _ffmpeg(args: list[str]) -> str:
    proc = subprocess.run(["ffmpeg", "-hide_banner", "-nostdin", "-y", *args], capture_output=True, text=True)
    if proc.returncode != 0:
        raise RuntimeError(f"ffmpeg falló al generar un efecto: {proc.stderr.strip()[-800:]}")
    return proc.stderr


def _crear(destino: Path, duracion: float, expresion: str, filtros: str | None) -> None:
    crudo = destino.with_suffix(".crudo.wav")
    fuente = f"aevalsrc='{expresion}':s={FRECUENCIA}:d={duracion}"
    cadena = ["-af", filtros] if filtros else []
    _ffmpeg(["-f", "lavfi", "-i", fuente, *cadena, "-ac", "1", "-c:a", "pcm_s16le", *_EXACTO, str(crudo)])
    try:
        medido = _ffmpeg(["-i", str(crudo), "-af", "volumedetect", "-f", "null", "-"])
        pico = float(re.search(r"max_volume: (-?[\d.]+) dB", medido).group(1))
        _ffmpeg(["-i", str(crudo), "-af", f"volume={PICO_DB - pico:.2f}dB", "-c:a", "pcm_s16le", *_EXACTO,
                 str(destino)])
    finally:
        crudo.unlink(missing_ok=True)


def generar(carpeta: Path) -> list[str]:
    carpeta = Path(carpeta)
    carpeta.mkdir(parents=True, exist_ok=True)
    hechos = []
    for nombre, (archivo, _golpe, _vol, duracion, expresion, filtros) in _RECETAS.items():
        destino = carpeta / archivo
        if destino.is_file():
            continue
        _crear(destino, duracion, expresion, filtros)
        hechos.append(nombre)
    return hechos


# ------------------------------------------------------------------ biblioteca (Fase 7 · R3, 2026-12-20)
# Varios sonidos por tipo (whoosh, pop, impact, riser, click) para `audio.sfx_eventos`, guardados en el repo
# (kit/assets/sfx, con manifest.json y LICENCIA.md). Son nuestros: se sintetizan aquí con numpy (ruido con semilla fija),
# sin muestras de nadie, y se dedican al dominio público (CC0). `python3 -m reelkit.sfx biblioteca` los rehace igual.
BIBLIOTECA = Path(__file__).resolve().parent / "kit" / "assets" / "sfx"
ORIGEN = "propio: sintetizado con numpy en motores/reelkit/sfx.py (receta «{}»)"
LICENCIA = "CC0-1.0"


def _biblioteca_recetas():
    import numpy as np

    sr = FRECUENCIA

    def t_de(d):
        return np.arange(int(sr * d)) / sr

    def ruido(d, semilla):
        return np.random.default_rng(semilla).standard_normal(int(sr * d))

    def banda(x, lo, hi):  # filtro paso banda por FFT (sin scipy)
        f = np.fft.rfft(x)
        fr = np.fft.rfftfreq(len(x), 1 / sr)
        f[(fr < lo) | (fr > hi)] = 0
        return np.fft.irfft(f, len(x))

    def whoosh(d, golpe, ancho, lo, hi, semilla):
        t = t_de(d)
        env = np.exp(-((t - golpe) / ancho) ** 2)
        grave, agudo = banda(ruido(d, semilla), lo, hi / 2), banda(ruido(d, semilla + 1), hi / 4, hi)
        sube = np.clip(t / golpe, 0, 1)  # el aire pasa de grave a agudo hasta el golpe y vuelve: sensación de paso
        return env * ((1 - sube) * grave + sube * agudo)

    def pop(f0, f1, tau, d=0.16):
        t = t_de(d)
        fase = 2 * np.pi * (f0 * t + (f1 - f0) * t * t / (2 * d))
        return np.sin(fase) * np.exp(-t / tau) * np.minimum(1, t / 0.002)

    def click(lo, tau, semilla, d=0.06):
        t = t_de(d)
        return banda(ruido(d, semilla), lo, 12000) * np.exp(-t / tau)

    def impact(f0, f1, tau, semilla, d=1.0):
        t = t_de(d)
        fase = 2 * np.pi * (f0 * t + (f1 - f0) * t * t / (2 * d))
        return (np.sin(fase) * np.exp(-t / tau) + 0.5 * banda(ruido(d, semilla), 60, 3000) * np.exp(-t / 0.025)
                + 0.15 * banda(ruido(d, semilla + 1), 30, 200) * np.exp(-t / (tau * 1.5)))

    def riser(d, f0, f1, semilla):
        t = t_de(d)
        sube = (t / d) ** 2
        fase = 2 * np.pi * (f0 * t + (f1 - f0) * t * t / (2 * d))
        return sube * (0.6 * banda(ruido(d, semilla), 300, 6000) + 0.5 * np.sin(fase)) * (t < d - 0.01)

    # archivo: (tipo, golpe_s, muestras)
    return {
        "whoosh-01.wav": ("whoosh", 0.30, whoosh(0.70, 0.30, 0.10, 250, 5000, 11)),
        "whoosh-02.wav": ("whoosh", 0.22, whoosh(0.50, 0.22, 0.06, 500, 8000, 21)),
        "whoosh-03.wav": ("whoosh", 0.38, whoosh(0.85, 0.38, 0.15, 150, 3000, 31)),
        "whoosh-04.wav": ("whoosh", 0.26, whoosh(0.60, 0.26, 0.08, 350, 6500, 41)),
        "pop-01.wav": ("pop", 0.005, pop(900, 350, 0.035)),
        "pop-02.wav": ("pop", 0.005, pop(650, 260, 0.045)),
        "pop-03.wav": ("pop", 0.005, pop(1200, 500, 0.028)),
        "impact-01.wav": ("impact", 0.01, impact(95, 40, 0.25, 51)),
        "impact-02.wav": ("impact", 0.01, impact(70, 32, 0.35, 61)),
        "impact-03.wav": ("impact", 0.01, impact(120, 55, 0.18, 71, d=0.8)),
        "riser-01.wav": ("riser", 1.19, riser(1.2, 200, 900, 81)),
        "riser-02.wav": ("riser", 1.59, riser(1.6, 150, 1200, 91)),
        "click-01.wav": ("click", 0.002, click(2000, 0.004, 101)),
        "click-02.wav": ("click", 0.002, click(3500, 0.003, 111)),
        "click-03.wav": ("click", 0.002, click(1200, 0.006, 121)),
    }


def _escribir_wav(destino: Path, x) -> None:
    import numpy as np

    n = len(x)
    rampa = np.ones(n)
    k = min(n // 2, int(FRECUENCIA * 0.002))  # 2 ms de fundido a cada lado: sin chasquido al empezar o acabar
    rampa[:k] = np.linspace(0, 1, k)
    rampa[n - k:] = np.linspace(1, 0, k)
    x = x * rampa
    x = x / np.max(np.abs(x)) * 10 ** (PICO_DB / 20)
    datos = np.round(x * 32767).astype("<i2").tobytes()
    with wave.open(str(destino), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(FRECUENCIA)
        w.writeframes(datos)


def sha256(ruta: Path) -> str:
    return hashlib.sha256(Path(ruta).read_bytes()).hexdigest()


def construir_biblioteca(carpeta: Path = BIBLIOTECA) -> dict:
    """Rehace los .wav propios y manifest.json de la biblioteca en `carpeta`; los de terceros con licencia (Kenney, CC0) que
    ya estén en su manifiesto y en la carpeta se conservan tal cual. Devuelve el manifiesto."""
    carpeta = Path(carpeta)
    carpeta.mkdir(parents=True, exist_ok=True)
    try:
        previos = json.loads((carpeta / "manifest.json").read_text(encoding="utf-8"))["sonidos"]
    except (OSError, ValueError, KeyError):
        previos = []
    terceros = [s for s in previos if not str(s.get("origen", "")).startswith("propio") and (carpeta / s["archivo"]).is_file()]
    sonidos = []
    for archivo, (tipo, golpe, x) in _biblioteca_recetas().items():
        _escribir_wav(carpeta / archivo, x)
        sonidos.append({"archivo": archivo, "nombre": archivo[:-4], "tipo": tipo,
                        "duracion_s": round(len(x) / FRECUENCIA, 3), "golpe_s": golpe, "licencia": LICENCIA,
                        "origen": ORIGEN.format(archivo[:-4]), "sha256": sha256(carpeta / archivo)})
    manifiesto = {"version": 1, "formato": "wav mono 44,1 kHz 16 bits, pico −3 dBFS", "sonidos": sonidos + terceros}
    (carpeta / "manifest.json").write_text(json.dumps(manifiesto, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    return manifiesto


def copiar_biblioteca(destino: Path, origen: Path = BIBLIOTECA) -> list[str]:
    """Copia a `destino` (assets/sfx del proyecto) el manifiesto y los sonidos cuyo sha256 coincide con él."""
    destino = Path(destino)
    destino.mkdir(parents=True, exist_ok=True)
    manifiesto = json.loads((origen / "manifest.json").read_text(encoding="utf-8"))
    buenos = []
    for s in manifiesto["sonidos"]:
        ruta = origen / s["archivo"]
        if s.get("licencia") == LICENCIA and ruta.is_file() and sha256(ruta) == s["sha256"]:
            shutil.copyfile(ruta, destino / s["archivo"])
            buenos.append(s)
    (destino / "manifest.json").write_text(json.dumps({**manifiesto, "sonidos": buenos}, ensure_ascii=False),
                                           encoding="utf-8")
    return [s["archivo"] for s in buenos]


if __name__ == "__main__":
    import sys

    if sys.argv[1:] == ["biblioteca"]:
        m = construir_biblioteca()
        print(f"{len(m['sonidos'])} sonidos en {BIBLIOTECA}")
