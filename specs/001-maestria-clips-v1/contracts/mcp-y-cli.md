# Contrato de `mclips` (CLI) y del MCP

Ambos son una capa fina sobre la API local (`api-local.md`): no tienen lógica propia. El MCP v1 usa **stdio** (`@modelcontextprotocol/sdk`) y lo lanza Claude en el mismo equipo. El MCP remoto con claves y varios usuarios es de la **v2**.

## Autenticación

Clave local de CLI/MCP creada en la app («Sistema → Claves de mclips y del MCP»). Se muestra una sola vez; en la base se guarda su SHA-256. Se pasa en la variable `MCLIPS_CLAVE`. `--clave` está **obsoleto** desde el 2026-12-13 (la clave queda en el historial del shell y en `ps`): se acepta con un aviso por stderr, sin repetir la clave, y no sale en la ayuda; se quitará en la versión siguiente.

## Herramientas MCP / comandos CLI

| Herramienta MCP | Comando CLI | Efecto | Pide confirmación |
|---|---|---|---|
| `ver_marca` | `mclips marca ver` | Lee la marca | No |
| `listar_cuentas` | `mclips cuentas` | Cuentas propias y de competencia | No |
| `buscar_competencia` | `mclips competencia buscar <usuario>` | Trae reels y marca los de arriba de la media | Sí si gasta créditos |
| `transcribir` | `mclips transcribir <video>` | Whisper local | No |
| `extraer_estructura` | `mclips estructura <video_competencia>` | Gancho/desarrollo/prueba/CTA | No |
| `escribir_guion` | `mclips guion --estructura <id> --tema "…"` | Guion | No |
| `recortar_largo` | `mclips recortar <bruto>` | Clips puntuados | No |
| `editar_clip` | `mclips editar <clip> --estilo <id>` | Edición con reelkit | No |
| `crear_versiones` | `mclips versiones <clip> [--titulo "…"]` | 5 versiones (con título si se da) | No |
| `vista_previa_publicacion` | `mclips publicar --vista-previa …` | Muestra qué se enviaría | No |
| `publicar` | `mclips publicar --confirmar <token>` | Envía a Zernio | **Sí, siempre** |
| `leer_metricas` | `mclips metricas <publicacion>` | Lecturas | No |
| `listar_ganadores` | `mclips ganadores` | P80 y manuales | No |
| `crear_carrusel` | `mclips carrusel …` | Carrusel | No |
| `ver_actividad` | `mclips actividad` | Logs | No |
| `ver_errores` | `mclips errores` | Errores | No |
| `marcar_error_arreglado` | `mclips errores arreglar <id> --por claude` | Marca arreglado | No |

## Herramientas añadidas el 2026-12-09 (dueño, cierre de la v1, P2: FR-035, FR-025, SC-006)

Cada una llama a una ruta que ya existe, tal cual (sin lógica propia). Siguen las reglas de abajo y las de la tabla anterior: el CLI elige el comando por sus palabras (la más larga gana), las opciones llevan siempre un valor y la ayuda sale de `uso`. La opción global `--url` es la del servidor, por eso el enlace de un vídeo va con `--enlace`.

