# Contrato del central (Supabase) · v2, oleadas 1 y 2

Oleada 1 comprobada contra el Supabase local con `central/pruebas/` (66 pruebas en verde el 15-dic). Lo que trajo la
oleada 2 está en «Oleada 2» (al final), sacado de las migraciones `20261216006100…007200`.
Fuente: «Contrato del central» de `docs/superpowers/plans/2026-12-15-v2-oleada1-central.md`. Los **desvíos** van
marcados y explicados al final. Tipos de TypeScript: `app/src/lib/central/tipos-db.ts` (generado con
`bash central/scripts/tipos.sh`; `--comprobar` sale con 1 si no está al día).

## Local

- `cd central && supabase start`. API `http://127.0.0.1:54321`, Studio `54323`, buzón `54324`.
- **Base de datos en `54332`** (no en `54322`: en este Mac lo ocupa otra herramienta).
- Claves: `supabase status -o env` (`ANON_KEY`, `SERVICE_ROLE_KEY`). Configuración en `central/supabase/config.jsonc`
  (la CLI 3.6 crea `config.jsonc`, no `config.toml`).

## Tablas (esquema `public`)

Todas: `id text primary key` (ULID; en `persona`, el `uuid` de `auth.users`), `creado_en timestamptz default now()`,
`eliminado_en timestamptz null`. Las tablas con `id` generable tienen `default nuevo_ulid()`; `publicacion`, `metrica`
y `evento_clip` exigen el id (mismo ULID que en local).

| Tabla | Columnas propias |
|---|---|
| `persona` | `id uuid references auth.users`, `email text` (único sin mayúsculas), `nombre text`, `carpeta_drive text null`, `estado text check in ('pendiente','activa','bloqueada')`, `es_superadmin bool default false` |
| `cliente` | `nombre text`, `logo_url text null`, `datos_marca jsonb default '{}'` |
| `membresia` | `persona_id uuid`, `cliente_id text`, `rol text` (5 roles sin superadmin), `responsable_id uuid null`, `en_prueba bool default true`; único `(persona_id, cliente_id)` |
| `ajuste_global` | fila única `id='global'`: `tarifa_por_mil numeric default 1`, `umbral_pegando int default 10000`, `meta_clips_dia int default 5`, `meta_trials_dia int default 10`, `ubicacion_modo text default 'por_cuenta'`, `trials_cuentan_pago bool default true` |
| `cuenta_social` | `cliente_id`, `red text check in ('instagram','tiktok','youtube','facebook')`, `usuario text`, `clipper_id uuid null`, `compartida bool default false`, `ubicacion jsonb null`, `zernio_cuenta_id text null` |
| `publicacion` | `cliente_id`, `cuenta_social_id`, `persona_id uuid`, `version_id text`, `huella_dhash text`, `tipo text check in ('trial','feed','carrusel','fijado')`, `estado text`, `zernio_post_id text null`, `publicada_en timestamptz null` |
| `metrica` | `publicacion_id`, `leida_en timestamptz`, `vistas int`, `likes int`, `comentarios int`, `compartidos int` (los cuatro `default 0`), `guardados int null`, `retencion numeric null` |
| `evento_clip` | `cliente_id`, `persona_id uuid`, `clip_id text`, `tipo text check in ('editado','subido')`, `ocurrido_en timestamptz default now()` |
| `bruto_enlace` | `cliente_id`, `persona_id uuid`, `url text`, `titulo text null` |
| `encargo` | `cliente_id`, `pedido_por uuid`, `ejecuta uuid`, `tipo text check in ('publicar','crear_versiones')`, `datos jsonb default '{}'`, `estado text default 'pendiente' check in ('pendiente','en_curso','hecho','fallido')`, `resultado jsonb null`, `actualizado_en timestamptz` (se pone al día solo en cada cambio) |
| `solicitud_acceso` | `email text`, `nombre text`, `estado text check in ('pendiente','aprobada','rechazada')`, **`cliente_id text null`, `rol text null`, `responsable_id uuid null`** (desvío 2) |
| `actividad` | `cliente_id null`, `persona_id uuid null`, `rol text null`, `quien text`, `clave_nombre text null`, `tipo text`, `donde text`, `resultado text`, `detalle jsonb null` |
| `error_app` | `cliente_id null`, `persona_id uuid null`, `sitio text`, `texto text`, `codigo text null`, `arreglado_en timestamptz null` |
| `conexion_zernio` | `persona_id uuid` único, `secreto_id uuid` (id en `vault.secrets`, nombre `zernio:<persona>`), `actualizado_en` |

