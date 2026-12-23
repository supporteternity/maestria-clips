"""Gráficos animados (2026-12-14, docs/superpowers/specs/2026-12-14-graficos-animados-design.md): piezas de HyperFrames
adaptadas (nota, dato, lista, golpe, icono, versus) en `graficos_clip`, con los textos de la persona y la marca."""
from __future__ import annotations

import re
import sys

from conftest import MOTORES
from test_estilo_replica import construir

sys.path.insert(0, str(MOTORES / "reelkit" / "kit" / "engine"))
import graficos  # noqa: E402

MARCA = {"accent": "#1F7AF5", "good": "#16A34A", "bad": "#E5322D", "ink": "#111111"}


class Ctx:
    BLUE, GREEN, RED, INK, DUR = "#1F7AF5", "#16A34A", "#E5322D", "#111111", 40.0
    ON = "#fff"  # texto encima del acento (Ctx real, 18-dic)

    def m(self, t):
        return t

    def sfx(self, *a, **k):
        pass


def test_leer_sanea_descarta_y_ordena():
    lista = [
        {"tipo": "dato", "t": 10, "dur": 3, "valor": 2000000000, "sufijo": "%%%%%%", "etiqueta": "x" * 99},
        {"tipo": "nota", "t": 4, "dur": 9, "titulo": "<b>Ojo</b>", "texto": "Aprende técnicas", "resalta": "técnicas"},
        {"tipo": "nota", "t": 5, "dur": 2, "titulo": "pisa la anterior", "texto": "x"},
        {"tipo": "cohete", "t": 20, "dur": 2},
        {"tipo": "golpe", "t": 0.5, "dur": 2, "palabra": "YA"},          # cae en el gancho
        {"tipo": "icono", "t": 38, "dur": 2, "emoji": "🔥", "texto": "x"},  # cae en el cierre
        {"tipo": "lista", "t": 20, "dur": 4, "titulo": "Claves", "items": ["uno"]},  # pocos items
        "no soy un objeto",
    ]
    g = graficos.leer({"graficos_clip": lista}, Ctx(), t_cta=36.0, fin_gancho=2.0)
    assert [x["tipo"] for x in g] == ["nota", "dato"]
    nota, dato = g
    assert nota["dur"] == 5 and nota["titulo"] == "&lt;b&gt;Ojo&lt;/b&gt;"
    assert dato["valor"] == 1e9 and len(dato["sufijo"]) == 4 and len(dato["etiqueta"]) == 40


def test_sin_graficos_no_hay_nada():
    assert graficos.leer({}, Ctx(), 36.0, None) == []


def test_render_monta_cada_grafico_con_la_marca(tmp_path):
    lista = [
        {"tipo": "icono", "t": 3, "dur": 2, "emoji": "🔥", "texto": "Clave"},
        {"tipo": "nota", "t": 6, "dur": 3, "titulo": "La clave", "texto": "Aprender <técnicas> de venta", "resalta": "técnicas"},
        {"tipo": "versus", "t": 10, "dur": 2.5, "malo": "Improvisar", "bueno": "Técnica"},
        {"tipo": "dato", "t": 13.2, "dur": 2.5, "valor": 87, "sufijo": "%", "etiqueta": "cierra más"},
        {"tipo": "lista", "t": 16.6, "dur": 3.5, "titulo": "Tres pasos", "items": ["Escucha", "Pregunta", "Cierra"]},
        {"tipo": "golpe", "t": 21.5, "dur": 1.5, "palabra": "VENDE"},
    ]
    index, caps = construir(tmp_path, {"brand": MARCA, "graficos_clip": lista})
    hosts = re.findall(r'<div id="(g\d+)" data-composition-id="\1" data-composition-src="compositions/\1\.html" '
                       r'data-start="([\d.]+)" data-duration="([\d.]+)"', index)
    assert [h[0] for h in hosts] == ["g0", "g1", "g2", "g3", "g4", "g5"]
    nota = (tmp_path / "compositions" / "g1.html").read_text(encoding="utf-8")
    assert "#1F7AF5" in nota and '&lt;<span class="hl">técnicas</span>&gt;' in nota and "<técnicas>" not in nota
    assert 'window.__timelines["g1"]' in nota
    versus = (tmp_path / "compositions" / "g2.html").read_text(encoding="utf-8")
    assert "#E5322D" in versus and "#16A34A" in versus and "Improvisar" in versus
    for i in range(6):
        h = (tmp_path / "compositions" / f"g{i}.html").read_text(encoding="utf-8")
        assert "<template>" in h and "https://" not in h.replace("http://www.w3.org", "")
    # Mientras sale la nota, la lista o el golpe, no hay subtítulo: el gráfico dice la frase.
    inicios = [float(x) for x in re.findall(r'class="clip cap[^"]*" data-start="([\d.]+)"', caps)]
    for a, d in ((6, 3), (16.6, 3.5), (21.5, 1.5)):
        a = a / 1.08  # el kit acelera la voz x1,08: el reel va en otro reloj
        assert not any(a - 0.05 <= s < a + d - 0.05 for s in inicios), (a, inicios)