| Herramienta MCP | Comando CLI | Ruta y cuerpo | Argumentos (MCP) | Pide confirmación |
|---|---|---|---|---|
| `subir_bruto` | `mclips brutos subir --archivo <ruta> \| --carpeta <ruta> \| --enlace <url> [--aceptar-grande si]` | `POST /api/brutos` con `{ archivo }`, `{ carpeta }` o `{ url }`, y `aceptar_grande: true` si se pide | exactamente uno de `archivo`, `carpeta` (rutas completas de este equipo) o `url`; `aceptar_grande?` (booleano; en el CLI, `si`) | No (con más de 5 GB, la app responde 409 `archivo_grande` y hay que repetir con `aceptar_grande`) |
| `listar_brutos` | `mclips brutos` | `GET /api/brutos` | — | No |
| `listar_clips` | `mclips clips <bruto>` | `GET /api/brutos/:id/clips` | `bruto_id` | No |
| `listar_versiones` | `mclips versiones listar <clip>` | `GET /api/clips/:id/versiones` (regla 17, con la 28) | `clip_id` | No |
| `ver_trabajo` | `mclips trabajo <id>` | `GET /api/trabajos/:id` | `trabajo_id` | No |
| `listar_estilos` | `mclips estilos` | `GET /api/estilos` | — | No |
| `validar_estilo` | `mclips estilos validar <id>` | `POST /api/estilos/:id/validar` (regla 15) | `estilo_id` | No |
| `anadir_estilo` | `mclips estilos anadir <carpeta> --nombre "…"` | `POST /api/estilos` multipart (regla 26) desde una carpeta local: `spec.json` y `muestra.mp4` obligatorios; `transcripcion.json` y `capturas/*.png\|jpg\|jpeg\|webp` si están; motor `reelkit` | `carpeta` (ruta completa), `nombre` | No |
| `escribir_descripciones` | `mclips descripciones <clip> [--tema "…"] [--idioma …]` | `POST /api/clips/:id/descripciones` `{ tema?, idioma? }` (regla 24) | `clip_id`, `tema?`, `idioma?` (`neutro`, `latino`, `es-ES`, `en`) | No |
| `rehacer_guion` | `mclips guion rehacer <guion> --accion otro_gancho\|acortar\|reforzar_cta [--idioma …]` | `POST /api/guiones/:id/rehacer` `{ accion, idioma? }` (regla 25) | `guion_id`, `accion`, `idioma?` | No |
| `marcar_ganador` | `mclips ganadores marcar <publicacion>` | `POST /api/ganadores` `{ publicacion_id }` | `publicacion_id` | No |
| `leer_metricas_ahora` | `mclips metricas leer-ahora` | `POST /api/metricas/leer-ahora` | — | No (no gasta créditos) |
| `anadir_cuenta` | `mclips cuentas anadir <usuario> [--zernio <id>]` | `POST /api/cuentas` `{ red: "instagram", usuario, zernio_cuenta_id? }` | `usuario`, `zernio_cuenta_id?` | No |
| `listar_ubicaciones` | `mclips ubicaciones` | `GET /api/ubicaciones` | — | No |
| `crear_ubicacion` | `mclips ubicaciones crear --ciudad "…" --pais "…" --latitud <n> --longitud <n> [--estado "…"] [--codigo "…"]` | `POST /api/ubicaciones` (regla 20; latitud y longitud viajan como números) | `ciudad`, `pais`, `latitud`, `longitud` (números), `estado?`, `codigo?` | No |
| `vista_previa_limpieza` | `mclips limpiar --vista-previa` | `POST /api/sistema/limpiar/vista-previa` `{}` (regla 21) | — | No (no borra nada; devuelve el `token_confirmacion`) |
| `limpiar_publicado` | `mclips limpiar --confirmar <token>` | `POST /api/sistema/limpiar` `{ confirmar: true, token_confirmacion }` (regla 21) | `token_confirmacion` | **Sí, siempre** (borra archivos: sin token no hay forma de hacerlo, como `publicar`) |

`listar_cuentas` y `listar_ganadores` ya existían y no cambian. Las herramientas de las reglas 27, 29 y 30 no entran en la v1 del CLI.

## Cambios de la noche del 2026-12-09/10 (N8, FR-025: el Editor por botones o por Claude)

Cada una llama a una ruta que ya existe, tal cual.

| Herramienta MCP | Comando CLI | Ruta y cuerpo | Argumentos (MCP) | Pide confirmación |
|---|---|---|---|---|
| `recortar_largo` (cambia) | `mclips recortar <bruto> [--max-clips <n>]` | `POST /api/brutos/:id/recortar` con `{ max_clips }` solo si se da (entero de 1 a 20) | `bruto_id`, `max_clips?` | No |
| `editar_clip` (cambia) | `mclips editar <clip> --estilo <id> [--spec <archivo.json>]` | `POST /api/clips/:id/editar` `{ estilo_id, spec? }` (regla 14); el CLI lee el archivo y manda el objeto | `clip_id`, `estilo_id`, `spec?` (objeto) | No |
| `borrar_estilo` | `mclips estilos borrar <id>` | `DELETE /api/estilos/:id` (regla 29) | `estilo_id` | No |
| `transcribir_estilo` | `mclips estilos transcribir <id>` | `POST /api/estilos/:id/transcribir` (regla 29) | `estilo_id` | No |
| `crear_carrusel` (cambia) | `mclips carrusel --enlace <url>` (antes `--url`, que chocaba con la opción global) | `POST /api/carruseles` (regla 19: responde 501 en la v1) | igual que antes | No; la descripción dice «no disponible en la v1» |

## Cambios del 2026-12-11 (FR-043, fase D; aprobado por el dueño; rutas de la regla 46 de api-local.md)

Cada una llama a una ruta que ya existe, tal cual.

