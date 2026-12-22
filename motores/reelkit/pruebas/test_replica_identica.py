"""Réplica idéntica (docs/superpowers/specs/2026-12-22-replica-identica-design.md): P1 rótulo fijo, P3 marco con franjas
y P5 formato «texto y música». Claves nuevas y opcionales: sin ellas, nada cambia (HUELLAS de test_estilo_replica)."""
from __future__ import annotations

import re

from reelkit import calidad
from test_estilo_replica import construir, estilo

FRASES = [{"text": t, "start": i * 0.5, "end": i * 0.5 + 0.4}
          for i, t in enumerate(["Nadie", "<b>te", "cuenta", "esto.", "Y", "es", "verdad."] + ["hola"] * 63)]


# ------------------------------------------------------------------ saneado (espejo de app/src/lib/replica.ts)
def test_sin_las_claves_nuevas_E_no_lleva_nada_nuevo():
    E = estilo.leer({"look": {"caption": {"size": 80}}, "rotulo": "x", "marco": {"tipo": "otro"}, "formato": "video"})
    assert not {"rotulo", "marco", "formato", "voz"} & set(E)


def test_rotulo_bueno_y_lo_malo_como_si_no_estuviera():
    bueno = {"texto": "primera_frase", "desde_s": 0.5, "hasta": "cierre", "y": 200, "size": 72, "lineas": 3,
             "color": "#FFD400", "fondo": "caja", "sombra": "dura", "upper": True, "italic": True, "salida_s": 0.4}
    assert estilo.leer({"rotulo": bueno})["rotulo"] == bueno
    malo = {"texto": "<b>hola</b>", "desde_s": -1, "hasta": "nunca", "y": 5000, "size": 10, "lineas": 9,
            "color": "red", "fondo": "</style>", "sombra": 1, "upper": "sí", "italic": 0, "salida_s": 9}
    assert estilo.leer({"rotulo": malo})["rotulo"] == estilo.ROTULO_DE_SERIE
    assert estilo.leer({"rotulo": {"hasta": 4.5}})["rotulo"]["hasta"] == 4.5
    assert estilo.leer({"rotulo": {"hasta": True}})["rotulo"]["hasta"] == "final"


def test_marco_solo_franjas_y_alto_en_rango():
    assert estilo.leer({"marco": {"tipo": "franjas"}})["marco"] == {"tipo": "franjas", "alto": 0.5625, "color": "#000000"}
    assert estilo.leer({"marco": {"tipo": "franjas", "alto": 0.7, "color": "#112233"}})["marco"]["alto"] == 0.7
    assert estilo.leer({"marco": {"tipo": "franjas", "alto": 0.95, "color": "negro"}})["marco"] == \
        {"tipo": "franjas", "alto": 0.5625, "color": "#000000"}


def test_texto_musica_trae_rotulo_y_silencia_la_voz_por_defecto():
    E = estilo.leer({"formato": "texto_musica"})
    assert E["formato"] == "texto_musica" and E["voz"] == "silenciar"
    assert E["rotulo"] == dict(estilo.ROTULO_DE_SERIE, texto="gancho", hasta="final")
    E = estilo.leer({"formato": "texto_musica", "audio": {"voz": "mantener"}, "rotulo": {"texto": "primera_frase"}})
    assert E["voz"] == "mantener" and E["rotulo"]["texto"] == "primera_frase"
    assert estilo.leer({"formato": "texto_musica", "audio": {"voz": "alta"}})["voz"] == "silenciar"


def test_texto_del_rotulo_sale_de_la_voz_como_el_gancho_de_la_version():
    words = [[w["text"], w["start"], w["end"]] for w in FRASES]
    # «gancho»: la primera frase y, si tiene menos de 4 palabras, con las siguientes (ganchoDeFrases de la app).
    assert estilo.texto_del_rotulo({"texto": "gancho"}, words) == "Nadie <b>te cuenta esto."
    assert estilo.texto_del_rotulo({"texto": "primera_frase"}, words[4:]) == "Y es verdad."
    largo = [[f"palabra{i}", i * 0.3, i * 0.3 + 0.2] for i in range(40)]
    t = estilo.texto_del_rotulo({"texto": "gancho"}, largo)
    assert len(t) <= 120 and t.endswith("…")
    assert estilo.texto_del_rotulo({"texto": "gancho"}, []) == ""


# ------------------------------------------------------------------ P1 rótulo
def test_rotulo_fijo_con_el_texto_de_la_voz_escapado_y_sin_gancho(tmp_path):
    index, caps = construir(tmp_path, {"rotulo": {"texto": "gancho", "hasta": 6, "salida_s": 0.5},
                                       "hook": {"words": 4, "dur": 2, "style": "box", "y": 400}}, palabras=FRASES)
    div = re.search(r'<div id="rotulo" class="clip" data-start="([\d.]+)" data-duration="([\d.]+)"[^>]*>(.*?)</div>', index)
    assert div and float(div.group(1)) == 0 and float(div.group(2)) == 6
    assert "Nadie &lt;b&gt;te cuenta esto." in div.group(3)
    assert 'id="hook"' not in index  # mientras se ve el rótulo, el gancho de reelkit no sale
    assert 'tl.to("#rotulo-t",{opacity:0,duration:0.500' in index  # salida_s: se desvanece
    assert "Nadie" in caps.split("</style>")[1]  # los subtítulos siguen (sin gancho que los tape)
    assert calidad.momento_del_gancho(index) == 0.0
    assert "#prog { display:none; }" in index  # la barra de serie no pisa el rótulo


