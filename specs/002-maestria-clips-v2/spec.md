# Especificación: Maestria Clips v2 (equipo, varios clientes, servidor central)

**Rama**: `main` · **Creada**: 2026-12-15 · **Estado**: Borrador para aprobar por el dueño

**Entrada**: `docs/plan-app-v2.html` (plan del 8-dic) y `docs/maqueta-v2.html` (pantallas por rol), cruzados con la v1
cerrada en main (`1f1c109`, `a5b7b93`). Lo que ya hace la v1 no se vuelve a construir: se adapta.

## Aclaraciones

### Sesión 2026-12-15 (respuestas del dueño)

- Q: ¿Qué servidor central? → A: El del plan: **Supabase**, proyecto nuevo «Maestria Clips». Lo crea y lo paga el dueño.
  Nadie crea el proyecto real sin su sí.
- Q: ¿Cómo pasa la SQLite local a varios clientes? → A: **Mixto.** Cada equipo conserva su SQLite con lo pesado
  (vídeos, brutos, clips, ediciones, versiones, chat). Lo compartido vive en Supabase.
- Q: ¿Cómo habla la app local con el central? → A: **Forma A.** La app lee y escribe lo compartido directamente en
  Supabase, con reglas por fila (RLS) que aplican los permisos de cada rol en el servidor. Las funciones de Supabase
  (Edge Functions + cron) hacen solo lo sensible: MCP remoto, métricas (pasada cada hora; B5: cada publicación según su edad), claves de Zernio cifradas y claves
  CLI/MCP.
- Q: ¿Dónde corre la API central y el MCP remoto? → A: El plan no fija un hospedaje; el dueño elige **funciones de Supabase**.
- Q: ¿Windows? → A: **Sí, adaptado para Mac y Windows**, en la última oleada. Se acepta que quede **sin probar** en un
  PC real.
- Q: ¿Content-Dashboard-2? → A: *Corrección del 16-dic: el dueño aclara que Content-Dashboard-2 es suyo; se puede adaptar su código (`motores/recortar` lo hace).* Antes ponía: **Solo inspiración, como Arko.** No tiene licencia (`"private": true`, sin LICENSE):
  todos los derechos reservados. No se copia código.
- Q: ¿Remotion? → A: **Fuera.** Todo el vídeo con HyperFrames (regla del 14-dic) y el 3D con Blender.
- Q: ¿Revisión con Drive? → A: **Como dice el plan («por ahora»)**: cada persona crea su carpeta de Drive y pega
  enlaces en la app. Sin OAuth de Google.
- Q: ¿Fijados estilo YouTube? → A: **Como el plan**: motor `fijado-youtube` = frame + título, con un bloc de hasta 100
  frases (maqueta `V.fijados`).
- Q: ¿Feed 6:1? → A: **Solo aviso, sin bloquear.** *Corrección: la v1 no lo tiene (FR-033 quedó fuera); se construye.*
- Q: ¿Cómo se construye? → A: **Oleadas con pruebas.** Primero la base común; después hasta 10 agentes en paralelo;
  cada fase cierra con su «Terminada cuando».
- Q: ¿Contra qué se prueba sin proyecto real? → A: **Supabase local en Docker** (Supabase CLI). Dependencia aprobada
  con este diseño.
- Q: ¿Cómo pasan los vídeos de un equipo a otro? → A: **Por enlaces de Drive o YouTube.** Quien aporta un bruto pega su
  enlace en el cliente; aparece en la lista de brutos del clipper, que lo descarga. El director ve las versiones en la
  carpeta de Drive del clipper. El central no guarda vídeo.
- Q: ¿Quién publica de verdad («Aprobar y publicar», cuentas compartidas, MCP remoto)? → A: **La app del clipper dueño
  de la cuenta, como encargo**: el central guarda el encargo y la app lo ejecuta cuando está abierta, con su archivo y
  su clave. La clave de Zernio del Vault **solo lee métricas**. Encargos aprobados (V2-FR-052).
