// F2 (oleada 2, agente 61): crear clientes, cambiar y quitar gente del equipo, rechazar solicitudes y «Pide acceso».
// Llaman al servidor sin la app: la RLS y las funciones son la barrera que vale.
import { afterAll, describe, expect, it } from 'vitest';
import { clienteAnonimo, clienteServicio, CONTRASENA_PRUEBA, entrarComo, HUGO } from './ayuda.ts';

const ID = {
  luis: '00000000-0000-4000-a000-000000000002',
  navarro: '00000000-0000-4000-a000-000000000003',
  mateo: '00000000-0000-4000-a000-000000000005',
  lucia: '00000000-0000-4000-a000-000000000006',
};
const marca = `${Date.now()}`;
const correo = (n: string) => `${n}-${marca}@prueba.local`;
const clientesCreados: string[] = [];
const usuariosCreados: string[] = [];

afterAll(async () => {
  const sb = clienteServicio();
  // La semilla queda como estaba.
  await sb.from('membresia').update({ eliminado_en: null, rol: 'clipper' }).eq('persona_id', ID.mateo).eq('cliente_id', HUGO);
  await sb.from('membresia').update({ rol: 'admin' }).eq('persona_id', ID.luis).eq('cliente_id', HUGO);
  for (const id of clientesCreados) await sb.from('cliente').delete().eq('id', id);
  for (const id of usuariosCreados) await sb.auth.admin.deleteUser(id);
  await sb.from('solicitud_acceso').delete().like('email', `%-${marca}@prueba.local`);
});

describe('crear_cliente', () => {
  it('fernando (superadmin) crea un cliente y recibe su id', async () => {
    const sb = await entrarComo('fernando@prueba.local');
    const { data, error } = await sb.rpc('crear_cliente', { nombre: `  Cliente ${marca} ` });
    expect(error).toBeNull();
    expect(typeof data).toBe('string');
    clientesCreados.push(data as string);
    const { data: c } = await clienteServicio().from('cliente').select('nombre').eq('id', data).single();
    expect(c!.nombre).toBe(`Cliente ${marca}`);
  });

  it('luis (admin) no crea clientes: 42501', async () => {
    const sb = await entrarComo('luis@prueba.local');
    const { error } = await sb.rpc('crear_cliente', { nombre: 'Otro' });
    expect(error?.code).toBe('42501');
  });

  it('sin nombre: 22023', async () => {
    const sb = await entrarComo('fernando@prueba.local');
    const { error } = await sb.rpc('crear_cliente', { nombre: '   ' });
    expect(error?.code).toBe('22023');
  });

  it('anon no puede llamarla', async () => {
    const { error } = await clienteAnonimo().rpc('crear_cliente', { nombre: 'X' });
    expect(error).not.toBeNull();
  });
});

describe('invitar a quien ya está: no se baja a nadie por encima de ti', () => {
  it('navarro (director) no puede «invitar» a luis (admin) como clipper: 42501 y luis sigue admin', async () => {
    const sb = await entrarComo('navarro@prueba.local');
    const { error } = await sb.rpc('invitar', { email: 'luis@prueba.local', cliente: HUGO, rol: 'clipper' });
    expect(error?.code).toBe('42501');
    const { data } = await clienteServicio().from('membresia').select('rol').eq('persona_id', ID.luis).eq('cliente_id', HUGO).single();
    expect(data!.rol).toBe('admin');
  });

  it('navarro vuelve a invitar a lucía como clipper: sin cambios ni error', async () => {
    const sb = await entrarComo('navarro@prueba.local');
    const { error } = await sb.rpc('invitar', { email: 'lucia@prueba.local', cliente: HUGO, rol: 'clipper' });
    expect(error).toBeNull();
  });
});

