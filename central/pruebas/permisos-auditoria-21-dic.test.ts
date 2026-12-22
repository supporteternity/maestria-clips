// Auditoría de la app 21-dic, tanda A (20261231000800_permisos_auditoria.sql):
// · M1: un admin de clippers solo quita del cliente a sus clippers (si no, lo quita y lo reinvita como suyo).
// · M2: el clipper no cambia el «usuario» de su cuenta, y publicaciones_de_cuenta(_con_feed) no cruza por usuario con
//   cuentas de otro cliente.
// · M3: el admin de un cliente no lo borra (eliminado_en) ni le cambia el id; el superadmin sí.
// · L7: metas_hoy solo cuenta la actividad en los clientes donde quien llama ve a esa persona.
// Revisión (20261231000900_permisos_auditoria_revision.sql):
// · M2: tampoco cruza con otro cliente por el mismo zernio_cuenta_id (es texto libre que pone cualquier gestor).
// · El admin de clippers no se asigna (ni asigna a otro) la cuenta del clipper de otro admin de clippers.
// · L8: el registro (signUp) sobre una invitación por email sin abrir falla en la base (no se queda con la cuenta ni el
//   rol), y estado_pedir_acceso ya no lo distingue: con código válido, con_enlace para cualquier email.
// Ejecutar con candado: bash central/scripts/candado.sh bash -c "cd central && supabase db reset && npx vitest run pruebas/permisos-auditoria-21-dic.test.ts"
import { afterAll, describe, expect, it } from 'vitest';
import { clienteAnonimo, clienteServicio, CRIS, entrarComo, HUGO } from './ayuda.ts';

const ID = {
  coord: '00000000-0000-4000-a000-000000000004',
  mateo: '00000000-0000-4000-a000-000000000005',
  lucia: '00000000-0000-4000-a000-000000000006',
  ana: '00000000-0000-4000-a000-000000000007',
};
const CUENTA_MATEO = '01JCUENTAHUGOMATEO0000000';
const CUENTA_LUCIA = '01JCUENTAHUGOLUCIA0000000';
const CUENTA_CRIS_ANA = '01JCUENTACRISANA00000000';
const usuarios: string[] = [];
const PUB_DE_CRIS = '01JPUBCRISANA0000000000';
const EVENTO = '01JEVPERMISOS21DIC0000000';

afterAll(async () => {
  const sb = clienteServicio();
  await sb.from('membresia').delete().eq('persona_id', ID.ana).eq('cliente_id', HUGO);
  await sb.from('membresia').update({ eliminado_en: null }).in('persona_id', [ID.mateo, ID.lucia]).eq('cliente_id', HUGO);
  await sb.from('cuenta_social').update({ usuario: 'hugo.clips.mateo', zernio_cuenta_id: null }).eq('id', CUENTA_MATEO);
  await sb.from('cliente').update({ eliminado_en: null, nombre: 'Hugo · Digital Guidance' }).eq('id', HUGO);
  await sb.from('evento_clip').delete().eq('id', EVENTO);
  await sb.from('cuenta_social').update({ clipper_id: ID.lucia }).eq('id', CUENTA_LUCIA);
  await sb.from('cuenta_social').update({ zernio_cuenta_id: null }).eq('id', CUENTA_CRIS_ANA);
  for (const id of usuarios) await sb.auth.admin.deleteUser(id);
  await sb.from('solicitud_acceso').delete().like('email', 'pa21-%@prueba.local');
});

describe('M1 · el admin de clippers solo quita a sus clippers', () => {
  it('Ana (admin de clippers de Hugo) no quita a Lucía, que es de Coord', async () => {
    const sb = clienteServicio();
    expect((await sb.from('membresia').insert({ persona_id: ID.ana, cliente_id: HUGO, rol: 'admin_clippers' })).error).toBeNull();
    const ana = await entrarComo('ana@prueba.local');
    const { error } = await ana.rpc('quitar_de_cliente', { persona: ID.lucia, cliente: HUGO });
    expect(error?.code).toBe('42501');
    const { data } = await sb.from('membresia').select('eliminado_en, responsable_id').eq('persona_id', ID.lucia).eq('cliente_id', HUGO).single();
    expect(data).toEqual({ eliminado_en: null, responsable_id: ID.coord });
    await sb.from('membresia').delete().eq('persona_id', ID.ana).eq('cliente_id', HUGO);
  });

  it('Coord sí quita a Mateo, que es suyo', async () => {
    const coord = await entrarComo('coord@prueba.local');
    expect((await coord.rpc('quitar_de_cliente', { persona: ID.mateo, cliente: HUGO })).error).toBeNull();
    await clienteServicio().from('membresia').update({ eliminado_en: null }).eq('persona_id', ID.mateo).eq('cliente_id', HUGO);
  });
});