- Q: ¿Qué vistas se pagan? → A: **Las vistas ganadas en el mes** (diferencia entre lecturas), aunque se publicara antes,
  con **la tarifa del mes**, que queda fijada al cerrarlo; un cambio vale desde el mes siguiente.
- Q: ¿Se comparten los estilos? → A: **Sí, publicados en el central.** Un estilo validado sube su carpeta (sin vídeos
  pesados) y cada app baja los de sus clientes según su rol.
- Q: ¿De quién es el Supabase? → A: **De cada agencia.** La agencia compra la app y la administra de 0 a 100: conecta su
  propio proyecto de Supabase (lo paga ella) y dentro lleva sus marcas, su equipo y los 6 roles. Una agencia = una
  instalación = su Supabase. El primero que lo prepara es su superadmin. No hay panel por encima de las agencias.
  *Sustituye a «lo crea y lo paga el dueño» de arriba: el dueño es el superadmin de su propia agencia.*
- Q: ¿Cómo se conecta la agencia a su Supabase? → A: **Desde Ajustes, con un token personal de Supabase limitado a su
  proyecto.** OAuth comprobado el 15-dic: exige *client secret* (no cabe en una app instalada) y alta como partner;
  queda para cuando Supabase lo permita a apps de escritorio. No se pide la contraseña de la base: el token basta.
- *Decisión del diseñador (no del dueño):* un «clip» de la meta diaria y del KPI «editados» es un clip con sus versiones
  generadas ese día; «subidos» es una publicación hecha ese día. Cada equipo manda ese evento al central.

## Qué cambia respecto a la v1

La v1 es una persona y una marca en un Mac. Esas dos suposiciones están grabadas en el código y la v2 las rompe a
propósito:

| Suposición de la v1 | Dónde está | Qué hace la v2 |
|---|---|---|
| Una sola marca | `app/src/lib/api.ts:107` (`marcaActual`), `app/src/lib/sesion.ts:138` | La marca activa sale del selector de cliente |
| Una sola persona; solo se crea la primera cuenta | `app/src/lib/sesion.ts:57`, `app/src/app/api/sesion/route.ts:50` | Login de Supabase; invitación y registro con aprobación |
| Sin rol de persona; claves siempre `super_admin` | `migraciones/0001_inicial.sql:12`, `app/src/lib/claves-cli.ts:29` | Rol por persona y cliente; claves con permisos |
| Solo este equipo (127.0.0.1); MCP solo stdio | `app/src/lib/api.ts:58`, `cli/mcp.ts:5` | Se mantiene para la app local; se añade MCP remoto en una función |
| Solo Instagram | `app/src/lib/cuentas.ts:25`, `app/src/lib/publicaciones.ts:322` | IG, TikTok, YouTube y Facebook por Zernio |
| Ajustes por marca (`umbral_pegando`, metas) | `migraciones/0004`, `migraciones/0017` | Ajustes globales del superadmin; las metas mensuales por marca se conservan |
| Cifrado con el llavero de macOS | `app/src/lib/cifrado.ts:68` | Almacén del sistema en Windows (última oleada) |
| Unicidad por marca sin persona (`conexion`, `cuenta_social`) | `migraciones/0001_inicial.sql:341` | Las conexiones son de la persona (cada clipper, su Zernio) |
| Un chat de edición a la vez por marca | `app/src/lib/chat-edicion.ts:3` | Uno a la vez por equipo (cada Mac tiene su cola) |

La base ya está preparada: ULID, `marca_id`, `persona_id` y borrado lógico en todas las tablas de negocio (FR-040 de la
v1).

## Escenarios de usuario y pruebas *(obligatorio)*

Roles (plan §5): Fernando = superadmin · Luis = administrador · Navarro = director de la cuenta de Hugo · Hugo = usuario
· clippers de Hugo = clipper · quien lleva a los clippers = admin de clippers. Clippers y directores pueden tener varios
clientes.

### Historia 1 · Pasada v2 de punta a punta (Prioridad: P1)

Hugo sube un bruto. Un clipper saca 5 versiones, las publica como Trial Reels en 2 de sus cuentas y el superadmin ve
sus métricas en el panel. Es el «v1 terminada» del plan §3, ahora con dos personas, dos equipos y el central.

