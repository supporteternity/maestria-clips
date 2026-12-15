// F3b · resumen_clippers (agente A3, oleada 2). Contra el Supabase local: semilla + datos que crea esta prueba.
// Ejecutar con candado: bash central/scripts/candado.sh bash -c "cd central && supabase db reset && npx vitest run pruebas/clippers.test.ts"
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { clienteAnonimo, clienteServicio, CRIS, entrarComo, HUGO } from './ayuda.ts';

const ID = {
  coord: '00000000-0000-4000-a000-000000000004',
  mateo: '00000000-0000-4000-a000-000000000005',
  lucia: '00000000-0000-4000-a000-000000000006',
  ana: '00000000-0000-4000-a000-000000000007',
};
const CUENTA_MATEO = '01JCUENTAHUGOMATEO0000000';
const PUB_MATEO_SEMILLA = '01JPUBHUGOMATEO000000000'; // trial, publicada hoy
const PUB_LUCIA_SEMILLA = '01JPUBHUGOLUCIA000000000'; // feed, publicada hoy

const HORA = 3600_000;
const ahora = Date.now();
const iso = (ms: number) => new Date(ms).toISOString();
const DESDE = iso(ahora - 24 * HORA);
const HASTA = iso(ahora + HORA);

let n = 0;
const nuevoId = (prefijo: string) => `${prefijo}${ahora}${++n}`.slice(0, 26).padEnd(26, '0');

const creados: { tabla: string; id: string }[] = [];
async function crear(tabla: string, fila: Record<string, unknown>): Promise<string> {
  const id = (fila.id as string) ?? nuevoId('01JA3');
  const { error } = await clienteServicio().from(tabla).insert({ ...fila, id });
  if (error) throw new Error(`${tabla}: ${error.message}`);
  creados.push({ tabla, id });
  return id;
}

beforeAll(async () => {
  // Independiente de otras pruebas: la semilla no trae métricas en estas publicaciones; se empieza sin ninguna.
  const limpia = await clienteServicio().from('metrica').delete().in('publicacion_id', [PUB_MATEO_SEMILLA, PUB_LUCIA_SEMILLA]);
  if (limpia.error) throw new Error(limpia.error.message);
  // Clips editados: 3 de mateo en el tramo, 1 fuera; 1 «subido» (no cuenta); 2 de lucia.
  for (const [persona, tipo, cuando] of [
    [ID.mateo, 'editado', ahora - HORA],
    [ID.mateo, 'editado', ahora - 2 * HORA],
    [ID.mateo, 'editado', ahora - 3 * HORA],
    [ID.mateo, 'editado', ahora - 40 * 24 * HORA],
    [ID.mateo, 'subido', ahora - HORA],
    [ID.lucia, 'editado', ahora - HORA],
    [ID.lucia, 'editado', ahora - 5 * HORA],
  ] as const) {
    await crear('evento_clip', { cliente_id: HUGO, persona_id: persona, clip_id: nuevoId('clip'), tipo, ocurrido_en: iso(cuando) });
  }
  // Otro trial de mateo hoy y uno viejo (fuera del tramo).
  const comun = { cliente_id: HUGO, cuenta_social_id: CUENTA_MATEO, persona_id: ID.mateo, huella_dhash: '1111111111111111', tipo: 'trial', estado: 'publicada' };
  const trialHoy = await crear('publicacion', { ...comun, version_id: 'v-a3-1', publicada_en: iso(ahora - 2 * HORA) });
  const trialViejo = await crear('publicacion', { ...comun, version_id: 'v-a3-2', publicada_en: iso(ahora - 40 * 24 * HORA) });
  // Métricas: cuenta la última lectura (hasta «hasta») de cada publicación del tramo.
  for (const [pub, vistas, cuando] of [
    [PUB_MATEO_SEMILLA, 100, ahora - 2 * HORA],
    [PUB_MATEO_SEMILLA, 500, ahora - HORA],
    [PUB_MATEO_SEMILLA, 99999, ahora + 2 * HORA], // después de «hasta»: no cuenta
    [trialHoy, 300, ahora - HORA],
    [trialViejo, 7777, ahora - HORA], // publicación fuera del tramo
    [PUB_LUCIA_SEMILLA, 1000, ahora - HORA],
  ] as const) {
    await crear('metrica', { publicacion_id: pub, leida_en: iso(cuando), vistas });
  }
});

