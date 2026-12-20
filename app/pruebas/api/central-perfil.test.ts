// E4 · «Mi perfil» de Ajustes (modo central): GET/PATCH /api/central/perfil y POST /api/central/perfil/contrasena.
// Doble del central, nunca Supabase real. La RLS (cada uno solo cambia su nombre y su carpeta) se prueba contra el local.
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { prepararApp, peticion, cookieDe } from "../ayuda";
import { DobleCentral, MATEO, ANA, ID_HUGO, activarModoCentral, desactivarModoCentral } from "../doble-central";
import * as sesion from "@/app/api/sesion/route";
import * as perfil from "@/app/api/central/perfil/route";
import * as contrasena from "@/app/api/central/perfil/contrasena/route";
import { reiniciarLimites } from "@/lib/limite";

/** El doble con `resetPasswordForEmail` (apunta a quién se pidió; `errorRestablecer` simula un fallo del central). */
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

let doble: DobleConCorreo;

beforeEach(() => {
  prepararApp();
  reiniciarLimites();
  activarModoCentral();
  doble = new DobleConCorreo().instalar();
  doble.usuario(MATEO);
  doble.usuario(ANA);
  doble.cliente(ID_HUGO, "Hugo · Digital Guidance");
  doble.membresia(MATEO.id, ID_HUGO, "clipper");
  doble.tabla("persona").get(MATEO.id)!.nombre = "Mateo";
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

const leer = (cookie?: string) => perfil.GET(peticion("GET", "/api/central/perfil", { cookie }));
const cambiar = (cookie: string, cuerpo: unknown) => perfil.PATCH(peticion("PATCH", "/api/central/perfil", { cookie, cuerpo }));
const pedir = (cookie?: string) => contrasena.POST(peticion("POST", "/api/central/perfil/contrasena", { cookie }));
const nombreSesion = async (cookie: string) => ((await (await sesion.GET(peticion("GET", "/api/sesion", { cookie }))).json()) as { nombre: string | null }).nombre;

describe("GET /api/central/perfil", () => {
  it("sin sesión, 401", async () => {
    expect((await leer()).status).toBe(401);
  });

  it("devuelve nombre, email y carpeta de Drive de quien llama", async () => {
    doble.tabla("persona").get(MATEO.id)!.carpeta_drive = "https://drive.google.com/drive/folders/abc123";
    const r = await leer(await entrar());
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ nombre: "Mateo", email: MATEO.email, carpeta_drive: "https://drive.google.com/drive/folders/abc123" });
  });

  it("sin carpeta, carpeta_drive null", async () => {
    const r = await leer(await entrar());
    expect(((await r.json()) as { carpeta_drive: unknown }).carpeta_drive).toBeNull();
  });

  it("sin modo central no se sirve (la sesión central deja de valer)", async () => {
    const cookie = await entrar();
    desactivarModoCentral();
    expect([401, 404]).toContain((await leer(cookie)).status);
  });
});

describe("PATCH /api/central/perfil", () => {
  it("guarda nombre y carpeta (recortados) y solo en la fila de quien llama", async () => {
    const r = await cambiar(await entrar(), { nombre: "  Mateo Ruiz  ", carpeta_drive: " https://drive.google.com/drive/folders/1AbC-d_E?usp=sharing " });
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ nombre: "Mateo Ruiz", email: MATEO.email, carpeta_drive: "https://drive.google.com/drive/folders/1AbC-d_E?usp=sharing" });
    expect(doble.tabla("persona").get(MATEO.id)).toMatchObject({ nombre: "Mateo Ruiz", carpeta_drive: "https://drive.google.com/drive/folders/1AbC-d_E?usp=sharing" });
    expect(doble.tabla("persona").get(ANA.id)!.nombre).toBe("ana");
  });

  it("la carpeta vacía se guarda como null", async () => {
    doble.tabla("persona").get(MATEO.id)!.carpeta_drive = "https://drive.google.com/drive/folders/abc";
    const r = await cambiar(await entrar(), { nombre: "Mateo", carpeta_drive: "  " });
    expect(r.status).toBe(200);
    expect(doble.tabla("persona").get(MATEO.id)!.carpeta_drive).toBeNull();
  });

  it("acepta la carpeta con /u/N/ (varias cuentas de Google)", async () => {
    const r = await cambiar(await entrar(), { nombre: "Mateo", carpeta_drive: "https://drive.google.com/drive/u/1/folders/XyZ_9" });
    expect(r.status).toBe(200);
  });

  it("el nombre nuevo llega al saludo de la cabecera (GET /api/sesion) sin volver a entrar", async () => {
    const cookie = await entrar();
    expect(await nombreSesion(cookie)).toBe("Mateo");
    await cambiar(cookie, { nombre: "Mateíto", carpeta_drive: "" });
    expect(await nombreSesion(cookie)).toBe("Mateíto");
  });

  it.each([
    [{ nombre: "", carpeta_drive: "" }, "nombre"],
    [{ nombre: "   ", carpeta_drive: "" }, "nombre"],
    [{ nombre: "x".repeat(81), carpeta_drive: "" }, "nombre"],
    [{ nombre: 7, carpeta_drive: "" }, "nombre"],
    [{ carpeta_drive: "" }, "nombre"],
    [{ nombre: "Mateo", carpeta_drive: "http://drive.google.com/drive/folders/abc" }, "carpeta_drive"],
    [{ nombre: "Mateo", carpeta_drive: "https://drive.google.com/file/d/abc/view" }, "carpeta_drive"],
    [{ nombre: "Mateo", carpeta_drive: "https://drive.google.com.evil.com/drive/folders/abc" }, "carpeta_drive"],
    [{ nombre: "Mateo", carpeta_drive: "https://evil.com/?https://drive.google.com/drive/folders/abc" }, "carpeta_drive"],
    [{ nombre: "Mateo", carpeta_drive: "https://drive.google.com/drive/folders/" }, "carpeta_drive"],
    [{ nombre: "Mateo", carpeta_drive: `https://drive.google.com/drive/folders/${"a".repeat(600)}` }, "carpeta_drive"],
    [{ nombre: "Mateo", carpeta_drive: 3 }, "carpeta_drive"],
  ])("rechaza %j (campo %s) con mensaje en es y en, sin tocar la fila", async (cuerpo, campo) => {
    const r = await cambiar(await entrar(), cuerpo);
    expect(r.status).toBe(400);
    const e = ((await r.json()) as { error: { codigo: string; campo: string; mensaje: string; mensaje_en: string } }).error;
    expect(e.codigo).toBe("datos_invalidos");
    expect(e.campo).toBe(campo);
    expect(e.mensaje).toMatch(campo === "nombre" ? /nombre/i : /Drive/);
    expect(e.mensaje_en).toMatch(campo === "nombre" ? /name/i : /Drive/);
    expect(doble.tabla("persona").get(MATEO.id)!.nombre).toBe("Mateo");
  });

  it("el email no se cambia aunque venga en el cuerpo", async () => {
    const r = await cambiar(await entrar(), { nombre: "Mateo", carpeta_drive: "", email: "otro@x.com" });
    expect(r.status).toBe(200);
    expect(doble.tabla("persona").get(MATEO.id)!.email).toBe(MATEO.email);
  });

  it("sin red con el central, 503 sin_conexion", async () => {
    const cookie = await entrar();
    doble.caido = true;
    const r = await cambiar(cookie, { nombre: "Mateo", carpeta_drive: "" });
    expect(r.status).toBe(503);
  });
});