**Prueba independiente**: con Supabase (local o el proyecto real) y dos usuarios en dos perfiles distintos, recorrer el
flujo y ver en el panel del superadmin las publicaciones del clipper con métricas.

1. **Dado** un clipper con 2 cuentas asignadas, **cuando** publica 5 versiones como Trial Reels, **entonces** cada
   publicación aparece en el central con su cliente, su cuenta y su clipper.
2. **Dado** que han pasado 60 minutos y **todos los equipos están apagados**, **cuando** corre la lectura horaria,
   **entonces** el panel del superadmin muestra vistas, likes y comentarios nuevos.
3. **Dado** cualquier acción, **cuando** termina o falla, **entonces** queda en Logs o Errores con persona, rol y origen.

### Historia 2 · Roles, equipo y clientes (Prioridad: P2)

El superadmin crea clientes y personas. Cada persona entra con email y contraseña y solo ve y toca lo que su rol le
deja (tabla del plan §5), también si llama al servidor sin pasar por la app.

1. **Dado** un usuario de cada uno de los 6 roles, **cuando** entra, **entonces** ve el menú de su rol (`MENU` de la
   maqueta) y nada más.
2. **Dado** un clipper, **cuando** pide al servidor datos de otro cliente o de otro clipper, **entonces** el servidor
   no devuelve nada (RLS).
3. **Dado** alguien que pulsa «Pide acceso», **cuando** un administrador lo aprueba con un rol, **entonces** puede
   entrar; antes, no.
4. **Dado** un admin, **cuando** invita, **entonces** solo puede dar roles hasta director; un director o un admin de
   clippers, solo clipper.

### Historia 3 · Clippers, multicuentas y revisión (Prioridad: P3)

Un clipper lleva varias cuentas de varias redes. Mientras está «en prueba», lo que hace pasa por la Revisión del
director, que lo abre desde la carpeta de Drive del clipper.

1. **Dado** un clipper en prueba, **cuando** envía 5 versiones a revisión con el enlace de Drive, **entonces** aparecen
   en Revisión con «Ver en Drive», «Pedir cambios», «Aprobar y publicar» y «Dar el check».
2. **Dado** que el director pide cambios con un comentario, **cuando** el clipper entra, **entonces** ve el comentario.
3. **Dado** que el director da el check, **cuando** el clipper publica después, **entonces** publica sin revisión.
4. **Dado** un mismo vídeo en una cuenta, **cuando** se intenta repetir antes de 4 días, **entonces** se impide (regla
   de la v1, ahora con datos de todos los equipos).
5. **Dado** más de 6 Trial Reels por cada reel de feed en una cuenta, **cuando** se publica, **entonces** sale un
   aviso y no se bloquea.

### Historia 4 · Metas, pagos y panel (Prioridad: P4)

1. **Dado** un clipper bajo la meta diaria (5 clips y 10 Trial Reels), **cuando** entra, **entonces** ve el aviso
   emergente con lo que le falta.
2. **Dado** un mes con vistas de feed y de Trial Reels, **cuando** se abre Pagos, **entonces** cada clipper ve sus
   vistas × la tarifa del admin, y el total cuadra con las métricas de Zernio guardadas.
3. **Dado** Hugo (usuario), **cuando** entra, **entonces** ve todo lo publicado de su marca y no puede editar ni
   publicar.

### Historia 5 · Claude por CLI y MCP con claves (Prioridad: P5)

1. **Dado** una clave de solo lectura, **cuando** Claude Code pide las métricas de Hugo por MCP remoto, **entonces**
   las recibe; **cuando** intenta publicar, **entonces** recibe «no tienes permiso».
2. **Dado** una clave revocada o caducada, **cuando** se usa, **entonces** no entra.
3. **Dado** cualquier uso de una clave, **entonces** queda en Logs con el nombre de la clave.

### Historia 6 · Motores, estilos, fijados y formación (Prioridad: P6)

1. **Dado** el mismo bruto, **cuando** se pide en 5 estilos, **entonces** salen 5 estilos × 5 versiones, y un estilo
   roto a propósito no aparece en el menú.
