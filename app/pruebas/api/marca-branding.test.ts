// Branding de la marca (diseño estilo-desde-enlace §5–6): colores y letra en datos/marca/branding.json, sin cambios de
// esquema. GET/PUT /api/marca/branding y cómo se pone encima del spec de un estilo.
import { describe, it, expect, beforeEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { prepararApp, peticion, cookieDe } from "../ayuda";
import * as sesion from "@/app/api/sesion/route";
import * as branding from "@/app/api/marca/branding/route";
import { aplicarBranding, brandingDeLaMarca, guardarBranding, leerBranding } from "@/lib/branding";
import type Database from "better-sqlite3";

let db: Database.Database;
let datos: string;
let cookie: string;
const marca = () => (db.prepare("SELECT id FROM marca LIMIT 1").get() as { id: string }).id;
const COLORES = { accent: "#FF0066", good: "#00AA55", bad: "#CC0000", ink: "#101010" };

beforeEach(async () => {
  ({ db, datos } = prepararApp());
  cookie = cookieDe(await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: "ana@ejemplo.com", contrasena: "contrasena-larga" } })));
});

const poner = (cuerpo: unknown) => branding.PUT(peticion("PUT", "/api/marca/branding", { cookie, cuerpo }));

describe("GET/PUT /api/marca/branding", () => {
  it("sin branding.json, GET da null", async () => {
    const r = await branding.GET(peticion("GET", "/api/marca/branding", { cookie }));
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ branding: null });
  });

  it("PUT guarda los cuatro colores y la letra en datos/marca/m_<marca_id>/branding.json y GET los devuelve", async () => {
    const r = await poner({ branding: { ...COLORES, letra: "Poppins" } });
    expect(r.status, await r.clone().text()).toBe(200);
    const j = JSON.parse(fs.readFileSync(path.join(datos, "marca", `m_${marca().toLowerCase()}`, "branding.json"), "utf8"));
    expect(j).toMatchObject({ marca_id: marca(), ...COLORES, letra: "Poppins" });
    const g = await (await branding.GET(peticion("GET", "/api/marca/branding", { cookie }))).json();
    expect(g.branding).toMatchObject({ ...COLORES, letra: "Poppins" });
  });

  it("PUT { branding: null } lo quita", async () => {
    await poner({ branding: COLORES });
    const r = await poner({ branding: null });
    expect(r.status).toBe(200);
    expect(fs.existsSync(path.join(datos, "marca", `m_${marca().toLowerCase()}`, "branding.json"))).toBe(false);
    expect(leerBranding(marca())).toBeNull();
  });

  it("400 datos_invalidos con un color que no es #rrggbb, con el campo que falla", async () => {
    const r = await poner({ branding: { ...COLORES, good: "verde" } });
    expect(r.status).toBe(400);
    const e = (await r.json()).error;
    expect(e.codigo).toBe("datos_invalidos");
    expect(e.campo).toBe("good");
    expect(e.mensaje_en).toBeTruthy();
  });

  it("400 con campos de más o una letra demasiado larga", async () => {
    expect((await poner({ branding: { ...COLORES, logo: "x.png" } })).status).toBe(400);
    expect((await poner({ branding: { ...COLORES, letra: "x".repeat(61) } })).status).toBe(400);
    const r = await poner({ branding: { ...COLORES, letra: "Comic Sans" } }); // solo las letras que trae el editor
    expect(r.status).toBe(400);
    expect((await r.json()).error.campo).toBe("letra");
    expect((await poner({})).status).toBe(400);
  });

  it("sin sesión, 401", async () => {
    expect((await branding.GET(peticion("GET", "/api/marca/branding"))).status).toBe(401);
  });

  it("un branding.json de otra marca no cuenta", () => {
    fs.mkdirSync(path.join(datos, "marca"), { recursive: true });
    fs.writeFileSync(path.join(datos, "marca", "branding.json"), JSON.stringify({ marca_id: "OTRA", ...COLORES }));
    expect(leerBranding(marca())).toBeNull();
  });
});

