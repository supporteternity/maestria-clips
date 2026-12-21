// Carruseles de punta a punta: la API de verdad con el motor `carrusel` de verdad (kit de Carrusel Creator Pro) en
// simulación (MCLIPS_SIMULAR=1: ni Codex, ni Claude, ni ScrapeCreators). Casa el contrato de la API (regla 56) con el
// del motor («Motor carrusel» de motores.md), que hasta ahora solo se habían probado cada uno con un doble del otro.
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { prepararApp, peticion, cookieDe, params } from "../ayuda";
import * as sesion from "@/app/api/sesion/route";
import * as carruseles from "@/app/api/carruseles/route";
import * as previaCrear from "@/app/api/carruseles/vista-previa/route";
import * as original from "@/app/api/carruseles/[id]/original/[n]/route";
import * as marcaRuta from "@/app/api/carruseles/marca/route";
import * as fotos from "@/app/api/carruseles/marca/fotos/route";
import * as uno from "@/app/api/carruseles/[id]/route";
import * as generar from "@/app/api/carruseles/[id]/generar/route";
import * as previaGenerar from "@/app/api/carruseles/[id]/generar/vista-previa/route";
import * as slide from "@/app/api/carruseles/[id]/slides/[n]/route";
import * as elegir from "@/app/api/carruseles/[id]/elegir/route";
import * as corregir from "@/app/api/carruseles/[id]/slides/[n]/corregir/route";
import * as previaCorregir from "@/app/api/carruseles/[id]/slides/[n]/corregir/vista-previa/route";
import * as descripcion from "@/app/api/carruseles/[id]/descripcion/route";
import * as previaDescripcion from "@/app/api/carruseles/[id]/descripcion/vista-previa/route";
import * as cerrar from "@/app/api/carruseles/[id]/cerrar/route";
import * as previaCerrar from "@/app/api/carruseles/[id]/cerrar/vista-previa/route";
import * as zip from "@/app/api/carruseles/[id]/zip/route";
import { colaDeLaApp } from "@/lib/trabajos";
import { olvidarTokens } from "@/lib/confirmacion";
import type Database from "better-sqlite3";

let db: Database.Database;
let datos: string;
let cookie: string;
const pedir = (metodo: string, ruta: string, cuerpo?: unknown) => peticion(metodo, ruta, { cookie, cuerpo });
const esperarCola = () => colaDeLaApp(db).esperarVacia();
const ver = async (id: string) => (await (await uno.GET(pedir("GET", `/api/carruseles/${id}`), params({ id }))).json()).carrusel;

beforeEach(async () => {
  ({ db, datos } = prepararApp());
  olvidarTokens();
  process.env.MCLIPS_SIMULAR = "1";
  cookie = cookieDe(await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: "ana@ejemplo.com", contrasena: "contrasena-larga" } })));
});
afterEach(() => {
  delete process.env.MCLIPS_SIMULAR;
});

async function confirmar(previa: Response, paso: (token: string) => Promise<Response>) {
  const vp = await previa.json();
  expect(previa.status, JSON.stringify(vp)).toBe(200);
  const r = await paso(vp.token_confirmacion);
  expect(r.status, JSON.stringify(await r.clone().json())).toBe(202);
  await esperarCola();
}