describe('quitar_de_cliente', () => {
  it('mateo (clipper) no quita a lucía: 42501', async () => {
    const sb = await entrarComo('mateo@prueba.local');
    const { error } = await sb.rpc('quitar_de_cliente', { persona: ID.lucia, cliente: HUGO });
    expect(error?.code).toBe('42501');
  });

  it('navarro (director) no quita a luis (admin): 42501', async () => {
    const sb = await entrarComo('navarro@prueba.local');
    const { error } = await sb.rpc('quitar_de_cliente', { persona: ID.luis, cliente: HUGO });
    expect(error?.code).toBe('42501');
  });

  it('nadie se quita a sí mismo: 22023', async () => {
    const sb = await entrarComo('navarro@prueba.local');
    const { error } = await sb.rpc('quitar_de_cliente', { persona: ID.navarro, cliente: HUGO });
    expect(error?.code).toBe('22023');
  });

  it('navarro quita a mateo: su membresía queda borrada (suave) y mateo ya no ve Hugo', async () => {
    const sb = await entrarComo('navarro@prueba.local');
    const { error } = await sb.rpc('quitar_de_cliente', { persona: ID.mateo, cliente: HUGO });
    expect(error).toBeNull();
    const { data } = await clienteServicio().from('membresia').select('eliminado_en').eq('persona_id', ID.mateo).eq('cliente_id', HUGO).single();
    expect(data!.eliminado_en).not.toBeNull();
    const { data: rol } = await (await entrarComo('mateo@prueba.local')).rpc('rol_en', { cliente: HUGO });
    expect(rol).toBeNull();
  });

  it('quitar a quien ya no está: P0002', async () => {
    const sb = await entrarComo('navarro@prueba.local');
    const { error } = await sb.rpc('quitar_de_cliente', { persona: ID.mateo, cliente: HUGO });
    expect(error?.code).toBe('P0002');
  });
});

describe('Pide acceso y rechazar_solicitud', () => {
  // DECISIONES 3.8: se pide acceso con el código del enlace que comparte quien gestiona el cliente.
  const codigoHugo = async () => (await (await entrarComo('navarro@prueba.local')).rpc('enlace_pedir_acceso', { cliente: HUGO })).data as string;

  it('alguien se registra y pide acceso: no entra (pendiente) hasta que lo aprueban', async () => {
    const email = correo('nuevo');
    const anon = clienteAnonimo();
    const alta = await anon.auth.signUp({ email, password: CONTRASENA_PRUEBA, options: { data: { nombre: 'Nuevo' } } });
    expect(alta.error).toBeNull();
    usuariosCreados.push(alta.data.user!.id);
    const pide = await clienteAnonimo().rpc('pedir_acceso', { codigo: await codigoHugo(), email, nombre: 'Nuevo' });
    expect(pide.error).toBeNull();
    const sb = clienteServicio();
    const { data: p } = await sb.from('persona').select('estado').eq('id', alta.data.user!.id).single();
    expect(p!.estado).toBe('pendiente');
    const { data: s } = await sb.from('solicitud_acceso').select('id, estado').eq('email', email).single();
    expect(s!.estado).toBe('pendiente');
    const aprobar = await (await entrarComo('luis@prueba.local')).rpc('aprobar_solicitud', { solicitud: s!.id, cliente: HUGO, rol: 'usuario' });
    expect(aprobar.error).toBeNull();
    const { data: p2 } = await sb.from('persona').select('estado').eq('id', alta.data.user!.id).single();
    expect(p2!.estado).toBe('activa');
  });

  it('un clipper no rechaza solicitudes: 42501; un director sí', async () => {
    const email = correo('rechazo');
    await clienteAnonimo().rpc('pedir_acceso', { codigo: await codigoHugo(), email, nombre: 'Rechazo' });
    const { data: s } = await clienteServicio().from('solicitud_acceso').select('id').eq('email', email).single();
    const mal = await (await entrarComo('lucia@prueba.local')).rpc('rechazar_solicitud', { solicitud: s!.id });
    expect(mal.error?.code).toBe('42501');
    const bien = await (await entrarComo('navarro@prueba.local')).rpc('rechazar_solicitud', { solicitud: s!.id });
    expect(bien.error).toBeNull();
    const { data: s2 } = await clienteServicio().from('solicitud_acceso').select('estado').eq('id', s!.id).single();
    expect(s2!.estado).toBe('rechazada');
    const otra = await (await entrarComo('navarro@prueba.local')).rpc('rechazar_solicitud', { solicitud: s!.id });
    expect(otra.error?.code).toBe('22023');
  });
});