## Funciones (`security definer`, `search_path = public`)

| Función | Quién | Qué hace |
|---|---|---|
| `es_superadmin() → bool` | todos | La persona que llama es superadmin **y está activa**. |
| `rol_en(cliente text) → text` | todos | `'superadmin'` si `es_superadmin()`; si no, el rol de su membresía; `null` sin membresía o si la persona no está `activa`. |
| `invitar(email, cliente, rol) → void` | authenticated | Quién invita a quién (abajo). Si el email ya tiene persona: crea o reactiva la membresía y deja la persona `activa`. Si no: fila `solicitud_acceso` `aprobada` con `cliente_id`/`rol`, que se convierte en membresía al registrarse (disparador de `auth.users`). |
| `aprobar_solicitud(solicitud, cliente, rol) → void` | authenticated | Mismas reglas. Solo `pendiente` (si no, `22023`; si no existe, `P0002`). La pasa a `aprobada`; si la persona ya existe, crea la membresía. |
| `guardar_clave_zernio(clave) → void` | authenticated | Guarda o rota en Vault la clave de quien llama; un secreto por persona. Sin sesión o clave vacía: error. |
| `leer_clave_zernio(persona uuid) → text` | **solo `service_role`** (desvío 3) | Devuelve la clave en claro para la función de métricas de F5. |
| `tomar_encargos() → setof encargo` | authenticated | Marca `en_curso` y devuelve los `pendiente` con `ejecuta = auth.uid()`; `for update skip locked`, así que nunca se dan dos veces. |
| `nuevo_ulid() → text` | todos | ULID de 26 caracteres (default de los `id`). |

Quién invita a quién (plan §5): superadmin → los 5 roles; admin → director, admin_clippers, clipper, usuario;
director y admin_clippers → solo clipper; resto o cliente ajeno → `42501`. `superadmin` no es rol de membresía:
→ `22023`. Si un admin_clippers invita o aprueba a un clipper, queda como su `responsable_id`.

Registro: al crear un usuario en Auth nace su `persona` `pendiente`; si tiene invitaciones o solicitudes aprobadas,
recibe sus membresías y pasa a `activa`.

## RLS (fuente de verdad: `central/pruebas/rls-roles.test.ts` y `funciones.test.ts`)

`anon` no lee ninguna tabla; solo inserta en `solicitud_acceso` (`id`, `email`, `nombre`; siempre `pendiente`).

| Tabla | Leer | Escribir |
|---|---|---|
| `persona` | la propia; superadmin todas; admin/director/admin_clippers las de sus clientes | cada uno la suya, solo `nombre` y `carpeta_drive` |
| `cliente` | con membresía o superadmin | crear: superadmin; editar: superadmin o admin de ese cliente; borrar: nadie |
| `membresia` | la propia; superadmin/admin/director/admin_clippers de ese cliente | solo vía `invitar`/`aprobar_solicitud` |
| `cuenta_social` | miembros del cliente; el clipper solo las suyas y las `compartida` | superadmin, admin, director, admin_clippers; clipper solo con `clipper_id = auth.uid()` |
| `publicacion`, `evento_clip` | miembros del cliente (usuario incluido); el clipper solo las suyas | insertar y actualizar (upsert): `persona_id = auth.uid()` y rol ≠ usuario |
| `metrica` | como su `publicacion` | el dueño de la publicación (rol ≠ usuario) y `service_role` |
| `bruto_enlace` | miembros del cliente | `persona_id = auth.uid()` y con rol en el cliente, **usuario incluido** (oleada 2, V2-FR-029) |
| `encargo` | `pedido_por` o `ejecuta` = yo; superadmin/admin del cliente | insertar `pendiente` con `pedido_por = auth.uid()`: superadmin, admin, director para cualquiera; clipper solo con `ejecuta = auth.uid()`. Actualizar: solo `ejecuta`, y solo `estado`, `resultado`, `actualizado_en` |
| `solicitud_acceso` | superadmin y quien es admin/director/admin_clippers en algún cliente | solo vía funciones (y el alta `pendiente` de arriba) |
| `actividad`, `error_app` | superadmin todo; admin sus clientes; **cada persona lo suyo** (desvío 1) | insertar: `persona_id = auth.uid()`. `error_app.arreglado_en`: superadmin o admin |
| `ajuste_global` | todos los autenticados | superadmin (solo update) |
| `conexion_zernio` | nadie (sin permisos para `authenticated`) | solo vía `guardar_clave_zernio` |

