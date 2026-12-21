// P6 · Cabecera: nombre de la marca (FR-006) y, sin sesión, solo el logo, el idioma y el tema (sin menús).
// F1 · Con sesión: barra lateral de la maqueta v1 (grupos, aria-current, contador de Errores, tarjeta con el email) y cabecera azul.
import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ProveedorIdioma } from "@/componentes/Idioma";
import { CabeceraVista, cargarEstadoCabecera } from "@/componentes/Cabecera";
import { tituloDocumento } from "@/componentes/navegacion";
import { TEXTOS } from "@/i18n/textos";

afterEach(() => vi.unstubAllGlobals());

function fetchFalso(rutas: Record<string, { status: number; cuerpo: unknown }>) {
  const pedidas: string[] = [];
  vi.stubGlobal("localStorage", { getItem: () => null });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      pedidas.push(url);
      const r = rutas[url] ?? { status: 404, cuerpo: { error: { codigo: "no_encontrado", mensaje: "No existe." } } };
      return new Response(JSON.stringify(r.cuerpo), { status: r.status });
    }),
  );
  return pedidas;
}

describe("cargarEstadoCabecera", () => {
  it("sin cuenta: sin sesión, sin nombre y no pide la marca", async () => {
    const pedidas = fetchFalso({ "/api/sesion": { status: 200, cuerpo: { hay_cuenta: false, sesion_abierta: false, persona: null } } });
    expect(await cargarEstadoCabecera()).toEqual({ sesion: false, nombre: null, email: null, errores: 0 });
    expect(pedidas).toEqual(["/api/sesion"]);
  });

  it("con sesión: el nombre de GET /api/marca, el email de la sesión y los errores sin arreglar", async () => {
    const pedidas = fetchFalso({
      "/api/sesion": { status: 200, cuerpo: { hay_cuenta: true, sesion_abierta: true, persona: { id: "P", email: "ana@estudio.test" } } },
      "/api/marca": { status: 200, cuerpo: { id: "M", nombre: "Estudio Vallarta" } },
      "/api/errores?estado=pendientes": { status: 200, cuerpo: { errores: [{ id: "E1" }, { id: "E2" }] } },
    });
    expect(await cargarEstadoCabecera()).toEqual({ sesion: true, nombre: "Estudio Vallarta", email: "ana@estudio.test", errores: 2 });
    expect(pedidas).toEqual(expect.arrayContaining(["/api/sesion", "/api/marca", "/api/errores?estado=pendientes"]));
  });

  it("si la marca o los errores fallan: sin nombre (cae a «Maestria Clips») y 0 errores", async () => {
    fetchFalso({ "/api/sesion": { status: 200, cuerpo: { hay_cuenta: true, sesion_abierta: true, persona: { id: "P" } } } });
    expect(await cargarEstadoCabecera()).toEqual({ sesion: true, nombre: null, email: null, errores: 0 });
  });
});

