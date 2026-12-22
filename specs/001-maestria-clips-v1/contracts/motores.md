# Contrato de los motores (programas Python)

Todo motor (transcribir, recortar, editar con reelkit, versiones, huella dHash, carruseles, voz) se llama igual y se prueba solo, sin la app.

## Llamada

```
python3 motores/<nombre>/ejecutar.py --entrada <carpeta>/entrada.json
```

El servidor crea `<carpeta>` dentro de `datos/trabajos/<id_trabajo>/`, escribe `entrada.json`, lanza el motor y lee `resultado.json`.

## entrada.json

```json
{
  "version_contrato": 1,
  "trabajo_id": "01J…",
  "motor": "reelkit",
  "marca_id": "01J…",
  "entradas": { "video": "ruta/relativa.mp4", "transcripcion": "ruta/relativa.json" },
  "opciones": { "formato": "titulo_subrayado", "idioma": "es-latino" },
  "carpeta_salida": "salida/"
}
```

- Las rutas son relativas a la carpeta del trabajo. Nunca se pasan claves: si el motor necesita un servicio externo, el servidor le da la clave por variable de entorno solo durante la ejecución.

## resultado.json

```json
{
  "version_contrato": 1,
  "estado": "ok",
  "archivos": [ { "ruta": "salida/v1.mp4", "tipo": "video", "bytes": 1234567 } ],
  "datos": { "duracion_s": 58.2, "huella_dhash": ["a1b2…", "c3d4…"] },
  "avisos": [],
  "error": null,
  "tiempos_s": { "total": 41.0 }
}
```

- `estado`: `ok` o `error`. En error: `error = { "codigo": "…", "mensaje": "en español, para una persona", "detalle": "…técnico…" }`.
- Salida estándar: una línea JSON por evento `{ "progreso": 0.4, "paso": "transcribiendo" }`. El servidor la muestra en la barra de progreso y la guarda en `actividad`.
- Código de salida: 0 si `estado=ok`, 1 si error. Un motor que muere sin escribir `resultado.json` se registra como «cierre inesperado».

## Reglas

1. Un motor no toca `maestria.db`; solo su carpeta.
2. Un motor no abre red salvo el que lo declara (`descargar`, `voz`).
3. Cada motor trae una carpeta `pruebas/` con una entrada de ejemplo y el resultado esperado; la fase solo se da por terminada si pasa.
4. Los motores pesados (vídeo, Whisper) los ejecuta el hilo único (FR-041).

## Códigos de error

Todos los `error.codigo` que puede escribir un motor en `resultado.json`. «comun» = `motores/comun/` (lo puede dar cualquier motor que lo use). La app enseña `error.mensaje` (en inglés, `trab_err.<codigo>` si existe; regla 45). **Reintentar** (botón, una vez, al pulsarlo; regla 22) solo sale con `sin_conexion`; con los demás no hay botón: la persona corrige lo que dice el mensaje y vuelve a lanzar la acción. La prueba `motores/comun/pruebas/test_codigos_contrato.py` lee los códigos del código y falla si esta tabla se desincroniza.

