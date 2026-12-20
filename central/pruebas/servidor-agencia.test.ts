// A11 · F1b (V2-FR-092 y V2-FR-094) contra el Supabase LOCAL: la tabla de versión de esquema y la primera cuenta superadmin.
// Las comprobaciones que borran datos van dentro de un bloque `do` que termina SIEMPRE con un error a propósito:
// así Postgres deshace todo y la semilla queda como estaba.
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { clienteAnonimo, entrarComo } from './ayuda.ts';

const CARPETA = join(dirname(fileURLToPath(import.meta.url)), '..');

function entorno(): { url: string; servicio: string } {
  const salida = execFileSync('supabase', ['status', '-o', 'env', '--workdir', CARPETA], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  const url = /^API_URL="?([^"\n]+)"?$/m.exec(salida)?.[1];
  const servicio = /^SERVICE_ROLE_KEY="?([^"\n]+)"?$/m.exec(salida)?.[1];
  if (!url || !servicio || !/^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(url)) throw new Error('Solo contra el Supabase local arrancado');
  return { url, servicio };
}

/** SQL como superusuario del local (pg-meta, lo mismo que usa Studio). Devuelve las filas o el mensaje de error. */
async function sql(consulta: string): Promise<{ filas: unknown[] | null; error: string | null }> {
  const { url, servicio } = entorno();
  const r = await fetch(`${url}/pg/query`, {
    method: 'POST',
    headers: { apikey: servicio, Authorization: `Bearer ${servicio}`, 'content-type': 'application/json' },
    body: JSON.stringify({ query: consulta }),
  });
  const cuerpo = (await r.json()) as unknown;
  if (!r.ok) return { filas: null, error: (cuerpo as { message?: string }).message ?? JSON.stringify(cuerpo) };
  return { filas: cuerpo as unknown[], error: null };
}

const USUARIO = (id: string, email: string) => `insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at, confirmation_token, recovery_token, email_change_token_new, email_change)
  values ('00000000-0000-0000-0000-000000000000', '${id}', 'authenticated', 'authenticated', '${email}', '', now(),
  '{}'::jsonb, '{}'::jsonb, now(), now(), '', '', '', '');`;

describe('version_esquema', () => {
  it('existe con nombre, tipo, huella y aplicada_en', async () => {
    const r = await sql(
      "select column_name from information_schema.columns where table_schema = 'public' and table_name = 'version_esquema' order by column_name",
    );
    expect(r.error).toBeNull();
    expect((r.filas as { column_name: string }[]).map((f) => f.column_name)).toEqual(['aplicada_en', 'huella', 'nombre', 'tipo']);
  });

  it('crearla otra vez no falla (la app manda el mismo DDL antes de preparar)', async () => {
    const ddl = `create table if not exists public.version_esquema (nombre text primary key,
      tipo text not null check (tipo in ('migracion', 'funcion')), huella text not null, aplicada_en timestamptz not null default now());
      alter table public.version_esquema enable row level security; revoke all on public.version_esquema from anon, authenticated;`;
    expect((await sql(ddl + ddl)).error).toBeNull();
  });

  it('nadie la toca por la API: anon no la lee y un superadmin no escribe', async () => {
    const anon = await clienteAnonimo().from('version_esquema').select('nombre');
    expect(anon.error).not.toBeNull();
    const cris = await entrarComo('fernando@prueba.local');
    const escribir = await cris.from('version_esquema').insert({ nombre: 'x', tipo: 'migracion', huella: 'h' });
    expect(escribir.error).not.toBeNull();
  });

  it('version_esquema_actual() da la última migración apuntada a cualquier persona con sesión', async () => {
    const mateo = await entrarComo('mateo@prueba.local');
    const r = await mateo.rpc('version_esquema_actual');
    expect(r.error).toBeNull();
    // Recién hecho el reset por la CLI no hay nada apuntado: la app lo trata como «desconocida».
    expect(r.data === null || typeof r.data === 'string').toBe(true);
  });
});

describe('primera cuenta (V2-FR-094)', () => {
  it('en un proyecto sin personas, la primera que se registra queda superadmin y activa; la segunda, pendiente', async () => {
    const r = await sql(`do $$
      declare a record; b record;
      begin
        -- Pagos y publicaciones frenan el borrado de personas (hallazgo 11); el raise final lo deshace todo.
        delete from public.pago_mes;
        delete from public.publicacion;
        delete from auth.users;
        ${USUARIO('00000000-0000-4000-a000-0000000000a1', 'primera@prueba.local')}
        ${USUARIO('00000000-0000-4000-a000-0000000000a2', 'segunda@prueba.local')}
        select es_superadmin, estado into a from public.persona where email = 'primera@prueba.local';
        select es_superadmin, estado into b from public.persona where email = 'segunda@prueba.local';
        raise exception 'resultado:%:%:%:%', a.es_superadmin, a.estado, b.es_superadmin, b.estado;
      end $$;`);
    expect(r.error).toContain('resultado:t:activa:f:pendiente');
  });

  it('con personas ya dadas de alta, una nueva no es superadmin', async () => {
    const r = await sql(`do $$
      declare a record;
      begin
        ${USUARIO('00000000-0000-4000-a000-0000000000a3', 'tercera@prueba.local')}
        select es_superadmin, estado into a from public.persona where email = 'tercera@prueba.local';
        raise exception 'resultado:%:%', a.es_superadmin, a.estado;
      end $$;`);
    expect(r.error).toContain('resultado:f:pendiente');
  });
});
