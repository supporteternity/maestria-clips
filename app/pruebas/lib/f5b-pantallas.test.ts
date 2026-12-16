// F5b (A7): pantallas de Pagos, el aviso emergente de la meta y la sección «Ajustes globales».
import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ProveedorIdioma } from "@/componentes/Idioma";
import { AvisoMetaVista, comprobarAvisoMeta } from "@/componentes/AvisoMeta";
import { PagMesVista } from "@/componentes/PagMes";
import { AjustesGlobalesVista } from "@/componentes/AjustesGlobales";
import type { DatosPagos } from "@/lib/central/pagos";
import { cuerpoAjustesGlobales } from "@/lib/pagos-ui";
import { traducir } from "@/i18n/textos";

afterEach(() => vi.unstubAllGlobals());

function pintar(el: React.ReactElement): string {
  vi.stubGlobal("localStorage", { getItem: () => null });
  return renderToStaticMarkup(createElement(ProveedorIdioma, null, el)).replace(/<!-- -->/g, "");
}

const META = { mostrar: true as const, clips: 3, trials: 4, meta_clips: 5, meta_trials: 10, faltan_clips: 2, faltan_trials: 6, pct_clips: 60, pct_trials: 40 };

describe("AvisoMeta", () => {
  it("dice cuánto falta, con el texto de avisoMeta() de la maqueta", () => {
    const html = pintar(createElement(AvisoMetaVista, { metas: META, alCerrar: () => {} }));
    expect(html).toContain('role="dialog"');
    expect(html).toContain("Te falta para la meta de hoy");
    expect(html).toContain("Meta diaria: 5 clips y 10 Trial Reels.");
    expect(html).toContain("3 / 5");
    expect(html).toContain("4 / 10");
    expect(html).toContain("Te faltan 2");
    expect(html).toContain("Te faltan 6");
    expect(html).toContain('href="/versiones"');
    expect(html).toContain("Luego");
  });

  function almacen() {
    const m = new Map<string, string>();
    return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
  }

  function respuestas(sesion: unknown, metas: unknown = META) {
    const llamadas: string[] = [];
    const f = vi.fn(async (url: string) => {
      llamadas.push(url);
      return new Response(JSON.stringify(url === "/api/sesion" ? sesion : metas), { status: 200 });
    });
    return { f, llamadas };
  }

  it("sale al entrar un clipper en modo central, y solo una vez por sesión", async () => {
    const guardado = almacen();
    const { f, llamadas } = respuestas({ modo: "central", sesion_abierta: true, persona: { id: "P1" }, rol: "clipper" });
    vi.stubGlobal("fetch", f);
    expect(await comprobarAvisoMeta(guardado, "Europe/Madrid")).toEqual(META);
    expect(llamadas).toEqual(["/api/sesion", "/api/central/metas?zona=Europe%2FMadrid"]);
    expect(await comprobarAvisoMeta(guardado, "Europe/Madrid")).toBeNull();
    expect(llamadas.filter((u) => u.startsWith("/api/central/metas"))).toHaveLength(1);
  });

  it("en modo local, o con otro rol, no pregunta por las metas", async () => {
    for (const sesion of [{ hay_cuenta: true, sesion_abierta: true, persona: { id: "P1" } }, { modo: "central", sesion_abierta: true, persona: { id: "P1" }, rol: "director" }]) {
      const { f, llamadas } = respuestas(sesion);
      vi.stubGlobal("fetch", f);
      expect(await comprobarAvisoMeta(almacen(), "UTC")).toBeNull();
      expect(llamadas).toEqual(["/api/sesion"]);
    }
  });

  it("con la meta cumplida no sale", async () => {
    const { f } = respuestas({ modo: "central", sesion_abierta: true, persona: { id: "P1" }, rol: "clipper" }, { mostrar: false });
    vi.stubGlobal("fetch", f);
    expect(await comprobarAvisoMeta(almacen(), "UTC")).toBeNull();
  });

  it("layout.tsx lo monta en toda la app", () => {
    const layout = fs.readFileSync(path.resolve(__dirname, "../../src/app/layout.tsx"), "utf8");
    expect(layout).toMatch(/<AvisoMeta \/>/);
  });
});

const DATOS: DatosPagos = {
  mes: "2026-11-01",
  filas: [
    { id: "P1", clipper_id: "M", nombre: "Mateo R.", vistas: 3500, publicaciones: 4, tarifa_por_mil: 1, importe: 3.5, estado: "cerrado" },
    { id: "P2", clipper_id: "L", nombre: "Lucía", vistas: 2000, publicaciones: 2, tarifa_por_mil: 1, importe: 2, estado: "pagado" },
  ],
  tarifa: 1,
  total_vistas: 5500,
  total_importe: 5.5,
  trials_cuentan: true,
  cerrado: true,
  puede_cerrar: false,
  puede_marcar: true,
};

