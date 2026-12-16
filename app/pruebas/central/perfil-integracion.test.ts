// E4 · «Mi perfil» contra el central LOCAL: la app (rutas de verdad, cliente real de supabase-js) lee y guarda el nombre y la
// carpeta de Drive con la sesión de la persona (RLS), y «Cambiar contraseña» deja el email en el buzón de pruebas (Mailpit,
// puerto 54324). Nunca contra un central real: ahí enviaría un email de verdad. Se salta sin MCLIPS_CENTRAL_URL.
// Cómo (con el candado, porque el local es compartido):
//   MCLIPS_CANDADO_ESPERA=3600 bash central/scripts/candado.sh bash -c 'cd central && supabase db reset && cd ../app && \
//     eval "$(cd ../central && supabase status -o env | sed -n "s/^API_URL=/export MCLIPS_CENTRAL_URL=/p; s/^ANON_KEY=/export MCLIPS_CENTRAL_ANON=/p")" && \
//     npx vitest run pruebas/central/perfil-integracion.test.ts; r=$?; cd ../central && supabase db reset; exit $r'
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prepararApp, peticion, cookieDe } from "../ayuda";
import { URL_CENTRAL, SEMILLA, servicio, como } from "./ayuda-central";
import * as sesion from "@/app/api/sesion/route";
import * as perfil from "@/app/api/central/perfil/route";
import * as contrasena from "@/app/api/central/perfil/contrasena/route";
import * as contrasenaNueva from "@/app/api/central/contrasena-nueva/route";
import { reiniciarLimites } from "@/lib/limite";

const BUZON = "http://127.0.0.1:54324";
const CARPETA = "https://drive.google.com/drive/folders/1E4pruebaLocal";

async function entrar(email: string): Promise<string> {
  const r = await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email, contrasena: "prueba-1234" } }));
  expect(r.status).toBe(200);
  return cookieDe(r);
}

/** Espera un mensaje nuevo (que no estaba en `antes`) para `email` y devuelve el enlace de verificación de su texto. */
async function enlaceNuevo(email: string, antes: { ID: string }[]): Promise<string> {
  for (let i = 0; i < 50; i++) {
    const nuevo = (await correosPara(email)).find((m) => !antes.some((a) => a.ID === m.ID));
    if (nuevo) {
      const m = (await (await fetch(`${BUZON}/api/v1/message/${nuevo.ID}`)).json()) as { Text?: string; HTML?: string };
      const enlace = /https?:\/\/[^\s"<>]+\/auth\/v1\/verify\?[^\s"<>]+/.exec(`${m.Text ?? ""} ${m.HTML ?? ""}`)?.[0];
      if (!enlace) throw new Error(`Sin enlace en el email: ${m.Text}`);
      return enlace.replace(/&amp;/g, "&");
    }
    await new Promise((ok) => setTimeout(ok, 200));
  }
  throw new Error(`No llegó el email a ${email}`);
}

/** Mensajes del buzón de pruebas (Mailpit) para un destinatario. */
async function correosPara(email: string): Promise<{ ID: string; Subject: string }[]> {
  const r = await fetch(`${BUZON}/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`);
  if (!r.ok) throw new Error(`Mailpit: HTTP ${r.status}`);
  return ((await r.json()) as { messages: { ID: string; Subject: string }[] }).messages;
}