| Herramienta MCP | Comando CLI | Ruta y cuerpo | Argumentos (MCP) | Pide confirmación |
|---|---|---|---|---|
| `editar_clip` (cambia) | `mclips editar <clip> --estilo <id> [--spec <archivo.json>] [--paginas <hueco>=<pagina>,…]` | `POST /api/clips/:id/editar` `{ estilo_id, spec?, paginas? }`; el CLI convierte «producto=p1,precios=p2» en `{ producto: "p1", precios: "p2" }` | `clip_id`, `estilo_id`, `spec?`, `paginas?` (objeto hueco → página) | No |
| `buscar_paginas` | `mclips paginas buscar <clip>` | `POST /api/clips/:id/paginas`, sin cuerpo; devuelve el trabajo | `clip_id` | No (usa Claude con búsqueda web y abre las páginas; no gasta créditos) |
| `listar_paginas` | `mclips paginas listar <clip>` | `GET /api/clips/:id/paginas` | `clip_id` | No |

## Cambios de la noche del 2026-12-11/12 (A7: la tabla al día con api-local.md)

Cada fila pasa a la API un campo que la ruta ya acepta y que el CLI/MCP no podía mandar. Sin rutas nuevas.

| Herramienta MCP | Comando CLI | Ruta y cuerpo | Argumentos (MCP) | Pide confirmación |
|---|---|---|---|---|
| `editar_clip` (cambia) | `mclips editar <clip> --estilo <id> [--spec <archivo.json>] [--paginas <hueco>=<pagina>,…] [--palabra "…"]` | `POST /api/clips/:id/editar` `{ estilo_id, spec?, paginas?, palabra? }` (regla 48); `palabra` solo si se da | `clip_id`, `estilo_id`, `spec?`, `paginas?`, `palabra?` (texto; obligatoria con un estilo que aún lleva el relleno «PALABRA», como «Maestria (de serie)») | No |
| `escribir_guion` (cambia) | `mclips guion --estructura <id> --tema "…" [--idioma …]` | `POST /api/guiones` `{ estructura_id, tema, idioma? }` (regla 12; sin `idioma`, el de la marca) | `estructura_id`, `tema`, `idioma?` (`neutro`, `latino`, `es-ES`, `en`) | No |
| `buscar_competencia` (cambia) | `mclips competencia buscar <usuario> [--confirmar <token>] [--confirmar-tope si]` | Sin token, `POST /api/competencia/:id/buscar/vista-previa`; con él, `POST /api/competencia/:id/buscar` `{ confirmar: true, token_confirmacion, confirmar_tope? }` (FR-012: el 409 `tope_alcanzado` pide `confirmar_tope: true` cuando la vista previa trae `requiere_confirmacion_extra`) | `usuario`, `token_confirmacion?`, `confirmar_tope?` (booleano; en el CLI, `si`) | Sí si gasta créditos; con el tope alcanzado, una confirmación más |
| `transcribir` (cambia) | `mclips transcribir <bruto>` | `POST /api/transcripciones` `{ video: <id del bruto> }`: la ruta solo transcribe vídeos en bruto (antes la descripción prometía también los de la competencia) | `video` (id del bruto) | No |
| `vista_previa_publicacion` (cambia) | `mclips publicar --vista-previa …` | `POST /api/publicaciones/vista-previa` `{ version_id, cuenta_social_id, tipo, texto?, programada_para? }` o `{ reintentar_id, texto?, programada_para? }` (FR-028b: la app repite la versión, la cuenta y el tipo de la publicación fallida o dudosa). Sin `carrusel_id`: la app siempre lo rechaza en la v1 (regla 19). CLI: `--version`, `--cuenta`, `--tipo`, `--texto`, `--programada`, `--reintentar` | `version_id` y `cuenta_social_id`, o `reintentar_id`; `tipo?` (`trial` por defecto), `texto?`, `programada_para?` | No (el paso 2, `publicar`, sí) |
| `listar_clips` (cambia) | `mclips clips [<bruto>] [--estado sin_versiones\|con_versiones\|publicado]` | Solo con el bruto, `GET /api/brutos/:id/clips` como antes (404 si no existe); con `estado` o sin nada, `GET /api/clips?bruto_id=&estado=` (regla 42; cada clip trae su `estado`). Así Claude ve los clips igual que Versiones y Publicar (FR-025) | `bruto_id?`, `estado?` | No |

## Reglas