def test_objeto3d_monta_el_video_de_blender_con_su_texto(tmp_path):
    import subprocess
    (tmp_path / "assets" / "3d").mkdir(parents=True)
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "testsrc=size=480x480:duration=4:rate=25",
                    "-c:v", "libvpx-vp9", "-pix_fmt", "yuva420p", str(tmp_path / "assets" / "3d" / "obj3d_0.webm")], check=True)
    lista = [{"tipo": "objeto3d", "t": 4, "dur": 3, "objeto": "carpeta", "texto": "Tus <cartas>", "archivo": "assets/3d/obj3d_0.webm"},
             {"tipo": "objeto3d", "t": 12, "dur": 3, "objeto": "trofeo", "archivo": "assets/3d/no-existe.webm"},
             {"tipo": "objeto3d", "t": 18, "dur": 3, "objeto": "trofeo", "archivo": "../../x.webm"}]
    index, _ = construir(tmp_path, {"brand": MARCA, "graficos_clip": lista})
    assert re.findall(r'<div id="(g\d+)" data-composition-id', index) == ["g0"]
    g = (tmp_path / "compositions" / "g0.html").read_text(encoding="utf-8")
    v = re.search(r"<video[^>]*>", g).group(0)
    assert 'class="clip"' in v and 'src="assets/3d/obj3d_0.webm"' in v and "muted" in v and 'data-duration="3.000"' in v
    assert "Tus &lt;cartas&gt;" in g


def test_ejecutar_copia_los_objetos_3d(tmp_path):
    from reelkit import ejecutar
    (tmp_path / "o.webm").write_bytes(b"1")
    (tmp_path / "o.mp4").write_bytes(b"1")
    ejecutar.copiar_objetos3d({"obj3d_0": tmp_path / "o.webm", "obj3d_1": tmp_path / "o.mp4", "obj3d_x": tmp_path / "o.webm"},
                              tmp_path / "p")
    assert [p.name for p in (tmp_path / "p" / "assets" / "3d").iterdir()] == ["obj3d_0.webm"]


def test_un_subtitulo_que_empezo_antes_se_corta_al_entrar_el_golpe(tmp_path):
    # Visto en el reel del dueño (14-dic): «y para qué Ni siquiera» seguía encima del golpe azul «¿PARA QUÉ?».
    _, caps = construir(tmp_path, {"brand": MARCA, "graficos_clip": [{"tipo": "golpe", "t": 10.2, "dur": 1.5, "palabra": "YA"}]})
    a = round(10.2 / 1.08, 3)
    for st, d in re.findall(r'class="clip cap[^"]*" data-start="([\d.]+)" data-duration="([\d.]+)"', caps):
        st, fin = float(st), float(st) + float(d)
        assert not (st < a - 0.01 and fin > a + 0.01), (st, fin, a)

# Objeto 3D en el gancho (docs/superpowers/specs/2026-12-14-gancho-3d-design.md).
def _webm(ruta):
    import subprocess
    ruta.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "testsrc=size=480x480:duration=3:rate=25",
                    "-c:v", "libvpx-vp9", "-pix_fmt", "yuva420p", str(ruta)], check=True)


