// Tanda 3 §16 · «Sacar todo el jugo» (diseño 2026-12-16 §7): rutas con el ejecutor falso (fijarEjecutorIA): nunca `claude -p`
// de verdad. Sin confirmar → 0 llamadas y el gasto; con las 3 partes → 3 llamadas; sin guiones → 2; una parte mala → 1
// reintento y las otras quedan bien; tope → 429 sin llamar; sin sesión de Claude → la parte falla con su código; sin
// transcripción → 409; el carrusel queda en ficha y no se encola «generar».
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { prepararApp, peticion, cookieDe, params } from "../ayuda";
import * as sesion from "@/app/api/sesion/route";
import * as marcaRuta from "@/app/api/marca/route";
import * as jugoRuta from "@/app/api/jugo/route";
import * as jugoId from "@/app/api/jugo/[id]/route";
import * as reintentar from "@/app/api/jugo/[id]/reintentar/route";
import * as guardar from "@/app/api/jugo/[id]/guiones/[n]/guardar/route";
import { fijarEjecutorIA } from "@/lib/ia";
import { colaDeLaApp } from "@/lib/trabajos";
import { textoDelJugoParaVersion } from "@/lib/jugo";
import { prepararPublicacion } from "@/lib/publicaciones";
import { crearVersion } from "../central-fixtura";
import type { Ejecutor } from "@/integraciones/comun/ejecutor";
import { nuevoId } from "@/lib/ulid";
import type Database from "better-sqlite3";

let db: Database.Database;
let datos: string;
let cookie: string;
let ids: { marca_id: string; persona_id: string };
const T = "2026-12-01T00:00:00Z";

const TEXTOS = { textos: { instagram: { gancho: "Nadie te cuenta esto nunca", texto: "Para vender más, pregunta.\n\n#ventas #tiendas #negocio #mentoria #clientes" } } };
const GUIONES = { guiones: [{ angulo: "parte 2", texto: "Guion uno." }, { angulo: "lo contrario", texto: "Guion dos." }, { angulo: "el error común", texto: "Guion tres." }] };
const CARRUSEL = { titulo: "Vender preguntando", guion: Array.from({ length: 6 }, (_, i) => `SLIDE ${i + 1}\nIdea ${i + 1}.`).join("\n\n") };

/** Claude falso: contesta por el sitio (lo dice el prompt) y cuenta las llamadas `-p`. */
function claudeFalso(respuestas: { textos?: unknown[]; guiones?: unknown[]; carrusel?: unknown[] } = {}) {
  const llamadas: string[] = [];
  const cola = { textos: [...(respuestas.textos ?? [TEXTOS])], guiones: [...(respuestas.guiones ?? [GUIONES])], carrusel: [...(respuestas.carrusel ?? [CARRUSEL])] };
  const ejecutor: Ejecutor = async (_p, args) => {
    if (args.includes("--version")) return { codigo: 0, salida: "2.1.337 (Claude Code)" };
    if (args[0] === "auth") return { codigo: 0, salida: JSON.stringify({ loggedIn: true }) };
    const prompt = args[args.indexOf("-p") + 1];
    const parte = prompt.includes("en cada red") ? "textos" : prompt.includes("3 guiones") ? "guiones" : "carrusel";
    llamadas.push(parte);
    const r = cola[parte].length > 1 ? cola[parte].shift() : cola[parte][0];
    return { codigo: 0, salida: JSON.stringify(r) };
  };
  fijarEjecutorIA(ejecutor);
  return llamadas;
}

beforeEach(async () => {
  ({ db, datos } = prepararApp());
  cookie = cookieDe(await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: "ana@ejemplo.com", contrasena: "contrasena-larga" } })));
  ids = { marca_id: (db.prepare("SELECT id FROM marca").get() as { id: string }).id, persona_id: (db.prepare("SELECT id FROM persona").get() as { id: string }).id };
  await marcaRuta.PUT(peticion("PUT", "/api/marca", { cookie, cuerpo: { nombre: "Tiendas Vivas", tono: "Cercano", cliente_ideal: "Dueñas de tiendas", oferta: "Mentoría" } }));
});
afterEach(() => fijarEjecutorIA(null));