describe('M2 · el usuario de una cuenta no se usa para ver otro cliente', () => {
  it('Mateo (clipper) no cambia el usuario de su cuenta', async () => {
    const mateo = await entrarComo('mateo@prueba.local');
    const { error } = await mateo.from('cuenta_social').update({ usuario: 'fernando.clips.ana' }).eq('id', CUENTA_MATEO);
    expect(error?.code).toBe('42501');
  });

  it('con el usuario de una cuenta de otro cliente, publicaciones_de_cuenta(_con_feed) no da sus publicaciones', async () => {
    // Como si el renombre ya hubiera pasado antes (o lo hubiera hecho dirección por error).
    await clienteServicio().from('cuenta_social').update({ usuario: 'fernando.clips.ana', zernio_cuenta_id: 'zr_mateo' }).eq('id', CUENTA_MATEO);
    const mateo = await entrarComo('mateo@prueba.local');
    for (const fn of ['publicaciones_de_cuenta', 'publicaciones_de_cuenta_con_feed']) {
      const { data, error } = await mateo.rpc(fn, { cuenta: CUENTA_MATEO, desde: '2000-01-01T00:00:00Z' });
      expect(error).toBeNull();
      const ids = (data as { id: string }[]).map((p) => p.id);
      expect(ids).toContain('01JPUBHUGOMATEO000000000');
      expect(ids).not.toContain(PUB_DE_CRIS);
    }
    await clienteServicio().from('cuenta_social').update({ usuario: 'hugo.clips.mateo', zernio_cuenta_id: null }).eq('id', CUENTA_MATEO);
  });
});

describe('M3 · el admin no borra su cliente', () => {
  it('Luis (admin de Hugo) no cambia eliminado_en ni id, pero sí el nombre', async () => {
    const luis = await entrarComo('luis@prueba.local');
    expect((await luis.from('cliente').update({ eliminado_en: new Date().toISOString() }).eq('id', HUGO)).error?.code).toBe('42501');
    expect((await luis.from('cliente').update({ id: '01JCJ0HNOTRO00000000000000' }).eq('id', HUGO)).error?.code).toBe('42501');
    expect((await luis.from('cliente').update({ nombre: 'Hugo (prueba)' }).eq('id', HUGO)).error).toBeNull();
    const { data } = await clienteServicio().from('cliente').select('id, nombre, eliminado_en').eq('id', HUGO).single();
    expect(data).toEqual({ id: HUGO, nombre: 'Hugo (prueba)', eliminado_en: null });
    await clienteServicio().from('cliente').update({ nombre: 'Hugo · Digital Guidance' }).eq('id', HUGO);
  });

  it('el superadmin sí lo borra y lo recupera', async () => {
    const fernando = await entrarComo('fernando@prueba.local');
    expect((await fernando.from('cliente').update({ eliminado_en: new Date().toISOString() }).eq('id', HUGO)).error).toBeNull();
    expect((await fernando.from('cliente').update({ eliminado_en: null }).eq('id', HUGO)).error).toBeNull();
  });
});

describe('L7 · metas_hoy solo cuenta lo de los clientes donde se ve a esa persona', () => {
  it('Luis invita a Ana (clipper de Fernando) a Hugo y no ve lo que editó hoy en Fernando', async () => {
    const sb = clienteServicio();
    const r = await sb.from('evento_clip').insert({ id: EVENTO, cliente_id: CRIS, persona_id: ID.ana, clip_id: 'clipPermisos21', tipo: 'editado', ocurrido_en: new Date().toISOString() });
    expect(r.error).toBeNull();
    const ana = await entrarComo('ana@prueba.local');
    const suyas = await ana.rpc('metas_hoy', { persona: ID.ana, zona: 'UTC' });
    expect((suyas.data as { clips: number }[])[0].clips).toBeGreaterThanOrEqual(1);

    const luis = await entrarComo('luis@prueba.local');
    expect((await luis.rpc('invitar', { email: 'ana@prueba.local', cliente: HUGO, rol: 'usuario' })).error).toBeNull();
    const { data, error } = await luis.rpc('metas_hoy', { persona: ID.ana, zona: 'UTC' });
    expect(error).toBeNull();
    expect((data as { clips: number; trials: number }[])[0]).toMatchObject({ clips: 0, trials: 0 });
  });
});

describe('revisión M2 · el mismo id de Zernio no cruza con otro cliente', () => {
  it('Coord copia en la cuenta de Mateo el id de Zernio de una cuenta de Fernando y no ve sus publicaciones', async () => {
    expect((await clienteServicio().from('cuenta_social').update({ zernio_cuenta_id: 'zr_ana' }).eq('id', CUENTA_CRIS_ANA)).error).toBeNull();
    const coord = await entrarComo('coord@prueba.local');
    expect((await coord.from('cuenta_social').update({ zernio_cuenta_id: 'zr_ana' }).eq('id', CUENTA_MATEO)).error).toBeNull();
    for (const fn of ['publicaciones_de_cuenta', 'publicaciones_de_cuenta_con_feed']) {
      const { data, error } = await coord.rpc(fn, { cuenta: CUENTA_MATEO, desde: '2000-01-01T00:00:00Z' });
      expect(error).toBeNull();
      expect((data as { id: string }[]).map((p) => p.id)).not.toContain(PUB_DE_CRIS);
    }
    await clienteServicio().from('cuenta_social').update({ zernio_cuenta_id: null }).in('id', [CUENTA_MATEO, CUENTA_CRIS_ANA]);
  });
});