describe("CabeceraVista", () => {
  type Estado = { sesion: boolean; nombre: string | null; email?: string | null; errores?: number };
  const pintar = (estado: Estado, ruta = "/bienvenida", pestana: string | null = null) => {
    vi.stubGlobal("localStorage", { getItem: () => null });
    return renderToStaticMarkup(
      createElement(
        ProveedorIdioma,
        null,
        createElement(CabeceraVista, { ruta, pestana, estado: { email: null, errores: 0, ...estado } }, createElement("p", null, "CONTENIDO")),
      ),
    );
  };

  it("sin sesión: «Maestria Clips», el idioma y el tema; sin barra lateral, menús ni «Salir»", () => {
    const html = pintar({ sesion: false, nombre: null });
    expect(html).toContain("Maestria Clips");
    expect(html).not.toContain("<nav");
    expect(html).not.toContain("<aside");
    expect(html).not.toContain("Salir");
    expect(html).toContain("Idioma");
    expect(html).toMatch(/aria-label="Tema: Sistema/);
    expect(html).toContain("CONTENIDO");
  });

  it("con sesión: el nombre de la marca, la barra lateral con los menús, «Salir» y el contenido", () => {
    const html = pintar({ sesion: true, nombre: "Estudio Vallarta" });
    expect(html).toContain("Estudio Vallarta");
    expect(html).toContain("<aside");
    expect(html).toContain("<nav");
    expect(html).toContain("Salir");
    expect(html).toContain("CONTENIDO");
  });

  it("opción d: con sesión, lo primero es un enlace «Saltar al contenido» a #contenido (antes del menú lateral)", () => {
    const html = pintar({ sesion: true, nombre: null }, "/publicar");
    const salto = html.indexOf('<a href="#contenido" class="saltar">Saltar al contenido</a>');
    expect(salto).toBeGreaterThanOrEqual(0);
    expect(salto).toBeLessThan(html.indexOf("<aside"));
    expect(html.indexOf("<a ")).toBe(salto);
  });

  it("opción d: pinta el <title> de la pantalla (con y sin sesión), y el layout no fija otro que lo pise", async () => {
    expect(pintar({ sesion: true, nombre: null }, "/publicar")).toContain("<title>Publicar · Maestria Clips</title>");
    expect(pintar({ sesion: false, nombre: null }, "/bienvenida")).toContain("<title>Bienvenida · Maestria Clips</title>");
    const { metadata } = await import("@/app/layout");
    expect(metadata.title, "con metadata.title, Next vuelve a poner «Maestria Clips» tras hidratar").toBeUndefined();
  });

  it("con sesión pero sin nombre: «Maestria Clips»", () => {
    expect(pintar({ sesion: true, nombre: null })).toContain("Maestria Clips");
  });

  it("F1: la ruta activa lleva aria-current y su nombre sale de título en la cabecera azul", () => {
    const html = pintar({ sesion: true, nombre: null }, "/estilos");
    expect(html).toMatch(/<a(?=[^>]*href="\/estilos")(?=[^>]*aria-current="page")/);
    expect(html.match(/aria-current="page"/g)).toHaveLength(1);
    expect(html).toMatch(/<header class="cabecera[^"]*"[\s\S]*Estilos de edición[\s\S]*<\/header>/);
  });

  it("Front fácil: /versiones se llama «Editar» en el menú, la cabecera y la pestaña (en: «Edit»)", () => {
    const html = pintar({ sesion: true, nombre: null }, "/versiones");
    expect(html).toMatch(/<a(?=[^>]*href="\/versiones")(?=[^>]*aria-current="page")[^>]*>[\s\S]*?Editar[\s\S]*?<\/a>/);
    expect(html).toMatch(/<header class="cabecera[^"]*"[\s\S]*Editar[\s\S]*<\/header>/);
    expect(html).not.toMatch(/>Versiones</);
    expect(tituloDocumento("/versiones", null, (c) => TEXTOS.es[c])).toBe("Editar · Maestria Clips");
    expect(tituloDocumento("/versiones", null, (c) => TEXTOS.en[c])).toBe("Edit · Maestria Clips");
  });

  it("Recorrido 20-dic: Publicar sin clips manda a Editar (no a «Vídeos y clips»)", () => {
    expect(TEXTOS.es["c.pub_sin_clips"]).toBe("Aún no hay clips. Crea uno en Editar.");
    expect(TEXTOS.en["c.pub_sin_clips"]).toBe("No clips yet. Create one in Edit.");
  });

  it("Front fácil: «Guiones» se marca en /guiones (también con ?guion= abierto) y no en /videos", () => {
    const enGuiones = pintar({ sesion: true, nombre: null }, "/guiones");
    expect(enGuiones).toMatch(/<a(?=[^>]*href="\/guiones")(?=[^>]*aria-current="page")/);
    expect(enGuiones.match(/aria-current="page"/g)).toHaveLength(1);
    expect(pintar({ sesion: true, nombre: null }, "/videos")).not.toMatch(/<a(?=[^>]*href="\/guiones")(?=[^>]*aria-current="page")/);
  });

  it("F1 (P4): Logs › Errores marca «Errores», no «Logs», y enseña el contador si hay errores", () => {
    const html = pintar({ sesion: true, nombre: null, errores: 3 }, "/logs", "errores");
    expect(html).toMatch(/<a(?=[^>]*href="\/logs\?pestana=errores")(?=[^>]*aria-current="page")/);
    expect(html).not.toMatch(/<a(?=[^>]*href="\/logs")(?=[^>]*aria-current="page")/);
    expect(html).toMatch(/class="num"[^>]*>3</);
    expect(pintar({ sesion: true, nombre: null, errores: 0 }, "/logs")).not.toContain('class="num"');
  });

  it("F1: tarjeta de abajo con el email, el idioma, Ajustes y Salir", () => {
    const html = pintar({ sesion: true, nombre: null, email: "ana@estudio.test" }, "/marca");
    expect(html).toContain("ana@estudio.test");
    expect(html).toContain("Idioma");
    expect(html).toMatch(/aria-label="Ajustes"/);
    expect(html).toMatch(/aria-label="Salir"/);
  });

  it("F1: cabecera azul con el botón de tema y, para pantallas estrechas, el botón ☰ que abre el cajón", () => {
    const html = pintar({ sesion: true, nombre: null }, "/videos");
    expect(html).toMatch(/aria-label="Tema: Sistema/);
    expect(html).toMatch(/<button[^>]*aria-label="Abrir el menú"[^>]*aria-expanded="false"[^>]*aria-controls="lateral"/);
    expect(html).toMatch(/<aside[^>]*id="lateral"/);
  });
});

describe("aviso de sesión del onboarding a la cabecera", () => {
  it("avisarSesion lanza EVENTO_SESION para que la cabecera se vuelva a leer sin cambiar de pantalla", async () => {
    const { EVENTO_SESION, avisarSesion } = await import("@/componentes/Cabecera");
    const recibidos: string[] = [];
    vi.stubGlobal("window", { dispatchEvent: (e: Event) => recibidos.push(e.type) });
    avisarSesion();
    expect(EVENTO_SESION).toBe("mclips:sesion");
    expect(recibidos).toEqual(["mclips:sesion"]);
  });
});
