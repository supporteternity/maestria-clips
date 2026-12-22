"""El kit de reelkit copiado dentro del repositorio (decisión P5 del dueño).

Reglas: sin efectos de sonido sin derechos (solo la biblioteca CC0 propia de assets/sfx, Fase 7), sin ejemplos pesados (examples/apinex) y sin la
ruta personal de quien hizo el ejemplo. El kit se parchea solo en estos sitios: `cmd_init` (ya no copia sfx), los inicios de los subtítulos (`caption_scene`: ver su prueba, R3-11), la persona a pantalla completa cuando el spec no tiene escenas (`build`, R3-11), `build_audio` (no pone etiquetas <audio> de
archivos que no existen), el pill del DM de la escena CTA (`data-layout-ignore`: ver su prueba), los textos de la escena CTA (escapados: ver su prueba), los textos normales de las capas de `layers.py` (escapados salvo los campos HTML de spec.md: ver test_textos_de_escenas.py; sus valores de etiqueta, cadenas de la animación y números: ver test_valores_de_escenas.py; los campos HTML de spec.md solo admiten <b> y <span>: `core.html_limitado`, ver test_campos_html.py), el vocabulario de réplica de los estilos copiados (`engine/estilo.py`, 2026-12-14: ver test_estilo_replica.py) y `detect_speech`
(horas, «Duration: N/A», silence_start negativo y `-vn`: ver sus pruebas, A4 del 2026-12-10 y auditoría del 20-dic) las letras locales en la página (`build`, assets/fonts/letras.css, regla 2: ver test_letras_locales.py) y `_programa` (F10 · Windows: npx.cmd con su ruta completa; ver comun/pruebas/test_windows.py).
"""
from __future__ import annotations

import importlib.util
import json
import subprocess
import sys
from pathlib import Path

import pytest

from conftest import MOTORES, hace_falta

KIT = MOTORES / "reelkit" / "kit"


def cargar(ruta: Path, nombre: str):
    spec = importlib.util.spec_from_file_location(nombre, ruta)
    modulo = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(modulo)
    return modulo


def test_el_kit_copiado_trae_lo_necesario():
    for ruta in ("reelkit.py", "engine/build.py", "engine/core.py", "engine/layers.py", "engine/bg.py",
                 "assets/3d/key3d.webm", "examples/spec.template.json", "skill/reel-maestria/SKILL.md"):
        assert (KIT / ruta).is_file(), f"falta {ruta} en el kit copiado"


def test_el_kit_copiado_no_trae_sonidos_ni_ejemplos_pesados():
    # Fase 7 · R3 (20-dic): los únicos sonidos son los de la biblioteca propia (assets/sfx), cada uno en su manifiesto con
    # licencia CC0 (los del kit original siguen fuera: sin derechos). El sha256 lo mira test_sfx.py.
    assert not (KIT / "examples" / "apinex").exists()
    grandes = [str(p.relative_to(KIT)) for p in KIT.rglob("*") if p.is_file() and p.stat().st_size > 2_000_000]
    assert grandes == []
    manifiesto = json.loads((KIT / "assets" / "sfx" / "manifest.json").read_text(encoding="utf-8"))
    con_licencia = {f"assets/sfx/{s['archivo']}" for s in manifiesto["sonidos"] if s["licencia"] == "CC0-1.0"}
    sonidos = {str(p.relative_to(KIT)) for p in KIT.rglob("*") if p.suffix.lower() in {".mp3", ".wav", ".aiff", ".m4a", ".ogg"}}
    assert sonidos == con_licencia


def test_el_kit_copiado_no_lleva_rutas_personales():
    con_ruta = []
    for p in KIT.rglob("*"):
        if p.is_file() and p.suffix.lower() in {".py", ".json", ".md", ".html", ".txt"}:
            if "/Users/" in p.read_text(encoding="utf-8", errors="ignore"):
                con_ruta.append(str(p.relative_to(KIT)))
    assert con_ruta == []


