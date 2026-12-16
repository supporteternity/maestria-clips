// A11 · F1b: qué paso enseña Ajustes → Servidor central según el estado (V2-FR-090, 094 y 095).
import { afterEach, beforeEach, describe, it, expect, vi } from "vitest";
import { leerEstadoServidor, pasoServidor, type EstadoServidor } from "@/componentes/AjServidor";
import { es, en } from "@/i18n/v2/f1b";

const BASE: EstadoServidor = {
  modo: "local",
  origen: null,
  ref: null,
  url: null,
  anon_guardada: false,
  token_guardado: false,
  activo: false,
  primera_cuenta_pendiente: false,
};

describe("pasoServidor", () => {
  it("sin token: pegar el token", () => {
    expect(pasoServidor(BASE, null)).toBe("token");
  });

  it("con token y sin preparar: preparar", () => {
    expect(pasoServidor({ ...BASE, token_guardado: true, ref: "abcdefghijklmnopqrst" }, null)).toBe("preparar");
  });

  it("preparado y vacío: crear la primera cuenta", () => {
    expect(pasoServidor({ ...BASE, token_guardado: true, primera_cuenta_pendiente: true, anon_guardada: true }, null)).toBe("primera_cuenta");
  });

  it("en uso y la app trae un esquema más nuevo: «Actualizar mi Supabase»", () => {
    const activo = { ...BASE, modo: "central" as const, origen: "ajustes" as const, activo: true, token_guardado: true };
    expect(pasoServidor(activo, { al_dia: false })).toBe("actualizar");
    expect(pasoServidor(activo, { al_dia: true })).toBe("listo");
  });

  it("en uso sin token guardado: listo (para actualizar hará falta pegar otro)", () => {
    expect(pasoServidor({ ...BASE, modo: "central", activo: true }, null)).toBe("listo_sin_token");
  });

  it("puesto por variables de entorno: solo informa", () => {
    expect(pasoServidor({ ...BASE, modo: "central", origen: "entorno" }, null)).toBe("entorno");
  });
});

describe("textos de f1b", () => {
  it("las mismas claves en español e inglés, todas v2.f1b.*", () => {
    expect(Object.keys(en).sort()).toEqual(Object.keys(es).sort());
    expect(Object.keys(es).every((k) => k.startsWith("v2.f1b."))).toBe(true);
  });
});

describe("C3: Ajustes → Servidor central solo pregunta si el rol puede (sin 403 en la consola)", () => {
  beforeEach(() => vi.stubGlobal("localStorage", { getItem: () => null }));
  afterEach(() => vi.unstubAllGlobals());
  const conSesion = (sesion: object) => {
    const pedidas: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        pedidas.push(url);
        if (url === "/api/sesion") return new Response(JSON.stringify(sesion), { status: 200 });
        return new Response(JSON.stringify({ ...BASE, modo: "central" }), { status: 200 });
      }),
    );
    return pedidas;
  };

  it("modo central con admin: no pide /api/central/servidor y se oculta", async () => {
    const pedidas = conSesion({ modo: "central", hay_cuenta: true, sesion_abierta: true, rol: "admin" });
    expect(await leerEstadoServidor()).toEqual({ oculto: true });
    expect(pedidas).not.toContain("/api/central/servidor");
  });

  it("modo central sin rol (sin cliente elegido): tampoco pregunta", async () => {
    const pedidas = conSesion({ modo: "central", hay_cuenta: true, sesion_abierta: true, rol: null });
    expect(await leerEstadoServidor()).toEqual({ oculto: true });
    expect(pedidas).not.toContain("/api/central/servidor");
  });

  it("modo central con superadmin: lo pide y lo enseña", async () => {
    const pedidas = conSesion({ modo: "central", hay_cuenta: true, sesion_abierta: true, rol: "superadmin" });
    const r = await leerEstadoServidor();
    expect(pedidas).toContain("/api/central/servidor");
    expect("estado" in r && r.estado.modo).toBe("central");
  });

  it("modo local: lo pide como siempre (la dueña de la instalación lo prepara)", async () => {
    const pedidas = conSesion({ modo: "local", hay_cuenta: true, sesion_abierta: true });
    expect("estado" in (await leerEstadoServidor())).toBe(true);
    expect(pedidas).toContain("/api/central/servidor");
  });

  it("si la API niega igualmente (403), se oculta sin error", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) =>
        url === "/api/sesion"
          ? new Response(JSON.stringify({ modo: "local", sesion_abierta: true }), { status: 200 })
          : new Response(JSON.stringify({ error: { codigo: "sin_permiso", mensaje: "No" } }), { status: 403 }),
      ),
    );
    expect(await leerEstadoServidor()).toEqual({ oculto: true });
  });
});
