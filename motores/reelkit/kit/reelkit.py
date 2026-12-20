#!/usr/bin/env python3
"""ReelKit — motor de reels estilo "editor de diseño" (talking head + páginas reales + subtítulos dopamínicos).

Uso (desde la carpeta del reel):
  python3 /ruta/reelkit/reelkit.py init  <carpeta>                      crea el proyecto HyperFrames con assets
  python3 /ruta/reelkit/reelkit.py example <carpeta>                    crea el reel APInex de ejemplo listo para build/render
  python3 /ruta/reelkit/reelkit.py prep  <video.mp4> [--speed 1.08]     corta silencios, acelera, transcribe
  python3 /ruta/reelkit/reelkit.py words                                lista palabras con tiempos (para el spec)
  python3 /ruta/reelkit/reelkit.py shot  <nombre> <url>                 captura una página real -> assets/shots/<nombre>.jpg
  python3 /ruta/reelkit/reelkit.py build                                spec.json -> index.html + compositions/
  python3 /ruta/reelkit/reelkit.py qa                                   hoja de contacto (1 cuadro cada 0.5 s)
  python3 /ruta/reelkit/reelkit.py render [nombre]                      check + render MP4 en renders/
"""
import json, os, re, shutil, subprocess, sys

KIT = os.path.dirname(os.path.abspath(__file__))
HF = ["npx", "--yes", "hyperframes@0.10.10"]


def _programa(cmd):
    # PARCHE Maestria Clips (F10 · Windows): npx es npx.cmd y CreateProcess solo añade «.exe» a un nombre suelto, así
    # que en Windows va la ruta completa (shutil.which mira PATHEXT). En macOS y Linux, igual que el original.
    if os.name == "nt" and cmd:
        return [shutil.which(cmd[0]) or cmd[0], *cmd[1:]]
    return cmd


def run(cmd, **kw):
    print("$", " ".join(cmd))
    return subprocess.run(_programa(cmd), check=True, **kw)


def need(tool):
    if not shutil.which(tool):
        sys.exit(f"Falta '{tool}'. Revisa INSTALL.md")


# ------------------------------------------------------------------ init
def cmd_init(dest):
    dest = os.path.abspath(dest)
    if not os.path.exists(os.path.join(dest, "index.html")):
        run(HF + ["init", dest, "--skip-skills"])
    # PARCHE Maestria Clips: el kit original también copiaba assets/sfx; aquí no hay efectos de sonido (sin derechos).
    for sub in ("3d",):
        shutil.copytree(os.path.join(KIT, "assets", sub), os.path.join(dest, "assets", sub), dirs_exist_ok=True)
    os.makedirs(os.path.join(dest, "assets", "shots"), exist_ok=True)
    spec = os.path.join(dest, "spec.json")
    if not os.path.exists(spec):
        shutil.copy(os.path.join(KIT, "examples", "spec.template.json"), spec)
    print(f"Proyecto listo en {dest}\nSiguiente: cd \"{dest}\" && python3 {KIT}/reelkit.py prep <tu_video.mp4>")


def cmd_example(dest):
    cmd_init(dest)
    dest = os.path.abspath(dest); ex = os.path.join(KIT, "examples", "apinex")
    shutil.copytree(os.path.join(ex, "assets"), os.path.join(dest, "assets"), dirs_exist_ok=True)
    for f in ("spec.json", "segments.json", "transcript.json"):
        shutil.copy(os.path.join(ex, f), os.path.join(dest, f))
    print(f"Ejemplo APInex listo en {dest}\nSiguiente: cd \"{dest}\" && python3 {KIT}/reelkit.py render apinex\n"
          f"Compáralo con {ex}/reel_apinex_final.mp4 (la música no viene: pon tu mp3 en assets/music.mp3 si quieres)")


