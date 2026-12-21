// C2 · «Hoy» del clipper (hoyClipper() de docs/maqueta-v2.html) y quién la ve en modo central (InicioCentral).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ProveedorIdioma } from "@/componentes/Idioma";
import { HoyClipper, HoyClipperVista } from "@/componentes/HoyClipper";
import { InicioEquipo } from "@/componentes/InicioEquipo";
import type { DatosHoyClipper } from "@/app/api/central/hoy/datos";
import { prepararApp, peticion, cookieDe } from "../ayuda";
import { DobleCentral, MATEO, ANA, ID_HUGO, activarModoCentral, desactivarModoCentral } from "../doble-central";
import { fijarFabricaCentral } from "@/lib/central/cliente";
import * as sesion from "@/app/api/sesion/route";

const galletas = vi.hoisted(() => ({ token: undefined as string | undefined }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (n: string) => (n === "mclips_sesion" && galletas.token ? { name: n, value: galletas.token } : undefined) }),
}));
const { InicioCentral } = await import("@/componentes/InicioCentral");

const pintar = (el: React.ReactElement) => {
  vi.stubGlobal("localStorage", { getItem: () => null });
  return renderToStaticMarkup(createElement(ProveedorIdioma, null, el));
};
const texto = (html: string) => html.replace(/<[^>]+>/g, "").replace(/&#x27;/g, "'");

const DATOS: DatosHoyClipper = {
  metas: { clips: 3, trials: 4, meta_clips: 5, meta_trials: 10 },
  mes: { mes: "2026-12-01", vistas: 98500, importe: 98.5, tarifa: 1, vistas_anterior: 73500 },
  estado: { en_prueba: true, onboarding_hecho: true, cuentas: 5, aprobados: 8 },
  clips: [
    { id: "PUB-1", version_id: "V1", titulo: "El error que te frena", cuenta: "mateo.ig", red: "instagram", estado: "trial", vistas: 4120, fecha: "2026-12-15T10:00:00Z" },
    { id: "PUB-2", version_id: null, titulo: null, cuenta: "mateo.tt", red: "tiktok", estado: "publicado", vistas: 11300, fecha: "2026-12-14T10:00:00Z" },
    { id: "E1", version_id: "V3", titulo: "Así facturé 10K", cuenta: "mateo.ig", red: "instagram", estado: "revision", vistas: null, fecha: "2026-12-13T10:00:00Z" },
    { id: "E2", version_id: null, titulo: "Nadie te cuenta esto", cuenta: "mateo.ig", red: "instagram", estado: "cambios", vistas: null, fecha: "2026-12-12T10:00:00Z" },
  ],
};

describe("HoyClipperVista", () => {
  it("avisa de lo que falta para la meta con «Editar ahora» a Versiones", () => {
    const html = pintar(createElement(HoyClipperVista, { datos: DATOS }));
    expect(html).toContain('class="alerta');
    expect(texto(html)).toContain("Te faltan 2 clips y 6 Trial Reels para la meta de hoy.");
    expect(html).toContain("<b>2 clips</b>");
    expect(html).toContain("<b>6 Trial Reels</b>");
    expect(html).toMatch(/<a[^>]*href="\/versiones"[^>]*>.*Editar ahora<\/a>/);
  });

  it("si solo falta una cosa, solo esa (y en singular)", () => {
    const html = pintar(createElement(HoyClipperVista, { datos: { ...DATOS, metas: { clips: 5, trials: 9, meta_clips: 5, meta_trials: 10 } } }));
    expect(texto(html)).toContain("Te faltan 1 Trial Reel para la meta de hoy.");
  });

  it("con la meta cumplida no hay aviso y las barras van en verde", () => {
    const html = pintar(createElement(HoyClipperVista, { datos: { ...DATOS, metas: { clips: 6, trials: 10, meta_clips: 5, meta_trials: 10 } } }));
    expect(html).not.toContain('class="alerta');
    expect(html.match(/class="prog ok"/g)).toHaveLength(2);
  });

  it("los 4 KPIs de la maqueta: clips y trials con su barra, vistas del mes con la variación y lo que cobra", () => {
    const html = pintar(createElement(HoyClipperVista, { datos: DATOS }));
    const t = texto(html);
    expect(html.match(/class="(?:vidrio tarjeta|tarjeta vidrio) kpi"/g)).toHaveLength(4);
    expect(t).toContain("Clips hoy · meta 5");
    expect(t).toContain("3 / 5");
    expect(t).toContain("Trial Reels hoy · meta 10");
    expect(t).toContain("4 / 10");
    expect(html).toContain('aria-valuenow="60"');
    expect(html).toContain('aria-valuenow="40"');
    expect(t).toContain("Vistas este mes");
    expect(t).toContain("98.500");
    expect(t).toContain("+34 % vs mes pasado");
    expect(t).toContain("A cobrar este mes");
    expect(t).toContain("$98,50");
    expect(t).toContain("$1,00 cada 1.000 vistas");
  });

  it("sin vistas el mes pasado no inventa la variación", () => {
    const t = texto(pintar(createElement(HoyClipperVista, { datos: { ...DATOS, mes: { ...DATOS.mes, vistas_anterior: 0 } } })));
    expect(t).toContain("Sin vistas el mes pasado");
    expect(t).not.toContain("vs mes pasado");
  });

  it("Tu estado en prueba: chip, explicación y pasos (hechos, el que va y el que falta)", () => {
    const html = pintar(createElement(HoyClipperVista, { datos: DATOS }));
    const t = texto(html);
    expect(html).toContain('<span class="chip aviso">En prueba</span>');
    expect(t).toContain("El director revisa tus clips hasta que te dé el check.");
    const pasos = [...html.matchAll(/<li class="(paso[^"]*)"[^>]*>(.*?)<\/li>/g)].map((m) => [m[1], texto(m[2])]);
    expect(pasos).toEqual([
      ["paso hecho", "Onboarding terminado"],
      ["paso hecho", "5 cuentas conectadas"],
      ["paso va", "3Clips aprobados: 8"],
      ["paso", "4Check del director"],
    ]);
  });

  it("con el check: chip «Con check» y todos los pasos hechos", () => {
    const html = pintar(createElement(HoyClipperVista, { datos: { ...DATOS, estado: { ...DATOS.estado, en_prueba: false } } }));
    expect(html).toContain('<span class="chip ok">Con check</span>');
    expect(html.match(/class="paso hecho"/g)).toHaveLength(4);
  });

  it("sin onboarding ni cuentas, el primer paso es el que va", () => {
    const html = pintar(createElement(HoyClipperVista, { datos: { ...DATOS, estado: { en_prueba: true, onboarding_hecho: false, cuentas: 0, aprobados: 0 } } }));
    const t = texto(html);
    expect(t).toContain("Termina el onboarding");
    expect(t).toContain("Conecta tus cuentas");
    expect(html).toMatch(/<li class="paso va" aria-current="step">/);
  });

  it("Mis últimos clips: tarjetas con la foto del gancho (o el color con la frase), estado, vistas, red y cuenta", () => {
    const html = pintar(createElement(HoyClipperVista, { datos: DATOS }));
    expect(html).not.toContain("<table");
    const seccion = html.slice(html.indexOf('aria-labelledby="hoy-ultimos"'));
    expect(seccion).toContain('<ul class="pub3-galeria');
    const tarjetas = seccion.split("<li").slice(1);
    expect(tarjetas).toHaveLength(4);
    const de = (li: string, clase: string) => {
      const m = new RegExp(`class="${clase}"[^>]*>(.*?)</span>`).exec(li);
      return m ? texto(m[1]) : null;
    };
    // Con versión, la foto del gancho de /api/versiones/:id/poster; sin versión, solo el color con la frase.
    expect(tarjetas.map((li) => /<img[^>]*src="([^"]+)"/.exec(li)?.[1] ?? null)).toEqual(["/api/versiones/V1/poster", null, "/api/versiones/V3/poster", null]);
    expect(tarjetas.map((li) => de(li, "pub3-frase"))).toEqual(["El error que te frena", "@mateo.tt", "Así facturé 10K", "Nadie te cuenta esto"]);
    expect(tarjetas.map((li) => de(li, "pub3-insignia"))).toEqual(["4.120", "11.300", null, null]);
    expect(tarjetas.map((li) => /class="pub3-esquina"><span class="[^"]*">([^<]*)</.exec(li)?.[1])).toEqual(["Trial", "Publicado", "En revisión", "Pide cambios"]);
    expect(tarjetas[0]).toContain("@mateo.ig");
    expect(tarjetas[1]).toContain('aria-label="TikTok"');
    expect(html).toContain('<span class="chip mal">Pide cambios</span>');
  });

  it("sin clips, un texto en lugar de la tabla", () => {
    const html = pintar(createElement(HoyClipperVista, { datos: { ...DATOS, clips: [] } }));
    expect(html).not.toContain("pub3-galeria");
    expect(texto(html)).toContain("Aún no has enviado ni publicado clips.");
  });
});

describe("InicioCentral: quién ve «Hoy»", () => {
  let doble: DobleCentral;
  beforeEach(() => {
    prepararApp();
    activarModoCentral();
    doble = new DobleCentral();
    fijarFabricaCentral((t) => doble.clienteCon(t) as unknown as SupabaseClient);
    for (const u of [MATEO, ANA]) doble.usuario(u);
    doble.cliente(ID_HUGO, "Hugo · Digital Guidance");
    doble.membresia(MATEO.id, ID_HUGO, "clipper");
    doble.membresia(ANA.id, ID_HUGO, "usuario");
  });
  afterEach(() => {
    galletas.token = undefined;
    fijarFabricaCentral(null);
    desactivarModoCentral();
  });

  async function entrar(u: { email: string; contrasena: string }): Promise<void> {
    const r = await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: u.email, contrasena: u.contrasena } }));
    galletas.token = cookieDe(r).split("=").slice(1).join("=");
  }

  it("el clipper, HoyClipper", async () => {
    await entrar(MATEO);
    expect((await InicioCentral()).type).toBe(HoyClipper);
  });

  it("otro rol, InicioEquipo", async () => {
    await entrar(ANA);
    expect((await InicioCentral()).type).toBe(InicioEquipo);
  });

  it("sin sesión (o con una cookie que ya no vale), a la entrada desde el servidor: sin pedir el panel y sin 401", async () => {
    await expect(InicioCentral()).rejects.toMatchObject({ digest: expect.stringContaining("/bienvenida") });
    galletas.token = "una-cookie-que-no-vale";
    await expect(InicioCentral()).rejects.toMatchObject({ digest: expect.stringContaining("/bienvenida") });
  });
});
