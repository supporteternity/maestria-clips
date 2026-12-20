// «Pide acceso» con enlace (DECISIONES 3.8) y la invitación por email pendiente (DECISIONES 2.3, opción c).
// - Nadie pide acceso a ciegas: la solicitud solo entra con el código de un enlace que comparte quien gestiona el
//   cliente (admin, director, admin de clippers o superadmin), y se guarda con ESE cliente.
// - estado_pedir_acceso(email, codigo) le dice a la app qué hacer antes de crear la cuenta en Auth:
//   invitacion_pendiente (ya tiene la invitación por email sin abrir: que abra el enlace), con_enlace o sin_enlace.
//   S2-4 (20261224000200): ya no dice «invitado» (era un oráculo para anon de qué emails tienen invitación).
// - aprobar_solicitud no cambia el cliente de una solicitud que ya lo trae.
// Migración: 20261219000100_pedir_acceso_con_enlace.sql.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { clienteAnonimo, clienteServicio, CONTRASENA_PRUEBA, CRIS, entrarComo, HUGO } from './ayuda.ts';

const marca = `${Date.now()}`;
const correo = (n: string) => `pae-${n}-${marca}@prueba.local`;
const usuarios: string[] = [];

afterAll(async () => {
  const sb = clienteServicio();
  for (const id of usuarios) await sb.auth.admin.deleteUser(id);
  await sb.from('solicitud_acceso').delete().like('email', `pae-%-${marca}@prueba.local`);
  await sb.from('enlace_acceso').delete().in('cliente_id', [HUGO, CRIS]);
});

describe('enlace para pedir acceso', () => {
  it('quien gestiona el cliente lo saca (siempre el mismo); un clipper o anon, no', async () => {
    const a = await (await entrarComo('navarro@prueba.local')).rpc('enlace_pedir_acceso', { cliente: HUGO });
    expect(a.error).toBeNull();
    expect(typeof a.data).toBe('string');
    expect((a.data as string).length).toBeGreaterThanOrEqual(24);
    const b = await (await entrarComo('luis@prueba.local')).rpc('enlace_pedir_acceso', { cliente: HUGO });
    expect(b.data).toBe(a.data);
    const clipper = await (await entrarComo('mateo@prueba.local')).rpc('enlace_pedir_acceso', { cliente: HUGO });
    expect(clipper.error?.code).toBe('42501');
    const otro = await (await entrarComo('navarro@prueba.local')).rpc('enlace_pedir_acceso', { cliente: CRIS });
    expect(otro.error?.code).toBe('42501');
    const anon = await clienteAnonimo().rpc('enlace_pedir_acceso', { cliente: HUGO });
    expect(anon.error).not.toBeNull();
  });

  it('nadie lee la tabla de enlaces a mano', async () => {
    const { data } = await (await entrarComo('navarro@prueba.local')).from('enlace_acceso').select('codigo');
    expect(data ?? []).toEqual([]);
    const anon = await clienteAnonimo().from('enlace_acceso').select('codigo');
    expect(anon.data ?? []).toEqual([]);
  });
});

describe('pedir_acceso con el código del enlace', () => {
  it('anon ya no inserta solicitudes a ciegas', async () => {
    const r = await clienteAnonimo().from('solicitud_acceso').insert({ email: correo('ciega'), nombre: 'Ciega' });
    expect(r.error).not.toBeNull();
  });

  it('con código válido la solicitud queda pendiente y con el cliente del enlace; sin código o con uno falso, no', async () => {
    const codigo = (await (await entrarComo('navarro@prueba.local')).rpc('enlace_pedir_acceso', { cliente: HUGO })).data as string;
    const email = correo('con');
    const anon = clienteAnonimo();
    expect((await anon.rpc('estado_pedir_acceso', { email, codigo })).data).toBe('con_enlace');
    expect((await anon.rpc('estado_pedir_acceso', { email, codigo: null })).data).toBe('sin_enlace');
    expect((await anon.rpc('estado_pedir_acceso', { email, codigo: 'falso' })).data).toBe('sin_enlace');
    const mal = await anon.rpc('pedir_acceso', { codigo: 'falso', email, nombre: 'Con' });
    expect(mal.error?.code).toBe('22023');
    const bien = await anon.rpc('pedir_acceso', { codigo, email: email.toUpperCase(), nombre: 'Con' });
    expect(bien.error).toBeNull();
    const { data } = await clienteServicio().from('solicitud_acceso').select('email, estado, cliente_id, rol').eq('email', email);
    expect(data).toEqual([{ email, estado: 'pendiente', cliente_id: HUGO, rol: null }]);
  });

  it('aprobar_solicitud no la mueve a otro cliente', async () => {
    const codigo = (await (await entrarComo('navarro@prueba.local')).rpc('enlace_pedir_acceso', { cliente: HUGO })).data as string;
    const email = correo('mover');
    await clienteAnonimo().rpc('pedir_acceso', { codigo, email, nombre: 'Mover' });
    const { data: s } = await clienteServicio().from('solicitud_acceso').select('id').eq('email', email).single();
    const cris = await entrarComo('fernando@prueba.local');
    const otro = await cris.rpc('aprobar_solicitud', { solicitud: s!.id, cliente: CRIS, rol: 'clipper' });
    expect(otro.error?.code).toBe('22023');
    const bien = await cris.rpc('aprobar_solicitud', { solicitud: s!.id, cliente: HUGO, rol: 'clipper' });
    expect(bien.error).toBeNull();
  });
});

