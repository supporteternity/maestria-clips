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
| `error_app` | `cliente_id null`, `persona_id uuid null`, **`rol text null`, `quien text` (canal), `clave_nombre text null`** (C6), `sitio text`, `texto text`, `codigo text null`, `arreglado_en timestamptz null` |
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
| `tomar_encargos() → setof encargo` | authenticated | Marca `en_curso` y devuelve **uno** (el `pendiente` más antiguo con `ejecuta = auth.uid()` y membresía viva en su cliente, o superadmin), o ninguno; CTE `materialized` con `for update skip locked`, así que nunca se da dos veces ni se toman dos en una llamada (`20261231000600`, D3-3; prueba `central/pruebas/revision-endurecida.test.ts`). |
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
| `encargo` | `pedido_por` o `ejecuta` = yo; superadmin/admin/director del cliente (3.3; `20261222000200`) | insertar `pendiente` con `pedido_por = auth.uid()`: superadmin, admin, director para cualquiera; clipper solo con `ejecuta = auth.uid()`. Actualizar: solo `ejecuta`, y solo `estado`, `resultado`, `actualizado_en` |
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
| `quitar_de_cliente(persona, cliente) → void` | authenticated | Borrado suave de la membresía. Quien podría darle su rol (el admin de clippers, solo a sus clippers: `responsable_id` = él, `20261231000800`; si no, `42501`); a uno mismo, `22023`; sin membresía, `P0002`. |
| `rechazar_solicitud(solicitud) → void` | authenticated | Superadmin o admin/director/admin_clippers activo en algún cliente. Solo `pendiente` (`22023`); no existe `P0002`. |
| `resumen_clippers(cliente, desde, hasta) → table` | authenticated | Una fila por clipper: `cuentas`, `clips` (eventos `editado`), `trials`, `vistas` (última lectura ≤ `hasta`), `en_prueba`. Superadmin/admin/director: todos; admin_clippers: los suyos (`responsable_id`); clipper: solo él; resto: nada. |
| `puede_revisar(cliente) → bool` | authenticated | Rol superadmin, admin o director en el cliente. |
| `envio_para_revisar(envio) → envio_revision` | nadie por la API | Bloquea el envío y comprueba: existe (`P0002`), puede revisar (`42501`), sigue `pendiente` (`22023`). |
| `pedir_cambios(envio, comentario) → void` | authenticated | Pasa a `cambios` con el comentario, `revisado_por`, `revisado_en`. |
| `aprobar_envio(envio) → setof encargo` | authenticated | Pasa a `aprobado` y crea un encargo `publicar` por versión para el clipper (`datos`: `version_id`, `cuenta_social_id`, `tipo`, `envio_id`). El central nunca publica. |
| `dar_check(persona, cliente) → void` | authenticated | Quien puede revisar pone `en_prueba = false` al clipper (`P0002` si no es clipper de ese cliente). |
| `publicaciones_de_cuenta(cuenta, desde) → table(id, huella_dhash, tipo, publicada_en)` | authenticated | Publicaciones no fallidas desde `desde` de la cuenta, de las del **mismo cliente** con la misma red y usuario y de las de cualquier cliente con el mismo `zernio_cuenta_id` (los cruces, solo si la cuenta tiene `zernio_cuenta_id`; `20261231000800`), sin persona ni cliente. Solo si quien llama ve esa cuenta (clipper: la suya o `compartida`); si no, `42501`. Para las reglas de publicar (Review Focus 2). |
| `ganado_en(cliente, desde, hasta) → table` | authenticated, service_role | **security invoker**. Por publicación: última lectura antes de `hasta` − última antes de `desde`, nunca < 0. `cliente` null = todos los que ve. |
| `kpis(cliente, desde, hasta) → table` | authenticated, service_role | **security invoker** (la RLS pone el alcance). Los 8 KPIs de Inicio: `subidos`, `editados`, `pegando` (≥ `umbral_pegando`, 10000 si no hay), `vistas`, `likes`, `comentarios`, `compartidos`, `cuentas_activas`. |
| `metricas_por(cliente, desde, hasta, por) → table` | authenticated, service_role | `por` en `red`, `clipper`, `cuenta`, `publicacion`, `cliente` (otro: `22023`). Da nombres de clipper, cuenta y cliente, pero solo de lo que ve el rol (todo el cliente, o el clipper lo suyo). Con `por = 'cliente'` y `cliente` null, una fila por cliente («Todos los clientes», fase 9; `20261222000100`). |
| `fijar_destino_metricas(url, clave) → void` | service_role | Guarda en Vault `metricas_hora_url` y `metricas_hora_clave`. URL no http(s) o clave vacía: `22023`. |
| `lanzar_metricas_hora() → bigint` | service_role | `net.http_post` a la URL de Vault con `Authorization: Bearer <clave>` (timeout 120 s). Sin destino en Vault: `null` y no hace nada. |
| `primer_dia(mes) → date` | todos | `language sql immutable`, sin `security definer`. Primer día del mes. |
| `llama_servicio() → bool` | todos | Sin `security definer`. `auth.role() = 'service_role'` (por el JWT, no por `current_user`). |
| `calcular_pagos(mes) → void` | authenticated, service_role | Recalcula las filas `abierto` del mes en los clientes que ve quien llama (todos con service_role). Vistas ganadas en el mes × tarifa / 1000. Trials solo si `trials_cuentan_pago`; si no, un trial pasado al feed cobra como feed lo ganado desde `al_feed_en` (3.9; `20261222000300`). Un (cliente, mes) con alguna fila cerrada o pagada no se toca. Sin sesión: `42501`. |
| `cerrar_mes(mes) → void` | authenticated, service_role | Solo un mes acabado (`22023`). Superadmin o admin (`42501`). Recalcula y pasa a `cerrado` en sus clientes: la tarifa queda fija (Review Focus 4). |
| `marcar_pagado(pago) → void` | authenticated, service_role | Superadmin o admin del cliente. Solo `cerrado` (`22023`). La app no mueve dinero. |
| `metas_hoy(persona, zona default 'UTC') → table(clips, trials, meta_clips, meta_trials)` | authenticated, service_role | La propia persona, superadmin, admin/director/admin_clippers de algún cliente suyo, o service_role (si no, `42501`). «Hoy» en `zona` (desconocida: UTC). Desde `20261231000800`, los clips y trials solo de los clientes donde quien llama ve a esa persona (`ve_de_persona`; la propia persona, superadmin y service_role, todos). |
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
| `metricas-hora` | sí (por defecto) | pg_cron vía `lanzar_metricas_hora()` (pg_net) con la clave guardada en Vault con `fijar_destino_metricas`. Lee las métricas de Zernio. B5: en cada pasada, solo las publicaciones a las que les toca por su edad, su racha sin cambios y los hitos de 23 h y cierre de mes (`metricas-hora/cadencia.ts`); una persona sin ninguna no se lee. |
| `mcp` | **no** (`config.jsonc`: `functions.mcp.verify_jwt = false`) | Clientes MCP con `Authorization: Bearer mc_live_…`; la comprueba con `usar_clave_mcp` (service_role). |
| `invitar` | **no** (el JWT lo comprueba PostgREST en el paso 1) | La app tras la función SQL `invitar` (`POST /api/central/equipo/invitar`). `POST { email, cliente, rol, app, modo? }` con el JWT de quien invita (nunca la clave de servicio: 401 `sin_sesion`). Comprueba `puede_dar_rol` (403 `sin_permiso`) y que haya una invitación viva de ese email, cliente y rol (403 `sin_invitacion`). Sin `modo`: Auth manda el email de invitación → `{ enviado: true }` o `{ enviado: false, motivo: 'ya_tiene_cuenta' }`. Con `modo: 'enlace'` (central sin SMTP): apunta el cliente en `enlace_invitacion` y devuelve `{ enlace }` para copiarlo a mano (`{ enlace: null, motivo: 'ya_tiene_cuenta' }` si ya tiene cuenta), con un freno de 20 al día por cliente (429 `limite`); solo si el email no tiene invitaciones en otros clientes. El enlace vuelve a `<app>/bienvenida?unirme=<código>` (URL del servidor y clave pública, nunca la de servicio). Otros: 400 `datos_invalidos`, 405 `metodo`, 502 `error_central`/`email`/`enlace`. Prueba: `central/supabase/functions/invitar/manejador_test.ts`. |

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
| `crear_versiones` | `mcp` | `bruto` (id de un clip, id de un bruto o nombre de archivo de un bruto), `estilo` (nombre o id de un estilo validado de la app, o `null`), `palabra` (palabra del cierre o `null`), `cuantas` (1–5, 5 si no se dice), `origen: "mcp"`, `clave` |