2. **Dado** un frame y un bloc de 3 frases, **cuando** se generan fijados, **entonces** salen 3 imágenes frame + título.
3. **Dado** un clipper nuevo, **cuando** abre Formación, **entonces** ve las lecciones con vídeo (enlace de Bunny),
   resumen, paso a paso y mapa, y puede marcarlas como vistas.

## Requisitos *(obligatorio)*

Numeración propia de la v2 (`V2-FR-…`). Cuando un requisito amplía uno de la v1, lo dice.

**Servidor central y datos**
- **V2-FR-001**: Lo compartido DEBE vivir en Supabase (Postgres): personas, clientes (marcas), membresías con rol,
  cuentas sociales y su asignación, publicaciones, métricas, ganadores, metas, pagos, ajustes globales, revisiones,
  lecciones, claves CLI/MCP, actividad y errores; también los **enlaces de brutos** por cliente, los **encargos**, los
  **eventos de clip** (para metas y KPIs) y los **estilos publicados** (carpetas pequeñas en Supabase Storage).
- **V2-FR-002**: Lo pesado DEBE quedarse en la SQLite y la carpeta `datos/` de cada equipo: brutos, clips, ediciones,
  versiones, chat, carruseles y sus archivos. Las versiones publicadas se referencian en el central por su ULID y su
  huella dHash, no por el archivo.
- **V2-FR-003**: Los identificadores DEBEN ser los mismos ULID en local y en el central. `marca_id` de la v1 = `cliente`
  de la v2.
- **V2-FR-004**: Los permisos de la tabla del plan §5 DEBEN comprobarse en el servidor con RLS, no solo en la interfaz.
- **V2-FR-005**: Una instalación v1 con datos DEBE pasar a v2 sin perderlos: su marca se sube como cliente y su persona
  como superadmin.
- **V2-FR-006**: Sin internet, la app DEBE seguir abriendo y editando lo local (FR-045 de la v1); lo que pide el central
  avisa y se reintenta.

**Entrada, roles y equipo**
- **V2-FR-010**: Entrada con email y contraseña contra Supabase Auth. Sustituye la cuenta local y la clave de
  recuperación de la v1 (FR-002); la contraseña se recupera por email.
- **V2-FR-011**: Seis roles: superadmin, administrador, director, admin de clippers, clipper y usuario, con los permisos
  del plan §5. El rol va por persona y cliente; el superadmin lo es de todo.
- **V2-FR-012**: Invitación por email y «Pide acceso» con aprobación. Quién invita a quién, según el plan §5.
- **V2-FR-013**: Selector de cliente en la barra lateral para superadmin, admin, director y clipper; «Todos los
  clientes» solo para superadmin y admin (maqueta `pintar()`).
- **V2-FR-014**: Pantallas Clientes y Equipo y roles, como en la maqueta.

**Cuentas, clippers y publicación**
- **V2-FR-020**: Cuentas de Instagram, TikTok, YouTube y Facebook, conectadas por la cuenta de Zernio de cada clipper.
  Amplía FR-028 de la v1.
- **V2-FR-021**: Cada cuenta se asigna a un clipper y a un cliente; puede compartirse con el equipo.
- **V2-FR-022**: Ubicación por cuenta o la misma para todas; lo elige el admin (Ajustes globales).
- **V2-FR-023**: La clave de Zernio de cada clipper DEBE guardarse cifrada en el central (Supabase Vault) para leer
  métricas con los equipos apagados. Nunca en claro fuera de las funciones.
- **V2-FR-024**: Pantalla Clippers: lista con cliente, cuentas, clips, Trial Reels, vistas y estado «en prueba» o «con
  check».
- **V2-FR-025**: Descripciones automáticas por plataforma (amplía FR-024 de la v1).
- **V2-FR-026**: Reglas de la v1 (4 días, 10 al día, 30-45 min, FR-031) calculadas con las publicaciones de **todos**
  los equipos para esa cuenta.
- **V2-FR-027**: Aviso, sin bloquear, cuando una cuenta pasa de 6 Trial Reels por cada reel de feed (FR-033 de la v1,
  que quedó fuera).