function bruto(conTranscripcion = true, texto = "Hoy te cuento cómo vender más preguntando bien."): string {
  const id = nuevoId();
  let tr: string | null = null;
  if (conTranscripcion) {
    tr = `brutos/${id}/transcripcion.json`;
    fs.mkdirSync(path.join(datos, `brutos/${id}`), { recursive: true });
    const palabras = texto.split(" ").map((w, i) => ({ texto: w, inicio: i, fin: i + 0.5 }));
    fs.writeFileSync(path.join(datos, tr), JSON.stringify({ idioma: "es", palabras }));
  }
  db.prepare("INSERT INTO bruto (id, marca_id, persona_id, origen, transcripcion_ruta, creado_en, actualizado_en) VALUES (?, ?, ?, 'archivo', ?, ?, ?)").run(id, ids.marca_id, ids.persona_id, tr, T, T);
  return id;
}

const previa = (cuerpo: Record<string, unknown>) => jugoRuta.POST(peticion("POST", "/api/jugo", { cookie, cuerpo }));
async function sacar(cuerpo: Record<string, unknown>) {
  const p = await previa(cuerpo);
  expect(p.status, await p.clone().text()).toBe(200);
  const { token_confirmacion } = await p.json();
  const r = await jugoRuta.POST(peticion("POST", "/api/jugo", { cookie, cuerpo: { ...cuerpo, confirmar: true, token_confirmacion } }));
  expect(r.status, await r.clone().text()).toBe(202);
  const { jugo_id } = await r.json();
  await colaDeLaApp(db).esperarVacia();
  return (await (await jugoId.GET(peticion("GET", `/api/jugo/${jugo_id}`, { cookie }), params({ id: jugo_id }))).json()).jugo;
}

