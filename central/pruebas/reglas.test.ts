// F4b (V2-FR-026, Review Focus 2): las reglas de publicar cuentan lo de TODOS en esa cuenta, no solo lo del clipper.
// La RLS solo deja al clipper leer sus publicaciones; `publicaciones_de_cuenta` le da lo mínimo para las reglas
// (id, huella, tipo y fecha) de todas las publicaciones de esa cuenta, también si otro cliente la tiene dada de alta.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { clienteServicio, CRIS, entrarComo, HUGO } from './ayuda.ts';

const ID = {
  mateo: '00000000-0000-4000-a000-000000000005',
  lucia: '00000000-0000-4000-a000-000000000006',
  ana: '00000000-0000-4000-a000-000000000007',
};
const OFICIAL = '01JCUENTAHUGOOFICIAL00000'; // compartida, instagram, hugoestudiooficial
const LUCIA_TT = '01JCUENTAHUGOLUCIA0000000';
const sufijo = `${Date.now()}`.slice(-8);
const PUB_LUCIA = `01JREGLASLUCIA${sufijo}`;
const PUB_ANA = `01JREGLASANA00${sufijo}`;
const PUB_VIEJA = `01JREGLASVIEJ${sufijo}`;
const CUENTA_CRIS = `01JREGLASCUENTA${sufijo}`;
const HUELLA = JSON.stringify(['0123456789abcdef', 'fedcba9876543210']);
const haceDias = (d: number) => new Date(Date.now() - d * 86_400_000).toISOString();

beforeAll(async () => {
  const sb = clienteServicio();
  // La misma cuenta de Instagram, dada de alta también en el cliente de Fernando (otro equipo).
  const c = await sb.from('cuenta_social').insert({ id: CUENTA_CRIS, cliente_id: CRIS, red: 'instagram', usuario: 'HugoEstudioOficial', clipper_id: ID.ana });
  if (c.error) throw new Error(c.error.message);
  const p = await sb.from('publicacion').insert([
    { id: PUB_LUCIA, cliente_id: HUGO, cuenta_social_id: OFICIAL, persona_id: ID.lucia, version_id: 'v-lucia', huella_dhash: HUELLA, tipo: 'trial', estado: 'publicada', publicada_en: haceDias(2) },
    { id: PUB_ANA, cliente_id: CRIS, cuenta_social_id: CUENTA_CRIS, persona_id: ID.ana, version_id: 'v-ana', huella_dhash: 'otra', tipo: 'feed', estado: 'publicada', publicada_en: haceDias(0.01) },
    { id: PUB_VIEJA, cliente_id: HUGO, cuenta_social_id: OFICIAL, persona_id: ID.lucia, version_id: 'v-vieja', huella_dhash: 'vieja', tipo: 'trial', estado: 'publicada', publicada_en: haceDias(40) },
  ]);
  if (p.error) throw new Error(p.error.message);
});

afterAll(async () => {
  const sb = clienteServicio();
  await sb.from('publicacion').delete().in('id', [PUB_LUCIA, PUB_ANA, PUB_VIEJA]);
  await sb.from('cuenta_social').delete().eq('id', CUENTA_CRIS);
});

describe('publicaciones_de_cuenta (Review Focus 2)', () => {
  it('mateo no ve por RLS la publicación de lucia en la cuenta compartida…', async () => {
    const mateo = await entrarComo('mateo@prueba.local');
    const r = await mateo.from('publicacion').select('id').eq('id', PUB_LUCIA);
    expect(r.error).toBeNull();
    expect(r.data).toEqual([]);
  });

  // Hallazgo 20 (20261230000100): la del otro cliente con el mismo usuario solo entra si la cuenta tiene id de Zernio
  // (OFICIAL no lo tiene); el caso con id está en publicacion-cuenta-propia.test.ts.
  it('…pero la función se la da (huella, tipo y fecha) para las reglas; la del otro cliente, no sin id de Zernio', async () => {
    const mateo = await entrarComo('mateo@prueba.local');
    const r = await mateo.rpc('publicaciones_de_cuenta', { cuenta: OFICIAL, desde: haceDias(30) });
    expect(r.error).toBeNull();
    const filas = r.data as { id: string; huella_dhash: string; tipo: string; publicada_en: string }[];
    const ids = filas.map((f) => f.id);
    expect(ids).toContain(PUB_LUCIA);
    expect(ids).not.toContain(PUB_ANA);
    expect(ids).not.toContain(PUB_VIEJA); // anterior a `desde`
    const lucia = filas.find((f) => f.id === PUB_LUCIA)!;
    expect(lucia.huella_dhash).toBe(HUELLA);
    expect(lucia.tipo).toBe('trial');
    expect(Date.parse(lucia.publicada_en)).toBeLessThan(Date.now() - 86_400_000);
    expect(Object.keys(lucia).sort()).toEqual(['huella_dhash', 'id', 'publicada_en', 'tipo']); // nada de quién ni de qué cliente
  });

  it('un clipper no puede preguntar por una cuenta de otro clipper que no está compartida', async () => {
    const mateo = await entrarComo('mateo@prueba.local');
    const r = await mateo.rpc('publicaciones_de_cuenta', { cuenta: LUCIA_TT, desde: haceDias(30) });
    expect(r.error?.code).toBe('42501');
  });

  it('alguien de otro cliente no puede preguntar por la cuenta de Hugo', async () => {
    const ana = await entrarComo('ana@prueba.local');
    const r = await ana.rpc('publicaciones_de_cuenta', { cuenta: OFICIAL, desde: haceDias(30) });
    expect(r.error?.code).toBe('42501');
  });

  it('el usuario (solo lectura) de Hugo también puede preguntar: lo que ve es lo mínimo', async () => {
    const hugo = await entrarComo('hugo@prueba.local');
    const r = await hugo.rpc('publicaciones_de_cuenta', { cuenta: OFICIAL, desde: haceDias(30) });
    expect(r.error).toBeNull();
  });
});
