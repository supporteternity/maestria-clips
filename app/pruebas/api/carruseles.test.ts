// C4 · API de carruseles (api-local.md regla 56, que sustituye a la 19 del 501). El motor `carrusel` se sustituye por un
// doble que imita al kit (estado_carrusel del contrato «Motor carrusel» de motores.md): ni Codex, ni Claude, ni ScrapeCreators.
import { describe, it, expect, beforeEach, vi } from "vitest";
import { guardarBranding } from "@/lib/branding";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { prepararApp, peticion, cookieDe, params } from "../ayuda";
import * as sesion from "@/app/api/sesion/route";
import * as carruseles from "@/app/api/carruseles/route";
import * as previaCrear from "@/app/api/carruseles/vista-previa/route";
import * as marcaRuta from "@/app/api/carruseles/marca/route";
import * as fotos from "@/app/api/carruseles/marca/fotos/route";
import * as foto from "@/app/api/carruseles/marca/fotos/[nombre]/route";
import * as uno from "@/app/api/carruseles/[id]/route";
import * as ficha from "@/app/api/carruseles/[id]/ficha/route";
import * as generar from "@/app/api/carruseles/[id]/generar/route";
import * as previaGenerar from "@/app/api/carruseles/[id]/generar/vista-previa/route";
import * as slide from "@/app/api/carruseles/[id]/slides/[n]/route";
import * as corregir from "@/app/api/carruseles/[id]/slides/[n]/corregir/route";
import * as previaCorregir from "@/app/api/carruseles/[id]/slides/[n]/corregir/vista-previa/route";
import * as elegir from "@/app/api/carruseles/[id]/elegir/route";
import * as descripcion from "@/app/api/carruseles/[id]/descripcion/route";
import * as previaDescripcion from "@/app/api/carruseles/[id]/descripcion/vista-previa/route";
import * as cerrar from "@/app/api/carruseles/[id]/cerrar/route";
import * as previaCerrar from "@/app/api/carruseles/[id]/cerrar/vista-previa/route";
import * as zip from "@/app/api/carruseles/[id]/zip/route";
import * as revisar from "@/app/api/carruseles/[id]/revisar/[k]/route";
import * as original from "@/app/api/carruseles/[id]/original/[n]/route";
import * as fichaIa from "@/app/api/carruseles/[id]/ficha-ia/route";
import * as previaFichaIa from "@/app/api/carruseles/[id]/ficha-ia/vista-previa/route";
import { ejecutarMotor, ErrorMotorApp, type PedidoMotor, type ResultadoMotor } from "@/lib/motores";
import { colaDeLaApp } from "@/lib/trabajos";
import { olvidarTokens } from "@/lib/confirmacion";
import { guardarClave } from "@/lib/conexiones";
import { fijarLogo } from "@/lib/marca";
import type Database from "better-sqlite3";

vi.mock("@/lib/motores", async (importOriginal) => {
  const o = await importOriginal<typeof import("@/lib/motores")>();
  return { ...o, ejecutarMotor: vi.fn() };
});

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from("png-de-prueba")]);
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from("jpg-de-prueba")]);
const GUION = "SLIDE 1\nTítulo: Tres errores\n\nSLIDE 2\nTexto: El primero\n\nSLIDE 3\nTexto: Sígueme";

let db: Database.Database;
let datos: string;
let cookie: string;
let marca_id: string;
let pedidos: PedidoMotor[];

/** Estado del kit falso, por carrusel. */
interface Kit {
  ficha: { cabecera: Record<string, string>; slides: Record<string, string>[] };
  avisos: string[];
  versiones: number[];
  formato: "png" | "jpg";
  para_elegir: number[];
  originales: number[];
  descripcion: string | null;
  variaciones: string[];
  cerrado: boolean;
  /** Lo que dice el motor de la ficha (ficha_ok); si no se pone, sin avisos = buena. */
  fichaOk?: boolean;
}
let kits: Map<string, Kit>;
let gastadas: number;
/** Si se pone, el doble espera a esta promesa antes de terminar `generar` (para ver el 409). */
let frenoGenerar: Promise<void> | null;
/** Error que dará la siguiente orden con ese nombre. */
let fallos: Record<string, { codigo: string; mensaje: string; detalle?: string }>;
let elegirTrasGenerar: boolean;

const perfil = () => path.join(datos, "carruseles", "perfiles", `m_${marca_id.toLowerCase()}`);

function estadoDe(id: string, k: Kit) {
  const nombre = `c_${id.toLowerCase()}`;
  const slides = k.ficha.slides.length;
  const fase = k.cerrado ? "cerrado" : k.para_elegir.length ? "elegir" : k.versiones.length ? "revision" : "ficha";
  return {
    slides,
    fase,
    ficha: k.ficha,
    ficha_ok: k.fichaOk ?? k.avisos.length === 0,
    avisos_ficha: k.avisos,
    imagenes: k.versiones.map((v, i) => ({ n: i + 1, archivo: `carruseles/perfiles/m_${marca_id.toLowerCase()}/salida/${nombre}/${i + 1}.${k.formato}`, version: v })),
    para_elegir: k.para_elegir,
    originales: k.originales,
    descripcion: k.descripcion,
    variaciones: k.variaciones,
    cerrado: k.cerrado,
    gastadas_24h: gastadas,
    tope: 60,
  };
}

function escribirImagenes(id: string, k: Kit) {
  const salida = path.join(perfil(), "salida", `c_${id.toLowerCase()}`);
  fs.mkdirSync(salida, { recursive: true });
  k.versiones.forEach((_v, i) => fs.writeFileSync(path.join(salida, `${i + 1}.${k.formato}`), k.formato === "png" ? PNG : JPG));
}

