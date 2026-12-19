// Tanda 3 §16 · «Sacar todo el jugo» (diseño 2026-12-16 §7): rutas con el ejecutor falso (fijarEjecutorIA): nunca `claude -p`
// de verdad. Sin confirmar → 0 llamadas y el gasto; con las 3 partes → 3 llamadas; sin guiones → 2; una parte mala → 1
// reintento y las otras quedan bien; tope → 429 sin llamar; sin sesión de Claude → la parte falla con su código; sin
// transcripción → 409; el carrusel queda en ficha y no se encola «generar».
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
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
import { pedirGanchos, llamadasClaudeHoy } from "@/lib/ganchos-aprenden";
import { colaDeLaApp } from "@/lib/trabajos";
import { crearJugo, exigirSinJugoEnMarcha, listarJugos, prepararJugo, textoDelJugoParaVersion } from "@/lib/jugo";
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
    // Una cadena es la salida tal cual (no JSON); `{ __res }`, el resultado entero del ejecutor (cuota, sin red, tiempo…).
    if (typeof r === "string") return { codigo: 0, salida: r };
    if (r && typeof r === "object" && "__res" in r) return (r as { __res: Awaited<ReturnType<Ejecutor>> }).__res;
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
    expect(lista[0]).toMatchObject({ clip_inicio_s: 0, clip_fin_s: 20 }); // F3: el tramo del clip, para distinguir paquetes del mismo bruto
    expect(lista[0].redes_con_texto).toEqual(["instagram"]); // F5: Publicar no pide cada ficha para saber las redes con texto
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

  it("JD1: una salida que no es JSON se reintenta 1 vez; dos seguidas dejan la parte fallida con código respuesta_invalida_2", async () => {
    let llamadas = claudeFalso({ textos: ["no es json", TEXTOS] });
    let j = await sacar({ bruto_id: bruto(), partes: ["textos"] });
    expect(llamadas).toEqual(["textos", "textos"]);
    expect(j.partes.textos).toMatchObject({ estado: "hecha", codigo: null });
    llamadas = claudeFalso({ textos: ["no es json", "tampoco"] });
    j = await sacar({ bruto_id: bruto(), partes: ["textos"] });
    expect(llamadas).toEqual(["textos", "textos"]);
    expect(j.partes.textos).toMatchObject({ estado: "fallida", codigo: "respuesta_invalida_2", motivo: expect.any(String) });
    expect(j.llamadas).toBe(2); // las dos salidas sin JSON también gastaron (revisión: M1)
  });

  it("JD1/JD2: con la cuota agotada no se reintenta y para: todas las partes fallidas con cuota_claude, 1 llamada contada", async () => {
    const llamadas = claudeFalso({ textos: [{ __res: { codigo: 1, salida: "You've hit your usage limit · resets 5pm" } }] });
    const j = await sacar({ bruto_id: bruto() });
    expect(llamadas).toEqual(["textos"]);
    for (const p of ["textos", "guiones", "carrusel"]) expect(j.partes[p], p).toMatchObject({ estado: "fallida", codigo: "cuota_claude", motivo: j.partes.textos.motivo });
    expect(j.estado).toBe("con_fallos");
    expect((db.prepare("SELECT COUNT(*) n FROM credito_gasto WHERE servicio = 'claude_jugo'").get() as { n: number }).n).toBe(1);
  });

  it("JD2: sin red para y no cuenta en el tope", async () => {
    const llamadas = claudeFalso({ textos: [{ __res: { codigo: 1, salida: "API Error: Connection error." } }] });
    const j = await sacar({ bruto_id: bruto(), partes: ["textos", "guiones"] });
    expect(llamadas).toEqual(["textos"]);
    expect(j.partes.textos).toMatchObject({ estado: "fallida", codigo: "sin_conexion" });
    expect(j.partes.guiones).toMatchObject({ estado: "fallida", codigo: "sin_conexion" });
    expect((db.prepare("SELECT COUNT(*) n FROM credito_gasto WHERE servicio = 'claude_jugo'").get() as { n: number }).n).toBe(0);
  });

  it("JD1: tiempo agotado no se reintenta (código tiempo_agotado) y las demás partes siguen", async () => {
    const llamadas = claudeFalso({ textos: [{ __res: { codigo: null, salida: "", fallo: "tiempo" } }] });
    const j = await sacar({ bruto_id: bruto(), partes: ["textos", "guiones"] });
    expect(llamadas).toEqual(["textos", "guiones"]);
    expect(j.partes.textos).toMatchObject({ estado: "fallida", codigo: "tiempo_agotado" });
    expect(j.partes.guiones.estado).toBe("hecha");
  });

  it("JD3: con un paquete del mismo contenido en marcha, confirmar otro da 409 jugo_en_curso sin gastar el token; acabado o muerto, no bloquea", async () => {
    claudeFalso();
    const b = bruto();
    const tokens = await Promise.all([previa({ bruto_id: b }), previa({ bruto_id: b })].map(async (p) => (await (await p).json()).token_confirmacion));
    const confirmar = (t: string) => jugoRuta.POST(peticion("POST", "/api/jugo", { cookie, cuerpo: { bruto_id: b, confirmar: true, token_confirmacion: t } }));
    const r1 = await confirmar(tokens[0]);
    expect(r1.status).toBe(202);
    const { jugo_id } = await r1.json();
    await colaDeLaApp(db).esperarVacia();
    const enMarcha = (estado: string) => {
      db.prepare("UPDATE jugo SET estado = 'en_curso' WHERE id = ?").run(jugo_id);
      db.prepare("UPDATE trabajo SET estado = ? WHERE id = (SELECT trabajo_id FROM jugo WHERE id = ?)").run(estado, jugo_id);
    };
    enMarcha("en_curso"); // como si siguiera haciéndose
    const r2 = await confirmar(tokens[1]);
    expect(r2.status).toBe(409);
    expect((await r2.json()).error).toMatchObject({ codigo: "jugo_en_curso", mensaje_en: expect.any(String) });
    // El primero acaba: el mismo token sigue valiendo (el 409 no lo gastó) y el mismo contenido se puede sacar otra vez.
    db.prepare("UPDATE jugo SET estado = 'hecho' WHERE id = ?").run(jugo_id);
    const r3 = await confirmar(tokens[1]);
    expect(r3.status, await r3.clone().text()).toBe(202);
    const segundo = (await r3.json()).jugo_id;
    await colaDeLaApp(db).esperarVacia();
    // Un paquete muerto (su trabajo falló) no bloquea.
    db.prepare("UPDATE jugo SET estado = 'en_curso' WHERE id = ?").run(segundo);
    db.prepare("UPDATE trabajo SET estado = 'fallido' WHERE id = (SELECT trabajo_id FROM jugo WHERE id = ?)").run(segundo);
    const t = (await (await previa({ bruto_id: b })).json()).token_confirmacion;
    expect((await confirmar(t)).status).toBe(202);
    await colaDeLaApp(db).esperarVacia();
  });

  it("B2: «Reintentar» da 409 jugo_en_curso si otro paquete del mismo contenido está en marcha", async () => {
    claudeFalso({ textos: [{ textos: {} }, { textos: {} }] });
    const b = bruto();
    const j = await sacar({ bruto_id: b, partes: ["textos"] });
    claudeFalso();
    const otro = await sacar({ bruto_id: b, partes: ["guiones"] });
    db.prepare("UPDATE jugo SET estado = 'en_curso' WHERE id = ?").run(otro.id);
    db.prepare("UPDATE trabajo SET estado = 'en_curso' WHERE id = ?").run(otro.trabajo_id);
    const r = await reintentar.POST(peticion("POST", `/api/jugo/${j.id}/reintentar`, { cookie, cuerpo: { parte: "textos" } }), params({ id: j.id }));
    expect(r.status).toBe(409);
    expect((await r.json()).error).toMatchObject({ codigo: "jugo_en_curso", mensaje_en: expect.any(String) });
  });

  it("JD4: sin Claude conectado, la vista previa da 409 claude_no_conectado", async () => {
    fijarEjecutorIA(async (_p, args) => (args.includes("--version") ? { codigo: 0, salida: "2.1.337 (Claude Code)" } : { codigo: 0, salida: JSON.stringify({ loggedIn: false }) }));
    const r = await previa({ bruto_id: bruto() });
    expect(r.status).toBe(409);
    expect((await r.json()).error).toMatchObject({ codigo: "claude_no_conectado", mensaje_en: expect.any(String) });
  });

  it("JD6: la lista sanea el paquete cuyo trabajo murió (y la parte lleva el código interrumpido)", async () => {
    claudeFalso();
    const j = await sacar({ bruto_id: bruto(), partes: ["textos"] });
    db.prepare("UPDATE jugo SET estado = 'en_curso', partes_json = ? WHERE id = ?").run(JSON.stringify({ ...j.partes, textos: { estado: "pendiente", motivo: null, codigo: null } }), j.id);
    db.prepare("UPDATE trabajo SET estado = 'fallido' WHERE id = ?").run(j.trabajo_id);
    const [fila] = (await (await jugoRuta.GET(peticion("GET", "/api/jugo", { cookie }))).json()).jugos;
    expect(fila.estado).toBe("con_fallos");
    expect(fila.partes.textos).toMatchObject({ estado: "fallida", codigo: "interrumpido" });
  });

  it("JD6 en contra: con el trabajo en cola o en curso, la lista no lo marca como fallido", async () => {
    claudeFalso();
    const j = await sacar({ bruto_id: bruto(), partes: ["textos"] });
    for (const vivo of ["en_cola", "en_curso"]) {
      db.prepare("UPDATE jugo SET estado = 'en_curso', partes_json = ? WHERE id = ?").run(JSON.stringify({ ...j.partes, textos: { estado: "pendiente", motivo: null, codigo: null } }), j.id);
      db.prepare("UPDATE trabajo SET estado = ? WHERE id = ?").run(vivo, j.trabajo_id);
      const [fila] = (await (await jugoRuta.GET(peticion("GET", "/api/jugo", { cookie }))).json()).jugos;
      expect(fila.estado, vivo).toBe("en_curso");
      expect(fila.partes.textos.estado, vivo).toBe("pendiente");
    }
    db.prepare("UPDATE trabajo SET estado = 'hecho' WHERE id = ?").run(j.trabajo_id);
  });

  it("JD7/JD8/JF1/JF9: la vista previa y el paquete llevan códigos, el gasto con su máximo, qué pasará y el nombre del contenido", async () => {
    claudeFalso();
    const b = bruto(true, Array.from({ length: 3000 }, () => "palabra").join(" "));
    db.prepare("UPDATE bruto SET nombre = 'charla.mp4' WHERE id = ?").run(b);
    const d = await (await previa({ bruto_id: b })).json();
    expect(d.gasto).toMatchObject({ llamadas_claude: 3, llamadas_claude_max: 6, creditos: 0, codex_codigo: "slides_despues", codex: expect.any(String) });
    expect(d.aviso_codigo).toBe("transcripcion_recortada");
    expect(d.que_pasara).toBe("Saca textos, guiones y carrusel de este contenido: 3 llamadas a tu Claude (hasta 6 si hay que reintentar).");
    expect(d.que_pasara_en).toBe("Gets texts, scripts and carousel from this content: 3 calls to your Claude (up to 6 if a retry is needed).");
    const una = await (await previa({ bruto_id: b, partes: ["guiones"] })).json();
    expect(una.gasto).toMatchObject({ llamadas_claude_max: 2, codex_codigo: "nada" });
    expect(una.que_pasara).toBe("Saca guiones de este contenido: 1 llamada a tu Claude (hasta 2 si hay que reintentar).");
    expect(una.que_pasara_en).toBe("Gets scripts from this content: 1 call to your Claude (up to 2 if a retry is needed).");
    expect((await (await previa({ bruto_id: bruto() })).json()).aviso_codigo).toBeNull();
    const j = await sacar({ bruto_id: b, partes: ["textos"] });
    expect(j).toMatchObject({ aviso_codigo: "transcripcion_recortada", contenido_nombre: "charla.mp4", clip_inicio_s: null, clip_fin_s: null });
    expect(j.partes.guiones).toEqual({ estado: "no_pedida", motivo: null, codigo: null });
    const [fila] = (await (await jugoRuta.GET(peticion("GET", "/api/jugo", { cookie }))).json()).jugos;
    expect(fila).toMatchObject({ aviso_codigo: "transcripcion_recortada", contenido_nombre: "charla.mp4" });
  });

  it("JD8: el tope reserva el máximo (2 por parte): 3 partes con tope 5 → 429", async () => {
    const llamadas = claudeFalso();
    db.prepare("UPDATE marca SET claude_tope_dia = 5").run();
    const r = await previa({ bruto_id: bruto() });
    expect(r.status).toBe(429);
    expect((await r.json()).error).toMatchObject({ codigo: "tope_claude", mensaje_en: expect.any(String) });
    expect((await previa({ bruto_id: bruto(), partes: ["textos", "guiones"] })).status).toBe(200);
    expect(llamadas).toEqual([]);
  });

  it("JD7: los 404 y el 409 sin_transcripcion llevan mensaje_en", async () => {
    claudeFalso();
    for (const r of [await previa({ bruto_id: bruto(false) }), await previa({ bruto_id: "NO" }), await previa({ clip_id: "NO" }), await jugoId.GET(peticion("GET", "/api/jugo/NO", { cookie }), params({ id: "NO" }))]) {
      expect((await r.json()).error.mensaje_en).toEqual(expect.any(String));
    }
  });

  it("JF10: la vista previa se apunta en Logs como jugo.vista_previa; la confirmación, como jugo.sacar", async () => {
    claudeFalso();
    await sacar({ bruto_id: bruto(), partes: ["textos"] });
    const tipos = (db.prepare("SELECT tipo FROM actividad WHERE tipo LIKE 'jugo.%' ORDER BY creado_en, rowid").all() as { tipo: string }[]).map((f) => f.tipo);
    expect(tipos).toEqual(["jugo.vista_previa", "jugo.sacar"]);
  });

  it("revisión de B: «Reintentar» reserva el peor caso (2 llamadas): si no caben, 429 tope_claude con mensaje_en y no se encola", async () => {
    claudeFalso({ textos: [{ textos: {} }, { textos: {} }] });
    const j = await sacar({ bruto_id: bruto(), partes: ["textos"] }); // 2 llamadas gastadas
    db.prepare("UPDATE marca SET claude_tope_dia = 3").run(); // cabe 1 más, no 2
    const trabajos = () => (db.prepare("SELECT COUNT(*) n FROM trabajo WHERE tipo = 'jugo'").get() as { n: number }).n;
    const antes = trabajos();
    const mala = await reintentar.POST(peticion("POST", `/api/jugo/${j.id}/reintentar`, { cookie, cuerpo: { parte: "videos" } }), params({ id: j.id }));
    expect((await mala.json()).error).toMatchObject({ codigo: "datos_invalidos", mensaje_en: "The part is textos, guiones or carrusel." });
    const r = await reintentar.POST(peticion("POST", `/api/jugo/${j.id}/reintentar`, { cookie, cuerpo: { parte: "textos" } }), params({ id: j.id }));
    expect(r.status).toBe(429);
    expect((await r.json()).error).toMatchObject({ codigo: "tope_claude", mensaje_en: expect.any(String) });
    expect((db.prepare("SELECT estado FROM jugo WHERE id = ?").get(j.id) as { estado: string }).estado).toBe("con_fallos");
    expect(trabajos()).toBe(antes); // no se encoló nada
  });
});