def test_rotulo_hasta_el_cierre_con_caja_mayusculas_y_cursiva(tmp_path):
    index, _ = construir(tmp_path, {"rotulo": {"hasta": "cierre", "fondo": "caja", "upper": True, "italic": True,
                                               "y": 260, "size": 70, "lineas": 2}}, palabras=FRASES)
    t_cta = float(re.search(r'<div id="cta"[^>]*data-start="([\d.]+)"', index).group(1))
    dur = float(re.search(r'<div id="rotulo" class="clip" data-start="0.000" data-duration="([\d.]+)"', index).group(1))
    assert abs(dur - t_cta) < 0.01
    css = re.search(r"#rotulo-t \{[^}]*\}", index).group(0)
    assert "text-transform:uppercase" in css and "font-style:italic" in css and "-webkit-line-clamp:2" in css
    assert "font-size:70px" in css and "border-radius" in css
    assert re.search(r'<div id="rotulo"[^>]*style="[^"]*top:260px', index)


# ------------------------------------------------------------------ P3 marco con franjas
def test_marco_con_franjas_y_el_video_cubre_la_banda(tmp_path):
    index, _ = construir(tmp_path, {"marco": {"tipo": "franjas", "alto": 0.5625, "color": "#101010"},
                                    "presenter": {"face": [540, 300], "auto": {"every": 2, "zoom": 1.2}}})
    arriba = re.search(r'<div id="franja-a"[^>]*style="([^"]*)"', index).group(1)
    abajo_ = re.search(r'<div id="franja-b"[^>]*style="([^"]*)"', index).group(1)
    assert "height:420px" in arriba and "background:#101010" in arriba
    assert "top:1500px" in abajo_ and "height:420px" in abajo_
    for _x, y, z in re.findall(r'"#pres-move",\{x:(-?[\d.]+),y:(-?[\d.]+),scale:([\d.]+)', index):
        y, z = float(y), float(z)
        assert y <= 420 + 0.05 and y + z * 1920 >= 1500 - 0.05, (y, z)  # la banda nunca enseña el fondo


def test_con_marco_el_rotulo_va_en_la_franja_de_arriba(tmp_path):
    index, _ = construir(tmp_path, {"marco": {"tipo": "franjas", "alto": 0.5625},
                                    "rotulo": {"y": 900, "size": 56, "lineas": 2}}, palabras=FRASES)
    top = int(re.search(r'<div id="rotulo"[^>]*style="[^"]*top:(\d+)px', index).group(1))
    assert 120 <= top and top + 2 * 56 * 1.15 <= 420


def test_con_marco_alto_el_rotulo_que_no_cabe_se_queda_en_su_sitio(tmp_path):
    index, _ = construir(tmp_path, {"marco": {"tipo": "franjas", "alto": 0.85}, "rotulo": {"y": 300, "size": 90, "lineas": 2}},
                         palabras=FRASES)
    assert re.search(r'<div id="rotulo"[^>]*style="[^"]*top:300px', index)


# ------------------------------------------------------------------ P5 texto y música
def _con_musica(tmp_path):
    (tmp_path / "assets").mkdir(parents=True, exist_ok=True)
    (tmp_path / "assets" / "music.m4a").write_bytes(b"x")
    return {"src": "assets/music.m4a", "bed": 0.2, "intro": 0.2, "media_start": 0}


def test_texto_musica_sin_subtitulos_con_rotulo_y_la_voz_callada(tmp_path):
    index, caps = construir(tmp_path, {"formato": "texto_musica", "music": _con_musica(tmp_path)}, palabras=FRASES)
    assert 'class="clip cap' not in caps
    assert re.search(r'<div id="rotulo" class="clip" data-start="0.000"', index)
    video = re.search(r'<video id="talk"[^>]*>', index).group(0)
    assert "muted" in video and 'data-has-audio="true"' not in video
    musica = re.search(r'<audio id="music"[^>]*>', index).group(0)
    assert '&quot;v&quot;:0.2' not in musica  # la música es lo que suena: no va de fondo


def test_texto_musica_manteniendo_la_voz_al_30(tmp_path):
    index, _ = construir(tmp_path, {"formato": "texto_musica", "audio": {"voz": "mantener"},
                                    "music": _con_musica(tmp_path)}, palabras=FRASES)
    video = re.search(r'<video id="talk"[^>]*>', index).group(0)
    assert 'data-has-audio="true"' in video and 'data-volume="0.3"' in video