Cómo los lee la app:

- **`publicar`**: el texto es `texto` y, si no viene, `descripcion`; si los dos faltan o son `null`, el de la versión.
  `tipo: "feed"` es el Reel normal de la app (`normal`). Un `programada_para` ya pasado (o a menos de 1 min) se
  reprograma a la primera hora libre de la cuenta y el resultado lleva `reprogramada: { antes, despues }`.
- **`crear_versiones`**: `clip_id` (la app) o `bruto`. Un bruto vale si tiene un solo clip. Si no: `bruto_no_esta` (no
  está en ese equipo), `bruto_ambiguo` (varios brutos con ese nombre), `bruto_sin_clips` o `clip_ambiguo` (varios clips:
  el motivo da sus ids). Hallazgo 12a (decisión del dueño, 16-dic): con `estilo`, la app hace
  antes lo mismo que «Editar con un estilo» (`editarConEstilo`: estilo validado, carpeta sana, palabra del cierre,
  transcripción; reelkit) y saca las versiones del clip EDITADO; si el estilo no está o no está validado, `estilo_no_esta` /
  `estilo_no_validado` sin encolar nada. El motor hace siempre 5 versiones: `cuantas` (1–5) dice con cuántas se queda y
  las demás se borran (`eliminado_en`); fuera de 1–5, `dato_malo`. Hecho: `resultado = { clip_id, trabajo_id,
  version_ids, clip_editado_id?, edicion_id?, estilo_id?, trabajo_edicion_id? }`.
- Fallido: `resultado = { motivo, codigo? }`.

### Herramientas `encargo` y `brutos` (hallazgo 12b, solo lectura)

- `encargo` (`cliente`, `id` opcional; CLI `mclips encargo --cliente <c> [--id <e>]`): estado y `resultado` de un
  encargo; sin `id`, los de los últimos 30 días. Alcance de `encargo_leer`: superadmin, admin y director, todos; el resto,
  los que pidió o ejecuta. Permiso: la clave lleva `crear_versiones` o `publicar` (y el rol lo deja).
