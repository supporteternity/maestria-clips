import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { NAVEGACION, SUELTOS, GRUPOS_NAVEGACION, enlaceActivo, rutaDe, tituloDocumento } from "@/componentes/navegacion";
import { TEXTOS } from "@/i18n/textos";

const APP = path.resolve(__dirname, "../../src/app");

describe("navegación principal", () => {
  it("cada enlace tiene su página, su icono y su texto en los dos idiomas", () => {
    expect(NAVEGACION.length).toBeGreaterThanOrEqual(7);
    for (const n of NAVEGACION) {
      expect(fs.existsSync(path.join(APP, rutaDe(n.href), "page.tsx")), `falta la página de ${n.href}`).toBe(true);
      expect(n.icono, `${n.href} sin icono`).toBeTruthy();
      expect(TEXTOS.es[n.clave], `es.${n.clave}`).toBeTruthy();
      expect(TEXTOS.en[n.clave], `en.${n.clave}`).toBeTruthy();
    }
  });

  it("tiene la pantalla Cuentas (A1)", () => {
    expect(NAVEGACION.map((n) => n.href)).toContain("/cuentas");
  });

  it("tiene la pantalla Estilos (A3)", () => {
    expect(NAVEGACION.map((n) => n.href)).toContain("/estilos");
  });

  it("tiene las pantallas de configuración: Mi marca, Ajustes y Sistema (A4, A5, A7)", () => {
    expect(NAVEGACION.map((n) => n.href)).toEqual(expect.arrayContaining(["/marca", "/ajustes", "/sistema"]));
  });

  it("no repite enlaces", () => {
    const hrefs = NAVEGACION.map((n) => n.href);
    expect(new Set(hrefs).size).toBe(hrefs.length);
  });

  it("F1: Inicio suelto y los grupos Ideas, Crear, Publicar y Sistema; Mi marca al fondo de Sistema (diseño 2026-12-19)", () => {
    expect(SUELTOS.map((e) => e.href)).toEqual(["/"]);
    expect(GRUPOS_NAVEGACION.map((g) => g.id)).toEqual(["ideas", "crear", "publicar", "sistema"]);
    expect(GRUPOS_NAVEGACION.map((g) => g.enlaces.map((e) => e.href))).toEqual([
      ["/competencia", "/videos#guiones"],
      ["/videos", "/versiones", "/estilos", "/carruseles", "/jugo"],
      ["/publicar", "/trials", "/cuentas", "/metricas", "/reels"],
      ["/sistema", "/logs", "/logs?pestana=errores", "/ajustes", "/marca"],
    ]);
    const todas = [...SUELTOS, ...GRUPOS_NAVEGACION.flatMap((g) => g.enlaces)].map((e) => e.href);
    expect([...todas].sort()).toEqual(NAVEGACION.map((n) => n.href).sort());
    for (const g of GRUPOS_NAVEGACION) {
      expect(TEXTOS.es[g.clave], `es.${g.clave}`).toBeTruthy();
      expect(TEXTOS.en[g.clave], `en.${g.clave}`).toBeTruthy();
    }
  });

  it("F1 (P4): «Errores» abre Logs › Errores y lleva el contador", () => {
    const errores = NAVEGACION.find((n) => n.href === "/logs?pestana=errores");
    expect(errores?.contador).toBe("errores");
    expect(TEXTOS.es[errores!.clave]).toBe("Errores");
    expect(NAVEGACION.filter((n) => n.contador)).toHaveLength(1);
  });

  it("F1: enlaceActivo dice qué enlace marcar con aria-current", () => {
    expect(enlaceActivo("/logs", null)).toBe("/logs");
    expect(enlaceActivo("/logs", "actividad")).toBe("/logs");
    expect(enlaceActivo("/logs", "errores")).toBe("/logs?pestana=errores");
    expect(enlaceActivo("/videos", null)).toBe("/videos");
    expect(enlaceActivo("/publicar", null)).toBe("/publicar");
    expect(enlaceActivo("/", null)).toBe("/");
    // F6: la entrada (/bienvenida) ya no es Inicio: no marca nada.
    expect(enlaceActivo("/bienvenida", null)).toBeNull();
    expect(enlaceActivo("/no-existe", null)).toBeNull();
  });

  it("C5: Carruseles en Crear, con el icono de la maqueta, y su detalle marca la entrada", () => {
    const c = NAVEGACION.find((n) => n.href === "/carruseles");
    expect(c?.icono.displayName ?? (c?.icono as { render?: { displayName?: string } })?.render?.displayName).toMatch(/GalleryHorizontal/);
    expect(TEXTOS.es["nav.carruseles"]).toBe("Carruseles");
    expect(TEXTOS.en["nav.carruseles"]).toBe("Carousels");
    expect(enlaceActivo("/carruseles/01ABC", null)).toBe("/carruseles");
    expect(tituloDocumento("/carruseles/01ABC", null, (k) => TEXTOS.es[k])).toBe("Carruseles · Maestria Clips");
    // Solo el detalle de una ruta del menú: una subruta de Inicio («/») no marca Inicio.
    expect(enlaceActivo("/no-existe/1", null)).toBeNull();
  });

  it("rutaDe quita la pestaña y el ancla", () => {
    expect(rutaDe("/logs?pestana=errores")).toBe("/logs");
    expect(rutaDe("/videos#guiones")).toBe("/videos");
    expect(rutaDe("/marca")).toBe("/marca");
  });
});

describe("título de la pestaña por pantalla (opción d, VoiceOver lo anuncia al cambiar)", () => {
  const es = (c: keyof typeof TEXTOS.es) => TEXTOS.es[c];
  const en = (c: keyof typeof TEXTOS.en) => TEXTOS.en[c];
  it("cada pantalla del menú: «<pantalla> · Maestria Clips», en el idioma de la interfaz", () => {
    expect(tituloDocumento("/", null, es)).toBe("Inicio · Maestria Clips");
    expect(tituloDocumento("/publicar", null, es)).toBe("Publicar · Maestria Clips");
    expect(tituloDocumento("/trials", null, es)).toBe("Trial Reels · Maestria Clips");
    expect(tituloDocumento("/cuentas", null, en)).toBe(`${TEXTOS.en["nav.cuentas"]} · Maestria Clips`);
    for (const n of NAVEGACION.filter((x) => !x.href.includes("#"))) {
      const [ruta, q] = n.href.split("?");
      const pestana = q ? new URLSearchParams(q).get("pestana") : null;
      expect(tituloDocumento(ruta, pestana, es)).toBe(`${TEXTOS.es[n.clave]} · Maestria Clips`);
    }
  });
  it("Logs con la pestaña Errores, la bienvenida y una ruta desconocida", () => {
    expect(tituloDocumento("/logs", "errores", es)).toBe(`${TEXTOS.es["f1.errores"]} · Maestria Clips`);
    expect(tituloDocumento("/bienvenida", null, es)).toBe("Bienvenida · Maestria Clips");
    expect(tituloDocumento("/no-existe", null, es)).toBe("Maestria Clips");
    // C3: con el menú de un rol que no tiene la pantalla, el título sale igual (de la lista completa).
    expect(tituloDocumento("/sistema", null, es, [NAVEGACION[0]])).toBe("Claude CLI y MCP · Maestria Clips");
    expect(tituloDocumento("/no-existe", null, es, [NAVEGACION[0]])).toBe("Maestria Clips");
  });
});
