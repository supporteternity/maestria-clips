// Versiones v2 · F3 (diseño 2026-12-13 §1 y §9): GET /api/galeria (clips originales agrupados por bruto, con su estado
// calculado, estilo, primera frase, gancho y número de ediciones) y GET /api/clips/:id/ediciones (ediciones y chat de un
// clip). Sin motores: las filas se meten a mano.
import { describe, it, expect, beforeEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { prepararApp, peticion, cookieDe, params } from "../ayuda";
import * as sesion from "@/app/api/sesion/route";
import * as galeria from "@/app/api/galeria/route";
import * as edicionesClip from "@/app/api/clips/[id]/ediciones/route";
import { crearEdicion } from "@/lib/ediciones";
import { recuperarTrasCierre } from "@/lib/cola";
import { sembrarSimulacion, IDS_SIMULACION } from "@/lib/simulacion";
import { nuevoId } from "@/lib/ulid";
import type Database from "better-sqlite3";

let db: Database.Database;
let datos: string;
let cookie: string;
let ids: { marca_id: string; persona_id: string };
let reloj = 0;
/** Fechas crecientes: cada llamada, un segundo más tarde. */
const fecha = () => new Date(Date.UTC(2026, 11, 1, 0, 0, reloj++)).toISOString();

beforeEach(async () => {
  ({ db, datos } = prepararApp());
  reloj = 0;
  cookie = cookieDe(await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: "ana@ejemplo.com", contrasena: "contrasena-larga" } })));
  ids = { marca_id: (db.prepare("SELECT id FROM marca").get() as { id: string }).id, persona_id: (db.prepare("SELECT id FROM persona").get() as { id: string }).id };
});

const PALABRAS = [
  { texto: "Antes", inicio: 1, fin: 1.5 },
  { texto: "Él", inicio: 10.1, fin: 10.4 },
  { texto: "dijo:", inicio: 10.5, fin: 10.9 },
  { texto: "«Cómo", inicio: 11, fin: 11.3 },
  { texto: "ganar", inicio: 11.4, fin: 11.8 },
  { texto: "dinero»", inicio: 11.9, fin: 12.3 },
  { texto: "fuera", inicio: 31, fin: 31.5 },
];

function bruto(opciones: { nombre?: string | null; ruta?: string; palabras?: unknown[] | null; duracion_s?: number; marca_id?: string } = {}): string {
  const id = nuevoId();
  let tr: string | null = null;
  if (opciones.palabras !== null) {
    tr = `brutos/${id}/transcripcion.json`;
    fs.mkdirSync(path.join(datos, "brutos", id), { recursive: true });
    fs.writeFileSync(path.join(datos, tr), JSON.stringify({ idioma: "es", palabras: opciones.palabras ?? PALABRAS }));
  }
  const f = fecha();
  db.prepare("INSERT INTO bruto (id, marca_id, persona_id, origen, ruta, nombre, duracion_s, transcripcion_ruta, creado_en, actualizado_en) VALUES (?, ?, ?, 'archivo', ?, ?, ?, ?, ?, ?)").run(
    id, opciones.marca_id ?? ids.marca_id, ids.persona_id, opciones.ruta ?? `brutos/${id}/original.mp4`, opciones.nombre === undefined ? "charla.mp4" : opciones.nombre, opciones.duracion_s ?? 120, tr, f, f,
  );
  return id;
}

function clip(bruto_id: string, inicio: number, fin: number, puntuacion: number | null = null, marca_id = ids.marca_id): string {
  const id = nuevoId(), f = fecha();
  db.prepare("INSERT INTO clip (id, marca_id, persona_id, bruto_id, inicio_s, fin_s, puntuacion, ruta, creado_en, actualizado_en) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)").run(
    id, marca_id, ids.persona_id, bruto_id, inicio, fin, puntuacion, `clips/${id}.mp4`, f, f,
  );
  return id;
}

function estilo(nombre = "Maestría"): string {
  const id = nuevoId(), f = fecha();
  db.prepare("INSERT INTO estilo (id, marca_id, persona_id, nombre, carpeta, motor, estado, creado_en, actualizado_en) VALUES (?, ?, ?, ?, ?, 'reelkit', 'validado', ?, ?)").run(id, ids.marca_id, ids.persona_id, nombre, `estilos/${id}`, f, f);
  return id;
}

