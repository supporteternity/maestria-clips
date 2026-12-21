// A5 (plan 2026-12-20-integracion-repos): mejores horas y panel con el periodo anterior. Formas sacadas de
// https://zernio.com/openapi.json (21-dic-2026); respuestas de ejemplo, sin llamar a la API real.
import { describe, expect, it } from 'vitest';
import { crearClienteZernio } from './cliente';
import { fetchFalso } from '../comun/fetch-falso';
import { ErrorIntegracion, type Grabada } from '../comun/http';

const CLAVE = 'clave-de-prueba-no-real-0000';
const cliente = (responder: (metodo: string, url: URL) => Grabada) => {
  const f = fetchFalso(responder);
  return { c: crearClienteZernio({ fetch: f.fetch, simular: false, clave: () => CLAVE }), llamadas: f.llamadas };
};
const g = (cuerpo: unknown, status = 200): Grabada => ({ _origen: 'prueba', status, cuerpo });

describe('Zernio · mejores horas (GET /v1/analytics/best-time)', () => {
  it('pide las de Instagram y devuelve día (0 = lunes), hora UTC, interacción media y publicaciones; fuera las raras', async () => {
    const { c, llamadas } = cliente(() =>
      g({ slots: [{ day_of_week: 2, hour: 18, avg_engagement: 510.3, post_count: 15 }, { day_of_week: 9, hour: 3, avg_engagement: 1, post_count: 1 }, { hour: 4 }] }),
    );
    expect(await c.mejoresHoras()).toEqual([{ dia: 2, hora: 18, interaccion: 510.3, publicaciones: 15 }]);
    expect(llamadas[0].url.pathname).toBe('/api/v1/analytics/best-time');
    expect(llamadas[0].url.searchParams.get('platform')).toBe('instagram');
  });

  it('un 403 (sin el add-on de analíticas) sale como ErrorIntegracion con su status', async () => {
    const e = await cliente(() => g({ error: 'Analytics access required' }, 403)).c.mejoresHoras().catch((x) => x);
    expect(e).toBeInstanceOf(ErrorIntegracion);
    expect(e.status).toBe(403);
  });

  it('en simulación responde con la grabada', async () => {
    expect(await crearClienteZernio({ simular: true }).mejoresHoras()).toHaveLength(3);
  });
});

describe('Zernio · panel con el periodo anterior (GET /v1/analytics/dashboard)', () => {
  const PANEL = {
    followers: { current: 1250, gained: 18 },
    previousFollowers: { current: 1232, gained: 12 },
    daily: [{ date: '2026-12-06', followersGained: 5 }, { date: '2026-12-07', followersGained: -2 }, { date: '2026-12-08' }],
  };

  it('pide la ventana con compare=previous_period y devuelve seguidores por día y los de antes', async () => {
    const { c, llamadas } = cliente(() => g(PANEL));
    expect(await c.panelAnaliticas({ desde: '2026-12-06', hasta: '2026-12-08' })).toEqual({
      dias: [{ dia: '2026-12-06', ganados: 5 }, { dia: '2026-12-07', ganados: -2 }, { dia: '2026-12-08', ganados: null }],
      seguidores: { actual: 1250, ganados: 18 },
      antes: { actual: 1232, ganados: 12 },
    });
    const q = llamadas[0].url.searchParams;
    expect(llamadas[0].url.pathname).toBe('/api/v1/analytics/dashboard');
    expect([q.get('compare'), q.get('platform'), q.get('fromDate'), q.get('toDate')]).toEqual(['previous_period', 'instagram', '2026-12-06', '2026-12-08']);
  });

  it('sin followers ni previousFollowers → null (no se inventan ceros)', async () => {
    expect(await cliente(() => g({ daily: [] })).c.panelAnaliticas({ desde: 'a', hasta: 'b' })).toEqual({ dias: [], seguidores: null, antes: null });
  });

  it('en simulación responde con la grabada', async () => {
    const p = await crearClienteZernio({ simular: true }).panelAnaliticas({ desde: '2026-12-06', hasta: '2026-12-08' });
    expect(p.seguidores).toEqual({ actual: 1250, ganados: 18 });
    expect(p.dias).toHaveLength(3);
  });
});