- `brutos` (`cliente`, `dias` 1–365, 30; CLI `mclips brutos --cliente <c> [--dias 30]`): los `bruto_enlace` del cliente y
  los brutos pedidos en encargos `crear_versiones`. Los vídeos brutos y sus clips no están en el central (V2-FR-002); una
  lista completa de los brutos de cada equipo pediría una migración (tabla espejo o un tipo de encargo `listar`).
  Permiso: `crear_versiones`.

### Alcance por rol de la función `mcp` (hallazgo 11)

La función usa la clave de servicio (sin RLS); el alcance lo pone `nucleo.ts` como la RLS: `metricas` y `versiones`
como `ve_de_persona` (clipper: lo suyo; admin de clippers: lo suyo y lo de sus clippers, `membresia.responsable_id`;
el resto: todo el cliente); `clippers` como `resumen_clippers` (sin email); `cuentas` como `cuenta_social_leer`;
`encargo` como `encargo_leer`. `metricas` usa `ganado_en` (lo ganado en el periodo, como la pantalla de Métricas).
Intentos con claves que no valen (desconocida, revocada, caducada, sin `mc_live_`): más de 10 por minuto por IP o por
prefijo de clave → 429 `demasiados_fallos`, en memoria de cada instancia (uno global pediría una tabla).

### Herramienta `versiones` de la función `mcp` (U2, solo lectura)

El `version_id` de un encargo `publicar` es el id **local** de la versión en el equipo que la ejecuta. Para elegirlo
desde fuera, `versiones` (`cliente`, `dias` 1–365, 30 si no se dice; CLI: `mclips versiones --cliente <c> [--dias 30]`)
lista lo que el central ya sabe:
- `publicaciones`: las del cliente creadas en esos días, sin borradas: `publicacion_id`, `version_id`,
  `cuenta_social_id`, `persona_id`, `tipo`, `estado`, `publicada_en`, `creado_en`. El clipper ve solo las suyas.
- `encargos_versiones`: los `crear_versiones` en `hecho`: `encargo_id`, `bruto`, `ejecuta`, `hecho_en`, `version_ids`
  (los de `resultado.version_ids`, que la app deja desde el hallazgo 12a) y `resultado`.
  Como la RLS de `encargo`: superadmin, admin y director ven todos; el resto, los que pidió o ejecuta.

**Las versiones no publicadas no están en el central** (V2-FR-002: lo pesado se queda en el equipo que las hizo): su id
lo da la app de ese equipo. La herramienta lo dice en su descripción y en `aviso`.
Permiso: `leer_metricas` (rol: `ver_metricas`, todos). Es la herramienta más parecida (`metricas` lee la misma tabla
`publicacion`) y no cambia nada; `publicar` sería pedir más de lo que hace falta para mirar.

### Ganadores de MaesTrials (C3, `20261220000100_ganadores.sql`)

Fuente de verdad: `central/pruebas/ganadores.test.ts`. Antes solo estaban en la base local de cada equipo.

- **Tabla `ganador`** (los marcados a mano): `id` (ULID que manda la app), `cliente_id`, `publicacion_id`,
  `huella_dhash` (la de la publicación), `persona_id` (quién lo marcó), `marcado_en`, `creado_en`, `eliminado_en`.
  Único `(cliente_id, huella_dhash)` entre los vivos: el mismo vídeo exacto no se marca dos veces (23505); los
  parecidos los evita la app antes de insertar.
  - RLS leer: si quien llama ve su publicación (la RLS de `publicacion` pone el alcance).
  - RLS crear: `persona_id = auth.uid()`, con rol en el cliente y no `usuario`, y la publicación (que debe verse) es de
    ese cliente, no está borrada y tiene esa huella. Si no, 42501. Sin update ni delete para `authenticated`.
- **`ganadores(cliente, ahora default now()) → jsonb`** (security invoker): `{ p80, medidas, minimo: 5, horas: 48,
  umbral_pegando, publicaciones: [...], manuales: [...] }`.
  - `p80` y `medidas` salen de `ganadores_p80` con **todo** el cliente: P80 por rango más cercano
    (`percentile_disc(0.8)`) de la última lectura de las publicaciones `publicada`, no borradas y con ≥ 48 h; `null`
    si hay menos de 5. Sin rol en el cliente: 42501.
  - `publicaciones`: las que quien llama ve (clipper: las suyas; director, admin, superadmin y usuario: todo el
    cliente), no borradas: `id`, `persona_id`, `huella_dhash`, `estado`, `publicada_en`, `vistas` (última lectura o
    null), `elegible` (entra en el P80), `ganadora_p80` (elegible, ≥ P80 y > 0) y `pegando` (alguna lectura de sus
    primeras 24 h con más de `umbral_pegando` de `ajuste_global`). Orden: publicadas primero y la más reciente.
  - `manuales`: los de `ganador` no borrados que ve: `id`, `publicacion_id`, `huella_dhash`, `persona_id`, `marcado_en`.
  - «Una por vídeo» (huellas dHash parecidas) no se hace en SQL: la app agrupa con `agruparGanadores`
    (`app/src/lib/metricas.ts`), la misma regla que en local.
