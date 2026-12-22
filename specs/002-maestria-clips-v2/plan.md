# Plan de implementación: Maestria Clips v2

**Carpeta**: `specs/002-maestria-clips-v2` · **Fecha**: 2026-12-15 · **Especificación**: [spec.md](spec.md)
**Fuentes**: `docs/plan-app-v2.html` (8-dic), `docs/maqueta-v2.html`, v1 en main (`a5b7b93`).

## Resumen

La v2 pone encima de la v1 la capa de equipo: 6 roles, varios clientes, clippers con multicuentas, revisión, metas,
pagos, formación, fijados y claves CLI/MCP remotas. Se monta con la **forma B del plan** (app local + Supabase) y la
**forma A de conexión** (la app habla con Supabase con RLS; funciones solo para lo sensible). La parte de crear vídeo
ya está hecha en la v1 y solo se adapta.

## Contexto técnico

| Tema | Valor |
|---|---|
| Lenguajes | TypeScript (app, CLI, funciones de Supabase en Deno), SQL (Postgres), Python 3 (motores) |
| Dependencias nuevas | `@supabase/supabase-js` (app y CLI) y Supabase CLI (desarrollo, con Docker Desktop, ya instalado). Ninguna otra sin el sí del dueño |
| Almacenamiento | Central: Supabase (Postgres + Auth + Vault + cron + Storage solo para carpetas de estilos). Local: SQLite `datos/maestria.db` de la v1. El vídeo nunca pasa por el central: va por Drive o YouTube |
| Pruebas | Vitest (app, CLI), pytest (motores), pruebas de RLS por rol contra Supabase local, Playwright sin ventana (puertos 4460-4499, `MCLIPS_SIMULAR=1`) |
| Sistemas | macOS; Windows 10/11 en la última oleada, sin prueba real |
| Escala | Varios clientes, decenas de personas, cientos de cuentas, miles de publicaciones |
| Restricciones | Nada con coste o efecto sin el sí del dueño; no tocar 4317, 4396, `datos/` ni el llavero; vídeo solo con HyperFrames |

## Control de la constitución

Mismas reglas que la v1: nada se da por hecho sin prueba, nada se inventa (`[sin comprobar]`), claves nunca en código,
nada publica en cuentas reales sin permiso. **Resultado: sin violaciones.** Las dos rupturas de la v1 («una marca»,
«todo local») son decisiones del dueño del 15-dic, no violaciones.

## Estructura (lo nuevo)

```text
Maestria Content/
├── central/                    # NUEVO: proyecto de Supabase (supabase init)
│   ├── supabase/migrations/    # NNNN_nombre.sql del central, con RLS
│   ├── supabase/functions/     # mcp/, metricas-hora/, invitar/ (desvío: zernio-clave/ y claves/ no existen, abajo)
│   ├── supabase/seed.sql       # 6 personas de prueba, 2 clientes (solo local)
│   └── pruebas/                # RLS por rol (vitest + supabase-js contra local)
├── app/src/lib/central/        # NUEVO: cliente de Supabase, sesión, sincronización de publicaciones
├── app/src/app/{clientes,equipo,clippers,revision,trials,pagos,formacion,fijados,publicado,brutos}/   # NUEVAS pantallas
├── motores/fijado_youtube/     # NUEVO motor (HyperFrames)
├── windows/                    # NUEVO (última oleada): instalar.ps1, lanzar.ps1
└── specs/002-maestria-clips-v2/
```

**Desvío del árbol (auditoría 21-dic, L16).** No hay Edge Functions `zernio-clave/` ni `claves/` ni pantalla
`app/src/app/claves/`: la clave de Zernio se guarda con la función SQL `guardar_clave_zernio` (Vault) desde Ajustes →
Conexiones (`api/conexiones/[servicio]`), y las claves MCP con `crear_clave_mcp`/`revocar_clave_mcp` desde la pantalla
«Claude CLI y MCP» (`/sistema`, `componentes/GSistema.tsx`, `api/claves-cli`). Ver `contracts/central.md`. Además
salieron `publicado/` (contenido publicado del usuario) y `brutos/` («Mis brutos» del usuario); el motor es
`fijado_youtube` (los motores de Python usan «_»).

## Cruce: maqueta y plan v2 frente a la v1

Estado: **hecho** (se usa tal cual) · **se adapta** · **nuevo** · **dudoso**.

### Pantallas