/** Edición de un clip con su trabajo reelkit. `estadoTrabajo` hecho crea el clip editado y lo guarda en la edición. */
function edicion(clip_origen_id: string, o: { estadoTrabajo?: "en_cola" | "en_curso" | "hecho" | "fallido"; estadoEdicion?: string; estilo_id?: string | null; duracion?: number; padre_id?: string; origen?: "estilo" | "chat" | "cambio_directo" } = {}) {
  const estadoTrabajo = o.estadoTrabajo ?? "hecho";
  const trabajo_id = nuevoId(), f = fecha();
  const c = db.prepare("SELECT bruto_id, inicio_s, fin_s FROM clip WHERE id = ?").get(clip_origen_id) as { bruto_id: string; inicio_s: number; fin_s: number };
  let clipEditado: string | null = null;
  if (estadoTrabajo === "hecho") {
    clipEditado = nuevoId();
    db.prepare("INSERT INTO clip (id, marca_id, persona_id, bruto_id, inicio_s, fin_s, ruta, creado_en, actualizado_en) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)").run(clipEditado, ids.marca_id, ids.persona_id, c.bruto_id, c.inicio_s, c.fin_s, `trabajos/${trabajo_id}/salida/reel.mp4`, f, f);
  }
  const resultado = estadoTrabajo === "hecho" ? JSON.stringify({ datos: { clip_id: clipEditado, ...(o.duracion !== undefined ? { duracion_s: o.duracion } : {}) } }) : null;
  db.prepare("INSERT INTO trabajo (id, marca_id, persona_id, tipo, pesado, estado, entrada_json, resultado_json, creado_en, actualizado_en) VALUES (?, ?, ?, 'reelkit', 1, ?, ?, ?, ?, ?)").run(
    trabajo_id, ids.marca_id, ids.persona_id, estadoTrabajo, JSON.stringify({ dominio: { clip_id: clip_origen_id } }), resultado, f, f,
  );
  const id = nuevoId();
  crearEdicion(db, { ...ids, id, clip_origen_id, carpeta: `ediciones/${id}`, origen: o.origen ?? "estilo", trabajo_id, estilo_id: o.estilo_id ?? null, padre_id: o.padre_id ?? null });
  const estadoEdicion = o.estadoEdicion ?? ({ en_cola: "en_cola", en_curso: "en_curso", hecho: "hecha", fallido: "fallida" } as const)[estadoTrabajo];
  db.prepare("UPDATE edicion SET estado = ?, clip_id = ? WHERE id = ?").run(estadoEdicion, clipEditado, id);
  return { id, trabajo_id, clip_id: clipEditado };
}

function version(clip_id: string, publicada: false | "publicada" | "fallida" | "borrada" = false): string {
  const id = nuevoId(), f = fecha();
  db.prepare("INSERT INTO version (id, marca_id, persona_id, clip_id, formato, ruta, limpio, creado_en, actualizado_en) VALUES (?, ?, ?, ?, 'base', ?, 1, ?, ?)").run(id, ids.marca_id, ids.persona_id, clip_id, `versiones/${id}.mp4`, f, f);
  if (publicada) {
    const cuenta = nuevoId();
    db.prepare("INSERT INTO cuenta_social (id, marca_id, persona_id, red, usuario, creado_en, actualizado_en) VALUES (?, ?, ?, 'instagram', ?, ?, ?)").run(cuenta, ids.marca_id, ids.persona_id, `ana_${cuenta}`, f, f);
    db.prepare("INSERT INTO publicacion (id, marca_id, persona_id, version_id, cuenta_social_id, tipo, estado, creado_en, actualizado_en, eliminado_en) VALUES (?, ?, ?, ?, ?, 'normal', ?, ?, ?, ?)").run(
      nuevoId(), ids.marca_id, ids.persona_id, id, cuenta, publicada === "borrada" ? "publicada" : publicada, f, f, publicada === "borrada" ? f : null,
    );
  }
  return id;
}