- **`ganadores_p80(cliente, ahora)`** (security definer, de apoyo): `(p80, medidas)` con todo el cliente.
- **App**: en modo central, `GET /api/ganadores` llama a `ganadores` y devuelve lo mismo que en local (`ganadores`,
  `p80`, `aviso`, `aviso_en`, `pegando`, `umbral_pegando`); si el central no responde, la lista local. `POST
  /api/ganadores` inserta en `ganador` (404 si el central no tiene o no deja ver la publicación; 403 con 42501; 503
  sin red). `GET /api/trials` en modo central saca su columna «Ganadores» de la misma RPC (si no responde, los
  locales).
- Con el paquete T6/R5: `publicacion_leer` va con `ve_de_persona` (el admin de clippers, solo sus clippers), y
  `ganadores` y `ganador_leer` lo siguen solos (invoker y subconsulta a `publicacion`). El P80 cuenta solo
  `estado = 'publicada'`, como los recuentos de R5. El «pegando» de cada publicación es el de la app (más del umbral
  en sus primeras 24 h), no el KPI de `kpis` (más del umbral en las 24 h que acaban en `hasta`).

### Desvíos de la oleada 2

5. **`envio_revision.tipo`** (`trial` o `feed`, 6400): no estaba en el plan. Dice cómo se publica al aprobar y va en los
   `datos` de cada encargo `publicar`.
6. **`functions.mcp.verify_jwt = false`** en `config.jsonc`: la función entra con la clave `mc_live_`, que no es un JWT.

## T6 · seguridad y reglas (migraciones 20261218001000 a 001700, rama `v2-seguridad-central`, sin unir hasta el sí del dueño)

Auditoría del 16-dic (`docs/AUDITORIA-plan-v2-2026-12-16.md`, hallazgo 1, secciones 3 y 5). Fuente de verdad:
`central/pruebas/seguridad.test.ts`. Lo de arriba que cambia:

| Migración | Qué cambia |
|---|---|
| `001000_metricas_solo_servicio` | `metrica`: ya no la escribe el dueño de la publicación. Solo `service_role` (metricas-hora) y el superadmin para **sus** publicaciones (paso de la v1, `migrar-v1.ts`, upsert por id). |
| `001100_pasar_al_feed` | `publicacion.al_feed_en timestamptz null` y `al_feed_por uuid null`. `pasar_al_feed(publicacion) → timestamptz`: superadmin, admin o director del cliente (`42501`); solo un `trial` `publicada` (`22023`); no existe o sin acceso `P0002`; repetirla devuelve la primera hora. `publicaciones_de_cuenta_con_feed(cuenta, desde)`: lo mismo que `publicaciones_de_cuenta` más `al_feed_en` (la vieja no cambia de forma). |
| `001200_publicacion_protegida` | Disparador `publicacion_proteger` (solo con el rol `authenticated`): `estado` en `pendiente`/`publicada`/`fallida` (`22023`); al crear, sin `al_feed_*` y con una cuenta del mismo cliente; al cambiar, `tipo`, `cliente_id`, `cuenta_social_id`, `version_id` y `al_feed_*` fijos, y una `publicada` sigue `publicada` con su `publicada_en` y `zernio_post_id` (`42501`). El borrado suave sí. `publicacion_crear`: superadmin, admin, director y clipper con check; clipper en prueba solo con un encargo `publicar` suyo pedido por otra persona con esa versión, cuenta y tipo (`publicar_aprobado`); admin de clippers y usuario, nunca. |
| `001300_admin_clippers_sus_clippers` | `ve_de_persona(cliente, persona)`: el admin de clippers ve lo suyo y lo de sus clippers (`responsable_id`). Lo usan `publicacion_leer`, `evento_clip_leer` (y con ellas `metrica`, `ganado_en`, `kpis`), `metricas_por`, `vistas_por_dia`, `pago_mes_leer`, `metas_hoy` y `calcular_pagos`. |
| `001400_solicitudes_por_cliente` | `solicitud_acceso` con `cliente_id`: la ven y la rechazan el superadmin y quien gestiona ese cliente (`42501` en `rechazar_solicitud`). Sin cliente (la «Pide acceso» pendiente): como antes. |
| `001500_clave_zernio_sin_usuario` | `guardar_clave_zernio`: `42501` si quien llama no es superadmin ni tiene un rol admin, director, admin de clippers o clipper en algún cliente. |
| `001600_pegando_24h` | `kpis.pegando`: publicaciones que ganan **más de** `umbral_pegando` vistas en las 24 h que acaban en `hasta`, sea cual sea el periodo. |
| `001700_tarifa_mes` | Tabla `tarifa_mes (mes date pk, tarifa_por_mil, trials_cuentan_pago)`: la escribe solo el disparador de `ajuste_global` (al primer cambio de un mes hecho por una persona, con sesión, apunta los valores de antes; un cambio sin sesión, de mantenimiento, vale al momento); la leen todos los autenticados. `tarifa_del_mes(mes) → table(tarifa_por_mil, trials_cuentan_pago)`: la del primer mes ≥ `mes` con fila, o `ajuste_global`. `calcular_pagos` usa la del mes: un cambio vale desde el mes siguiente. |
| `002000_logs_sin_falsear` (C1) | `actividad_crear` y `error_app_crear`: además de `persona_id = auth.uid()`, el `cliente_id` (si lo hay) es uno donde quien escribe tiene rol. Disparador `actividad_fijar_autor` (solo `authenticated`): `rol = rol_en(cliente)` (sin cliente, `superadmin` o null), `clave_nombre = null`, `quien` solo `persona`, `claude_mcp`, `claude_cli` o `sistema` (si no, `persona`). `service_role` escribe lo que manda. Prueba: `central/pruebas/logs-sin-falsear.test.ts`. |