async function doble(p: PedidoMotor): Promise<ResultadoMotor> {
  pedidos.push(p);
  const o = p.opciones as Record<string, unknown>;
  const id = String(o.carrusel_id);
  const orden = String(o.orden);
  const k: Kit = kits.get(id) ?? { ficha: { cabecera: {}, slides: [] }, avisos: [], versiones: [], formato: "png", para_elegir: [], originales: [], descripcion: null, variaciones: [], cerrado: false };
  kits.set(id, k);
  const datosDe = () => ({ orden, codigo_kit: 0, salida: "ok", estado_carrusel: estadoDe(id, k) });
  if (orden === "generar" && frenoGenerar) await frenoGenerar;
  const falla = fallos[orden];
  if (falla) {
    delete fallos[orden];
    const e = new ErrorMotorApp(falla.codigo, falla.mensaje, falla.detalle);
    e.datos = datosDe();
    throw e;
  }
  switch (orden) {
    case "guion": {
      const bloques = String(o.guion).split(/SLIDE\s+\d+/).slice(1);
      k.ficha = { cabecera: { titulo: String(o.titulo) }, slides: bloques.map((b) => ({ texto: b.trim() })) };
      break;
    }
    case "bajar": {
      const v = path.join(perfil(), "virales", `c_${id.toLowerCase()}`);
      fs.mkdirSync(v, { recursive: true });
      for (const n of [1, 2, 3]) fs.writeFileSync(path.join(v, `slide_0${n}.jpg`), JPG);
      k.originales = [1, 2, 3];
      break;
    }
    case "ficha_ia":
      k.ficha = { cabecera: { titulo: "Copiado de Instagram" }, slides: [{ texto: "a" }, { texto: "b" }, { texto: "c" }] };
      break;
    case "guardar_ficha":
      k.ficha = o.ficha as Kit["ficha"];
      break;
    case "comprobar":
      if (!k.ficha.cabecera.titulo) {
        k.avisos = ["Falta el título en la cabecera."];
        const e = new ErrorMotorApp("ficha_con_fallos", "La ficha tiene fallos.");
        e.datos = datosDe();
        throw e;
      }
      k.avisos = [];
      break;
    case "generar":
      gastadas += k.ficha.slides.length;
      if (elegirTrasGenerar) {
        k.para_elegir = k.ficha.slides.map((_s, i) => i + 1);
        const r = path.join(perfil(), "salida", `c_${id.toLowerCase()}`, "_revisar");
        fs.mkdirSync(r, { recursive: true });
        for (const n of k.para_elegir) fs.writeFileSync(path.join(r, `orden_0${n}.png`), PNG);
      } else {
        k.versiones = k.ficha.slides.map(() => 1);
        escribirImagenes(id, k);
      }
      break;
    case "plantilla":
      k.versiones = k.ficha.slides.map(() => 1);
      escribirImagenes(id, k);
      break;
    case "corregir":
      gastadas += 1;
      k.versiones[Number(o.n) - 1] += 1;
      break;
    case "elegir":
      k.versiones = (o.lista as number[]).map(() => 1);
      k.para_elegir = [];
      escribirImagenes(id, k);
      break;
    case "descripcion":
      k.descripcion = "Texto del carrusel #a #b #c #d #e";
      k.variaciones = ["v1", "v2", "v3", "v4", "v5"];
      break;
    case "cerrar":
      k.formato = "jpg";
      k.cerrado = true;
      escribirImagenes(id, k);
      break;
  }
  return { estado: "ok", archivos: [], datos: datosDe(), avisos: [], tiempos_s: {}, carpeta: "" };
}

beforeEach(async () => {
  ({ db, datos } = prepararApp());
  olvidarTokens();
  delete process.env.MCLIPS_SIMULAR;
  cookie = cookieDe(await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: "ana@ejemplo.com", contrasena: "contrasena-larga" } })));
  marca_id = (db.prepare("SELECT id FROM marca LIMIT 1").get() as { id: string }).id;
  pedidos = [];
  kits = new Map();
  gastadas = 0;
  frenoGenerar = null;
  fallos = {};
  elegirTrasGenerar = false;
  vi.mocked(ejecutarMotor).mockReset();
  vi.mocked(ejecutarMotor).mockImplementation(doble);
});

const pedir = (metodo: string, ruta: string, cuerpo?: unknown) => peticion(metodo, ruta, { cookie, cuerpo });
const esperarCola = () => colaDeLaApp(db).esperarVacia();
const actividad = (tipo: string) => db.prepare("SELECT resultado FROM actividad WHERE tipo = ? ORDER BY id").all(tipo).map((f) => (f as { resultado: string }).resultado);

function subida(tipo: string | null, bytes: Buffer | null) {
  const form = new FormData();
  if (tipo) form.set("tipo", tipo);
  if (bytes) form.set("archivo", new File([new Uint8Array(bytes)], "foto.png"));
  return new Request("http://127.0.0.1:3000/api/carruseles/marca/fotos", { method: "POST", headers: { cookie }, body: form });
}

async function marcaCompleta() {
  expect((await marcaRuta.PUT(pedir("PUT", "/api/carruseles/marca", { handle: "@ana", angulo: "Errores de principiante", ropa: "camisa azul" }))).status).toBe(200);
  expect((await fotos.POST(subida("foto", PNG))).status).toBe(201);
  expect((await fotos.POST(subida("estilo", PNG))).status).toBe(201); // el kit pide fotos, estilo, ropa y color (ficha.py)
}

async function crearGuion(titulo = "Tres errores") {
  const r = await carruseles.POST(pedir("POST", "/api/carruseles", { modo: "guion", titulo, guion: GUION }));
  expect(r.status).toBe(201);
  return (await r.json()).carrusel as { id: string; fase: string; slides: number; [k: string]: unknown };
}

const verCarrusel = async (id: string) => {
  const r = await uno.GET(pedir("GET", `/api/carruseles/${id}`), params({ id }));
  expect(r.status).toBe(200);
  return (await r.json()).carrusel;
};

async function generado(id: string) {
  const vp = await (await previaGenerar.POST(pedir("POST", `/api/carruseles/${id}/generar/vista-previa`), params({ id }))).json();
  const r = await generar.POST(pedir("POST", `/api/carruseles/${id}/generar`, { confirmar: true, token_confirmacion: vp.token_confirmacion }), params({ id }));
  expect(r.status).toBe(202);
  await esperarCola();
}

describe("kit de marca del carrusel", () => {
  it("GET sin kit da los valores por defecto y lo que falta; PUT valida y guarda", async () => {
    const r = await marcaRuta.GET(pedir("GET", "/api/carruseles/marca"));
    expect(await r.json()).toEqual({
      marca: { handle: "", azul: "#1A79FB", angulo: "", ropa: "", tope_imagenes_dia: 60, fotos: [], estilos: [] },
      completa: false,
      falta: ["handle", "angulo", "ropa", "fotos", "estilos"],
    });
    for (const malo of [{ azul: "azul" }, { handle: "ana" }, { tope_imagenes_dia: 0 }, { angulo: 5 }]) {
      const m = await marcaRuta.PUT(pedir("PUT", "/api/carruseles/marca", malo));
      expect(m.status, JSON.stringify(malo)).toBe(400);
      expect((await m.json()).error.codigo).toBe("datos_invalidos");
    }
    const ok = await marcaRuta.PUT(pedir("PUT", "/api/carruseles/marca", { handle: "@ana", azul: "#FF0000", angulo: "Ventas" }));
    expect(ok.status).toBe(200);
    const j = await ok.json();
    expect(j.marca).toMatchObject({ handle: "@ana", azul: "#FF0000", angulo: "Ventas", ropa: "" });
    expect(j.falta).toEqual(["ropa", "fotos", "estilos"]);
    expect(actividad("carrusel.marca_guardar")).toEqual(["error 400", "error 400", "error 400", "error 400", "ok"]);
  });

  it("sube fotos y estilos a marca/fotos y marca/estilo, con su límite, y los borra", async () => {
    expect((await fotos.POST(subida("foto", Buffer.from("no es imagen")))).status).toBe(400);
    expect((await fotos.POST(subida("otro", PNG))).status).toBe(400);
    const r1 = await fotos.POST(subida("foto", PNG));
    expect(r1.status).toBe(201);
    const j1 = await r1.json();
    expect(j1.marca.fotos).toHaveLength(1);
    const nombre = j1.marca.fotos[0].nombre as string;
    expect(j1.marca.fotos[0].url).toBe(`/api/carruseles/marca/fotos/${nombre}`);
    expect(fs.readdirSync(path.join(perfil(), "marca", "fotos"))).toEqual([nombre]);
    expect((await fotos.POST(subida("foto", JPG))).status).toBe(201);
    const tercera = await fotos.POST(subida("foto", PNG));
    expect(tercera.status).toBe(409);
    expect((await tercera.json()).error.codigo).toBe("limite_fotos");
    const e = await fotos.POST(subida("estilo", PNG));
    expect(e.status).toBe(201);
    expect((await e.json()).marca.estilos).toHaveLength(1);
    expect(fs.readdirSync(path.join(perfil(), "marca", "estilo"))).toHaveLength(1);

    const img = await foto.GET(pedir("GET", `/api/carruseles/marca/fotos/${nombre}`), params({ nombre }));
    expect(img.status).toBe(200);
    expect(img.headers.get("content-type")).toBe("image/png");
    expect(Buffer.from(await img.arrayBuffer())).toEqual(PNG);
    expect((await foto.GET(pedir("GET", "/api/carruseles/marca/fotos/..%2Fx"), params({ nombre: "../x" }))).status).toBe(404);

    const b = await foto.DELETE(pedir("DELETE", `/api/carruseles/marca/fotos/${nombre}`), params({ nombre }));
    expect(b.status).toBe(200);
    expect((await b.json()).marca.fotos).toHaveLength(1);
    expect(fs.readdirSync(path.join(perfil(), "marca", "fotos"))).not.toContain(nombre);
    expect((await foto.DELETE(pedir("DELETE", `/api/carruseles/marca/fotos/${nombre}`), params({ nombre }))).status).toBe(404);
    expect(actividad("carrusel.marca_subir_foto")).toEqual(["error 400", "error 400", "ok", "ok", "error 409", "ok"]);
    expect(actividad("carrusel.marca_borrar_foto")).toEqual(["ok", "error 404"]);
  });
});