describe("carruseles de punta a punta con el motor real en simulación", () => {
  it("guion → generar → (elegir) → corregir → descripción → cerrar → ZIP", async () => {
    // Kit de marca: handle, ángulo y una foto de verdad (JPG hecho con ffmpeg).
    expect((await marcaRuta.PUT(pedir("PUT", "/api/carruseles/marca", { handle: "@ana", angulo: "Errores de principiante en ventas", ropa: "camisa azul" }))).status).toBe(200);
    const jpg = path.join(datos, "foto.jpg");
    execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "color=c=0x3366aa:s=800x1000", "-frames:v", "1", jpg]);
    const form = new FormData();
    form.set("tipo", "foto");
    form.set("archivo", new File([new Uint8Array(fs.readFileSync(jpg))], "cara.jpg", { type: "image/jpeg" }));
    const subida = await fotos.POST(new Request("http://127.0.0.1:3000/api/carruseles/marca/fotos", { method: "POST", headers: { cookie }, body: form }));
    expect(subida.status, await subida.clone().text()).toBe(201);
    const formEstilo = new FormData();
    formEstilo.set("tipo", "estilo");
    formEstilo.set("archivo", new File([new Uint8Array(fs.readFileSync(jpg))], "estilo.jpg", { type: "image/jpeg" }));
    expect((await fotos.POST(new Request("http://127.0.0.1:3000/api/carruseles/marca/fotos", { method: "POST", headers: { cookie }, body: formEstilo }))).status).toBe(201);

    // Desde un guion de 3 slides.
    const guion = "SLIDE 1\nTres errores que te hacen perder ventas\n\nSLIDE 2\nNo preguntar antes de ofrecer\n\nSLIDE 3\nComenta GUIA y te mando la lista";
    const r = await carruseles.POST(pedir("POST", "/api/carruseles", { modo: "guion", titulo: "Tres errores", guion }));
    const creado = await r.json();
    expect(r.status, JSON.stringify(creado)).toBe(201);
    const id = creado.carrusel.id as string;
    expect(creado.carrusel).toMatchObject({ fase: "ficha", slides: 3, origen: "guion", cta: "GUIA" });
    expect(creado.carrusel.ficha.slides).toHaveLength(3);

    // Generar (Codex simulado).
    await confirmar(await previaGenerar.POST(pedir("POST", `/api/carruseles/${id}/generar/vista-previa`, {}), params({ id })), (token) =>
      generar.POST(pedir("POST", `/api/carruseles/${id}/generar`, { confirmar: true, token_confirmacion: token }), params({ id })),
    );
    let c = await ver(id);
    expect(c.trabajo?.error ?? null, JSON.stringify(c.trabajo)).toBeNull();
    if (c.fase === "elegir") {
      const orden = c.para_elegir.slice(0, 3).map((p: { k: number }) => p.k);
      expect((await elegir.POST(pedir("POST", `/api/carruseles/${id}/elegir`, { orden }), params({ id }))).status).toBe(202);
      await esperarCola();
      c = await ver(id);
    }
    expect(c.fase).toBe("revision");
    expect(c.imagenes.map((i: { n: number }) => i.n)).toEqual([1, 2, 3]);
    const img = await slide.GET(pedir("GET", `/api/carruseles/${id}/slides/1`), params({ id, n: "1" }));
    expect(img.status).toBe(200);
    expect(img.headers.get("content-type")).toMatch(/^image\//);

    // Corregir el slide 2 (1 imagen de Codex simulada).
    await confirmar(await previaCorregir.POST(pedir("POST", `/api/carruseles/${id}/slides/2/corregir/vista-previa`, { cambio: "sube el texto" }), params({ id, n: "2" })), (token) =>
      corregir.POST(pedir("POST", `/api/carruseles/${id}/slides/2/corregir`, { confirmar: true, token_confirmacion: token }), params({ id, n: "2" })),
    );
    c = await ver(id);
    expect(c.trabajo?.error ?? null, JSON.stringify(c.trabajo)).toBeNull();
    expect(c.imagenes.find((i: { n: number }) => i.n === 2).version).toBe(2);

    // Descripción y 5 variaciones (Claude simulado).
    await confirmar(await previaDescripcion.POST(pedir("POST", `/api/carruseles/${id}/descripcion/vista-previa`, {}), params({ id })), (token) =>
      descripcion.POST(pedir("POST", `/api/carruseles/${id}/descripcion`, { confirmar: true, token_confirmacion: token }), params({ id })),
    );
    c = await ver(id);
    expect(c.descripcion).toMatch(/#\w+/);
    expect(c.variaciones).toHaveLength(5);

    // Cerrar: JPG 1080×1350 limpios y ZIP. Pide la ubicación por defecto de la marca (estado y código pueden faltar).
    const marca_id = (db.prepare("SELECT id FROM marca LIMIT 1").get() as { id: string }).id;
    db.prepare("INSERT INTO ubicacion (id, marca_id, ciudad, estado, pais, codigo, latitud, longitud, creado_en, actualizado_en) VALUES ('01UBI', ?, 'Mazatlán', NULL, 'México', NULL, 23.2, -106.4, 'x', 'x')").run(marca_id);
    db.prepare("UPDATE marca SET ubicacion_defecto_id = '01UBI' WHERE id = ?").run(marca_id);
    await confirmar(await previaCerrar.POST(pedir("POST", `/api/carruseles/${id}/cerrar/vista-previa`, {}), params({ id })), (token) =>
      cerrar.POST(pedir("POST", `/api/carruseles/${id}/cerrar`, { confirmar: true, token_confirmacion: token }), params({ id })),
    );
    await esperarCola();
    c = await ver(id);
    expect(c.trabajo?.error ?? null, JSON.stringify(c.trabajo)).toBeNull();
    expect(c.fase).toBe("cerrado");
    const z = await zip.GET(pedir("GET", `/api/carruseles/${id}/zip`), params({ id }));
    expect(z.status).toBe(200);
    const archivoZip = path.join(datos, "c.zip");
    fs.writeFileSync(archivoZip, Buffer.from(await z.arrayBuffer()));
    const lista = execFileSync("unzip", ["-Z1", archivoZip], { encoding: "utf8" }).split("\n").filter(Boolean).sort();
    expect(lista).toEqual(["1.jpg", "2.jpg", "3.jpg", "descripcion.txt", "variaciones.txt"]);
    const medida = execFileSync("sips", ["-g", "pixelWidth", "-g", "pixelHeight", path.join(datos, "carruseles", "perfiles", fs.readdirSync(path.join(datos, "carruseles", "perfiles"))[0], "salida", `c_${id.toLowerCase()}`, "1.jpg")], { encoding: "utf8" });
    expect(medida).toMatch(/pixelWidth: 1080/);
    expect(medida).toMatch(/pixelHeight: 1350/);
  }, 600_000);

  it("copiar de Instagram: vista previa (1 crédito + 1 Claude) → bajar el original → ficha redactada", async () => {
    const vp = await previaCrear.POST(pedir("POST", "/api/carruseles/vista-previa", { modo: "instagram", enlace: "https://www.instagram.com/p/PRUEBA123/" }));
    const j = await vp.json();
    expect(vp.status, JSON.stringify(j)).toBe(200);
    expect(j.gasto).toMatchObject({ creditos_scrapecreators: 1, llamadas_claude: 1, imagenes_codex: 0 });
    const r = await carruseles.POST(pedir("POST", "/api/carruseles", { modo: "instagram", confirmar: true, token_confirmacion: j.token_confirmacion }));
    const k = await r.json();
    expect(r.status, JSON.stringify(k)).toBe(202);
    await esperarCola();
    const c = await ver(k.carrusel_id);
    expect(c.trabajo?.error ?? null, JSON.stringify(c.trabajo)).toBeNull();
    expect(c).toMatchObject({ origen: "instagram", fase: "ficha", enlace_origen: "https://www.instagram.com/p/PRUEBA123/" });
    expect(c.originales.length).toBeGreaterThan(1);
    expect(c.slides).toBeGreaterThan(1);
    expect(c.ficha.slides).toHaveLength(c.slides);
    const o = await original.GET(pedir("GET", c.originales[0].url), params({ id: c.id, n: String(c.originales[0].n) }));
    expect(o.status).toBe(200);
  }, 600_000);
});