def test_texto_musica_sin_pista_no_calla_la_voz(tmp_path):
    index, _ = construir(tmp_path, {"formato": "texto_musica"}, palabras=FRASES)
    video = re.search(r'<video id="talk"[^>]*>', index).group(0)
    assert 'data-has-audio="true" data-volume="1"' in video


# ------------------------------------------------------------------ revisión 22-dic
def _caja_rotulo(index):
    """(arriba, abajo) en px del rótulo, con lo que dice su HTML y su CSS (el check no lo mide: lleva data-layout-ignore)."""
    top = int(re.search(r'<div id="rotulo"[^>]*style="[^"]*top:(\d+)px', index).group(1))
    css = re.search(r"#rotulo-t \{[^}]*\}", index).group(0)
    size = int(re.search(r"font-size:(\d+)px", css).group(1))
    lineas = int(re.search(r"-webkit-line-clamp:(\d+)", css).group(1))
    relleno = 24 if "padding" in css or re.search(r'<div id="rotulo"[^>]*padding', index) else 0
    return top, top + size * 1.15 * lineas + relleno


def test_el_rotulo_no_pisa_los_subtitulos(tmp_path):
    # Sin look.caption y sin escenas, los subtítulos van abajo en la zona segura: 1330 − alto de un renglón de 86 px.
    index, _ = construir(tmp_path, {"rotulo": {"y": 1300, "size": 100, "lineas": 4, "fondo": "franja"}}, palabras=FRASES)
    arriba, abajo_ = _caja_rotulo(index)
    assert arriba >= 120 and abajo_ + 20 <= 1330 - estilo.alto_subtitulo(86), (arriba, abajo_)
    otro = tmp_path / "otro"
    otro.mkdir()
    index, _ = construir(otro, {"rotulo": {"y": 900, "size": 64, "lineas": 2}, "look": {"caption": {"y": 1012}}},
                         palabras=FRASES)
    arriba, abajo_ = _caja_rotulo(index)
    assert abajo_ + 20 <= 1012, (arriba, abajo_)


def test_cta_activo_mal_escrito_cuenta_como_cierre(tmp_path):
    spec_cta = {"t": 4.0, "box_at": 4.4, "type_at": 4.8, "dm_at": 5.2, "keyword": "PALABRA", "activo": "no"}
    index, _ = construir(tmp_path, {"rotulo": {"hasta": "final"}, "cta": spec_cta}, palabras=FRASES)
    t_cta = float(re.search(r'<div id="cta"[^>]*data-start="([\d.]+)"', index).group(1))
    dur = float(re.search(r'<div id="rotulo" class="clip" data-start="0.000" data-duration="([\d.]+)"', index).group(1))
    assert dur <= t_cta + 0.01


def test_texto_musica_sin_pista_mantiene_los_subtitulos(tmp_path):
    _, caps = construir(tmp_path, {"formato": "texto_musica"}, palabras=FRASES)
    assert 'class="clip cap' in caps


def test_rotulo_sin_texto_no_se_pone_ni_cuenta_como_gancho(tmp_path):
    index, _ = construir(tmp_path, {"rotulo": {}}, palabras=[{"text": " ", "start": 0.1, "end": 0.3}])
    assert 'id="rotulo"' not in index and "#rotulo-t" not in index
    assert calidad.momento_del_gancho('<div id="rotulo" class="clip" data-start="0.000" data-duration="3.000" '
                                      'style=""><div id="rotulo-t"></div></div>') is None


# ------------------------------------------------------------------ 22-dic: lo que pide el chat (rótulo propio y aviso)
def test_rotulo_propio_manda_sobre_la_voz_y_sale_escapado(tmp_path):
    index, _ = construir(tmp_path, {"rotulo": {"texto": "gancho", "propio": "HOTEL <b>DE PRUEBA"}}, palabras=FRASES)
    assert '<div id="rotulo-t">HOTEL &lt;b&gt;DE PRUEBA</div>' in index
    for malo in ("", "  ", "uno\ndos", "x" * 81, 7, None):
        assert "propio" not in estilo.leer({"rotulo": {"propio": malo}})["rotulo"]


def test_el_aviso_del_cierre_no_pisa_los_subtitulos(tmp_path):
    """Caso real: subtítulos en y=1120 y el aviso en 1162: el check daba content_overlap y el render no salía."""
    teaser = {"html": "Aviso", "from": 0}
    index, _ = construir(tmp_path, {"teaser": teaser, "look": {"caption": {"size": 68, "y": 1120}}}, palabras=FRASES)
    top = float(re.search(r"#teaser \{ position:absolute; left:132px; top:([\d.]+)px", index).group(1))
    assert 120 <= top and top + 64 <= 1120, top
    otro = tmp_path / "otro"
    otro.mkdir()
    index, _ = construir(otro, {"teaser": teaser, "look": {"caption": {"size": 68, "y": 700}}}, palabras=FRASES)
    assert "left:132px; top:1162px" in index
