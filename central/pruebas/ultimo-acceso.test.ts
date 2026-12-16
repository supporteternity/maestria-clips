// C4 · ultimo_acceso (columna «Último acceso» de Equipo y roles). Contra el Supabase local con la semilla.
// Ejecutar con candado: bash central/scripts/candado.sh bash -c "cd central && supabase db reset && npx vitest run pruebas/ultimo-acceso.test.ts"
import { describe, expect, it } from 'vitest';
import { clienteAnonimo, entrarComo } from './ayuda.ts';

const ID = {
  fernando: '00000000-0000-4000-a000-000000000001',
  navarro: '00000000-0000-4000-a000-000000000003',
  coord: '00000000-0000-4000-a000-000000000004',
  mateo: '00000000-0000-4000-a000-000000000005',
  lucia: '00000000-0000-4000-a000-000000000006',
  ana: '00000000-0000-4000-a000-000000000007',
};
const TODOS = Object.values(ID);

async function pedir(email: string, personas: string[]): Promise<Map<string, string | null>> {
  const sb = await entrarComo(email);
  const { data, error } = await sb.rpc('ultimo_acceso', { personas });
  if (error) throw new Error(`ultimo_acceso como ${email}: ${error.message}`);
  return new Map((data as { persona_id: string; ultimo_acceso: string | null }[]).map((f) => [f.persona_id, f.ultimo_acceso]));
}

describe('ultimo_acceso', () => {
  it('da el último inicio de sesión (de Supabase Auth) de quien ha entrado', async () => {
    const antes = Date.now() - 60_000;
    const r = await pedir('navarro@prueba.local', [ID.navarro]);
    expect(Date.parse(r.get(ID.navarro)!)).toBeGreaterThan(antes);
  });

  it('el director ve a las personas de su cliente, no a las de otros', async () => {
    const r = await pedir('navarro@prueba.local', TODOS);
    expect([...r.keys()].sort()).toEqual([ID.navarro, ID.coord, ID.mateo, ID.lucia].sort());
  });

  it('el superadmin ve a todas', async () => {
    const r = await pedir('fernando@prueba.local', TODOS);
    expect([...r.keys()].sort()).toEqual([...TODOS].sort());
  });

  it('el clipper solo se ve a sí mismo', async () => {
    const r = await pedir('mateo@prueba.local', TODOS);
    expect([...r.keys()]).toEqual([ID.mateo]);
  });

  it('sin sesión no se puede llamar', async () => {
    const { error } = await clienteAnonimo().rpc('ultimo_acceso', { personas: TODOS });
    expect(error).not.toBeNull();
  });
});