def test_init_del_kit_no_copia_sfx_pero_si_la_llave_3d(tmp_path, monkeypatch):
    rk = cargar(KIT / "reelkit.py", "kit_init")

    def init_falso(cmd, **kw):  # sustituye a `hyperframes init` (sin red)
        carpeta = Path(cmd[cmd.index("init") + 1])
        (carpeta / "assets").mkdir(parents=True, exist_ok=True)
        (carpeta / "index.html").write_text("<html></html>", encoding="utf-8")

    monkeypatch.setattr(rk, "run", init_falso)
    destino = tmp_path / "proyecto"
    rk.cmd_init(str(destino))
    assert not (destino / "assets" / "sfx").exists()
    assert (destino / "assets" / "3d" / "key3d.webm").is_file()
    assert (destino / "assets" / "shots").is_dir()
    assert json.loads((destino / "spec.json").read_text(encoding="utf-8"))["scenes"]


def test_build_sin_sfx_no_pone_audios_de_archivos_que_no_existen(tmp_path):
    hace_falta("ffmpeg")
    (tmp_path / "assets" / "shots").mkdir(parents=True)
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "testsrc=size=1920x2400", "-frames:v", "1",
                    str(tmp_path / "assets" / "shots" / "producto.jpg")], check=True)
    spec = json.loads((KIT / "examples" / "spec.template.json").read_text(encoding="utf-8"))
    spec.pop("music", None)
    (tmp_path / "spec.json").write_text(json.dumps(spec), encoding="utf-8")
    (tmp_path / "segments.json").write_text(json.dumps({"speed": 1.08, "segments": [[0.0, 30.0]]}), encoding="utf-8")
    palabras = [{"text": f"palabra{i}", "start": i * 0.5, "end": i * 0.5 + 0.4} for i in range(50)]
    (tmp_path / "transcript.json").write_text(json.dumps({"words": palabras}), encoding="utf-8")
    proc = subprocess.run([sys.executable, str(KIT / "reelkit.py"), "build"], cwd=tmp_path, capture_output=True, text=True)
    assert proc.returncode == 0, proc.stderr
    html = (tmp_path / "index.html").read_text(encoding="utf-8")
    assert "assets/sfx/" not in html
    # Regla 2: GSAP va en línea desde motores/comun/vendor, sin pedir nada a un CDN.
    assert "cdn.jsdelivr" not in html and "<script src=\"http" not in html
    assert "GSAP 3.15.0" in html


def test_el_pill_del_dm_no_entra_en_el_check_de_maquetacion(tmp_path):
    """`hyperframes check` mide el pill a media animación de entrada (escala <1) contra su texto a tamaño real y da un
    clipped_text falso en cualquier vídeo con CTA (hallazgo 7 del ensayo). El pill va marcado como el resto de adornos animados."""
    hace_falta("ffmpeg")
    (tmp_path / "assets" / "shots").mkdir(parents=True)
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "testsrc=size=1920x2400", "-frames:v", "1",
                    str(tmp_path / "assets" / "shots" / "producto.jpg")], check=True)
    spec = json.loads((KIT / "examples" / "spec.template.json").read_text(encoding="utf-8"))
    spec.pop("music", None)
    (tmp_path / "spec.json").write_text(json.dumps(spec), encoding="utf-8")
    (tmp_path / "segments.json").write_text(json.dumps({"speed": 1.08, "segments": [[0.0, 40.0]]}), encoding="utf-8")
    palabras = [{"text": "hola", "start": i * 0.5, "end": i * 0.5 + 0.4} for i in range(70)]
    (tmp_path / "transcript.json").write_text(json.dumps({"words": palabras}), encoding="utf-8")
    proc = subprocess.run([sys.executable, str(KIT / "reelkit.py"), "build"], cwd=tmp_path, capture_output=True, text=True)
    assert proc.returncode == 0, proc.stderr
    construido = "".join(p.read_text(encoding="utf-8") for p in tmp_path.rglob("*.html"))
    assert '<span id="dm-pill" data-layout-ignore>' in construido


