// Auditoría del modo central (docs/AUDITORIA-modo-central-2026-12-20.md), hallazgos 3, 4 y 10:
// - 3: reinvitar a un clipper quitado le vuelve a poner el check (en_prueba).
// - 4: invitar a un clipper que ya está no le cambia el admin de clippers responsable.
// - 10: no se crean encargos para quien ya no es del cliente, y un exmiembro no lee ni cambia los de ese cliente.
// Fuente de verdad de 20261230000200_equipo_y_encargos.sql.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { clienteServicio, CONTRASENA_PRUEBA, entrarComo, HUGO } from './ayuda.ts';

const ID = {
  navarro: '00000000-0000-4000-a000-000000000003',
  coord: '00000000-0000-4000-a000-000000000004',
  lucia: '00000000-0000-4000-a000-000000000006',
};
const marca = `${Date.now()}`;
const coord2Email = `coord2-${marca}@prueba.local`;
let coord2 = '';
const sufijo = marca.slice(-8);
const ENC = `${'01JENCEXMIEMBRO'}${sufijo}`.padEnd(26, '0').slice(0, 26);

async function membresiaLucia() {
  const { data, error } = await clienteServicio()
    .from('membresia')
    .select('en_prueba, responsable_id, eliminado_en')
    .eq('persona_id', ID.lucia)
    .eq('cliente_id', HUGO)
    .single();
  if (error) throw new Error(error.message);
  return data as { en_prueba: boolean; responsable_id: string | null; eliminado_en: string | null };
}

async function quitarLucia() {
  const { error } = await (await entrarComo('navarro@prueba.local')).rpc('quitar_de_cliente', { persona: ID.lucia, cliente: HUGO });
  expect(error).toBeNull();
}

beforeAll(async () => {
  // Un segundo admin de clippers en Hugo.
  const sb = clienteServicio();
  const { data, error } = await sb.auth.admin.createUser({ email: coord2Email, password: CONTRASENA_PRUEBA, email_confirm: true });
  if (error || !data.user) throw new Error(error?.message ?? 'sin usuario');
  coord2 = data.user.id;
  await sb.from('persona').update({ estado: 'activa' }).eq('id', coord2);
  const m = await sb.from('membresia').insert({ persona_id: coord2, cliente_id: HUGO, rol: 'admin_clippers', en_prueba: false });
  if (m.error) throw new Error(m.error.message);
});

afterAll(async () => {
  const sb = clienteServicio();
  // La semilla queda como estaba.
  await sb.from('encargo').delete().eq('id', ENC);
  await sb
    .from('membresia')
    .update({ eliminado_en: null, rol: 'clipper', en_prueba: false, responsable_id: ID.coord })
    .eq('persona_id', ID.lucia)
    .eq('cliente_id', HUGO);
  if (coord2) await sb.auth.admin.deleteUser(coord2);
});

describe('dar_membresia: en_prueba y responsable', () => {
  it('otro admin de clippers invita a lucía (viva): sigue con su responsable y sin check', async () => {
    const { error } = await (await entrarComo(coord2Email)).rpc('invitar', { email: 'lucia@prueba.local', cliente: HUGO, rol: 'clipper' });
    expect(error).toBeNull();
    expect(await membresiaLucia()).toMatchObject({ en_prueba: false, responsable_id: ID.coord, eliminado_en: null });
  });

  it('reinvitar a lucía tras quitarla: vuelve con check y con el responsable nuevo', async () => {
    await quitarLucia();
    const { error } = await (await entrarComo(coord2Email)).rpc('invitar', { email: 'lucia@prueba.local', cliente: HUGO, rol: 'clipper' });
    expect(error).toBeNull();
    expect(await membresiaLucia()).toMatchObject({ en_prueba: true, responsable_id: coord2, eliminado_en: null });
  });
});

describe('encargos de quien ya no es del cliente', () => {
  beforeAll(async () => {
    const sb = clienteServicio();
    await sb.from('membresia').update({ eliminado_en: null, en_prueba: false, responsable_id: ID.coord }).eq('persona_id', ID.lucia).eq('cliente_id', HUGO);
    const r = await sb.from('encargo').insert({ id: ENC, cliente_id: HUGO, pedido_por: ID.navarro, ejecuta: ID.lucia, tipo: 'publicar', datos: {} });
    if (r.error) throw new Error(r.error.message);
    await quitarLucia();
  });

  it('no se puede crear un encargo para lucía, ya quitada de Hugo', async () => {
    const id = `${'01JENCQUITADA'}${sufijo}`.padEnd(26, '0').slice(0, 26);
    const r = await (await entrarComo('navarro@prueba.local'))
      .from('encargo')
      .insert({ id, cliente_id: HUGO, pedido_por: ID.navarro, ejecuta: ID.lucia, tipo: 'publicar', datos: {} });
    expect(r.error).not.toBeNull();
    const { data } = await clienteServicio().from('encargo').select('id').eq('id', id);
    expect(data).toEqual([]);
  });

  it('lucía (exmiembro) no lee ni cambia el encargo que tenía en Hugo', async () => {
    const lucia = await entrarComo('lucia@prueba.local');
    const leer = await lucia.from('encargo').select('id').eq('id', ENC);
    expect(leer.data ?? []).toEqual([]);
    const cambiar = await lucia.from('encargo').update({ estado: 'hecho' }).eq('id', ENC).select('id');
    expect(cambiar.data ?? []).toEqual([]);
    const { data } = await clienteServicio().from('encargo').select('estado').eq('id', ENC).single();
    expect(data).toEqual({ estado: 'pendiente' });
  });

  it('tomar_encargos no le da a lucía (exmiembro) el encargo pendiente que tenía en Hugo', async () => {
    const r = await (await entrarComo('lucia@prueba.local')).rpc('tomar_encargos');
    expect(r.error).toBeNull();
    expect((r.data as { id: string }[]).map((e) => e.id)).not.toContain(ENC);
    const { data } = await clienteServicio().from('encargo').select('estado').eq('id', ENC).single();
    expect(data).toEqual({ estado: 'pendiente' });
  });
});
