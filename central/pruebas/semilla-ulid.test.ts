import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CRIS, HUGO } from './ayuda.ts';

// El id del cliente llega a los motores como marca_id: tiene que pasar el patrón de
// motores/comun/esquemas/entrada.schema.json y ser un ULID de verdad (Crockford base32, sin I, L, O ni U).
const raiz = new URL('../../', import.meta.url);
const semilla = readFileSync(new URL('central/supabase/seed.sql', raiz), 'utf8');
const esquema = JSON.parse(readFileSync(new URL('motores/comun/esquemas/entrada.schema.json', raiz), 'utf8'));
const patronMotor = new RegExp(esquema.properties.marca_id.pattern as string);
const ULID = /^[0-9A-HJKMNP-TV-Z]{26}$/;

function idsDeClientes(): string[] {
  const bloque = semilla.match(/insert into public\.cliente \(id, nombre\) values([\s\S]*?);/);
  if (!bloque) throw new Error('la semilla no inserta clientes');
  return [...bloque[1].matchAll(/\('([^']+)'/g)].map((m) => m[1]);
}

describe('ids de cliente de la semilla', () => {
  it('la semilla trae los dos clientes de ayuda.ts', () => {
    expect(idsDeClientes().sort()).toEqual([CRIS, HUGO].sort());
  });

  it.each(idsDeClientes())('%s vale como marca_id de un motor y es ULID', (id) => {
    expect(id).toMatch(patronMotor);
    expect(id).toMatch(ULID);
  });
});
