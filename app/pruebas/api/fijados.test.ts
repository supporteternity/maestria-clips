// F8 · Fijados estilo YouTube (V2-FR-063): generar desde una foto o un fotograma de un bruto, listar, servir la imagen y
// publicar en simulación (Zernio grabado). En modo central la publicación va a la bandeja como `tipo: 'fijado'` y llega
// al central (doble, sin Supabase). El motor `fijado_youtube` se sustituye por un doble que deja JPG de mentira
// (el motor de verdad tiene sus pruebas en motores/fijado_youtube).
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import type Database from "better-sqlite3";
import { prepararApp, peticion, cookieDe, params } from "../ayuda";
import { crearCuenta, crearVersion } from "../central-fixtura";
import { guardarClave } from "@/lib/conexiones";
import { prepararPublicacion } from "@/lib/publicaciones";
import { fetchFalso } from "@/integraciones/comun/fetch-falso";
import type { Grabada } from "@/integraciones/comun/http";
import { DobleCentral, MATEO, ANA, ID_HUGO, activarModoCentral, desactivarModoCentral } from "../doble-central";
import * as sesion from "@/app/api/sesion/route";
import * as fijados from "@/app/api/fijados/route";
import * as imagen from "@/app/api/fijados/[id]/imagen/route";
import * as publicar from "@/app/api/fijados/publicar/route";
import * as vistaPublicar from "@/app/api/fijados/publicar/vista-previa/route";
import { emitirToken } from "@/lib/confirmacion";
import { ejecutarMotor, ErrorMotorApp, type PedidoMotor } from "@/lib/motores";
import { vaciarBandeja } from "@/lib/central/bandeja";
import { tokenCentralDe } from "@/lib/central/sesion-central";
import { crearClaveCli } from "@/lib/claves-cli";

vi.mock("@/lib/motores", async (importOriginal) => {
  const o = await importOriginal<typeof import("@/lib/motores")>();
  return { ...o, ejecutarMotor: vi.fn() };
});

const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from("jpg-de-prueba")]);
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from("png")]);

let db: Database.Database;
let datos: string;
let cookie: string;
let marca_id: string;
let persona_id: string;
let pedidos: PedidoMotor[];

/** Doble del motor: una imagen por frase, como el de verdad (salida/fijado-NN.jpg y datos.fijados). */
function motorFalso() {
  vi.mocked(ejecutarMotor).mockImplementation(async (p: PedidoMotor) => {
    pedidos.push(p);
    const carpeta = path.join(datos, "trabajos", p.trabajo_id);
    fs.mkdirSync(path.join(carpeta, "salida"), { recursive: true });
    const frases = p.opciones!.frases as string[];
    const archivos = frases.map((f, i) => {
      const ruta = `salida/fijado-${String(i + 1).padStart(2, "0")}.jpg`;
      fs.writeFileSync(path.join(carpeta, ruta), Buffer.concat([JPG, Buffer.from(f)]));
      return { ruta, ruta_absoluta: path.join(carpeta, ruta), tipo: "imagen", bytes: 10 };
    });
    return {
      estado: "ok",
      archivos,
      datos: { fijados: frases.map((frase, i) => ({ n: i + 1, frase, ruta: archivos[i].ruta })), canal: p.opciones!.canal },
      avisos: [],
      tiempos_s: {},
      carpeta,
    };
  });
}

function formulario(campos: Record<string, string | Blob>): FormData {
  const f = new FormData();
  for (const [k, v] of Object.entries(campos)) f.append(k, v);
  return f;
}

function peticionForm(ruta: string, form: FormData, c = cookie): Request {
  return new Request(`http://127.0.0.1:3000${ruta}`, { method: "POST", headers: { cookie: c }, body: form });
}