Subir dos veces lo mismo (Review Focus 4): `publicacion`, `evento_clip` y `metrica` con `upsert` por `id`;
`actividad` y `error_app` con `upsert(fila, { ignoreDuplicates: true })`. Probado: nunca duplica.

## Semilla local (`central/supabase/seed.sql`)

Contraseña de todas: `prueba-1234`. uuid fijos `00000000-0000-4000-a000-00000000000N`:

| N | Email | Papel |
|---|---|---|
| 1 | `fernando@prueba.local` | superadmin |
| 2 | `luis@prueba.local` | admin de Hugo |
| 3 | `navarro@prueba.local` | director de Hugo |
| 4 | `coord@prueba.local` | admin_clippers de Hugo |
| 5 | `mateo@prueba.local` | clipper de Hugo, en prueba, responsable coord |
| 6 | `lucia@prueba.local` | clipper de Hugo, con check |
| 7 | `ana@prueba.local` | clipper de Fernando |
| 8 | `hugo@prueba.local` | usuario de Hugo |

Clientes: `01JCJ0HN000000000000000000` (Hugo · Digital Guidance) y `01JCCR1S000000000000000000` (Fernando Ortiz).
También 4 cuentas (`01JCUENTAHUGOMATEO0000000`, `01JCUENTAHUGOLUCIA0000000`, `01JCUENTAHUGOOFICIAL00000` compartida,
`01JCUENTACRISANA00000000`), 3 publicaciones y 2 filas de actividad.

## Desvíos del plan

1. **`actividad` y `error_app`: cada persona lee lo suyo.** PostgREST hace el `upsert` con `RETURNING` y Postgres
   exige entonces que la fila insertada se pueda leer; sin esto, el reintento de la bandeja de B4 daba `42501`.
2. **`solicitud_acceso` lleva `cliente_id`, `rol` y `responsable_id`.** Hacen falta para que una invitación a un email
   sin cuenta (o una solicitud aprobada antes de registrarse) se convierta en membresía al registrarse.
3. **`leer_clave_zernio(persona)` nueva**, solo `service_role`. Vault no está expuesto por la API, y la función de
   métricas de F5 necesita leer la clave sin pasar por SQL directo.
4. **`config.jsonc` en vez de `config.toml`** y **base en el puerto `54332`** (ver «Local»).

## Oleada 2

Fuente: las migraciones `central/supabase/migrations/20261216006100_equipo.sql` … `20261216007200_formacion.sql` (su
prueba de referencia va en la cabecera de cada una) y `central/supabase/config.jsonc`. Mismas convenciones que arriba:
`id text` con `default nuevo_ulid()` salvo donde se dice, `creado_en`, `eliminado_en`. «Quién» = a quién se da
`execute`; «todos» = la función no quita el `execute` por defecto.

### Tablas nuevas