describe("crear, ver y borrar", () => {
  it("desde un guion: sin bloques SLIDE da 400; con ellos crea la ficha con la orden guion del motor", async () => {
    const malo = await carruseles.POST(pedir("POST", "/api/carruseles", { modo: "guion", titulo: "X", guion: "sin bloques" }));
    expect(malo.status).toBe(400);
    expect((await malo.json()).error.codigo).toBe("guion_sin_slides");
    expect(pedidos).toHaveLength(0);
    const largo = Array.from({ length: 21 }, (_, i) => `SLIDE ${i + 1}\nTexto ${i + 1}`).join("\n\n");
    const muchos = await carruseles.POST(pedir("POST", "/api/carruseles", { modo: "guion", titulo: "X", guion: largo }));
    expect(muchos.status).toBe(400);
    expect((await muchos.json()).error.campo).toBe("guion");
    expect(pedidos).toHaveLength(0);

    await marcaCompleta();
    const c = await crearGuion();
    expect(c).toMatchObject({ titulo: "Tres errores", origen: "guion", enlace_origen: null, slides: 3, fase: "ficha", fondo: "oscuro", imagenes: [], descripcion: null, variaciones: [] });
    expect((c.ficha as { slides: unknown[] }).slides).toHaveLength(3);
    expect((c.trabajo as { estado: string }).estado).toBe("hecho");
    expect(pedidos).toHaveLength(1);
    expect(pedidos[0]).toMatchObject({ motor: "carrusel", marca_id });
    expect(pedidos[0].opciones).toMatchObject({
      orden: "guion",
      carrusel_id: c.id,
      titulo: "Tres errores",
      guion: GUION,
      marca: { handle: "@ana", azul: "#1A79FB", angulo: "Errores de principiante", ropa: "camisa azul", tope_imagenes_dia: 60, idioma: "neutro" },
      ubicacion: null,
    });
    expect((pedidos[0].opciones as { marca: { fotos: string[] } }).marca.fotos).toHaveLength(1);
    expect(db.prepare("SELECT nombre, fase FROM carrusel WHERE id = ?").get(c.id)).toEqual({ nombre: `c_${c.id.toLowerCase()}`, fase: "ficha" });
    expect(actividad("carrusel.crear")).toEqual(["error 400", "error 400", "ok"]);
  });

  it("desde un guion con mi plantilla (gratis): sin kit completo, orden plantilla con el logo de Mi marca y sin gasto", async () => {
    fs.mkdirSync(path.join(datos, "marca"), { recursive: true });
    fs.writeFileSync(path.join(datos, "marca", "logo.limpio.png"), PNG);
    fijarLogo(db, marca_id, "marca/logo.limpio.png");
    const r = await carruseles.POST(pedir("POST", "/api/carruseles", { modo: "guion", titulo: "Gratis", guion: GUION, imagenes: "plantilla" }));
    expect(r.status).toBe(201);
    const { id } = (await r.json()).carrusel;
    await esperarCola();
    expect(pedidos.map((p) => (p.opciones as { orden: string }).orden)).toEqual(["guion", "plantilla"]);
    expect(pedidos[1].opciones).toMatchObject({ logo: path.join(datos, "marca", "logo.limpio.png") });
    expect((pedidos[1].opciones as { letra?: string }).letra).toBeUndefined(); // sin branding: la del motor (Inter)
    const c = await verCarrusel(id);
    expect(c.fase).toBe("revision");
    expect(c.imagenes).toHaveLength(3);
    expect(gastadas).toBe(0);
  });

  it("con mi plantilla: lleva la letra de Mi marca (revisión final B3)", async () => {
    guardarBranding(marca_id, { accent: "#ff3366", good: "#22aa55", bad: "#cc2222", ink: "#111111", letra: "Montserrat", handle: null });
    const r = await carruseles.POST(pedir("POST", "/api/carruseles", { modo: "guion", titulo: "Con letra", guion: GUION, imagenes: "plantilla" }));
    expect(r.status).toBe(201);
    await esperarCola();
    expect(pedidos[1].opciones).toMatchObject({ orden: "plantilla", letra: "Montserrat" });
    guardarBranding(marca_id, null);
  });

  it("con mi plantilla: el aviso del motor de un texto que no cabe se ve en los avisos de la ficha", async () => {
    vi.mocked(ejecutarMotor).mockImplementation(async (p) => {
      const r = await doble(p);
      return (p.opciones as { orden: string }).orden === "plantilla" ? { ...r, avisos: ["slide 2: el texto no cabe en la caja; se ha cortado. Acórtalo."] } : r;
    });
    const r = await carruseles.POST(pedir("POST", "/api/carruseles", { modo: "guion", titulo: "Gratis", guion: GUION, imagenes: "plantilla" }));
    const { id } = (await r.json()).carrusel;
    await esperarCola();
    expect((await verCarrusel(id)).avisos_ficha).toEqual(["slide 2: el texto no cabe en la caja; se ha cortado. Acórtalo."]);
  });

  it("lista sin borrados, más recientes primero; detalle con 404; DELETE lógico", async () => {
    const a = await crearGuion("Uno");
    const b = await crearGuion("Dos");
    const l = await (await carruseles.GET(pedir("GET", "/api/carruseles"))).json();
    expect(l.carruseles.map((x: { id: string }) => x.id)).toEqual([b.id, a.id]);
    expect((await uno.GET(pedir("GET", "/api/carruseles/NOEXISTE"), params({ id: "NOEXISTE" }))).status).toBe(404);
    const d = await uno.DELETE(pedir("DELETE", `/api/carruseles/${a.id}`), params({ id: a.id }));
    expect(await d.json()).toEqual({ ok: true });
    const l2 = await (await carruseles.GET(pedir("GET", "/api/carruseles"))).json();
    expect(l2.carruseles.map((x: { id: string }) => x.id)).toEqual([b.id]);
    expect((await uno.GET(pedir("GET", `/api/carruseles/${a.id}`), params({ id: a.id }))).status).toBe(404);
    expect((await uno.DELETE(pedir("DELETE", `/api/carruseles/${a.id}`), params({ id: a.id }))).status).toBe(404);
    expect(actividad("carrusel.borrar")).toEqual(["ok", "error 404"]);
  });

  it("desde Instagram: vista previa (1 crédito + 1 Claude), token, trabajo bajar + ficha_ia con la clave y el crédito anotado", async () => {
    for (const enlace of ["https://www.instagram.com/reel/ABC123/", "https://www.tiktok.com/@x/video/1"]) {
      const r = await previaCrear.POST(pedir("POST", "/api/carruseles/vista-previa", { modo: "instagram", enlace }));
      expect(r.status, enlace).toBe(400);
      expect((await r.json()).error.codigo).toBe("no_es_carrusel");
    }
    const sinClave = await previaCrear.POST(pedir("POST", "/api/carruseles/vista-previa", { modo: "instagram", enlace: "https://www.instagram.com/p/ABC123/" }));
    expect(sinClave.status).toBe(400);
    expect((await sinClave.json()).error.codigo).toBe("sin_clave");
    guardarClave(db, { marca_id, persona_id: (db.prepare("SELECT id FROM persona").get() as { id: string }).id }, "scrapecreators", "sc_clave_de_prueba");

    const vp = await previaCrear.POST(pedir("POST", "/api/carruseles/vista-previa", { modo: "instagram", enlace: "https://www.instagram.com/p/ABC123/?igsh=x" }));
    expect(vp.status).toBe(200);
    const j = await vp.json();
    expect(j.gasto).toEqual({ creditos_scrapecreators: 1, imagenes_codex: 0, llamadas_claude: 1 });
    expect(j.que_pasara).toMatch(/Instagram/);
    expect(j.que_pasara_en).toMatch(/Instagram/);
    expect(typeof j.token_confirmacion).toBe("string");
    expect(pedidos).toHaveLength(0);

    const sin = await carruseles.POST(pedir("POST", "/api/carruseles", { modo: "instagram" }));
    expect(sin.status).toBe(400);
    expect((await sin.json()).error.codigo).toBe("sin_confirmacion");
    const r = await carruseles.POST(pedir("POST", "/api/carruseles", { modo: "instagram", confirmar: true, token_confirmacion: j.token_confirmacion }));
    expect(r.status).toBe(202);
    const { trabajo_id, carrusel_id } = await r.json();
    expect(typeof trabajo_id).toBe("string");
    await esperarCola();
    expect(pedidos.map((p) => (p.opciones as { orden: string }).orden)).toEqual(["bajar", "ficha_ia"]);
    expect(pedidos[0].opciones).toMatchObject({ enlace: "https://www.instagram.com/p/ABC123/" });
    expect(pedidos[0].entorno).toEqual({ SCRAPECREATORS_API_KEY: "sc_clave_de_prueba" });
    expect(pedidos[1].entorno ?? {}).not.toHaveProperty("SCRAPECREATORS_API_KEY");
    expect(db.prepare("SELECT servicio, creditos FROM credito_gasto").all()).toEqual([{ servicio: "scrapecreators", creditos: 1 }]);

    const c = await verCarrusel(carrusel_id);
    expect(c).toMatchObject({ origen: "instagram", enlace_origen: "https://www.instagram.com/p/ABC123/", titulo: "Copiado de Instagram", slides: 3, fase: "ficha" });
    expect(c.trabajo).toMatchObject({ id: trabajo_id, estado: "hecho", error: null });
    expect(c.originales).toEqual([1, 2, 3].map((n) => ({ n, url: `/api/carruseles/${carrusel_id}/original/${n}` })));
    const img = await original.GET(pedir("GET", c.originales[1].url), params({ id: carrusel_id, n: "2" }));
    expect(img.status).toBe(200);
    expect(img.headers.get("content-type")).toBe("image/jpeg");
    expect((await original.GET(pedir("GET", "/x"), params({ id: carrusel_id, n: "9" }))).status).toBe(404);
    // El token es de un solo uso.
    expect((await carruseles.POST(pedir("POST", "/api/carruseles", { modo: "instagram", confirmar: true, token_confirmacion: j.token_confirmacion }))).status).toBe(400);
  });

  it("desde Instagram: con el tope mensual alcanzado pide confirmar_tope (409 tope_alcanzado) sin gastar el token", async () => {
    process.env.MCLIPS_SIMULAR = "1";
    try {
      db.prepare("UPDATE marca SET tope_creditos_mes = 1 WHERE id = ?").run(marca_id);
      const j = await (await previaCrear.POST(pedir("POST", "/api/carruseles/vista-previa", { modo: "instagram", enlace: "https://instagram.com/p/XYZ/" }))).json();
      expect(j.requiere_confirmacion_extra).toBe(true);
      expect(j.avisos).toHaveLength(1);
      const sinTope = await carruseles.POST(pedir("POST", "/api/carruseles", { modo: "instagram", confirmar: true, token_confirmacion: j.token_confirmacion }));
      expect(sinTope.status).toBe(409);
      expect((await sinTope.json()).error.codigo).toBe("tope_alcanzado");
      expect(db.prepare("SELECT COUNT(*) n FROM carrusel").get()).toEqual({ n: 0 });
      const r = await carruseles.POST(pedir("POST", "/api/carruseles", { modo: "instagram", confirmar: true, confirmar_tope: true, token_confirmacion: j.token_confirmacion }));
      expect(r.status).toBe(202);
      await esperarCola();
    } finally {
      delete process.env.MCLIPS_SIMULAR;
    }
  });

  it("desde Instagram: si el post no es un carrusel, el trabajo falla con no_es_carrusel y la fase queda fallido", async () => {
    process.env.MCLIPS_SIMULAR = "1";
    try {
      fallos.bajar = { codigo: "no_es_carrusel", mensaje: "Ese post no es un carrusel." };
      const j = await (await previaCrear.POST(pedir("POST", "/api/carruseles/vista-previa", { modo: "instagram", enlace: "https://instagram.com/p/XYZ/" }))).json();
      const { carrusel_id } = await (await carruseles.POST(pedir("POST", "/api/carruseles", { modo: "instagram", confirmar: true, token_confirmacion: j.token_confirmacion }))).json();
      await esperarCola();
      const c = await verCarrusel(carrusel_id);
      expect(c.fase).toBe("fallido");
      expect(c.trabajo).toMatchObject({ estado: "fallido", error: { codigo: "no_es_carrusel" } });
      expect(pedidos).toHaveLength(1);
    } finally {
      delete process.env.MCLIPS_SIMULAR;
    }
  });

  it("desde Instagram: si ScrapeCreators falla y dice que cobró 0, no queda el crédito apuntado; si no lo dice, sí", async () => {
    process.env.MCLIPS_SIMULAR = "1";
    try {
      const crear = async () => {
        const j = await (await previaCrear.POST(pedir("POST", "/api/carruseles/vista-previa", { modo: "instagram", enlace: "https://instagram.com/p/XYZ/" }))).json();
        await carruseles.POST(pedir("POST", "/api/carruseles", { modo: "instagram", confirmar: true, token_confirmacion: j.token_confirmacion }));
        await esperarCola();
      };
      fallos.bajar = { codigo: "fallo_carrusel", mensaje: "El motor de carruseles falló.", detalle: "carrusel.sh bajar salió con 1: FALLO_SCRAPECREATORS: restricción de edad. SIN_COBRO_SCRAPECREATORS" };
      await crear();
      expect(db.prepare("SELECT COUNT(*) n FROM credito_gasto").get()).toEqual({ n: 0 });
      fallos.bajar = { codigo: "fallo_carrusel", mensaje: "El motor de carruseles falló.", detalle: "carrusel.sh bajar salió con 1: FALLO_SCRAPECREATORS: ScrapeCreators respondió 500" };
      await crear();
      expect(db.prepare("SELECT COUNT(*) n FROM credito_gasto").get()).toEqual({ n: 1 });
    } finally {
      delete process.env.MCLIPS_SIMULAR;
    }
  });
});