| Código | Motores | Cuándo | App |
|---|---|---|---|
| `entrada_invalida` | comun | `entrada.json` dañado, no cumple el esquema, es de otro motor o una entrada está fuera de la carpeta del trabajo | Mensaje; sin Reintentar |
| `entrada_falta` | comun | Falta un archivo de `entradas` o no existe | Mensaje; sin Reintentar |
| `fallo_interno` | comun | Excepción no prevista dentro del motor (el detalle lleva la traza) | Mensaje; sin Reintentar (se relanza la acción; si se repite, Logs) |
| `sin_espacio` | comun | Disco lleno (ENOSPC) al escribir o en la salida de un programa (regla 38) | Mensaje; sin Reintentar |
| `cierre_inesperado` | comun | Lo escribe `lanzar()` (solo pruebas): el motor murió sin dejar un `resultado.json` válido. La app da el mismo código por su cuenta (tabla de abajo) | Mensaje; sin Reintentar |
| `tiempo_agotado` | comun | Lo escribe `lanzar()`, que **solo usan las pruebas**: el motor superó su límite. En la app el mismo caso es `motor_colgado` (tabla de abajo) | Mensaje; sin Reintentar |
| `falta_programa` | comun | ffmpeg, ffprobe, exiftool, whisper-cli o yt-dlp no están en el PATH | Mensaje (instalador); sin Reintentar |
| `video_ilegible` | comun, analisis_reel, descargar, estilo_local, fijado_youtube, limpiar, recortar, reelkit, transcribir, versiones | ffprobe/ffmpeg no lee el vídeo o un fotograma; archivo dañado, truncado o que no es vídeo; lo descargado no es un vídeo | Mensaje; sin Reintentar |
| `sin_imagen` | comun | El archivo no tiene pista de vídeo (solo sonido) | Mensaje; sin Reintentar |
| `titulo_invalido` | comun | `opciones.titulo_texto` vacío o de más de 120 caracteres | Mensaje; sin Reintentar |
| `titulo_fallido` | comun | HyperFrames no pudo dibujar el PNG del título | Mensaje; sin Reintentar |
| `transcripcion_invalida` | comun, analisis_reel, recortar, reelkit | La transcripción no es JSON, no es un objeto o tiene palabras sin texto, inicio o fin | Mensaje; sin Reintentar |
| `url_invalida` | descargar, carrusel | El enlace no es http(s) con servidor, tiene espacios, empieza por «-» o pasa de 2048 caracteres (carrusel: o no es de instagram.com) | Mensaje; sin Reintentar |
| `sin_conexion` | descargar | yt-dlp falla porque el equipo no tiene red (no resuelve el nombre, red inalcanzable, sin ruta) | Texto común de sin conexión **con Reintentar** |
| `descarga_fallida` | descargar | yt-dlp falla por otro motivo (enlace caducado, privado o que no es de un vídeo) | Mensaje con la ayuda de subirlo a mano; sin Reintentar |
| `drive_no_publico` | descargar | El enlace de Google Drive no es público: Drive responde 401/403/404, con una página (inicia sesión) o repite su aviso de virus (V2-FR-062) | Mensaje con cómo compartirlo («Cualquier persona con el enlace»); sin Reintentar |
| `video_corto` | huella, versiones | La imagen dura 8 s o menos (huella) o menos de 11 s (versiones) | Mensaje; sin Reintentar |
| `tramos_invalidos` | versiones | `opciones.tramos` no es una lista de tramos `[inicio, fin]` seguidos desde el segundo 0, dentro del clip, con el número de tramos permitido y cada uno del largo mínimo | Mensaje; sin Reintentar |
| `ganchos_invalidos` | versiones | `opciones.ganchos` no trae un gancho distinto por formato, de 1 al máximo de caracteres del título | Mensaje; sin Reintentar |
| `formato_no_admitido` | limpiar | exiftool no sabe escribir ese formato (solo MP4 o MOV) | Mensaje; sin Reintentar |
| `limpieza_fallida` | limpiar | exiftool falla por otro motivo | Mensaje; sin Reintentar |
| `ubicacion_invalida` | limpiar | `opciones.ubicacion` sin latitud/longitud numéricas en rango | Mensaje; sin Reintentar |
| `opciones_invalidas` | recortar, reelkit, carrusel, fijado_youtube, analisis_reel | `opciones.rafagas_max` no es un entero de 0 a 20 (analisis_reel); `min_s`/`max_s` no son segundos > 0 con `min_s` ≤ `max_s`, o `max_clips` no es un entero de 1 a 20 (recortar); `opciones.mejoras` no es un objeto de `enfasis`, `muletillas`, `umbral_auto`, `cierre_sync`, `volumen` con true/false (reelkit); `opciones.orden` desconocida, sin `opciones.marca`, ficha mal formada, slide `n` fuera de la ficha, `lista` que no son números, o la orden pide una ficha que aún no existe (carrusel) | Mensaje; sin Reintentar |
| `tramo_invalido` | recortar | `opciones.tramo` no es `{inicio, fin}` con números finitos, 0 ≤ `inicio` < `fin` ≤ duración de la imagen + 0,01 s y de 8 a 90 s de largo (con `tramo` se ignoran `max_clips`, `min_s` y `max_s`) | Mensaje; sin Reintentar |
| `sin_candidatos` | recortar | No hay ningún tramo de habla de al menos `min_s` dentro de la imagen | Mensaje; sin Reintentar |
| `corte_fallido` | recortar | ffmpeg no pudo cortar un clip | Mensaje; sin Reintentar |
| `falta_reelkit` | reelkit | No está la copia del kit ni `MCLIPS_REELKIT` | Mensaje (instalador); sin Reintentar |
| `spec_invalido` | reelkit | `spec.json` no es JSON o no es un objeto | Mensaje; sin Reintentar |
| `efectos_fallidos` | reelkit | El spec pide los efectos de sonido propios (`audio.sfx: "propios"`) y ffmpeg no los pudo sintetizar (`motores/reelkit/sfx.py`) | Mensaje; sin Reintentar |
| `musica_fallida` | reelkit | Llega `entradas.musica` y ffmpeg no la pudo pasar a `assets/music.m4a` (audio dañado o que no es audio) | Mensaje; sin Reintentar |
| `falta_blender` | objeto3d | No se encuentra Blender (ni `MCLIPS_BLENDER` ni la app en /Applications) | Mensaje (instalar Blender); sin Reintentar |
| `blender_fallido` | objeto3d | Blender sin ventana sale con error o hace menos fotogramas de los pedidos | Mensaje; sin Reintentar |
| `video_fallido` | objeto3d | ffmpeg no pudo pasar los fotogramas a `objeto.webm` con fondo transparente | Mensaje; sin Reintentar |
| `velocidad_invalida` | reelkit | `opciones.velocidad` no es un número de 0,5 a 100 | Mensaje; sin Reintentar |
| `cortes_invalidos` | reelkit | `opciones.cortes` no es una lista de hasta 50 pares `[a, b]` con 0 ≤ a < b ≤ duración del clip | Mensaje; sin Reintentar |
| `captura_ilegible` | reelkit | Una `captura_*` no es una imagen legible | Mensaje; sin Reintentar |
| `sin_audio` | reelkit, transcribir | El vídeo no tiene pista de sonido | Mensaje; sin Reintentar |
| `sin_voz` | reelkit | No se detecta voz dentro de la imagen | Mensaje; sin Reintentar |
| `preparacion_fallida` | reelkit | ffmpeg no pudo cortar silencios y acelerar | Mensaje; sin Reintentar |
| `clip_muy_corto` | reelkit | La voz no da para montar el estilo ni encogiendo sus tiempos | Mensaje; sin Reintentar |
| `reelkit_fallido` | reelkit | `reelkit.py init` falló | Mensaje; sin Reintentar |
| `render_fallido` | reelkit, fijado_youtube | `reelkit.py render` falló o no dejó `renders/reel.mp4`; HyperFrames no dibujó las tarjetas del fijado (fijado_youtube) | Mensaje; sin Reintentar |
| `idioma_invalido` | transcribir, versiones | `opciones.idioma` no es un texto (transcribir) o no es `neutro`, `latino`, `es-ES` ni `en` (versiones, V2-FR-061) | Mensaje; sin Reintentar |
| `falta_modelo` | transcribir | No se encuentra el modelo de Whisper en ninguna de sus carpetas | Mensaje (instalador); sin Reintentar |
| `audio_ilegible` | transcribir | ffmpeg no pudo sacar el sonido a WAV | Mensaje; sin Reintentar |
| `transcripcion_fallida` | transcribir | whisper-cli falló o no dejó su JSON | Mensaje; sin Reintentar |
| `guion_sin_slides` | carrusel | Orden `guion`: el texto no tiene ningún bloque «SLIDE n» | Mensaje; sin Reintentar |
| `codex_limite` | carrusel | Codex llegó al límite de uso de la cuenta (kit 2 / `LIMITE_DE_USO`) | Mensaje (se puede volver a lanzar más tarde); sin Reintentar |
| `codex_sin_imagenes` | carrusel | Codex terminó sin ninguna imagen (kit `INCOMPLETO: 0/N`): casi siempre, la cuenta de Codex no tiene la herramienta `image_gen` (prueba real del 14-dic) | Mensaje: revisar el plan de ChatGPT y volver a entrar con `codex logout` / `codex login`; sin Reintentar |
| `codex_sin_cupo` | carrusel | Se pasaría del tope diario de imágenes de la cuenta (kit 3 / `SIN_CUPO`) | Mensaje; sin Reintentar |
| `marca_incompleta` | carrusel | Al kit de marca le faltan fotos, referencia de estilo, ropa o color, o una foto no está subida (kit 5, `FALTA_MARCA`, `FALTA_REFERENCIA`) | Mensaje (kit de marca); sin Reintentar |
| `no_es_carrusel` | carrusel | El enlace es de un reel, un vídeo o una foto suelta (kit 6 / `NO_ES_CARRUSEL`) | Mensaje de `NO_ES_CARRUSEL`; sin Reintentar |
| `codex_ocupado` | carrusel | Ya hay otra generación o corrección en marcha (kit 7 / `OCUPADO`; también lo mira el envoltorio antes) | Mensaje (se puede volver a lanzar); sin Reintentar |
| `orden_dudoso` | carrusel | La lectura de los slides (OCR) dice que Codex los devolvió desordenados (kit 8) | Mensaje; sin Reintentar |
| `claude_sin_sesion` | carrusel | `SESION_CLAUDE_CADUCADA` en `ficha_ia`, `descripcion` o `variaciones` | Mensaje (iniciar sesión en Claude); sin Reintentar |
| `ficha_con_fallos` | carrusel | `ficha.py comprobar` frena la generación (`FICHA CON FALLOS`; el detalle lleva los fallos) | Mensaje con los avisos de la ficha; sin Reintentar |
| `fallo_carrusel` | carrusel | El kit falló por otro motivo (también si la simulación de Codex no se pudo preparar) | Mensaje (se puede volver a lanzar); sin Reintentar |
| `version_fallida` | versiones | ffmpeg no pudo crear una de las 5 versiones | Mensaje; sin Reintentar |
| `sin_frases` | fijado_youtube | El bloc no trae ninguna frase con texto (v2, F8) | Mensaje; sin Reintentar |
| `demasiadas_frases` | fijado_youtube | El bloc trae más de 100 frases (v2, F8) | Mensaje con cuántas sobran; sin Reintentar |
| `frase_larga` | fijado_youtube | Una frase pasa de 150 caracteres (v2, F8) | Mensaje con el número de la frase; sin Reintentar |
| `sin_frame` | fijado_youtube | Ni `entradas.frame` (foto) ni `entradas.video` (v2, F8) | Mensaje; sin Reintentar |
| `frame_ilegible` | fijado_youtube | ffmpeg no lee la foto del frame (v2, F8) | Mensaje; sin Reintentar |
| `segundo_fuera` | fijado_youtube | `opciones.segundo` está en o más allá del final de la imagen del vídeo (v2, F8) | Mensaje con lo que dura; sin Reintentar |
| `archivo_grande` | descargar | Sin `opciones.aceptar_grande`, el vídeo pasa de 5 GB: yt-dlp lleva `--max-filesize` y Drive se corta por `Content-Length` o por lo ya leído (M5-2, 17-dic). Mismo código que la subida (FR-046) | La pantalla pide confirmar el tamaño y reenvía con `aceptar_grande`; sin Reintentar |
| `drive_no_publico` | descargar | El enlace de Google Drive no es público: Drive responde 403/404, devuelve una página (inicia sesión) o repite el aviso de virus (v2) | Mensaje con cómo compartirlo («Cualquier persona con el enlace»); sin Reintentar |
| `tramos_invalidos` | versiones | `opciones.tramos` no son de 3 a 8 tramos `[inicio, fin]` seguidos desde el segundo 0, de al menos 0,5 s y dentro del clip (v2) | Mensaje; sin Reintentar |
| `ganchos_invalidos` | versiones | `opciones.ganchos` no son 5 textos distintos de 1 a 120 caracteres (v2; con `gancho_aspecto` «classic», de 1 a 44 en 2 líneas de 22) | Mensaje; sin Reintentar |
| `aspecto_invalido` | comun, versiones | `opciones.gancho_aspecto` no es `maestria` ni `classic` (decisión 3.6, diseño 2026-12-16-ganchos-que-aprenden) | Mensaje; sin Reintentar |
| `ffmpeg_sin_filtros` | versiones | No se pudo leer `ffmpeg -filters` al mirar si está `signature` (D10). Lo recoge el propio motor: cae a dHash y el trabajo sigue | Nunca llega a la app (mensaje en `trab_err` por si acaso) |
| `signature_fallida` | versiones | `signature` de ffmpeg falla al comparar las versiones (D10). Lo recoge el propio motor: cae a dHash y el trabajo sigue | Nunca llega a la app (mensaje en `trab_err` por si acaso) |