describe("aplicarBranding", () => {
  const spec = { brand: { accent: "#1F7AF5", good: "#16A34A", bad: "#E5322D", ink: "#111111" }, captions: { max_words: 3 } };

  it("cambia spec.brand por los colores de la marca y no toca lo demás", () => {
    const r = aplicarBranding(spec, { ...COLORES, letra: "Poppins" });
    expect(r.brand).toEqual({ ...COLORES, font: "Poppins", estilo_accent: "#1F7AF5" }); // la letra de la marca manda en los titulares
    expect(r.captions).toEqual({ max_words: 3 });
    expect(spec.brand.accent).toBe("#1F7AF5"); // no cambia el original
  });

  it("sin letra, brand no lleva font", () => {
    expect(aplicarBranding(spec, { ...COLORES, letra: null }).brand).toEqual({ ...COLORES, estilo_accent: "#1F7AF5" });
  });

  it("sin branding, el spec queda igual", () => {
    expect(aplicarBranding(spec, null)).toEqual(spec);
  });

  // Front fácil R4 (decisión del dueño 20-dic): interruptor «Idéntico al reel» / «Con mi marca» por estilo.
  it("modo identico: colores y letra del reel se quedan; el @usuario de la marca sí se pone", () => {
    const identico = { ...spec, modo: "identico" };
    const r = aplicarBranding(identico, { ...COLORES, letra: "Poppins", handle: "@marca" });
    expect(r.brand).toEqual({ ...spec.brand, handle: "@marca" });
    expect(r.modo).toBe("identico");
    expect(aplicarBranding(identico, { ...COLORES, letra: null }).brand).toEqual(spec.brand);
  });

  it("modo marca o sin modo (estilos de antes): los colores de la marca mandan, como siempre", () => {
    for (const s of [spec, { ...spec, modo: "marca" }, { ...spec, modo: "otro" }]) {
      expect(aplicarBranding(s, COLORES).brand).toEqual({ ...COLORES, estilo_accent: "#1F7AF5" });
    }
  });
});