interface ClipGaleria {
  id: string; bruto_id: string; inicio_s: number; fin_s: number; duracion_s: number; estado: string; estilo: { id: string; nombre: string } | null;
  primera_frase: string; gancho_pt: number | null; ediciones: number; edicion_id: string | null; clip_origen_id: string; poster: string; video: string;
}
interface BrutoGaleria { id: string; nombre: string; duracion_s: number | null; creado_en: string; clips: ClipGaleria[] }

async function pedirGaleria(consulta = ""): Promise<{ status: number; cuerpo: { brutos: BrutoGaleria[]; error?: { codigo: string } } }> {
  const r = await galeria.GET(peticion("GET", `/api/galeria${consulta}`, { cookie }));
  return { status: r.status, cuerpo: await r.json() };
}
const clipsDe = (b: { brutos: BrutoGaleria[] }) => b.brutos.flatMap((x) => x.clips);
const deClip = async (id: string, consulta = "") => clipsDe((await pedirGaleria(consulta)).cuerpo).find((c) => c.id === id);

describe("GET /api/galeria", () => {
  it("agrupa por bruto los clips originales con el contrato exacto; un clip editado no sale como tarjeta aparte", async () => {
    const b = bruto();
    const c = clip(b, 10, 30, 77);
    const e = estilo("Directo");
    const ed = edicion(c, { estilo_id: e, duracion: 18.4 });
    const { status, cuerpo } = await pedirGaleria();
    expect(status).toBe(200);
    expect(cuerpo.brutos).toHaveLength(1);
    expect(cuerpo.brutos[0]).toMatchObject({ id: b, nombre: "charla.mp4", duracion_s: 120 });
    expect(typeof cuerpo.brutos[0].creado_en).toBe("string");
    expect(cuerpo.brutos[0].clips).toEqual([
      {
        id: c, bruto_id: b, inicio_s: 10, fin_s: 30, duracion_s: 18.4, estado: "editado", estilo: { id: e, nombre: "Directo" },
        primera_frase: "Él dijo: «Cómo ganar dinero»", gancho_pt: 77, ediciones: 1, edicion_id: ed.id, clip_origen_id: c,
        poster: `/api/clips/${ed.clip_id}/poster`, video: `/api/clips/${ed.clip_id}/video`,
      },
    ]);
  });

  it("sin edición: poster y video del original, duración fin − inicio, sin estilo y sin_editar", async () => {
    const c = clip(bruto(), 10, 30, 0.42);
    expect(await deClip(c)).toMatchObject({ estado: "sin_editar", estilo: null, ediciones: 0, edicion_id: null, duracion_s: 20, gancho_pt: 42, poster: `/api/clips/${c}/poster`, video: `/api/clips/${c}/video` });
  });

  it("la duración editada solo si el trabajo la dio; si no, fin − inicio", async () => {
    const c = clip(bruto(), 10, 30);
    edicion(c);
    expect((await deClip(c))!.duracion_s).toBe(20);
  });

  it("estado: editando (en cola o en curso) gana a editado; versiones de un clip editado; publicado gana a todo", async () => {
    const b = bruto();
    const editando = clip(b, 0, 20);
    edicion(editando);
    edicion(editando, { estadoTrabajo: "en_curso" });
    const conVersiones = clip(b, 20, 40);
    version(edicion(conVersiones).clip_id!);
    edicion(conVersiones, { estadoTrabajo: "en_cola" });
    const publicado = clip(b, 40, 60);
    version(edicion(publicado).clip_id!, "publicada");
    const publicadoOriginal = clip(b, 60, 80);
    version(publicadoOriginal, "publicada");
    const pubBorrada = clip(b, 80, 100);
    version(edicion(pubBorrada).clip_id!, "borrada");
    const g = clipsDe((await pedirGaleria()).cuerpo);
    const estado = (id: string) => g.find((c) => c.id === id)!.estado;
    expect(estado(editando)).toBe("editando");
    expect(estado(conVersiones)).toBe("versiones");
    expect(estado(publicado)).toBe("publicado");
    expect(estado(publicadoOriginal)).toBe("publicado");
    expect(estado(pubBorrada)).toBe("versiones");
    expect(g).toHaveLength(5);
  });

  it("el estado de la edición es el REAL del trabajo: fallido o hecho cuenta aunque la edición diga en_cola", async () => {
    const b = bruto();
    const a = clip(b, 0, 20);
    edicion(a, { estadoTrabajo: "fallido", estadoEdicion: "en_cola" });
    const h = clip(b, 20, 40);
    edicion(h, { estadoTrabajo: "hecho", estadoEdicion: "en_cola" });
    const g = clipsDe((await pedirGaleria()).cuerpo);
    expect(g.find((c) => c.id === a)!.estado).toBe("sin_editar");
    expect(g.find((c) => c.id === h)).toMatchObject({ estado: "editado", ediciones: 1 });
  });

  it("una edición cortada por un cierre de la app (recuperarTrasCierre) deja de contar como editando", async () => {
    const c = clip(bruto(), 0, 20);
    edicion(c, { estadoTrabajo: "en_curso" });
    expect((await deClip(c))!.estado).toBe("editando");
    recuperarTrasCierre(db);
    expect((await deClip(c))!.estado).toBe("sin_editar");
  });

  it("varias ediciones: cuenta las hechas y poster, video, estilo y edicion_id son de la última hecha", async () => {
    const c = clip(bruto(), 0, 20);
    const e1 = estilo("Uno"), e2 = estilo("Dos");
    edicion(c, { estilo_id: e1 });
    const ultima = edicion(c, { estilo_id: e2 });
    edicion(c, { estadoTrabajo: "fallido", estilo_id: e1 });
    expect(await deClip(c)).toMatchObject({ ediciones: 2, edicion_id: ultima.id, estilo: { id: e2, nombre: "Dos" }, video: `/api/clips/${ultima.clip_id}/video` });
  });

  it("el clip de la semilla de simulación (sin puntuación ni edición) sale como un original, sin editar", async () => {
    sembrarSimulacion(db, ids);
    const c = await deClip(IDS_SIMULACION.clip_id);
    expect(c).toMatchObject({ estado: "sin_editar", gancho_pt: null, ediciones: 0, primera_frase: "" });
  });

  it("primera_frase: como mucho 90 caracteres, cortando en palabra; sin transcripción, vacía", async () => {
    const larga = Array.from({ length: 40 }, (_, i) => ({ texto: `palabra${i}`, inicio: 1 + i * 0.5, fin: 1.4 + i * 0.5 }));
    const c = clip(bruto({ palabras: larga }), 0, 30);
    const f = (await deClip(c))!.primera_frase;
    expect(f.length).toBeLessThanOrEqual(90);
    expect(f.startsWith("palabra0 palabra1")).toBe(true);
    expect(f.split(" ").every((w) => /^palabra\d+$/.test(w))).toBe(true);
    const sin = clip(bruto({ palabras: null }), 0, 10);
    expect((await deClip(sin))!.primera_frase).toBe("");
  });

  it("gancho_pt: la puntuación entre 0 y 1 se pasa a 0–100; la de 1–99 va tal cual; sin puntuación, null", async () => {
    const b = bruto();
    const a = clip(b, 0, 10, 0.876), d = clip(b, 10, 20, 64), n = clip(b, 20, 30, null);
    const g = clipsDe((await pedirGaleria()).cuerpo);
    expect([a, d, n].map((id) => g.find((c) => c.id === id)!.gancho_pt)).toEqual([88, 64, null]);
  });

  it("nombre del bruto: el guardado o, si no hay, el del archivo", async () => {
    const b = bruto({ nombre: null, ruta: "brutos/X/grabacion-del-lunes.mov" });
    clip(b, 0, 10);
    expect((await pedirGaleria()).cuerpo.brutos[0].nombre).toBe("grabacion-del-lunes.mov");
  });

  it("filtro por estado (los 5 y todos), búsqueda sin acentos ni mayúsculas, ni clips borrados ni de otra marca (sí los de un original borrado)", async () => {
    const b = bruto();
    const sin = clip(b, 10, 30);
    const editado = clip(b, 40, 60);
    edicion(editado);
    const borrado = clip(b, 70, 80);
    db.prepare("UPDATE clip SET eliminado_en = ? WHERE id = ?").run(fecha(), borrado);
    const brutoBorrado = bruto();
    // Mejoras 19-dic: borrar el vídeo original deja sus clips (y su galería).
    const deBorrado = clip(brutoBorrado, 0, 10);
    db.prepare("UPDATE bruto SET eliminado_en = ? WHERE id = ?").run(fecha(), brutoBorrado);
    const otra = nuevoId();
    db.prepare("INSERT INTO marca (id, nombre, creado_en, actualizado_en) VALUES (?, 'Otra', ?, ?)").run(otra, fecha(), fecha());
    clip(bruto({ marca_id: otra }), 0, 10, null, otra);

    const ids_ = async (q: string) => clipsDe((await pedirGaleria(q)).cuerpo).map((c) => c.id).sort();
    expect(await ids_("")).toEqual([sin, editado, deBorrado].sort());
    expect(await ids_("?estado=todos")).toEqual([sin, editado, deBorrado].sort());
    expect(await ids_("?estado=sin_editar")).toEqual([sin, deBorrado].sort());
    expect(await ids_("?estado=editado")).toEqual([editado]);
    for (const e of ["editando", "versiones", "publicado"]) expect(await ids_(`?estado=${e}`)).toEqual([]);
    expect(await ids_("?q=COMO%20GANAR")).toEqual([sin]); // «Cómo ganar» está en el tramo 10–30
    expect(await ids_("?q=fuera")).toEqual([]);
    // Un bruto sin clips que cumplan el filtro no sale.
    expect((await pedirGaleria("?estado=publicado")).cuerpo.brutos).toEqual([]);
  });

  it("orden: recientes (lo último primero), gancho (mayor primero) y cortos (menor duración primero)", async () => {
    const b = bruto();
    const a = clip(b, 0, 40, 50), d = clip(b, 40, 50, 90), e = clip(b, 50, 70, null);
    const orden = async (o: string) => clipsDe((await pedirGaleria(`?orden=${o}`)).cuerpo).map((c) => c.id);
    expect(await orden("recientes")).toEqual([e, d, a]);
    expect(await orden("gancho")).toEqual([d, a, e]);
    expect(await orden("cortos")).toEqual([d, e, a]);
  });

  it("400 si estado u orden no existen", async () => {
    expect((await pedirGaleria("?estado=raro")).status).toBe(400);
    expect((await pedirGaleria("?orden=raro")).status).toBe(400);
  });

  it("401 sin sesión", async () => {
    expect((await galeria.GET(peticion("GET", "/api/galeria"))).status).toBe(401);
  });
});

