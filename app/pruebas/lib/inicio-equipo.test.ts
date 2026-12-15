// F5a (A6): Inicio por rol en modo central (InicioEquipo) y Contenido publicado (solo lectura para el usuario).
import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ProveedorIdioma } from "@/componentes/Idioma";
import { InicioEquipoVista, type DatosPanel } from "@/componentes/InicioEquipo";
import { PublicadoVista, type DatosPublicado } from "@/app/publicado/ContenidoPublicado";
import { Inicio } from "@/componentes/Inicio";
import { InicioEquipo } from "@/componentes/InicioEquipo";
import PaginaInicio from "@/app/page";

afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.MCLIPS_CENTRAL_URL;
  delete process.env.MCLIPS_CENTRAL_ANON;
});

const pintar = (el: React.ReactElement) => {
  vi.stubGlobal("localStorage", { getItem: () => null });
  return renderToStaticMarkup(createElement(ProveedorIdioma, null, el));
};

const fila = (clave: string, nombre: string, vistas: number, extra: Partial<DatosPanel["pegando"][number]> = {}) => ({
  clave,
  nombre,
  red: "instagram",
  tipo: "trial",
  publicada_en: "2026-12-15T10:00:00Z",
  publicados: 1,
  vistas,
  likes: 410,
  comentarios: 31,
  compartidos: 12,
  ...extra,
});

const PANEL: DatosPanel = {
  rol: "director",
  desde: "2026-12-14T10:00:00Z",
  hasta: "2026-12-15T10:00:00Z",
  kpis: { subidos: 184, editados: 212, pegando: 9, vistas: 1_200_000, likes: 48_300, comentarios: 3_900, compartidos: 6_100, cuentas_activas: 23 },
  umbral_pegando: 10000,
  por_red: [fila("instagram", "instagram", 720_000), fila("tiktok", "tiktok", 380_000, { red: null })],
  por_clipper: [fila("P-L", "Lucía", 412_000)],
  por_cuenta: [fila("C-1", "hugo.ai.clips1", 86_400)],
  pegando: [fila("PUB-1", "hugo.ai.clips1", 86_400)],
  objetivos: { clips_hoy: 3, trials_hoy: 4, meta_clips_dia: 5, meta_trials_dia: 10 },
};

const botones = (html: string) => [...html.matchAll(/<button[^>]*>(.*?)<\/button>/g)].map((m) => m[1].replace(/<[^>]+>/g, ""));