1. Ninguna herramienta permite leer o cambiar claves de servicios externos.
2. `publicar` falla sin `token_confirmacion` válido (de menos de 10 min). No existe forma de saltarlo.
3. Todo se registra en `actividad` con `quien = claude_mcp` o `claude_cli`.
4. Salida del CLI: texto legible por defecto; `--json` para máquinas.
5. Una persona sin perfil técnico no necesita el CLI: lo usa su Claude.
6. Errores (noche del 2026-12-11/12). El mensaje es el de la app, en español. Si la app dice el `campo` que falla (regla 41 de `api-local.md`), el CLI añade dónde se corrige («En mclips, eso va en --palabra.»; a la captura que falta al añadir un estilo, la carpeta `capturas/`) y el MCP termina el texto con «(código: …; campo: …)». Con `--json`, el error sale por stderr como `{ "error": { "codigo", "mensaje", "campo"? } }` y stdout queda vacío. La app apagada da `app_apagada` («¿Está abierta?»); una lectura sin respuesta en 30 s, `app_no_responde`; una respuesta cortada a medias, `app_cortada`; un 404 sin JSON (la app no tiene esa ruta), `ruta_no_existe`, que pide actualizarla. El MCP comprueba los argumentos contra el `inputSchema` que anuncia (argumentos que no existen, tipo y valores admitidos) antes de llamar a la app: un argumento mal escrito (`palabras` en vez de `palabra`) da `isError` con su nombre y no se ignora en silencio. `publicar` y `limpiar_publicado` solo leen el token y, sin él, explican la vista previa.
7. Códigos de salida del CLI: **0** bien; **1** la app respondió con un error o no se pudo hablar con ella; **2** error de uso que mclips ve sin llamar a la app (comando desconocido, opción desconocida, falta o sobra un dato, dato mal escrito).

## Añadidas el 2026-12-13 (H17: consultar competencia, sus vídeos y publicaciones)

Solo leen (FR-034: nada se publica solo). Cada una llama a una ruta GET que ya existe, tal cual.

| Herramienta MCP | Comando CLI | Ruta y cuerpo | Argumentos (MCP) | Pide confirmación |
|---|---|---|---|---|
| `listar_competencia` | `mclips competencia` | `GET /api/competencia` | — | No |
| `listar_videos_competencia` | `mclips competencia videos [--cuenta <id>]` | `GET /api/videos-competencia[?cuenta=<id>]`; los que más superan su media primero | `cuenta_id?` | No |
| `listar_publicaciones` | `mclips publicaciones` | `GET /api/publicaciones` | — | No |

## Añadida el 2026-12-13 (estilo desde un enlace; diseño en `docs/superpowers/specs/2026-12-13-estilo-desde-enlace-design.md`)

Gasta 1 crédito de ScrapeCreators: dos pasos, como `buscar_competencia`. La muestra del estilo se elige después en la app.

| Herramienta MCP | Comando CLI | Ruta y cuerpo | Argumentos (MCP) | Pide confirmación |
|---|---|---|---|---|
| `crear_estilo_desde_enlace` | `mclips estilos desde-enlace <url> --nombre "…" [--confirmar <token>] [--confirmar-tope si]` | Sin token, `POST /api/estilos/enlace/vista-previa` `{ url, nombre }`; con él, `POST /api/estilos/enlace` `{ confirmar: true, token_confirmacion, confirmar_tope? }` → 202 `{ trabajo_id, estilo_id }` | `url`, `nombre`, `token_confirmacion?`, `confirmar_tope?` (booleano; en el CLI, `si`) | Sí si gasta créditos; con el tope alcanzado, una confirmación más |

## Añadidas el 2026-12-13 (Versiones v2)

F12 del plan `docs/superpowers/plans/2026-12-13-versiones-v2.md`. Cada una llama a una ruta de la regla 54 de `api-local.md`, tal cual. Ninguna gasta créditos ni publica, así que ninguna pide token (como `editar_clip`). `cambiar_edicion` y `editar_con_chat` crean una edición nueva y la renderizan. `editar_con_chat` gasta una llamada a Claude (la suscripción de este equipo) y tiene un tope diario por marca; su descripción para el MCP lo dice.