describe('estado_pedir_acceso con invitaciones', () => {
  it('invitación guardada sin cuenta de Auth: sin código, sin_enlace (como cualquier email: no hay oráculo)', async () => {
    const email = correo('guardada');
    await (await entrarComo('navarro@prueba.local')).rpc('invitar', { email, cliente: HUGO, rol: 'clipper' });
    expect((await clienteAnonimo().rpc('estado_pedir_acceso', { email, codigo: null })).data).toBe('sin_enlace');
  });

  it('invitación por email sin abrir: la misma respuesta que un email sin invitación (sin oráculo, 20261225000400)', async () => {
    const email = correo('email');
    await (await entrarComo('navarro@prueba.local')).rpc('invitar', { email, cliente: HUGO, rol: 'clipper' });
    const inv = await clienteServicio().auth.admin.inviteUserByEmail(email);
    expect(inv.error).toBeNull();
    usuarios.push(inv.data.user!.id);
    const anon = clienteAnonimo();
    const codigo = (await (await entrarComo('navarro@prueba.local')).rpc('enlace_pedir_acceso', { cliente: HUGO })).data as string;
    const cualquiera = correo('nadie');
    for (const c of [null, 'x']) {
      expect((await anon.rpc('estado_pedir_acceso', { email, codigo: c })).data).toBe((await anon.rpc('estado_pedir_acceso', { email: cualquiera, codigo: c })).data);
    }
    // Con el enlace del cliente: no se deja crear la cuenta en Auth (abriría sesión en la invitada) → sin_enlace.
    expect((await anon.rpc('estado_pedir_acceso', { email: email.toUpperCase(), codigo })).data).toBe('sin_enlace');
    await clienteServicio().auth.admin.updateUserById(inv.data.user!.id, { password: CONTRASENA_PRUEBA });
    expect((await anon.rpc('estado_pedir_acceso', { email, codigo })).data).toBe('con_enlace');
  });

});

// B4 (auditoría 20-dic, §6): pedir_acceso se llama sin sesión. No repite una solicitud pendiente del mismo email en el
// mismo cliente (responde igual, sin decir si ya estaba) y tiene un tope de 20 solicitudes por cliente en 24 h.
describe('pedir_acceso con freno', () => {
  const TOPE = `PAETOPE${marca}`.slice(0, 26);
  let codigo = '';
  beforeAll(async () => {
    const s = clienteServicio();
    const c = await s.from('cliente').insert({ id: TOPE, nombre: 'Tope' });
    if (c.error) throw new Error(c.error.message);
    const e = await s.from('enlace_acceso').insert({ cliente_id: TOPE }).select('codigo').single();
    if (e.error) throw new Error(e.error.message);
    codigo = (e.data as { codigo: string }).codigo;
  });
  afterAll(async () => {
    const s = clienteServicio();
    await s.from('solicitud_acceso').delete().eq('cliente_id', TOPE);
    await s.from('cliente').delete().eq('id', TOPE);
  });

  it('la misma solicitud pendiente (mismo email y cliente) no se repite, y responde igual', async () => {
    const anon = clienteAnonimo();
    const email = correo('doble');
    expect((await anon.rpc('pedir_acceso', { codigo, email, nombre: 'Doble' })).error).toBeNull();
    expect((await anon.rpc('pedir_acceso', { codigo, email: email.toUpperCase(), nombre: 'Doble otra vez' })).error).toBeNull();
    const { data } = await clienteServicio().from('solicitud_acceso').select('id').eq('email', email);
    expect(data).toHaveLength(1);
  });

  it('tope de 20 por cliente y día: luego, error claro para cualquier email (también uno ya pendiente)', async () => {
    const anon = clienteAnonimo();
    for (let i = 2; i <= 20; i++) {
      const r = await anon.rpc('pedir_acceso', { codigo, email: correo(`tope${i}`), nombre: `Tope ${i}` });
      expect(r.error).toBeNull();
    }
    const nueva = await anon.rpc('pedir_acceso', { codigo, email: correo('tope21'), nombre: 'Tope 21' });
    expect(nueva.error?.code).toBe('22023');
    expect(nueva.error?.message).toMatch(/demasiadas solicitudes/i);
    const repetida = await anon.rpc('pedir_acceso', { codigo, email: correo('doble'), nombre: 'Doble' });
    expect(repetida.error).toEqual(nueva.error);
    const { count } = await clienteServicio().from('solicitud_acceso').select('id', { count: 'exact', head: true }).eq('cliente_id', TOPE);
    expect(count).toBe(20);
  });
});
