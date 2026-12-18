// C3 · /trials en modo central: la columna «Ganadores» sale de ganadores(cliente) del central, así que el director ve
// los Trial ganadores de sus clippers aunque se publicaran desde otro equipo. Si el central no da los ganadores, los
// locales (como antes). Doble del central: nunca el de verdad.
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { prepararApp, peticion } from "../ayuda";
import { DobleCentral, MATEO, ID_HUGO, activarModoCentral, desactivarModoCentral } from "../doble-central";
import { entrarComo } from "../central-fixtura";
import { fijarFabricaCentral } from "@/lib/central/cliente";
import { olvidarTokens } from "@/lib/confirmacion";
import { reiniciarLimites } from "@/lib/limite";
import * as rutaTrials from "@/app/api/trials/route";

const NAVARRO = { id: "6b1d2a3c-0000-4000-8000-00000000000d", email: "navarro@prueba.local", contrasena: "prueba-1234" };
const hace = (h: number) => new Date(Date.now() - h * 3600_000).toISOString();
const CUENTA_MATEO = "01JCUENTAHUGOMATEO0000000";
const TRIAL_GANA = "01JPUBTRIALGANA0000000000";
const TRIAL_NO = "01JPUBTRIALNOGANA00000000";
const H_GANA = JSON.stringify(["0f0f0f0f0f0f0f0f", "123456789abcdef0"]);
const H_NO = JSON.stringify(["f0f0f0f0f0f0f0f0", "fedcba9876543210"]);

let doble: DobleCentral;
let rpcs: string[];
let ganadoresCaido: boolean;

beforeEach(() => {
  prepararApp();
  process.env.MCLIPS_SIMULAR = "1";
  olvidarTokens();
  reiniciarLimites();
  activarModoCentral();
  rpcs = [];
  ganadoresCaido = false;
  doble = new DobleCentral();
  fijarFabricaCentral((t) => {
    const c = doble.clienteCon(t);
    const rpc = c.rpc.bind(c);
    return {
      ...c,
      from: c.from,
      auth: c.auth,
      rpc: async (nombre: string, args?: Record<string, unknown>) => {
        if (nombre !== "ganadores") return rpc(nombre as never, args as never);
        rpcs.push(nombre);
        if (ganadoresCaido) return { data: null, error: { message: "TypeError: fetch failed" } };
        const pub = (id: string, huella: string, vistas: number, gana: boolean) => ({
          id, persona_id: MATEO.id, huella_dhash: huella, estado: "publicada", publicada_en: hace(72), vistas, elegible: true, ganadora_p80: gana, pegando: false,
        });
        return {
          data: { p80: { instagram: 5000 }, medidas: { instagram: 5 }, minimo: 5, horas: 48, umbral_pegando: 10000, publicaciones: [pub(TRIAL_GANA, H_GANA, 8000, true), pub(TRIAL_NO, H_NO, 100, false)], manuales: [] },
          error: null,
        };
      },
    } as unknown as SupabaseClient;
  });
  doble.cliente(ID_HUGO, "Hugo · Digital Guidance");
  for (const [u, rol] of [[NAVARRO, "director"], [MATEO, "clipper"]] as const) {
    doble.usuario(u);
    doble.membresia(u.id, ID_HUGO, rol);
  }
  // Dos Trial de Mateo publicados desde OTRO equipo: solo están en el central.
  for (const [id, huella, vistas] of [[TRIAL_GANA, H_GANA, 8000], [TRIAL_NO, H_NO, 100]] as const) {
    doble.poner("publicacion", {
      id, cliente_id: ID_HUGO, cuenta_social_id: CUENTA_MATEO, persona_id: MATEO.id, version_id: `V-${id}`, huella_dhash: huella,
      tipo: "trial", estado: "publicada", publicada_en: hace(72), al_feed_en: null,
      cuenta_social: { usuario: "hugo.clips.mateo", red: "instagram" },
      metrica: [{ leida_en: hace(2), vistas, retencion: 0.5, compartidos: 9, comentarios: 4 }],
    });
  }
});

afterEach(() => {
  fijarFabricaCentral(null);
  desactivarModoCentral();
});

async function ganadoresComo(u: { id: string; email: string; contrasena: string }): Promise<{ publicacion_id: string; vistas: number | null; usuario: string }[]> {
  const { cookie } = await entrarComo(u);
  const r = await rutaTrials.GET(peticion("GET", "/api/trials", { cookie }));
  expect(r.status).toBe(200);
  const j = await r.json();
  return (j.datos ?? j).ganadores;
}

describe("GET /api/trials en modo central: Ganadores del central", () => {
  it("el director ve el Trial ganador de su clipper publicado desde otro equipo", async () => {
    const g = await ganadoresComo(NAVARRO);
    expect(rpcs).toContain("ganadores");
    expect(g).toEqual([expect.objectContaining({ publicacion_id: TRIAL_GANA, vistas: 8000, usuario: "hugo.clips.mateo", pegando: false })]);
  });

  it("si el central no da los ganadores, los locales (ninguno en esta base)", async () => {
    ganadoresCaido = true;
    const g = await ganadoresComo(NAVARRO);
    expect(g).toEqual([]);
  });
});
