// B2 (auditoría 20-dic, §6): metricas_por(cliente null) y vistas_por_dia(null) ya no recorren las publicaciones de los
// clientes en los que quien llama no tiene rol (antes llamaban a ve_de_persona por cada fila de todos los clientes).
// · Mismo resultado: se comparan, para cada persona de la semilla, con las versiones anteriores (copiadas de sus
//   migraciones en funciones temporales) en todos los desgloses.
// · Menos trabajo: con track_functions se cuentan las llamadas a ve_de_persona; solo las filas de sus clientes.
// Todo dentro de una transacción que se deshace: no deja nada. Migración: 20261231000200_alcance_antes.sql.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const MIGRACIONES = join(dirname(fileURLToPath(import.meta.url)), '..', 'supabase', 'migrations');

/** SQL por stdin en la base local, como postgres (solo el contenedor de este proyecto). Devuelve las filas. */
function sql(guion: string): string[] {
  const db = execFileSync('docker', ['ps', '--filter', 'name=supabase_db_maestria-clips', '--format', '{{.Names}}'], { encoding: 'utf8' }).trim();
  if (!db) throw new Error('No encuentro el contenedor supabase_db_maestria-clips');
  const salida = execFileSync('docker', ['exec', '-i', db, 'psql', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-Atq', '-f', '-'], {
    encoding: 'utf8',
    input: guion,
  });
  return salida.split('\n').filter((l) => l.trim() !== '');
}

/** La función tal y como la dejó `archivo`, renombrada a pg_temp.<nombre>_viejo. */
function versionVieja(archivo: string, nombre: string): string {
  const texto = readFileSync(join(MIGRACIONES, archivo), 'utf8');
  const inicio = texto.indexOf(`create or replace function public.${nombre}(`);
  const fin = texto.indexOf('\n$$;', inicio);
  if (inicio < 0 || fin < 0) throw new Error(`No encuentro ${nombre} en ${archivo}`);
  return texto
    .slice(inicio, fin + 4)
    .replace(new RegExp(`\\b${nombre}\\b`, 'g'), `${nombre}_viejo`)
    .replace(`public.${nombre}_viejo(`, `pg_temp.${nombre}_viejo(`);
}

const PERSONAS: [string, string][] = [
  ['fernando (superadmin)', '00000000-0000-4000-a000-000000000001'],
  ['luis (admin)', '00000000-0000-4000-a000-000000000002'],
  ['navarro (director)', '00000000-0000-4000-a000-000000000003'],
  ['coord (admin de clippers)', '00000000-0000-4000-a000-000000000004'],
  ['mateo (clipper)', '00000000-0000-4000-a000-000000000005'],
  ['ana (clipper de otro cliente)', '00000000-0000-4000-a000-000000000007'],
  ['hugo (usuario)', '00000000-0000-4000-a000-000000000008'],
];

const VENTANA = `now() - interval '1 day', now() + interval '1 minute'`;
const CORTES = `array[now() - interval '2 days', now() - interval '1 day', now() + interval '1 minute']::timestamptz[]`;
const como = (id: string) => `select set_config('request.jwt.claims', '{"sub":"${id}","role":"authenticated"}', true) as _claims \\gset\n`;
// Sin llamadas aún en la transacción da null.
const VE = `coalesce(pg_stat_get_xact_function_calls('public.ve_de_persona(text,uuid)'::regprocedure), 0)`;

// Lecturas de las 3 publicaciones de la semilla (2 de Hugo, 1 de Fernando), para que haya vistas que sumar.
const PREPARAR = `
begin;
set local track_functions = 'all';
insert into public.metrica (id, publicacion_id, leida_en, vistas, likes, comentarios, compartidos)
select 'RENDALC' || row_number() over (), p.id, now() - (n || ' hours')::interval, 1000 * (31 - n) + length(p.id), 31 - n, 1, 0
  from public.publicacion p cross join generate_series(1, 30, 29) n
 where p.id in ('01JPUBHUGOMATEO000000000', '01JPUBHUGOLUCIA000000000', '01JPUBCRISANA0000000000');
${versionVieja('20261222000100_metricas_por_cliente.sql', 'metricas_por')}
${versionVieja('20261218001300_admin_clippers_sus_clippers.sql', 'vistas_por_dia')}
`;

