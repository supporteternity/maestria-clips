// F2 · pantallas Clientes, Equipo y roles, Invitar, Pide acceso y selector de cliente (como V.clientes y V.equipo de
// docs/maqueta-v2.html). Se pintan en el servidor con datos fijos: aquí solo se mira qué enseña cada rol.
import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ProveedorIdioma } from "@/componentes/Idioma";
import { ClientesVista, SelectorClienteVista, activoDelSelector } from "@/componentes/EqClientes";
import { BloqueMeta, EquipoVista, haceCuanto, puedeFijarMeta } from "@/componentes/EqEquipo";
import { traducir } from "@/i18n/textos";
import { FormInvitar } from "@/componentes/EqInvitar";
import { CLAVE_CODIGO_ACCESO, FormPedirAcceso, codigoAccesoDe, guardarCodigoAcceso } from "@/componentes/EqPedirAcceso";
import type { PersonaEquipo, ResumenCliente } from "@/lib/central/equipo";

afterEach(() => vi.unstubAllGlobals());

const pintar = (el: ReactElement) => {
  vi.stubGlobal("localStorage", { getItem: () => null });
  return renderToStaticMarkup(createElement(ProveedorIdioma, null, el));
};
const nada = () => {};
const HUGO = "01JCJ0HN000000000000000000";
const CRIS = "01JCCR1S000000000000000000";