# ------------------------------------------------------------------ prep: silence cut + speed + transcript
def detect_speech(src, noise=-35, min_sil=0.2, pad=0.06):
    p = subprocess.run(["ffmpeg", "-hide_banner", "-i", src, "-vn", "-af", f"silencedetect=noise={noise}dB:d={min_sil}", "-f", "null", "-"],
                       capture_output=True, text=True)
    # PARCHE Maestria Clips: el original ignoraba las horas de «Duration», rompía con «Duration: N/A» y no leía un
    # silence_start negativo (desemparejaba inicios y finales). Sin duración se usa el último «time=» de ffmpeg. Con -vn
    # no se decodifica la imagen: silencedetect solo mira el audio.
    starts = [float(x) for x in re.findall(r"silence_start: (-?[\d.]+)", p.stderr)]
    ends = [float(x) for x in re.findall(r"silence_end: (-?[\d.]+)", p.stderr)]
    hms = re.search(r"Duration: (\d+):(\d+):([\d.]+)", p.stderr) or \
        (re.findall(r"time=(\d+):(\d+):([\d.]+)", p.stderr) or [None])[-1]
    if hms is None:
        raise RuntimeError(f"detect_speech: ffmpeg no dio la duración de {src}")
    h, m, s_ = hms.groups() if hasattr(hms, "groups") else hms
    dur = 3600 * float(h) + 60 * float(m) + float(s_)
    segs, cur = [], 0.0
    for s, e in zip(starts, ends + [dur] * (len(starts) - len(ends))):
        if s - cur > 0.15:
            segs.append([round(max(0, cur - pad), 2), round(s + pad, 2)])
        cur = e
    if dur - cur > 0.15:
        segs.append([round(max(0, cur - pad), 2), round(dur, 2)])
    return segs


def cmd_prep(video, speed=1.08):
    need("ffmpeg")
    os.makedirs("assets", exist_ok=True)
    os.makedirs("input", exist_ok=True)
    raw = os.path.join("input", "raw" + os.path.splitext(video)[1])
    shutil.copy(video, raw)
    segs = detect_speech(raw)
    json.dump({"speed": speed, "segments": segs}, open("segments.json", "w"))
    parts, fc = [], []
    for i, (a, b) in enumerate(segs):
        fc.append(f"[0:v]trim={a}:{b},setpts=PTS-STARTPTS[v{i}];[0:a]atrim={a}:{b},asetpts=PTS-STARTPTS[a{i}]")
        parts.append(f"[v{i}][a{i}]")
    fc.append(f"{''.join(parts)}concat=n={len(segs)}:v=1:a=1[v][a]")
    fc.append(f"[v]setpts=PTS/{speed},scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,fps=30[vo];[a]atempo={speed}[ao]")
    run(["ffmpeg", "-v", "error", "-y", "-i", raw, "-filter_complex", ";".join(fc), "-map", "[vo]", "-map", "[ao]",
         "-c:v", "libx264", "-crf", "16", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "192k", "assets/talk_tight.mp4"])
    run(["ffmpeg", "-v", "error", "-y", "-i", raw, "-ar", "16000", "-ac", "1", "input/audio.wav"])
    model = os.environ.get("WHISPER_MODEL", "")
    if shutil.which("whisper-cli") and os.path.exists(model):
        run(["whisper-cli", "-m", model, "-l", "es", "-ml", "1", "-ojf", "-of", "transcript_raw", "-f", "input/audio.wav"])
        shutil.move("transcript_raw.json", "transcript.json")
    else:
        run(HF + ["transcribe", "input/audio.wav", "-l", "es", "-m", "large-v3", "--json"], stdout=open("transcript_hf.log", "w"))
        found = [f for f in ("transcript.json",) if os.path.exists(f)]
        if not found:
            sys.exit("No se generó transcript.json; revisa transcript_hf.log")
    print(f"OK  {len(segs)} segmentos de voz · velocidad {speed}x · ver palabras: python3 {KIT}/reelkit.py words")


# ------------------------------------------------------------------ words
def cmd_words():
    spec = json.load(open("spec.json")) if os.path.exists("spec.json") else {}
    data = json.load(open(spec.get("transcript", "transcript.json")))
    items = []
    if "transcription" in data:
        items = [(s["text"].strip(), s["offsets"]["from"] / 1000) for s in data["transcription"] if s["text"].strip()]
    else:
        seq = data.get("words", data) if isinstance(data, dict) else data
        items = [((s.get("text") or s.get("word")).strip(), float(s["start"])) for s in seq]
    line, out = [], []
    for w, t in items:
        line.append(f"{t:6.2f} {w}")
        if len(line) == 6:
            out.append("   ".join(line)); line = []
    if line:
        out.append("   ".join(line))
    print("Tiempos en el reloj ORIGINAL (úsalos tal cual en spec.json):\n" + "\n".join(out))