### reelkit · `entradas.musica` (música de la marca, diseño 2026-12-14 parte B)

- Opcional: la pista de la marca (MP3, M4A o WAV). La app la busca en `pista_musica` (de la marca y no borrada) y la pasa como cualquier otra entrada.
- Con ella, el motor la pasa con ffmpeg a `proyecto/assets/music.m4a` (AAC, en bucle con `-stream_loop -1` y cortada a lo que dura la voz montada ÷ velocidad + 15 s) y el `spec.json` del proyecto lleva `music.src = "assets/music.m4a"`. El resto de `spec.music` (`pista`, `bed`, `intro`, `media_start`) se conserva; si el spec no trae `music`, va `{ src, bed: 0.2, intro: 0.2, media_start: 0 }`.
- Sin ella, el motor quita `music` del spec: el reel sale sin música (nunca se usa una ruta que venga en el spec).
- Si ffmpeg no puede, `musica_fallida`. Los `AVISO:` del kit sobre la música ya no se filtran.

### reelkit · `entradas.logo` (logo de la marca en el cierre, diseño 2026-12-14-logo-en-el-cierre)

- Opcional: el logo de Mi marca (PNG, JPEG o WebP). La app lo lee de `marca.logo_ruta` al encolar cada render de una edición (no lo guarda en el estilo ni en la edición: un logo nuevo entra en el siguiente render). Sin logo propio no va.
- Con él, el motor lo copia a `proyecto/assets/brand/logo.<ext>` y el `spec.json` del proyecto lleva `brand.logo` con esa ruta; el kit lo pone en el cierre (`#cta-logo`, encima de la caja o del texto). Con otra extensión, aviso y sin logo.
- Sin él, el motor quita `brand.logo` del spec (nunca se usa una ruta que venga en el spec); el kit solo acepta `assets/brand/logo.(png|jpg|jpeg|webp)`.