/** M4: vista previa (token de un solo uso) y luego publicar con ese token; si la vista previa falla, devuelve su respuesta. */
async function publicarConToken(c: string, cuerpo: { ids: string[]; cuenta_social_id: string }): Promise<Response> {
  const v = await vistaPublicar.POST(peticion("POST", "/api/fijados/publicar/vista-previa", { cookie: c, cuerpo }));
  if (v.status !== 200) return v;
  const { token_confirmacion } = await v.json();
  return publicar.POST(peticion("POST", "/api/fijados/publicar", { cookie: c, cuerpo: { confirmar: true, token_confirmacion } }));
}

const estadosLocal = () => (db.prepare("SELECT estado FROM fijado ORDER BY n").all() as { estado: string }[]).map((f) => f.estado);

const foto = () => new File([PNG], "frame.png", { type: "image/png" });

async function generar(frases: string, extra: Record<string, string | Blob> = {}, c = cookie) {
  return fijados.POST(peticionForm("/api/fijados", formulario({ frases, archivo: foto(), ...extra }), c));
}

beforeEach(async () => {
  ({ db, datos } = prepararApp());
  pedidos = [];
  vi.mocked(ejecutarMotor).mockReset();
  motorFalso();
});

describe("modo local", () => {
  beforeEach(async () => {
    cookie = cookieDe(await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: "ana@ejemplo.com", contrasena: "contrasena-larga" } })));
    marca_id = (db.prepare("SELECT id FROM marca LIMIT 1").get() as { id: string }).id;
    persona_id = (db.prepare("SELECT id FROM persona LIMIT 1").get() as { id: string }).id;
  });

  it("una foto y 3 frases: lanza el motor fijado_youtube y devuelve 3 fijados con su imagen", async () => {
    const r = await generar("Cómo monté una agencia\n\n  Dejé mi trabajo por esto \nPor qué el 90 % falla", { canal: "Hugo" });
    expect(r.status).toBe(201);
    const { tanda } = await r.json();
    expect(tanda.fijados.map((f: { frase: string }) => f.frase)).toEqual(["Cómo monté una agencia", "Dejé mi trabajo por esto", "Por qué el 90 % falla"]);
    expect(tanda.fijados.every((f: { estado: string }) => f.estado === "generado")).toBe(true);
    expect(pedidos).toHaveLength(1);
    expect(pedidos[0].motor).toBe("fijado_youtube");
    expect(pedidos[0].opciones).toMatchObject({ frases: ["Cómo monté una agencia", "Dejé mi trabajo por esto", "Por qué el 90 % falla"], canal: "Hugo" });
    expect(Object.keys(pedidos[0].entradas)).toEqual(["frame"]);
    // La imagen se sirve desde datos/fijados/ (no desde la carpeta del trabajo, que se puede limpiar).
    const img = await imagen.GET(peticion("GET", tanda.fijados[1].url, { cookie }), params({ id: tanda.fijados[1].id }));
    expect(img.status).toBe(200);
    expect(img.headers.get("content-type")).toBe("image/jpeg");
    expect(Buffer.from(await img.arrayBuffer()).toString()).toContain("Dejé mi trabajo por esto");
    const lista = await (await fijados.GET(peticion("GET", "/api/fijados", { cookie }))).json();
    expect(lista.fijados).toHaveLength(3);
  });

  it("sin canal usa el nombre de la marca", async () => {
    expect((await generar("Una")).status).toBe(201);
    const nombre = (db.prepare("SELECT nombre FROM marca WHERE id = ?").get(marca_id) as { nombre: string }).nombre;
    expect(pedidos[0].opciones!.canal).toBe(nombre);
  });

  it("sin visualizaciones ni días no manda cifras al motor (nada inventado)", async () => {
    expect((await generar("Una", { canal: "Hugo" })).status).toBe(201);
    expect(pedidos[0].opciones).not.toHaveProperty("visualizaciones");
    expect(pedidos[0].opciones).not.toHaveProperty("dias");
  });

  it("las cifras salen en el idioma de los textos de la marca: «en» → idioma en; el resto, es", async () => {
    expect((await generar("Una", { visualizaciones: "3 K" })).status).toBe(201);
    expect(pedidos[0].opciones).toMatchObject({ idioma: "es" });
    db.prepare("UPDATE marca SET idioma_textos = 'en' WHERE id = ?").run(marca_id);
    try {
      expect((await generar("Una", { visualizaciones: "3 K" })).status).toBe(201);
      expect(pedidos[1].opciones).toMatchObject({ idioma: "en" });
    } finally {
      db.prepare("UPDATE marca SET idioma_textos = 'neutro' WHERE id = ?").run(marca_id);
    }
  });

  it("pasa visualizaciones y días al motor solo si vienen, y rechaza los que no valen", async () => {
    expect((await generar("Una", { visualizaciones: " 3 K ", dias: "5" })).status).toBe(201);
    expect(pedidos[0].opciones).toMatchObject({ visualizaciones: "3 K", dias: 5 });
    expect((await generar("Una", { visualizaciones: "  ", dias: "" })).status).toBe(201);
    expect(pedidos[1].opciones).not.toHaveProperty("visualizaciones");
    expect(pedidos[1].opciones).not.toHaveProperty("dias");
    for (const [extra, campo] of [
      [{ visualizaciones: "x".repeat(21) }, "visualizaciones"],
      [{ dias: "0" }, "dias"],
      [{ dias: "366" }, "dias"],
      [{ dias: "2.5" }, "dias"],
      [{ dias: "dos" }, "dias"],
    ] as const) {
      const r = await generar("Una", extra);
      expect(r.status).toBe(400);
      const { error } = await r.json();
      expect(error.codigo).toBe("datos_invalidos");
      expect(error.campo).toBe(campo);
      expect(error.mensaje_en).toBeTruthy();
    }
    expect(pedidos).toHaveLength(2);
  });

  it("acepta 100 líneas y rechaza 101 sin lanzar el motor", async () => {
    const cien = Array.from({ length: 100 }, (_, i) => `Frase ${i + 1}`).join("\n");
    expect((await generar(cien)).status).toBe(201);
    const r = await generar(`${cien}\nUna más`);
    expect(r.status).toBe(400);
    const { error } = await r.json();
    expect(error.codigo).toBe("demasiadas_frases");
    expect(error.mensaje).toContain("100");
    expect(error.mensaje_en).toContain("100");
    expect(pedidos).toHaveLength(1);
  });

  it("sin frases, con una frase de más de 150 caracteres o sin frame: 400 claro", async () => {
    expect((await (await generar(" \n ")).json()).error.codigo).toBe("sin_frases");
    expect((await (await generar("x".repeat(151))).json()).error.codigo).toBe("frase_larga");
    const sinFrame = await fijados.POST(peticionForm("/api/fijados", formulario({ frases: "Hola" })));
    expect(sinFrame.status).toBe(400);
    expect((await sinFrame.json()).error.codigo).toBe("sin_frame");
    const noImagen = await fijados.POST(peticionForm("/api/fijados", formulario({ frases: "Hola", archivo: new File(["<svg/>"], "a.svg") })));
    expect((await noImagen.json()).error.campo).toBe("archivo");
    expect(pedidos).toHaveLength(0);
  });

  it("un fotograma de un bruto: pasa el vídeo y el segundo al motor", async () => {
    fs.mkdirSync(path.join(datos, "brutos"), { recursive: true });
    fs.writeFileSync(path.join(datos, "brutos", "b.mp4"), "video");
    const ahora = new Date().toISOString();
    db.prepare("INSERT INTO bruto (id, marca_id, persona_id, origen, ruta, creado_en, actualizado_en) VALUES ('01BRUTO', ?, ?, 'archivo', 'brutos/b.mp4', ?, ?)").run(marca_id, persona_id, ahora, ahora);
    const r = await fijados.POST(peticionForm("/api/fijados", formulario({ frases: "Hola", bruto_id: "01BRUTO", segundo: "12.5" })));
    expect(r.status).toBe(201);
    expect(pedidos[0].entradas).toEqual({ video: path.join(datos, "brutos", "b.mp4") });
    expect(pedidos[0].opciones!.segundo).toBe(12.5);
    const otro = await fijados.POST(peticionForm("/api/fijados", formulario({ frases: "Hola", bruto_id: "01NOESTA", segundo: "1" })));
    expect(otro.status).toBe(404);
  });

  it("si el motor falla, el error llega tal cual (sin fijados a medias)", async () => {
    vi.mocked(ejecutarMotor).mockRejectedValueOnce(new ErrorMotorApp("segundo_fuera", "El vídeo dura 4 s: elige un segundo entre 0 y 3.9."));
    const r = await generar("Hola");
    expect(r.status).toBe(422);
    expect((await r.json()).error.codigo).toBe("segundo_fuera");
    expect(db.prepare("SELECT COUNT(*) AS n FROM fijado").get()).toEqual({ n: 0 });
  });

  it("publica en simulación: una imagen suelta por fijado, guarda el post y avisa de que fijarlo es a mano", async () => {
    const cuenta = crearCuenta(db, { marca_id, persona_id }, "hugo_ig");
    const { tanda } = await (await generar("Uno\nDos")).json();
    const ids = tanda.fijados.map((f: { id: string }) => f.id);
    const sinConfirmar = await publicar.POST(peticion("POST", "/api/fijados/publicar", { cookie, cuerpo: { ids, cuenta_social_id: cuenta } }));
    expect(sinConfirmar.status).toBe(400);
    const r = await publicarConToken(cookie, { ids, cuenta_social_id: cuenta });
    expect(r.status).toBe(200);
    const cuerpo = await r.json();
    // Regla 30–45 min (P4-3): el primero sale ya; el segundo queda programado en Zernio (31–45 min después).
    expect(cuerpo.fijados.map((f: { estado: string }) => f.estado)).toEqual(["publicada", "en_zernio"]);
    expect(cuerpo.fijados.every((f: { zernio_post_id: string | null }) => !!f.zernio_post_id)).toBe(true);
    expect(cuerpo.aviso_fijar).toMatch(/a mano/);
    expect(cuerpo.aviso_fijar_en).toMatch(/by hand/);
    // Publicar otra vez no duplica: lo ya publicado se queda como está.
    const otra = await (await publicarConToken(cookie, { ids, cuenta_social_id: cuenta })).json();
    expect(otra.fijados.map((f: { zernio_post_id: string }) => f.zernio_post_id)).toEqual(cuerpo.fijados.map((f: { zernio_post_id: string }) => f.zernio_post_id));
    // Modo local: nada va a la bandeja del central.
    expect(db.prepare("SELECT COUNT(*) AS n FROM bandeja_central").get()).toEqual({ n: 0 });
  });

  it("M4: publicar pide la vista previa y su token de un solo uso; sin él, con uno gastado o de otra acción, 400 y nada sale", async () => {
    const cuenta = crearCuenta(db, { marca_id, persona_id }, "hugo_ig");
    const { tanda } = await (await generar("Uno\nDos")).json();
    const ids = tanda.fijados.map((f: { id: string }) => f.id);
    const pedir = (cuerpo: Record<string, unknown>) => publicar.POST(peticion("POST", "/api/fijados/publicar", { cookie, cuerpo }));
    const sinToken = await pedir({ ids, cuenta_social_id: cuenta, confirmar: true });
    expect(sinToken.status).toBe(400);
    expect((await sinToken.json()).error.codigo).toBe("sin_confirmacion");
    const otraAccion = emitirToken("publicar", marca_id, {}).token;
    expect((await pedir({ confirmar: true, token_confirmacion: otraAccion })).status).toBe(400);
    const v = await vistaPublicar.POST(peticion("POST", "/api/fijados/publicar/vista-previa", { cookie, cuerpo: { ids: [ids[0]], cuenta_social_id: cuenta } }));
    expect(v.status).toBe(200);
    const vista = await v.json();
    expect(vista.que_pasara).toMatch(/1 imagen/);
    expect(vista.que_pasara_en).toMatch(/1 single image/);
    expect(vista.coste_creditos).toBeNull();
    expect(estadosLocal()).toEqual(["generado", "generado"]); // la vista previa no publica
    // Se publica exactamente lo previsualizado (un solo fijado), aunque el cuerpo pida otros.
    const r = await pedir({ ids, confirmar: true, token_confirmacion: vista.token_confirmacion });
    expect(r.status).toBe(200);
    expect((await r.json()).fijados.map((f: { id: string }) => f.id)).toEqual([ids[0]]);
    const gastado = await pedir({ confirmar: true, token_confirmacion: vista.token_confirmacion });
    expect(gastado.status).toBe(400);
    expect((await gastado.json()).error.codigo).toBe("token_invalido");
  });

  it("publicar con una cuenta de otra marca o ids de otra marca: 404", async () => {
    const { tanda } = await (await generar("Uno")).json();
    const r = await publicarConToken(cookie, { ids: [tanda.fijados[0].id], cuenta_social_id: "01NOEXISTE" });
    expect(r.status).toBe(404);
    const cuenta = crearCuenta(db, { marca_id, persona_id }, "hugo_ig");
    const r2 = await publicarConToken(cookie, { ids: ["01NOEXISTE"], cuenta_social_id: cuenta });
    expect(r2.status).toBe(404);
  });

  it("sin sesión: 401", async () => {
    const r = await fijados.GET(peticion("GET", "/api/fijados"));
    expect(r.status).toBe(401);
  });
});