- **V2-FR-028**: Trial Reels: pestañas «Trials activos» y «Ganadores», «Al feed» (lo decide una persona) y «Resubir»
  un ganador en otra cuenta (maqueta `V.trials`).

**Revisión**
- **V2-FR-029**: Brutos compartidos: cualquiera con acceso al cliente (también el usuario) pega un enlace de Drive o
  YouTube; el clipper lo ve en su lista y lo descarga a su equipo (motor `descargar` de la v1).
- **V2-FR-030**: Un clipper nuevo está «en prueba». Sus envíos van a Revisión con el enlace de su carpeta de Drive
  (perfil) y el del envío.
- **V2-FR-031**: El director (o admin, o superadmin) puede pedir cambios con comentario, aprobar y publicar, o dar el
  check. Con el check, el clipper publica sin revisión.

**Métricas, metas y pagos**
- **V2-FR-040**: Métricas de todas las cuentas desde el central (cron de Supabase, una pasada cada hora), aunque los
  equipos estén apagados. Sustituye la lectura «con la app abierta» de la v1 (FR-029) para el panel común. B5 (21-dic):
  cada pasada solo lee las publicaciones a las que les toca **según la edad de la publicación** (cada 1 h hasta 6 h, 3 h
  hasta 24 h, 12 h hasta 72 h y 24 h después, ×2 por cada lectura sin cambios hasta ×8), con una lectura asegurada a las
  23 h y otra en las 2 últimas horas del mes UTC; nunca deja de leer una publicación viva. Ver
  `docs/superpowers/specs/2026-12-21-b5-cadencia-metricas-design.md`.
- **V2-FR-041**: Inicio por rol con los KPIs de la maqueta: subidos, editados, «pegando», vistas, likes, comentarios,
  compartidos y cuentas activas; filtros Resumen, Por plataforma, Por clipper, Por cuenta y Objetivos.
- **V2-FR-042**: Metas diarias globales (5 clips y 10 Trial Reels) con aviso emergente al entrar el clipper. Las metas
  mensuales por marca de la v1 se conservan.
- **V2-FR-043**: Pagos por clipper y mes: vistas **ganadas en el mes** por sus publicaciones (diferencia entre la última
  lectura del mes y la última del mes anterior; feed + Trial Reels si el ajuste lo dice) × tarifa por 1.000 vistas
  **del mes**, que queda fijada al cerrarlo. Estado «Pendiente» o «Pagado», que marca una persona. La app no mueve
  dinero.
- **V2-FR-044**: Ajustes globales del superadmin: tarifa, umbral «pegando», metas diarias, ubicación por cuenta o
  global, y si las vistas de Trial Reels cuentan para el pago.

**Claude por CLI y MCP**
- **V2-FR-050**: Pantalla «Claude CLI y MCP», solo superadmin: crear clave con nombre, persona, permisos (leer métricas,
  leer clippers, crear versiones, publicar, gestionar cuentas, ver logs) y caducidad (30, 90 días o nunca). Se enseña
  una vez; se guarda su hash; se puede revocar.
- **V2-FR-051**: MCP remoto por HTTP en una función de Supabase (`/functions/v1/mcp`), con
  `Authorization: Bearer mc_live_…`. Cada herramienta actúa como la persona de la clave y nunca con más permisos que su
  rol. Lo que cambia algo enseña vista previa y solo se ejecuta con `confirmar: true`. Con límite de peticiones.
- **V2-FR-052**: Lo que necesita un equipo (crear versiones, publicar un archivo) se pide como **encargo** en el
  central y lo ejecuta la app del clipper dueño de la cuenta o del archivo cuando está abierta. Lo usan «Aprobar y
  publicar» del director, las cuentas compartidas y el MCP remoto. El encargo muestra su estado (pendiente, en curso,
  hecho, fallido) y respeta las reglas de publicación y la confirmación. *Aprobado por el dueño el 15-dic.*
- **V2-FR-053**: `mclips login --clave` y las mismas acciones contra el central. El MCP local (stdio) de la v1 se
  conserva.