| Pantalla | Estado | Prueba | Fase v2 |
|---|---|---|---|
| Entrar / Pide acceso | se adapta | `app/src/lib/sesion.ts:57`; `api/sesion/route.ts:50` (solo primera cuenta) | F1, F2 |
| Inicio con KPIs y metas | se adapta | `componentes/Inicio.tsx:261`; metas b09921e | F5 |
| Clientes | nuevo | `lib/api.ts:107` (una marca) | F2 |
| Equipo y roles | nuevo | `migraciones/0001_inicial.sql:12` (persona sin rol) | F2 |
| Clippers | nuevo | sin código | F3 |
| Cuentas | se adapta | `lib/cuentas.ts:25` (solo IG); esquema con IG/TT/YT/FB en `0001:77` | F3 |
| Editar (botones + chat) | hecho | `lib/chat-edicion.ts:1`; `0012_edicion_chat.sql` | — (F7 añade gancho) |
| Estilos | se adapta | `lib/estilo-enlace.ts:1`; 620fc2c (sin carpetas) | F7 |
| Carruseles | hecho | `0016_carruseles.sql`; 219cb03 | F1 (por cliente) |
| Fijados YouTube | nuevo | `lib/posteres.ts:1` solo miniaturas | F8 |
| Revisión | nuevo | sin código | F4 |
| Trial Reels | se adapta | reglas `lib/publicaciones.ts:293`; resubir `componentes/CMetricas.tsx:27`; graduación `integraciones/zernio/cliente.ts:216` | F4 |
| Contenido publicado | se adapta | `lib/lector-horario.ts:1`; P80/dHash `lib/metricas.ts:174` | F5 |
| Pagos | nuevo | sin código | F5 |
| Formación | nuevo | sin código | F9 |
| Logs / Errores | hecho (local) | `0001_inicial.sql:297`, `:218`; `componentes/Logs.tsx` | F1 (al central) |
| Claude CLI y MCP | se adapta | `lib/claves-cli.ts:22-40` (sin permisos ni caducidad); `cli/mcp.ts:5` (stdio) | F6 |
| Ajustes | se adapta | `0004_umbral_pegando.sql`, `0017`; tema `lib/tema.ts:1` | F5 |
| Onboarding | se adapta | `componentes/Onboarding.tsx`; `mac/instalar.sh` | F9, F10 |

### Fases del plan del 8-dic

| Fase del 8-dic | Estado | Prueba | Dónde queda |
|---|---|---|---|
| 0 Preparar | dueño | — | F0 |
| 1 Pasada de punta a punta | hecho en Mac (Trial Reel pendiente: la cuenta pide 200+ seguidores) | R3-11, c127ed0, `docs/INFORME-R3-11.md` | F11 la repite con equipo |
| 2 Roles y clientes | nuevo | — | F1 + F2 |
| 3 Clippers, revisión, metas, pagos | nuevo; reglas de 4 días hechas | `lib/publicaciones.ts:293` | F3, F4, F5 |
| 4 Claude CLI y MCP | se adapta | bd92e34; `cli/src/herramientas.ts` | F6 |
| 5 Motores y estilos | se adapta; Remotion fuera | `motores/comun/esquemas/`; 620fc2c | F7 |
| 6 Claude dentro + onboarding | chat hecho; onboarding Mac hecho | 0ba540e; `mac/instalar.sh` | F9, F10 |
| 7 Recortar largo | hecho | `motores/recortar/ejecutar.py:1`, `reencuadre.py` (YuNet) | F7 (fuente Drive) |
| 8 Carruseles y fijados | carruseles hecho; fijados nuevo | 219cb03 | F8 |
| 9 Formación y panel | nuevo / se adapta | — | F5, F9 |
| Remotion | dudoso → fuera | regla del 14-dic (CLAUDE.md) | — |
| Content-Dashboard-2 | se puede adaptar (es del dueño, aclarado el 16-dic) | sin LICENSE en la copia de `referencias/`, pero el autor es el dueño | `motores/recortar` |

## Fases renumeradas (cada una termina solo si pasa su prueba)

Cada fase cierra con las suites de la v1 en verde (`app`: vitest, tsc, eslint; `cli`: `npm test`; motores: pytest) y
las suyas propias. Ninguna gasta créditos ni publica sin el sí del dueño en esa sesión.

### Oleada 0 · dueño y preparación (sin código de producto)

| Fase | Contenido | Terminada cuando |
|---|---|---|
| **F0 · Preparar** | Dueño: un proyecto de Supabase **de prueba** suyo, para ensayar «Preparar mi Supabase» en F11 como lo haría una agencia (no bloquea: se construye contra el local), un vídeo largo de Hugo, 2 cuentas de prueba de un clipper en su Zernio (una con 200+ seguidores para Trial Reels), carpetas de Drive, enlaces de Bunny, localizar los 8 estilos medidos. Equipo: instalar Supabase CLI y `supabase init` en `central/` | `supabase start` levanta el central local en este Mac; la lista del dueño queda anotada con lo que falta |