## C4 · ubicación global (migración 20261220000300)

- `ajuste_global.ubicacion_global jsonb null`: la ubicación de **todas** las cuentas cuando `ubicacion_modo = 'global'`.
  Mismo formato que `cuenta_social.ubicacion`: `{ id, ciudad, estado, pais, codigo, latitud, longitud }`. `check`
  `ajuste_global_ubicacion_global_ok`: null, u objeto con `ciudad` y `pais` texto de 1–80, `latitud` número en
  [-90, 90] y `longitud` número en [-180, 180] (si no, `23514`). Null = sin elegir: cada cliente usa la de su marca.
- Permisos: los de la fila (sin RLS nueva): la leen todos los autenticados y la cambia solo el superadmin (update).
- App: `GET /api/central/ajustes-globales` devuelve `ajustes.ubicacion_global` (objeto o null). `PUT` admite
  `ubicacion_global_id`: id de una ubicación de la base local (se manda al central como objeto) o null para quitarla;
  sin la clave no la toca; un id que no existe → 400 `datos_invalidos`, `campo: "ubicacion_global_id"`.
- Al bajar las cuentas (`sincronizarCuentas`, cada 5 min y tras guardar los Ajustes globales): en `'global'` con
  ubicación válida, se guarda como ubicación local (mismo id) y todas las cuentas del cliente la llevan
  (`cuenta_social.ubicacion_id`); al publicar, `ubicacionParaCuenta` la escribe en el vídeo. En `'por_cuenta'`, la
  de cada cuenta, como antes. Fuente de verdad: `central/pruebas/ubicacion-global.test.ts`.

### Errores con Rol y Quién (C6, `20261220000400_errores_rol_quien.sql`)

Fuente de verdad: `central/pruebas/errores-rol-quien.test.ts`. Errores enseña lo mismo que Logs: quién, rol, cliente y
clave, fijados en el servidor.

- **`error_app`** gana `rol text null`, `quien text not null` (check: `persona`, `claude_mcp`, `claude_cli`, `sistema`)
  y `clave_nombre text null`. Filas de antes: `quien = 'sistema'` si `sitio = 'metricas-hora'`, si no `persona`; `rol`,
  el de su persona en ese cliente.
- **Disparador `error_app_fijar_autor`** (antes de insertar), como `actividad_fijar_autor`:
  - con sesión (`authenticated`): `rol = rol_en(cliente_id)` (sin cliente: `superadmin` si lo es, si no null),
    `clave_nombre = null`, `quien` un canal conocido o `persona`. Lo que mande la app se ignora;
  - `service_role` (MCP, metricas-hora): se respeta; sin `quien`, `sistema`; sin `rol`, el de `persona_id` en ese
    cliente (`rol_de_persona(persona, cliente)`, security definer, solo `service_role`).
- Después no se cambian: `authenticated` solo tiene `update (arreglado_en)`.
- **App**: `GET /api/errores` en modo central devuelve en cada error `persona_id`, `persona_nombre`, `rol`, `quien`,
  `clave_nombre` y `cliente_nombre` (`leerErroresCentral`; sin canal, `persona`). La pantalla Errores en modo central
  añade las columnas Quién (persona · clave «…» y el chip del canal), Rol y Cliente, como Logs; en local, como antes.

### Enlace de un cliente y pago siendo clipper (20-dic y 21-dic)

- **`enlace_invitacion`** (`20261231000700_enlace_un_cliente.sql`): `email text` pk (en minúsculas), `cliente_id`,
  `creado_en`. El cliente del último enlace sacado para ese email: lo escribe solo la Edge Function `invitar` (clave de
  servicio) antes de pedir el enlace a Auth; RLS sin políticas, nadie más lo lee ni lo escribe. `membresias_invitadas`
  (al confirmar el email) solo convierte las invitaciones de ese cliente y gasta el apunte; las de otros clientes se
  quedan. Prueba: `central/pruebas/enlace-un-cliente.test.ts`.
- **`publicacion.por_clipper boolean not null default false`** (`20261231000500_pago_siendo_clipper.sql`): el
  disparador `publicacion_por_clipper` lo fija al crear (membresía viva con rol `clipper` en ese cliente) y una sesión de
  la app no lo cambia después (solo la clave de servicio). `calcular_pagos` solo cuenta las publicaciones con
  `por_clipper` (decisión del dueño, 20-dic: se paga lo publicado siendo clipper). Prueba:
  `central/pruebas/pagos-siendo-clipper.test.ts`.

### Permisos de la auditoría 21-dic, tanda A (`20261231000800_permisos_auditoria.sql` y su revisión `20261231000900_permisos_auditoria_revision.sql`)

