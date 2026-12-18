// Regla 23 del contrato (B3, FR-006), con el GET sin sesión de la regla 39 (N7): logo de la marca. POST/GET/DELETE /api/marca/logo y PUT /api/marca solo con logo_ruta: null.
import { describe, it, expect, beforeEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { prepararApp, peticion, cookieDe } from "../ayuda";
import * as sesion from "@/app/api/sesion/route";
import * as marca from "@/app/api/marca/route";
import * as logo from "@/app/api/marca/logo/route";
import type Database from "better-sqlite3";

let db: Database.Database;
let datosDir: string;
let cookie: string;
beforeEach(async () => {
  ({ db, datos: datosDir } = prepararApp());
  const r = await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: "ana@ejemplo.com", contrasena: "contrasena-larga" } }));
  cookie = cookieDe(r);
});

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from("resto-del-png")]);
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from("resto-del-jpeg")]);
const WEBP = Buffer.concat([Buffer.from("RIFF"), Buffer.from([0x10, 0, 0, 0]), Buffer.from("WEBPVP8 resto")]);
const SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"></svg>');

function subida(bytes: Buffer | null, nombre = "logo.png", conCookie: string | null = cookie) {
  const form = new FormData();
  if (bytes) form.set("archivo", new File([new Uint8Array(bytes)], nombre));
  const cabeceras: Record<string, string> = {};
  if (conCookie) cabeceras.cookie = conCookie;
  return new Request("http://127.0.0.1:3000/api/marca/logo", { method: "POST", headers: cabeceras, body: form });
}

function archivosMarca(): string[] {
  const carpeta = path.join(datosDir, "marca");
  return fs.existsSync(carpeta) ? fs.readdirSync(carpeta) : [];
}

function logoRuta(): string | null {
  return (db.prepare("SELECT logo_ruta FROM marca LIMIT 1").get() as { logo_ruta: string | null }).logo_ruta;
}

function tiposActividad(): string[] {
  return (db.prepare("SELECT tipo FROM actividad ORDER BY creado_en").all() as { tipo: string }[]).map((a) => a.tipo);
}

describe("POST /api/marca/logo", () => {
  it("guarda un PNG válido en datos/marca/logo-<ulid>.png, pone logo_ruta y responde 201 con la marca", async () => {
    const r = await logo.POST(subida(PNG));
    expect(r.status).toBe(201);
    const m = await r.json();
    expect(m.nombre).toBe("Maestria");
    expect(m.logo_ruta).toMatch(/^marca\/logo-[0-9A-HJKMNP-TV-Z]{26}\.limpio\.png$/);
    expect(fs.readFileSync(path.join(datosDir, m.logo_ruta)).equals(PNG)).toBe(true);
    expect(logoRuta()).toBe(m.logo_ruta);
    expect(tiposActividad()).toContain("marca.subir_logo");
  });

  it("acepta JPEG y WebP por sus bytes, sin mirar el nombre; el anterior no se borra", async () => {
    const r1 = await logo.POST(subida(JPEG, "foto.png"));
    expect(r1.status).toBe(201);
    const m1 = await r1.json();
    expect(m1.logo_ruta).toMatch(/\.jpg$/);
    const r2 = await logo.POST(subida(WEBP, "sin-extension"));
    expect(r2.status).toBe(201);
    const m2 = await r2.json();
    expect(m2.logo_ruta).toMatch(/\.webp$/);
    expect(fs.existsSync(path.join(datosDir, m1.logo_ruta))).toBe(true);
    expect(archivosMarca()).toHaveLength(2);
  });

  it("rechaza un PNG falso con extensión .png sin guardar nada", async () => {
    const r = await logo.POST(subida(Buffer.from("esto no es un png"), "logo.png"));
    expect(r.status).toBe(400);
    expect((await r.json()).error.codigo).toBe("datos_invalidos");
    expect(archivosMarca()).toHaveLength(0);
    expect(logoRuta()).toBeNull();
  });

  it("rechaza SVG", async () => {
    const r = await logo.POST(subida(SVG, "logo.svg"));
    expect(r.status).toBe(400);
    expect((await r.json()).error.codigo).toBe("datos_invalidos");
    expect(archivosMarca()).toHaveLength(0);
  });

  it("rechaza más de 2 MB sin guardar nada", async () => {
    const grande = Buffer.concat([PNG, Buffer.alloc(2 * 1024 * 1024)]);
    const r = await logo.POST(subida(grande));
    expect(r.status).toBe(400);
    expect((await r.json()).error.codigo).toBe("datos_invalidos");
    expect(archivosMarca()).toHaveLength(0);
    expect(logoRuta()).toBeNull();
  });

  it("acepta justo 2 MB", async () => {
    const justo = Buffer.concat([PNG, Buffer.alloc(2 * 1024 * 1024 - PNG.length)]);
    expect((await logo.POST(subida(justo))).status).toBe(201);
  });

  it("rechaza si falta el archivo o no es multipart", async () => {
    const sinArchivo = await logo.POST(subida(null));
    expect(sinArchivo.status).toBe(400);
    expect((await sinArchivo.json()).error.codigo).toBe("datos_invalidos");
    const json = await logo.POST(peticion("POST", "/api/marca/logo", { cookie, cuerpo: { archivo: "x" } }));
    expect(json.status).toBe(400);
    expect((await json.json()).error.codigo).toBe("datos_invalidos");
    expect(archivosMarca()).toHaveLength(0);
  });

  it("401 sin sesión", async () => {
    const r = await logo.POST(subida(PNG, "logo.png", null));
    expect(r.status).toBe(401);
    expect(archivosMarca()).toHaveLength(0);
  });
});