const CLIENTES: ResumenCliente[] = [
  { id: CRIS, nombre: "Fernando Ortiz", directores: [], cuentas: 1, clippers: 1, vistas_mes: 1 },
  { id: HUGO, nombre: "Hugo · Digital Guidance", directores: ["Navarro"], cuentas: 3, clippers: 2, vistas_mes: 98500 },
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

  // C4 (pasada visual): «1 cuentas» y «1 clippers»; y faltaban las vistas del mes de la maqueta.
  it("singular con 1 y las vistas del mes en cada tarjeta", () => {
    const html = pintar(createElement(ClientesVista, { rol: "superadmin", clientes: CLIENTES, alAbrir: nada, alNuevo: nada }));
    expect(html).toContain("1 cuenta<");
    expect(html).toContain("1 clipper<");
    expect(html).not.toMatch(/>1 (cuentas|clippers)</);
    expect(html).toContain("98.500 vistas/mes");
    expect(html).toContain("1 vista/mes");
  });

  it("en inglés también singular y plural", () => {
    expect(traducir("en", "v2.f2.cuentas", { n: 1 })).toBe("1 account");
    expect(traducir("en", "v2.f2.cuentas", { n: 3 })).toBe("3 accounts");
    expect(traducir("en", "v2.f2.clippers", { n: 1 })).toBe("1 clipper");
    expect(traducir("en", "v2.f2.clippers", { n: 2 })).toBe("2 clippers");
    expect(traducir("en", "v2.c4.vistas_mes", { n: 2, v: "2" })).toBe("2 views/month");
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

  it("en Inicio con «Todos los clientes» (fase 9) el selector lo marca; solo superadmin y admin, y solo en Inicio", () => {
    expect(activoDelSelector("admin", "/", "?cliente=todos", HUGO)).toBe("todos");
    expect(activoDelSelector("superadmin", "/", "?periodo=semana&cliente=todos", HUGO)).toBe("todos");
    expect(activoDelSelector("admin", "/", "", HUGO)).toBe(HUGO);
    expect(activoDelSelector("admin", "/clientes", "?cliente=todos", HUGO)).toBe(HUGO);
    expect(activoDelSelector("director", "/", "?cliente=todos", HUGO)).toBe(HUGO);
    expect(activoDelSelector("admin", null, "?cliente=todos", null)).toBe(null);
    const html = pintar(createElement(SelectorClienteVista, { rol: "admin", clientes: mios, activo: "todos", alElegir: nada }));
    expect(html).toMatch(/<option value="todos" selected="">Todos los clientes<\/option>/);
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

  // C4 (pasada visual): columnas «Clientes» y «Último acceso» de la maqueta.
  it("columnas Clientes y Último acceso", () => {
    const ahora = new Date("2026-12-15T12:00:00Z");
    const personas: PersonaEquipo[] = [
      { ...persona("Navarro", "director"), clientes: ["Hugo · Digital Guidance", "Fernando Ortiz"], ultimo_acceso: "2026-12-15T11:40:00Z" },
      { ...persona("fernando", "superadmin"), cliente_id: null, clientes: [], ultimo_acceso: "2026-12-14T09:00:00Z" },
      { ...persona("mateo", "clipper", true), clientes: ["Hugo · Digital Guidance"], ultimo_acceso: null },
    ];
    const html = pintar(createElement(EquipoVista, { ...props, personas, ahora, rol: "director", pestana: "personas", alPestana: nada }));
    expect(html).toContain(">Clientes<");
    expect(html).toContain(">Último acceso<");
    expect(html).toContain("Hugo · Digital Guidance, Fernando Ortiz");
    expect(html).toContain(">Todos<");
    expect(html).toContain("hace 20 min");
    expect(html).toContain("ayer");
    expect(html).toContain("Nunca");
  });

  it("haceCuanto: ahora, minutos, horas, ayer, días, nunca y sin dato", () => {
    const ahora = new Date("2026-12-15T12:00:00Z");
    const h = (ms: number) => haceCuanto(new Date(ahora.getTime() - ms).toISOString(), ahora);
    expect(h(30_000)).toEqual({ clave: "v2.c4.ahora", n: 0 });
    expect(h(20 * 60_000)).toEqual({ clave: "v2.c4.hace_min", n: 20 });
    expect(h(2 * 3_600_000)).toEqual({ clave: "v2.c4.hace_h", n: 2 });
    expect(h(30 * 3_600_000)).toEqual({ clave: "v2.c4.ayer", n: 1 });
    expect(h(5 * 86_400_000)).toEqual({ clave: "v2.c4.hace_dias", n: 5 });
    expect(haceCuanto(null, ahora)).toEqual({ clave: "v2.c4.nunca", n: 0 });
    expect(haceCuanto(undefined, ahora)).toEqual({ clave: "v2.c4.acceso_sin_dato", n: 0 });
    // Un reloj algo adelantado en el central no da «hace -1 min».
    expect(h(-60_000)).toEqual({ clave: "v2.c4.ahora", n: 0 });
  });

  it("pestaña Solicitudes: aprobar como (roles que puede dar) y rechazar", () => {
    const html = pintar(createElement(EquipoVista, { ...props, rol: "director", pestana: "solicitudes", alPestana: nada }));
    expect(html).toContain("Nuevo");
    expect(html).toContain("Aprobar");
    expect(html).toContain("Rechazar");
    expect(html).toContain('value="clipper"');
    expect(html).not.toContain('value="admin"');
  });

  it("auditoría 18-dic: las invitaciones vigentes salen con «Anular invitación»; la de quien ya está en el equipo, no", () => {
    const invitaciones = [
      { id: "I1", email: "invitada@prueba.local", rol: "clipper" as const, creado_en: "2026-12-15T10:00:00Z" },
      { id: "I2", email: EQUIPO[0].email, rol: "clipper" as const, creado_en: "2026-12-15T10:00:00Z" },
    ];
    const html = pintar(createElement(EquipoVista, { ...props, invitaciones, alAnular: nada, rol: "director", pestana: "solicitudes", alPestana: nada }));
    expect(html).toContain("invitada@prueba.local");
    expect(html).toContain("Anular invitación");
    expect(html.match(/Anular invitación/g)).toHaveLength(1);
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
  it("con el código del enlace: pide nombre, email y contraseña (no pregunta el cliente)", () => {
    const html = pintar(createElement(FormPedirAcceso, { alCancelar: nada, codigo: "c0d1g0" }));
    expect(html).toContain("Tu nombre");
    expect(html).toContain('type="email"');
    expect(html).toContain('type="password"');
    expect(html).toContain("Enviar solicitud");
    expect(html).not.toMatch(/<select/);
  });

  // DECISIONES 3.8: sin enlace con cliente no se pide a ciegas; la pantalla lo explica y no enseña el formulario.
  it("sin código: explica que hace falta el enlace de su equipo y no enseña el formulario", () => {
    const html = pintar(createElement(FormPedirAcceso, { alCancelar: nada }));
    expect(html).toContain("necesitas el enlace");
    expect(html).not.toContain('type="password"');
    expect(html).not.toContain("Enviar solicitud");
  });

  it("el código sale de ?acceso= de la URL", () => {
    expect(codigoAccesoDe("http://127.0.0.1:4317/bienvenida?unirme=abc&acceso=c0d1g0")).toBe("c0d1g0");
    expect(codigoAccesoDe("http://127.0.0.1:4317/bienvenida")).toBeNull();
    expect(codigoAccesoDe("no es una url")).toBeNull();
  });

  it("la entrada guarda el código antes de limpiar la URL (y nada si no lo trae)", () => {
    const guardado = new Map<string, string>();
    vi.stubGlobal("sessionStorage", { setItem: (k: string, v: string) => guardado.set(k, v) });
    guardarCodigoAcceso("http://127.0.0.1:4317/bienvenida?unirme=abc");
    expect(guardado.size).toBe(0);
    guardarCodigoAcceso("http://127.0.0.1:4317/bienvenida?unirme=abc&acceso=c0d1g0");
    expect(guardado.get(CLAVE_CODIGO_ACCESO)).toBe("c0d1g0");
  });
});

describe("Equipo: enlace para pedir acceso (DECISIONES 3.8)", () => {
  it("quien invita ve «Copiar enlace para pedir acceso»; el clipper no", () => {
    const base = { personas: [], solicitudes: [], yo: "", pestana: "personas" as const, alPestana: nada, alInvitar: nada, alEditar: nada, alAprobar: nada, alRechazar: nada };
    expect(pintar(createElement(EquipoVista, { ...base, rol: "director" }))).toContain("Copiar enlace para pedir acceso");
    expect(pintar(createElement(EquipoVista, { ...base, rol: "clipper" }))).not.toContain("Copiar enlace para pedir acceso");
  });
});

// Meta por persona (diseño 2026-12-19): en «Editar» de un clipper, «Meta diaria» con la global como pista.
describe("Meta diaria en Editar", () => {
  const clipper = (responsable_id: string | null): PersonaEquipo => ({ persona_id: "id-Mateo", nombre: "Mateo", email: "mateo@prueba.local", rol: "clipper", en_prueba: false, responsable_id, cliente_id: HUGO });

  it("la ven superadmin, admin y director con cualquier clipper; el admin de clippers solo con los suyos; nunca con otros roles", () => {
    expect(puedeFijarMeta("superadmin", "yo", clipper(null))).toBe(true);
    expect(puedeFijarMeta("admin", "yo", clipper(null))).toBe(true);
    expect(puedeFijarMeta("director", "yo", clipper(null))).toBe(true);
    expect(puedeFijarMeta("admin_clippers", "yo", clipper("yo"))).toBe(true);
    expect(puedeFijarMeta("admin_clippers", "yo", clipper("otro"))).toBe(false);
    expect(puedeFijarMeta("admin", "yo", { ...clipper(null), rol: "director" })).toBe(false);
    expect(puedeFijarMeta("clipper", "yo", clipper(null))).toBe(false);
  });

  it("dos casillas con la meta propia y la global como pista, y «Guardar meta»", () => {
    const html = pintar(createElement(BloqueMeta, { persona: "id-Mateo", inicial: { meta_clips_dia: 7, meta_trials_dia: null, global_clips: 5, global_trials: 10 } }));
    expect(html).toContain("Meta diaria");
    expect(html).toMatch(/type="number"[^>]*value="7"/);
    expect(html).toContain('placeholder="Global: 10"');
    expect(html).toContain("Guardar meta");
    expect(html).toContain("Vacía = la global");
  });

  it("textos en inglés", () => {
    expect(traducir("en", "v2.f2.meta_titulo")).toBe("Daily goal");
    expect(traducir("en", "v2.f2.meta_guardar")).toBe("Save goal");
    expect(traducir("en", "v2.f2.meta_global", { n: 10 })).toBe("Global: 10");
  });
});