**Motores, estilos y contenido**
- **V2-FR-060**: Estilos en carpetas y subcarpetas (Viral, Motion, Talking head, Clientes/…), cada uno con su motor,
  y «Añadir nuevo estilo» que solo lo enseña si pasa el validador (amplía FR-020 de la v1 y el estilo desde enlace).
  Un estilo validado se **publica en el central** como global (superadmin), del admin o de un cliente (director), y cada
  app baja los que le tocan por cliente y rol.
- **V2-FR-061**: Las 5 versiones DEBEN cambiar también el gancho y el orden de la información (FR-021 de la v1, que
  quedó fuera), con el método de MaesTrials.
- **V2-FR-062**: Fuentes de bruto: archivo, YouTube y **enlace compartido de Google Drive**.
- **V2-FR-063**: Motor `fijado-youtube`: frame (foto subida o fotograma de un vídeo) + título de un bloc de hasta 100
  frases, con el aspecto de tarjeta de YouTube de la maqueta. Renderizado con HyperFrames. Publicar por Zernio.
- **V2-FR-064**: Carruseles por cliente (F7 de la v1, sin cambios de motor).
- **V2-FR-065**: Sin Remotion. Todo el vídeo con HyperFrames; el 3D con Blender (motor `objeto3d`).

**Formación y onboarding**
- **V2-FR-070**: Formación: lecciones con vídeo (enlace de Bunny que se pega), resumen, paso a paso y mapa; «Marcar
  como vista»; «Nueva lección» para superadmin, admin y admin de clippers.
- **V2-FR-071**: Onboarding de 6 pasos (maqueta `onboarding()`), con pestañas Mac y Windows: ffmpeg y Python, Claude,
  Codex, Zernio, carpeta de Drive y cuentas sociales. Cada paso trae su prompt para copiar.

**Servidor de la agencia (Ajustes → Servidor central)**
- **V2-FR-090**: Solo el superadmin. Asistente guiado: enlace para crear un token personal de Supabase **limitado a un
  proyecto** (`sbp_fc…`) con estos permisos y ninguno más: Database (lectura y escritura), Migrations (lectura y
  escritura), Edge Functions (lectura y escritura), Edge function secrets (lectura y escritura), API keys y API key
  secrets (solo lectura). Se pega el token y la referencia del proyecto.
- **V2-FR-091**: Antes de cambiar nada, la app comprueba con la API de gestión que el token ve ese proyecto y tiene esos
  permisos, y dice cuál falta o sobra.
- **V2-FR-092**: «Preparar mi Supabase» enseña una vista previa (tablas, políticas, funciones, cron, secretos) y, solo
  con confirmación, aplica las migraciones del central (`POST /v1/projects/{ref}/database/query`), publica las funciones
  (`POST /v1/projects/{ref}/functions/deploy`) y guarda sus secretos. Lleva la versión del esquema en el propio
  proyecto; aplicarlo dos veces no rompe nada.
- **V2-FR-093**: La app guarda para el día a día solo la URL y la clave pública (`anon`). El token va cifrado en el
  almacén del sistema, solo para «Actualizar mi Supabase», y se puede borrar. Las claves de servicio nunca salen de
  las funciones.
- **V2-FR-094**: Tras preparar, la primera persona crea su cuenta y queda como superadmin de la agencia; las
  invitaciones llevan la URL del servidor, así que el resto del equipo no configura nada.
- **V2-FR-095**: Si la versión de la app pide un esquema más nuevo, Ajustes muestra «Actualizar mi Supabase» con su
  vista previa.

**Sistema**
- **V2-FR-080**: Logs y Errores en el central con persona, rol, cliente y origen (app, CLI, MCP con nombre de clave,
  sistema). Superadmin ve todo; admin, sus clientes.
- **V2-FR-081**: La interfaz sigue `docs/maqueta-v2.html` (mismo estilo que la v1: azul `#2b59d1`, cristal, claro y
  oscuro).
- **V2-FR-082**: Windows 10/11: instalador, almacén de claves del sistema y motores. Se construye en la última oleada;
  puede quedar sin probar en un PC real (decisión del dueño).

