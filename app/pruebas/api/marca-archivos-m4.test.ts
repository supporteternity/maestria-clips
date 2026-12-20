// Regla 43 de api-local.md (FR-007): el tono se sube como archivo y entra en el contexto de Claude; más de 50 MB → 413
// `archivo_demasiado_grande` con `mensaje_en`; las ubicaciones nuevas guardan la marca.
import { describe, it, expect, beforeEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { prepararApp, peticion, cookieDe } from "../ayuda";
import * as sesion from "@/app/api/sesion/route";
import * as archivos from "@/app/api/marca/archivos/route";
import * as ubicaciones from "@/app/api/ubicaciones/route";
import { marcaEnPrompt } from "@/lib/guiones";
import { leerMarca } from "@/lib/marca";
import { TIPOS_ARCHIVO_MARCA, MAXIMO_ARCHIVO_MARCA_BYTES } from "@/lib/configuracion-ui";
import { TEXTOS } from "@/i18n/textos";
import type Database from "better-sqlite3";

let db: Database.Database;
let datos: string;
let cookie: string;
let marca_id: string;

function subir(tipo: string, archivo: File) {
  const form = new FormData();
  form.set("tipo", tipo);
  form.set("archivo", archivo);
  return archivos.POST(new Request("http://127.0.0.1:3000/api/marca/archivos", { method: "POST", headers: { cookie }, body: form }));
}

beforeEach(async () => {
  ({ db, datos } = prepararApp());
  cookie = cookieDe(await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: "ana@ejemplo.com", contrasena: "contrasena-larga" } })));
  marca_id = (db.prepare("SELECT id FROM marca").get() as { id: string }).id;
});

describe("POST /api/marca/archivos · tono como archivo (FR-007)", () => {
  it("acepta tipo 'tono' y guarda el texto", async () => {
    const r = await subir("tono", new File(["Cercano, directo y con humor."], "tono.md"));
    expect(r.status).toBe(201);
    const a = await r.json();
    expect(a.tipo).toBe("tono");
    expect(a.texto_extraido).toBe("Cercano, directo y con humor.");
    expect(fs.existsSync(path.join(datos, a.ruta))).toBe(true);
  });

  it("el texto del tono entra en el contexto de la marca para Claude, como los demás archivos", async () => {
    await subir("tono", new File(["Cercano, directo y con humor."], "tono.txt"));
    const texto = marcaEnPrompt(db, leerMarca(db, marca_id)).join("\n");
    expect(texto).toMatch(/Tono \(archivo\):\n"""\nCercano, directo y con humor\.\n"""/);
  });

  it("un tipo que no existe sigue siendo 400 y el mensaje nombra el tono", async () => {
    const r = await subir("otro", new File(["x"], "x.md"));
    expect(r.status).toBe(400);
    expect((await r.json()).error.mensaje).toMatch(/tono/);
  });

  it("Mi marca ofrece subir el tono", () => {
    expect(TIPOS_ARCHIVO_MARCA).toContain("tono");
  });
});

describe("POST /api/marca/archivos · más de 50 MB (regla 43)", () => {
  it("el tope es 50 MB", () => {
    expect(MAXIMO_ARCHIVO_MARCA_BYTES).toBe(50 * 1024 * 1024);
  });

  it("413 archivo_demasiado_grande con mensaje en español y en inglés, sin guardar nada", async () => {
    const grande = new File([new Uint8Array(50 * 1024 * 1024 + 1)], "enorme.txt");
    const r = await subir("oferta", grande);
    expect(r.status).toBe(413);
    const { error } = await r.json();
    expect(error.codigo).toBe("archivo_demasiado_grande");
    expect(error.mensaje).toMatch(/50 MB/);
    expect(error.mensaje_en).toMatch(/50 MB/);
    expect(error.mensaje_en).not.toBe(error.mensaje);
    expect(db.prepare("SELECT COUNT(*) n FROM archivo_marca").get()).toEqual({ n: 0 });
    expect(fs.existsSync(path.join(datos, "marca"))).toBe(false);
  });

  it("justo 50 MB todavía se acepta", async () => {
    const r = await subir("oferta", new File([new Uint8Array(50 * 1024 * 1024)], "justo.pdf"));
    expect(r.status).toBe(201);
  });

  it("la pantalla tiene el aviso en los dos idiomas", () => {
    expect(TEXTOS.es["g.mar_archivo_grande"]).toMatch(/50 MB/);
    expect(TEXTOS.en["g.mar_archivo_grande"]).toMatch(/50 MB/);
  });
});

describe("POST /api/ubicaciones · marca_id (regla 43)", () => {
  it("la ubicación nueva queda con la marca", async () => {
    const r = await ubicaciones.POST(
      peticion("POST", "/api/ubicaciones", { cookie, cuerpo: { ciudad: "Mazatlán", pais: "México", latitud: 23.2, longitud: -106.4 } }),
    );
    expect(r.status).toBe(201);
    const { ubicacion } = await r.json();
    expect(db.prepare("SELECT marca_id FROM ubicacion WHERE id = ?").get(ubicacion.id)).toEqual({ marca_id });
  });
});

describe("POST /api/marca/archivos · tamaño antes de leer (auditoría 20-dic §6.8)", () => {
  it("413 por la cabecera Content-Length (> 50 MB) sin leer el cuerpo", async () => {
    let leido = false;
    const req = new Request("http://127.0.0.1:3000/api/marca/archivos", { method: "POST", headers: { cookie, "content-length": String(MAXIMO_ARCHIVO_MARCA_BYTES + 2 * 1024 * 1024) }, body: "x" });
    req.formData = async () => {
      leido = true;
      return new FormData();
    };
    const r = await archivos.POST(req);
    expect(r.status).toBe(413);
    expect((await r.json()).error).toMatchObject({ codigo: "archivo_demasiado_grande", campo: "archivo" });
    expect(leido).toBe(false);
  });
});