- **M1** `quitar_de_cliente`: el admin de clippers solo quita a sus clippers (`42501` con el de otro).
- **M2** `cuenta_social_proteger`: el clipper tampoco cambia el `usuario` de una cuenta ya creada (`42501`, como el
  cliente y la red); `publicaciones_de_cuenta(_con_feed)` solo cruza dentro del mismo cliente (ver la revisión).
  `aprobar_envio` sigue espaciando por red + usuario (solo mueve la hora programada, no devuelve datos).
- **M3** disparador `cliente_proteger`: con una sesión, `cliente.eliminado_en` y `cliente.id` solo los cambia el
  superadmin (`42501`); el admin sigue editando lo demás (`cliente_editar`).
- **L7** `metas_hoy`: solo la actividad de los clientes donde quien llama ve a esa persona. Sin cambiar: `invitar` da
  la membresía al momento a quien ya está confirmado (el alta de la app depende de eso) y `ultimo_acceso` es un dato de
  toda la cuenta (la regla de la RLS de `persona`).
- **L8** (`20261231000900`, revisión): el freno de la app antes de `signUp` no bastaba (con la clave anon se llama a
  `/auth/v1/signup` sin la app, y GoTrue confirmaba la invitada sin contraseña, abría sesión y `persona_confirmada` le daba
  el rol). Ahora el disparador `invitada_sin_robo` (en `auth.users`) rechaza confirmar el email de un usuario invitado
  sin contraseña: el registro falla (`500 Database error`) y no queda ni sesión ni membresía. Abrir el enlace de la
  invitación sigue igual (GoTrue pone antes una contraseña temporal). También rechaza confirmar a mano (admin,
  `email_confirm`) o por recuperación a una invitada sin abrir. `estado_pedir_acceso` ya no la distingue: con código
  válido, `con_enlace` para cualquier email; la app traduce ese rechazo de Auth al mismo `400 sin_enlace`.
- **Revisión M2** (`20261231000900`): `publicaciones_de_cuenta(_con_feed)` no cruza nunca con otro cliente, tampoco por el
  mismo `zernio_cuenta_id` (es texto libre que pone cualquier gestor). Se pierde ver como duplicado lo publicado en la
  misma cuenta real desde otro cliente.
- **Revisión, admin de clippers** (`cuenta_social_proteger`, `20261231000900`): solo asigna (al crear o al cambiar
  `clipper_id`) cuentas a sus clippers y solo reasigna las de sus clippers (`42501`); admin, director y superadmin igual
  que antes.
- Prueba: `central/pruebas/permisos-auditoria-21-dic.test.ts`. App: `pedirAcceso` en `app/src/lib/central/equipo.ts`.

### Panel por cliente, encargos del director y Trial al feed (17-dic, `202612220001…0003`)

- `20261222000100_metricas_por_cliente`: `metricas_por(…, por = 'cliente')`: `clave` = `cliente.id`, `nombre` =
  `cliente.nombre`, `red`/`tipo`/`publicada_en` null. Mismo alcance (`ve_de_persona`). La app lo pide solo con «Todos
  los clientes» (`GET /api/central/panel?cliente=todos`, superadmin y admin): `por_cliente` en la respuesta y la
  pestaña «Por cliente» de Inicio. Prueba: `central/pruebas/metricas-por-cliente.test.ts`.
- `20261222000200_encargos_del_director`: `encargo_leer` deja leer al director todos los encargos de su cliente
  (DECISIONES 3.3). Cambiar el estado sigue siendo solo de quien lo ejecuta. El MCP (`encargo`, `brutos`, `versiones`)
  usa el mismo alcance. Prueba: `central/pruebas/encargos-director.test.ts`.
- `20261222000300_trial_al_feed_cobra`: `calcular_pagos` con `trials_cuentan_pago = false` paga un trial con
  `al_feed_en` como feed: desde el mes de `al_feed_en`, lo ganado desde la última lectura con `leida_en <= al_feed_en`,
  y cuenta como publicación de ese mes (DECISIONES 3.9). Diseño:
  `docs/superpowers/specs/2026-12-17-trial-al-feed-cobra-design.md`. Prueba: `central/pruebas/trial-al-feed-pago.test.ts`.

## Rutas de la app `/api/central/*` (L13, auditoría 21-dic; sacado del código de `app/src/app/api/central/`)

Reglas comunes (`conSesionCentral`, `app/src/lib/central/ruta.ts`): petición local (A8); sin sesión de la app, 401
`sin_sesion`; en modo local (sin servidor), 404 `sin_central`; sin red con el central, 503 `sin_conexion`; sesión del
central caducada que no se renueva, 401 `sin_sesion`; otro error, 500 `error_interno` (queda en Logs → Errores). No piden
cliente activo salvo donde dice «cliente» (sin él, 409 `sin_cliente`). Errores del central: `42501` → 403
`sin_permiso`, `22023` → 400 `datos_invalidos`, `P0002` → 404 `no_encontrado`. «La RLS decide» = la app no filtra por
rol: lo que vuelve es lo que el central deja ver. Las rutas que cambian algo con cliente activo lo anotan en Logs.