describe('revisión · el admin de clippers no toma la cuenta del clipper de otro', () => {
  it('Ana (admin de clippers de Hugo) no se asigna la cuenta de Lucía (de Coord), ni se la da a otro', async () => {
    const sb = clienteServicio();
    await sb.from('membresia').delete().eq('persona_id', ID.ana).eq('cliente_id', HUGO);
    expect((await sb.from('membresia').insert({ persona_id: ID.ana, cliente_id: HUGO, rol: 'admin_clippers' })).error).toBeNull();
    const ana = await entrarComo('ana@prueba.local');
    expect((await ana.from('cuenta_social').update({ clipper_id: ID.ana }).eq('id', CUENTA_LUCIA)).error?.code).toBe('42501');
    expect((await ana.from('cuenta_social').update({ clipper_id: ID.mateo }).eq('id', CUENTA_LUCIA)).error?.code).toBe('42501');
    const { data } = await sb.from('cuenta_social').select('clipper_id').eq('id', CUENTA_LUCIA).single();
    expect(data).toEqual({ clipper_id: ID.lucia });
    await sb.from('membresia').delete().eq('persona_id', ID.ana).eq('cliente_id', HUGO);
  });

  it('Coord sí pasa la cuenta de Lucía a Mateo (los dos son suyos)', async () => {
    const coord = await entrarComo('coord@prueba.local');
    expect((await coord.from('cuenta_social').update({ clipper_id: ID.mateo }).eq('id', CUENTA_LUCIA)).error).toBeNull();
    await clienteServicio().from('cuenta_social').update({ clipper_id: ID.lucia }).eq('id', CUENTA_LUCIA);
  });
});

describe('L8 · registrarse sobre una invitación por email sin abrir', () => {
  it('signUp con la clave anon falla, no abre sesión ni da el rol invitado', async () => {
    const email = `pa21-l8-${Date.now()}@prueba.local`;
    const luis = await entrarComo('luis@prueba.local');
    expect((await luis.rpc('invitar', { email, cliente: HUGO, rol: 'director' })).error).toBeNull();
    const inv = await clienteServicio().auth.admin.inviteUserByEmail(email);
    expect(inv.error).toBeNull();
    usuarios.push(inv.data.user!.id);
    const alta = await clienteAnonimo().auth.signUp({ email, password: 'Atacante-12345' });
    expect(alta.error).not.toBeNull();
    expect(alta.data.session).toBeNull();
    const m = await clienteServicio().from('membresia').select('rol').eq('persona_id', inv.data.user!.id).is('eliminado_en', null);
    expect(m.data).toEqual([]);
    const u = await clienteServicio().auth.admin.getUserById(inv.data.user!.id);
    expect(u.data.user?.email_confirmed_at ?? null).toBeNull();
  });

  it('abrir la invitación y luego poner la contraseña sigue funcionando', async () => {
    const email = `pa21-l8ok-${Date.now()}@prueba.local`;
    const luis = await entrarComo('luis@prueba.local');
    expect((await luis.rpc('invitar', { email, cliente: HUGO, rol: 'director' })).error).toBeNull();
    const { data, error } = await clienteServicio().auth.admin.generateLink({ type: 'invite', email });
    expect(error).toBeNull();
    usuarios.push(data.user.id);
    const anon = clienteAnonimo();
    const v = await anon.auth.verifyOtp({ token_hash: data.properties.hashed_token, type: 'invite' });
    expect(v.error).toBeNull();
    expect((await anon.auth.updateUser({ password: 'Invitada-12345' })).error).toBeNull();
    const m = await clienteServicio().from('membresia').select('rol').eq('persona_id', data.user.id).is('eliminado_en', null);
    expect(m.data).toEqual([{ rol: 'director' }]);
  });

  it('estado_pedir_acceso responde igual para un email invitado sin abrir y para cualquier otro', async () => {
    const email = `pa21-l8e-${Date.now()}@prueba.local`;
    const luis = await entrarComo('luis@prueba.local');
    expect((await luis.rpc('invitar', { email, cliente: HUGO, rol: 'clipper' })).error).toBeNull();
    const inv = await clienteServicio().auth.admin.inviteUserByEmail(email);
    usuarios.push(inv.data.user!.id);
    const codigo = (await luis.rpc('enlace_pedir_acceso', { cliente: HUGO })).data as string;
    const anon = clienteAnonimo();
    expect((await anon.rpc('estado_pedir_acceso', { email, codigo })).data).toBe('con_enlace');
    expect((await anon.rpc('estado_pedir_acceso', { email: `pa21-nadie-${Date.now()}@prueba.local`, codigo })).data).toBe('con_enlace');
  });
});