| Herramienta MCP | Comando CLI | Ruta y cuerpo | Argumentos (MCP) | Pide confirmación |
|---|---|---|---|---|
| `ver_galeria` | `mclips galeria [--estado <estado>] [--orden recientes\|gancho\|cortos] [--buscar "…"]` | `GET /api/galeria?estado=&orden=&q=` | `estado?` (`todos`, `publicado`, `versiones`, `editando`, `editado`, `sin_editar`), `orden?` (`recientes`, `gancho`, `cortos`), `q?` (hasta 200 caracteres; en el CLI, `--buscar`) | No |
| `listar_ediciones` | `mclips ediciones <clip>` | `GET /api/clips/:id/ediciones`: el árbol de ediciones y el chat | `clip_id` (original o editado) | No |
| `ver_edicion` | `mclips edicion <id>` | `GET /api/ediciones/:id` | `edicion_id` | No |
| `editar_con_chat` | `mclips editar-chat <edicion> "<texto>"` | `POST /api/ediciones/:id/chat` `{ texto }` | `edicion_id`, `texto` | No (gasta una llamada a Claude, sin créditos; tope diario) |
| `cambiar_edicion` | `mclips cambiar-edicion <edicion> --cambios '<json>'` | `POST /api/ediciones/:id/cambios` `{ cambios }` | `edicion_id`, `cambios` (lista de 1 a 20 objetos; en el CLI, el JSON de la lista) | No (sin Claude) |

Reglas:

1. Antes de llamar a la app, mclips y el MCP comprueban `estado` y `orden` (los valores de la tabla), `q` (hasta 200 caracteres) y `cambios` (JSON válido, lista de 1 a 20 objetos). Si algo falla: `dato_malo` con `campo`, salida 2 en el CLI y ninguna llamada.
2. Errores de la regla 54:
    - **429** `tope_chat`: el CLI dice el tope, `reinicia_en` y que `mclips cambiar-edicion` no usa Claude. El MCP añade `tope` y `reinicia_en` a «(código: …)».
    - **422** `cambio_invalido`: el CLI y el MCP enseñan cada motivo en una línea («cambio 1: …»; `indice` −1 = «en conjunto»).
    - **409** `chat_en_curso`: el CLI pide esperar y repetir.
    - **409** `sin_segmentos`: el CLI manda a elegir otra edición con `mclips ediciones <clip>`.
    - **409** `edicion_en_curso`: como en `editar` (H45), el CLI da el `mclips trabajo <id>` que hay que esperar.
    - Con `--json`, el error lleva además `tope`, `reinicia_en` y `motivos` si la app los da.

## Añadidas el 2026-12-14 (carruseles, F7: C6; diseño en `docs/superpowers/specs/2026-12-14-carruseles-design.md` §6)

Cada una llama a una ruta de la regla 56 de `api-local.md`, tal cual (sustituye a la regla 19: los carruseles ya no responden 501). Lo que gasta (ScrapeCreators, Claude o Codex) va en dos pasos, como `crear_estilo_desde_enlace`: sin token, la vista previa (`…/vista-previa`, con `gasto`); con el `token_confirmacion` de esa vista previa, la ruta con `{ confirmar: true, token_confirmacion }`. Lo pedido viaja en la vista previa y queda en el token: el paso 2 no lo repite.