| Tabla | Migración | Columnas propias |
|---|---|---|
| `envio_revision` | 6400 | `cliente_id`, `clipper_id uuid`, `cuenta_social_id`, `version_ids text[]` (de 1 a 20; ids locales del equipo), `enlace_drive text` (`^https?://`), **`tipo text default 'trial' check in ('trial','feed')`** (desvío 5), `estado text default 'pendiente' check in ('pendiente','cambios','aprobado')`, `comentario text null`, `revisado_por uuid null`, `revisado_en timestamptz null` |
| `pago_mes` | 6700 | `cliente_id`, `clipper_id uuid`, `mes date` (día 1, UTC), `vistas bigint default 0`, `publicaciones int default 0`, `tarifa_por_mil numeric`, `importe numeric default 0`, `estado text default 'abierto' check in ('abierto','cerrado','pagado')`, `cerrado_en`, `pagado_en`; único `(cliente_id, clipper_id, mes)` |
| `clave_mcp` | 6800 | `persona_id uuid`, `nombre text` (1–80), `hash text` único (SHA-256 de la clave), `final text` (4 últimos caracteres), `permisos text[]` (no vacío, dentro de `leer_metricas`, `leer_clippers`, `crear_versiones`, `publicar`, `gestionar_cuentas`, `ver_logs`), `caduca_en null`, `revocada_en null`, `ultimo_uso null`, `creada_por uuid null`, `ventana_inicio null`, `ventana_usos int default 0` (límite de 60 por minuto) |
| `estilo_publicado` | 6900 | `cliente_id text null`, `ambito text check in ('global','cliente')` (`global` ⇔ `cliente_id` null), `nombre text` (1–60), `carpeta text` (1–120), `ruta_storage text`, `version int default 1`, `publicado_por uuid`, `actualizado_en` (disparador `estilo_publicado_al_dia`); único vivo por `(cliente_id, lower(carpeta), lower(nombre))`: se vuelve a publicar subiendo `version` |
| `version_esquema` | 7100 | `nombre text primary key`, `tipo text check in ('migracion','funcion')`, `huella text`, `aplicada_en timestamptz default now()`. Sin `id` ULID ni `eliminado_en`. Mismo DDL (`if not exists`) que manda «Preparar mi Supabase» de la app |
| `leccion` | 7200 | `cliente_id text null` (null = para todos), `titulo text` (1–200), `duracion text default ''`, `video_url text null` (`^https://`, enlace de Bunny pegado), `resumen text default ''`, `pasos jsonb default '[]'`, `mapa jsonb default '[]'`, `orden int default 0`, `creado_por uuid null default auth.uid()` |
| `leccion_vista` | 7200 | `id = '<persona>:<lección>'` (sin default), `persona_id uuid default auth.uid()`, `leccion_id`; único `(persona_id, leccion_id)` |
| `onboarding_progreso` | 7200 | `id = <persona_id en texto>` (sin default), `persona_id uuid` único `default auth.uid()`, `plataforma text default 'mac' check in ('mac','windows')`, `hechos jsonb default '[]'`, `pospuesto bool default false`, `actualizado_en` |

### Cambios en tablas de la oleada 1

- `cuenta_social` (6200): índice único `cuenta_social_unica (cliente_id, red, lower(usuario)) where eliminado_en is null`.
  Crear una repetida da `23505` (la app responde 409 `ya_existe`), igual que el índice de la SQLite local.
- `ajuste_global` (6700): `check` de `tarifa_por_mil >= 0`, `umbral_pegando >= 0`, metas `>= 0` y
  `ubicacion_modo in ('por_cuenta','global')`.
- `persona` (7100): disparador `primera_persona_superadmin` (after insert): la primera persona de un proyecto vacío queda
  `es_superadmin = true` y `activa`. Con candado de transacción; no toca `persona_desde_auth`.

### Funciones nuevas

Todas `security definer` con `search_path = public` salvo donde se dice.

