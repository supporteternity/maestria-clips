// Auditoría 17-dic · S2-4 y S2-5 (20261224000200): una invitación solo da la membresía con el email confirmado (quien
// se registra con el email de otro no entra), caduca a los 14 días y quien gestiona el cliente la puede anular.
// Ejecutar con candado: bash central/scripts/candado.sh bash -c "cd central && supabase db reset && npx vitest run pruebas/altas-confirmadas.test.ts"
import { afterAll, describe, expect, it } from 'vitest';
import { clienteServicio, CONTRASENA_PRUEBA, entrarComo, HUGO } from './ayuda.ts';

const marca = `${Date.now()}`;
const correo = (n: string) => `alc-${n}-${marca}@prueba.local`;
const usuarios: string[] = [];

afterAll(async () => {
  const sb = clienteServicio();
  for (const id of usuarios) await sb.auth.admin.deleteUser(id);
  await sb.from('solicitud_acceso').delete().like('email', `alc-%-${marca}@prueba.local`);
});

async function alta(email: string, confirmado: boolean): Promise<string> {
  const { data, error } = await clienteServicio().auth.admin.createUser({ email, password: CONTRASENA_PRUEBA, email_confirm: confirmado });
  if (error) throw new Error(error.message);
  usuarios.push(data.user!.id);
  return data.user!.id;
}

const membresias = async (persona: string) =>
  ((await clienteServicio().from('membresia').select('cliente_id, rol').eq('persona_id', persona).is('eliminado_en', null)).data ?? []);

const confirmar = (id: string) => clienteServicio().auth.admin.updateUserById(id, { email_confirm: true });

describe('S2-4 · la membresía llega con el email confirmado', () => {
  it('invitado que se registra sin confirmar: persona sí, membresía no; al confirmar, entra', async () => {
    const email = correo('sin');
    expect((await (await entrarComo('navarro@prueba.local')).rpc('invitar', { email, cliente: HUGO, rol: 'clipper' })).error).toBeNull();
    const id = await alta(email, false);
    expect((await clienteServicio().from('persona').select('id').eq('id', id)).data).toHaveLength(1);
    expect(await membresias(id)).toEqual([]);
    expect((await confirmar(id)).error).toBeNull();
    expect(await membresias(id)).toEqual([{ cliente_id: HUGO, rol: 'clipper' }]);
  });

  it('con el email ya confirmado al crear (local sin confirmaciones), entra al momento', async () => {
    const email = correo('con');
    await (await entrarComo('navarro@prueba.local')).rpc('invitar', { email, cliente: HUGO, rol: 'clipper' });
    const id = await alta(email, true);
    expect(await membresias(id)).toEqual([{ cliente_id: HUGO, rol: 'clipper' }]);
  });

  it('invitar a una persona que existe sin confirmar no le da la membresía hasta que confirma', async () => {
    const email = correo('existe');
    const id = await alta(email, false);
    expect((await (await entrarComo('navarro@prueba.local')).rpc('invitar', { email, cliente: HUGO, rol: 'clipper' })).error).toBeNull();
    expect(await membresias(id)).toEqual([]);
    await confirmar(id);
    expect(await membresias(id)).toEqual([{ cliente_id: HUGO, rol: 'clipper' }]);
  });
});

describe('S2-5 · invitaciones que caducan y se anulan', () => {
  it('una invitación de hace más de 14 días ya no da la membresía', async () => {
    const email = correo('vieja');
    await (await entrarComo('navarro@prueba.local')).rpc('invitar', { email, cliente: HUGO, rol: 'clipper' });
    const hace15 = new Date(Date.now() - 15 * 86_400_000).toISOString();
    expect((await clienteServicio().from('solicitud_acceso').update({ creado_en: hace15 }).eq('email', email)).error).toBeNull();
    const id = await alta(email, true);
    expect(await membresias(id)).toEqual([]);
  });

  it('el director anula una invitación aprobada; un clipper no; anulada no da membresía', async () => {
    const email = correo('anular');
    await (await entrarComo('navarro@prueba.local')).rpc('invitar', { email, cliente: HUGO, rol: 'clipper' });
    const { data: s } = await clienteServicio().from('solicitud_acceso').select('id').eq('email', email).single();
    expect((await (await entrarComo('mateo@prueba.local')).rpc('anular_invitacion', { solicitud: s!.id })).error?.code).toBe('42501');
    expect((await (await entrarComo('navarro@prueba.local')).rpc('anular_invitacion', { solicitud: s!.id })).error).toBeNull();
    const id = await alta(email, true);
    expect(await membresias(id)).toEqual([]);
  });
});
