# Central de Maestria Clips v2 (Supabase)

Esquema, RLS de los 6 roles, Auth, Vault y encargos. Contrato en `specs/002-maestria-clips-v2/contracts/central.md`.

Solo se trabaja contra el **Supabase local** (Docker Desktop). Nunca `supabase link`, `login` ni `db push` desde aquí.

## Uso

```bash
cd central
npm install
supabase start            # levanta el local (puertos 54321–54324)
supabase db reset         # aplica migraciones y semilla
npx vitest run            # pruebas de esquema, RLS y funciones contra el local
bash scripts/tipos.sh     # regenera app/src/lib/central/tipos-db.ts
node scripts/crear-superadmin.ts persona@ejemplo.com   # superadmin y activa (solo local)
supabase stop
```

Semilla (solo local): contraseña `prueba-1234` para todas las personas de `supabase/seed.sql`.

## Candado (Supabase local compartido)

Varios agentes usan el mismo Supabase local. Todo lo que lo toca (`supabase db reset`, `npx vitest run` de `central/`,
`supabase functions serve`, la integración de la app) va dentro de `scripts/candado.sh`, con el `db reset` en el mismo
comando. Desde la raíz del repo:

```bash
bash central/scripts/candado.sh bash -c "cd central && supabase db reset && npx vitest run"
```

Espera su turno (hasta 20 min, `MCLIPS_CANDADO_ESPERA`), suelta el candado al salir aunque falle y devuelve el código
del comando (75 si no le llegó el turno). Nunca `supabase stop` desde un agente (los scripts
`todas.sh` e `historia1.sh` solo paran el local si lo arrancaron ellos).

## Todas las pruebas del central de una vez (`scripts/todas.sh`)

Las pruebas que hablan con el local se saltan sin `MCLIPS_CENTRAL_URL`. Para pasarlas todas, desde la raíz del repo:

```bash
MCLIPS_CANDADO_ESPERA=3600 bash central/scripts/todas.sh
```

Todo va dentro del candado (se lanza a sí mismo en `candado.sh`; lo que llama hereda `MCLIPS_CANDADO_DENTRO=1`):

1. `db reset` y la suite del central (`cd central && npx vitest run`).
2. `app/pruebas/central/*.test.ts` **archivo a archivo**, con `db reset` antes de cada uno y `MCLIPS_CENTRAL_URL` /
   `MCLIPS_CENTRAL_ANON` sacadas de `supabase status -o env` (solo `127.0.0.1` o `localhost`). También
   `servidor-integracion` (vacía `public`; el reset de después lo arregla).
3. `scripts/deno-todas.sh` (las Edge Functions).
4. `app/pruebas/central/historia1.sh` (sirve las funciones con `MCLIPS_SIMULAR=1`; Zernio nunca de verdad).
5. `db reset` al acabar: la base queda como la semilla.

Sigue aunque una parte falle; al final, un resumen con lo que pasa, falla y se omite en cada parte, y sale con 1 si algo
falló. Si el local estaba parado, lo arranca y lo para al terminar. Si `start` o `db reset` fallan con
«supabase_storage_admin», hace `supabase stop --no-backup` (solo este proyecto), `supabase start` y lo repite.

Sin el script, la integración de la app también se puede correr junta: el proyecto `central` de `app/vitest.config.mts`
pasa `pruebas/central` un archivo detrás de otro (no chocan en la base). Dentro del candado y con el reset delante:

```bash
bash central/scripts/candado.sh bash -c 'cd central && supabase db reset && cd ../app && \
  eval "$(cd ../central && supabase status -o env | sed -n "s/^API_URL=/export MCLIPS_CENTRAL_URL=/p; s/^ANON_KEY=/export MCLIPS_CENTRAL_ANON=/p")" && \
  npx vitest run pruebas/central; r=$?; cd ../central && supabase db reset; exit $r'
```

## Edge Functions (`supabase/functions/*`)

Las pruebas son de Deno y no tocan el Supabase local (sin candado). En cada carpeta:

```bash
cd central/supabase/functions/metricas-hora && deno test -A
cd central/supabase/functions/mcp && deno test -A
```

Todas de una vez (cada función con pruebas; dice cuáles fallan): `bash central/scripts/deno-todas.sh`.

Para probarlas servidas sí hace falta el candado. `mcp` no verifica JWT (`config.jsonc`: entra con su clave `mc_live_`);
`metricas-hora` sí:

```bash
bash central/scripts/candado.sh bash -c "cd central && supabase db reset && supabase functions serve"
```
