// Diseño 2026-12-18 marca-y-versiones §2, arreglos de paso: PUT /api/marca/branding y POST/DELETE /api/marca/logo exigen
// poder editar (exigirEditar, como PUT /api/marca), y los errores del logo llevan mensaje_en (regla 41). Central de mentira.
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { prepararApp, peticion, cookieDe } from "../ayuda";
import { DobleCentral, MATEO, ANA, ID_HUGO, activarModoCentral, desactivarModoCentral } from "../doble-central";
import { entrarComo } from "../central-fixtura";
import { reiniciarLimites } from "@/lib/limite";
import * as sesion from "@/app/api/sesion/route";
import * as branding from "@/app/api/marca/branding/route";
import * as logo from "@/app/api/marca/logo/route";

const COLORES = { accent: "#FF0066", good: "#00AA55", bad: "#CC0000", ink: "#101010" };
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
function subida(cookie: string, bytes: Buffer | null, cuerpoRaro = false) {
  if (cuerpoRaro) return new Request("http://127.0.0.1:3000/api/marca/logo", { method: "POST", headers: { cookie, "content-type": "application/json" }, body: "{}" });
  const form = new FormData();
  if (bytes) form.set("archivo", new File([new Uint8Array(bytes)], "logo.png"));
  return new Request("http://127.0.0.1:3000/api/marca/logo", { method: "POST", headers: { cookie }, body: form });
}

describe("errores del logo con mensaje_en (regla 41)", () => {
  let cookie: string;
  beforeEach(async () => {
    prepararApp();
    cookie = cookieDe(await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: "ana@ejemplo.com", contrasena: "contrasena-larga" } })));
  });

  it("sin formulario, sin archivo, demasiado grande o con otro formato: 400 con mensaje y mensaje_en", async () => {
    const casos = [subida(cookie, null, true), subida(cookie, null), subida(cookie, Buffer.alloc(2 * 1024 * 1024 + 1, 0x89)), subida(cookie, Buffer.from("<svg></svg>"))];
    for (const pet of casos) {
      const r = await logo.POST(pet);
      expect(r.status).toBe(400);
      const e = (await r.json()).error;
      expect(e.codigo).toBe("datos_invalidos");
      expect(e.mensaje).toBeTruthy();
      expect(e.mensaje_en).toMatch(/[a-z]/);
      expect(e.mensaje_en).not.toBe(e.mensaje);
    }
  });
});

describe("modo central: el rol usuario no cambia colores ni logo", () => {
  let doble: DobleCentral;
  beforeEach(() => {
    prepararApp();
    reiniciarLimites();
    activarModoCentral();
    doble = new DobleCentral().instalar();
    doble.usuario(MATEO);
    doble.usuario(ANA);
    doble.cliente(ID_HUGO, "Hugo · Digital Guidance");
    doble.membresia(MATEO.id, ID_HUGO, "director");
    doble.membresia(ANA.id, ID_HUGO, "usuario");
  });
  afterEach(() => {
    doble.quitar();
    desactivarModoCentral();
  });

  it("PUT /api/marca/branding, POST y DELETE /api/marca/logo: 403 sin_permiso para usuario; el director sí", async () => {
    const ana = await entrarComo(ANA);
    const ponerColores = (cookie: string) => branding.PUT(peticion("PUT", "/api/marca/branding", { cookie, cuerpo: { branding: COLORES } }));
    for (const r of [await ponerColores(ana.cookie), await logo.POST(subida(ana.cookie, PNG)), await logo.DELETE(peticion("DELETE", "/api/marca/logo", { cookie: ana.cookie }))]) {
      expect(r.status).toBe(403);
      expect((await r.json()).error.codigo).toBe("sin_permiso");
    }
    // Leer sí puede.
    expect((await branding.GET(peticion("GET", "/api/marca/branding", { cookie: ana.cookie }))).status).toBe(200);
    const mateo = await entrarComo(MATEO);
    expect((await ponerColores(mateo.cookie)).status).toBe(200);
    expect((await logo.POST(subida(mateo.cookie, PNG))).status).toBe(201);
    expect((await logo.DELETE(peticion("DELETE", "/api/marca/logo", { cookie: mateo.cookie }))).status).toBe(200);
  });
});