describe.skipIf(!URL_CENTRAL)("E4 · Mi perfil contra el central local", () => {
  beforeAll(() => {
    if (!/^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(URL_CENTRAL ?? "")) throw new Error(`Solo contra el local, no contra ${URL_CENTRAL}`);
    prepararApp();
    reiniciarLimites();
  });

  afterAll(async () => {
    await servicio().from("persona").update({ nombre: "Mateo", carpeta_drive: null }).eq("id", SEMILLA.mateo.id);
    // La prueba de punta a punta cambia la contraseña de hugo: se le devuelve la de la semilla para las pruebas que
    // van después en la misma pasada (p. ej. revision.test.ts entra como hugo).
    const { error } = await servicio().auth.admin.updateUserById(SEMILLA.hugo.id, { password: SEMILLA.hugo.contrasena });
    if (error) throw error;
  });

  it("el clipper lee su perfil de la semilla", async () => {
    const r = await perfil.GET(peticion("GET", "/api/central/perfil", { cookie: await entrar(SEMILLA.mateo.email) }));
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ nombre: "Mateo", email: SEMILLA.mateo.email, carpeta_drive: null });
  });

  it("guarda nombre y carpeta en el central y el saludo de la sesión cambia", async () => {
    const cookie = await entrar(SEMILLA.mateo.email);
    const r = await perfil.PATCH(peticion("PATCH", "/api/central/perfil", { cookie, cuerpo: { nombre: "Mateo E4", carpeta_drive: CARPETA } }));
    expect(r.status).toBe(200);
    const { data } = await servicio().from("persona").select("nombre, carpeta_drive").eq("id", SEMILLA.mateo.id).single();
    expect(data).toEqual({ nombre: "Mateo E4", carpeta_drive: CARPETA });
    const s = (await (await sesion.GET(peticion("GET", "/api/sesion", { cookie }))).json()) as { nombre: string };
    expect(s.nombre).toBe("Mateo E4");
  });

  it("el usuario (hugo) también guarda el suyo", async () => {
    const cookie = await entrar(SEMILLA.hugo.email);
    const r = await perfil.PATCH(peticion("PATCH", "/api/central/perfil", { cookie, cuerpo: { nombre: "Hugo", carpeta_drive: "" } }));
    expect(r.status).toBe(200);
    expect(((await r.json()) as { carpeta_drive: unknown }).carpeta_drive).toBeNull();
  });

  it("la RLS: nadie cambia el nombre de otro ni su propio email", async () => {
    const mateo = await como(SEMILLA.mateo.email);
    await mateo.from("persona").update({ nombre: "Pirata" }).eq("id", SEMILLA.hugo.id);
    const { data: hugo } = await servicio().from("persona").select("nombre").eq("id", SEMILLA.hugo.id).single();
    expect(hugo!.nombre).toBe("Hugo");
    const email = await mateo.from("persona").update({ email: "otro@prueba.local" }).eq("id", SEMILLA.mateo.id);
    expect(email.error).not.toBeNull();
  });

  it("«Cambiar contraseña» deja el email de restablecer en el buzón de pruebas", async () => {
    const antes = await correosPara(SEMILLA.mateo.email);
    const r = await contrasena.POST(peticion("POST", "/api/central/perfil/contrasena", { cookie: await entrar(SEMILLA.mateo.email) }));
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ enviado: true });
    let nuevos: { ID: string; Subject: string }[] = [];
    for (let i = 0; i < 50 && !nuevos.length; i++) {
      await new Promise((ok) => setTimeout(ok, 200));
      nuevos = (await correosPara(SEMILLA.mateo.email)).filter((m) => !antes.some((a) => a.ID === m.ID));
    }
    expect(nuevos).toHaveLength(1);
    expect(nuevos[0].Subject).toMatch(/reset|password|contraseña/i);
  });

  it("de punta a punta: el enlace vuelve a /contrasena-nueva de esta app, se pone la nueva y se entra con ella", async () => {
    const hugo = SEMILLA.hugo;
    const cookie = await entrar(hugo.email);
    const antes = await correosPara(hugo.email);
    const pedir = await contrasena.POST(new Request("http://127.0.0.1:4474/api/central/perfil/contrasena", { method: "POST", headers: { cookie, host: "127.0.0.1:4474" } }));
    expect(pedir.status).toBe(200);
    const enlace = await enlaceNuevo(hugo.email, antes);
    expect(decodeURIComponent(enlace)).toContain("redirect_to=http://127.0.0.1:4474/contrasena-nueva");
    // Lo que hace el navegador al pulsar el enlace: Auth verifica y redirige a la página con la sesión en el hash.
    const ir = await fetch(enlace, { redirect: "manual" });
    const destino = ir.headers.get("location") ?? "";
    expect(destino.startsWith("http://127.0.0.1:4474/contrasena-nueva#")).toBe(true);
    const hash = new URLSearchParams(destino.split("#")[1]);
    expect(hash.get("type")).toBe("recovery");
    const cuerpo = { access_token: hash.get("access_token"), refresh_token: hash.get("refresh_token"), contrasena: "contrasena-nueva-e4" };
    const r = await contrasenaNueva.POST(peticion("POST", "/api/central/contrasena-nueva", { cuerpo }));
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ cambiada: true });
    // Entra con la nueva; la vieja ya no vale.
    const nueva = await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: hugo.email, contrasena: "contrasena-nueva-e4" } }));
    expect(nueva.status).toBe(200);
    const vieja = await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: hugo.email, contrasena: hugo.contrasena } }));
    expect(vieja.status).toBe(401);
    // El mismo enlace ya no vale: Auth vuelve con #error (otp usado/caducado) y la página dirá «caducado».
    const otra = await fetch(enlace, { redirect: "manual" });
    expect(otra.headers.get("location") ?? "").toMatch(/^http:\/\/127\.0\.0\.1:4474\/contrasena-nueva#error=/);
    // Y los tokens ya usados tampoco cambian otra vez la contraseña.
    const repetir = await contrasenaNueva.POST(peticion("POST", "/api/central/contrasena-nueva", { cuerpo: { ...cuerpo, contrasena: "otra-contrasena-e4" } }));
    expect(((await repetir.json()) as { error: { codigo: string } }).error.codigo).toBe("enlace_caducado");
  });
});
