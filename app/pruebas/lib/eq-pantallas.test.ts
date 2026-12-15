// F2 · pantallas Clientes, Equipo y roles, Invitar, Pide acceso y selector de cliente (como V.clientes y V.equipo de
// docs/maqueta-v2.html). Se pintan en el servidor con datos fijos: aquí solo se mira qué enseña cada rol.
import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ProveedorIdioma } from "@/componentes/Idioma";
import { ClientesVista, SelectorClienteVista } from "@/componentes/EqClientes";
import { EquipoVista } from "@/componentes/EqEquipo";
import { FormInvitar } from "@/componentes/EqInvitar";
import { FormPedirAcceso } from "@/componentes/EqPedirAcceso";
import type { PersonaEquipo, ResumenCliente } from "@/lib/central/equipo";

afterEach(() => vi.unstubAllGlobals());

const pintar = (el: ReactElement) => {
  vi.stubGlobal("localStorage", { getItem: () => null });
  return renderToStaticMarkup(createElement(ProveedorIdioma, null, el));
};
const nada = () => {};
const HUGO = "01JCLIENTEHUGO0000000000000";
const CRIS = "01JCLIENTECRIS0000000000000";

const CLIENTES: ResumenCliente[] = [
  { id: CRIS, nombre: "Fernando Ortiz", directores: [], cuentas: 1, clippers: 1 },
  { id: HUGO, nombre: "Hugo · Digital Guidance", directores: ["Navarro"], cuentas: 3, clippers: 2 },
];

describe("Clientes", () => {
  it("superadmin: tarjetas de cada cliente y «Nuevo cliente»", () => {
    const html = pintar(createElement(ClientesVista, { rol: "superadmin", clientes: CLIENTES, alAbrir: nada, alNuevo: nada }));
    expect(html).toContain("Nuevo cliente");
    expect(html).toContain("Hugo · Digital Guidance");
    expect(html).toContain("Director: Navarro");
    expect(html).toContain("3 cuentas");
    expect(html).toContain("2 clippers");
  });

  it("admin: ve los clientes pero no «Nuevo cliente»", () => {
    const html = pintar(createElement(ClientesVista, { rol: "admin", clientes: CLIENTES, alAbrir: nada, alNuevo: nada }));
    expect(html).toContain("Fernando Ortiz");
    expect(html).not.toContain("Nuevo cliente");
  });
});

describe("selector de cliente", () => {
  const mios = [
    { id: CRIS, nombre: "Fernando Ortiz", rol: "admin" as const },
    { id: HUGO, nombre: "Hugo · Digital Guidance", rol: "admin" as const },
  ];
  it("«Todos los clientes» solo para superadmin y admin", () => {
    for (const rol of ["superadmin", "admin"] as const) {
      expect(pintar(createElement(SelectorClienteVista, { rol, clientes: mios, activo: HUGO, alElegir: nada }))).toContain("Todos los clientes");
    }
    for (const rol of ["director", "clipper"] as const) {
      const html = pintar(createElement(SelectorClienteVista, { rol, clientes: mios, activo: HUGO, alElegir: nada }));
      expect(html).not.toContain("Todos los clientes");
      expect(html).toContain("Hugo · Digital Guidance");
    }
  });

  it("admin de clippers y usuario no tienen selector", () => {
    for (const rol of ["admin_clippers", "usuario"] as const) {
      expect(pintar(createElement(SelectorClienteVista, { rol, clientes: mios, activo: HUGO, alElegir: nada }))).toBe("");
    }
  });
});

const persona = (n: string, rol: PersonaEquipo["rol"], en_prueba = false): PersonaEquipo => ({ persona_id: `id-${n}`, nombre: n, email: `${n}@prueba.local`, rol, en_prueba, responsable_id: null, cliente_id: HUGO });
const EQUIPO = [persona("Navarro", "director"), persona("mateo", "clipper", true), persona("lucia", "clipper")];

describe("Equipo y roles", () => {
  const props = { personas: EQUIPO, solicitudes: [{ id: "S1", email: "n@prueba.local", nombre: "Nuevo", creado_en: "2026-12-15T10:00:00Z" }], yo: "id-Navarro", alInvitar: nada, alEditar: nada, alAprobar: nada, alRechazar: nada };

  it("con permiso de invitar: botón Invitar, pestaña Solicitudes · 1, roles y estado en prueba / con check", () => {
    const html = pintar(createElement(EquipoVista, { ...props, rol: "director", pestana: "personas", alPestana: nada }));
    expect(html).toContain("Invitar");
    expect(html).toContain("Solicitudes · 1");
    expect(html).toContain("Director");
    expect(html).toContain("En prueba");
    expect(html).toContain("Con check");
    // A uno mismo no se le edita.
    expect((html.match(/>Editar<\/button>/g) ?? []).length).toBe(2);
  });

  // B8 (pasada visual, 375 px): la tabla se aplastaba y el email salía letra a letra («ana / @pr / ueba…»).
  it("en móvil la tabla tiene un ancho mínimo y se desplaza dentro de su tarjeta", () => {
    const html = pintar(createElement(EquipoVista, { ...props, rol: "director", pestana: "personas", alPestana: nada }));
    expect(html).toMatch(/<div class="[^"]*overflow-x-auto[^"]*"><table class="[^"]*min-w-\[\d+px\]/);
  });

  it("pestaña Solicitudes: aprobar como (roles que puede dar) y rechazar", () => {
    const html = pintar(createElement(EquipoVista, { ...props, rol: "director", pestana: "solicitudes", alPestana: nada }));
    expect(html).toContain("Nuevo");
    expect(html).toContain("Aprobar");
    expect(html).toContain("Rechazar");
    expect(html).toContain('value="clipper"');
    expect(html).not.toContain('value="admin"');
  });
});

describe("Invitar", () => {
  it("los roles del desplegable son quienPuedeInvitar(rol)", () => {
    const opciones = (html: string) => [...html.matchAll(/<option value="([^"]+)"/g)].map((m) => m[1]);
    const clientes = [{ id: HUGO, nombre: "Hugo", rol: "admin" as const }];
    expect(opciones(pintar(createElement(FormInvitar, { rol: "admin", clientes, activo: HUGO, alHecho: nada, alCancelar: nada })))).toEqual(["director", "admin_clippers", "clipper", "usuario"]);
    expect(opciones(pintar(createElement(FormInvitar, { rol: "director", clientes, activo: HUGO, alHecho: nada, alCancelar: nada })))).toEqual(["clipper"]);
    expect(opciones(pintar(createElement(FormInvitar, { rol: "superadmin", clientes, activo: HUGO, alHecho: nada, alCancelar: nada })))).toEqual(["admin", "director", "admin_clippers", "clipper", "usuario"]);
  });
});

describe("Pide acceso", () => {
  it("pide nombre, email y contraseña", () => {
    const html = pintar(createElement(FormPedirAcceso, { alCancelar: nada }));
    expect(html).toContain("Tu nombre");
    expect(html).toContain('type="email"');
    expect(html).toContain('type="password"');
    expect(html).toContain("Enviar solicitud");
  });
});