| Herramienta MCP | Comando CLI | Ruta y cuerpo | Argumentos (MCP) | Pide confirmación |
|---|---|---|---|---|
| `crear_carrusel` (cambia) | `mclips carrusel --guion <archivo\|texto> --titulo "…" \| --enlace <url> [--confirmar <token>] [--confirmar-tope si]` | Guion: `POST /api/carruseles` `{ modo: "guion", titulo, guion }` → 201 (el CLI lee el archivo si `--guion` es un archivo de este equipo; si no, manda el texto). Instagram: sin token, `POST /api/carruseles/vista-previa` `{ modo: "instagram", enlace }`; con él, `POST /api/carruseles` `{ modo: "instagram", confirmar: true, token_confirmacion, confirmar_tope? }` → 202 `{ trabajo_id, carrusel_id }` | `titulo` y `guion` (texto con bloques «SLIDE 1»…), o `enlace`; `token_confirmacion?`, `confirmar_tope?` | Desde Instagram sí (1 crédito de ScrapeCreators + 1 llamada a Claude); desde un guion no |
| `listar_carruseles` | `mclips carruseles` | `GET /api/carruseles` | — | No |
| `ver_carrusel` | `mclips carrusel ver <carrusel>` | `GET /api/carruseles/:id` | `carrusel_id` | No |
| `guardar_ficha_carrusel` | `mclips carrusel ficha <carrusel> --ficha <archivo.json>` | `PUT /api/carruseles/:id/ficha` `{ ficha }`; el CLI lee el archivo y manda el objeto | `carrusel_id`, `ficha` (objeto `{ cabecera, slides }`) | No |
| `generar_carrusel` | `mclips carrusel generar <carrusel> [--confirmar <token>]` | Sin token, `POST /api/carruseles/:id/generar/vista-previa` `{}`; con él, `POST /api/carruseles/:id/generar` `{ confirmar: true, token_confirmacion }` | `carrusel_id`, `token_confirmacion?` | Sí (1 imagen de Codex por slide; la vista previa trae el cupo de 24 h) |
| `corregir_slide` | `mclips carrusel corregir <carrusel> <n> --cambio "…" [--rediseno si] [--confirmar <token>]` | Sin token, `POST /api/carruseles/:id/slides/:n/corregir/vista-previa` `{ cambio, rediseno? }`; con él, `POST …/corregir` `{ confirmar: true, token_confirmacion }` | `carrusel_id`, `n` (entero ≥ 1), `cambio` (1 a 500 caracteres; no hace falta con el token), `rediseno?` (booleano; en el CLI, `si`), `token_confirmacion?` | Sí (1 imagen de Codex) |
| `elegir_slides` | `mclips carrusel elegir <carrusel> --orden <n>,<n>,…` | `POST /api/carruseles/:id/elegir` `{ orden }` → 202 | `carrusel_id`, `orden` (lista de enteros ≥ 1; en el CLI, «3,1,2») | No |
| `describir_carrusel` | `mclips carrusel descripcion <carrusel> [--confirmar <token>]` | Sin token, `POST /api/carruseles/:id/descripcion/vista-previa` `{}`; con él, `POST …/descripcion` `{ confirmar: true, token_confirmacion }` | `carrusel_id`, `token_confirmacion?` | Sí (2 llamadas a Claude) |
| `cerrar_carrusel` | `mclips carrusel cerrar <carrusel> [--confirmar <token>]` | Sin token, `POST /api/carruseles/:id/cerrar/vista-previa` `{}`; con él, `POST /api/carruseles/:id/cerrar` `{ confirmar: true, token_confirmacion }` → 202 | `carrusel_id`, `token_confirmacion?` | Sí, con vista previa (no gasta, pero no tiene vuelta atrás; dueño 20-dic) |
| `marca_carrusel` | `mclips carrusel marca [--handle "@…"] [--azul "#RRGGBB"] [--angulo "…"] [--ropa "…"] [--tope-imagenes <n>]` | Sin cambios, `GET /api/carruseles/marca`; con alguno, `PUT /api/carruseles/marca` solo con lo dado | `handle?`, `azul?`, `angulo?`, `ropa?`, `tope_imagenes_dia?` (entero ≥ 1) | No |
| `rehacer_ficha_carrusel` | `mclips carrusel rehacer-ficha <carrusel> [--confirmar <token>]` | Sin token, `POST /api/carruseles/:id/ficha-ia/vista-previa` `{}`; con él, `POST …/ficha-ia` `{ confirmar: true, token_confirmacion }`. Solo con el original de Instagram ya bajado (si no, 409 `sin_originales`) | `carrusel_id`, `token_confirmacion?` | Sí (1 llamada a Claude, 0 créditos) |
| `vista_previa_publicacion` (cambia) | `mclips publicar --vista-previa …` | `POST /api/publicaciones/vista-previa` `{ version_id, cuenta_social_id, tipo, … }`, `{ carrusel_id, cuenta_social_id, tipo: "normal", texto?, programada_para? }` o `{ reintentar_id, … }`. CLI: además `--carrusel`. `publicar` no cambia: el token ya lleva el carrusel | `carrusel_id?` (en lugar de `version_id`) | No (el paso 2, `publicar`, sí) |

Reglas:

1. Lo que gasta nunca se ejecuta sin el `token_confirmacion` de su vista previa: sin token (o vacío) solo se llama a `…/vista-previa`. En el CLI, la vista previa enseña el gasto (créditos de ScrapeCreators, imágenes de Codex, llamadas a Claude y el cupo de Codex de 24 h) y el comando exacto para confirmar.
2. Antes de llamar a la app, mclips y el MCP comprueban: `crear_carrusel` con guion y enlace a la vez, o con guion y token (un guion no gasta); `n` y `orden` (enteros ≥ 1; `orden` no vacía); `cambio` (1 a 500 caracteres) en la vista previa de `corregir_slide`; `ficha` (objeto JSON); `tope_imagenes_dia` (entero ≥ 1); y en `vista_previa_publicacion`, `carrusel_id` con `version_id` o con `tipo: "trial"`, o sin `cuenta_social_id`. Si algo falla: `falta_dato` o `dato_malo`, salida 2 en el CLI y ninguna llamada.
3. Errores de la regla 56: **409** `marca_incompleta` enseña `falta` y remite a `mclips carrusel marca` (las fotos se suben en la app); **409** `ficha_con_fallos` enseña `avisos_ficha` y remite a `mclips carrusel ficha`; **409** `carrusel_ocupado` da el `mclips trabajo <id>` que hay que esperar. Con `--json`, el error lleva además `falta` y `avisos_ficha` si la app los da; el MCP los añade a «(código: …)».
4. Fuera del CLI/MCP por ahora: subir o borrar fotos del personaje y referencias de estilo (`POST`/`DELETE /api/carruseles/marca/fotos…`), descargar el ZIP o las imágenes, y borrar un carrusel. Se hacen en la app.