def test_el_cierre_escapa_la_palabra_la_etiqueta_y_el_texto_del_dm(tmp_path):
    """La palabra del cierre la escribe la persona (o Claude) y entraba tal cual en el HTML del render: un «<» o un «&»
    rompían la escena y una etiqueta se ejecutaba en el navegador del render (seguridad A8, con el sí del dueño el 12-dic)."""
    hace_falta("ffmpeg")
    (tmp_path / "assets" / "shots").mkdir(parents=True)
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "testsrc=size=1920x2400", "-frames:v", "1",
                    str(tmp_path / "assets" / "shots" / "producto.jpg")], check=True)
    spec = json.loads((KIT / "examples" / "spec.template.json").read_text(encoding="utf-8"))
    spec.pop("music", None)
    spec["cta"]["keyword"] = 'A&B<img src=x onerror="alert(1)">'
    spec["cta"]["label"] = "<b>Di:</b>"
    spec["cta"]["dm_text"] = "te lo mando <script>alert(2)</script>"
    (tmp_path / "spec.json").write_text(json.dumps(spec), encoding="utf-8")
    (tmp_path / "segments.json").write_text(json.dumps({"speed": 1.08, "segments": [[0.0, 40.0]]}), encoding="utf-8")
    palabras = [{"text": "hola", "start": i * 0.5, "end": i * 0.5 + 0.4} for i in range(70)]
    (tmp_path / "transcript.json").write_text(json.dumps({"words": palabras}), encoding="utf-8")
    proc = subprocess.run([sys.executable, str(KIT / "reelkit.py"), "build"], cwd=tmp_path, capture_output=True, text=True)
    assert proc.returncode == 0, proc.stderr
    construido = "".join(p.read_text(encoding="utf-8") for p in tmp_path.rglob("*.html"))
    assert '<span class="chip">A&amp;B&lt;img src=x onerror=&quot;alert(1)&quot;&gt;</span>' in construido
    assert "&lt;b&gt;Di:&lt;/b&gt;" in construido
    assert "te lo mando &lt;script&gt;alert(2)&lt;/script&gt;" in construido
    assert "<img src=x" not in construido and "<script>alert(2)" not in construido and "<b>Di:" not in construido


def test_buscar_kit_sin_variable_usa_el_kit_copiado(monkeypatch):
    motor = cargar(MOTORES / "reelkit" / "ejecutar.py", "motor_reelkit_kit")
    monkeypatch.delenv("MCLIPS_REELKIT", raising=False)
    assert motor.buscar_kit() == KIT


def test_buscar_kit_con_variable_mala_sigue_dando_error(monkeypatch, tmp_path):
    motor = cargar(MOTORES / "reelkit" / "ejecutar.py", "motor_reelkit_kit2")
    monkeypatch.setenv("MCLIPS_REELKIT", str(tmp_path / "no-existe"))
    with pytest.raises(motor.motor.ErrorMotor):
        motor.buscar_kit()


class _Proc:
    def __init__(self, stderr: str):
        self.stderr, self.stdout, self.returncode = stderr, "", 0


def _detectar(monkeypatch, stderr: str):
    rk = cargar(KIT / "reelkit.py", "kit_detect")
    monkeypatch.setattr(rk.subprocess, "run", lambda *a, **k: _Proc(stderr))
    return rk.detect_speech("clip.mp4")


def test_detect_speech_cuenta_las_horas(monkeypatch):
    segs = _detectar(monkeypatch, "  Duration: 01:02:03.50, start: 0.000000, bitrate: 1 kb/s\n")
    assert segs == [[0.0, 3723.5]]


def test_detect_speech_con_duracion_na_usa_el_tiempo_leido(monkeypatch):
    stderr = ("  Duration: N/A, start: 0.000000, bitrate: N/A\n"
              "[silencedetect @ 0x1] silence_start: 4\n[silencedetect @ 0x1] silence_end: 5 | silence_duration: 1\n"
              "size=N/A time=00:00:09.00 bitrate=N/A speed= 100x\n")
    assert _detectar(monkeypatch, stderr) == [[0.0, 4.06], [4.94, 9.0]]


def test_detect_speech_lee_un_silence_start_negativo(monkeypatch):
    stderr = ("  Duration: 00:00:10.00, start: 0.000000, bitrate: 1 kb/s\n"
              "[silencedetect @ 0x1] silence_start: -0.0213\n[silencedetect @ 0x1] silence_end: 1.5 | silence_duration: 1.52\n"
              "[silencedetect @ 0x1] silence_start: 6\n[silencedetect @ 0x1] silence_end: 7 | silence_duration: 1\n")
    # Sin leer el negativo, los inicios y los finales se desemparejaban y el primer tramo empezaba en el segundo 0.
    assert _detectar(monkeypatch, stderr) == [[1.44, 6.06], [6.94, 10.0]]


@pytest.fixture(scope="module")
def voz_con_silencio(tmp_path_factory):
    """3 s de tono, 1 s de silencio y 2 s de tono, con imagen (la que ya no hace falta decodificar)."""
    hace_falta("ffmpeg")
    ruta = tmp_path_factory.mktemp("voz") / "voz.mp4"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "testsrc=size=320x240:rate=30:duration=6",
                    "-f", "lavfi", "-i", "sine=frequency=300:duration=6",
                    "-af", "volume='if(between(t,3,4),0,1)':eval=frame", "-shortest", "-c:v", "libx264", "-c:a", "aac",
                    str(ruta)], check=True)
    return ruta