describe("POST /api/central/perfil/contrasena", () => {
  it("sin sesión, 401 y no pide nada al central", async () => {
    expect((await pedir()).status).toBe(401);
    expect(doble.restablecer).toEqual([]);
  });

  it("pide el email de restablecer para el email de la sesión y responde neutro", async () => {
    const r = await pedir(await entrar());
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ enviado: true });
    expect(doble.restablecer).toEqual([MATEO.email]);
  });

  it("el enlace del email vuelve a /contrasena-nueva de esta misma app (sale del Host de la petición, no a fuego)", async () => {
    const cookie = await entrar();
    const conHost = (host: string) =>
      contrasena.POST(new Request(`http://${host}/api/central/perfil/contrasena`, { method: "POST", headers: { cookie, host } }));
    expect((await conHost("127.0.0.1:4474")).status).toBe(200);
    expect((await conHost("localhost:4317")).status).toBe(200);
    expect(doble.redirecciones).toEqual(["http://127.0.0.1:4474/contrasena-nueva", "http://localhost:4317/contrasena-nueva"]);
  });

  it("con un Host de fuera no se pide nada (403 origen_no_local)", async () => {
    const cookie = await entrar();
    const r = await contrasena.POST(new Request("http://malo.example/api/central/perfil/contrasena", { method: "POST", headers: { cookie, host: "malo.example" } }));
    expect(r.status).toBe(403);
    expect(doble.restablecer).toEqual([]);
  });

  it("si el central no manda el email (p. ej. su propio límite o sin SMTP), 502 email_no_enviado en es y en (con sesión no es neutro)", async () => {
    const cookie = await entrar();
    doble.errorRestablecer = { name: "AuthApiError", message: "email rate limit exceeded", status: 429 };
    const r = await pedir(cookie);
    expect(r.status).toBe(502);
    const e = ((await r.json()) as { error: { codigo: string; mensaje: string; mensaje_en: string } }).error;
    expect(e.codigo).toBe("email_no_enviado");
    expect(e.mensaje).toMatch(/email/i);
    expect(e.mensaje_en).toMatch(/email/i);
  });

  it("sin red, 503 sin_conexion", async () => {
    const cookie = await entrar();
    doble.errorRestablecer = { name: "AuthRetryableFetchError", message: "fetch failed", status: 0 };
    expect((await pedir(cookie)).status).toBe(503);
  });

  it("límite: 3 por hora y persona; la cuarta, 429 con Retry-After y sin llamar al central", async () => {
    const cookie = await entrar();
    for (let i = 0; i < 3; i++) expect((await pedir(cookie)).status).toBe(200);
    const r = await pedir(cookie);
    expect(r.status).toBe(429);
    expect(Number(r.headers.get("retry-after"))).toBeGreaterThan(0);
    const e = ((await r.json()) as { error: { codigo: string; mensaje_en: string } }).error;
    expect(e.codigo).toBe("demasiadas_peticiones");
    expect(e.mensaje_en).toMatch(/wait/i);
    expect(doble.restablecer).toHaveLength(3);
    // Otra persona no comparte el límite.
    expect((await pedir(await entrar(ANA))).status).toBe(200);
  });
});