describe("GET /api/marca/logo", () => {
  it("devuelve la imagen con su content-type y no registra actividad", async () => {
    await logo.POST(subida(WEBP));
    const antes = tiposActividad().length;
    const r = await logo.GET(peticion("GET", "/api/marca/logo", { cookie }));
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toBe("image/webp");
    expect(Buffer.from(await r.arrayBuffer()).equals(WEBP)).toBe(true);
    expect(tiposActividad().length).toBe(antes);
  });

  it("content-type image/png e image/jpeg", async () => {
    await logo.POST(subida(PNG));
    expect((await logo.GET(peticion("GET", "/api/marca/logo", { cookie }))).headers.get("content-type")).toBe("image/png");
    await logo.POST(subida(JPEG));
    expect((await logo.GET(peticion("GET", "/api/marca/logo", { cookie }))).headers.get("content-type")).toBe("image/jpeg");
  });

  it("404 sin_logo si la marca no tiene logo", async () => {
    const r = await logo.GET(peticion("GET", "/api/marca/logo", { cookie }));
    expect(r.status).toBe(404);
    expect((await r.json()).error.codigo).toBe("sin_logo");
  });

  it("404 sin_logo si el archivo ya no está", async () => {
    const m = await (await logo.POST(subida(PNG))).json();
    fs.rmSync(path.join(datosDir, m.logo_ruta));
    const r = await logo.GET(peticion("GET", "/api/marca/logo", { cookie }));
    expect(r.status).toBe(404);
    expect((await r.json()).error.codigo).toBe("sin_logo");
  });

  it("no sirve una ruta fuera de la carpeta de datos", async () => {
    const fuera = path.join(path.dirname(datosDir), `fuera-${path.basename(datosDir)}.png`);
    fs.writeFileSync(fuera, PNG);
    try {
      db.prepare("UPDATE marca SET logo_ruta = ?").run(path.relative(datosDir, fuera));
      const r = await logo.GET(peticion("GET", "/api/marca/logo", { cookie }));
      expect(r.status).toBe(404);
      expect((await r.json()).error.codigo).toBe("sin_logo");
      db.prepare("UPDATE marca SET logo_ruta = ?").run(fuera);
      expect((await logo.GET(peticion("GET", "/api/marca/logo", { cookie }))).status).toBe(404);
    } finally {
      fs.rmSync(fuera, { force: true });
    }
  });

  it("regla 39: sin sesión también sirve el logo (la entrada lo enseña)", async () => {
    await logo.POST(subida(PNG));
    const r = await logo.GET(peticion("GET", "/api/marca/logo"));
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toBe("image/png");
  });
});

describe("DELETE /api/marca/logo", () => {
  it("vuelve al de Maestria (logo_ruta null) sin borrar el archivo y queda en actividad", async () => {
    const m = await (await logo.POST(subida(PNG))).json();
    const r = await logo.DELETE(peticion("DELETE", "/api/marca/logo", { cookie }));
    expect(r.status).toBe(200);
    const d = await r.json();
    expect(d.logo_ruta).toBeNull();
    expect(d.nombre).toBe("Maestria");
    expect(fs.existsSync(path.join(datosDir, m.logo_ruta))).toBe(true);
    expect(logoRuta()).toBeNull();
    expect(tiposActividad()).toContain("marca.quitar_logo");
    expect((await logo.GET(peticion("GET", "/api/marca/logo", { cookie }))).status).toBe(404);
  });

  it("401 sin sesión", async () => {
    expect((await logo.DELETE(peticion("DELETE", "/api/marca/logo"))).status).toBe(401);
  });
});

describe("PUT /api/marca con logo_ruta", () => {
  it("rechaza una ruta cualquiera con 400 datos_invalidos", async () => {
    for (const logo_ruta of ["marca/otro.png", "../../etc/passwd", "", 3]) {
      const r = await marca.PUT(peticion("PUT", "/api/marca", { cookie, cuerpo: { logo_ruta } }));
      expect(r.status, JSON.stringify(logo_ruta)).toBe(400);
      expect((await r.json()).error.codigo).toBe("datos_invalidos");
    }
    expect(logoRuta()).toBeNull();
  });

  it("acepta logo_ruta: null (vuelve al de Maestria)", async () => {
    await logo.POST(subida(PNG));
    const r = await marca.PUT(peticion("PUT", "/api/marca", { cookie, cuerpo: { logo_ruta: null } }));
    expect(r.status).toBe(200);
    expect((await r.json()).logo_ruta).toBeNull();
  });
});