def test_objeto3d_del_gancho_entra_y_sale_con_el_gancho_encima_del_texto(tmp_path):
    _webm(tmp_path / "assets" / "3d" / "obj3d_99.webm")
    index, _ = construir(tmp_path, {"brand": MARCA, "hook": {"words": 4, "dur": 2, "y": 520, "objeto": "monedas",
                                                                "archivo": "assets/3d/obj3d_99.webm"}})
    comp = re.findall(r'<div id="(g\d+)" data-composition-id="g\d+" data-composition-src="[^"]+" data-start="([\d.]+)" '
                      r'data-duration="([\d.]+)"', index)
    assert len(comp) == 1
    cid, st, dur = comp[0]
    # K8 (18-dic): el 3D entra en el fotograma 0, como el gancho; acaba donde el gancho (0,05 + 2 s de Reel).
    assert float(st) == 0.0 and float(dur) == 2.05
    g = (tmp_path / "compositions" / f"{cid}.html").read_text(encoding="utf-8")
    assert 'src="assets/3d/obj3d_99.webm"' in g
    top = int(re.search(r"#ob \{[^}]*top:(\d+)px", g).group(1))
    alto = int(re.search(r"#vw \{[^}]*height:(\d+)px", g).group(1))
    assert top + alto <= 520  # encima del texto del gancho


def test_objeto3d_del_gancho_va_abajo_sin_tapar_la_cara_si_el_texto_esta_arriba(tmp_path):
    # Prueba real 14-dic (edición 23): con el texto en y=280, el objeto justo debajo tapaba la cara. Mientras dura el gancho
    # no hay subtítulo abajo: el objeto va a la parte de abajo, lejos de la cara (que está hacia 560–800 px).
    _webm(tmp_path / "assets" / "3d" / "obj3d_99.webm")
    construir(tmp_path, {"brand": MARCA, "hook": {"words": 4, "dur": 2, "y": 260, "archivo": "assets/3d/obj3d_99.webm"}})
    g = (tmp_path / "compositions" / "g0.html").read_text(encoding="utf-8")
    top = int(re.search(r"#ob \{[^}]*top:(\d+)px", g).group(1))
    alto = int(re.search(r"#vw \{[^}]*height:(\d+)px", g).group(1))
    assert top >= 1000 and top + alto <= 1620  # por encima de la zona de la descripción de Instagram
    assert alto >= 540  # el dueño las quiso más grandes (14-dic)


def test_objeto3d_del_gancho_solo_con_un_archivo_valido_que_exista(tmp_path):
    for archivo in ("assets/3d/obj3d_99.webm", "../../x.webm", 7):
        index, _ = construir(tmp_path / str(hash(str(archivo))), {"hook": {"words": 4, "dur": 2, "archivo": archivo}})
        assert "data-composition-src=\"compositions/g" not in index


def test_objeto3d_del_gancho_no_queda_bajo_la_barra_de_instagram_y_entra_con_pop(tmp_path):
    _webm(tmp_path / "assets" / "3d" / "obj3d_99.webm")
    construir(tmp_path, {"brand": MARCA, "hook": {"words": 4, "dur": 2, "y": 420, "archivo": "assets/3d/obj3d_99.webm"}})
    g = (tmp_path / "compositions" / "g0.html").read_text(encoding="utf-8")
    top = int(re.search(r"#ob \{[^}]*top:(\d+)px", g).group(1))
    alto = int(re.search(r"#vw \{[^}]*height:(\d+)px", g).group(1))
    assert top >= 140 and top + alto <= 420
    assert re.search(r'tl\.fromTo\("#vw",\{scale:', g)