## H42 · limpiar restos (2026-12-15)

Lo que nada borra solo (ediciones huérfanas, trabajos fallidos de más de 7 días o sin fila, archivos de versiones borradas que no usa nadie; reglas en `app/src/lib/limpieza.ts`). Borra archivos, así que va en dos pasos con token, como `limpiar_publicado`.

| Herramienta MCP | Comando CLI | Efecto | Argumentos | Pide confirmación |
|---|---|---|---|---|
| `vista_previa_restos` | `mclips restos --vista-previa` | `GET /api/sistema/limpieza`: qué se borraría por tipo (rutas, bytes, motivo) y un `token_confirmacion` de 10 min. No borra nada | — | No |
| `limpiar_restos` | `mclips restos --confirmar <token>` | `POST /api/sistema/limpieza` `{ confirmar: true, token_confirmacion }`: borra lo que siga siendo seguro (se recalcula). Token malo o gastado: 400 `token_invalido` | `token_confirmacion` | **Sí, siempre** (sin token no llama) |

## Muestra de un estilo desde enlace (2026-12-15)

| Herramienta MCP | Comando CLI | Efecto | Argumentos | Pide confirmación |
|---|---|---|---|---|
| `muestra_estilo` | `mclips estilos muestra <estilo> --clip <id> \| --bruto <id>` | `POST /api/estilos/:id/muestra` `{ clip_id }` o `{ bruto_id }`: copia ese vídeo tuyo como muestra (los primeros 15 s) con su transcripción. Solo estilos en borrador o rotos. Después, `validar_estilo` | `estilo_id`, `clip_id?` o `bruto_id?` (uno y solo uno; si no, `dato_malo` sin llamar) | No |

## Etiquetas de gancho (2026-12-14; diseño en `docs/superpowers/specs/2026-12-14-etiquetas-gancho-design.md`)

Rutas de la regla 57 de `api-local.md`. Lo que gasta (llamadas a la sesión de Claude de la persona) va en dos pasos, como lo demás que gasta: sin `confirmar`, solo lee y dice cuántos vídeos y cuántas llamadas haría.

| Herramienta MCP | Comando CLI | Efecto | Argumentos | Pide confirmación |
|---|---|---|---|---|
| `ver_ganchos` | `mclips ganchos` | `GET /api/ganchos`: tipos de gancho de la competencia y de tus reels de 90 días, pendientes y tope. Solo lee | — | No |
| `etiquetar_ganchos` | `mclips ganchos etiquetar [--confirmar si]` | Sin `confirmar`, `GET /api/ganchos` y devuelve `{ que_pasara, videos, llamadas, pendientes }`; con él, `POST /api/ganchos/etiquetar` → 202 `{ trabajo_id, videos, llamadas }` (una llamada a Claude por vídeo sin etiqueta, como mucho el tope) | `confirmar?` (booleano; en el CLI, `si`) | Sí (gasta llamadas de Claude) |

## Sacar todo el jugo (2026-12-18; diseño en `docs/superpowers/specs/2026-12-16-sacar-todo-el-jugo-design.md` y tanda 3 §16)

Dos pasos, como lo demás que gasta: sin token, la vista previa del gasto (llamadas a la sesión de Claude de la persona, 0 créditos) y un token; con él, el trabajo.

| Herramienta MCP | Comando CLI | Efecto | Argumentos | Pide confirmación |
|---|---|---|---|---|
| `sacar_jugo` | `mclips jugo <clip> [--confirmar <token>]` | Sin token, `POST /api/jugo` `{ clip_id }` → vista previa `{ partes, redes, gasto: { llamadas_claude, llamadas_claude_max, creditos, codex, codex_codigo }, aviso, aviso_codigo, que_pasara, que_pasara_en, token_confirmacion, caduca_en }` (`llamadas_claude_max` = 2 × N: cada parte puede reintentar una vez); con él, `POST /api/jugo` `{ clip_id, confirmar: true, token_confirmacion }` → 202 `{ jugo_id, trabajo_id }` (textos por red, 3 guiones y la ficha de un carrusel) | `clip_id`, `token_confirmacion?` | Sí (gasta llamadas de Claude) |
| `ver_jugo` | `mclips jugo ver <id>` | `GET /api/jugo/:id`: estado de cada parte, textos y guiones. Solo lee | `jugo_id` | No |