describe("GET /api/clips/:id/ediciones", () => {
  const pedir = async (id: string) => {
    const r = await edicionesClip.GET(peticion("GET", `/api/clips/${id}/ediciones`, { cookie }), params({ id }));
    return { status: r.status, cuerpo: await r.json() };
  };

  it("las ediciones del clip original con su estado real y estilo, y su chat en orden; vale también con un clip editado", async () => {
    const c = clip(bruto(), 10, 30);
    const e = estilo("Directo");
    const ed1 = edicion(c, { estilo_id: e });
    const ed2 = edicion(c, { estadoTrabajo: "fallido", estadoEdicion: "en_cola", padre_id: ed1.id, origen: "chat" });
    const m1 = nuevoId(), m2 = nuevoId();
    db.prepare("INSERT INTO chat_mensaje (id, marca_id, persona_id, clip_origen_id, edicion_base_id, rol, texto, creado_en, actualizado_en) VALUES (?, ?, ?, ?, ?, 'persona', 'Quita el silencio', ?, ?)").run(m1, ids.marca_id, ids.persona_id, c, ed1.id, fecha(), fecha());
    db.prepare(
      "INSERT INTO chat_mensaje (id, marca_id, persona_id, clip_origen_id, edicion_base_id, edicion_nueva_id, rol, texto, resultado, no_se_puede_json, creado_en, actualizado_en) VALUES (?, ?, ?, ?, ?, ?, 'claude', 'Hecho', 'cambio', ?, ?, ?)",
    ).run(m2, ids.marca_id, ids.persona_id, c, ed1.id, ed2.id, JSON.stringify([{ que: "x", por_que: "y" }]), fecha(), fecha());

    for (const pedido of [c, ed1.clip_id!]) {
      const { status, cuerpo } = await pedir(pedido);
      expect(status).toBe(200);
      expect(cuerpo.clip_origen_id).toBe(c);
      expect(cuerpo.ediciones).toEqual([
        { id: ed1.id, numero: 1, padre_id: null, origen: "estilo", pedido: null, estado: "hecha", clip_id: ed1.clip_id, estilo: { id: e, nombre: "Directo" }, trabajo_id: ed1.trabajo_id, creado_en: expect.any(String), cambios: null },
        { id: ed2.id, numero: 2, padre_id: ed1.id, origen: "chat", pedido: null, estado: "fallida", clip_id: null, estilo: null, trabajo_id: ed2.trabajo_id, creado_en: expect.any(String), cambios: null },
      ]);
      expect(cuerpo.chat).toEqual([
        { id: m1, rol: "persona", texto: "Quita el silencio", resultado: null, edicion_base_id: ed1.id, edicion_nueva_id: null, no_se_puede: [], creado_en: expect.any(String) },
        { id: m2, rol: "claude", texto: "Hecho", resultado: "cambio", edicion_base_id: ed1.id, edicion_nueva_id: ed2.id, no_se_puede: [{ que: "x", por_que: "y" }], creado_en: expect.any(String) },
      ]);
    }
  });

  it("cada edición trae `cambios` (la lista de cambios_json, o null si no hay o no se lee)", async () => {
    const c = clip(bruto(), 10, 30);
    const ed1 = edicion(c);
    const ed2 = edicion(c, { padre_id: ed1.id, origen: "cambio_directo" });
    const ed3 = edicion(c, { padre_id: ed2.id, origen: "chat" });
    const lista = [{ op: "poner", clave: "velocidad", valor: 1.15 }];
    db.prepare("UPDATE edicion SET cambios_json = ? WHERE id = ?").run(JSON.stringify(lista), ed2.id);
    db.prepare("UPDATE edicion SET cambios_json = ? WHERE id = ?").run("{roto", ed3.id);
    const { cuerpo } = await pedir(c);
    expect(cuerpo.ediciones.map((x: { cambios: unknown }) => x.cambios)).toEqual([null, lista, null]);
  });

  it("hoy = { usados, tope }: los mensajes de la persona en TODA la marca desde las 00:00 locales (no solo los de este clip)", async () => {
    const c1 = clip(bruto(), 10, 30), c2 = clip(bruto(), 40, 60);
    const e1 = edicion(c1), e2 = edicion(c2);
    const hoy = new Date().toISOString();
    const ayer = new Date(Date.now() - 2 * 86_400_000).toISOString();
    const msg = (clipId: string, base: string, rol: string, cuando: string) =>
      db.prepare("INSERT INTO chat_mensaje (id, marca_id, persona_id, clip_origen_id, edicion_base_id, rol, texto, creado_en, actualizado_en) VALUES (?, ?, ?, ?, ?, ?, 'x', ?, ?)").run(nuevoId(), ids.marca_id, ids.persona_id, clipId, base, rol, cuando, cuando);
    msg(c1, e1.id, "persona", hoy);
    msg(c1, e1.id, "claude", hoy);
    msg(c2, e2.id, "persona", hoy);
    msg(c2, e2.id, "persona", ayer);
    process.env.MCLIPS_CHAT_TOPE_DIA = "12";
    try {
      expect((await pedir(c1)).cuerpo.hoy).toEqual({ usados: 2, tope: 12 });
    } finally {
      delete process.env.MCLIPS_CHAT_TOPE_DIA;
    }
  });

  it("un clip sin ediciones: listas vacías; 404 si no existe o es de otra marca", async () => {
    const c = clip(bruto(), 0, 10);
    expect((await pedir(c)).cuerpo).toEqual({ clip_origen_id: c, ediciones: [], chat: [], hoy: { usados: 0, tope: 40 } });
    expect((await pedir("NOEXISTE")).status).toBe(404);
    const otra = nuevoId();
    db.prepare("INSERT INTO marca (id, nombre, creado_en, actualizado_en) VALUES (?, 'Otra', ?, ?)").run(otra, fecha(), fecha());
    expect((await pedir(clip(bruto({ marca_id: otra }), 0, 10, null, otra))).status).toBe(404);
  });
});
