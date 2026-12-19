// Diseño 2026-12-13 estilo-desde-enlace §6: al editar, el branding de la marca va encima del spec del estilo.
// Sin branding se queda el del estilo; con un spec propio (CLI --spec) no se toca.
import { describe, it, expect, beforeEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { prepararApp, peticion, cookieDe, params } from "../ayuda";
import * as sesion from "@/app/api/sesion/route";
import * as editar from "@/app/api/clips/[id]/editar/route";
import { guardarBranding } from "@/lib/branding";
import { colaDeLaApp } from "@/lib/trabajos";
import { nuevoId } from "@/lib/ulid";
import type Database from "better-sqlite3";

let db: Database.Database;
let datos: string;
let cookie: string;
let ids: { marca_id: string; persona_id: string };
const T = "2026-12-01T00:00:00Z";
const DEL_ESTILO = { accent: "#1F7AF5", good: "#16A34A", bad: "#E5322D", ink: "#111111" };
const DE_LA_MARCA = { accent: "#FF0066", good: "#00AA55", bad: "#CC0000", ink: "#101010" };

beforeEach(async () => {
  ({ db, datos } = prepararApp());
  cookie = cookieDe(await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: "ana@ejemplo.com", contrasena: "contrasena-larga" } })));
  ids = { marca_id: (db.prepare("SELECT id FROM marca").get() as { id: string }).id, persona_id: (db.prepare("SELECT id FROM persona").get() as { id: string }).id };
});

function preparar(): { clip: string; estilo: string } {
  const bruto = nuevoId(), clip = nuevoId(), estilo = nuevoId();
  const tr = `brutos/${bruto}/transcripcion.json`;
  fs.mkdirSync(path.join(datos, `brutos/${bruto}`), { recursive: true });
  fs.writeFileSync(path.join(datos, tr), JSON.stringify({ palabras: [{ texto: "hola", inicio: 10.5, fin: 11 }] }));
  db.prepare("INSERT INTO bruto (id, marca_id, persona_id, origen, transcripcion_ruta, creado_en, actualizado_en) VALUES (?, ?, ?, 'archivo', ?, ?, ?)").run(bruto, ids.marca_id, ids.persona_id, tr, T, T);
  db.prepare("INSERT INTO clip (id, marca_id, persona_id, bruto_id, inicio_s, fin_s, ruta, creado_en, actualizado_en) VALUES (?, ?, ?, ?, 10, 16, 'clips/x.mp4', ?, ?)").run(clip, ids.marca_id, ids.persona_id, bruto, T, T);
  fs.mkdirSync(path.join(datos, "estilos", estilo), { recursive: true });
  fs.writeFileSync(path.join(datos, "estilos", estilo, "spec.json"), JSON.stringify({ brand: DEL_ESTILO, cta: { keyword: "PALABRA", label: "Comenta:" } }));
  db.prepare("INSERT INTO estilo (id, marca_id, persona_id, nombre, carpeta, motor, estado, validado_en, creado_en, actualizado_en) VALUES (?, ?, ?, 'Copiado', ?, 'reelkit', 'validado', ?, ?, ?)").run(
    estilo, ids.marca_id, ids.persona_id, `estilos/${estilo}`, T, T, T,
  );
  return { clip, estilo };
}

async function specDeLaEdicion(clip: string, cuerpo: Record<string, unknown>): Promise<Record<string, unknown>> {
  const r = await editar.POST(peticion("POST", `/api/clips/${clip}/editar`, { cookie, cuerpo }), params({ id: clip }));
  expect(r.status, await r.clone().text()).toBe(202);
  const { trabajo_id } = await r.json();
  await colaDeLaApp(db).esperarVacia(); // el render falla (no hay vídeo): solo importa el spec escrito
  const entrada = JSON.parse((db.prepare("SELECT entrada_json FROM trabajo WHERE id = ?").get(trabajo_id) as { entrada_json: string }).entrada_json);
  return JSON.parse(fs.readFileSync(entrada.entradas.spec, "utf8"));
}

describe("POST /api/clips/:id/editar con branding de la marca", () => {
  it("los colores de la marca acaban en el spec de la edición", async () => {
    const { clip, estilo } = preparar();
    guardarBranding(ids.marca_id, { ...DE_LA_MARCA, letra: "Poppins" });
    const spec = await specDeLaEdicion(clip, { estilo_id: estilo, palabra: "GUIA" });
    expect(spec.brand).toEqual({ ...DE_LA_MARCA, font: "Poppins", estilo_accent: DEL_ESTILO.accent });
    expect((spec.cta as { keyword: string }).keyword).toBe("GUIA");
  });

  it("el @usuario: el guardado o, sin él, el del carrusel (diseño 2026-12-18 §2)", async () => {
    const { clip, estilo } = preparar();
    guardarBranding(ids.marca_id, DE_LA_MARCA);
    db.prepare("INSERT INTO marca_carrusel (id, marca_id, persona_id, handle, creado_en, actualizado_en) VALUES ('mc1', ?, ?, '@delcarrusel', ?, ?)").run(ids.marca_id, ids.persona_id, T, T);
    expect((await specDeLaEdicion(clip, { estilo_id: estilo, palabra: "GUIA" })).brand).toMatchObject({ handle: "@delcarrusel" });
    guardarBranding(ids.marca_id, { ...DE_LA_MARCA, handle: "@propio" });
    expect((await specDeLaEdicion(clip, { estilo_id: estilo, palabra: "GUIA" })).brand).toMatchObject({ handle: "@propio" });
  });

  it("sin branding, se queda el del estilo", async () => {
    const { clip, estilo } = preparar();
    const spec = await specDeLaEdicion(clip, { estilo_id: estilo, palabra: "GUIA" });
    expect(spec.brand).toEqual(DEL_ESTILO);
  });

  it("con un spec propio no se toca", async () => {
    const { clip, estilo } = preparar();
    guardarBranding(ids.marca_id, DE_LA_MARCA);
    const propio = { brand: { accent: "#000000", good: "#000000", bad: "#000000", ink: "#000000" } };
    const spec = await specDeLaEdicion(clip, { estilo_id: estilo, spec: propio });
    expect(spec.brand).toEqual(propio.brand);
  });
});