describe("revisión de los arreglos de la tanda 3 (J1, J2, JD9, J4)", () => {
  const gastos = () => (db.prepare("SELECT COUNT(*) n FROM credito_gasto WHERE servicio = 'claude_jugo'").get() as { n: number }).n;
  const confirmar = async (bruto_id: string, partes: string[]) => {
    const { token_confirmacion } = await (await previa({ bruto_id, partes })).json();
    return jugoRuta.POST(peticion("POST", "/api/jugo", { cookie, cuerpo: { bruto_id, partes, confirmar: true, token_confirmacion } }));
  };

  /** Claude que tarda (las llamadas de dos paquetes se solapan) y nunca devuelve JSON: cada parte gasta su reintento. */
  function claudeLento(ms = 20): string[] {
    const llamadas: string[] = [];
    fijarEjecutorIA(async (_p, args) => {
      if (args.includes("--version")) return { codigo: 0, salida: "2.1.337 (Claude Code)" };
      if (args[0] === "auth") return { codigo: 0, salida: JSON.stringify({ loggedIn: true }) };
      llamadas.push("x");
      await new Promise((r) => setTimeout(r, ms));
      return { codigo: 0, salida: "no es json" };
    });
    return llamadas;
  }

  it("J1: dos paquetes de contenidos distintos a la vez, tope 6 y cada parte con su reintento: nunca más de 6 llamadas", async () => {
    const llamadas = claudeLento();
    db.prepare("UPDATE marca SET claude_tope_dia = 6").run();
    const [a, b] = [bruto(), bruto()];
    const ra = await confirmar(a, ["textos", "guiones"]);
    const rb = await confirmar(b, ["textos", "carrusel"]);
    expect(ra.status).toBe(202);
    // A tiene apartadas 4 (2 partes × 2): las 4 de B no caben.
    expect(rb.status).toBe(429);
    expect((await rb.json()).error.codigo).toBe("tope_claude");
    await colaDeLaApp(db).esperarVacia();
    expect(llamadas.length).toBeLessThanOrEqual(6);
    expect(gastos()).toBe(llamadas.length);
  });

  it("J1: la llamada se apunta antes de esperar a Claude: dos paquetes que corren a la vez no pasan del tope", async () => {
    const llamadas = claudeLento();
    const [a, b] = [bruto(), bruto()];
    expect((await confirmar(a, ["textos"])).status).toBe(202);
    expect((await confirmar(b, ["textos"])).status).toBe(202);
    db.prepare("UPDATE marca SET claude_tope_dia = 3").run(); // el tope baja con los dos en marcha
    await colaDeLaApp(db).esperarVacia();
    expect(llamadas.length).toBeLessThanOrEqual(3);
    expect(gastos()).toBe(llamadas.length);
  });

  it("revisión J1·1: dos confirmaciones en paralelo (brutos distintos, tope 6, 2 partes cada una): una 202 y otra 429", async () => {
    const llamadas = claudeLento();
    db.prepare("UPDATE marca SET claude_tope_dia = 6").run();
    const partes = ["textos", "guiones"];
    const brutos = [bruto(), bruto()];
    const tokens = await Promise.all(brutos.map(async (bruto_id) => (await (await previa({ bruto_id, partes })).json()).token_confirmacion));
    const rs = await Promise.all(brutos.map((bruto_id, i) => jugoRuta.POST(peticion("POST", "/api/jugo", { cookie, cuerpo: { bruto_id, partes, confirmar: true, token_confirmacion: tokens[i] } }))));
    expect(rs.map((r) => r.status).sort()).toEqual([202, 429]);
    await colaDeLaApp(db).esperarVacia();
    expect(llamadas.length).toBeLessThanOrEqual(6);
  });

  it("revisión J1·2: la parte en curso no se aparta dos veces (tope 8, A de 3 partes en su primera llamada, B de 1 parte cabe)", async () => {
    const llamadas = claudeLento(60);
    db.prepare("UPDATE marca SET claude_tope_dia = 8").run();
    expect((await confirmar(bruto(), ["textos", "guiones", "carrusel"])).status).toBe(202);
    await new Promise((r) => setTimeout(r, 10)); // A ya apuntó su primera llamada y espera a Claude
    expect(gastos()).toBe(1);
    const rb = await confirmar(bruto(), ["textos"]); // 1 gastada + 5 apartadas de A + 2 de B = 8
    expect(rb.status, await rb.clone().text()).toBe(202);
    await colaDeLaApp(db).esperarVacia();
    expect(llamadas.length).toBeLessThanOrEqual(8);
  });

  it("revisión J1·3: ganchos y jugo a la vez no pasan del tope (los ganchos también apuntan antes de esperar)", async () => {
    const llamadas = claudeLento(50);
    db.prepare("UPDATE marca SET claude_tope_dia = 3, ganchos_ia = 1").run();
    const ganchos = pedirGanchos(db, ids, { clip_id: "C", transcripcion: "Hola", medidos: { medidos: 0, mejores: [], peores: [] } });
    await new Promise((r) => setTimeout(r, 5));
    expect((await confirmar(bruto(), ["textos"])).status).toBe(202);
    await ganchos;
    await colaDeLaApp(db).esperarVacia();
    expect(llamadas.length).toBeLessThanOrEqual(3);
    expect(llamadasClaudeHoy(db, ids.marca_id)).toBe(llamadas.length);
  });

  it("anotado 1: a medianoche, las llamadas de ayer de un paquete en marcha no se restan de lo que aparta hoy", async () => {
    db.prepare("UPDATE marca SET claude_tope_dia = 3").run();
    // Un paquete en marcha desde ayer (sin trabajo: no se sanea) con su parte pendiente y 1 llamada apuntada ayer.
    const j = nuevoId(), b = bruto();
    const ayer = new Date(Date.now() - 30 * 3600e3).toISOString(), ayerLlamada = new Date(Date.now() - 29 * 3600e3).toISOString();
    const partes = { textos: { estado: "pendiente", motivo: null }, guiones: { estado: "no_pedida", motivo: null }, carrusel: { estado: "no_pedida", motivo: null } };
    db.prepare("INSERT INTO jugo (id, marca_id, persona_id, bruto_id, partes_json, estado, creado_en, actualizado_en) VALUES (?, ?, ?, ?, ?, 'en_curso', ?, ?)").run(j, ids.marca_id, ids.persona_id, b, JSON.stringify(partes), ayer, ayer);
    db.prepare("INSERT INTO credito_gasto (id, marca_id, persona_id, servicio, creditos, mes, referencia, creado_en, actualizado_en) VALUES (?, ?, ?, 'claude_jugo', 1, '2026-12', ?, ?, ?)").run(nuevoId(), ids.marca_id, ids.persona_id, `jugo ${j} textos`, ayerLlamada, ayerLlamada);
    // Hoy: 0 gastadas + 2 apartadas por ese paquete (su parte aún puede llamar 2 veces hoy) + 2 del nuevo = 4 > 3.
    expect((await confirmar(bruto(), ["textos"])).status).toBe(429);
  });

  it("anotado 2: «Ganchos que aprenden» no gasta lo que tiene apartado un paquete en marcha", async () => {
    claudeLento(60);
    db.prepare("UPDATE marca SET claude_tope_dia = 2, ganchos_ia = 1").run();
    expect((await confirmar(bruto(), ["textos"])).status).toBe(202);
    await new Promise((r) => setTimeout(r, 10)); // el paquete ya apuntó su 1.ª llamada y tiene apartada la 2.ª (el reintento)
    const g = await pedirGanchos(db, ids, { clip_id: "C", transcripcion: "Hola", medidos: { medidos: 0, mejores: [], peores: [] } });
    expect(g.llamadas).toBe(0);
    expect(g.aviso).toMatch(/Tope de Claude/);
    await colaDeLaApp(db).esperarVacia();
  });

  it("anotado 3: el motivo de una parte fallida se guarda con un tope de largo (el detalle entero va al registro de errores)", async () => {
    fijarEjecutorIA(async (_p, args) => {
      if (args.includes("--version")) return { codigo: 0, salida: "2.1.337 (Claude Code)" };
      if (args[0] === "auth") return { codigo: 0, salida: JSON.stringify({ loggedIn: true }) };
      throw new Error("x".repeat(5000));
    });
    const j = await sacar({ bruto_id: bruto(), partes: ["textos"] });
    expect(j.partes.textos.estado).toBe("fallida");
    expect(j.partes.textos.motivo.length).toBeLessThanOrEqual(300);
  });

  it("J1: sin red, la fila apuntada antes de la llamada se borra (no cuenta en el tope)", async () => {
    claudeFalso({ textos: [{ __res: { codigo: 1, salida: "API Error: Connection error." } }] });
    await sacar({ bruto_id: bruto(), partes: ["textos"] });
    expect(gastos()).toBe(0);
  });

  it("J2: si encolar falla, no queda ningún paquete pendiente que bloquee ese contenido", async () => {
    claudeFalso();
    const b = bruto();
    const p = await prepararJugo(db, ids.marca_id, { bruto_id: b });
    expect(() => crearJugo(db, ids, p, () => { throw new Error("la cola no está"); })).toThrow("la cola no está");
    expect((db.prepare("SELECT COUNT(*) n FROM jugo WHERE estado IN ('pendiente','en_curso')").get() as { n: number }).n).toBe(0);
    expect(() => exigirSinJugoEnMarcha(db, ids.marca_id, p.contenido)).not.toThrow();
  });

  it("JD9: listarJugos con clip_id usa el índice jugo_clip", () => {
    const sqls: string[] = [];
    const original = db.prepare.bind(db);
    const espia = vi.spyOn(db, "prepare").mockImplementation((sql: string) => (sqls.push(sql), original(sql)));
    listarJugos(db, ids.marca_id, "CLIP");
    espia.mockRestore();
    const sql = sqls.find((x) => x.includes("LIMIT 200"))!;
    const plan = (db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(ids.marca_id, "CLIP") as { detail: string }[]).map((f) => f.detail).join("\n");
    expect(plan).toContain("jugo_clip");
  });

  it("J4: la ruta lee el cuerpo una sola vez (sin clonar la petición)", async () => {
    claudeFalso();
    const req = peticion("POST", "/api/jugo", { cookie, cuerpo: { bruto_id: bruto() } });
    req.clone = () => { throw new Error("clonada"); };
    expect((await jugoRuta.POST(req)).status).toBe(200);
  });
});