describe("modo central (doble del central)", () => {
  let doble: DobleCentral;

  beforeEach(() => {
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

  async function entrar(u: { email: string; contrasena: string }) {
    const r = await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: u.email, contrasena: u.contrasena } }));
    expect(r.status).toBe(200);
    return cookieDe(r);
  }

  it("la publicación simulada va a la bandeja como tipo «fijado» y llega al central", async () => {
    const c = await entrar(MATEO);
    const cuenta = crearCuenta(db, { marca_id: ID_HUGO, persona_id: MATEO.id }, "mateo_hugo");
    const { tanda } = await (await generar("Uno", { canal: "Hugo" }, c)).json();
    const id = tanda.fijados[0].id;
    const r = await publicarConToken(c, { ids: [id], cuenta_social_id: cuenta });
    expect(r.status).toBe(200);
    const pub = (await r.json()).fijados[0];
    const v = await vaciarBandeja(db, (await tokenCentralDe(c.split("=")[1]))!);
    expect(v.fallidas).toBe(0); // además de la publicación van las filas de actividad (Logs)
    expect(db.prepare("SELECT COUNT(*) AS n FROM bandeja_central").get()).toEqual({ n: 0 });
    expect(doble.filas("publicacion")).toEqual([
      expect.objectContaining({ id, cliente_id: ID_HUGO, persona_id: MATEO.id, cuenta_social_id: cuenta, version_id: id, tipo: "fijado", estado: "publicada", zernio_post_id: pub.zernio_post_id }),
    ]);
  });

  it("un usuario (rol de solo ver) no genera ni publica: 403", async () => {
    const c = await entrar(ANA);
    const r = await generar("Uno", {}, c);
    expect(r.status).toBe(403);
    expect((await r.json()).error.codigo).toBe("sin_permiso");
    const p = await publicarConToken(c, { ids: ["x"], cuenta_social_id: "y" });
    expect(p.status).toBe(403);
    expect(pedidos).toHaveLength(0);
  });

  // B7: un clipper publica solo «tras el check» (plan oleada 2 §5), también los fijados y también con su clave de CLI.
  const LUCIA = { id: "6b1d2a3c-0000-4000-8000-00000000000e", email: "lucia@prueba.local", contrasena: "prueba-1234" };
  const estados = () => (db.prepare("SELECT estado FROM fijado").all() as { estado: string }[]).map((f) => f.estado);

  async function tandaDeLucia(): Promise<{ c: string; cuenta: string; id: string }> {
    doble.usuario(LUCIA);
    doble.membresia(LUCIA.id, ID_HUGO, "clipper"); // en_prueba: true
    const c = await entrar(LUCIA);
    const cuenta = crearCuenta(db, { marca_id: ID_HUGO, persona_id: LUCIA.id }, "lucia_hugo");
    const g = await generar("Uno", {}, c);
    expect(g.status).toBe(201); // editar sí puede
    return { c, cuenta, id: (await g.json()).tanda.fijados[0].id };
  }

  it("un clipper en prueba no publica fijados: 403 en_prueba «Envíalo a revisión»; con el check, sí", async () => {
    const { c, cuenta, id } = await tandaDeLucia();
    const pedir = () => publicarConToken(c, { ids: [id], cuenta_social_id: cuenta });
    const r = await pedir();
    expect(r.status).toBe(403);
    const j = await r.json();
    expect(j.error.codigo).toBe("en_prueba");
    expect(j.error.mensaje).toMatch(/Envíalo a revisión/);
    expect(estados()).toEqual(["generado"]);
    doble.tabla("membresia").get(`m-${LUCIA.id}-${ID_HUGO}`)!.en_prueba = false;
    const ok = await pedir();
    expect(ok.status).toBe(200);
    expect(estados()).toEqual(["publicada"]);
  });

  it("con el central caído vale el en_prueba guardado en la sesión", async () => {
    const { c, cuenta, id } = await tandaDeLucia();
    doble.caido = true;
    const pedir = () => publicarConToken(c, { ids: [id], cuenta_social_id: cuenta });
    db.prepare("UPDATE sesion_central SET en_prueba = 1 WHERE persona_id = ?").run(LUCIA.id);
    expect((await pedir()).status).toBe(403);
    db.prepare("UPDATE sesion_central SET en_prueba = 0 WHERE persona_id = ?").run(LUCIA.id);
    expect((await pedir()).status).toBe(200);
  });

  it("la clave de CLI de un clipper en prueba tampoco publica fijados: en modo central las claves mclips_ no valen (S1-3, 401)", async () => {
    const { cuenta, id } = await tandaDeLucia();
    const { clave } = crearClaveCli(db, { marca_id: ID_HUGO, persona_id: LUCIA.id }, "Claude de Lucía");
    const r = await publicar.POST(
      new Request("http://127.0.0.1:4317/api/fijados/publicar", {
        method: "POST",
        headers: { authorization: `Bearer ${clave}`, "x-mclips-quien": "claude_cli", "content-type": "application/json" },
        body: JSON.stringify({ ids: [id], cuenta_social_id: cuenta, confirmar: true }),
      }),
    );
    expect(r.status).toBe(401);
    expect((await r.json()).error.codigo).toBe("clave_invalida");
    expect(estados()).toEqual(["generado"]);
  });
});