describe("InicioEquipo (modo central)", () => {
  it("enseña los 8 KPIs de la maqueta con sus valores", () => {
    const html = pintar(createElement(InicioEquipoVista, { datos: PANEL }));
    for (const r of [
      "Vídeos subidos hoy",
      "Vídeos editados hoy",
      "Pegando (+10.000 en 24 h)",
      "Vistas 24 h",
      "Likes 24 h",
      "Comentarios 24 h",
      "Compartidos 24 h",
      "Cuentas activas",
    ])
      expect(html).toContain(r);
    expect(html.match(/class="tarjeta vidrio kpi"/g)).toHaveLength(8);
    expect(html).toContain("1.200.000");
    expect(html).toContain("48.300");
  });

  it("tiene los filtros Resumen, Por plataforma, Por clipper, Por cuenta y Objetivos (Resumen elegido)", () => {
    const html = pintar(createElement(InicioEquipoVista, { datos: PANEL }));
    expect(html).toContain('role="tablist"');
    const pestanas = [...html.matchAll(/role="tab"[^>]*aria-selected="(true|false)"[^>]*>([^<]+)</g)].map((m) => [m[2], m[1]]);
    expect(pestanas).toEqual([
      ["Resumen", "true"],
      ["Por plataforma", "false"],
      ["Por clipper", "false"],
      ["Por cuenta", "false"],
      ["Objetivos", "false"],
    ]);
  });

  it("cada filtro pinta su desglose", () => {
    expect(pintar(createElement(InicioEquipoVista, { datos: PANEL, filtroInicial: "clipper" }))).toContain("Lucía");
    expect(pintar(createElement(InicioEquipoVista, { datos: PANEL, filtroInicial: "cuenta" }))).toContain("@hugo.ai.clips1");
    const red = pintar(createElement(InicioEquipoVista, { datos: PANEL, filtroInicial: "plataforma" }));
    expect(red).toContain("Instagram");
    expect(red).toContain("TikTok");
    const obj = pintar(createElement(InicioEquipoVista, { datos: PANEL, filtroInicial: "objetivos" }));
    expect(obj).toContain("3 / 5");
    expect(obj).toContain("4 / 10");
  });

  // B8 (pasada visual, 375 px): la tabla «Por plataforma» salía de su tarjeta y la página medía 533 px de ancho.
  it("cada tabla va dentro de una caja con desplazamiento horizontal (no se sale en móvil)", () => {
    for (const filtro of ["resumen", "plataforma", "clipper", "cuenta"] as const) {
      const html = pintar(createElement(InicioEquipoVista, { datos: PANEL, filtroInicial: filtro }));
      const tablas = html.match(/<table/g)?.length ?? 0;
      expect(tablas).toBeGreaterThan(0);
      expect(html.match(/<div class="overflow-x-auto"><table/g)?.length ?? 0).toBe(tablas);
    }
  });

  it("el usuario ve el aviso de solo lectura y ningún botón de editar ni publicar", () => {
    const html = pintar(createElement(InicioEquipoVista, { datos: { ...PANEL, rol: "usuario" } }));
    expect(html).toContain("Solo lectura: ves todas las métricas, pero no puedes editar ni publicar.");
    expect(html).not.toContain("Crear versiones");
    expect(html).not.toContain('href="/versiones"');
    expect(html).toContain('href="/publicado"');
  });

  it("el director sí tiene «Crear versiones» y no ve el aviso", () => {
    const html = pintar(createElement(InicioEquipoVista, { datos: PANEL }));
    expect(html).toContain("Crear versiones");
    expect(html).not.toContain("Solo lectura");
  });
});

describe("Contenido publicado", () => {
  const DATOS: DatosPublicado = {
    rol: "usuario",
    umbral_pegando: 10000,
    publicaciones: [fila("PUB-1", "hugo.ai.clips1", 86_400), fila("PUB-2", "hugoclips.tt", 5_000, { red: "tiktok", tipo: "feed" })],
    pegando: [fila("PUB-1", "hugo.ai.clips1", 86_400)],
  };

  it("Hugo (usuario) ve todo con el aviso «Solo lectura» y sin botones de editar ni publicar", () => {
    const html = pintar(createElement(PublicadoVista, { datos: DATOS }));
    expect(html).toContain("Solo lectura: todo lo publicado en tus cuentas.");
    expect(html).toContain("@hugoclips.tt");
    expect(html).toContain("86.400");
    expect(html).toContain("Los que están pegando");
    expect(botones(html)).toEqual([]);
    expect(html).not.toMatch(/Al feed|Resubir|Publicar|Editar/);
  });

  it("sin nada publicado, lo dice", () => {
    expect(pintar(createElement(PublicadoVista, { datos: { ...DATOS, publicaciones: [], pegando: [] } }))).toContain("Aún no hay nada publicado en tus cuentas.");
  });
});

describe("Inicio: v1 en modo local, InicioEquipo en modo central", () => {
  it("sin MCLIPS_CENTRAL_URL, el Inicio de la v1", () => {
    expect(PaginaInicio().type).toBe(Inicio);
  });

  it("con central, InicioEquipo", () => {
    process.env.MCLIPS_CENTRAL_URL = "http://127.0.0.1:54321";
    process.env.MCLIPS_CENTRAL_ANON = "anon";
    expect(PaginaInicio().type).toBe(InicioEquipo);
  });
});