// Diseño 2026-12-18 marca-y-versiones §2: un branding por marca, el @usuario y el acento original del estilo.
describe("branding por marca (§2)", () => {
  const viejo = () => path.join(datos, "marca", "branding.json");

  it("dos marcas no se pisan", () => {
    guardarBranding("01MARCAAAAAAAAAAAAAAAAAAAA", COLORES);
    guardarBranding("01MARCABBBBBBBBBBBBBBBBBBB", { ...COLORES, accent: "#00FF00" });
    expect(leerBranding("01MARCAAAAAAAAAAAAAAAAAAAA")?.accent).toBe("#FF0066");
    expect(leerBranding("01MARCABBBBBBBBBBBBBBBBBBB")?.accent).toBe("#00FF00");
  });

  it("sin el archivo nuevo, se lee el viejo si es de esa marca; al guardar se escribe en el nuevo; al quitar se van los dos", async () => {
    fs.mkdirSync(path.join(datos, "marca"), { recursive: true });
    fs.writeFileSync(viejo(), JSON.stringify({ marca_id: marca(), ...COLORES }));
    expect(leerBranding(marca())).toMatchObject(COLORES);
    expect(leerBranding("OTRA")).toBeNull();
    await poner({ branding: { ...COLORES, accent: "#ABCDEF" } });
    expect(JSON.parse(fs.readFileSync(path.join(datos, "marca", `m_${marca().toLowerCase()}`, "branding.json"), "utf8")).accent).toBe("#ABCDEF");
    expect(leerBranding(marca())?.accent).toBe("#ABCDEF");
    await poner({ branding: null });
    expect(fs.existsSync(viejo())).toBe(false);
    expect(leerBranding(marca())).toBeNull();
  });

  it("quitar el de una marca no borra el archivo viejo de otra", () => {
    fs.mkdirSync(path.join(datos, "marca"), { recursive: true });
    fs.writeFileSync(viejo(), JSON.stringify({ marca_id: "OTRA", ...COLORES }));
    guardarBranding(marca(), null);
    expect(fs.existsSync(viejo())).toBe(true);
  });

  it("handle opcional: se guarda y se devuelve; con otra forma, 400 en el campo handle (en los dos idiomas)", async () => {
    const r = await poner({ branding: { ...COLORES, handle: "@mi.marca_1" } });
    expect(r.status, await r.clone().text()).toBe(200);
    expect((await r.json()).branding.handle).toBe("@mi.marca_1");
    for (const handle of ["mimarca", "@con espacio", "@" + "x".repeat(31), 5]) {
      const m = await poner({ branding: { ...COLORES, handle } });
      expect(m.status).toBe(400);
      const e = (await m.json()).error;
      expect(e.campo).toBe("handle");
      expect(e.mensaje_en).toBeTruthy();
    }
    expect((await (await poner({ branding: { ...COLORES, handle: "" } })).json()).branding.handle).toBeNull();
  });

  it("brandingDeLaMarca: sin handle guardado usa el de marca_carrusel; con él, el suyo", () => {
    guardarBranding(marca(), COLORES);
    expect(brandingDeLaMarca(db, marca())?.handle ?? null).toBeNull();
    const T = "2026-12-01T00:00:00Z";
    const persona = (db.prepare("SELECT id FROM persona LIMIT 1").get() as { id: string }).id;
    db.prepare("INSERT INTO marca_carrusel (id, marca_id, persona_id, handle, creado_en, actualizado_en) VALUES ('mc1', ?, ?, '@delcarrusel', ?, ?)").run(marca(), persona, T, T);
    expect(brandingDeLaMarca(db, marca())?.handle).toBe("@delcarrusel");
    guardarBranding(marca(), { ...COLORES, handle: "@propio" });
    expect(brandingDeLaMarca(db, marca())?.handle).toBe("@propio");
    expect(brandingDeLaMarca(db, "OTRA")).toBeNull();
  });

  it("brandingDeLaMarca sin colores guardados: el @usuario del carrusel llega solo, sobre los colores del estilo", () => {
    expect(brandingDeLaMarca(db, marca())).toBeNull();
    const T = "2026-12-01T00:00:00Z";
    const persona = (db.prepare("SELECT id FROM persona LIMIT 1").get() as { id: string }).id;
    db.prepare("INSERT INTO marca_carrusel (id, marca_id, persona_id, handle, creado_en, actualizado_en) VALUES ('mc2', ?, ?, '@solo', ?, ?)").run(marca(), persona, T, T);
    const b = brandingDeLaMarca(db, marca());
    expect(b).toEqual({ handle: "@solo" });
    const delEstilo = { accent: "#1F7AF5", good: "#16A34A", bad: "#E5322D", ink: "#111111" };
    expect(aplicarBranding({ brand: delEstilo }, b).brand).toEqual({ ...delEstilo, handle: "@solo" });
    expect(aplicarBranding({}, b).brand).toEqual({ handle: "@solo" });
  });

  it("aplicarBranding: handle en brand; estilo_accent se conserva al volver a aplicar (ediciones hijas)", () => {
    const spec = { brand: { accent: "#1F7AF5", good: "#16A34A", bad: "#E5322D", ink: "#111111" } };
    const una = aplicarBranding(spec, { ...COLORES, handle: "@marca" });
    expect(una.brand).toEqual({ ...COLORES, handle: "@marca", estilo_accent: "#1F7AF5" });
    const dos = aplicarBranding(una, { ...COLORES, accent: "#00FF00" });
    expect(dos.brand).toEqual({ ...COLORES, accent: "#00FF00", estilo_accent: "#1F7AF5" });
    // Sin acento del estilo, estilo_accent null: es la señal de «marca puesta» para el motor (estilo.con_marca, revisión
    // R2), y al volver a aplicar no se toma el acento de la marca por el del estilo.
    const sinAcento = aplicarBranding({ brand: { accent: null } }, COLORES);
    expect(sinAcento.brand).toEqual({ ...COLORES, estilo_accent: null });
    expect(aplicarBranding(sinAcento, { ...COLORES, accent: "#00FF00" }).brand).toEqual({ ...COLORES, accent: "#00FF00", estilo_accent: null });
  });
});
