// F5a (A6): Inicio por rol en modo central (InicioEquipo) y Contenido publicado (solo lectura para el usuario).
import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ProveedorIdioma } from "@/componentes/Idioma";
import { InicioEquipoVista, type DatosPanel } from "@/componentes/InicioEquipo";
import { consultaUrl } from "@/componentes/InicioEquipoPortada";
import { conTodosEnUrl, DESTINO_TODOS } from "@/lib/todos-clientes";
import { PublicadoVista, type DatosPublicado } from "@/app/publicado/ContenidoPublicado";
import { Inicio } from "@/componentes/Inicio";
import { InicioCentral } from "@/componentes/InicioCentral";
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
  periodo: "hoy",
  solo_trial: false,
  kpis_antes: { subidos: 164, editados: 212, pegando: 6, vistas: 1_000_000, likes: 48_300, comentarios: 4_000, compartidos: 6_100, cuentas_activas: 21 },
  vistas_dia: Array.from({ length: 14 }, (_, i) => ({ dia: `2026-12-${String(i + 2).padStart(2, "0")}`, vistas: (i + 1) * 1000 })),
  top_clippers: [
    { clave: "P-L", nombre: "Lucía G.", vistas: 412_000 },
    { clave: "P-D", nombre: "Diego P.", vistas: 221_000 },
    { clave: "P-A", nombre: "Ana M.", vistas: 156_000 },
  ],
  clippers_hoy: [
    { persona_id: "P-L", nombre: "Lucía G.", cuentas: 5, clips_hoy: 5, trials_hoy: 10, en_prueba: false },
    { persona_id: "P-D", nombre: "Diego P.", cuentas: 4, clips_hoy: 3, trials_hoy: 4, en_prueba: true },
  ],
  actualizado_en: "2026-12-15T09:48:00Z",
  todos: false,
  por_cliente: [],
};
const AHORA = new Date("2026-12-15T10:00:00Z");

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

  it("el admin de clippers no ve «Ver Trial Reels»: ni /trials ni /publicado están en su menú (guarda de rol)", () => {
    const html = pintar(createElement(InicioEquipoVista, { datos: { ...PANEL, rol: "admin_clippers" } }));
    expect(html).not.toContain('href="/publicado"');
    expect(html).not.toContain('href="/trials"');
  });

  it("el director sí tiene «Crear versiones» y no ve el aviso", () => {
    const html = pintar(createElement(InicioEquipoVista, { datos: PANEL }));
    expect(html).toContain("Crear versiones");
    expect(html).not.toContain("Solo lectura");
  });
});

