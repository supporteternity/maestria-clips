// E4 · POST /api/central/contrasena-nueva: la página /contrasena-nueva manda los tokens de recuperación del enlace del email
// (hash #access_token=…&refresh_token=…&type=recovery) y la contraseña nueva; la app abre esa sesión de recuperación en el
// central y llama a updateUser. Sin sesión de la app (quien abre el enlace puede no haber entrado). Doble del central.
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { prepararApp, peticion } from "../ayuda";
import { DobleCentral, MATEO, activarModoCentral, desactivarModoCentral } from "../doble-central";
import * as ruta from "@/app/api/central/contrasena-nueva/route";
import { reiniciarLimites } from "@/lib/limite";
import { entrarCentral } from "@/lib/central/sesion-central";

const ACCESO = "acceso-de-recuperacion";
const REFRESCO = "refresco-de-recuperacion";

/** El doble con setSession/updateUser/signOut: solo vale el par ACCESO/REFRESCO (y una sola vez, como un enlace usado). */
class DobleRecuperacion extends DobleCentral {
  contrasenas: string[] = [];
  salidas = 0;
  usado = false;
  errorActualizar: { name?: string; message: string; status?: number; code?: string } | null = null;
  clienteCon(token: string | null): SupabaseClient {
    const c = super.clienteCon(token) as unknown as { auth: Record<string, unknown> };
    let abierta = false;
    c.auth.setSession = async ({ access_token, refresh_token }: { access_token: string; refresh_token: string }) => {
      if (this.caido) return { data: { session: null }, error: { name: "AuthRetryableFetchError", message: "fetch failed", status: 0 } };
      if (access_token !== ACCESO || refresh_token !== REFRESCO || this.usado) {
        return { data: { session: null }, error: { name: "AuthApiError", message: "Invalid JWT", status: 403, code: "bad_jwt" } };
      }
      abierta = true;
      return { data: { session: { access_token, refresh_token, user: { id: MATEO.id, email: MATEO.email } } }, error: null };
    };
    c.auth.updateUser = async ({ password }: { password: string }) => {
      if (!abierta) return { data: { user: null }, error: { name: "AuthSessionMissingError", message: "Auth session missing!", status: 400 } };
      if (this.errorActualizar) return { data: { user: null }, error: this.errorActualizar };
      this.contrasenas.push(password);
      this.usado = true;
      return { data: { user: { id: MATEO.id } }, error: null };
    };
    c.auth.signOut = async () => {
      this.salidas += 1;
      return { error: null };
    };
    return c as unknown as SupabaseClient;
  }
}

let doble: DobleRecuperacion;

beforeEach(() => {
  prepararApp();
  reiniciarLimites();
  activarModoCentral();
  doble = new DobleRecuperacion().instalar();
  doble.usuario(MATEO);
});

afterEach(() => {
  doble.quitar();
  desactivarModoCentral();
});

const poner = (cuerpo: unknown) => ruta.POST(peticion("POST", "/api/central/contrasena-nueva", { cuerpo }));
const bien = { access_token: ACCESO, refresh_token: REFRESCO, contrasena: "nueva-contrasena-1" };
const error = async (r: Response) => ((await r.json()) as { error: { codigo: string; mensaje: string; mensaje_en?: string; campo?: string } }).error;

describe("POST /api/central/contrasena-nueva", () => {
  it("con el enlace bueno cambia la contraseña y cierra esa sesión de recuperación", async () => {
    const r = await poner(bien);
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ cambiada: true });
    expect(doble.contrasenas).toEqual(["nueva-contrasena-1"]);
    expect(doble.salidas).toBe(1);
  });

  it("tras cambiarla con el enlace, sin red abre la nueva y ya no la antigua", async () => {
    await entrarCentral(MATEO.email, MATEO.contrasena);
    expect((await poner(bien)).status).toBe(200);
    doble.caido = true;
    expect((await entrarCentral(MATEO.email, MATEO.contrasena).catch((x) => x)).codigo).toBe("credenciales");
    expect((await entrarCentral(MATEO.email, bien.contrasena)).sin_red).toBe(true);
  });

  it("enlace caducado o ya usado: 400 enlace_caducado (es y en)", async () => {
    expect((await poner(bien)).status).toBe(200);
    const r = await poner(bien);
    expect(r.status).toBe(400);
    const e = await error(r);
    expect(e.codigo).toBe("enlace_caducado");
    expect(e.mensaje).toMatch(/caducado|usado/);
    expect(e.mensaje_en).toMatch(/expired|used/);
  });

  it("tokens que faltan: enlace_caducado sin llamar al central", async () => {
    const r = await poner({ contrasena: "nueva-contrasena-1" });
    expect((await error(r)).codigo).toBe("enlace_caducado");
    expect(doble.contrasenas).toEqual([]);
  });

  it.each([["corta12"], [""], ["x".repeat(73)], [12345678]])("contraseña %j: 400 datos_invalidos en el campo contrasena", async (c) => {
    const r = await poner({ ...bien, contrasena: c });
    expect(r.status).toBe(400);
    const e = await error(r);
    expect(e.codigo).toBe("datos_invalidos");
    expect(e.campo).toBe("contrasena");
    expect(e.mensaje_en).toMatch(/password/i);
    expect(doble.contrasenas).toEqual([]);
  });

  it("la misma contraseña que antes: lo dice", async () => {
    doble.errorActualizar = { name: "AuthApiError", message: "New password should be different from the old password.", status: 422, code: "same_password" };
    const e = await error(await poner(bien));
    expect(e.codigo).toBe("contrasena_igual");
    expect(e.mensaje_en).toMatch(/different/);
  });

  it("contraseña débil para el central: lo dice", async () => {
    doble.errorActualizar = { name: "AuthWeakPasswordError", message: "Password should be at least 10 characters.", status: 422, code: "weak_password" };
    const e = await error(await poner(bien));
    expect(e.codigo).toBe("contrasena_debil");
    expect(e.campo).toBe("contrasena");
  });

  it("sin red: 503 sin_conexion", async () => {
    doble.caido = true;
    expect((await poner(bien)).status).toBe(503);
  });

  it("límite: 10 intentos cada 10 min en este equipo; luego 429", async () => {
    for (let i = 0; i < 10; i++) await poner({ ...bien, access_token: "malo" });
    const r = await poner(bien);
    expect(r.status).toBe(429);
    expect(r.headers.get("retry-after")).toBeTruthy();
  });

  it("sin central configurado: 404 sin_central", async () => {
    desactivarModoCentral();
    expect((await poner(bien)).status).toBe(404);
  });

  it("desde un Host de fuera: 403", async () => {
    const r = await ruta.POST(new Request("http://malo.example/api/central/contrasena-nueva", { method: "POST", headers: { host: "malo.example", "content-type": "application/json" }, body: JSON.stringify(bien) }));
    expect(r.status).toBe(403);
  });
});