# ------------------------------------------------------------------ shot: real page capture
def cmd_shot(name, url, max_h=2400):
    need("ffmpeg")
    cap = os.path.join("captures", name)
    run(HF + ["capture", url, "-o", cap, "--json"], stdout=open(cap + ".log", "w"))
    full = os.path.join(cap, "screenshots", "full-page.png")
    if not os.path.exists(full):
        sys.exit(f"La captura falló, revisa {cap}.log (prueba otra URL de la misma marca, p. ej. docs)")
    os.makedirs("assets/shots", exist_ok=True)
    out = f"assets/shots/{name}.jpg"
    run(["ffmpeg", "-v", "error", "-y", "-i", full, "-vf", f"scale=1920:-1,crop=1920:'min(ih,{max_h})':0:0", "-q:v", "3", out])
    try:
        from PIL import Image, ImageDraw
        im = Image.open(out).convert("RGB"); d = ImageDraw.Draw(im)
        for y in range(0, im.height, 100):
            d.line([(0, y), (60, y)], fill="red", width=4); d.text((66, y), str(y), fill="red")
        for x in range(0, 1920, 100):
            d.line([(x, 0), (x, 40)], fill="magenta", width=4); d.text((x + 4, 44), str(x), fill="magenta")
        os.makedirs("captures/_grids", exist_ok=True)
        im.resize((960, im.height // 2)).save(f"captures/_grids/{name}.jpg", quality=80)
        grid = f"captures/_grids/{name}.jpg (coordenadas x2)"
    except ImportError:
        grid = "(instala Pillow para la cuadrícula de coordenadas)"
    print(f"OK  {out}\n    cuadrícula para elegir rects: {grid}")


# ------------------------------------------------------------------ build / qa / render
def cmd_build():
    sys.path.insert(0, os.path.join(KIT, "engine"))
    import build as B
    B.build("spec.json")


def cmd_qa():
    need("ffmpeg")
    cmd_build()
    r = subprocess.run(_programa(HF + ["snapshot", "--range", "0,999", "--every", "0.5", "--json"]), capture_output=True, text=True)
    try:
        d = json.loads(r.stdout)["outputDir"]
    except Exception:
        dur = float(re.search(r'data-duration="([\d.]+)"', open("index.html").read()).group(1))
        ts = ",".join(f"{t / 2:.1f}" for t in range(int(dur * 2)))
        d = json.loads(subprocess.run(_programa(HF + ["snapshot", "--at", ts, "--json"]), capture_output=True, text=True).stdout)["outputDir"]
    run(["ffmpeg", "-v", "error", "-y", "-pattern_type", "glob", "-i", f"{d}/frame-*.png",
         "-vf", "scale=200:-1,tile=14x4:padding=3:color=red", "-frames:v", "1", "qa_sheet.jpg"])
    print("OK  qa_sheet.jpg (revisa vacíos, textos encimados, márgenes de Instagram)")


def cmd_render(name="reel"):
    cmd_build()
    r = subprocess.run(_programa(HF + ["check", "--json"]), capture_output=True, text=True)
    if '"ok": false' in r.stdout or '"ok":false' in r.stdout:
        print(r.stdout[-3000:]); sys.exit("check con errores: corrígelos antes de renderizar")
    os.makedirs("renders", exist_ok=True)
    run(HF + ["render", ".", "-o", f"renders/{name}.mp4", "-q", "delivery", "--quiet"])
    p = subprocess.run(["ffmpeg", "-hide_banner", "-i", f"renders/{name}.mp4", "-af", "ebur128=peak=true", "-f", "null", "-"],
                       capture_output=True, text=True)
    lufs = re.findall(r"I:\s+(-?[\d.]+) LUFS", p.stderr)
    print(f"OK  renders/{name}.mp4  ·  {lufs[-1] if lufs else '?'} LUFS")


if __name__ == "__main__":
    a = sys.argv[1:]
    if not a or a[0] in ("-h", "--help"):
        print(__doc__); sys.exit(0)
    c = a[0]
    if c == "init": cmd_init(a[1])
    elif c == "example": cmd_example(a[1])
    elif c == "prep": cmd_prep(a[1], float(a[a.index("--speed") + 1]) if "--speed" in a else 1.08)
    elif c == "words": cmd_words()
    elif c == "shot": cmd_shot(a[1], a[2])
    elif c == "build": cmd_build()
    elif c == "qa": cmd_qa()
    elif c == "render": cmd_render(a[1] if len(a) > 1 else "reel")
    else: print(__doc__)