def test_si_dos_graficos_se_pisan_un_poco_se_acorta_el_anterior_y_salen_los_dos():
    # Reel del dueño (14-dic): Claude da los tiempos en el reloj del clip y en el reel (sin silencios, x1,08) quedan más
    # juntos; el corazón 3D se perdía por 0,06 s. Ahora se acorta el anterior (si le quedan ≥ 1,2 s) o el propio
    # gráfico antes del cierre.
    lista = [{"tipo": "nota", "t": 10, "dur": 3.4, "titulo": "A", "texto": "Uno"},
             {"tipo": "golpe", "t": 13.2, "dur": 2, "palabra": "DOS"},
             {"tipo": "golpe", "t": 34.5, "dur": 2, "palabra": "TRES"}]
    g = graficos.leer({"graficos_clip": lista}, Ctx(), t_cta=36.0, fin_gancho=None)
    assert [x["palabra"] if x["tipo"] == "golpe" else "nota" for x in g] == ["nota", "DOS", "TRES"]
    assert g[0]["st"] + g[0]["dur"] <= g[1]["st"] - 0.3 + 1e-6 and g[0]["dur"] >= 1.2
    assert g[2]["st"] + g[2]["dur"] <= 36.0 - 0.2 + 1e-6 and g[2]["dur"] >= 1.2
    # Si al anterior le quedaría menos de 1,2 s, el nuevo se quita como antes.
    g = graficos.leer({"graficos_clip": [lista[0], {**lista[1], "t": 10.8}]}, Ctx(), t_cta=36.0, fin_gancho=None)
    assert len(g) == 1


def test_objeto3d_del_gancho_no_suena_dos_veces_al_entrar(tmp_path):
    # Auditoría 15-dic: «posible doble sonido al entrar». El gancho ya suena (impact en la primera palabra); el objeto 3D
    # entra con él y no pone su propio pop 0,05 s después. El vídeo va muted (el WebM de Blender no trae audio).
    _webm(tmp_path / "assets" / "3d" / "obj3d_99.webm")
    index, _ = construir(tmp_path, {"brand": MARCA, "audio": {"sfx": "propios", "sfx_gain": 0.7},
                                    "hook": {"words": 4, "dur": 2, "y": 520, "archivo": "assets/3d/obj3d_99.webm"}},
                         con_sfx=True)
    audios = re.findall(r'<audio [^>]*data-start="([\d.]+)"[^>]*src="assets/sfx/([a-z_0-9]+\.wav)"', index)
    assert [src for st, src in audios if float(st) < 0.5] == ["impact.wav"]
    g = (tmp_path / "compositions" / "g0.html").read_text(encoding="utf-8")
    assert re.search(r"<video [^>]*\bmuted\b", g) and "data-has-audio" not in g


def test_objeto3d_fuera_del_gancho_sigue_sonando_al_entrar():
    # El gráfico objeto3d de después del gancho no tiene otro sonido que lo acompañe: conserva su pop.
    sonidos = []

    class ConSonido(Ctx):
        def sfx(self, kind, t, **kw):
            sonidos.append((kind, t))

    graficos.montar([{"tipo": "objeto3d", "st": 8.0, "dur": 2.0, "texto": "", "archivo": "assets/3d/obj3d_1.webm"}],
                    ConSonido(), {"font": None})
    assert sonidos == [("hlpop", 8.05)]


def test_primera_palabra_resaltada_no_suena_encima_del_gancho(tmp_path):
    # 14-dic, el dueño: si la primera palabra está resaltada, su pop caía a la vez que el impact del gancho. Solo suena el
    # impact; las resaltadas de después siguen con su pop.
    palabras = [{"text": t, "start": i * 0.5, "end": i * 0.5 + 0.4}
                for i, t in enumerate(["Dinero", "rápido", "sin", "trucos."] + ["hola"] * 30 + ["Dinero"] + ["hola"] * 35)]
    index, _ = construir(tmp_path, {"brand": MARCA, "audio": {"sfx": "propios", "sfx_gain": 0.7},
                                    "hook": {"words": 4, "dur": 2, "y": 520},
                                    "captions": {"highlight": ["Dinero"]}},
                         palabras=palabras, con_sfx=True)
    audios = re.findall(r'<audio [^>]*data-start="([\d.]+)"[^>]*src="assets/sfx/([a-z_0-9]+\.wav)"', index)
    assert [src for st, src in audios if float(st) < 0.5] == ["impact.wav"]
    assert any(src == "pop.wav" and float(st) > 10 for st, src in audios), audios


