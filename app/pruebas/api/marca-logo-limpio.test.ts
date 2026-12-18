// Logo sin cuadrado blanco (18-dic): un JPEG con fondo blanco se guarda como PNG sin ese fondo; si no se puede limpiar, el original.
// Diseño: docs/superpowers/specs/2026-12-18-logo-sin-placa-blanca-design.md
import { describe, it, expect, beforeEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { prepararApp, peticion, cookieDe } from "../ayuda";
import * as sesion from "@/app/api/sesion/route";
import * as logo from "@/app/api/marca/logo/route";
import { fijarLogo, formatoLogo, leerMarca, rutaLogoDeLaMarca } from "@/lib/marca";
import { marcaActual } from "@/lib/api";
import type Database from "better-sqlite3";

let datosDir: string;
let db: Database.Database;
let cookie: string;
beforeEach(async () => {
  ({ db, datos: datosDir } = prepararApp());
  cookie = cookieDe(await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: "ana@ejemplo.com", contrasena: "contrasena-larga" } })));
});

function subida(bytes: Buffer) {
  const form = new FormData();
  form.set("archivo", new File([new Uint8Array(bytes)], "logo.jpg"));
  return new Request("http://127.0.0.1:3000/api/marca/logo", { method: "POST", headers: { cookie }, body: form });
}

describe("POST /api/marca/logo limpia el fondo blanco", () => {
  it("un JPEG con fondo blanco se guarda como PNG recortado", async () => {
    const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "logo-ruta-")), "logo.jpg");
    execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "color=c=white:s=200x100,drawbox=x=70:y=20:w=60:h=60:color=0x1A3C8F:t=fill", "-frames:v", "1", f]);
    const r = await logo.POST(subida(fs.readFileSync(f)));
    expect(r.status).toBe(201);
    const { logo_ruta } = await r.json();
    expect(logo_ruta).toMatch(/\.png$/);
    expect(formatoLogo(new Uint8Array(fs.readFileSync(path.join(datosDir, logo_ruta))))?.ext).toBe("png");
  });
});

describe("GET /api/marca/logo limpia una vez un logo subido antes", () => {
  it("un JPEG viejo con fondo blanco se sirve limpio (PNG), la marca apunta al limpio y el original no se borra", async () => {
    const viejo = path.join(datosDir, "marca", "logo-viejo.jpg");
    fs.mkdirSync(path.dirname(viejo), { recursive: true });
    execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "color=c=white:s=200x100,drawbox=x=70:y=20:w=60:h=60:color=0x1A3C8F:t=fill", "-frames:v", "1", viejo]);
    const id = marcaActual(db)!;
    fijarLogo(db, id, "marca/logo-viejo.jpg");
    const r = await logo.GET(peticion("GET", "/api/marca/logo"));
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toBe("image/png");
    const ruta = leerMarca(db, id).logo_ruta!;
    expect(ruta).toMatch(/^marca\/logo-.+\.png$/);
    expect(fs.existsSync(viejo)).toBe(true);
    // La segunda vez ya no hay nada que limpiar: misma ruta.
    expect((await logo.GET(peticion("GET", "/api/marca/logo"))).status).toBe(200);
    expect(leerMarca(db, id).logo_ruta).toBe(ruta);
  });
});

/** Pinta con ffmpeg un logo en datos/marca/<nombre> y devuelve su ruta relativa. */
function logoEnDatos(nombre: string, filtro: string): string {
  const f = path.join(datosDir, "marca", nombre);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", filtro, "-frames:v", "1", f]);
  return `marca/${nombre}`;
}
// Degradado de 255 a 200 con un cuadro negro: cada pasada de la limpieza quitaría un trozo más (logo-subida-3).
const DEGRADADO = "color=c=white:s=300x100,format=rgb24,geq=r='255-55*X/299':g='255-55*X/299':b='255-55*X/299',drawbox=x=130:y=30:w=40:h=40:color=0x0A0A0A:t=fill";

describe("la limpieza de un logo se hace una sola vez, también tras reiniciar (logo-subida-3)", () => {
  it("lo limpio queda marcado en el nombre y un logo ya marcado no se vuelve a limpiar", async () => {
    const id = marcaActual(db)!;
    fijarLogo(db, id, logoEnDatos("logo-viejo.png", DEGRADADO));
    await logo.GET(peticion("GET", "/api/marca/logo"));
    expect(leerMarca(db, id).logo_ruta).toMatch(/^marca\/logo-.+\.limpio\.png$/);
    // Lo que verá el primer GET tras reiniciar el servidor: un logo ya limpio (marcado) se queda tal cual.
    const limpio = logoEnDatos("logo-01ABC.limpio.png", DEGRADADO);
    fijarLogo(db, id, limpio);
    await logo.GET(peticion("GET", "/api/marca/logo"));
    expect(leerMarca(db, id).logo_ruta).toBe(limpio);
  });

  it("si ffmpeg falla (no está o agota el tiempo), el logo viejo no se marca como limpio: se reintenta en el siguiente GET", async () => {
    const id = marcaActual(db)!;
    const viejo = logoEnDatos("logo-sin-ffmpeg.jpg", "color=c=white:s=200x100,drawbox=x=70:y=20:w=60:h=60:color=0x1A3C8F:t=fill");
    fijarLogo(db, id, viejo);
    const PATH = process.env.PATH;
    process.env.PATH = "/no-existe";
    try {
      expect((await logo.GET(peticion("GET", "/api/marca/logo"))).status).toBe(200);
      expect(leerMarca(db, id).logo_ruta).toBe(viejo);
      // La subida sin ffmpeg guarda el original, sin marcar: se limpiará en cuanto ffmpeg vuelva.
      const r = await logo.POST(subida(fs.readFileSync(path.join(datosDir, viejo))));
      expect(r.status).toBe(201);
      expect((await r.json()).logo_ruta).toMatch(/^marca\/logo-[^.]+\.jpg$/);
    } finally {
      process.env.PATH = PATH;
    }
    await logo.GET(peticion("GET", "/api/marca/logo"));
    expect(leerMarca(db, id).logo_ruta).toMatch(/^marca\/logo-.+\.limpio\.png$/);
  });

  it("un logo subido ya sale marcado como limpio", async () => {
    const f = logoEnDatos("subida.jpg", "color=c=white:s=200x100,drawbox=x=70:y=20:w=60:h=60:color=0x1A3C8F:t=fill");
    const r = await logo.POST(subida(fs.readFileSync(path.join(datosDir, f))));
    expect((await r.json()).logo_ruta).toMatch(/^marca\/logo-.+\.limpio\.png$/);
  });
});

describe("el render del cierre usa el logo limpio de su marca (cierre-e-integracion-2)", () => {
  it("una marca que no es la primera, con un logo viejo de fondo blanco: el render lo limpia sin pasar por el GET", () => {
    const T = new Date().toISOString();
    db.prepare("INSERT INTO marca (id, nombre, creado_en, actualizado_en) VALUES ('ZZMARCA2', 'Cliente B', ?, ?)").run(T, T);
    const viejo = logoEnDatos("logo-b.jpg", "color=c=white:s=200x100,drawbox=x=70:y=20:w=60:h=60:color=0x1A3C8F:t=fill");
    fijarLogo(db, "ZZMARCA2", viejo);
    const ruta = rutaLogoDeLaMarca(db, "ZZMARCA2");
    expect(ruta).toMatch(/\.limpio\.png$/);
    expect(path.join(datosDir, leerMarca(db, "ZZMARCA2").logo_ruta!)).toBe(ruta);
    expect(fs.existsSync(path.join(datosDir, viejo))).toBe(true);
  });
});