describe("ficha", () => {
  it("PUT guarda y comprueba; con fallos devuelve los avisos y generar da 409 ficha_con_fallos", async () => {
    await marcaCompleta();
    const c = await crearGuion();
    const nueva = { cabecera: { titulo: "Otro título", fondo: "claro" }, slides: [{ texto: "uno" }, { texto: "dos" }] };
    const r = await ficha.PUT(pedir("PUT", `/api/carruseles/${c.id}/ficha`, { ficha: nueva }), params({ id: c.id }));
    expect(r.status).toBe(200);
    const j = await r.json();
    expect(j.carrusel).toMatchObject({ ficha: nueva, slides: 2, avisos_ficha: [] });
    expect(pedidos.slice(1).map((p) => (p.opciones as { orden: string }).orden)).toEqual(["guardar_ficha", "comprobar"]);
    expect(pedidos[1].opciones).toMatchObject({ ficha: nueva });

    expect((await ficha.PUT(pedir("PUT", `/api/carruseles/${c.id}/ficha`, { ficha: { cabecera: {}, slides: "no" } }), params({ id: c.id }))).status).toBe(400);
    const mala = await ficha.PUT(pedir("PUT", `/api/carruseles/${c.id}/ficha`, { ficha: { cabecera: {}, slides: [{ texto: "uno" }] } }), params({ id: c.id }));
    expect(mala.status).toBe(200);
    expect((await mala.json()).carrusel.avisos_ficha).toEqual(["Falta el título en la cabecera."]);
    const g = await previaGenerar.POST(pedir("POST", `/api/carruseles/${c.id}/generar/vista-previa`), params({ id: c.id }));
    expect(g.status).toBe(409);
    const jg = await g.json();
    expect(jg.error.codigo).toBe("ficha_con_fallos");
    expect(jg.error.avisos_ficha).toEqual(["Falta el título en la cabecera."]);
    expect(actividad("carrusel.ficha")).toEqual(["ok", "error 400", "ok"]);
  });
});

