// Auditoría 17-dic · S2-7, parte central de S1-1 y D3-3 (20261224000300):
// - envio_revision: solo con una cuenta propia o compartida (o un rol que no es clipper).
// - enlace_drive: solo https de drive.google.com o docs.google.com; cada valor de enlaces_version, un enlace de ARCHIVO
//   de Drive (lo mismo que esArchivoDeDrive de la app: /file/d/<id> o /open|/uc?id=<id>).
// - huellas_version {version_id: huella} la escribe el clipper al enviar y aprobar_envio la copia a datos.huella_dhash
//   de cada encargo (el dueño de una cuenta compartida no lee el envío de otro clipper).
// - tomar_encargos da uno cada vez: si la app se cierra a mitad, no quedan varios en_curso colgados.
// Ejecutar con candado: bash central/scripts/candado.sh bash -c "cd central && supabase db reset && npx vitest run pruebas/revision-endurecida.test.ts"
import { afterAll, describe, expect, it } from 'vitest';
import { clienteServicio, entrarComo, HUGO } from './ayuda.ts';

const ID = {
  navarro: '00000000-0000-4000-a000-000000000003',
  mateo: '00000000-0000-4000-a000-000000000005',
  lucia: '00000000-0000-4000-a000-000000000006',
};
const CUENTA_MATEO = '01JCUENTAHUGOMATEO0000000';
const COMPARTIDA = '01JCUENTAHUGOENDURECIDA0';
const PRIVADA_LUCIA = '01JCUENTAHUGOPRIVLUCIA00';
const DRIVE = 'https://drive.google.com/drive/folders/endurecida';
const V = ['01JVEND1', '01JVEND2'];
const marca = `${Date.now()}`;

afterAll(async () => {
  const sb = clienteServicio();
  await sb.from('encargo').delete().in('datos->>cuenta_social_id', [COMPARTIDA, PRIVADA_LUCIA]);
  await sb.from('encargo').delete().like('id', '01JENCEND%');
  await sb.from('envio_revision').delete().like('enlace_drive', '%endurecida%');
  await sb.from('cuenta_social').delete().in('id', [COMPARTIDA, PRIVADA_LUCIA]);
});

const envio = (extra: Record<string, unknown>) => ({ cliente_id: HUGO, clipper_id: ID.mateo, cuenta_social_id: CUENTA_MATEO, version_ids: V, enlace_drive: DRIVE, ...extra });

describe('S2-7 · envío a revisión solo con una cuenta propia o compartida', () => {
  it('mateo no envía con la cuenta privada de lucía', async () => {
    expect((await clienteServicio().from('cuenta_social').insert({ id: PRIVADA_LUCIA, cliente_id: HUGO, red: 'instagram', usuario: `priv-${marca}`, clipper_id: ID.lucia, compartida: false })).error).toBeNull();
    const mateo = await entrarComo('mateo@prueba.local');
    expect((await mateo.from('envio_revision').insert(envio({ cuenta_social_id: PRIVADA_LUCIA }))).error).not.toBeNull();
  });
});

describe('S1-1 · enlaces de Drive y huellas por versión', () => {
  it('enlace_drive: solo Google Drive o Docs por https; enlaces_version: solo enlaces de archivo', async () => {
    const mateo = await entrarComo('mateo@prueba.local');
    const no = async (extra: Record<string, unknown>) => expect((await mateo.from('envio_revision').insert(envio(extra))).error).not.toBeNull();
    await no({ enlace_drive: 'https://example.com/endurecida' });
    await no({ enlace_drive: 'http://drive.google.com/endurecida' });
    await no({ enlace_drive: 'https://drive.google.com.evil.es/endurecida' });
    await no({ enlaces_version: { [V[0]]: 'http://192.168.1.1/endurecida' } });
    await no({ enlaces_version: { [V[0]]: 'https://drive.google.com/drive/folders/endurecida-carpeta' } });
    await no({ enlaces_version: { [V[0]]: 'https://drive.google.com:8443/file/d/endurecida1/view' } });
    const si = await mateo.from('envio_revision').insert(envio({
      enlaces_version: { [V[0]]: 'https://docs.google.com/file/d/endurecida-1/view?usp=sharing', [V[1]]: 'https://drive.google.com/uc?export=download&id=endurecida_2' },
    }));
    expect(si.error).toBeNull();
  });

  it('huellas_version: la escribe el clipper al enviar y aprobar_envio la copia al encargo', async () => {
    expect((await clienteServicio().from('cuenta_social').insert({ id: COMPARTIDA, cliente_id: HUGO, red: 'instagram', usuario: `comp-${marca}`, clipper_id: ID.lucia, compartida: true })).error).toBeNull();
    const mateo = await entrarComo('mateo@prueba.local');
    expect((await mateo.from('envio_revision').insert(envio({ cuenta_social_id: COMPARTIDA, huellas_version: { [V[0]]: 1 } }))).error).not.toBeNull();
    expect((await mateo.from('envio_revision').insert(envio({ cuenta_social_id: COMPARTIDA, huellas_version: { otra: 'abc' } }))).error).not.toBeNull();
    const env = await mateo
      .from('envio_revision')
      .insert(envio({
        cuenta_social_id: COMPARTIDA,
        enlaces_version: { [V[0]]: 'https://drive.google.com/file/d/end-1/view', [V[1]]: 'https://drive.google.com/file/d/end-2/view' },
        huellas_version: { [V[0]]: '["0123456789abcdef"]', [V[1]]: '["fedcba9876543210"]' },
      }))
      .select('id')
      .single();
    expect(env.error).toBeNull();
    const r = await (await entrarComo('navarro@prueba.local')).rpc('aprobar_envio', { envio: env.data!.id });
    expect(r.error).toBeNull();
    const datos = (r.data as { datos: Record<string, string> }[]).map((e) => [e.datos.version_id, e.datos.huella_dhash]);
    expect(datos).toEqual([[V[0], '["0123456789abcdef"]'], [V[1], '["fedcba9876543210"]']]);
  });
});

describe('D3-3 · tomar_encargos da uno cada vez', () => {
  it('con dos pendientes, cada llamada toma uno (el más antiguo primero)', async () => {
    await clienteServicio().from('encargo').update({ estado: 'hecho' }).eq('ejecuta', ID.lucia).in('estado', ['pendiente', 'en_curso']);
    const ids = [`01JENCEND1${marca}`.slice(0, 26), `01JENCEND2${marca}`.slice(0, 26)];
    for (const id of ids) {
      expect((await clienteServicio().from('encargo').insert({ id, cliente_id: HUGO, pedido_por: ID.navarro, ejecuta: ID.lucia, tipo: 'publicar', datos: {} })).error).toBeNull();
    }
    const lucia = await entrarComo('lucia@prueba.local');
    const a = await lucia.rpc('tomar_encargos');
    expect((a.data as { id: string }[]).map((e) => e.id)).toEqual([ids[0]]);
    const b = await lucia.rpc('tomar_encargos');
    expect((b.data as { id: string }[]).map((e) => e.id)).toEqual([ids[1]]);
    expect((await lucia.rpc('tomar_encargos')).data).toEqual([]);
  });
});