def test_detect_speech_no_decodifica_la_imagen_y_da_lo_mismo(monkeypatch, voz_con_silencio):
    """Auditoría 20-dic §6.12: silencedetect solo mira el audio; con `-vn` ffmpeg no decodifica el vídeo entero."""
    rk = cargar(KIT / "reelkit.py", "kit_detect_vn")
    comandos = []
    real = rk.subprocess.run
    monkeypatch.setattr(rk.subprocess, "run", lambda cmd, *a, **k: (comandos.append(cmd), real(cmd, *a, **k))[1])
    segs = rk.detect_speech(str(voz_con_silencio))
    assert "-vn" in comandos[0]
    assert segs == [[0, 3.08], [3.96, 6.0]], segs  # lo mismo que sin -vn (medido antes del cambio)


def test_la_caida_del_confeti_no_toca_su_salida(tmp_path):
    """`hyperframes check` da `gsap_relative_value_second_writer` (error) si la caída del confeti (`y:"+=260"`) empieza
    mientras su salida sigue activa. Empezaban justo en el mismo instante y, con el redondeo a 3 decimales, inicio + 0,55
    quedaba una milésima por encima del inicio de la caída para algunos `reveal` (validar falló con una muestra de 14 s)."""
    import re
    hace_falta("ffmpeg")
    (tmp_path / "assets" / "shots").mkdir(parents=True)
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "testsrc=size=1920x2400", "-frames:v", "1",
                    str(tmp_path / "assets" / "shots" / "producto.jpg")], check=True)
    (tmp_path / "segments.json").write_text(json.dumps({"speed": 1.0, "segments": [[0.0, 30.0]]}), encoding="utf-8")
    palabras = [{"text": f"palabra{i}", "start": i * 0.5, "end": i * 0.5 + 0.4} for i in range(50)]
    (tmp_path / "transcript.json").write_text(json.dumps({"words": palabras}), encoding="utf-8")
    plantilla = json.loads((KIT / "examples" / "spec.template.json").read_text(encoding="utf-8"))
    plantilla.pop("music", None)
    malos = []
    for reveal in (1.667, 1.8, 2.217, 3.8, 3.333, 2.9):
        spec = json.loads(json.dumps(plantilla))
        spec["scenes"][0]["layers"][0]["reveal"] = reveal
        (tmp_path / "spec.json").write_text(json.dumps(spec), encoding="utf-8")
        proc = subprocess.run([sys.executable, str(KIT / "reelkit.py"), "build"], cwd=tmp_path, capture_output=True, text=True)
        assert proc.returncode == 0, proc.stderr
        html = "".join(p.read_text(encoding="utf-8") for p in tmp_path.rglob("*.html"))
        salidas = dict(re.findall(r'tl\.fromTo\("#([\w-]+cf\d+)",\{[^}]*\},\{[^}]*duration:\.55[^}]*\},([\d.]+)\);', html))
        caidas = dict(re.findall(r'tl\.to\("#([\w-]+cf\d+)",\{y:"\+=260"[^}]*\},([\d.]+)\);', html))
        assert salidas and salidas.keys() == caidas.keys()
        malos += [(reveal, cf) for cf in salidas if float(salidas[cf]) + 0.55 > float(caidas[cf])]
    assert not malos, f"caída que empieza antes de acabar la salida: {malos[:3]}"