afterAll(async () => {
  const sb = clienteServicio();
  for (const { tabla, id } of creados.reverse()) await sb.from(tabla).delete().eq('id', id);
  await sb.from('membresia').update({ responsable_id: ID.coord }).eq('id', '01JMEMBLUCIA0000000000000');
});

type Fila = { persona_id: string; nombre: string; cuentas: number; clips: number; trials: number; vistas: number; en_prueba: boolean };

async function resumen(email: string, cliente: string): Promise<Fila[]> {
  const sb = await entrarComo(email);
  const { data, error } = await sb.rpc('resumen_clippers', { cliente, desde: DESDE, hasta: HASTA });
  if (error) throw new Error(`resumen_clippers como ${email}: ${error.message}`);
  return ((data ?? []) as Fila[]).sort((a, b) => a.nombre.localeCompare(b.nombre));
}
const personas = async (email: string, cliente: string) => (await resumen(email, cliente)).map((f) => f.persona_id);

describe('resumen_clippers: números', () => {
  it('cuadran con la semilla: cuentas, clips editados, trials y última métrica por publicación', async () => {
    const filas = await resumen('fernando@prueba.local', HUGO);
    expect(filas).toEqual([
      { persona_id: ID.lucia, nombre: 'Lucía', cuentas: 1, clips: 2, trials: 0, vistas: 1000, en_prueba: false },
      { persona_id: ID.mateo, nombre: 'Mateo', cuentas: 1, clips: 3, trials: 2, vistas: 800, en_prueba: true },
    ]);
  });

  it('«En prueba» y «Con check» salen de membresia.en_prueba', async () => {
    const sb = clienteServicio();
    await sb.from('membresia').update({ en_prueba: false }).eq('id', '01JMEMBMATEO0000000000000');
    try {
      const mateo = (await resumen('navarro@prueba.local', HUGO)).find((f) => f.persona_id === ID.mateo);
      expect(mateo?.en_prueba).toBe(false);
    } finally {
      await sb.from('membresia').update({ en_prueba: true }).eq('id', '01JMEMBMATEO0000000000000');
    }
  });

  it('un clipper sin nada en el tramo sale con ceros', async () => {
    const filas = await resumen('fernando@prueba.local', CRIS);
    expect(filas).toEqual([{ persona_id: ID.ana, nombre: 'Ana', cuentas: 1, clips: 0, trials: 0, vistas: 0, en_prueba: false }]);
  });
});

describe('resumen_clippers: quién ve qué', () => {
  it('superadmin, admin y director ven a todos los clippers del cliente', async () => {
    for (const email of ['fernando@prueba.local', 'luis@prueba.local', 'navarro@prueba.local']) {
      expect(await personas(email, HUGO)).toEqual([ID.lucia, ID.mateo]);
    }
  });

  it('el admin de clippers ve solo los suyos (responsable_id)', async () => {
    expect(await personas('coord@prueba.local', HUGO)).toEqual([ID.lucia, ID.mateo]);
    await clienteServicio().from('membresia').update({ responsable_id: null }).eq('id', '01JMEMBLUCIA0000000000000');
    expect(await personas('coord@prueba.local', HUGO)).toEqual([ID.mateo]);
  });

  it('el clipper ve solo su fila', async () => {
    expect(await personas('mateo@prueba.local', HUGO)).toEqual([ID.mateo]);
    expect(await personas('lucia@prueba.local', HUGO)).toEqual([ID.lucia]);
  });

  it('ana no ve a los clippers de Hugo; en su cliente se ve a sí misma', async () => {
    expect(await personas('ana@prueba.local', HUGO)).toEqual([]);
    expect(await personas('ana@prueba.local', CRIS)).toEqual([ID.ana]);
  });

  it('el usuario (cliente final) no ve clippers', async () => {
    expect(await personas('hugo@prueba.local', HUGO)).toEqual([]);
  });

  it('sin sesión no se puede llamar', async () => {
    const { error } = await clienteAnonimo().rpc('resumen_clippers', { cliente: HUGO, desde: DESDE, hasta: HASTA });
    expect(error).not.toBeNull();
  });

  it('un clipper borrado del cliente no sale', async () => {
    const sb = clienteServicio();
    await sb.from('membresia').update({ eliminado_en: new Date().toISOString() }).eq('id', '01JMEMBLUCIA0000000000000');
    try {
      expect(await personas('fernando@prueba.local', HUGO)).toEqual([ID.mateo]);
    } finally {
      await sb.from('membresia').update({ eliminado_en: null }).eq('id', '01JMEMBLUCIA0000000000000');
    }
  });
});