describe("PagMes", () => {
  const base = { meses: ["2026-12-01", "2026-11-01"], alCambiarMes: () => {}, alCerrar: () => {}, alMarcar: () => {}, ocupado: false };

  it("como la maqueta: 3 KPIs y la tabla Clipper / Clips publicados / Vistas / A cobrar / Estado", () => {
    const html = pintar(createElement(PagMesVista, { ...base, datos: DATOS }));
    for (const t of ["Vistas que cuentan (mes)", "5.500", "feed + Trial Reels", "Total a pagar", "$5,50", "Tarifa", "$1,00 / 1.000 vistas", "fijada al cerrar el mes"]) expect(html).toContain(t);
    for (const t of ["Clipper", "Clips publicados", "Vistas", "A cobrar", "Estado", "Mateo R.", "3.500", "$3,50"]) expect(html).toContain(t);
    expect(html).toContain("Noviembre 2026");
    expect(html).toMatch(/chip aviso[^>]*>Pendiente/);
    expect(html).toMatch(/chip ok[^>]*>Pagado/);
  });

  it("superadmin o admin: «Marcar pagado» solo en las filas cerradas", () => {
    const html = pintar(createElement(PagMesVista, { ...base, datos: DATOS }));
    expect(html.match(/aria-label="Marcar pagado a /g)).toHaveLength(1);
    expect(html).toContain("Marcar pagado a Mateo R.");
  });

  it("el clipper no ve botones; con el mes abierto y sin trials, las notas cambian", () => {
    const html = pintar(createElement(PagMesVista, { ...base, datos: { ...DATOS, puede_marcar: false, cerrado: false, trials_cuentan: false, filas: [{ ...DATOS.filas[0], estado: "abierto" }] } }));
    expect(html).not.toContain("Marcar pagado");
    expect(html).not.toContain("Cerrar el mes");
    expect(html).toContain("solo feed");
    expect(html).toContain("se cambia en Ajustes");
    expect(html).toMatch(/chip gris[^>]*>En curso/);
  });

  it("«Cerrar el mes» solo si la API lo permite", () => {
    expect(pintar(createElement(PagMesVista, { ...base, datos: { ...DATOS, cerrado: false, puede_cerrar: true } }))).toContain("Cerrar el mes");
  });

  it("sin filas: el aviso de vacío", () => {
    expect(pintar(createElement(PagMesVista, { ...base, datos: { ...DATOS, filas: [] } }))).toContain("Este mes aún no hay vistas que pagar.");
  });
});

describe("Ajustes globales", () => {
  const ajustes = { tarifa_por_mil: 1, umbral_pegando: 10000, meta_clips_dia: 5, meta_trials_dia: 10, ubicacion_modo: "por_cuenta" as const, trials_cuentan_pago: true };

  it("al superadmin: los 6 campos de la maqueta y Guardar", () => {
    const html = pintar(createElement(AjustesGlobalesVista, { ajustes, puedeEditar: true, alGuardar: async () => null }));
    for (const t of ["Ajustes globales", "Pago por 1.000 vistas", "«Pegando» desde", "Meta de clips al día", "Meta de Trial Reels al día", "Ubicación de los vídeos", "Por cada cuenta social", "La misma para todas", "Las vistas de Trial Reels cuentan para el pago", "Guardar"]) {
      expect(html).toContain(t);
    }
  });

  const MIAMI = { id: "UG1", ciudad: "Miami", estado: "Florida", pais: "Estados Unidos", codigo: "US", latitud: 25.76, longitud: -80.19 };
  const NEWARK = { id: "U2", ciudad: "Newark", estado: null, pais: "Estados Unidos", codigo: "US", latitud: 40.7, longitud: -74.1 };

  it("C4 · en modo global: el selector de la ubicación global, con las ubicaciones y la elegida", () => {
    const html = pintar(createElement(AjustesGlobalesVista, { ajustes: { ...ajustes, ubicacion_modo: "global", ubicacion_global: MIAMI }, ubicaciones: [NEWARK], puedeEditar: true, alGuardar: async () => null }));
    expect(html).toContain("data-ubicacion-global");
    expect(html).toContain("Ubicación de todas las cuentas");
    expect(html).toContain("Sin elegir: la de la marca de cada cliente");
    expect(html).toContain("Newark");
    // La elegida sale aunque no esté en la lista de este equipo (se guardó desde otro).
    expect(html).toMatch(/<option value="UG1" selected="">Miami/);
  });

  it("C4 · los textos nuevos también en inglés", () => {
    expect(traducir("en", "v2.f5b.ag_ubi_global")).toBe("Location of every account");
    expect(traducir("en", "v2.f5b.ag_ubi_sin")).toBe("Not chosen: each client's brand location");
  });

  it("C4 · por cuenta: sin selector de ubicación global", () => {
    const html = pintar(createElement(AjustesGlobalesVista, { ajustes, ubicaciones: [NEWARK], puedeEditar: true, alGuardar: async () => null }));
    expect(html).not.toContain("data-ubicacion-global");
  });

  it("C4 · cuerpoAjustesGlobales manda ubicacion_global_id solo si cambió", () => {
    const v = { ...ajustes, ubicacion_modo: "global" as const };
    expect(cuerpoAjustesGlobales(v, "UG1", "UG1")).toEqual(v);
    expect(cuerpoAjustesGlobales(v, "UG1", "U2")).toEqual({ ...v, ubicacion_global_id: "U2" });
    expect(cuerpoAjustesGlobales(v, "UG1", "")).toEqual({ ...v, ubicacion_global_id: null });
    expect(cuerpoAjustesGlobales(v, null, "")).toEqual(v);
  });

  it("a cualquier otro rol: nada", () => {
    expect(pintar(createElement(AjustesGlobalesVista, { ajustes, puedeEditar: false, alGuardar: async () => null }))).toBe("");
  });

  it("GAjustes trae la sección", () => {
    const g = fs.readFileSync(path.resolve(__dirname, "../../src/componentes/GAjustes.tsx"), "utf8");
    expect(g).toMatch(/<AjustesGlobales \/>/);
  });
});