// C1: la portada como docs/maqueta-v2.html (V.inicio de superadmin, admin, director y admin de clippers).
describe("InicioEquipo · portada de la maqueta (C1)", () => {
  const vista = (extra: Partial<Parameters<typeof InicioEquipoVista>[0]> = {}, datos: Partial<DatosPanel> = {}) =>
    pintar(createElement(InicioEquipoVista, { datos: { ...PANEL, ...datos }, ahora: AHORA, ...extra })).replace(/\u00a0/g, " ");

  it("periodos Hoy, Ayer, Semana, Mes, Todo y Fechas (Hoy elegido), búsqueda e interruptor «Solo Trial Reels»", () => {
    const html = vista();
    const periodos = [...html.matchAll(/<button[^>]*aria-pressed="(true|false)"[^>]*>(?:<svg.*?<\/svg>)?([^<]+)</g)].map((m) => [m[2], m[1]]);
    expect(periodos).toEqual([
      ["Hoy", "true"],
      ["Ayer", "false"],
      ["Semana", "false"],
      ["Mes", "false"],
      ["Todo", "false"],
      ["Fechas", "false"],
    ]);
    expect(html).toContain('placeholder="Buscar clip, cuenta o clipper…"');
    expect(html).toMatch(/<label class="interruptor"><input type="checkbox"[^>]*\/><i><\/i>Solo Trial Reels<\/label>/);
  });

  it("con «Solo Trial Reels» puesto, el interruptor sale marcado y lo avisa", () => {
    const html = vista({}, { solo_trial: true });
    expect(html).toMatch(/<input type="checkbox"[^>]*checked=""/);
    expect(html).toContain("Solo Trial Reels: las métricas cuentan solo los trials");
  });

  it("«Vistas por día» con la fuente y cuándo se leyó, y el gráfico con su resumen accesible", () => {
    const html = vista();
    expect(html).toContain("Vistas por día");
    // D1: en negrita como la maqueta (<h2 style="font-size:17px">, negrita de serie que Tailwind quita).
    expect(html).toMatch(/<h2 id="inicio-equipo-vistas-dia" class="[^"]*\bfont-bold\b[^"]*">Vistas por día<\/h2>/);
    expect(html).toContain("Métricas de Zernio · actualizadas hace 12 min · cada hora");
    expect(html).toContain('aria-label="Vistas por día de los últimos 14 días: 105.000 en total"');
    expect(vista({}, { actualizado_en: null })).toContain("Métricas de Zernio · aún sin lecturas · cada hora");
    expect(vista({}, { vistas_dia: PANEL.vistas_dia.map((d) => ({ ...d, vistas: 0 })) })).toContain("Aún no hay vistas en estos 14 días.");
  });

  it("los botones «Crear versiones» y «Ver Trial Reels» van en la tarjeta del gráfico", () => {
    const html = vista();
    const tarjeta = html.slice(html.indexOf("Vistas por día"), html.indexOf("Top clippers"));
    expect(tarjeta).toContain('href="/versiones"');
    expect(tarjeta).toContain('href="/trials"');
  });

  it("podio «Top clippers · 30 días»: 2.º, 1.º y 3.º como la maqueta, con sus vistas", () => {
    const html = vista();
    expect(html).toContain("Top clippers · 30 días");
    const nombres = [...html.matchAll(/<div class="podio-col[^"]*"[^>]*><b[^>]*>([^<]+)<\/b>/g)].map((m) => m[1]);
    expect(nombres).toEqual(["Diego P.", "Lucía G.", "Ana M."]);
    expect(html).toContain("412.000 vistas");
    expect(html).toContain('aria-label="Puesto 1: Lucía G., 412.000 vistas"');
    expect(vista({}, { top_clippers: [] })).toContain("Aún no hay vistas de clippers en 30 días.");
  });

  it("cada KPI dice cuánto cambia frente al periodo anterior (en verde si sube, en rojo si baja)", () => {
    const html = vista();
    expect(html).toContain('<small class="ok">+12 % vs ayer</small>'); // 184 frente a 164
    expect(html).toContain('<small class="ok">+20 % vs ayer</small>'); // 1,2 M frente a 1 M
    expect(html).toContain('<small class="mal">−3 % vs ayer</small>'); // 3.900 frente a 4.000
    expect(html).toContain('<small class="ok">+3 vs ayer</small>'); // pegando: 9 frente a 6, en número
    expect(html).toContain("<small>igual vs ayer</small>");
    expect(vista({}, { kpis_antes: null, periodo: "todo" })).not.toContain("<small");
  });

  it("con otro periodo, los rótulos de los KPIs lo dicen", () => {
    const html = vista({}, { periodo: "semana" });
    expect(html).toContain("Vistas · 7 días");
    expect(html).toContain("Vídeos subidos · 7 días");
    expect(html).toContain("vs los 7 días anteriores");
    expect(html).toContain('aria-pressed="true"');
  });

  it("«Clippers hoy» con clips y trials frente a la meta y su estado", () => {
    const html = vista();
    expect(html).toContain("Clippers hoy");
    const tabla = html.slice(html.indexOf("Clippers hoy"));
    expect(tabla).toContain("Lucía G.");
    expect(tabla).toContain("5 / 5");
    expect(tabla).toContain("4 / 10");
    expect(tabla).toContain("En prueba");
    expect(tabla).toContain("Con check");
    expect(tabla).toContain('aria-label="Meta cumplida"');
    expect(tabla).toContain('aria-label="Por debajo de la meta"');
  });

  it("el usuario no ve «Clippers hoy» (y sin datos tampoco sale)", () => {
    expect(vista({}, { rol: "usuario" })).not.toContain("Clippers hoy");
    expect(vista({}, { clippers_hoy: null })).not.toContain("Clippers hoy");
  });

  it("la búsqueda filtra las tablas por clip, cuenta o clipper (sin tildes ni mayúsculas)", () => {
    const html = vista({ busquedaInicial: "LUCIA", filtroInicial: "clipper" });
    expect(html).toContain("Lucía");
    const clippersHoy = html.slice(html.indexOf("Clippers hoy"));
    expect(clippersHoy).not.toContain("Diego P.");
    const nada = vista({ busquedaInicial: "zzz" });
    expect(nada).toContain("Nada coincide con «zzz».");
  });

  it("el orden de la maqueta: filtros, gráfico y podio, KPIs, tablas y «Clippers hoy»", () => {
    const html = vista();
    const pos = ["Buscar clip", "Vistas por día", "Top clippers", "Vídeos subidos hoy", "Los que están pegando", "Clippers hoy"].map((x) => html.indexOf(x));
    expect(pos.every((p) => p >= 0)).toBe(true);
    expect([...pos].sort((a, b) => a - b)).toEqual(pos);
  });
});

// Fase 9 (V2-FR-013): con «Todos los clientes», la pestaña «Por cliente» y el aviso de que se ven todos.
describe("InicioEquipo · Todos los clientes", () => {
  const TODOS: DatosPanel = {
    ...PANEL,
    rol: "admin",
    todos: true,
    clippers_hoy: null,
    por_cliente: [fila("CLI-J", "Hugo · Digital Guidance", 900_000, { red: null, tipo: null, publicados: 12 }), fila("CLI-C", "Fernando Ortiz", 300_000, { red: null, tipo: null })],
  };
  const pestanas = (html: string) => [...html.matchAll(/role="tab"[^>]*>([^<]+)</g)].map((m) => m[1]);

  it("añade «Por cliente» tras «Resumen» y la pinta con cada cliente", () => {
    expect(pestanas(pintar(createElement(InicioEquipoVista, { datos: TODOS })))).toEqual(["Resumen", "Por cliente", "Por plataforma", "Por clipper", "Por cuenta", "Objetivos"]);
    const html = pintar(createElement(InicioEquipoVista, { datos: TODOS, filtroInicial: "cliente" }));
    expect(html).toContain("Hugo · Digital Guidance");
    expect(html).toContain("Fernando Ortiz");
    expect(html.indexOf("Hugo · Digital Guidance")).toBeLessThan(html.indexOf("Fernando Ortiz"));
  });

  it("dice que se ven todos los clientes", () => {
    expect(pintar(createElement(InicioEquipoVista, { datos: TODOS }))).toContain("Todos los clientes");
    expect(pintar(createElement(InicioEquipoVista, { datos: PANEL }))).not.toContain("Todos los clientes");
  });

  it("con un cliente elegido no sale la pestaña", () => {
    expect(pestanas(pintar(createElement(InicioEquipoVista, { datos: PANEL })))).not.toContain("Por cliente");
  });

  it("consultaUrl lleva ?cliente=todos", () => {
    expect(consultaUrl({ periodo: "hoy", soloTrial: false, todos: true })).toBe("?cliente=todos");
    expect(consultaUrl({ periodo: "semana", soloTrial: true, todos: true })).toBe("?periodo=semana&trial=1&cliente=todos");
    expect(consultaUrl({ periodo: "hoy", soloTrial: false })).toBe("");
  });

  it("el selector lleva a /?cliente=todos y la pantalla lo lee de la dirección", () => {
    expect(DESTINO_TODOS).toBe("/?cliente=todos");
    expect(conTodosEnUrl("?cliente=todos")).toBe(true);
    expect(conTodosEnUrl(DESTINO_TODOS.slice(1))).toBe(true);
    expect(conTodosEnUrl("?periodo=semana")).toBe(false);
    expect(conTodosEnUrl("")).toBe(false);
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

  it("D1: en 375 px la tabla de 7 columnas se desliza dentro de su caja, no la página entera", () => {
    const html = pintar(createElement(PublicadoVista, { datos: DATOS }));
    const todo = html.slice(html.indexOf('id="publicado-todo"'), html.indexOf('id="publicado-pegando"'));
    expect(todo).toMatch(/<div class="overflow-x-auto"><table>/);
  });

  it("sin nada publicado, lo dice", () => {
    expect(pintar(createElement(PublicadoVista, { datos: { ...DATOS, publicaciones: [], pegando: [] } }))).toContain("Aún no hay nada publicado en tus cuentas.");
  });
});

describe("Inicio: v1 en modo local, InicioEquipo en modo central", () => {
  it("sin MCLIPS_CENTRAL_URL, el Inicio de la v1", () => {
    expect(PaginaInicio().type).toBe(Inicio);
  });

  it("con central, InicioCentral (elige InicioEquipo o, para el clipper, HoyClipper: c2-hoy-clipper.test.ts)", () => {
    process.env.MCLIPS_CENTRAL_URL = "http://127.0.0.1:54321";
    process.env.MCLIPS_CENTRAL_ANON = "anon";
    expect(PaginaInicio().type).toBe(InicioCentral);
  });
});