def test_sin_gancho_la_primera_palabra_resaltada_sigue_sonando(tmp_path):
    palabras = [{"text": t, "start": i * 0.5, "end": i * 0.5 + 0.4} for i, t in enumerate(["Dinero"] + ["hola"] * 69)]
    index, _ = construir(tmp_path, {"brand": MARCA, "audio": {"sfx": "propios", "sfx_gain": 0.7},
                                    "captions": {"highlight": ["Dinero"]}},
                         palabras=palabras, con_sfx=True)
    audios = re.findall(r'<audio [^>]*data-start="([\d.]+)"[^>]*src="assets/sfx/([a-z_0-9]+\.wav)"', index)
    assert [src for st, src in audios if float(st) < 0.5] == ["pop.wav"]


# Imágenes que pone la persona desde el chat (docs/superpowers/specs/2026-12-23-chat-lo-que-faltaba-design.md, trozo 3).
def _png(ruta, ancho, alto):
    from PIL import Image
    ruta.parent.mkdir(parents=True, exist_ok=True)
    Image.new("RGB", (ancho, alto), (200, 80, 40)).save(ruta)


def _tarjeta(html):
    """(top, alto total con marco, ancho de la foto, alto de la foto) de la tarjeta de imagen."""
    top = int(re.search(r"#im \{[^}]*top:(\d+)px", html).group(1))
    w, h = (int(re.search(rf"#ft \{{[^}}]*\b{k}:(\d+)px", html).group(1)) for k in ("width", "height"))
    return top, h + 2 * graficos.MARCO_IMAGEN, w, h


IMG = "assets/imagenes/imagen_0.png"


def test_imagen_vertical_y_horizontal_sin_deformar_y_con_el_texto_escapado(tmp_path):
    _png(tmp_path / IMG, 900, 1600)
    _png(tmp_path / "assets" / "imagenes" / "imagen_1.png", 1600, 900)
    lista = [{"tipo": "imagen", "t": 4, "dur": 3, "imagen": "logo", "texto": "Mi <foto>", "archivo": IMG},
             {"tipo": "imagen", "t": 12, "dur": 3, "archivo": "assets/imagenes/imagen_1.png"},
             {"tipo": "imagen", "t": 18, "dur": 3, "archivo": "assets/imagenes/imagen_7.png"},   # no existe
             {"tipo": "imagen", "t": 24, "dur": 3, "archivo": "../../x.png"}]
    index, _ = construir(tmp_path, {"brand": MARCA, "graficos_clip": lista})
    assert re.findall(r'<div id="(g\d+)" data-composition-id', index) == ["g0", "g1"]
    vertical, horizontal = ((tmp_path / "compositions" / f"g{i}.html").read_text(encoding="utf-8") for i in (0, 1))
    assert "Mi &lt;foto&gt;" in vertical and 'src="assets/imagenes/imagen_0.png"' in vertical
    for html, proporcion in ((vertical, 9 / 16), (horizontal, 16 / 9)):
        top, alto, w, h = _tarjeta(html)
        assert abs(w / h - proporcion) < 0.01
        assert top >= 280 and w + 2 * graficos.MARCO_IMAGEN <= 960  # debajo de la barra de progreso (262–270)
        assert top + alto <= 1012  # por encima del subtítulo


def test_objeto3d_no_tapa_el_titulo_fijo(tmp_path):
    import json
    import estilo
    from core import Ctx as CtxReal
    (tmp_path / "assets" / "3d").mkdir(parents=True)
    (tmp_path / "assets" / "3d" / "obj3d_0.webm").write_bytes(b"x")
    construir(tmp_path, {"brand": MARCA, "rotulo": {"y": 140}, "marco": {"tipo": "franjas", "alto": 0.5625},
                         "graficos_clip": [{"tipo": "objeto3d", "t": 8, "dur": 3, "objeto": "bombilla", "archivo": "assets/3d/obj3d_0.webm"}]})
    spec = json.loads((tmp_path / "spec.json").read_text(encoding="utf-8"))
    E, ctx = estilo.leer(spec), CtxReal(str(tmp_path / "spec.json"))
    ctx.solo = True
    R, y = estilo.sitio_del_rotulo(E, ctx, E["rotulo"])
    g = (tmp_path / "compositions" / "g0.html").read_text(encoding="utf-8")
    top, lado = (int(re.search(rx, g).group(1)) for rx in (r"#ob \{[^}]*?top:(\d+)px", r"#vw \{[^}]*?width:(\d+)px"))
    assert lado >= 300 and (top + lado <= y or top >= y + estilo.alto_rotulo(R))