def test_subtitulos_sin_duracion_negativa_ni_encimados_con_palabras_antes_de_la_voz(tmp_path):
    """R3-11 (clip real de 43 s): Whisper oyó «Ok, ¿listo?» antes del primer tramo de voz que detecta el kit. Al cortar
    los silencios, las dos palabras caían en el segundo 0: el subtítulo 0 empezaba en 0,1 (el mínimo) y acababa donde
    empezaba el siguiente (-0,04), con data-duration="-0.140". Nunca se ocultaba y `hyperframes check` daba
    invalid_data_duration, content_overlap y contrast_aa_failure, y el render no se hacía."""
    import re
    sys.path.insert(0, str(KIT / "engine"))
    build = cargar(KIT / "engine" / "build.py", "build_subtitulos")
    (tmp_path / "segments.json").write_text(json.dumps({"speed": 1.0, "segments": [[1.0, 10.0]]}), encoding="utf-8")
    palabras = [{"text": "Ok,", "start": 0.15, "end": 0.15}, {"text": "¿listo?", "start": 0.15, "end": 0.9},
                {"text": "Escúchame", "start": 1.2, "end": 1.8}, {"text": "bien", "start": 1.9, "end": 2.3}]
    (tmp_path / "transcript.json").write_text(json.dumps({"words": palabras}), encoding="utf-8")
    (tmp_path / "spec.json").write_text(json.dumps({"captions": {"max_words": 3}}), encoding="utf-8")
    ctx = build.Ctx(str(tmp_path / "spec.json"))
    plantilla = build.caption_scene(ctx, build.group_words(ctx, build.load_words(ctx)), ctx.DUR)
    tramos = [(float(a), float(a) + float(d)) for a, d in re.findall(r'class="clip cap[^"]*" data-start="([\d.-]+)" data-duration="([\d.-]+)"', plantilla)]
    assert len(tramos) == 2
    assert all(b - a > 0 for a, b in tramos), tramos
    assert all(tramos[i][0] >= tramos[i - 1][1] - 1e-9 for i in range(1, len(tramos))), tramos



def test_subtitulos_de_una_palabra_con_habla_rapida_no_se_retrasan(tmp_path):
    """M5 (auditoría 21-dic): con captions.max_words=1 y una palabra cada 0,22 s, el inicio de cada subtítulo se empujaba
    0,3 s tras el anterior: a los 9 s iban más de 3 s por detrás de la voz y los últimos salían con duración negativa."""
    import re
    sys.path.insert(0, str(KIT / "engine"))
    build = cargar(KIT / "engine" / "build.py", "build_subtitulos_rapidos")
    (tmp_path / "segments.json").write_text(json.dumps({"speed": 1.0, "segments": [[0, 9.0]]}), encoding="utf-8")
    palabras = [{"text": f"palabra{i}", "start": round(i * 0.22, 3), "end": round(i * 0.22 + 0.21, 3)} for i in range(40)]
    (tmp_path / "transcript.json").write_text(json.dumps({"words": palabras}), encoding="utf-8")
    (tmp_path / "spec.json").write_text(json.dumps({"captions": {"max_words": 1}}), encoding="utf-8")
    ctx = build.Ctx(str(tmp_path / "spec.json"))
    grupos = build.group_words(ctx, build.load_words(ctx))
    plantilla = build.caption_scene(ctx, grupos, ctx.DUR)
    tramos = [(float(a), float(a) + float(d)) for a, d in re.findall(r'class="clip cap[^"]*" data-start="([\d.-]+)" data-duration="([\d.-]+)"', plantilla)]
    assert len(tramos) == len(grupos) == 40
    assert all(b - a > 0 for a, b in tramos), [t for t in tramos if t[1] <= t[0]]
    assert all(a < ctx.DUR for a, _ in tramos), (ctx.DUR, tramos[-3:])
    assert all(tramos[i][0] >= tramos[i - 1][1] - 1e-9 for i in range(1, len(tramos))), tramos
    retraso = max(a - g[0][1] for (a, _), g in zip(tramos, grupos))
    assert retraso < 0.15, retraso