/** Cerrar va en dos pasos (dueño 20-dic): vista previa y su token. Si la vista previa falla, devuelve ese error. */
async function cerrarConfirmado(id: string): Promise<Response> {
  const vp = await previaCerrar.POST(pedir("POST", "/x"), params({ id }));
  if (vp.status !== 200) return vp;
  const { token_confirmacion } = await vp.json();
  return cerrar.POST(pedir("POST", "/x", { confirmar: true, token_confirmacion }), params({ id }));
}

describe("generar, corregir, elegir, descripción, cerrar y zip", () => {
  it("generar sin marca completa da 409 marca_incompleta con lo que falta", async () => {
    const c = await crearGuion();
    const r = await previaGenerar.POST(pedir("POST", `/api/carruseles/${c.id}/generar/vista-previa`), params({ id: c.id }));
    expect(r.status).toBe(409);
    const j = await r.json();
    expect(j.error.codigo).toBe("marca_incompleta");
    expect(j.error.falta).toEqual(["handle", "angulo", "ropa", "fotos", "estilos"]);
  });

  it("generar: vista previa con imágenes y cupo, token, 409 carrusel_ocupado mientras corre, fase generando y luego revision", async () => {
    await marcaCompleta();
    const c = await crearGuion();
    const vp = await previaGenerar.POST(pedir("POST", `/api/carruseles/${c.id}/generar/vista-previa`), params({ id: c.id }));
    expect(vp.status).toBe(200);
    const j = await vp.json();
    expect(j.gasto).toEqual({ creditos_scrapecreators: 0, imagenes_codex: 3, llamadas_claude: 0, cupo: { gastadas_24h: 0, tope: 60 } });
    expect((await generar.POST(pedir("POST", `/api/carruseles/${c.id}/generar`, {}), params({ id: c.id }))).status).toBe(400);

    let soltar!: () => void;
    frenoGenerar = new Promise((r) => (soltar = r));
    const r = await generar.POST(pedir("POST", `/api/carruseles/${c.id}/generar`, { confirmar: true, token_confirmacion: j.token_confirmacion }), params({ id: c.id }));
    expect(r.status).toBe(202);
    const { trabajo_id } = await r.json();
    expect((await verCarrusel(c.id)).fase).toBe("generando");
    const otra = await previaGenerar.POST(pedir("POST", `/api/carruseles/${c.id}/generar/vista-previa`), params({ id: c.id }));
    expect(otra.status).toBe(409);
    expect((await otra.json()).error).toMatchObject({ codigo: "carrusel_ocupado", trabajo_id });
    expect((await ficha.PUT(pedir("PUT", `/api/carruseles/${c.id}/ficha`, { ficha: { cabecera: { titulo: "x" }, slides: [{ texto: "a" }] } }), params({ id: c.id }))).status).toBe(409);
    soltar();
    await esperarCola();

    const fin = await verCarrusel(c.id);
    expect(fin.fase).toBe("revision");
    expect(fin.imagenes).toEqual([1, 2, 3].map((n) => ({ n, url: `/api/carruseles/${c.id}/slides/${n}`, version: 1 })));
    expect(JSON.stringify(fin)).not.toContain(datos);
    const img = await slide.GET(pedir("GET", fin.imagenes[0].url), params({ id: c.id, n: "1" }));
    expect(img.status).toBe(200);
    expect(img.headers.get("content-type")).toBe("image/png");
    expect((await slide.GET(pedir("GET", "/x"), params({ id: c.id, n: "4" }))).status).toBe(404);
    expect(actividad("carrusel.generar")).toEqual(["error 400", "ok"]);
  });

  it("si Codex falla, la fase queda fallido con el error del trabajo", async () => {
    await marcaCompleta();
    const c = await crearGuion();
    fallos.generar = { codigo: "codex_limite", mensaje: "Codex llegó a su límite de uso." };
    await generado(c.id);
    const f = await verCarrusel(c.id);
    expect(f.fase).toBe("fallido");
    expect(f.trabajo).toMatchObject({ estado: "fallido", error: { codigo: "codex_limite", mensaje: "Codex llegó a su límite de uso." } });
  });

  it("rediseñar exige la lámina original: desde un guion, 409 sin_originales antes de gastar", async () => {
    await marcaCompleta();
    const c = await crearGuion();
    await generado(c.id);
    const r = await previaCorregir.POST(pedir("POST", "/x", { cambio: "otro estilo", rediseno: true }), params({ id: c.id, n: "1" }));
    expect(r.status).toBe(409);
    expect((await r.json()).error.codigo).toBe("sin_originales");
    expect((await previaCorregir.POST(pedir("POST", "/x", { cambio: "otro estilo" }), params({ id: c.id, n: "1" }))).status).toBe(200);
  });

  it("corregir un slide: valida, vista previa de 1 imagen y sube la versión", async () => {
    await marcaCompleta();
    const c = await crearGuion();
    kits.get(c.id)!.originales = [2]; // rediseñar el 2 pide su original
    const antes = await previaCorregir.POST(pedir("POST", "/x", { cambio: "más grande" }), params({ id: c.id, n: "1" }));
    expect(antes.status).toBe(409);
    expect((await antes.json()).error.codigo).toBe("sin_imagenes");
    await generado(c.id);
    for (const [n, cuerpo] of [["1", { cambio: "" }], ["1", { cambio: "x".repeat(501) }], ["1", { cambio: "ok", rediseno: "si" }], ["9", { cambio: "ok" }]] as const) {
      const r = await previaCorregir.POST(pedir("POST", "/x", cuerpo), params({ id: c.id, n }));
      expect(r.status, `${n} ${JSON.stringify(cuerpo)}`).toBe(400);
    }
    const vp = await (await previaCorregir.POST(pedir("POST", "/x", { cambio: "Letra más grande", rediseno: true }), params({ id: c.id, n: "2" }))).json();
    expect(vp.gasto).toMatchObject({ imagenes_codex: 1, cupo: { gastadas_24h: 3, tope: 60 } });
    // El token es de ese slide: con otro n no vale.
    expect((await corregir.POST(pedir("POST", "/x", { confirmar: true, token_confirmacion: vp.token_confirmacion }), params({ id: c.id, n: "1" }))).status).toBe(400);
    const vp2 = await (await previaCorregir.POST(pedir("POST", "/x", { cambio: "Letra más grande", rediseno: true }), params({ id: c.id, n: "2" }))).json();
    const r = await corregir.POST(pedir("POST", "/x", { confirmar: true, token_confirmacion: vp2.token_confirmacion }), params({ id: c.id, n: "2" }));
    expect(r.status).toBe(202);
    await esperarCola();
    const ultimo = pedidos[pedidos.length - 1].opciones;
    expect(ultimo).toMatchObject({ orden: "corregir", n: 2, cambio: "Letra más grande", rediseno: true });
    expect((await verCarrusel(c.id)).imagenes[1].version).toBe(2);
  });

  it("elegir: cuando Codex rehízo imágenes, fase elegir con para_elegir y luego elegir el orden", async () => {
    await marcaCompleta();
    const c = await crearGuion();
    elegirTrasGenerar = true;
    await generado(c.id);
    const e = await verCarrusel(c.id);
    expect(e.fase).toBe("elegir");
    expect(e.para_elegir).toEqual([1, 2, 3].map((k) => ({ k, url: `/api/carruseles/${c.id}/revisar/${k}` })));
    const img = await revisar.GET(pedir("GET", e.para_elegir[2].url), params({ id: c.id, k: "3" }));
    expect(img.status).toBe(200);
    expect((await revisar.GET(pedir("GET", "/x"), params({ id: c.id, k: "7" }))).status).toBe(404);
    // [1, 2]: el kit pide exactamente un número por slide (carrusel.sh elegir: «Hacen falta N números»).
    for (const orden of [[], [1, 1, 2], [1, 2, 9], "1,2", [1, 2]]) {
      expect((await elegir.POST(pedir("POST", "/x", { orden }), params({ id: c.id }))).status, JSON.stringify(orden)).toBe(400);
    }
    const r = await elegir.POST(pedir("POST", "/x", { orden: [3, 1, 2] }), params({ id: c.id }));
    expect(r.status).toBe(202);
    await esperarCola();
    expect(pedidos[pedidos.length - 1].opciones).toMatchObject({ orden: "elegir" });
    // `orden` ya es el nombre de la orden: la lista elegida va en `lista` (concretado en la regla 56).
    expect(pedidos[pedidos.length - 1].opciones).toMatchObject({ lista: [3, 1, 2] });
    const f = await verCarrusel(c.id);
    expect(f.fase).toBe("revision");
    expect(f.para_elegir).toEqual([]);
    expect(actividad("carrusel.elegir")).toEqual(["error 400", "error 400", "error 400", "error 400", "error 400", "ok"]);
  });

  it("descripción (2 llamadas a Claude), cerrar con la ubicación de la marca y zip", async () => {
    await marcaCompleta();
    const c = await crearGuion();
    const z0 = await zip.GET(pedir("GET", "/x"), params({ id: c.id }));
    expect(z0.status).toBe(409);
    expect((await z0.json()).error.codigo).toBe("no_cerrado");
    expect((await cerrarConfirmado(c.id)).status).toBe(409);
    await generado(c.id);

    const vp = await (await previaDescripcion.POST(pedir("POST", "/x"), params({ id: c.id }))).json();
    expect(vp.gasto).toEqual({ creditos_scrapecreators: 0, imagenes_codex: 0, llamadas_claude: 2 });
    expect((await descripcion.POST(pedir("POST", "/x", { confirmar: true, token_confirmacion: vp.token_confirmacion }), params({ id: c.id }))).status).toBe(202);
    await esperarCola();
    const d = await verCarrusel(c.id);
    expect(d.descripcion).toBe("Texto del carrusel #a #b #c #d #e");
    expect(d.variaciones).toHaveLength(5);

    const u = { id: "01UBICACION000000000000000", ciudad: "Mazatlán", estado: "Sinaloa", pais: "México", codigo: "82000", latitud: 23.2, longitud: -106.4 };
    db.prepare("INSERT INTO ubicacion (id, marca_id, ciudad, estado, pais, codigo, latitud, longitud, creado_en, actualizado_en) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'x', 'x')").run(u.id, marca_id, u.ciudad, u.estado, u.pais, u.codigo, u.latitud, u.longitud);
    db.prepare("UPDATE marca SET ubicacion_defecto_id = ? WHERE id = ?").run(u.id, marca_id);
    const r = await cerrarConfirmado(c.id);
    expect(r.status).toBe(202);
    await esperarCola();
    expect(pedidos[pedidos.length - 1].opciones).toMatchObject({ orden: "cerrar", ubicacion: { ciudad: "Mazatlán", estado: "Sinaloa", pais: "México", codigo: "82000", lat: 23.2, lon: -106.4 } });
    const f = await verCarrusel(c.id);
    expect(f.fase).toBe("cerrado");
    expect(db.prepare("SELECT estado FROM carrusel WHERE id = ?").get(c.id)).toEqual({ estado: "listo" });
    expect((await ficha.PUT(pedir("PUT", "/x", { ficha: { cabecera: { titulo: "x" }, slides: [{ texto: "a" }] } }), params({ id: c.id }))).status).toBe(409);
    expect((await (await slide.GET(pedir("GET", "/x"), params({ id: c.id, n: "1" }))).headers.get("content-type"))).toBe("image/jpeg");

    const z = await zip.GET(pedir("GET", "/x"), params({ id: c.id }));
    expect(z.status).toBe(200);
    expect(z.headers.get("content-type")).toBe("application/zip");
    expect(z.headers.get("content-disposition")).toMatch(/attachment; filename="carrusel-.*\.zip"/);
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mclips-zip-"));
    fs.writeFileSync(path.join(tmp, "c.zip"), Buffer.from(await z.arrayBuffer()));
    const lista = execFileSync("unzip", ["-Z1", path.join(tmp, "c.zip")], { encoding: "utf8" }).trim().split("\n").sort();
    expect(lista).toEqual(["1.jpg", "2.jpg", "3.jpg", "descripcion.txt", "variaciones.txt"]);
    expect(execFileSync("unzip", ["-p", path.join(tmp, "c.zip"), "variaciones.txt"], { encoding: "utf8" })).toContain("v5");
    expect(actividad("carrusel.cerrar")).toEqual(["ok"]);
    expect(actividad("carrusel.cerrar_vista_previa")).toEqual(["error 409", "ok"]);
    expect(actividad("carrusel.descripcion")).toEqual(["ok"]);
  });

  it("todo filtra por la marca de la sesión y sin sesión da 401", async () => {
    const c = await crearGuion();
    db.pragma("foreign_keys = OFF");
    db.prepare("UPDATE carrusel SET marca_id = 'OTRA' WHERE id = ?").run(c.id);
    db.pragma("foreign_keys = ON");
    expect((await uno.GET(pedir("GET", "/x"), params({ id: c.id }))).status).toBe(404);
    expect((await previaGenerar.POST(pedir("POST", "/x"), params({ id: c.id }))).status).toBe(404);
    expect((await carruseles.GET(peticion("GET", "/api/carruseles"))).status).toBe(401);
  });
});