## Códigos que pone la app, no el motor (`app/src/lib/motores.ts`, `trabajos.ts`)

El servidor no usa `lanzar()` (es solo para las pruebas de `motores/comun`): lanza el motor con `ejecutarMotor()` y, cuando
el motor no llega a escribir su `resultado.json`, el trabajo falla con uno de estos (M5-6, 17-dic):

| Código | Cuándo |
|---|---|
| `motor_colgado` | El motor pasó su tiempo máximo (por tipo desde el 17-dic: reelkit y versiones 45 min, recortar 30, descargar 60, huella 10, limpiar 5, transcribir 2 h; `MCLIPS_MOTOR_TIMEOUT_MS` manda sobre todos) y se mató su grupo de procesos |
| `cancelado` | La persona pulsó «Cancelar» (`POST /api/trabajos/:id/cancelar`) y se mató el motor en curso |
| `sin_espacio` | El motor murió sin `resultado.json` y su stderr dice «No space left on device» o ENOSPC (regla 38) |
| `cierre_inesperado` | El motor murió sin `resultado.json` por otro motivo |
| `python_falta` | No se encuentra Python para lanzar el motor |
| `motor_no_arranca` | Python está pero el proceso no arranca |
| `motor_desconocido`, `entrada_invalida`, `entrada_falta` | Antes de lanzar: el motor no existe, un nombre de entrada o subcarpeta no vale, o falta un archivo |
| `resultado_invalido` | El `resultado.json` es correcto para el motor pero no trae lo que la app necesita (un archivo fuera de la carpeta, sin vídeo…) |