| Función | Quién | Qué hace |
|---|---|---|
| `crear_cliente(nombre) → text` | authenticated | Solo superadmin (si no, `42501`); nombre vacío `22023`. Devuelve el id. |
| `dar_membresia(persona, cliente, rol, responsable) → void` | nadie por la API | Ahora, con sesión, si la persona ya tiene otro rol en el cliente, quien llama tiene que poder darle ese rol (`puede_dar_rol`); si no, `42501`. Sin sesión (disparador de registro), sin comprobar. |
| `quitar_de_cliente(persona, cliente) → void` | authenticated | Borrado suave de la membresía. Quien podría darle su rol; a uno mismo, `22023`; sin membresía, `P0002`. |
| `rechazar_solicitud(solicitud) → void` | authenticated | Superadmin o admin/director/admin_clippers activo en algún cliente. Solo `pendiente` (`22023`); no existe `P0002`. |
| `resumen_clippers(cliente, desde, hasta) → table` | authenticated | Una fila por clipper: `cuentas`, `clips` (eventos `editado`), `trials`, `vistas` (última lectura ≤ `hasta`), `en_prueba`. Superadmin/admin/director: todos; admin_clippers: los suyos (`responsable_id`); clipper: solo él; resto: nada. |
| `puede_revisar(cliente) → bool` | authenticated | Rol superadmin, admin o director en el cliente. |
| `envio_para_revisar(envio) → envio_revision` | nadie por la API | Bloquea el envío y comprueba: existe (`P0002`), puede revisar (`42501`), sigue `pendiente` (`22023`). |
| `pedir_cambios(envio, comentario) → void` | authenticated | Pasa a `cambios` con el comentario, `revisado_por`, `revisado_en`. |
| `aprobar_envio(envio) → setof encargo` | authenticated | Pasa a `aprobado` y crea un encargo `publicar` por versión para el clipper (`datos`: `version_id`, `cuenta_social_id`, `tipo`, `envio_id`). El central nunca publica. |
| `dar_check(persona, cliente) → void` | authenticated | Quien puede revisar pone `en_prueba = false` al clipper (`P0002` si no es clipper de ese cliente). |
| `publicaciones_de_cuenta(cuenta, desde) → table(id, huella_dhash, tipo, publicada_en)` | authenticated | Publicaciones no fallidas desde `desde` de **toda** cuenta con la misma red y usuario (o el mismo `zernio_cuenta_id`), de cualquier cliente, sin persona ni cliente. Solo si quien llama ve esa cuenta (clipper: la suya o `compartida`); si no, `42501`. Para las reglas de publicar (Review Focus 2). |
| `ganado_en(cliente, desde, hasta) → table` | authenticated, service_role | **security invoker**. Por publicación: última lectura antes de `hasta` − última antes de `desde`, nunca < 0. `cliente` null = todos los que ve. |
| `kpis(cliente, desde, hasta) → table` | authenticated, service_role | **security invoker** (la RLS pone el alcance). Los 8 KPIs de Inicio: `subidos`, `editados`, `pegando` (≥ `umbral_pegando`, 10000 si no hay), `vistas`, `likes`, `comentarios`, `compartidos`, `cuentas_activas`. |
| `metricas_por(cliente, desde, hasta, por) → table` | authenticated, service_role | `por` en `red`, `clipper`, `cuenta`, `publicacion` (otro: `22023`). Da nombres de clipper y cuenta, pero solo de lo que ve el rol (todo el cliente, o el clipper lo suyo). |
| `fijar_destino_metricas(url, clave) → void` | service_role | Guarda en Vault `metricas_hora_url` y `metricas_hora_clave`. URL no http(s) o clave vacía: `22023`. |
| `lanzar_metricas_hora() → bigint` | service_role | `net.http_post` a la URL de Vault con `Authorization: Bearer <clave>` (timeout 120 s). Sin destino en Vault: `null` y no hace nada. |
| `primer_dia(mes) → date` | todos | `language sql immutable`, sin `security definer`. Primer día del mes. |
| `llama_servicio() → bool` | todos | Sin `security definer`. `auth.role() = 'service_role'` (por el JWT, no por `current_user`). |
| `calcular_pagos(mes) → void` | authenticated, service_role | Recalcula las filas `abierto` del mes en los clientes que ve quien llama (todos con service_role). Vistas ganadas en el mes × tarifa / 1000. Trials solo si `trials_cuentan_pago`. Un (cliente, mes) con alguna fila cerrada o pagada no se toca. Sin sesión: `42501`. |
| `cerrar_mes(mes) → void` | authenticated, service_role | Solo un mes acabado (`22023`). Superadmin o admin (`42501`). Recalcula y pasa a `cerrado` en sus clientes: la tarifa queda fija (Review Focus 4). |
| `marcar_pagado(pago) → void` | authenticated, service_role | Superadmin o admin del cliente. Solo `cerrado` (`22023`). La app no mueve dinero. |
| `metas_hoy(persona, zona default 'UTC') → table(clips, trials, meta_clips, meta_trials)` | authenticated, service_role | La propia persona, superadmin, admin/director/admin_clippers de algún cliente suyo, o service_role (si no, `42501`). «Hoy» en `zona` (desconocida: UTC). |
| `crear_clave_mcp(persona, nombre, permisos, dias default null) → text` | authenticated | Solo superadmin (`42501`). Devuelve la clave `mc_live_` + 40 caracteres **una sola vez**; guarda el hash y los 4 últimos. `dias` de 1 a 3650 (`22023`). |
| `revocar_clave_mcp(id) → void` | authenticated | Solo superadmin. Pone `revocada_en` (si ya estaba, no la cambia). `P0002` si no existe. |
| `usar_clave_mcp(clave) → jsonb` | service_role | La usa la función `mcp`. Desconocida: `null`. Revocada o caducada: su `estado`, sin contar el uso. Activa: anota `ultimo_uso` y cuenta en la ventana de un minuto (`usos_minuto`). Devuelve `id`, `persona_id`, `nombre`, `permisos`, `estado`, `usos_minuto`. |
| `puede_publicar_estilo(cliente) → bool` | todos | Global (null o `'global'`): superadmin. De cliente: superadmin, admin o director. |
| `ve_estilos_de(cliente) → bool` | todos | Global: superadmin o quien tenga una membresía activa. De cliente: con rol en él. |
| `version_esquema_actual() → text` | authenticated | La última migración apuntada en `version_esquema` (o null). |
| `ve_formacion(cliente) → bool` | authenticated | Superadmin, o persona activa con rol admin, admin_clippers o clipper en ese cliente (en alguno, si es null). El director y el usuario no ven Formación. |
| `crea_lecciones(cliente) → bool` | authenticated | Superadmin; admin y admin_clippers solo de su cliente (no para todos). |