// P4-3 / U6-1 (auditoría 17-dic): estados propios en Zernio, sin reenviar lo que ya está, 409 = hecho y regla de 30–45 min.
// Zernio falso (MCLIPS_SIMULAR=0 y fetch de mentira): nunca sale a internet.
describe("fijados en Zernio (P4-3)", () => {
  const ZC = "66b2e19d8c3f5a7e9d0b1c2d";
  const g = (status: number, cuerpo: unknown) => ({ _origen: "prueba", status, cuerpo }) as Grabada;
  let cuenta: string;
  let posts: Record<string, unknown>[];
  let crear: () => Grabada;
  let lista: () => Grabada;
  let porId: Record<string, unknown>;
  let f: ReturnType<typeof fetchFalso>;
  const envios = () => f.llamadas.filter((l) => l.metodo === "POST" && l.url.pathname.endsWith("/v1/posts"));

  beforeEach(async () => {
    cookie = cookieDe(await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: "ana@ejemplo.com", contrasena: "contrasena-larga" } })));
    marca_id = (db.prepare("SELECT id FROM marca LIMIT 1").get() as { id: string }).id;
    persona_id = (db.prepare("SELECT id FROM persona LIMIT 1").get() as { id: string }).id;
    cuenta = crearCuenta(db, { marca_id, persona_id }, "hugo_ig");
    guardarClave(db, { marca_id, persona_id }, "zernio", "zk_clave_de_prueba_fijados");
    posts = [];
    porId = {};
    crear = () => g(201, { post: { _id: `P${envios().length}`, status: "published", platforms: [{ platform: "instagram", status: "published" }] } });
    lista = () => g(200, { posts, pagination: { page: 1, pages: 1 } });
    f = fetchFalso((metodo, url) => {
      if (url.pathname.endsWith("/media/presign")) return g(200, { uploadUrl: "https://almacen.invalid/s", publicUrl: "https://media.zernio.com/i.jpg", expiresIn: 3600 });
      if (metodo === "PUT") return g(200, null);
      if (url.pathname.endsWith("/v1/posts") && metodo === "GET") return lista();
      if (url.pathname.endsWith("/v1/posts") && metodo === "POST") return crear();
      const id = /\/v1\/posts\/([^/]+)$/.exec(url.pathname)?.[1];
      if (id && metodo === "GET") return porId[id] ? g(200, { post: porId[id] }) : g(404, {});
      return g(404, {});
    });
    vi.stubEnv("MCLIPS_SIMULAR", "0");
    vi.stubGlobal("fetch", f.fetch);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  async function unFijado(frase = "Uno"): Promise<string> {
    const { tanda } = await (await generar(frase)).json();
    return tanda.fijados[0].id;
  }
  const publicarIds = async (ids: string[]) => (await publicarConToken(cookie, { ids, cuenta_social_id: cuenta })).json();
  const fila = (id: string) => db.prepare("SELECT estado, zernio_post_id, publicada_en, error FROM fijado WHERE id = ?").get(id) as { estado: string; zernio_post_id: string | null; publicada_en: string | null; error: string | null };
  const enZernio = (id: string, texto: string, status = "published") => ({ _id: id, content: texto, status, createdAt: new Date().toISOString(), platforms: [{ platform: "instagram", accountId: ZC, status: status === "published" ? "published" : "pending" }] });

  it("Zernio lo acepta pero aún no ha salido: «en_zernio» con su id, y publicar otra vez no lo reenvía", async () => {
    crear = () => g(201, { post: { _id: "PEND", status: "pending", platforms: [{ platform: "instagram", status: "pending" }] } });
    const id = await unFijado();
    const r = await publicarIds([id]);
    expect(r.fijados[0]).toMatchObject({ estado: "en_zernio", zernio_post_id: "PEND" });
    await publicarIds([id]);
    expect(envios()).toHaveLength(1);
  });

  it("sin respuesta (5xx) tras enviar: «dudoso»; al volver a publicar lo busca antes y, si está, no lo reenvía", async () => {
    crear = () => g(500, {});
    const id = await unFijado("Frase dudosa");
    expect((await publicarIds([id])).fijados[0].estado).toBe("dudoso");
    posts = [enZernio("PHALLADO", "Frase dudosa")];
    const r = await publicarIds([id]);
    expect(r.fijados[0]).toMatchObject({ estado: "publicada", zernio_post_id: "PHALLADO" });
    expect(envios()).toHaveLength(1);
  });

  it("dudoso y Zernio no deja comprobarlo: sigue dudoso y no se reenvía", async () => {
    crear = () => g(500, {});
    const id = await unFijado();
    await publicarIds([id]);
    lista = () => g(500, {});
    expect((await publicarIds([id])).fijados[0].estado).toBe("dudoso");
    expect(envios()).toHaveLength(1);
  });

  it("un 409 (ya estaba) cuenta como hecho: busca su post y queda publicado, no «Falló»", async () => {
    crear = () => g(409, { error: "duplicate" });
    const id = await unFijado("Ya estaba");
    posts = [enZernio("P409", "Ya estaba")];
    const r = await publicarIds([id]);
    expect(r.fijados[0]).toMatchObject({ estado: "publicada", zernio_post_id: "P409" });
  });

  it("regla 30–45 min: con una subida a la cuenta hace 10 min, el fijado se programa 31–45 min después de ella", async () => {
    const hace10 = new Date(Date.now() - 10 * 60_000).toISOString();
    const { version } = crearVersion(db, datos, { marca_id, persona_id });
    db.prepare("INSERT INTO publicacion (id, marca_id, persona_id, version_id, cuenta_social_id, tipo, estado, publicada_en, creado_en, actualizado_en) VALUES ('PUB1', ?, ?, ?, ?, 'trial', 'publicada', ?, ?, ?)").run(
      marca_id, persona_id, version, cuenta, hace10, hace10, hace10,
    );
    crear = () => g(201, { post: { _id: "PPROG", status: "scheduled", platforms: [{ platform: "instagram", status: "pending" }] } });
    const id = await unFijado();
    const r = await publicarIds([id]);
    expect(r.fijados[0].estado).toBe("en_zernio");
    const hora = (envios()[0].cuerpo as { scheduledFor?: string }).scheduledFor!;
    expect(Date.parse(hora) - Date.parse(hace10)).toBeGreaterThanOrEqual(31 * 60_000);
    expect(Date.parse(hora) - Date.parse(hace10)).toBeLessThanOrEqual(46 * 60_000);
    expect(fila(id).publicada_en).toBe(hora);
  });

  it("un fijado recién publicado cuenta para la regla de 30 min de las demás publicaciones", async () => {
    const id = await unFijado();
    await publicarIds([id]);
    expect(fila(id).estado).toBe("publicada");
    const { version } = crearVersion(db, datos, { marca_id, persona_id });
    expect(() => prepararPublicacion(db, marca_id, { version_id: version, cuenta_social_id: cuenta, tipo: "trial" })).toThrow(/menos de 30 minutos/);
  });

  it("dos «Publicar» a la vez con el mismo fijado (doble clic, CLI): se envía una sola vez y el otro da 409 en_envio", async () => {
    const id = await unFijado();
    const pedir = () => publicarConToken(cookie, { ids: [id], cuenta_social_id: cuenta });
    const [a, b] = await Promise.all([pedir(), pedir()]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    expect((await (a.status === 409 ? a : b).json()).error.codigo).toBe("en_envio");
    expect(envios()).toHaveLength(1);
    // Al terminar el primero se puede volver a pedir (no queda bloqueado).
    expect((await pedir()).status).toBe(200);
    expect(envios()).toHaveLength(1);
  });

  it("L2: con un id repetido en «ids» se envía una sola vez", async () => {
    const id = await unFijado();
    const r = await publicarIds([id, id]);
    expect(r.fijados).toHaveLength(1);
    expect(envios()).toHaveLength(1);
  });

  it("L3: antes de enviarlo queda «dudoso» con su cuenta y la hora (si la app se cierra a mitad, no se reenvía a ciegas)", async () => {
    const id = await unFijado();
    let durante: { estado: string; cuenta_social_id: string | null } | undefined;
    crear = () => {
      durante = db.prepare("SELECT estado, cuenta_social_id FROM fijado WHERE id = ?").get(id) as typeof durante;
      return g(201, { post: { _id: "P1", status: "published", platforms: [{ platform: "instagram", status: "published" }] } });
    };
    await publicarIds([id]);
    expect(durante).toEqual({ estado: "dudoso", cuenta_social_id: cuenta });
    expect(fila(id).estado).toBe("publicada");
  });

  it("al abrir Fijados se mira en Zernio (solo GET) cada «en_zernio»: si ya salió, queda publicado", async () => {
    crear = () => g(201, { post: { _id: "PEND2", status: "pending", platforms: [{ platform: "instagram", status: "pending" }] } });
    const id = await unFijado();
    await publicarIds([id]);
    porId.PEND2 = { _id: "PEND2", status: "published", publishedAt: "2026-12-17T10:00:00.000Z", platforms: [{ platform: "instagram", status: "published" }] };
    const lista = await (await fijados.GET(peticion("GET", "/api/fijados", { cookie }))).json();
    expect(lista.fijados.find((x: { id: string }) => x.id === id)).toMatchObject({ estado: "publicada", zernio_post_id: "PEND2" });
    expect(envios()).toHaveLength(1);
  });
});
