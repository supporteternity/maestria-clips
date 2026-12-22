// Opción a del dueño (21-dic, 20261231000700): el enlace de invitación copiado (función invitar, modo enlace) solo da
// el cliente para el que se sacó. Abrirlo confirma el email, y antes membresias_invitadas daba TODAS las invitaciones
// vivas de ese email: si otro cliente invitaba entre sacar el enlace y abrirlo, quien lo abriera entraba también ahí.
// Ejecutar con candado: bash central/scripts/candado.sh bash -c "cd central && supabase db reset && npx vitest run pruebas/enlace-un-cliente.test.ts"
import { afterAll, describe, expect, it } from 'vitest';
import { clienteAnonimo, clienteServicio, CRIS, entrarComo, HUGO } from './ayuda.ts';

const marca = `${Date.now()}`;
const correo = (n: string) => `euc-${n}-${marca}@prueba.local`;
const usuarios: string[] = [];

afterAll(async () => {
  const sb = clienteServicio();
  for (const id of usuarios) await sb.auth.admin.deleteUser(id);
  await sb.from('solicitud_acceso').delete().like('email', `euc-%-${marca}@prueba.local`);
  await sb.from('enlace_invitacion').delete().like('email', `euc-%-${marca}@prueba.local`);
});

// Lo que hace la función invitar en modo enlace: apunta el cliente del enlace y luego pide el enlace a Auth
// (generate_link de tipo invite crea el usuario sin confirmar).
async function sacarEnlace(email: string, cliente: string): Promise<string> {
  const sb = clienteServicio();
  expect((await sb.from('enlace_invitacion').upsert({ email, cliente_id: cliente })).error).toBeNull();
  const { data, error } = await sb.auth.admin.generateLink({ type: 'invite', email });
  if (error) throw new Error(error.message);
  usuarios.push(data.user.id);
  enlaces.set(data.user.id, data.properties.hashed_token);
  return data.user.id;
}
const enlaces = new Map<string, string>();

const membresias = async (persona: string) =>
  ((await clienteServicio().from('membresia').select('cliente_id, rol').eq('persona_id', persona).is('eliminado_en', null).order('cliente_id')).data ?? []);
// Abrir el enlace sacado (como la persona); sin enlace (createUser, no invitado), confirmar a mano.
// Confirmar a mano a una invitada sin contraseña ya no se puede (invitada_sin_robo, 20261231000900).
const confirmar = (id: string) =>
  enlaces.has(id)
    ? clienteAnonimo().auth.verifyOtp({ token_hash: enlaces.get(id)!, type: 'invite' })
    : clienteServicio().auth.admin.updateUserById(id, { email_confirm: true });
const invitar = async (quien: string, email: string, cliente: string, rol = 'clipper') =>
  expect((await (await entrarComo(quien)).rpc('invitar', { email, cliente, rol })).error).toBeNull();

describe('el enlace copiado solo da su cliente', () => {
  it('otro cliente invita entre sacar el enlace y abrirlo: al abrirlo solo entra en el cliente del enlace', async () => {
    const email = correo('carrera');
    await invitar('navarro@prueba.local', email, HUGO);
    const id = await sacarEnlace(email, HUGO);
    await invitar('fernando@prueba.local', email, CRIS);
    expect((await confirmar(id)).error).toBeNull();
    expect(await membresias(id)).toEqual([{ cliente_id: HUGO, rol: 'clipper' }]);
    // La de CRIS sigue guardada: si de verdad es esa persona, CRIS la vuelve a invitar y entra al momento.
    const quedan = await clienteServicio().from('solicitud_acceso').select('cliente_id').eq('email', email).eq('estado', 'aprobada').is('eliminado_en', null);
    expect(quedan.data!.map((s) => s.cliente_id)).toContain(CRIS);
    // El apunte se gasta al confirmar.
    expect((await clienteServicio().from('enlace_invitacion').select('email').eq('email', email)).data).toEqual([]);
  });

  it('con varias invitaciones en el cliente del enlace, entra en ese cliente (una membresía por cliente)', async () => {
    const email = correo('roles');
    await invitar('navarro@prueba.local', email, HUGO);
    await invitar('fernando@prueba.local', email, HUGO, 'usuario');
    const id = await sacarEnlace(email, HUGO);
    await confirmar(id);
    expect((await membresias(id)).map((m) => m.cliente_id)).toEqual([HUGO]);
  });

  it('vale el último enlace: si se saca otro para otro cliente, manda ese', async () => {
    const email = correo('ultimo');
    await invitar('navarro@prueba.local', email, HUGO);
    await invitar('fernando@prueba.local', email, CRIS);
    const id = await sacarEnlace(email, HUGO);
    expect((await clienteServicio().from('enlace_invitacion').upsert({ email, cliente_id: CRIS })).error).toBeNull();
    await confirmar(id);
    expect(await membresias(id)).toEqual([{ cliente_id: CRIS, rol: 'clipper' }]);
  });

  it('sin enlace copiado (invitación por email) sigue entrando en todas sus invitaciones', async () => {
    const email = correo('email');
    await invitar('navarro@prueba.local', email, HUGO);
    await invitar('fernando@prueba.local', email, CRIS);
    const { data } = await clienteServicio().auth.admin.createUser({ email, password: 'prueba-1234', email_confirm: false });
    usuarios.push(data.user!.id);
    await confirmar(data.user!.id);
    expect((await membresias(data.user!.id)).map((m) => m.cliente_id).sort()).toEqual([CRIS, HUGO].sort());
  });

  it('el apunte del enlace no lo lee ni lo escribe nadie más que la clave de servicio', async () => {
    const anon = clienteAnonimo();
    const navarro = await entrarComo('navarro@prueba.local');
    for (const sb of [anon, navarro]) {
      const { data } = await sb.from('enlace_invitacion').select('email');
      expect(data ?? []).toEqual([]);
      expect((await sb.from('enlace_invitacion').insert({ email: correo('intruso'), cliente_id: HUGO })).error).not.toBeNull();
    }
  });
});
