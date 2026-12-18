// E2 · la campana contra el central LOCAL: GET /api/central/avisos con la RLS y las funciones de verdad (resumen_clippers,
// metas_hoy, envio_revision, cuenta_social) y la semilla. Se salta sin MCLIPS_CENTRAL_URL. Con el candado:
//   MCLIPS_CANDADO_ESPERA=3600 bash central/scripts/candado.sh bash -c 'cd central && supabase db reset && cd ../app && \
//     eval "$(cd ../central && supabase status -o env | sed -n "s/^API_URL=/export MCLIPS_CENTRAL_URL=/p; s/^ANON_KEY=/export MCLIPS_CENTRAL_ANON=/p")" && \
//     npx vitest run pruebas/central/e2-avisos-integracion.test.ts; cd ../central && supabase db reset'
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prepararApp, peticion, cookieDe } from "../ayuda";
import { CUENTA_MATEO, HUGO, SEMILLA, servicio } from "./ayuda-central";
import * as sesion from "@/app/api/sesion/route";
import * as avisos from "@/app/api/central/avisos/route";

const URL_CENTRAL = process.env.MCLIPS_CENTRAL_URL;
const ENVIOS = ["01JE2ENVIOPENDIENTE000000", "01JE2ENVIOCAMBIOS00000000"];

type Aviso = { tipo: string; n: number; href: string; nombres?: string[] };

async function avisosDe(email: string): Promise<{ total: number; avisos: Aviso[]; incompleto: boolean }> {
  prepararApp();
  const r = await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email, contrasena: "prueba-1234" } }));
  expect(r.status).toBe(200);
  const a = await avisos.GET(peticion("GET", "/api/central/avisos?zona=Europe/Madrid", { cookie: cookieDe(r) }));
  expect(a.status).toBe(200);
  return a.json();
}
const porTipo = (d: { avisos: Aviso[] }) => Object.fromEntries(d.avisos.map((a) => [a.tipo, a]));

describe.skipIf(!URL_CENTRAL)("E2 · avisos contra el central local", () => {
  beforeAll(async () => {
    const r = await servicio().from("envio_revision").insert([
      { id: ENVIOS[0], cliente_id: HUGO, clipper_id: SEMILLA.mateo.id, cuenta_social_id: CUENTA_MATEO, version_ids: ["V1"], enlace_drive: "https://drive.google.com/e2", estado: "pendiente" },
      { id: ENVIOS[1], cliente_id: HUGO, clipper_id: SEMILLA.mateo.id, cuenta_social_id: CUENTA_MATEO, version_ids: ["V2"], enlace_drive: "https://drive.google.com/e2", estado: "cambios", comentario: "Más corto" },
    ]);
    if (r.error) throw new Error(r.error.message);
  });

  afterAll(async () => {
    await servicio().from("envio_revision").delete().in("id", ENVIOS);
  });

  it("director: los dos clippers bajo la meta, 1 envío en Revisión y las 3 cuentas del cliente sin Zernio", async () => {
    const d = porTipo(await avisosDe(SEMILLA.navarro.email));
    expect(d.meta_clippers).toMatchObject({ n: 2, href: "/clippers" });
    expect(d.revision).toMatchObject({ n: 1, href: "/revision" });
    expect(d.cuentas_sin_conectar).toMatchObject({ n: 3, href: "/cuentas" });
    expect(d.errores).toBeUndefined();
    expect(d.mi_meta).toBeUndefined();
  });

  it("admin de clippers: sus clippers (la RLS de resumen_clippers), sin Revisión", async () => {
    const d = await avisosDe(SEMILLA.coord.email);
    expect(d.incompleto).toBe(false);
    expect(porTipo(d).meta_clippers?.n).toBe(2);
    expect(porTipo(d).revision).toBeUndefined();
  });

  it("clipper: su meta y su envío con cambios; sus cuentas sin Zernio, no (las conecta dirección)", async () => {
    const d = await avisosDe(SEMILLA.mateo.email);
    expect(d.incompleto).toBe(false);
    const t = porTipo(d);
    expect(t.mi_meta).toMatchObject({ n: 1, href: "/" });
    expect(t.cambios).toMatchObject({ n: 1, href: "/revision" });
    expect(t.cuentas_sin_conectar).toBeUndefined();
    expect(t.meta_clippers).toBeUndefined();
    expect(t.revision).toBeUndefined();
  });

  it("usuario: nada", async () => {
    expect((await avisosDe(SEMILLA.hugo.email)).avisos).toEqual([]);
  });
});