### RLS nueva

| Tabla | Leer | Escribir |
|---|---|---|
| `envio_revision` | el propio clipper y quien puede revisar en el cliente | insertar: a su nombre, rol superadmin/admin/director/clipper, `pendiente` y sin revisar, con una cuenta viva del mismo cliente. Cambiar: solo `pedir_cambios`/`aprobar_envio`. Borrar: nadie. `anon`: nada |
| `pago_mes` | superadmin, admin, director y admin_clippers del cliente; el clipper solo lo suyo; el usuario nada | nadie por la API (solo las funciones de pagos) |
| `clave_mcp` | superadmin, columna a columna: nunca `hash`, `ventana_inicio` ni `ventana_usos` | solo `crear_clave_mcp`/`revocar_clave_mcp` |
| `estilo_publicado` | `ve_estilos_de(cliente_id)` | insertar y actualizar: `publicado_por = auth.uid()` y `puede_publicar_estilo(cliente_id)`; update solo de `nombre`, `carpeta`, `ruta_storage`, `version`, `publicado_por`, `eliminado_en` (nunca ámbito ni cliente). Borrar: nadie |
| `version_esquema` | nadie (`anon` y `authenticated` sin permisos); se lee con `version_esquema_actual()` | nadie por la API |
| `leccion` | `ve_formacion(cliente_id)` | insertar: `crea_lecciones(cliente_id)` y `creado_por = auth.uid()`; actualizar: `crea_lecciones`. Borrar: nadie |
| `leccion_vista` | la propia | insertar: a su nombre y de una lección que ve (la subconsulta pasa por la RLS de `leccion`). Ni update ni delete |
| `onboarding_progreso` | la propia | insertar y actualizar la propia. Borrar: nadie |