## Motores previstos

| Motor | Entrada | Salida |
|---|---|---|
| `descargar` | URL o carpeta; o `opciones.modo = "fotogramas"` con reels de Competencia | vídeo local + metadatos; o un JPG por reel (ver «Motor descargar · modo `fotogramas`») |
| `transcribir` | vídeo | `transcripcion.json` con palabras y tiempos |
| `recortar` | vídeo largo + transcripción | lista de clips puntuados + vídeos 9:16 |
| `reelkit` | clip + transcripción + estilo (+ música, opcional) | vídeo editado con subtítulos y títulos |
| `versiones` | vídeo editado | 5 variantes con huella dHash distinta; con audio, su huella de audio y si es distinto (B1) |
| `limpiar` | vídeo (+ `opciones.ubicacion` opcional) | vídeo sin metadatos (`exiftool`); con ubicación, solo con esas coordenadas |
| `huella` | vídeo | dHash de los segundos 3 y 8 y `huella_audio` (landmarks del audio, null sin audio; B1) |
| `carrusel` | ficha + guion | PNG por diapositiva + zip |
| `voz` | texto + voz | audio (ElevenLabs o VoiceStudio) |
| `avatar` | guion + avatar | vídeo (HeyGen) |
| `objeto3d` | `opciones.objeto` (carpeta, monedas, trofeo, cohete, bombilla, check, cruz, regalo, corazon, rayo, reloj, maletin, estrella, flecha, candado, megafono, diana, casa; los 10 últimos desde el 14-dic) + colores de la marca | `objeto.webm` (VP9 con alfa, 480×480), hecho en Blender sin ventana (2026-12-14) |
| `analisis_reel` | `video` (+ `transcripcion`, opcional); `opciones.rafagas_max` (0–20, 12 por defecto) | mide la edición de un reel: cortes clasificados, zooms, flashes, golpes de sonido, pulso; tiras de fotogramas (ver «Motor analisis_reel») |
| `estilo_local` | `video` (un vídeo propio); sin opciones | ficha del estilo sin créditos: cortes, transiciones, color y encuadre (ver «Motor estilo_local») |
| `fijado_youtube` | `frame` (foto) o `video` + `opciones.segundo`; `opciones.frases` (1–100, ≤ 150 caracteres), `opciones.canal` | `fijado-NN.jpg` 1080×1350 por frase, tarjeta estilo YouTube dibujada con HyperFrames, sin metadatos (v2, F8, 2026-12-15) |