describe("arreglos de la revisión independiente (14-dic)", () => {
  const ponerUbicacion = (estado: string | null, codigo: string | null) => {
    db.prepare("INSERT INTO ubicacion (id, marca_id, ciudad, estado, pais, codigo, latitud, longitud, creado_en, actualizado_en) VALUES ('01UBI', ?, 'Mazatlán', ?, 'México', ?, 23.2, -106.4, 'x', 'x')").run(marca_id, estado, codigo);
    db.prepare("UPDATE marca SET ubicacion_defecto_id = '01UBI' WHERE id = ?").run(marca_id);
  };

  it("cerrar pide vista previa y su token (dueño 20-dic): sin token 400, la vista previa dice qué borra y no gasta", async () => {
    await marcaCompleta();
    const c = await crearGuion();
    await generado(c.id);
    ponerUbicacion("Sinaloa", "82000");
    const sin = await cerrar.POST(pedir("POST", "/x"), params({ id: c.id }));
    expect(sin.status).toBe(400);
    expect((await sin.json()).error.codigo).toBe("sin_confirmacion");
    const vp = await (await previaCerrar.POST(pedir("POST", "/x"), params({ id: c.id }))).json();
    expect(vp.gasto).toEqual({ creditos_scrapecreators: 0, imagenes_codex: 0, llamadas_claude: 0 });
    expect(vp.que_pasara).toMatch(/Mazatlán/);
    expect(vp.que_pasara).toMatch(/Codex/);
    expect(vp.que_pasara).toMatch(/no se podrá cambiar/i);
    const otro = await crearGuion();
    expect((await cerrar.POST(pedir("POST", "/x", { confirmar: true, token_confirmacion: vp.token_confirmacion }), params({ id: otro.id }))).status).toBeGreaterThanOrEqual(400);
    expect((await cerrarConfirmado(c.id)).status).toBe(202);
  });

  it("cerrar sin ubicación por defecto da 409 sin_ubicacion; estado y código en null van vacíos", async () => {
    await marcaCompleta();
    const c = await crearGuion();
    await generado(c.id);
    const r = await cerrarConfirmado(c.id);
    expect(r.status).toBe(409);
    expect((await r.json()).error.codigo).toBe("sin_ubicacion");
    ponerUbicacion(null, null);
    expect((await cerrarConfirmado(c.id)).status).toBe(202);
    await esperarCola();
    expect(pedidos[pedidos.length - 1].opciones).toMatchObject({ orden: "cerrar", ubicacion: { ciudad: "Mazatlán", estado: "", codigo: "" } });
  });

  it("si corregir, elegir o cerrar fallan, el carrusel no queda fallido (no obliga a regenerar)", async () => {
    await marcaCompleta();
    const c = await crearGuion();
    await generado(c.id);
    fallos.corregir = { codigo: "codex_limite", mensaje: "Codex llegó a su límite de uso." };
    const vp = await (await previaCorregir.POST(pedir("POST", "/x", { cambio: "más grande" }), params({ id: c.id, n: "1" }))).json();
    expect((await corregir.POST(pedir("POST", "/x", { confirmar: true, token_confirmacion: vp.token_confirmacion }), params({ id: c.id, n: "1" }))).status).toBe(202);
    await esperarCola();
    const f = await verCarrusel(c.id);
    expect(f.fase).toBe("revision");
    expect(f.trabajo.error.codigo).toBe("codex_limite");
    ponerUbicacion("Sinaloa", "82000");
    fallos.cerrar = { codigo: "fallo_carrusel", mensaje: "No se pudo limpiar." };
    expect((await cerrarConfirmado(c.id)).status).toBe(202);
    await esperarCola();
    expect((await verCarrusel(c.id)).fase).toBe("revision");
  });

  it("ficha_ok false del motor bloquea generar aunque comprobar salga bien", async () => {
    await marcaCompleta();
    const c = await crearGuion();
    kits.get(c.id)!.fichaOk = false;
    const r = await ficha.PUT(pedir("PUT", "/x", { ficha: kits.get(c.id)!.ficha }), params({ id: c.id }));
    expect(r.status).toBe(200);
    const g = await previaGenerar.POST(pedir("POST", "/x"), params({ id: c.id }));
    expect(g.status).toBe(409);
    expect((await g.json()).error.codigo).toBe("ficha_con_fallos");
  });

  it("si la ficha cambia de slides entre la vista previa y confirmar, generar da 409 ficha_cambiada sin gastar", async () => {
    await marcaCompleta();
    const c = await crearGuion();
    const vp = await (await previaGenerar.POST(pedir("POST", "/x"), params({ id: c.id }))).json();
    const cuatro = { cabecera: { titulo: "Tres errores" }, slides: [{ texto: "a" }, { texto: "b" }, { texto: "c" }, { texto: "d" }] };
    expect((await ficha.PUT(pedir("PUT", "/x", { ficha: cuatro }), params({ id: c.id }))).status).toBe(200);
    const r = await generar.POST(pedir("POST", "/x", { confirmar: true, token_confirmacion: vp.token_confirmacion }), params({ id: c.id }));
    expect(r.status).toBe(409);
    expect((await r.json()).error.codigo).toBe("ficha_cambiada");
    expect(pedidos.some((p) => (p.opciones as { orden: string }).orden === "generar")).toBe(false);
  });

  it("corregir: al confirmar vuelve a mirar el kit de marca", async () => {
    await marcaCompleta();
    const c = await crearGuion();
    await generado(c.id);
    const vp = await (await previaCorregir.POST(pedir("POST", "/x", { cambio: "más grande" }), params({ id: c.id, n: "1" }))).json();
    db.prepare("UPDATE marca_carrusel SET ropa = '' WHERE marca_id = ?").run(marca_id);
    const r = await corregir.POST(pedir("POST", "/x", { confirmar: true, token_confirmacion: vp.token_confirmacion }), params({ id: c.id, n: "1" }));
    expect(r.status).toBe(409);
    expect((await r.json()).error.codigo).toBe("marca_incompleta");
  });

  it("un guion que el motor no entiende da 400 guion_sin_slides y no deja un carrusel a medias", async () => {
    fallos.guion = { codigo: "guion_sin_slides", mensaje: "No hay ningún «SLIDE 1»." };
    const r = await carruseles.POST(pedir("POST", "/api/carruseles", { modo: "guion", titulo: "x", guion: GUION }));
    expect(r.status).toBe(400);
    expect((await r.json()).error.codigo).toBe("guion_sin_slides");
    expect((await (await carruseles.GET(pedir("GET", "/api/carruseles"))).json()).carruseles).toEqual([]);
  });

  it("descripción de un carrusel ya cerrado: se puede rehacer", async () => {
    await marcaCompleta();
    const c = await crearGuion();
    await generado(c.id);
    ponerUbicacion("Sinaloa", "82000");
    await cerrarConfirmado(c.id);
    await esperarCola();
    expect((await verCarrusel(c.id)).fase).toBe("cerrado");
    const vp = await previaDescripcion.POST(pedir("POST", "/x"), params({ id: c.id }));
    expect(vp.status).toBe(200);
    const r = await descripcion.POST(pedir("POST", "/x", { confirmar: true, token_confirmacion: (await vp.json()).token_confirmacion }), params({ id: c.id }));
    expect(r.status).toBe(202);
    await esperarCola();
    const f = await verCarrusel(c.id);
    expect(f.fase).toBe("cerrado");
    expect(f.descripcion).toContain("#a");
  });

  it("fase generando sin trabajo vivo (la app se cerró a medias): se ve la fase real y se puede seguir", async () => {
    await marcaCompleta();
    const c = await crearGuion();
    await generado(c.id);
    db.prepare("UPDATE carrusel SET fase = 'generando' WHERE id = ?").run(c.id);
    expect((await verCarrusel(c.id)).fase).toBe("revision");
    const l = (await (await carruseles.GET(pedir("GET", "/api/carruseles"))).json()).carruseles;
    expect(l[0].fase).toBe("revision");
    expect((await previaCorregir.POST(pedir("POST", "/x", { cambio: "más grande" }), params({ id: c.id, n: "1" }))).status).toBe(200);
  });

  it("subir una foto que dice pasar del tope se rechaza antes de leerla (413)", async () => {
    const req = new Request("http://127.0.0.1:3000/api/carruseles/marca/fotos", { method: "POST", headers: { cookie, "content-length": String(64 * 1024 * 1024) }, body: "x" });
    const r = await fotos.POST(req);
    expect(r.status).toBe(413);
    expect((await r.json()).error.codigo).toBe("archivo_demasiado_grande");
  });
});

