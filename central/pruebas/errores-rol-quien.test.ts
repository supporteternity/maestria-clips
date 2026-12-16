// C6 (auditoría v2 de la tarde, §9): Errores con Rol y Quién, como Logs, contra el Supabase LOCAL.
// `error_app` no tenía columnas de rol ni de autor: la pantalla Errores del modo central no podía enseñarlos.
// Ahora (migración 20261220000400) tiene rol, quien y clave_nombre, y los fija el servidor igual que `actividad` (C1):
//   · con sesión (authenticated): rol = rol_en(cliente) (sin cliente: superadmin o null), clave_nombre null y quien
//     solo uno de los canales conocidos (si no, «persona»);
//   · service_role (el MCP, metricas-hora): se respeta lo que manda; sin quien, «sistema»; sin rol, el de la persona en
//     ese cliente.
import { afterAll, describe, expect, it } from 'vitest';
import { clienteServicio, CRIS, entrarComo, HUGO } from './ayuda.ts';

const ID = {
  fernando: '00000000-0000-4000-a000-000000000001',
  navarro: '00000000-0000-4000-a000-000000000003',
  mateo: '00000000-0000-4000-a000-000000000005',
};

const creados: string[] = [];
afterAll(async () => {
  const sb = clienteServicio();
  for (const id of creados.reverse()) await sb.from('error_app').delete().eq('id', id);
});

function nuevoId(prefijo: string): string {
  return `${prefijo}${Date.now()}${Math.floor(Math.random() * 1e6)}`.slice(0, 26).padEnd(26, '0');
}

async function leer(id: string) {
  const { data, error } = await clienteServicio().from('error_app').select('cliente_id, persona_id, rol, quien, clave_nombre').eq('id', id).single();
  if (error) throw new Error(error.message);
  return data;
}

const error = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  cliente_id: HUGO,
  persona_id: ID.mateo,
  sitio: 'trabajo.render',
  texto: 'ffmpeg no encontrado',
  ...extra,
});

describe('error_app: rol y quién los fija el servidor', () => {
  it('con sesión: el rol es el suyo en ese cliente y clave_nombre se borra, aunque mande otros (upsert de la bandeja)', async () => {
    const mateo = await entrarComo('mateo@prueba.local');
    const id = nuevoId('01JERRROL');
    const r = await mateo.from('error_app').upsert(error(id, { rol: 'superadmin', clave_nombre: 'Clave de Fernando' }), { ignoreDuplicates: true });
    expect(r.error).toBeNull();
    creados.push(id);
    expect(await leer(id)).toEqual({ cliente_id: HUGO, persona_id: ID.mateo, rol: 'clipper', quien: 'persona', clave_nombre: null });
  });

  it('quien: un canal conocido se respeta (claude_cli); un nombre inventado o nada queda en «persona»', async () => {
    const navarro = await entrarComo('navarro@prueba.local');
    const cli = nuevoId('01JERRCLI');
    expect((await navarro.from('error_app').insert(error(cli, { persona_id: ID.navarro, quien: 'claude_cli' }))).error).toBeNull();
    creados.push(cli);
    expect(await leer(cli)).toMatchObject({ rol: 'director', quien: 'claude_cli' });
    const falso = nuevoId('01JERRFALSO');
    expect((await navarro.from('error_app').insert(error(falso, { persona_id: ID.navarro, quien: 'Fernando (superadmin)' }))).error).toBeNull();
    creados.push(falso);
    expect(await leer(falso)).toMatchObject({ rol: 'director', quien: 'persona' });
  });

  it('sin cliente: mateo sin rol; el superadmin, superadmin; y en un cliente cualquiera, superadmin', async () => {
    const mateo = await entrarComo('mateo@prueba.local');
    const sin = nuevoId('01JERRNULL');
    expect((await mateo.from('error_app').insert(error(sin, { cliente_id: null, rol: 'admin' }))).error).toBeNull();
    creados.push(sin);
    expect(await leer(sin)).toMatchObject({ cliente_id: null, rol: null, quien: 'persona' });

    const fernando = await entrarComo('fernando@prueba.local');
    const enCris = nuevoId('01JERRCRIS');
    expect((await fernando.from('error_app').insert(error(enCris, { cliente_id: CRIS, persona_id: ID.fernando }))).error).toBeNull();
    creados.push(enCris);
    expect(await leer(enCris)).toMatchObject({ cliente_id: CRIS, rol: 'superadmin' });
  });

  it('service_role (metricas-hora): sin quien, «sistema», y sin rol, el de la persona en ese cliente', async () => {
    const id = nuevoId('01JERRSIS');
    const r = await clienteServicio().from('error_app').insert({ id, cliente_id: HUGO, persona_id: ID.navarro, sitio: 'metricas-hora', texto: '401', codigo: 'zernio_401' });
    expect(r.error).toBeNull();
    creados.push(id);
    expect(await leer(id)).toEqual({ cliente_id: HUGO, persona_id: ID.navarro, rol: 'director', quien: 'sistema', clave_nombre: null });
  });

  it('service_role (el MCP): lo que manda se respeta, con su clave', async () => {
    const id = nuevoId('01JERRMCP');
    const r = await clienteServicio().from('error_app').insert(error(id, { persona_id: ID.navarro, rol: 'director', quien: 'claude_mcp', clave_nombre: 'Portátil de Navarro' }));
    expect(r.error).toBeNull();
    creados.push(id);
    expect(await leer(id)).toEqual({ cliente_id: HUGO, persona_id: ID.navarro, rol: 'director', quien: 'claude_mcp', clave_nombre: 'Portátil de Navarro' });
  });

  it('con sesión no se puede cambiar el rol ni el quién de un error ya escrito (solo arreglado_en)', async () => {
    const mateo = await entrarComo('mateo@prueba.local');
    const id = nuevoId('01JERRUPD');
    expect((await mateo.from('error_app').insert(error(id))).error).toBeNull();
    creados.push(id);
    const fernando = await entrarComo('fernando@prueba.local');
    const r = await fernando.from('error_app').update({ rol: 'superadmin', quien: 'sistema' }).eq('id', id);
    expect(r.error?.code).toBe('42501');
    expect(await leer(id)).toMatchObject({ rol: 'clipper', quien: 'persona' });
  });
});
