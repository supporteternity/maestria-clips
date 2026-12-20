// PUT /api/central/perfil/contrasena: cambiar la contraseña desde Ajustes con la actual y la nueva, sin email
// (docs/superpowers/specs/2026-12-19-cambiar-contrasena-design.md). Doble del central, nunca Supabase real.
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { prepararApp, peticion, cookieDe } from "../ayuda";
import { DobleCentral, MATEO, FERNANDO, ID_HUGO, activarModoCentral, desactivarModoCentral } from "../doble-central";
import * as sesion from "@/app/api/sesion/route";
import * as contrasena from "@/app/api/central/perfil/contrasena/route";
import { reiniciarLimites } from "@/lib/limite";
import { entrarCentral } from "@/lib/central/sesion-central";

/** El doble con updateUser/signOut: updateUser solo vale en un cliente que ha entrado, y cambia la contraseña del usuario. */
class DobleCambio extends DobleCentral {
  salidas = 0;
  errorActualizar: { name?: string; message: string; status?: number; code?: string } | null = null;
  clienteCon(token: string | null): SupabaseClient {
    const c = super.clienteCon(token) as unknown as { auth: Record<string, (...a: never[]) => Promise<unknown>> };
    const entrar = c.auth.signInWithPassword;
    let quien: string | null = null;
    c.auth.signInWithPassword = async (cred: { email: string; password: string }) => {
      const r = (await entrar(cred as never)) as { data: { user: { id: string } | null }; error: unknown };
      quien = r.error ? null : (r.data.user?.id ?? null);
      return r;
    };
    c.auth.updateUser = async ({ password }: { password: string }) => {
      if (this.caido) return { data: { user: null }, error: { name: "AuthRetryableFetchError", message: "fetch failed", status: 0 } };
      const u = this.usuarios.find((x) => x.id === quien);
      if (!u) return { data: { user: null }, error: { name: "AuthSessionMissingError", message: "Auth session missing!", status: 400 } };
      if (this.errorActualizar) return { data: { user: null }, error: this.errorActualizar };
      if (u.contrasena === password) return { data: { user: null }, error: { name: "AuthApiError", message: "same", status: 422, code: "same_password" } };
      u.contrasena = password;
      return { data: { user: { id: u.id } }, error: null };
    };
    c.auth.signOut = async () => {
      this.salidas += 1;
      return { error: null };
    };
    return c as unknown as SupabaseClient;
  }
}

let doble: DobleCambio;

beforeEach(() => {
  prepararApp();
  reiniciarLimites();
  activarModoCentral();
  doble = new DobleCambio().instalar();
  doble.usuario({ ...MATEO });
  doble.usuario({ ...FERNANDO });
  doble.cliente(ID_HUGO, "Hugo · Digital Guidance");
  doble.membresia(MATEO.id, ID_HUGO, "clipper");
});

afterEach(() => {
  doble.quitar();
  desactivarModoCentral();
});

async function entrar(u: { email: string; contrasena: string } = MATEO): Promise<string> {
  const r = await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: u.email, contrasena: u.contrasena } }));
  expect(r.status).toBe(200);
  return cookieDe(r);
}

const cambiar = (cookie: string | undefined, cuerpo: unknown) => contrasena.PUT(peticion("PUT", "/api/central/perfil/contrasena", { cookie, cuerpo }));
const contrasenaDe = (id: string) => doble.usuarios.find((u) => u.id === id)!.contrasena;