### Oleada 1 · base común (2 agentes, en serie con la oleada 2)

| Fase | Contenido | Terminada cuando |
|---|---|---|
| **F1 · Central y entrada** | Migraciones del central (todas las entidades de la spec), RLS por rol con la tabla del plan §5, Supabase Auth, semilla con 6 personas y 2 clientes; en la app, `lib/central/` (cliente, sesión, marca activa desde el selector en vez de `marcaActual`), sustituir la cuenta local por la de Supabase, actividad y errores al central, publicaciones y eventos de clip al central, **cola de encargos** (tabla + trabajador en
la app local que ejecuta los de su persona cuando está abierta), paso de una instalación v1 (V2-FR-005). Contratos de la oleada 2 en `specs/002-maestria-clips-v2/contracts/` | Pruebas de RLS: cada uno de los 6 roles entra en el local y la tabla §5 se cumple llamando al servidor sin la app; la app entra con Supabase; un encargo de prueba creado en el central lo ejecuta la app de su persona y no la de otra; una copia de datos v1 pasa a v2 sin pérdidas; suites de la v1 en verde |

Reparto: **agente A** = central (SQL, RLS, Auth, semilla, pruebas de RLS, contratos). **Agente B** = app (`lib/central/`,
entrada, selector de cliente, migración v1→v2). B empieza cuando A publica el esquema; se unen al final de F1.

### Oleada 2 · en paralelo (hasta 10 agentes; cada uno con su worktree y sus carpetas)

| Fase | Agentes | Contenido | Terminada cuando |
|---|---|---|---|
| **F1c · Robustez de la bandeja y los encargos** | (lo suma el agente de F2) | (1) Una fila que el central rechaza siempre deja de reintentarse tras 10 intentos y pasa a Errores (`central.bandeja`) con su motivo; (2) un encargo hecho cuyo resultado el central no aceptó se reintenta al volver la red hasta quedar `hecho`/`fallido` en el central | Pruebas: fila rechazada 10 veces → sale de la bandeja y aparece en Errores; encargo hecho con el central caído → al volver, el central lo ve `hecho` y no se ejecuta dos veces |
| **F2 · Roles, equipo y clientes** | 1 | Pantallas Clientes y Equipo y roles, invitar, «Pide acceso» y aprobar, menú por rol (`MENU` de la maqueta), selector de cliente | Una prueba de Playwright entra con cada rol y ve solo su menú; invitar y aprobar funcionan contra el local (buzón de pruebas) |
| **F3 · Cuentas y clippers** | 2 | (a) Cuentas IG/TT/YT/FB por el Zernio de cada clipper; en modo central las cuentas se crean y asignan en el central y **bajan** a la SQLite de cada equipo con el mismo id (hoy solo `migrarV1` las sube: sin esto, la publicación da 23503), asignar, compartir, ubicación por cuenta o global, clave de Zernio a Vault; (b) pantalla Clippers y estados «en prueba/con check» | Un clipper de prueba tiene 2 cuentas de redes distintas asignadas; la clave de Zernio no aparece en claro fuera de la función (prueba) |
| **F4 · Revisión y Trial Reels** | 2 | (a) Brutos compartidos por enlace (V2-FR-029); Revisión del director con Drive, pedir cambios, aprobar y publicar (como encargo al clipper), dar el check; (b) Trial Reels: activos, ganadores, al feed, resubir, reglas con datos de todos los equipos, aviso 6:1, descripciones por plataforma | Un clipper en prueba envía, el director pide cambios y luego aprueba (simulado); el check deja publicar sin revisión; reglas y aviso 6:1 con pruebas |
| **F5 · Métricas, panel, metas y pagos** | 2 | (a) Función `metricas-hora` con cron y la clave de Vault, Inicio por rol con KPIs y filtros, contenido publicado para el usuario; (b) metas diarias con aviso, pagos por clipper y mes (vistas ganadas en el mes, tarifa fijada al cerrar), ajustes globales | Con respuestas grabadas de Zernio, el cron escribe métricas sin ninguna app abierta; el pago de un mes cuadra con las diferencias de lecturas guardadas, y cambiar la tarifa no altera un mes cerrado; Hugo ve todo sin poder editar |
| **F6 · Claves y MCP remoto** | 1 | Pantalla de claves (permisos, caducidad, hash, revocar), función `mcp` con vista previa + `confirmar`, límite, «crear versiones» y «publicar» como encargos (V2-FR-052, cola de F1), `mclips login --clave` | Desde Claude Code contra el local: clave de solo lectura ve métricas de Hugo, publicar dice «sin permiso», revocada no entra; cada uso en Logs con el nombre de la clave |
| **F7 · Estilos y versiones de verdad** | 1 | Estilos en carpetas, validador, «Añadir nuevo estilo» en su carpeta, publicar estilos en el central (Storage) y bajarlos por cliente y rol, 8 estilos medidos (si el dueño los localiza), gancho y orden distintos por versión (V2-FR-061), fuente por enlace de Drive | El mismo bruto sale en 5 estilos × 5 versiones; un estilo roto no aparece; un estilo publicado por el director aparece en la app de su clipper y no en la de otro cliente; 5 versiones con gancho distinto |
| **F8 · Fijados** | 1 | Motor `fijado-youtube` (HyperFrames, skill `hyperframes`), pantalla Fijados con bloc de hasta 100 frases, publicar por Zernio (simulado) | De 1 frame y 3 frases salen 3 imágenes; pruebas del motor en verde; publicación simulada |
| **F1b · Servidor de la agencia** | 1 | Ajustes → Servidor central (V2-FR-090–095): asistente del token limitado, comprobación de permisos, «Preparar» y «Actualizar mi Supabase» por la API de gestión (empaqueta `central/supabase/migrations` y `functions`), URL y `anon` guardadas desde Ajustes en vez de variables de entorno, invitaciones con la URL | Con la API de gestión simulada: un token sin «Edge Functions» se rechaza con el permiso que falta; preparar dos veces deja el mismo esquema; el token no aparece en claro en la base ni en los logs |
| **F9 · Formación y onboarding** | 0–1 (si sobra un agente; si no, en la oleada 3) | Formación con lecciones (Bunny, resumen, paso a paso, mapa, vistas), onboarding de 6 pasos con pestañas Mac/Windows | Una prueba crea una lección, otra persona la ve y la marca como vista; el onboarding guarda su progreso |

