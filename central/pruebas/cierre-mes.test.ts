// C7 (auditoría 16-dic tarde, §9): cierre automático del mes y lecturas tardías.
// · pg_cron cierra el mes anterior el día 1 a las 03:30 UTC (cerrar_mes_anterior, sin sesión).
// · Una lectura que llega cuando su mes ya está cerrado cuenta en el mes en que llega (metrica.mes_pago): ni se pierde
//   ni se paga dos veces. Diseño: docs/superpowers/specs/2026-12-16-cierre-mes-y-cuentas-activas-design.md.
// Usa septiembre y octubre de 2025, que no toca ninguna otra prueba, y lo deja todo como estaba.
import { execFileSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { clienteServicio, entrarComo, HUGO } from './ayuda.ts';

const LUCIA = '00000000-0000-4000-a000-000000000006';
const CUENTA_LUCIA = '01JCUENTAHUGOLUCIA0000000';
const SEP = '2025-09-01';
const OCT = '2025-10-01';
const sufijo = `${Date.now()}`.slice(-8);
const PUB = `01JCIERRE${sufijo}`.padEnd(26, '0').slice(0, 26);
const lecturaId = (n: number) => `${PUB.slice(0, 24)}C${n}`;
const MES_EN_CURSO = new Date().toISOString().slice(0, 7) + '-01';

/** SQL directo en la base local, como postgres y sin JWT: igual que pg_cron. Solo el contenedor de este proyecto. */
function sql(consulta: string): string {
  const db = execFileSync('docker', ['ps', '--filter', 'name=supabase_db_maestria-clips', '--format', '{{.Names}}'], { encoding: 'utf8' }).trim();
  if (!db) throw new Error('No encuentro el contenedor supabase_db_maestria-clips');
  return execFileSync('docker', ['exec', db, 'psql', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-Atc', consulta], { encoding: 'utf8' }).trim();
}

async function insertarLectura(n: number, leida_en: string, vistas: number) {
  const { error } = await clienteServicio().from('metrica').insert({ id: lecturaId(n), publicacion_id: PUB, leida_en, vistas });
  if (error) throw new Error(error.message);
}

async function mesPago(n: number): Promise<string> {
  const { data, error } = await clienteServicio().from('metrica').select('mes_pago').eq('id', lecturaId(n)).single();
  if (error) throw new Error(error.message);
  return (data as { mes_pago: string }).mes_pago;
}

async function filaLucia(mes: string) {
  const { data, error } = await clienteServicio()
    .from('pago_mes').select('vistas, estado').eq('cliente_id', HUGO).eq('clipper_id', LUCIA).eq('mes', mes).maybeSingle();
  if (error) throw new Error(error.message);
  return data as { vistas: number; estado: string } | null;
}

async function calcular(mes: string) {
  const { error } = await clienteServicio().rpc('calcular_pagos', { mes });
  if (error) throw new Error(error.message);
}

function limpiar() {
  sql(`delete from public.pago_mes where mes in ('${SEP}', '${OCT}');
       delete from public.mes_cerrado where mes in ('${SEP}', '${OCT}');`);
}

beforeAll(async () => {
  limpiar();
  const { error } = await clienteServicio().from('publicacion').insert({
    id: PUB, cliente_id: HUGO, cuenta_social_id: CUENTA_LUCIA, persona_id: LUCIA, version_id: PUB,
    huella_dhash: '0123456789abcdef', tipo: 'feed', estado: 'publicada', publicada_en: '2025-09-10T12:00:00Z',
  });
  if (error) throw new Error(error.message);
  await insertarLectura(1, '2025-09-20T12:00:00Z', 700);
});

afterAll(async () => {
  limpiar();
  // Las métricas se van con la publicación (on delete cascade).
  await clienteServicio().from('publicacion').delete().eq('id', PUB);
});

describe('cierre automático del mes (pg_cron)', () => {
  it('el trabajo «cerrar-mes» está programado el día 1 a las 03:30 UTC', () => {
    expect(sql("select schedule || ' ' || command from cron.job where jobname = 'cerrar-mes'"))
      .toBe('30 3 1 * * select public.cerrar_mes_anterior()');
  });

  it('nadie con sesión puede llamar a cerrar_mes_anterior', async () => {
    const fernando = await entrarComo('fernando@prueba.local');
    expect((await fernando.rpc('cerrar_mes_anterior', { hoy: '2025-10-05T00:00:00Z' })).error).not.toBeNull();
    expect(await filaLucia(SEP)).toBeNull();
  });

  it('sin sesión (como pg_cron) cierra el mes anterior en todos los clientes, tengan pagos o no', async () => {
    sql("select public.cerrar_mes_anterior('2025-10-05T00:00:00Z')");
    expect(await filaLucia(SEP)).toEqual({ vistas: 700, estado: 'cerrado' });
    const vivos = Number(sql('select count(*) from public.cliente where eliminado_en is null'));
    expect(Number(sql(`select count(*) from public.mes_cerrado where mes = '${SEP}'`))).toBe(vivos);
  });
});

describe('lecturas tardías de un mes cerrado', () => {
  it('una lectura de un mes abierto se queda en su mes', async () => {
    expect(await mesPago(1)).toBe(SEP);
  });

  it('cuenta en el mes en que llega: el mes cerrado no cambia y el en curso la paga una sola vez', async () => {
    // Lo que el mes en curso ya tenía para lucia (otras pruebas y la semilla), para medir solo esta publicación.
    await calcular(MES_EN_CURSO);
    const antes = (await filaLucia(MES_EN_CURSO))?.vistas ?? 0;

    await insertarLectura(2, '2025-09-28T12:00:00Z', 900);
    expect(await mesPago(2)).toBe(MES_EN_CURSO);

    await calcular(SEP);
    expect(await filaLucia(SEP)).toEqual({ vistas: 700, estado: 'cerrado' });
    // Octubre no la ve (llegó después): 700 − 700 = 0.
    await calcular(OCT);
    expect((await filaLucia(OCT))?.vistas ?? 0).toBe(0);
    // El mes en curso paga la subida: 900 − 700 = 200. Septiembre (700) + 200 = 900, la última lectura.
    await calcular(MES_EN_CURSO);
    expect((await filaLucia(MES_EN_CURSO))!.vistas).toBe(antes + 200);
  });

  it('nadie mueve una lectura de mes a mano: un cambio sin tocar leida_en conserva su mes_pago', async () => {
    const { error } = await clienteServicio().from('metrica').update({ mes_pago: SEP, vistas: 900 }).eq('id', lecturaId(2));
    expect(error).toBeNull();
    expect(await mesPago(2)).toBe(MES_EN_CURSO);
  });
});