def test_imagen_no_pisa_el_subtitulo_ni_el_rotulo(tmp_path):
    import json
    import estilo
    from core import Ctx as CtxReal
    for i, extra in enumerate([{"look": {"caption": {"y": 320, "size": 90}}},                                  # subtítulo arriba
                               {"rotulo": {"y": 300, "size": 64}},                                               # título fijo
                               {"rotulo": {"y": 140}, "marco": {"tipo": "franjas", "alto": 0.5625}},              # entre franjas
                               {"rotulo": {"y": 130, "lineas": 1}, "look": {"caption": {"y": 700, "size": 80}}}]):
        p = tmp_path / str(i)
        _png(p / IMG, 900, 1600)
        construir(p, {"brand": MARCA, "graficos_clip": [{"tipo": "imagen", "t": 8, "dur": 3, "archivo": IMG, "texto": "Hola"}], **extra})
        spec = json.loads((p / "spec.json").read_text(encoding="utf-8"))
        E, ctx = estilo.leer(spec), CtxReal(str(p / "spec.json"))
        ctx.solo = True
        top, alto, *_ = _tarjeta((p / "compositions" / "g0.html").read_text(encoding="utf-8"))
        ocupadas = [estilo.zona_subtitulos(E, ctx)]
        if E.get("rotulo"):
            R, y = estilo.sitio_del_rotulo(E, ctx, E["rotulo"])
            ocupadas.append((y, y + estilo.alto_rotulo(R)))
        fin = top + alto + graficos.ALTO_TEXTO_IMAGEN
        assert top >= 140 and fin <= estilo.ZONA_SEGURA, (i, top, fin)
        for a, b in ocupadas:
            assert fin <= a or top >= b, (i, top, fin, a, b)


def test_ejecutar_prepara_las_imagenes(tmp_path):
    from PIL import Image
    from reelkit import ejecutar
    foto = Image.new("RGB", (3000, 2000), (10, 20, 30))
    exif = foto.getexif()
    exif[0x0112] = 6  # foto de móvil girada 90°
    foto.save(tmp_path / "foto.jpg", exif=exif)
    blanco = Image.new("RGBA", (300, 100), (0, 0, 0, 0))
    blanco.paste((255, 255, 255, 255), (50, 20, 250, 80))
    blanco.save(tmp_path / "blanco.png")
    negro = Image.new("RGBA", (300, 100), (0, 0, 0, 0))
    negro.paste((0, 0, 0, 255), (50, 20, 250, 80))
    negro.save(tmp_path / "negro.webp", lossless=True)
    (tmp_path / "rota.png").write_bytes(b"no soy una imagen")
    avisos = []
    ejecutar.copiar_imagenes({"imagen_0": tmp_path / "foto.jpg", "imagen_1": tmp_path / "blanco.png", "imagen_2": tmp_path / "negro.webp",
                              "imagen_3": tmp_path / "rota.png", "imagen_x": tmp_path / "foto.jpg"}, tmp_path / "p", avisos.append)
    d = tmp_path / "p" / "assets" / "imagenes"
    assert sorted(x.name for x in d.iterdir()) == ["imagen_0.png", "imagen_1.png", "imagen_2.png"]
    assert len(avisos) == 1
    with Image.open(d / "imagen_0.png") as im:
        assert im.height > im.width and max(im.size) <= 1600
    # Un logo con transparencia se lee: el blanco va sobre placa oscura y el negro sobre blanca.
    for n, oscura in ((1, True), (2, False)):
        with Image.open(d / f"imagen_{n}.png") as im:
            assert im.mode == "RGB" and (sum(im.getpixel((1, 1))) < 200) is oscura