Cambia en la oleada 2 (6400): `bruto_enlace` — insertar con `persona_id = auth.uid()` y cualquier rol en el cliente,
usuario incluido (V2-FR-029). Probado en `rls-roles.test.ts`.

### Storage: bucket `estilos` (6900)

Privado, 20 MB por archivo, tipos `application/json`, `image/png`, `image/jpeg`, `image/webp`, `text/plain` (nunca
vídeos). Ruta `<global|cliente_id>/<estilo>/v<version>/…`. Leer: `ve_estilos_de` de la primera carpeta. Subir, cambiar
y borrar: `puede_publicar_estilo` de la primera carpeta.

### Edge Functions y pg_cron

| Función | `verify_jwt` | Quién la llama |
|---|---|---|
| `metricas-hora` | sí (por defecto) | pg_cron vía `lanzar_metricas_hora()` (pg_net) con la clave guardada en Vault con `fijar_destino_metricas`. Lee las métricas de Zernio. |
| `mcp` | **no** (`config.jsonc`: `functions.mcp.verify_jwt = false`) | Clientes MCP con `Authorization: Bearer mc_live_…`; la comprueba con `usar_clave_mcp` (service_role). |

Extensiones: `pg_cron` (esquema `pg_catalog`) y `pg_net` (esquema `extensions`). Trabajo de pg_cron `metricas-hora`,
`0 * * * *` (cada hora en punto): `select public.lanzar_metricas_hora()`. `cron.schedule` con el mismo nombre lo
actualiza, no lo duplica.

### `datos` de cada encargo (V2-FR-052)

Los escriben `aprobar_envio` y la función `mcp` (herramientas `crear_versiones` y `publicar`; el CLI con login de
central usa la misma función). Los lee la app de `ejecuta` en `app/src/lib/central/encargos.ts`. Fijado en
`functions/mcp/nucleo_test.ts` («los datos del encargo…») y en `app/pruebas/lib/encargos.test.ts` («encargos del MCP
remoto»).

| Tipo | Quién lo crea | `datos` |
|---|---|---|
| `publicar` | `aprobar_envio` | `version_id`, `cuenta_social_id`, `tipo` (`trial`/`feed`), `envio_id`; `programada_para` (ISO UTC) desde la 2.ª versión o si la cuenta ya tenía una subida cerca |
| `publicar` | `mcp` | `cuenta_social_id`, `version_id`, `tipo` (`trial`/`feed`, `trial` si no se dice), `descripcion` (texto o `null`), `origen: "mcp"`, `clave` (nombre de la clave) |
| `crear_versiones` | `mcp` | `bruto` (id de un clip, id de un bruto o nombre de archivo de un bruto), `estilo` (texto o `null`), `cuantas` (1–10, 3 si no se dice), `origen: "mcp"`, `clave` |

Cómo los lee la app:

- **`publicar`**: el texto es `texto` y, si no viene, `descripcion`; si los dos faltan o son `null`, el de la versión.
  `tipo: "feed"` es el Reel normal de la app (`normal`). Un `programada_para` ya pasado (o a menos de 1 min) se
  reprograma a la primera hora libre de la cuenta y el resultado lleva `reprogramada: { antes, despues }`.
- **`crear_versiones`**: `clip_id` (la app) o `bruto`. Un bruto vale si tiene un solo clip. Si no: `bruto_no_esta` (no
  está en ese equipo), `bruto_ambiguo` (varios brutos con ese nombre), `bruto_sin_clips` o `clip_ambiguo` (varios clips:
  el motivo da sus ids). El motor de versiones hace siempre sus 5 versiones del clip: `estilo` y `cuantas` no se aplican
  y el `resultado` lo dice en `aviso`. Hecho: `resultado = { trabajo_id, aviso? }`.
- Fallido: `resultado = { motivo, codigo? }`.

### Desvíos de la oleada 2

5. **`envio_revision.tipo`** (`trial` o `feed`, 6400): no estaba en el plan. Dice cómo se publica al aprobar y va en los
   `datos` de cada encargo `publicar`.
6. **`functions.mcp.verify_jwt = false`** en `config.jsonc`: la función entra con la clave `mc_live_`, que no es un JWT.