| Método y ruta | Quién | Cuerpo o consulta | Respuesta | Errores propios |
|---|---|---|---|---|
| `GET /ajustes-globales` | cualquiera con sesión | — | `{ ajustes, puede_editar }` (`puede(rol, "ajustes_globales")`) | — |
| `PUT /ajustes-globales` | superadmin | campos de `ajuste_global` y `ubicacion_global_id` (C4, arriba) | `{ ajustes, puede_editar: true }` | 403 `sin_permiso`; 400 `datos_invalidos` (con `campo`) |
| `GET /avisos?zona=` | cliente; el rol elige los avisos | `zona` IANA (desconocida: UTC) | avisos de la campana (`leerAvisos`) | — |
| `GET /brutos-enlace` | cliente; la RLS decide | — | `{ brutos }` | — |
| `POST /brutos-enlace` | cliente; cualquiera con acceso (también usuario) | `{ url, titulo? }` (Drive o YouTube) | 201 `{ bruto }` | 400 `datos_invalidos` (`campo: "url"`) |
| `GET /clientes-admin` | superadmin y admin | — | `{ rol, clientes }` (tarjetas) | 403 `sin_permiso` |
| `POST /clientes-admin` | superadmin | `{ nombre, email_usuario?, email_director? }` | 201 cliente creado (y sus invitaciones) | 403 `sin_permiso`; 400 `datos_invalidos` |
| `GET /clientes` | cualquiera con sesión (sin cliente también) | — | `{ clientes, activo }` | — |
| `PUT /clientes` | quien tiene ese cliente | `{ cliente_id }` | `{ activo, rol }`; baja en segundo plano cuentas, estilos y marca | 400 `datos_invalidos` (`campo: "cliente_id"`); 403 `sin_acceso` |
| `GET /clippers` | cliente; la RLS decide (`resumen_clippers`) | — | tabla de Clippers (`ResumenClippers`) | — |
| `GET /clippers/:id` | cliente; la RLS decide | — | `{ clipper, cuentas }` | 404 `no_encontrado` si la lista no lo enseña |
| `POST /clippers/:id/quitar-check` | cliente; quien puede revisar (`quitar_check`) | — | `{ en_prueba: true }` | 403 `sin_permiso` |
| `POST /contrasena-nueva` | **sin sesión** (enlace del email); petición local | `{ access_token, refresh_token, contrasena }` | `{ cambiada: true }` | 404 `sin_central`; 429 `demasiadas_peticiones` (10 cada 10 min por equipo, `retry-after`); 400/401 de Auth |
| `GET /encargos` | cliente; la RLS decide | — | `{ encargos }` (tipo, para quién, estado, desde cuándo, motivo) | — |
| `GET /equipo[?cliente=todos]` | quien puede `invitar`; `todos`, superadmin y admin | — | `{ cliente_id, rol, yo, personas }` (con clientes y último acceso) | 403 `sin_permiso` |
| `GET /equipo/enlace-acceso[?cliente_id=]` | quien puede `invitar` | — | `{ codigo, enlace }` para «Pide acceso» | 403 `sin_permiso`; 409 `sin_cliente` |
| `POST /equipo/invitar` | quien puede dar ese rol (función `invitar`, arriba) | `{ email, rol, cliente_id?, modo? }` (`modo: "enlace"` sin SMTP) | `{ ok: true, email? }` o `{ ok: true, enlace }` (Edge Function `invitar`) | 403 `sin_permiso`; 400 `datos_invalidos` |
| `POST /equipo/quitar` | lo decide `quitar_de_cliente` | `{ persona_id, cliente_id? }` | `{ ok: true }` | 403 `sin_permiso` |
| `GET /formacion` | cliente; la RLS decide | — | lecciones del cliente y de todos, con `vista` (`DatosFormacion`) | — |
| `POST /formacion` | superadmin, admin, admin de clippers (`leccion_editar`) | `{ titulo, duracion?, video_url?, resumen?, pasos?, mapa?, para_todos? }` (`para_todos`, solo superadmin) | 201 `{ leccion }` | 403 `sin_permiso`; 400 `datos_invalidos` |
| `PATCH /formacion/:id` | los mismos | campos a cambiar | `{ leccion }` | 403; 404 `no_encontrado`; 400 |
| `DELETE /formacion/:id` | los mismos | — | `{ borrada: true }` (borrado lógico) | 403; 404 |
| `POST /formacion/:id/vista` | quien ve la lección | — | `{ vista: true }` (repetir no duplica) | 404 `no_encontrado` |
| `GET /formacion/onboarding` | cualquiera con sesión | — | `{ progreso, pasos, mostrar }` | — |
| `PUT /formacion/onboarding` | la propia persona | `{ plataforma?, hechos?, pospuesto? }` | `{ progreso }` | 400 `datos_invalidos` |
| `GET /hoy?zona=` | cliente; solo clipper | `zona` | vista «Hoy» (metas, mes, estado, últimos clips) | 403 `sin_permiso` a otros roles |
| `GET /metas?zona=` | cliente | `zona` | `{ mostrar: false }` a quien no es clipper (sin preguntar al central); al clipper, sus metas y si toca el aviso | — |
| `GET /metas/persona?persona_id=` | lo decide el central | — | meta propia de esa persona (`MetaPersona`) | 403; 400 |
| `POST /metas/persona` | superadmin, admin/director del cliente, admin de clippers con sus clippers | `{ persona_id, meta_clips_dia, meta_trials_dia }` (los dos null la quitan) | `{ ok: true }` | 403 `sin_permiso`; 400 `datos_invalidos` |
| `GET /migrar` | superadmin | — | vista previa de «Pasar mis datos de la v1» (no envía nada) | 403 |
| `POST /migrar` | superadmin | `{ marca_id? }` | `{ cliente_id, cuentas, publicaciones, metricas, … }`; repetirlo no duplica | 403; 400 |
| `GET /objetivos?zona=` | sesión con cliente (`conSesion("cuenta.listar")`) | `zona` | «Objetivos de hoy»: cuentas, metas, publicado hoy y versiones listas; sin red, lo último leído con `sin_conexion: true` | 404 `sin_central`; 409 `sin_cliente` |
| `GET /pagos?mes=AAAA-MM` | cliente; `metas_pagos_ver` | `mes` | pagos del mes (recalcula lo abierto) | 403 `sin_permiso`; 400 `datos_invalidos` (`campo: "mes"`) |
| `POST /pagos` | cliente; `metas_pagos_configurar` | `{ accion: "cerrar", mes }` o `{ accion: "pagado", id }` | `{ cerrado: mes }` o `{ pagado: id }` | 403; 400 `datos_invalidos` (`campo: "accion"`); `22023` del central → 400 |
| `GET /panel` | cliente; la RLS decide; `cliente=todos` solo superadmin y admin | `periodo=hoy\|ayer\|semana\|mes\|todo\|fechas` (`desde`, `hasta`), `trial=1`, `cliente=todos` | `{ rol, … }` Inicio por rol (`Panel & PortadaPanel`; `por_cliente` con `todos`) | 400 `datos_invalidos` (fechas) |
| `GET /perfil` | la propia persona | — | `{ nombre, email, carpeta_drive }` | — |
| `PATCH /perfil` | la propia persona | `{ nombre, carpeta_drive }` (el email no se cambia) | el perfil guardado | 400 `datos_invalidos` |
| `POST /perfil/contrasena` | la propia persona (email de su sesión, nunca del cuerpo) | — | `{ enviado: true }` | 429 `demasiadas_peticiones` (3 por hora); 502 `email_no_enviado` |
| `PUT /perfil/contrasena` | la propia persona | `{ actual, nueva }` | `{ cambiada: true }` | 400 `datos_invalidos`/`contrasena_actual_mal`; 429 `demasiadas_peticiones` |
| `GET /publicado` | cliente; la RLS decide (usuario: todo su cliente, solo lectura) | — | `{ rol, … }` contenido publicado | — |
| `GET /revision` | cliente; la RLS de `envio_revision` decide | — | permisos, cola del director, mis envíos, mis cuentas y mi carpeta de Drive | — |
| `POST /revision` | cliente; clipper | `{ cuenta_social_id, version_ids, enlace_drive?, tipo? }` | 201 `{ envio }` | 400 `datos_invalidos`; 403 |
| `POST /revision/:id` | cliente; superadmin, admin y director | `{ accion: "cambios" \| "aprobar" \| "check", comentario? }` | `{ ok: true, encargos? }` (`aprobar` crea un encargo `publicar` por versión) | 403; 400; 404 |
| `GET /servidor` | superadmin (en local, la dueña de la instalación) | — | estado del servidor (nunca el token) y `esquema` | 403 `sin_permiso` |
| `PUT /servidor` | superadmin | `{ token, ref }` | estado, `faltan`, `sobran`, `escritura_sin_comprobar`; guarda el token cifrado | 400 `datos_invalidos`/`servidor_sin_permiso` |
| `DELETE /servidor` | superadmin | — | estado sin token | 403 |
| `GET /servidor/vista-previa` | superadmin, con token | — | lo que haría «Preparar» (migraciones y funciones) | 403; 409 `servidor_sin_token` |
| `POST /servidor/preparar` | superadmin | `{ confirmar: true }` | `{ migraciones, funciones, url, lectura_horaria, activo, primera_cuenta_pendiente }` | 400 `confirmacion_requerida` |
| `POST /servidor/primera-cuenta` | superadmin (proyecto ya preparado) | `{ email, contrasena, nombre? }` | `{ activo, simulado }` | 409 `servidor_sin_preparar`; 400 `datos_invalidos` (`email`; contraseña < 10) |
| `GET /solicitudes` | quien puede `invitar` | — | `{ solicitudes, invitaciones }` (la RLS decide cuáles) | 403 |
| `POST /solicitudes` | **sin sesión** («Pide acceso»); petición local | `{ nombre, email, contrasena, codigo }` | 201 `{ estado: "pendiente" \| "activa" }` | 404 `sin_central`; 429 `demasiados_intentos` (5 cada 15 min); 400 `datos_invalidos` |
| `POST /solicitudes/:id/aprobar` | lo decide `aprobar_solicitud` | `{ rol, cliente_id? }` | `{ ok: true }` | 403; 400; 404 |
| `POST /solicitudes/:id/rechazar` | lo decide `rechazar_solicitud` | — | `{ ok: true }` | 403; 404 |
| `POST /solicitudes/:id/anular` | lo decide `anular_invitacion` | — | `{ ok: true }` | 403; 404 |
| `POST /unirme` | sesión local; o, sin cuenta local, el `access_token` de la invitación | `{ enlace, access_token? }` o `{ url, anon }` | `{ activo: true, url }`; deja `servidor-central.json` | 401 `sin_sesion`/`enlace_caducado`; 409 `ya_conectada`; 400 `enlace_invalido`/`datos_invalidos`; 502 `servidor_no_responde`; nunca acepta una clave de servicio |