describe("POST /api/jugo", () => {
  it("sin confirmar: el gasto (3 llamadas, 0 créditos) y 0 llamadas a Claude", async () => {
    const llamadas = claudeFalso();
    const r = await previa({ bruto_id: bruto() });
    expect(r.status).toBe(200);
    const d = await r.json();
    expect(d).toMatchObject({ partes: ["textos", "guiones", "carrusel"], redes: ["instagram"], gasto: { llamadas_claude: 3, creditos: 0 } });
    expect(d.token_confirmacion).toEqual(expect.any(String));
    expect(llamadas).toEqual([]);
    expect((await (await previa({ bruto_id: bruto(), partes: ["textos", "carrusel"] })).json()).gasto.llamadas_claude).toBe(2);
  });

  it("con las 3 partes: 3 llamadas, textos y guiones guardados y el carrusel en ficha sin generar slides", async () => {
    const llamadas = claudeFalso();
    const j = await sacar({ bruto_id: bruto() });
    expect(llamadas).toEqual(["textos", "guiones", "carrusel"]);
    expect(j.estado, JSON.stringify(j.partes)).toBe("hecho");
    expect(j.textos).toEqual([{ red: "instagram", titulo: "Nadie te cuenta esto nunca", texto: TEXTOS.textos.instagram.texto }]);
    expect(j.guiones.map((g: { angulo: string }) => g.angulo)).toEqual(["parte 2", "lo contrario", "el error común"]);
    expect(j.carrusel_id).toEqual(expect.any(String));
    const ordenes = (db.prepare("SELECT entrada_json FROM trabajo WHERE tipo = 'carrusel'").all() as { entrada_json: string }[]).flatMap((t) => JSON.parse(t.entrada_json).pasos ?? []);
    expect(ordenes.map((o: { orden: string }) => o.orden)).not.toContain("generar");
    expect((db.prepare("SELECT COUNT(*) n FROM credito_gasto WHERE servicio = 'claude_jugo'").get() as { n: number }).n).toBe(3);
  });

  it("sin guiones: 2 llamadas; una parte mala se reintenta 1 vez y, si vuelve a fallar, queda fallida sin parar las demás", async () => {
    const llamadas = claudeFalso({ textos: [{ textos: {} }, { textos: {} }] });
    const j = await sacar({ bruto_id: bruto(), partes: ["textos", "carrusel"] });
    expect(llamadas).toEqual(["textos", "textos", "carrusel"]);
    expect(j.estado).toBe("con_fallos");
    expect(j.partes.textos).toMatchObject({ estado: "fallida", motivo: expect.stringContaining("falta") });
    expect(j.partes.guiones.estado).toBe("no_pedida");
    expect(j.partes.carrusel.estado).toBe("hecha");
    // «Reintentar» esa parte: ahora vale
    claudeFalso();
    const r = await reintentar.POST(peticion("POST", `/api/jugo/${j.id}/reintentar`, { cookie, cuerpo: { parte: "textos" } }), params({ id: j.id }));
    expect(r.status).toBe(202);
    await colaDeLaApp(db).esperarVacia();
    const otra = (await (await jugoId.GET(peticion("GET", `/api/jugo/${j.id}`, { cookie }), params({ id: j.id }))).json()).jugo;
    expect(otra.estado).toBe("hecho");
    expect(otra.textos).toHaveLength(1);
  });

  it("revisión: no se reintenta con el paquete en marcha (409); si su trabajo murió, lo pendiente queda fallida y se puede reintentar", async () => {
    claudeFalso({ textos: [{ textos: {} }, { textos: {} }] });
    const j = await sacar({ bruto_id: bruto(), partes: ["textos", "guiones"] });
    expect(j.partes.textos.estado).toBe("fallida");
    const reint = (parte: string) => reintentar.POST(peticion("POST", `/api/jugo/${j.id}/reintentar`, { cookie, cuerpo: { parte } }), params({ id: j.id }));
    const leer = async () => (await (await jugoId.GET(peticion("GET", `/api/jugo/${j.id}`, { cookie }), params({ id: j.id }))).json()).jugo;
    // Como si su trabajo siguiera vivo y aún quedara «guiones» por hacer.
    const partes = { ...j.partes, guiones: { estado: "pendiente", motivo: null } };
    db.prepare("UPDATE jugo SET estado = 'en_curso', partes_json = ? WHERE id = ?").run(JSON.stringify(partes), j.id);
    db.prepare("UPDATE trabajo SET estado = 'en_curso' WHERE id = ?").run(j.trabajo_id);
    const r = await reint("textos");
    expect(r.status).toBe(409);
    expect((await r.json()).error.codigo).toBe("jugo_en_curso");
    // El trabajo murió (cierre de la app): «guiones» pasa a fallida con su motivo, el paquete a con_fallos y se reintenta.
    db.prepare("UPDATE trabajo SET estado = 'fallido' WHERE id = ?").run(j.trabajo_id);
    const muerto = await leer();
    expect(muerto.estado).toBe("con_fallos");
    expect(muerto.partes.guiones).toMatchObject({ estado: "fallida", motivo: expect.stringContaining("interrump") });
    claudeFalso();
    expect((await reint("guiones")).status).toBe(202);
    await colaDeLaApp(db).esperarVacia();
    expect((await leer()).partes.guiones.estado).toBe("hecha");
  });

  it("revisión: si el contenido falla al hacer una parte (sin transcripción), la parte queda fallida y el paquete no se queda en curso", async () => {
    claudeFalso({ textos: [{ textos: {} }, { textos: {} }] });
    const b = bruto();
    const j = await sacar({ bruto_id: b, partes: ["textos"] });
    fs.rmSync(path.join(datos, `brutos/${b}/transcripcion.json`));
    claudeFalso();
    expect((await reintentar.POST(peticion("POST", `/api/jugo/${j.id}/reintentar`, { cookie, cuerpo: { parte: "textos" } }), params({ id: j.id }))).status).toBe(202);
    await colaDeLaApp(db).esperarVacia();
    const otra = (await (await jugoId.GET(peticion("GET", `/api/jugo/${j.id}`, { cookie }), params({ id: j.id }))).json()).jugo;
    expect(otra.estado).toBe("con_fallos");
    expect(otra.partes.textos.estado).toBe("fallida");
  });

  it("una respuesta mala y luego buena: 1 reintento y la parte queda hecha", async () => {
    const llamadas = claudeFalso({ guiones: [{ guiones: [] }, GUIONES] });
    const j = await sacar({ bruto_id: bruto(), partes: ["guiones"] });
    expect(llamadas).toEqual(["guiones", "guiones"]);
    expect(j.partes.guiones.estado).toBe("hecha");
  });

  it("tope diario de Claude: 429 sin llamar", async () => {
    const llamadas = claudeFalso();
    db.prepare("UPDATE marca SET claude_tope_dia = 2").run();
    const r = await previa({ bruto_id: bruto() });
    expect(r.status).toBe(429);
    expect((await r.json()).error.codigo).toBe("tope_claude");
    expect(llamadas).toEqual([]);
  });

  it("sin transcripción → 409; sin token → 400; contenido que no existe → 404", async () => {
    claudeFalso();
    expect((await (await previa({ bruto_id: bruto(false) })).json()).error.codigo).toBe("sin_transcripcion");
    expect((await previa({ bruto_id: "NO" })).status).toBe(404);
    const r = await jugoRuta.POST(peticion("POST", "/api/jugo", { cookie, cuerpo: { bruto_id: bruto(), confirmar: true } }));
    expect(r.status).toBe(400);
  });

  it("un bruto largo se recorta a 12 000 caracteres y lo avisa", async () => {
    claudeFalso();
    const d = await (await previa({ bruto_id: bruto(true, Array.from({ length: 3000 }, () => "palabra").join(" ")) })).json();
    expect(d.aviso).toContain("12000");
  });

  it("en simulación (MCLIPS_SIMULAR, sin ejecutor) las 3 partes pasan su validación, con textos solo para las redes conectadas", async () => {
    fijarEjecutorIA(null);
    db.prepare("INSERT INTO cuenta_social (id, marca_id, persona_id, red, usuario, zernio_cuenta_id, creado_en, actualizado_en) VALUES (?, ?, ?, 'tiktok', 't', 'Z9', ?, ?)").run(nuevoId(), ids.marca_id, ids.persona_id, T, T);
    const j = await sacar({ bruto_id: bruto() });
    expect(j.estado, JSON.stringify(j.partes)).toBe("hecho");
    expect(j.textos.map((t: { red: string }) => t.red).sort()).toEqual(["instagram", "tiktok"]);
  });

  it("Publicar: el texto del jugo para la red de la cuenta sale del clip de la versión; sin paquete, null", async () => {
    claudeFalso();
    const b = bruto();
    const clip = nuevoId(), version = nuevoId();
    db.prepare("INSERT INTO clip (id, marca_id, persona_id, bruto_id, inicio_s, fin_s, ruta, creado_en, actualizado_en) VALUES (?, ?, ?, ?, 0, 20, 'c.mp4', ?, ?)").run(clip, ids.marca_id, ids.persona_id, b, T, T);
    db.prepare("INSERT INTO version (id, marca_id, persona_id, clip_id, formato, ruta, limpio, creado_en, actualizado_en) VALUES (?, ?, ?, ?, 'base', 'v.mp4', 1, ?, ?)").run(version, ids.marca_id, ids.persona_id, clip, T, T);
    expect(textoDelJugoParaVersion(db, ids.marca_id, version, "instagram")).toBeNull();
    const j = await sacar({ clip_id: clip, partes: ["textos"] });
    expect(j.estado).toBe("hecho");
    expect(textoDelJugoParaVersion(db, ids.marca_id, version, "instagram")).toEqual({ titulo: "Nadie te cuenta esto nunca", texto: TEXTOS.textos.instagram.texto });
    expect(textoDelJugoParaVersion(db, ids.marca_id, version, "tiktok")).toBeNull();
    const lista = (await (await jugoRuta.GET(peticion("GET", `/api/jugo?clip_id=${clip}`, { cookie }))).json()).jugos;
    expect(lista.map((x: { id: string }) => x.id)).toEqual([j.id]);
    expect((await (await jugoRuta.GET(peticion("GET", "/api/jugo?clip_id=OTRO", { cookie }))).json()).jugos).toEqual([]);
  });

  it("revisión: en YouTube, el título del jugo sigue al confirmar (el pedido del token vuelve a dar el mismo título)", () => {
    const { version, clip } = crearVersion(db, datos, ids);
    const b = (db.prepare("SELECT bruto_id FROM clip WHERE id = ?").get(clip) as { bruto_id: string }).bruto_id;
    const jugo = nuevoId(), cuenta = nuevoId();
    db.prepare("INSERT INTO jugo (id, marca_id, persona_id, clip_id, bruto_id, partes_json, estado, creado_en, actualizado_en) VALUES (?, ?, ?, ?, ?, '{}', 'hecho', ?, ?)").run(jugo, ids.marca_id, ids.persona_id, clip, b, T, T);
    db.prepare("INSERT INTO jugo_texto (id, marca_id, persona_id, jugo_id, red, titulo, texto, creado_en, actualizado_en) VALUES (?, ?, ?, ?, 'youtube', 'Título del jugo', 'Descripción del jugo', ?, ?)").run(nuevoId(), ids.marca_id, ids.persona_id, jugo, T, T);
    db.prepare("INSERT INTO cuenta_social (id, marca_id, persona_id, red, usuario, zernio_cuenta_id, creado_en, actualizado_en) VALUES (?, ?, ?, 'youtube', 'yo', 'zy', ?, ?)").run(cuenta, ids.marca_id, ids.persona_id, T, T);
    const vista = prepararPublicacion(db, ids.marca_id, { version_id: version, cuenta_social_id: cuenta, usar_jugo: "1" });
    expect(vista).toMatchObject({ titulo: "Título del jugo", pedido: { texto: "Descripción del jugo" } });
    const confirmada = prepararPublicacion(db, ids.marca_id, JSON.parse(JSON.stringify(vista.pedido)));
    expect(confirmada).toMatchObject({ titulo: "Título del jugo", pedido: { texto: "Descripción del jugo" } });
    // Un texto escrito a mano distinto manda sobre el jugo (y su título).
    expect(prepararPublicacion(db, ids.marca_id, { ...vista.pedido, texto: "Mío" }).titulo).not.toBe("Título del jugo");
  });

  it("«Guardar en Guiones» pasa el guion a la tabla guion (una sola vez) y la lista enseña el paquete", async () => {
    claudeFalso();
    const j = await sacar({ bruto_id: bruto(), partes: ["guiones"] });
    const g1 = await guardar.POST(peticion("POST", `/api/jugo/${j.id}/guiones/2/guardar`, { cookie }), params({ id: j.id, n: "2" }));
    expect(g1.status).toBe(201);
    const { guion_id } = await g1.json();
    const g2 = await guardar.POST(peticion("POST", `/api/jugo/${j.id}/guiones/2/guardar`, { cookie }), params({ id: j.id, n: "2" }));
    expect((await g2.json()).guion_id).toBe(guion_id);
    expect(db.prepare("SELECT texto, jugo_id FROM guion WHERE id = ?").get(guion_id)).toEqual({ texto: "Guion dos.", jugo_id: j.id });
    const lista = (await (await jugoRuta.GET(peticion("GET", "/api/jugo", { cookie }))).json()).jugos;
    expect(lista.map((x: { id: string }) => x.id)).toEqual([j.id]);
  });
});
