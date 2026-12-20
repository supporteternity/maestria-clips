// T3 · V2-FR-010: en modo central, «¿Olvidaste tu contraseña?» de la entrada pide el email y usa el cambio de contraseña
// por email de Supabase Auth (el mismo que Mi perfil, con el enlace a /contrasena-nueva). Doble del central, nunca el real.
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { traducir } from "@/i18n/textos";
import type { SupabaseClient } from "@supabase/supabase-js";
import { prepararApp, peticion } from "../ayuda";
import { DobleCentral, MATEO, activarModoCentral, desactivarModoCentral } from "../doble-central";
import * as recuperar from "@/app/api/sesion/recuperar/route";
import { reiniciarLimites } from "@/lib/limite";
import { ProveedorIdioma } from "@/componentes/Idioma";
import { FormCuenta, FormOlvideCentral, IntroEntrada, pedirEmailContrasena } from "@/componentes/Onboarding";

class DobleConCorreo extends DobleCentral {
  restablecer: string[] = [];
  redirecciones: (string | undefined)[] = [];
  errorRestablecer: { name?: string; message: string; status?: number } | null = null;
  clienteCon(token: string | null): SupabaseClient {
    const c = super.clienteCon(token) as unknown as { auth: Record<string, unknown> };
    c.auth.resetPasswordForEmail = async (email: string, o?: { redirectTo?: string }) => {
      this.restablecer.push(email);
      this.redirecciones.push(o?.redirectTo);
      return { data: this.errorRestablecer ? null : {}, error: this.errorRestablecer };
    };
    return c as unknown as SupabaseClient;
  }
}

const pedir = (cuerpo: unknown) => recuperar.POST(peticion("POST", "/api/sesion/recuperar", { cuerpo }));

describe("POST /api/sesion/recuperar en modo central: email de cambio de contraseña", () => {
  let doble: DobleConCorreo;
  beforeEach(() => {
    prepararApp();
    reiniciarLimites();
    activarModoCentral();
    doble = new DobleConCorreo().instalar();
    doble.usuario(MATEO);
  });
  afterEach(() => {
    doble.quitar();
    desactivarModoCentral();
    vi.restoreAllMocks();
  });

  it("solo con el email: pide a Supabase el email con el enlace a /contrasena-nueva de esta app", async () => {
    const r = await pedir({ email: " Mateo@Prueba.local " });
    expect(r.status, await r.clone().text()).toBe(200);
    expect(await r.json()).toEqual({ enviado: true });
    expect(doble.restablecer).toEqual([MATEO.email]);
    expect(doble.redirecciones).toEqual(["http://127.0.0.1:3000/contrasena-nueva"]);
  });

  it("con un email que no existe responde igual (no dice quién tiene cuenta)", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    doble.errorRestablecer = { name: "AuthApiError", message: "User not found", status: 400 };
    const r = await pedir({ email: "nadie@prueba.local" });
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ enviado: true });
  });

  it("un email mal escrito: 400 sin llamar a Supabase", async () => {
    const r = await pedir({ email: "no-es-un-email" });
    expect(r.status).toBe(400);
    expect(doble.restablecer).toEqual([]);
  });

  it("más de 3 por hora para el mismo email: 429", async () => {
    for (let i = 0; i < 3; i++) expect((await pedir({ email: MATEO.email })).status).toBe(200);
    const r = await pedir({ email: MATEO.email });
    expect(r.status).toBe(429);
    expect(doble.restablecer.length).toBe(3);
  });
});

const pintar = (hijo: ReactElement) => {
  vi.stubGlobal("localStorage", { getItem: () => null });
  return renderToStaticMarkup(createElement(ProveedorIdioma, null, hijo));
};

describe("la entrada en modo central", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("no dice «se crea tu cuenta local» en modo central; en local sí", () => {
    const nada = () => {};
    expect(pintar(createElement(FormCuenta, { central: true, alEntrar: nada, alOlvidar: nada }))).not.toContain("cuenta local");
    expect(pintar(createElement(FormCuenta, { central: false, alEntrar: nada, alOlvidar: nada }))).toContain("cuenta local");
  });

  it("en central, la entrada no enseña los pasos de la v1 ni «Se guarda solo en este equipo»; en local, sí", () => {
    const nada = () => {};
    const central = pintar(createElement("div", null, createElement(IntroEntrada, { paso: "cuenta", central: true }), createElement(FormCuenta, { central: true, alEntrar: nada, alOlvidar: nada })));
    expect(central).not.toContain("Clave de recuperación");
    expect(central).not.toContain("Ubicación");
    expect(central).not.toContain("Se guarda solo en este equipo");
    expect(central).toContain("tu cuenta de Maestria");
    const local = pintar(createElement("div", null, createElement(IntroEntrada, { paso: "cuenta", central: false }), createElement(FormCuenta, { central: false, alEntrar: nada, alOlvidar: nada })));
    expect(local).toContain("Clave de recuperación");
    expect(local).toContain("Se guarda solo en este equipo");
    expect(traducir("en", "onb.sub_central")).not.toBe(traducir("es", "onb.sub_central"));
  });

  it("«¿Olvidaste tu contraseña?» en central pide solo el email (sin clave de recuperación)", () => {
    const h = pintar(createElement(FormOlvideCentral, { alVolver: () => {} }));
    expect(h).toContain('type="email"');
    expect(h).not.toContain("Clave de recuperación");
    expect(h).not.toContain('type="password"');
  });

  it("pedirEmailContrasena manda solo el email a /api/sesion/recuperar", async () => {
    const llamadas: { url: string; cuerpo: unknown }[] = [];
    vi.stubGlobal("localStorage", { getItem: () => null });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        llamadas.push({ url, cuerpo: JSON.parse(String(init?.body ?? "null")) });
        return new Response(JSON.stringify({ enviado: true }), { status: 200 });
      }),
    );
    expect(await pedirEmailContrasena("ana@ejemplo.com")).toEqual({ ok: true });
    expect(llamadas).toEqual([{ url: "/api/sesion/recuperar", cuerpo: { email: "ana@ejemplo.com" } }]);
  });
});
