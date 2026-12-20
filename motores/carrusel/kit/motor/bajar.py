"""Descarga los slides de un post de Instagram con ScrapeCreators: bajar.py <url> <destino>

Para las pruebas sin gasto (motor/pruebas/correr.sh):
  SC_RESPUESTA=<archivo.json>  lee la respuesta guardada en vez de llamar a ScrapeCreators (no gasta créditos)
  SC_SIN_IMAGENES=1            no baja las imágenes: deja en su sitio una imagen de prueba
"""
import json, os, re, shutil, sys, urllib.error, urllib.parse, urllib.request

AQUI = os.path.dirname(os.path.abspath(__file__))


def link_limpio(url):
    """https://www.instagram.com/p/CODIGO/ a partir de cualquier forma del link: con usuario delante
    (instagram.com/usuario/p/CODIGO/), con ?img_index=1, ?igsh=… o sin www. Si no reconoce el código, lo deja igual."""
    m = re.search(r"instagram\.com/(?:[A-Za-z0-9._]+/)?(p|reels?|tv)/([A-Za-z0-9_-]+)", url)
    if not m:
        return url.strip()
    tipo = "p" if m.group(1) == "p" else "reel"
    return f"https://www.instagram.com/{tipo}/{m.group(2)}/"


def respuesta(url):
    guardada = os.environ.get("SC_RESPUESTA")
    if guardada:
        return json.load(open(guardada, encoding="utf-8"))
    q = urllib.parse.urlencode({"url": url, "include_play_count": "false"})
    # con el User-Agent por defecto de Python ("Python-urllib/…") el cortafuegos de la API responde 403
    r = urllib.request.Request("https://api.scrapecreators.com/v1/instagram/post?" + q,
                               headers={"x-api-key": os.environ["SC_KEY"].strip(), "User-Agent": "Mozilla/5.0 (carrusel-creator-pro)", "Accept": "application/json"})
    try:
        return json.load(urllib.request.urlopen(r, timeout=120))
    except urllib.error.HTTPError as e:
        detalle = e.read(2000).decode("utf-8", "replace").strip().replace("\n", " ")
        try:
            cuerpo = json.loads(detalle)
        except ValueError:
            cuerpo = {}
        cuerpo = cuerpo if isinstance(cuerpo, dict) else {}
        mensaje = str(cuerpo.get("message") or "")
        # la app busca esta marca para no contar el crédito que ScrapeCreators no cobró
        sin_cobro = " SIN_COBRO_SCRAPECREATORS" if cuerpo.get("credits_charged") == 0 else ""
        if "age restricted" in mensaje.lower():
            raise SystemExit("FALLO_SCRAPECREATORS: Ese post tiene restricción de edad en Instagram y ScrapeCreators solo baja posts públicos. Prueba con otro carrusel (no se gastó ningún crédito)." + sin_cobro)
        if "private" in mensaje.lower():
            raise SystemExit("FALLO_SCRAPECREATORS: Ese post es de una cuenta privada y ScrapeCreators solo baja posts públicos. Prueba con otro carrusel." + sin_cobro)
        motivo = {401: "la clave no es válida", 403: "la clave no tiene permiso o la petición fue bloqueada", 402: "no quedan créditos", 429: "demasiadas peticiones seguidas: espera un minuto"}.get(e.code, "error del servicio")
        raise SystemExit(f"FALLO_SCRAPECREATORS: ScrapeCreators respondió {e.code} ({motivo}). {detalle[:200]}{sin_cobro}")
    except urllib.error.URLError as e:
        raise SystemExit(f"FALLO_SCRAPECREATORS: no se pudo conectar con ScrapeCreators ({e.reason}). Revisa tu conexión a internet.")