describe('B2: metricas_por y vistas_por_dia con «Todos los clientes»', () => {
  it('dan lo mismo que antes para cada rol, en todos los desgloses y con o sin cliente', () => {
    let guion = PREPARAR;
    for (const [nombre, id] of PERSONAS) {
      guion += como(id);
      for (const cliente of ['null', `'01JCJ0HN000000000000000000'`, `'01JCCR1S000000000000000000'`]) {
        const c = cliente.replaceAll("'", '');
        for (const por of ['red', 'clipper', 'cuenta', 'publicacion', 'cliente']) {
          guion += `select '${nombre} metricas_por ${c} ${por} ' || (array(select x::text from public.metricas_por(${cliente}, ${VENTANA}, '${por}') x)
                    = array(select x::text from pg_temp.metricas_por_viejo(${cliente}, ${VENTANA}, '${por}') x));\n`;
        }
        for (const trial of ['false', 'true']) {
          guion += `select '${nombre} vistas_por_dia ${c} ${trial} ' || (array(select x::text from public.vistas_por_dia(${cliente}, ${CORTES}, ${trial}) x)
                    = array(select x::text from pg_temp.vistas_por_dia_viejo(${cliente}, ${CORTES}, ${trial}) x));\n`;
        }
      }
    }
    // Hay datos de verdad: el superadmin ve vistas en los dos clientes.
    guion += como(PERSONAS[0][1]);
    guion += `select 'clientes con vistas ' || count(*) from public.metricas_por(null, ${VENTANA}, 'cliente') where vistas > 0;\n`;
    guion += 'rollback;';
    const filas = sql(guion);
    expect(filas.pop()).toBe('clientes con vistas 2');
    expect(filas.length).toBe(PERSONAS.length * 3 * 7);
    expect(filas.filter((f) => !f.endsWith(' true'))).toEqual([]);
  });

  it('solo llaman a ve_de_persona con las publicaciones de los clientes de quien llama', () => {
    let guion = PREPARAR;
    for (const [nombre, id] of PERSONAS) {
      guion += como(id);
      // Las publicaciones de sus clientes: publicadas (metricas_por, vía ganado_en) y todas las no borradas (vistas_por_dia).
      guion += `select '${nombre} propias ' || count(*) filter (where p.estado = 'publicada') || ' ' || count(*) || ' de '
                  || (select count(*) from public.publicacion where eliminado_en is null)
                  from public.publicacion p where p.eliminado_en is null and public.rol_en(p.cliente_id) is not null;\n`;
      guion += `create temp table a on commit drop as select ${VE} as n;
                select count(*) as _m from public.metricas_por(null, ${VENTANA}, 'cliente') \\gset
                create temp table b on commit drop as select ${VE} as n;
                select count(*) as _v from public.vistas_por_dia(null, ${CORTES}) \\gset
                select '${nombre} llamadas ' || (b.n - a.n) || ' ' || (${VE} - b.n) from a, b;
                drop table a; drop table b;\n`;
    }
    guion += 'rollback;';
    const filas = sql(guion);
    for (const [nombre] of PERSONAS) {
      const propias = filas.find((f) => f.startsWith(`${nombre} propias `))!.split(' ').slice(-4);
      const llamadas = filas.find((f) => f.startsWith(`${nombre} llamadas `))!.split(' ').slice(-2);
      expect({ nombre, metricas_por: Number(llamadas[0]), vistas_por_dia: Number(llamadas[1]) }).toEqual({
        nombre,
        metricas_por: Number(propias[0]),
        vistas_por_dia: Number(propias[1]),
      });
    }
    // La prueba vale: Ana (solo Fernando) tiene menos publicaciones propias que todas las que hay.
    const ana = filas.find((f) => f.startsWith('ana (clipper de otro cliente) propias '))!.split(' ').slice(-4);
    expect(Number(ana[1])).toBeLessThan(Number(ana[3]));
  });
});