## Competencia visual y clonar edición (2026-12-18; diseño en `docs/superpowers/specs/2026-12-18-competencia-visual-y-clonar-edicion-design.md` §8)

Lo que gasta va en dos pasos, como lo demás: sin token, la vista previa; con él, la acción. Las acciones de contenido solo dan
token si gastan créditos (el reel aún no tiene texto); si no gastan, la herramienta las hace ya con la vista previa sin token,
como la app (sin caja de confirmación; sí cuenta la llamada a Claude en el tope diario).

| Herramienta MCP | Comando CLI | Efecto | Argumentos | Pide confirmación |
|---|---|---|---|---|
| `buscar_competencia` (cambia) | `mclips competencia buscar <usuario> [--red instagram\|tiktok] [--confirmar <token>] [--confirmar-tope si]` | Busca la cuenta por usuario y red (sin `red`, la de Instagram si hay dos). Sin token, `POST /api/competencia/:id/buscar/vista-previa` (coste «hasta 3 + 36 créditos; lo normal, 3» o lo de la última vez); con él, `POST /api/competencia/:id/buscar` → 202 `{ trabajo_id }` y sigue `GET /api/trabajos/:id` hasta el final: devuelve `{ trabajo_id, …resultado }` (`creditos`, `fotos_pagadas`, `portadas`, `virales`…). Si el trabajo falla, sale su `codigo` (`sin_conexion`, `sin_creditos`, `respuesta_inesperada`) con su mensaje, igual que cuando la ruta era síncrona. Pasados 15 min devuelve `{ trabajo_id, estado, aviso }` para seguirlo con `mclips trabajo <id>` | `usuario`, `red?`, `token_confirmacion?`, `confirmar_tope?` | Sí si gasta créditos; con el tope, una confirmación más |
| `texto_desde_competencia` | `mclips competencia texto <video_competencia> [--confirmar <token>] [--confirmar-tope si]` | `POST /api/videos-competencia/:id/contenido/vista-previa` `{ accion: "texto" }`; con token (o si no gasta), `POST /api/videos-competencia/:id/contenido` `{ accion: "texto", confirmar, token_confirmacion, confirmar_tope? }` → `{ de: "transcripcion"\|"pie" }`. No baja el reel ni usa Claude | `video_competencia_id`, `token_confirmacion?`, `confirmar_tope?` | Sí si gasta (1 crédito) |
| `gancho_desde_competencia` | `mclips competencia gancho <video_competencia> [--confirmar <token>] [--confirmar-tope si]` | Igual con `accion: "gancho"` → `{ gancho, tipo }` (1 llamada a Claude; no se guarda) | `video_competencia_id`, `token_confirmacion?`, `confirmar_tope?` | Sí si gasta (1 crédito) |
| `guion_desde_competencia` | `mclips competencia guion <video_competencia> [--gancho "…"] [--confirmar <token>] [--confirmar-tope si]` | Igual con `accion: "guion"` y `gancho?` (solo en el paso que lo hace) → 202 `{ trabajo_id }`; el trabajo acaba con `{ guion_id, estructura_id }` (2 llamadas a Claude) | `video_competencia_id`, `gancho?` (1 a 200 caracteres; lo valida la app), `token_confirmacion?`, `confirmar_tope?` | Sí si gasta (1 crédito) |
| `clonar_edicion_competencia` | `mclips competencia clonar <video_competencia> [--confirmar <token>] [--confirmar-tope si]` | Sin token, `POST /api/videos-competencia/:id/clonar/vista-previa` → coste 1, nombre y carpeta, o `{ ya_clonado: { estilo_id } }`; con él, `POST /api/videos-competencia/:id/clonar` `{ confirmar, token_confirmacion, confirmar_tope? }` → 202 `{ trabajo_id, estilo_id }`. 409 `sin_branding`, 409 `clon_en_curso`, 429 `tope_claude` | `video_competencia_id`, `token_confirmacion?`, `confirmar_tope?` | Sí (1 crédito y hasta 2 llamadas a Claude) |

En el CLI, la vista previa enseña el coste, las llamadas a Claude y el comando exacto para confirmar; un 409 `tope_alcanzado`
de cualquiera de ellas dice que se repita con `--confirmar-tope si`.