- **Versiones: gancho y orden (V2-FR-061, hallazgo 6 de la auditoría del 16-dic).** `entradas.video` (+ `titulo` PNG, opcional). `opciones`: `titulo_texto` (gancho de partida; la app, sin título, manda la primera frase de la transcripción del clip), `ganchos` (5 textos, mandan sobre `titulo_texto`), `idioma` (idioma de textos de la marca: `neutro`, `latino`, `es-ES` o `en`; elige las plantillas de los ganchos; sin él, español), `gancho_aspecto` (`maestria` por defecto o `classic`: el texto «Classic» de Instagram de MaesTrials, cajas negras unidas en MAYÚSCULAS a la izquierda con Instrument Sans, fuente en `motores/comun/fuentes`; con él los ganchos van de 1 a 44 caracteres en 2 líneas de 22 y van a la izquierda también en `franjas_titulo`; sale en `datos.versiones[].gancho_aspecto`, null sin gancho), `tramos` (`[[inicio, fin], …]`, de 3 a 8, seguidos desde 0; la app los manda en los límites de frase). El **último tramo es el cierre** (CTA y logo): se alarga hasta el final del clip y queda siempre al final; solo se reordenan los anteriores (`datos.versiones[].cambios.orden_tramos`; con 3 tramos solo hay 2 órdenes y se repiten). Sin `tramos`: 4 tramos, el cierre es el último 30 % entero y el resto se parte en 3, con cada corte llevado a la mitad de un silencio a 1,5 s o menos (el del cierre, solo hacia antes).
- **Huella de audio (B1 · CLIP-15, 2026-12-21; idea de dpwe/audfprint, MIT).** `comun/huella.py`: `huella_audio(video)` da los landmarks del audio (lista de enteros `t << 20 | hash`, mono a 11 025 Hz; `null` sin pista de audio) y `parecido_audio(a, b)` la parte (0–1) que coincide con el mismo desfase; «mismo audio» desde `UMBRAL_AUDIO` = 0,2 (sin calibrar con voz real). El motor `huella` la añade en `datos.huella_audio`. El motor `versiones`, con audio, pone en cada versión `audio_distinto: { distinto, parecido }` (los landmarks no van en el resultado: solo se usan para comparar) (parecido = el mayor con otra versión de la tanda) y en `datos.distintas_de_verdad.audio = { versiones: [{ numero, distinto, parecido }], umbral, metodo: "landmarks" }`; sin audio, `null` y sin `audio`. Si alguna comparte audio, aviso «Mismo audio…». Sin códigos de error nuevos (un audio ilegible da `video_ilegible` en `versiones`; en `huella`, aviso y `huella_audio` null, para no perder el dHash). La app lo pinta en Versiones (línea «Audio distinto» de cada versión).
- **Objeto 3D del gancho (2026-12-14, diseño `gancho-3d`).** Si el spec de reelkit trae `hook.archivo` = `assets/3d/obj3d_99.webm` y ese archivo existe (la app lo pasa en la entrada `obj3d_99`, que `ejecutar.py` copia a `assets/3d/`), el motor monta ese vídeo de la primera palabra al fin del gancho, encima del texto (debajo si `hook.y` < 420). `hook.objeto` y `hook.origen` son de la app: el motor no los usa.

## Motor carrusel (2026-12-14; diseño `docs/superpowers/specs/2026-12-14-carruseles-design.md` §1)