describe("rehacer la ficha de un carrusel de Instagram sin volver a bajarlo (hallazgo 10)", () => {
  it("si falla la ficha tras bajar el original, se rehace con 1 llamada a Claude y sin otro crédito de ScrapeCreators", async () => {
    process.env.MCLIPS_SIMULAR = "1";
    try {
      fallos.ficha_ia = { codigo: "claude_sin_sesion", mensaje: "Tu sesión de Claude caducó." };
      const j = await (await previaCrear.POST(pedir("POST", "/api/carruseles/vista-previa", { modo: "instagram", enlace: "https://instagram.com/p/XYZ/" }))).json();
      const { carrusel_id: id } = await (await carruseles.POST(pedir("POST", "/api/carruseles", { modo: "instagram", confirmar: true, token_confirmacion: j.token_confirmacion }))).json();
      await esperarCola();
      const antes = await verCarrusel(id);
      expect(antes.fase).toBe("fallido");
      expect(antes.originales).toHaveLength(3);
      expect(db.prepare("SELECT COUNT(*) n FROM credito_gasto").get()).toEqual({ n: 1 });

      const vp = await previaFichaIa.POST(pedir("POST", "/x"), params({ id }));
      expect(vp.status).toBe(200);
      const v = await vp.json();
      expect(v.gasto).toEqual({ creditos_scrapecreators: 0, imagenes_codex: 0, llamadas_claude: 1 });
      expect(v.que_pasara).toMatch(/sin volver a bajar/);
      expect((await fichaIa.POST(pedir("POST", "/x", {}), params({ id }))).status).toBe(400); // sin confirmar
      const r = await fichaIa.POST(pedir("POST", "/x", { confirmar: true, token_confirmacion: v.token_confirmacion }), params({ id }));
      expect(r.status).toBe(202);
      await esperarCola();
      expect(pedidos.map((p) => (p.opciones as { orden: string }).orden)).toEqual(["bajar", "ficha_ia", "ficha_ia"]);
      const c = await verCarrusel(id);
      expect(c).toMatchObject({ fase: "ficha", slides: 3, titulo: "Copiado de Instagram" });
      expect(db.prepare("SELECT COUNT(*) n FROM credito_gasto").get()).toEqual({ n: 1 });
      expect(actividad("carrusel.ficha_ia")).toEqual(["error 400", "ok"]);
    } finally {
      delete process.env.MCLIPS_SIMULAR;
    }
  });

  it("sin original bajado (o desde un guion) da 409 sin_originales; cerrado, 409 carrusel_cerrado", async () => {
    const c = await crearGuion();
    const r = await previaFichaIa.POST(pedir("POST", "/x"), params({ id: c.id }));
    expect(r.status).toBe(409);
    expect((await r.json()).error.codigo).toBe("sin_originales");
    db.prepare("UPDATE carrusel SET fase = 'cerrado' WHERE id = ?").run(c.id);
    const r2 = await previaFichaIa.POST(pedir("POST", "/x"), params({ id: c.id }));
    expect((await r2.json()).error.codigo).toBe("carrusel_cerrado");
  });
});
