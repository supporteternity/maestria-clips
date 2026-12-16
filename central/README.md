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
del comando (75 si no le llegó el turno). Nunca `supabase stop` desde un agente.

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