- Es el motor de Carrusel Creator Pro copiado en `motores/carrusel/kit/` (`kit/motor/` + `kit/mac/motor/carrusel.sh`). `motores/carrusel/ejecutar.py` lo lanza con `zsh`.
- **Excepción a la regla 1:** trabaja en `<MCLIPS_DATOS>/carruseles/` (DATOS del kit), con `PERFIL = m_<marca_id en minúsculas>` y `<nombre> = c_<carrusel_id en minúsculas>`. El cupo de Codex (`CUPO.csv`) y «una generación a la vez» son comunes. **Excepción a la regla 2:** abre red (ScrapeCreators en `bajar`, `claude -p` y `codex exec`).
- `entradas`: ninguna. `opciones`: `{ orden, carrusel_id, marca: { handle, azul, angulo, ropa, idioma, tope_imagenes_dia, fotos: string[], estilos: string[] }, ubicacion: { ciudad, estado, pais, codigo, lat, lon }|null, …lo de la orden }`. Antes de cada orden el motor escribe `marca/marca.txt` y `perfil.json` del perfil (las fotos ya están en `marca/fotos/` y `marca/estilo/`: las sube la app).
- Órdenes y lo que añaden: `guion { guion, titulo }` · `bajar { enlace }` (clave en `SCRAPECREATORS_API_KEY`) · `ficha_ia` · `guardar_ficha { ficha: { cabecera, slides } }` · `comprobar` · `generar` · `plantilla { letra?, logo? }` (B3, gratis y sin Codex ni red: un PNG de 1080×1350 por slide con el color `azul` y el `handle` de `opciones.marca`, una letra de `motores/comun/letras` (`letra`, Inter por defecto; otra → `opciones_invalidas`) y el logo de Mi marca (`logo`, ruta absoluta dentro de `<MCLIPS_DATOS>`; fuera o sin archivo → `entrada_invalida`); un texto que no cabe en su caja se corta con «…» y sale en `avisos`; fase `revision`) · `corregir { n, cambio, rediseno }` · `elegir { lista: number[] }` (`opciones.orden` ya vale `elegir`; la ruta `POST /api/carruseles/:id/elegir` recibe `{ orden: [...] }` y lo pasa al motor como `opciones.lista`) · `descripcion` (hace también `variaciones`) · `cerrar`.
- `resultado.datos` (siempre, también tras error si se puede leer): `{ orden, codigo_kit, salida (últimos 4000 caracteres), estado_carrusel: { slides, fase, ficha: { cabecera, slides }|null, ficha_ok: boolean (sin fallos que frenen la generación), avisos_ficha: string[] (fallos de `ficha.py comprobar` y `AVISO_CTA`), imagenes: { n, archivo, version }[], para_elegir: number[], originales: number[], descripcion|null, variaciones: string[], cerrado: boolean, gastadas_24h, tope } }`. `fase`: `ficha` (sin slides), `revision` (con slides PNG), `elegir` (hay `_revisar/`), `cerrado` (N JPG). `archivo` es relativo a `<MCLIPS_DATOS>`; `version` = 1 + versiones anteriores del slide en `_versiones/`. Un `carrusel_id` que no sea un ULID de 26 caracteres o una foto/estilo de `opciones.marca` con carpetas, comas o «..» → `entrada_invalida`.
- `error.codigo`: `codex_limite` (kit 2, reintentar), `codex_sin_imagenes` (`INCOMPLETO: 0/N`: Codex sin generador de imágenes; el kit lanza Codex con `--disable apps` para que no use los conectores de la cuenta), `codex_sin_cupo` (3), `marca_incompleta` (5 o `FALTA_MARCA`), `no_es_carrusel` (6), `codex_ocupado` (7, reintentar), `orden_dudoso` (8), `claude_sin_sesion` (`SESION_CLAUDE_CADUCADA`), `ficha_con_fallos`, `guion_sin_slides`, `fallo_carrusel` (otro, reintentar). Kit 4 (`SOBRAN`) no es error: fase `elegir`.
- **Simulación** (`MCLIPS_SIMULAR=1`): ni red ni gasto. `bajar` usa `kit/motor/pruebas/scrapecreators/carrusel_con_videos.json` con `SC_SIN_IMAGENES=1` (no `carrusel_solo_fotos.json`: la de vídeos es la pareja de la respuesta de Claude simulada y con ella la ficha sale sin cifras «inventadas»); `ficha_ia` usa `CLAUDE_SIMULADO` (`kit/motor/pruebas/claude/ficha_con_texto/respuesta.txt`); `generar` y `corregir` usan `CODEX_SIMULADO` (`normal` o `correccion`) con las imágenes de la sesión creadas en `GEN` dentro de la carpeta del trabajo; `descripcion` escribe `descripcion.txt` (5 hashtags) y `variaciones.txt` (5) fijos, que pasan `ficha.py comprobar_descripcion` y `comprobar_variaciones`. Solo pruebas: `MCLIPS_CARRUSEL_SIM_CODEX=<caso de kit/motor/pruebas/codex/>` cambia la respuesta de Codex (`rehizo_sin_final` da fase `elegir`, `limite` da `codex_limite`).
- **Una generación a la vez:** `generar` y `corregir` escriben el `_estado.json` de la salida del carrusel (`en_curso` con su pid; `.fin` al terminar) y lo pasan como `CCP_ESTADO`, así otro trabajo ve `codex_ocupado`. Las demás órdenes pasan un `CCP_ESTADO` de la carpeta del trabajo para que el kit no se relance a sí mismo. `CUENTA_ACTUAL.txt` = `codex`; `GEN` real = `~/.codex/generated_images`. La salida del kit queda también en `kit.log` del trabajo.

## Motor descargar · modo `fotogramas` (2026-12-18; diseño `docs/superpowers/specs/2026-12-18-competencia-visual-y-clonar-edicion-design.md` §6)

- La foto del gancho de cada reel de Competencia. `entradas`: ninguna. `opciones`: `{ "modo": "fotogramas", "items": [{ "id", "video_url", "imagen_url" }] }` (URL del listado de ScrapeCreators; cualquiera puede ser `null`). Sin `destino`: escribe en `salida/`.
- Por reel: baja con `urllib` hasta 3 000 001 bytes del vídeo (`Range: bytes=0-3000000`, tope duro aunque el servidor no haga caso; 10 s en total por descarga, saltos, cabeceras y cuerpo incluidos: al vencer se cierran sus sockets y del vídeo vale lo leído) a un temporal dentro de la carpeta del trabajo y saca `ffmpeg -ss 1 -f mov -i <temporal> -frames:v 1 -vf scale=360:-2 -q:v 4` → `salida/competencia-<id>.jpg`. Si falla o no hay vídeo, baja `imagen_url` igual pero sin `Range` (≤ 5 MB, `Content-Type: image/*`, entera) y la convierte con `-f image2pipe`. 4 a la vez; el temporal se borra al acabar.
- **Seguridad (excepción a la regla 2 acotada):** solo `https` al puerto 443, sin usuario, y host en la lista (`cdninstagram.com`, `fbcdn.net`, `tiktokcdn.com`, `tiktokcdn-us.com`, `tiktokcdn-eu.com`, `tiktokv.com`, `tiktokv.eu`, `byteoversea.com` o un subdominio; confirmada en la prueba real T15). Cada salto de redirección se valida igual, máx. 3. El nombre se resuelve una vez, **todas** sus IP tienen que ser públicas (una NAT64 `64:ff9b::/96` cuenta como la IPv4 que lleva dentro) y se conecta a esa IP con SNI del nombre (contra el rebinding). Sin proxy del entorno. ffmpeg nunca recibe una URL (`-protocol_whitelist file` y formato fijo).
- `id`: solo `[0-9A-Za-z_]` (1–100). Uno que no cumple no se baja y sale como `null` (la clave es el id pasado a texto). Uno repetido se baja una vez y todas sus apariciones dan el mismo resultado.
- `resultado.datos`: `{ "fotogramas": { "<id>": "video" | "imagen" | null } }` (+ `simulado: true` en simulación). `archivos`: un `imagen` por JPG hecho. Un reel que falla no tumba a los demás: el trabajo acaba `ok`. Error del trabajo solo si `items` no es una lista de objetos (`entrada_invalida`).
- **Simulación** (`MCLIPS_SIMULAR=1`): sin red; cada reel con alguna URL recibe un JPG de `ffmpeg -f lavfi -i testsrc2=size=360x640 -frames:v 1` y su origen (`video` si trae `video_url`, si no `imagen`).