Total de la oleada 2: **10 agentes** (1+2+2+2+1+1+1 = 10, más F1b; F1b va en el primer hueco libre y F9 en el siguiente; si no hay hueco, F9 pasa a la oleada 3). Solo el orquestador une
ramas a `main`, de una en una, con las suites en verde tras cada unión. Cada agente: programador senior, TDD, commits
pequeños en español, archivos por nombre.

### Oleada 3 · cierre

| Fase | Contenido | Terminada cuando |
|---|---|---|
| **F10 · Windows** | `windows/instalar.ps1` y `lanzar.ps1`, almacén de claves de Windows en `cifrado.ts`, rutas y motores sin dependencias de macOS | Pruebas unitarias del código de Windows en verde en este Mac; queda marcado «sin probar en un PC real» (decisión del dueño) |
| **F11 · Pasada v2 de punta a punta** | Historia 1 con dos perfiles de macOS; con el sí del dueño, contra el proyecto real y la cuenta de 200+ seguidores | V2-SC-001: el superadmin ve en su panel las versiones publicadas por el clipper con métricas reales de la última hora |

## Plan de pruebas

- Primero la prueba, después el código (TDD), también en SQL: cada política de RLS tiene su prueba por rol.
- Supabase local con semilla fija; nada contra el proyecto real hasta F11 y con el sí del dueño.
- Zernio, ScrapeCreators y Claude con respuestas grabadas; `MCLIPS_SIMULAR=1` en la app.
- Playwright sin ventana en puertos 4460-4499 con datos temporales.
- Las suites de la v1 siguen en verde tras cada unión.

## Riesgos

1. **Choque de permisos entre RLS y la API local.** La v1 comprueba en `lib/api.ts`; la v2 en el servidor. Se mantiene
   la comprobación local como primera barrera, pero la que vale es la RLS.
2. **Encargos con la app cerrada.** Un encargo espera hasta que se abra la app de su persona; la pantalla enseña cuánto
   lleva esperando. No se publica nada desde el central.
3. **Dos fuentes de verdad.** Publicaciones y métricas pasan al central; si un equipo publica sin red, se reintenta
   con la comprobación de duplicados de FR-028b.
4. **Uniones de 10 ramas.** Las carpetas de cada agente están separadas; las migraciones del central se numeran por
   rangos reservados por fase.
5. **Lo que no se ha comprobado** (spec, «Suposiciones y dudas»): pasar al feed por API, fijar por API, los 8 estilos,
   los límites del plan gratuito.

## Qué no se hace

Remotion, autopilot, OAuth de Drive, pagos reales, voz y avatar.