def test_sin_escenas_la_persona_va_a_pantalla_completa_todo_el_video(tmp_path):
    """R3-11: con un estilo sin escenas, la plantilla dejaba a la persona en una caja en la mitad de abajo y la de
    arriba vacía (la cuadrícula) hasta el cierre. Sin escenas no hay nada que poner arriba: pantalla completa desde
    el principio, sin marco ni caja, y los subtítulos abajo (clase `full`), salvo los del cierre."""
    import re
    (tmp_path / "segments.json").write_text(json.dumps({"speed": 1.0, "segments": [[0.0, 30.0]]}), encoding="utf-8")
    palabras = [{"text": f"palabra{i}", "start": i * 0.5, "end": i * 0.5 + 0.4} for i in range(50)]
    (tmp_path / "transcript.json").write_text(json.dumps({"words": palabras}), encoding="utf-8")
    spec = json.loads((KIT / "examples" / "spec.template.json").read_text(encoding="utf-8"))
    spec.pop("music", None)
    spec.pop("teaser", None)
    spec["scenes"] = []
    (tmp_path / "spec.json").write_text(json.dumps(spec), encoding="utf-8")
    sys.path.insert(0, str(KIT / "engine"))
    build = cargar(KIT / "engine" / "build.py", "build_sin_escenas")
    build.build(str(tmp_path / "spec.json"))
    index = (tmp_path / "index.html").read_text(encoding="utf-8")
    assert 'const SPLIT = "inset(0px 0px 0px 0px round 0px)"' in index
    assert '"#pres-frame", { scaleX: 0, scaleY: 0, opacity: 0' in index
    assert "hide(" not in index.split("function show")[1]
    caps = (tmp_path / "compositions" / "captions.html").read_text(encoding="utf-8")
    clases = re.findall(r'class="clip cap([^"]*)"', caps)
    antes = [c for c in clases if " cta" not in c]
    assert antes and all(" full" in c for c in antes), clases[:5]
    # Sobre el vídeo (de noche, en R3-11) los subtítulos oscuros de la plantilla no se leían: blancos con sombra.
    assert all(" solo" in c for c in antes), clases[:5]
    assert re.search(r"\.cap\.solo \.in \{[^}]*color:#fff;[^}]*text-shadow", caps)


def test_una_palabra_por_subtitulo_con_palabras_cortas_no_deja_grupos_vacios(tmp_path):
    """22-dic (Estilo 14, copiado de un enlace): con captions.max_words=1, una palabra corta («que», «de»…) se pasaba al
    grupo siguiente dejando uno vacío, y build caía con IndexError en `g[0][1]` (render_fallido al validar)."""
    sys.path.insert(0, str(KIT / "engine"))
    build = cargar(KIT / "engine" / "build.py", "build_una_palabra")
    (tmp_path / "segments.json").write_text(json.dumps({"speed": 1.0, "segments": [[0, 3.0]]}), encoding="utf-8")
    (tmp_path / "spec.json").write_text(json.dumps({"captions": {"max_words": 1}}), encoding="utf-8")
    ctx = build.Ctx(str(tmp_path / "spec.json"))
    palabras = [[w, i * 0.3, i * 0.3 + 0.25] for i, w in enumerate("dile que te invita al concierto de gratis".split())]
    grupos = build.group_words(ctx, palabras)
    assert all(grupos), grupos
    assert [w for g in grupos for w in g] == palabras


def test_ningun_subtitulo_sigue_en_pantalla_al_entrar_el_cierre(tmp_path):
    """22-dic (Estilo 18): un grupo de 5 palabras empezaba 0,2 s antes del cierre y seguía 1,3 s más; se montaba sobre
    «PALABRA» y `hyperframes check` daba content_overlap (error), así que no se renderizaba. El grupo se parte en el
    cierre: lo de antes acaba al entrar el cierre y el resto sale como subtítulo del cierre."""
    import re
    sys.path.insert(0, str(KIT / "engine"))
    build = cargar(KIT / "engine" / "build.py", "build_cruza_cierre")
    (tmp_path / "segments.json").write_text(json.dumps({"speed": 1.0, "segments": [[0, 6.0]]}), encoding="utf-8")
    texto = "que te invita al concierto y luego nada".split()
    palabras = [{"text": w, "start": round(1.0 + i * 0.4, 2), "end": round(1.0 + i * 0.4 + 0.35, 2)} for i, w in enumerate(texto)]
    (tmp_path / "transcript.json").write_text(json.dumps({"words": palabras}), encoding="utf-8")
    (tmp_path / "spec.json").write_text(json.dumps({"captions": {"max_words": 5}}), encoding="utf-8")
    ctx = build.Ctx(str(tmp_path / "spec.json"))
    t_cta = 2.0  # cae dentro del primer grupo («que te invita al concierto», de 1,0 a 2,95)
    plantilla = build.caption_scene(ctx, build.group_words(ctx, build.load_words(ctx)), t_cta)
    caps = re.findall(r'class="clip cap([^"]*)" data-start="([\d.]+)" data-duration="([\d.]+)"[^>]*>(.*?)</div></div>', plantilla)
    antes = [(float(a), float(a) + float(d)) for cls, a, d, _ in caps if " cta" not in cls]
    assert antes and all(b <= t_cta + 1e-9 for _, b in antes), antes
    dichas = re.findall(r'<span class="w[^"]*" id="w[\d-]+">([^<]+)</span>', plantilla)
    assert dichas == texto, dichas