def bajar(u, p):
    if os.environ.get("SC_SIN_IMAGENES") == "1":
        prueba = "video_prueba.mp4" if p.endswith(".mp4") else "slide_prueba.jpg"
        shutil.copy(os.path.join(AQUI, "pruebas", prueba), p); return
    # PARCHE Maestria Clips: los src vienen de ScrapeCreators; solo https (nunca file:// ni la red local por http)
    if urllib.parse.urlsplit(u).scheme != "https":
        raise ValueError(f"enlace que no es https: {u[:100]}")
    rq = urllib.request.Request(u, headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(rq, timeout=120) as s, open(p, "wb") as f:
        shutil.copyfileobj(s, f)  # por trozos: un vídeo no entra entero en memoria


NO_ES_CARRUSEL = 6  # código de salida: el link es de un reel o de una foto suelta (la app lo enseña en una ventana)


def no_es_carrusel(que):
    print(f"NO_ES_CARRUSEL: Ese link es de {que}, no de un carrusel. Pega el link de un post con varios slides.")
    sys.exit(NO_ES_CARRUSEL)


def main(url, dest):
    # un reel se reconoce por el link: se para sin llamar a ScrapeCreators (no gasta crédito)
    url = link_limpio(url)
    if re.search(r"instagram\.com/(reels?|tv)/", url):
        no_es_carrusel("un reel")
    if os.path.exists(dest):
        raise SystemExit(f"Ya existe {dest}: bórralo o usa otro nombre.")
    d = respuesta(url); d = d.get("data") or d
    m = d.get("xdt_shortcode_media") or {}
    if not m:
        raise SystemExit("La API no devolvió el post: " + str(d)[:300])
    kids = [e["node"] for e in m.get("edge_sidecar_to_children", {}).get("edges", [])]
    if not kids:  # una foto suelta o un vídeo publicado con /p/: solo se sabe después de preguntar (1 crédito)
        no_es_carrusel("un vídeo" if m.get("is_video") else "una foto suelta")
    # todos o ninguno: primero se comprueba que cada slide trae imagen; los de vídeo cuentan con su portada
    # (antes se saltaban y un carrusel de 6 con 3 vídeos se quedaba en 3 slides, sin avisar)
    srcs = []; videos = []; vurls = {}
    for i, kd in enumerate(kids, 1):
        res = sorted(kd.get("display_resources") or [], key=lambda x: x.get("config_width", 0))
        src = res[-1]["src"] if res else kd.get("display_url")
        if not src:
            raise SystemExit(f"FALTA_SLIDE: el slide {i} de {len(kids)} no trae imagen. No se descarga nada para no dejar el carrusel a medias; prueba de nuevo en unos minutos.")
        srcs.append(src)
        if kd.get("is_video"):
            videos.append(i)
            if kd.get("video_url"):
                vurls[i] = kd["video_url"]
    # se baja a una carpeta provisional: solo pasa a su sitio si bajan todos
    tmp = dest + ".bajando"; shutil.rmtree(tmp, ignore_errors=True); os.makedirs(tmp)
    try:
        for i, src in enumerate(srcs, 1):
            try:
                bajar(src, f"{tmp}/slide_{i:02d}.jpg")
            except Exception as e:
                raise SystemExit(f"FALLO_DESCARGA: no se pudo bajar el slide {i} de {len(srcs)} ({e}). No queda nada a medias; prueba de nuevo.")
        # el vídeo de cada slide que lo tenga, para que «montar» lo pegue en la tarjeta (Fernando, 03-12-2026); si falla, se sigue con la portada
        for i, u in vurls.items():
            try:
                bajar(u, f"{tmp}/slide_{i:02d}.mp4")
            except Exception as e:
                print(f"AVISO: el vídeo del slide {i} no se pudo bajar ({e}); se usará su portada.")
        cap = (m.get("edge_media_to_caption", {}).get("edges") or [{}])[0].get("node", {}).get("text", "")
        user = (m.get("owner") or {}).get("username", "")
        likes = (m.get("edge_media_preview_like") or {}).get("count", "")
        com = (m.get("edge_media_to_parent_comment") or m.get("edge_media_preview_comment") or {}).get("count", "")
        nota = (f"Slides de vídeo (se usa su portada): {', '.join(map(str, videos))}\n"
                f"{aviso_videos(videos)}\n") if videos else ""
        open(f"{tmp}/info.txt", "w", encoding="utf-8").write(f"URL: {url}\nCuenta: @{user}\nComentarios: {com}\nLikes: {likes}\nSlides: {len(srcs)}\n{nota}\nTexto:\n{cap}\n")
        os.rename(tmp, dest)
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    print(f"{len(srcs)} de {len(srcs)} slides descargados en {dest}" + (f" ({len(videos)} de vídeo: se usa su portada)" if videos else ""))
    if videos:
        print(aviso_videos(videos))


def aviso_videos(videos):
    # la portada de un vídeo puede ser un fotograma vacío: en ig_DeowQQujtBn el slide 2 salió en negro (19-10-2026)
    return (f"AVISO_VIDEOS: los slides {', '.join(map(str, videos))} son vídeo en el original. Su portada puede no enseñar lo que pasa dentro "
            "(un fondo negro, una pantalla vacía). Míralos en Instagram antes de escribir la ficha y, si el slide se mueve, haz que el tuyo se mueva igual.")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