## Motor estilo_local (2026-12-21; CLIP-17, tanda B2 de `docs/superpowers/plans/2026-12-20-integracion-repos.md`)

- Estilo desde un vídeo mío, en local y sin créditos (ni ScrapeCreators ni Claude). Solo numpy, opencv y ffmpeg; sin red. `entradas.video`; sin opciones.
- Cortes, zooms y flashes con el detector de `analisis_reel` (`analisis_reel/video.py`); `ritmo` como allí, sin pulso (`cortes_al_ritmo: false`).
- `resultado.datos` (también en `salida/estilo_local.json`, `json`): `duracion_s`, `fps`, `cortes` `[{ t, tipo: duro|zoom|barrido|fundido, dur_s, flash }]`, `zooms` `[{ t, escala }]`, `flashes` `[t]` (no cuentan como corte), `ritmo` `{ plano_medio_s, zoom_cada_s?, cortes_al_ritmo, tipos_corte? }`, `color` `{ brillo, saturacion, contraste }` (0–1, mediana de 24 fotogramas) y `calidez` (-1 frío … 1 cálido, R − B), `encuadre` `{ ancho, alto, vertical }`.
- La app (`app/src/lib/estilo-enlace.ts`: trabajo `estilo_enlace` con `bruto_id`, ruta `POST /api/estilos/local`) pasa la ficha a un spec de reelkit con `fichaAEstilo` (`app/src/lib/replica.ts`) sobre el estilo de serie.
- `error.codigo`: `video_ilegible`, `sin_imagen` (de `comun`).

## Motor analisis_reel (2026-12-20; diseño `docs/superpowers/specs/2026-12-20-replica-fiel-design.md`, agente A: R1, R2, R7)

- Solo numpy, opencv, pillow y ffmpeg; sin red. `entradas.video` y, opcional, `entradas.transcripcion` (la de `transcribir`: sus palabras sirven para el momento `palabra_resaltada` y las ráfagas de subtítulo).
- `resultado.datos` (también en `salida/analisis_reel.json`): `duracion_s`, `fps`, `cortes` `[{ t, tipo: duro|zoom|barrido|fundido, dur_s, flash }]`, `zooms` `[{ t, escala }]` (dentro del plano), `flashes` `[t]` (no cuentan como corte), `ritmo` `{ plano_medio_s, zoom_cada_s?, cortes_al_ritmo, tipos_corte?, cortes_en_pulso? }`, `audio` (null sin sonido) `{ referencia_db, golpes: [{ t, tipo: whoosh|pop|click|impact|riser, forma?: ascendente|descendente, dur_s, nivel_db, en: corte|zoom|palabra_resaltada|gancho|cierre|null }], sfx_eventos: [{ tipo, en, frecuencia, ganancia_db }], musica: { bpm, energia: baja|media|alta, claridad } | null }`, `rafagas` `[{ archivo, t, motivo: corte|subtitulo, tiempos }]`, `imagen` (P8, 22-dic; null si ffmpeg no da nada) `{ brillo, contraste, saturacion }` (0–1, mediana de 2 fotogramas por segundo con ffmpeg `signalstats`: YAVG, YHIGH − YLOW y SATAVG / 128; la app lo pasa a `look.video` con `videoMedido` de `app/src/lib/replica.ts`).
- `archivos`: `salida/rafagas/tira_NN_<t>s_<motivo>.jpg` (`imagen`; 5 fotogramas a 12 fps centrados en `t`, de izquierda a derecha, 480 px de alto) y `salida/analisis_reel.json` (`json`).
- Un riser cuenta en el segundo en que acaba; un whoosh, en su centro. Los golpes que se repiten al pulso (bombo, charles) son la música y no salen.