### Entidades clave (central)

- **Persona**: usuario de Supabase Auth + perfil (nombre, carpeta de Drive, estado «pendiente/activa»).
- **Cliente**: la marca de la v1 (nombre, logo, tono, oferta, idioma, ubicación por defecto).
- **Membresía**: persona × cliente × rol; para clippers, su admin de clippers y el estado «en prueba/con check».
- **Cuenta social**: red, usuario, cliente, clipper asignado, compartida sí/no, ubicación.
- **Conexión de Zernio**: de la persona; clave en Vault.
- **Publicación**: ULID de la versión local, huella, cuenta, clipper, tipo (Trial/feed), estado, fecha.
- **Métrica, Ganador**: como en la v1, en el central.
- **Envío a revisión**: clipper, cuenta, versiones, enlace de Drive, estado, comentario.
- **Meta diaria, Ajuste global, Pago mensual, Lección y lección vista, Clave CLI/MCP, Encargo, Actividad, Error**.

## Criterios de éxito *(obligatorio)*

- **V2-SC-001**: La historia 1 pasa con dos personas en dos perfiles de macOS y métricas leídas con los equipos
  apagados.
- **V2-SC-002**: Una batería de pruebas entra con los 6 roles en Supabase local y comprueba toda la tabla del plan §5,
  por la interfaz y llamando al servidor sin la app.
- **V2-SC-003**: Un clipper publica, el director lo revisa desde Drive y lo aprueba, sale el aviso de meta y el pago
  cuadra con las métricas guardadas.
- **V2-SC-004**: Desde Claude Code, una clave de solo lectura ve las métricas de Hugo; publicar da «sin permiso»; una
  clave revocada no entra.
- **V2-SC-005**: El mismo bruto sale en 5 estilos × 5 versiones y un estilo roto no aparece.
- **V2-SC-006**: Se publican 1 carrusel y 3 fijados desde la app (cuenta de prueba, con el sí del dueño).
- **V2-SC-007**: Hugo (usuario) entra y ve todo sin poder editar nada.
- **V2-SC-008**: Una instalación v1 con datos reales (copia, nunca la del 4317) pasa a v2 sin perder nada.
- **V2-SC-009**: Las suites de la v1 siguen en verde en cada oleada.

## Fuera de la v2

- Remotion. Autopilot (publicar solo): «luego vemos»; publica siempre una persona.
- ~~Copiar código de Content-Dashboard-2 (solo inspiración).~~ Corregido el 16-dic: es del dueño y se puede adaptar.
- Subida automática a Google Drive con OAuth (se pegan enlaces «por ahora»).
- Pagar de verdad (la app calcula y marca; no mueve dinero).
- Voz clonada y avatar (FR-017 de la v1): el plan v2 no los incluye.
- Probar Windows en un PC real (se construye; prueba pendiente).

## Suposiciones y dudas

- **[sin comprobar]** Los 8 estilos medidos del plan (`CONTENIDO/Edición top/estilos-de-edicion/`, Adilet-gringo,
  Edición Claude v2) no están en `~/CONTENIDO`; hay que localizarlos antes de la fase de estilos.
- **[sin comprobar]** Origen en GitHub de `(repositorio privado)/crear-videos-pro`, `trial-reels-autopilot` (la copia local
  es MIT) y `VENTAS/app`: solo vistos como copias en `referencias/`.
- **[sin comprobar]** Si Zernio pasa un Trial Reel al feed por API. Si no, «Al feed» explica cómo hacerlo en
  Instagram y lo marca a mano (como la v1).
- **[sin comprobar]** Si Instagram deja fijar publicaciones por API. Si no, el fijado se publica y se fija a mano.
- **[sin comprobar]** Si el endpoint de consultas SQL de la API de gestión (marcado beta) acepta migraciones largas en
  una sola llamada; si no, se trocean por sentencias.
- **[sin comprobar]** Límites del plan gratuito de Supabase (funciones, cron, Vault) para la carga real.
- El correo de invitaciones y recuperación necesita un SMTP en el proyecto real (en local, el buzón de pruebas del CLI).