describe("PUT /api/central/perfil/contrasena", () => {
  it("sin sesión, 401 y no cambia nada", async () => {
    expect((await cambiar(undefined, { actual: MATEO.contrasena, nueva: "nueva-segura-1" })).status).toBe(401);
    expect(contrasenaDe(MATEO.id)).toBe(MATEO.contrasena);
  });

  it("tras cambiarla, sin red abre la nueva y ya no la antigua", async () => {
    expect((await cambiar(await entrar(), { actual: MATEO.contrasena, nueva: "nueva-segura-1" })).status).toBe(200);
    doble.caido = true;
    expect((await entrarCentral(MATEO.email, MATEO.contrasena).catch((x) => x)).codigo).toBe("credenciales");
    expect((await entrarCentral(MATEO.email, "nueva-segura-1")).sin_red).toBe(true);
  });

  it("con la actual bien, cambia la contraseña de quien tiene la sesión y cierra la sesión auxiliar", async () => {
    const r = await cambiar(await entrar(), { actual: MATEO.contrasena, nueva: "nueva-segura-1" });
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ cambiada: true });
    expect(contrasenaDe(MATEO.id)).toBe("nueva-segura-1");
    expect(contrasenaDe(FERNANDO.id)).toBe(FERNANDO.contrasena);
    expect(doble.salidas).toBe(1);
  });

  it("el superadmin también puede", async () => {
    const r = await cambiar(await entrar(FERNANDO), { actual: FERNANDO.contrasena, nueva: "nueva-segura-2" });
    expect(r.status).toBe(200);
    expect(contrasenaDe(FERNANDO.id)).toBe("nueva-segura-2");
  });

  it("con la actual mal, 400 contrasena_actual_mal en el campo «actual» y no cambia nada", async () => {
    const r = await cambiar(await entrar(), { actual: "no-es-esta", nueva: "nueva-segura-1" });
    expect(r.status).toBe(400);
    const j = await r.json();
    expect(j.error).toMatchObject({ codigo: "contrasena_actual_mal", campo: "actual" });
    expect(j.error.mensaje_en).toBeTruthy();
    expect(contrasenaDe(MATEO.id)).toBe(MATEO.contrasena);
  });

  it("valida la nueva (8–72) y la actual antes de llamar al central", async () => {
    const cookie = await entrar();
    const antes = doble.llamadas.entrar;
    for (const cuerpo of [{ actual: MATEO.contrasena, nueva: "corta" }, { actual: MATEO.contrasena, nueva: "x".repeat(73) }, { actual: MATEO.contrasena }]) {
      const r = await cambiar(cookie, cuerpo);
      expect(r.status).toBe(400);
      expect((await r.json()).error).toMatchObject({ codigo: "datos_invalidos", campo: "nueva" });
    }
    for (const cuerpo of [{ nueva: "nueva-segura-1" }, { actual: "", nueva: "nueva-segura-1" }, { actual: "x".repeat(73), nueva: "nueva-segura-1" }]) {
      const r = await cambiar(cookie, cuerpo);
      expect(r.status).toBe(400);
      expect((await r.json()).error).toMatchObject({ codigo: "datos_invalidos", campo: "actual" });
    }
    expect(doble.llamadas.entrar).toBe(antes);
  });

  it("la misma contraseña, 400 contrasena_igual", async () => {
    const r = await cambiar(await entrar(), { actual: MATEO.contrasena, nueva: MATEO.contrasena });
    expect(r.status).toBe(400);
    expect((await r.json()).error).toMatchObject({ codigo: "contrasena_igual", campo: "nueva" });
  });

  it("si el central la ve débil, 400 contrasena_debil", async () => {
    const cookie = await entrar();
    doble.errorActualizar = { name: "AuthWeakPasswordError", message: "weak", status: 422, code: "weak_password" };
    const r = await cambiar(cookie, { actual: MATEO.contrasena, nueva: "nueva-segura-1" });
    expect((await r.json()).error).toMatchObject({ codigo: "contrasena_debil", campo: "nueva" });
  });

  it("sin red con el central, 503 sin_conexion", async () => {
    const cookie = await entrar();
    doble.caido = true;
    const r = await cambiar(cookie, { actual: MATEO.contrasena, nueva: "nueva-segura-1" });
    expect(r.status).toBe(503);
    expect((await r.json()).error.codigo).toBe("sin_conexion");
  });

  it("máximo 5 intentos cada 15 min por persona (para no probar contraseñas a ciegas)", async () => {
    const cookie = await entrar();
    for (let i = 0; i < 5; i++) expect((await cambiar(cookie, { actual: "mal-" + i, nueva: "nueva-segura-1" })).status).toBe(400);
    const r = await cambiar(cookie, { actual: MATEO.contrasena, nueva: "nueva-segura-1" });
    expect(r.status).toBe(429);
    expect(r.headers.get("retry-after")).toBeTruthy();
    expect(contrasenaDe(MATEO.id)).toBe(MATEO.contrasena);
  });

  it("con un Host de fuera, 403 y no cambia nada", async () => {
    const cookie = await entrar();
    const r = await contrasena.PUT(
      new Request("http://malo.example/api/central/perfil/contrasena", {
        method: "PUT",
        headers: { cookie, host: "malo.example", "content-type": "application/json" },
        body: JSON.stringify({ actual: MATEO.contrasena, nueva: "nueva-segura-1" }),
      }),
    );
    expect(r.status).toBe(403);
    expect(contrasenaDe(MATEO.id)).toBe(MATEO.contrasena);
  });
});
