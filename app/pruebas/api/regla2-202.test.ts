// Regla 2 del contrato (P8 de la matriz de A1): las rutas de cambio largas no esperan al trabajo: responden 202 con un
// `trabajo_id` que existe en GET /api/trabajos/:id (con el tipo que toca), para seguir su progreso por /eventos.
// Ligera: los motores apuntan a una raíz vacía (MCLIPS_RAIZ), así cada trabajo falla al momento sin ffmpeg ni Python;
// aquí no se mira el resultado del trabajo, solo que la ruta responde 202 y que el trabajo existe y es suyo.
import { describe, it, expect, beforeAll, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { prepararApp, peticion, cookieDe, params } from "../ayuda";
import * as sesion from "@/app/api/sesion/route";
import * as brutos from "@/app/api/brutos/route";
import * as recortar from "@/app/api/brutos/[id]/recortar/route";
import * as transcripciones from "@/app/api/transcripciones/route";
import * as editar from "@/app/api/clips/[id]/editar/route";
import * as paginas from "@/app/api/clips/[id]/paginas/route";
import * as versiones from "@/app/api/clips/[id]/versiones/route";
import * as estilos from "@/app/api/estilos/route";
import * as estiloTranscribir from "@/app/api/estilos/[id]/transcribir/route";
import * as validar from "@/app/api/estilos/[id]/validar/route";
import * as afinarPrevia from "@/app/api/estilos/[id]/afinar/vista-previa/route";
import * as afinar from "@/app/api/estilos/[id]/afinar/route";
import * as enlacePrevia from "@/app/api/estilos/enlace/vista-previa/route";
import * as enlace from "@/app/api/estilos/enlace/route";
import * as estiloLocal from "@/app/api/estilos/local/route";
import * as trabajo from "@/app/api/trabajos/[id]/route";
import * as cambios from "@/app/api/ediciones/[id]/cambios/route";
import * as carGenerarPrevia from "@/app/api/carruseles/[id]/generar/vista-previa/route";
import * as carGenerar from "@/app/api/carruseles/[id]/generar/route";
import * as carCorregirPrevia from "@/app/api/carruseles/[id]/slides/[n]/corregir/vista-previa/route";
import * as carCorregir from "@/app/api/carruseles/[id]/slides/[n]/corregir/route";
import * as carElegir from "@/app/api/carruseles/[id]/elegir/route";
import * as carDescripcionPrevia from "@/app/api/carruseles/[id]/descripcion/vista-previa/route";
import * as carDescripcion from "@/app/api/carruseles/[id]/descripcion/route";
import * as carCerrar from "@/app/api/carruseles/[id]/cerrar/route";
import * as carCerrarVp from "@/app/api/carruseles/[id]/cerrar/vista-previa/route";
import * as carFichaIaPrevia from "@/app/api/carruseles/[id]/ficha-ia/vista-previa/route";
import * as carFichaIa from "@/app/api/carruseles/[id]/ficha-ia/route";
import * as ganchos from "@/app/api/ganchos/etiquetar/route";
import * as jugo from "@/app/api/jugo/route";
import * as jugoReintentar from "@/app/api/jugo/[id]/reintentar/route";
import * as contenido from "@/app/api/videos-competencia/[id]/contenido/route";
import * as compPrevia from "@/app/api/competencia/[id]/buscar/vista-previa/route";
import * as compBuscar from "@/app/api/competencia/[id]/buscar/route";
import * as clonPrevia from "@/app/api/videos-competencia/[id]/clonar/vista-previa/route";
import * as clonar from "@/app/api/videos-competencia/[id]/clonar/route";
import { guardarBranding } from "@/lib/branding";
import { guardarClave } from "@/lib/conexiones";
import { colaDeLaApp } from "@/lib/trabajos";
import { crearEdicion } from "@/lib/ediciones";
import { fijarEjecutorIA } from "@/lib/ia";
import { nuevoId } from "@/lib/ulid";
import type Database from "better-sqlite3";

let db: Database.Database;
let datos: string;
let cookie: string;
let ids: { marca_id: string; persona_id: string };
let muestra: string; // mp4 de 1 s y 64×64: lo mínimo que acepta POST /api/estilos
let raizVacia: string;
const T = "2026-12-01T00:00:00Z";

beforeAll(() => {
  const c = fs.mkdtempSync(path.join(os.tmpdir(), "mclips-r2-"));
  muestra = path.join(c, "muestra.mp4");
  execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "color=c=blue:size=64x64:rate=5", "-f", "lavfi", "-i", "sine=frequency=440", "-t", "1", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", muestra]);
  raizVacia = path.join(c, "raiz");
  fs.mkdirSync(path.join(raizVacia, "motores"), { recursive: true });
});

beforeEach(async () => {
  ({ db, datos } = prepararApp());
  process.env.MCLIPS_RAIZ = raizVacia;
  // Claude falso para la búsqueda de páginas: sin menciones, sin `claude -p` real.
  fijarEjecutorIA(async (_p, args) => {
    if (args.includes("--version")) return { codigo: 0, salida: "2.1.337 (Claude Code)" };
    if (args[0] === "auth") return { codigo: 0, salida: JSON.stringify({ loggedIn: true }) };
    return { codigo: 0, salida: JSON.stringify({ menciones: [] }) };
  });
  cookie = cookieDe(await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: "ana@ejemplo.com", contrasena: "contrasena-larga" } })));
  ids = { marca_id: (db.prepare("SELECT id FROM marca").get() as { id: string }).id, persona_id: (db.prepare("SELECT id FROM persona").get() as { id: string }).id };
});
afterEach(async () => {
  await colaDeLaApp(db).esperarVacia();
  delete process.env.MCLIPS_RAIZ;
  fijarEjecutorIA(null);
});

function escribir(rel: string, contenido: string | Buffer) {
  fs.mkdirSync(path.dirname(path.join(datos, rel)), { recursive: true });
  fs.writeFileSync(path.join(datos, rel), contenido);
}

/** Bruto con transcripción y un clip de 10–16 s con su archivo. */
function brutoYClip(): { bruto: string; clip: string } {
  const bruto = nuevoId(), clip = nuevoId();
  escribir(`brutos/${bruto}/original.mp4`, fs.readFileSync(muestra));
  escribir(`brutos/${bruto}/transcripcion.json`, JSON.stringify({ idioma: "es", palabras: [{ texto: "Hola", inicio: 10.5, fin: 11 }, { texto: "Supabase.", inicio: 11.2, fin: 12 }] }));
  db.prepare("INSERT INTO bruto (id, marca_id, persona_id, origen, ruta, transcripcion_ruta, creado_en, actualizado_en) VALUES (?, ?, ?, 'archivo', ?, ?, ?, ?)").run(
    bruto, ids.marca_id, ids.persona_id, `brutos/${bruto}/original.mp4`, `brutos/${bruto}/transcripcion.json`, T, T,
  );
  escribir(`clips/${clip}.mp4`, fs.readFileSync(muestra));
  db.prepare("INSERT INTO clip (id, marca_id, persona_id, bruto_id, inicio_s, fin_s, ruta, creado_en, actualizado_en) VALUES (?, ?, ?, ?, 10, 16, ?, ?, ?)").run(clip, ids.marca_id, ids.persona_id, bruto, `clips/${clip}.mp4`, T, T);
  return { bruto, clip };
}

/** Estilo con su carpeta: `completo` lleva transcripción (para validar/editar); si no, solo spec y muestra (para transcribir). */
function estilo(estado: "borrador" | "validado", completo = true): string {
  const id = nuevoId(), rel = `estilos/${id}`;
  escribir(`${rel}/spec.json`, JSON.stringify({ scenes: [] }));
  escribir(`${rel}/muestra.mp4`, fs.readFileSync(muestra));
  if (completo) escribir(`${rel}/transcripcion.json`, JSON.stringify({ palabras: [{ texto: "hola", inicio: 0.1, fin: 0.5 }] }));
  db.prepare("INSERT INTO estilo (id, marca_id, persona_id, nombre, carpeta, motor, estado, creado_en, actualizado_en) VALUES (?, ?, ?, ?, ?, 'reelkit', ?, ?, ?)").run(id, ids.marca_id, ids.persona_id, `E${id.slice(-6)}`, rel, estado, T, T);
  return id;
}

function multipartEstilo(): Request {
  const f = new FormData();
  f.append("nombre", "Estilo regla 2");
  f.append("spec", new File([JSON.stringify({ scenes: [] })], "spec.json", { type: "application/json" }));
  f.append("muestra", new File([new Uint8Array(fs.readFileSync(muestra))], "muestra.mp4", { type: "video/mp4" }));
  return new Request("http://127.0.0.1:3000/api/estilos", { method: "POST", headers: { cookie }, body: f });
}

/** Cada ruta larga del contrato: cómo pedirla y qué tipo de trabajo debe dejar. */
const RUTAS: { ruta: string; tipo: string; pedir: () => Promise<Response> }[] = [
  { ruta: "POST /api/brutos { url }", tipo: "descargar", pedir: () => brutos.POST(peticion("POST", "/api/brutos", { cookie, cuerpo: { url: "http://127.0.0.1:9/reel/REGLA2/" } })) },
  { ruta: "POST /api/transcripciones", tipo: "transcribir", pedir: async () => transcripciones.POST(peticion("POST", "/api/transcripciones", { cookie, cuerpo: { video: brutoYClip().bruto } })) },
  {
    ruta: "POST /api/brutos/:id/recortar",
    tipo: "recortar",
    pedir: async () => {
      const { bruto } = brutoYClip();
      return recortar.POST(peticion("POST", `/api/brutos/${bruto}/recortar`, { cookie, cuerpo: { max_clips: 1 } }), params({ id: bruto }));
    },
  },
  {
    ruta: "POST /api/clips/:id/versiones",
    tipo: "versiones",
    pedir: async () => {
      const { clip } = brutoYClip();
      return versiones.POST(peticion("POST", `/api/clips/${clip}/versiones`, { cookie, cuerpo: { titulo: "Regla dos" } }), params({ id: clip }));
    },
  },
  {
    ruta: "POST /api/clips/:id/editar",
    tipo: "reelkit",
    pedir: async () => {
      const { clip } = brutoYClip();
      return editar.POST(peticion("POST", `/api/clips/${clip}/editar`, { cookie, cuerpo: { estilo_id: estilo("validado") } }), params({ id: clip }));
    },
  },
  {
    ruta: "POST /api/clips/:id/paginas",
    tipo: "paginas",
    pedir: async () => {
      const { clip } = brutoYClip();
      return paginas.POST(peticion("POST", `/api/clips/${clip}/paginas`, { cookie }), params({ id: clip }));
    },
  },
  { ruta: "POST /api/estilos (sin transcripción)", tipo: "transcribir", pedir: () => estilos.POST(multipartEstilo()) },
  {
    ruta: "POST /api/estilos/:id/transcribir",
    tipo: "transcribir",
    pedir: async () => {
      const id = estilo("borrador", false);
      return estiloTranscribir.POST(peticion("POST", `/api/estilos/${id}/transcribir`, { cookie }), params({ id }));
    },
  },
  {
    // Estilo desde un enlace (regla 52): primero la vista previa (no gasta) y luego la confirmación con su token.
    ruta: "POST /api/estilos/enlace",
    tipo: "estilo_enlace",
    pedir: async () => {
      const v = await (await enlacePrevia.POST(peticion("POST", "/api/estilos/enlace/vista-previa", { cookie, cuerpo: { url: "https://www.instagram.com/reel/ABC/", nombre: "Copiado" } }))).json();
      return enlace.POST(peticion("POST", "/api/estilos/enlace", { cookie, cuerpo: { confirmar: true, token_confirmacion: v.token_confirmacion } }));
    },
  },
  {
    // B2 · CLIP-17 «Desde un vídeo mío»: sin créditos, sin vista previa; el mismo trabajo `estilo_enlace` con bruto_id.
    ruta: "POST /api/estilos/local",
    tipo: "estilo_enlace",
    pedir: () => estiloLocal.POST(peticion("POST", "/api/estilos/local", { cookie, cuerpo: { bruto_id: brutoYClip().bruto, nombre: "Mío" } })),
  },
  {
    // Fase 7 · R8 «Afinar»: vista previa (no llama a Claude) y confirmación con su token; el trabajo es el que espera a Claude.
    ruta: "POST /api/estilos/:id/afinar",
    tipo: "estilo_afinar",
    pedir: async () => {
      const id = estilo("validado");
      const parecido = { nota: 50, por_aspecto: { ritmo: 40, subtitulos: 90, color: 90, sonidos: null, zooms: 90 }, afinable: ["ritmo"], cuenta_color: true, medidas: {}, desde: "video", calculado_en: T };
      escribir(`estilos/${id}/analisis.json`, JSON.stringify({ version: 1, parecido }));
      const v = await (await afinarPrevia.POST(peticion("POST", `/api/estilos/${id}/afinar/vista-previa`, { cookie }), params({ id }))).json();
      return afinar.POST(peticion("POST", `/api/estilos/${id}/afinar`, { cookie, cuerpo: { confirmar: true, token_confirmacion: v.token_confirmacion } }), params({ id }));
    },
  },
  {
    ruta: "POST /api/estilos/:id/validar",
    tipo: "reelkit",
    pedir: async () => {
      const id = estilo("borrador");
      return validar.POST(peticion("POST", `/api/estilos/${id}/validar`, { cookie }), params({ id }));
    },
  },
  {
    // Versiones v2 F6: un cambio directo sobre una edición hecha (con su montaje) deja otro render de reelkit.
    ruta: "POST /api/ediciones/:id/cambios",
    tipo: "reelkit",
    pedir: async () => {
      const id = edicionHecha();
      return cambios.POST(peticion("POST", `/api/ediciones/${id}/cambios`, { cookie, cuerpo: { cambios: [{ op: "poner", clave: "cta.keyword", valor: "DOS" }] } }), params({ id }));
    },
  },
  // «Sacar todo el jugo» (tanda 3 §16): vista previa del gasto, confirmar con su token → 202 con el trabajo «jugo».
  {
    ruta: "POST /api/jugo",
    tipo: "jugo",
    pedir: async () => {
      const { clip } = brutoYClip();
      const v = await (await jugo.POST(peticion("POST", "/api/jugo", { cookie, cuerpo: { clip_id: clip, partes: ["guiones"] } }))).json();
      return jugo.POST(peticion("POST", "/api/jugo", { cookie, cuerpo: { clip_id: clip, partes: ["guiones"], confirmar: true, token_confirmacion: v.token_confirmacion } }));
    },
  },
  {
    ruta: "POST /api/jugo/:id/reintentar",
    tipo: "jugo",
    pedir: async () => {
      const { bruto } = brutoYClip();
      const id = nuevoId();
      db.prepare("INSERT INTO jugo (id, marca_id, persona_id, bruto_id, partes_json, estado, creado_en, actualizado_en) VALUES (?, ?, ?, ?, ?, 'con_fallos', ?, ?)").run(
        id, ids.marca_id, ids.persona_id, bruto, JSON.stringify({ textos: { estado: "no_pedida", motivo: null }, guiones: { estado: "fallida", motivo: "x" }, carrusel: { estado: "no_pedida", motivo: null } }), T, T,
      );
      return jugoReintentar.POST(peticion("POST", `/api/jugo/${id}/reintentar`, { cookie, cuerpo: { parte: "guiones" } }), params({ id }));
    },
  },
  // Carruseles (regla 56): las órdenes del motor `carrusel` que gastan o tardan responden 202 con su trabajo.
  {
    ruta: "POST /api/carruseles/:id/generar",
    tipo: "carrusel",
    pedir: async () => {
      const id = carrusel({ imagenes: 0 });
      const v = await (await carGenerarPrevia.POST(peticion("POST", "/x", { cookie }), params({ id }))).json();
      return carGenerar.POST(peticion("POST", "/x", { cookie, cuerpo: { confirmar: true, token_confirmacion: v.token_confirmacion } }), params({ id }));
    },
  },
  {
    ruta: "POST /api/carruseles/:id/slides/:n/corregir",
    tipo: "carrusel",
    pedir: async () => {
      const id = carrusel({ imagenes: 2 });
      const v = await (await carCorregirPrevia.POST(peticion("POST", "/x", { cookie, cuerpo: { cambio: "Más grande" } }), params({ id, n: "1" }))).json();
      return carCorregir.POST(peticion("POST", "/x", { cookie, cuerpo: { confirmar: true, token_confirmacion: v.token_confirmacion } }), params({ id, n: "1" }));
    },
  },
  {
    ruta: "POST /api/carruseles/:id/elegir",
    tipo: "carrusel",
    pedir: async () => {
      const id = carrusel({ imagenes: 0, para_elegir: [1, 2] });
      return carElegir.POST(peticion("POST", "/x", { cookie, cuerpo: { orden: [2, 1] } }), params({ id }));
    },
  },
  {
    ruta: "POST /api/carruseles/:id/descripcion",
    tipo: "carrusel",
    pedir: async () => {
      const id = carrusel({ imagenes: 2 });
      const v = await (await carDescripcionPrevia.POST(peticion("POST", "/x", { cookie, cuerpo: {} }), params({ id }))).json();
      return carDescripcion.POST(peticion("POST", "/x", { cookie, cuerpo: { confirmar: true, token_confirmacion: v.token_confirmacion } }), params({ id }));
    },
  },
  {
    ruta: "POST /api/carruseles/:id/ficha-ia",
    tipo: "carrusel",
    pedir: async () => {
      const id = carrusel({ imagenes: 0, originales: [1, 2] });
      const v = await (await carFichaIaPrevia.POST(peticion("POST", "/x", { cookie, cuerpo: {} }), params({ id }))).json();
      return carFichaIa.POST(peticion("POST", "/x", { cookie, cuerpo: { confirmar: true, token_confirmacion: v.token_confirmacion } }), params({ id }));
    },
  },
  {
    // Etiquetas de gancho (diseño 2026-12-14-etiquetas-gancho): un vídeo de la competencia transcrito y sin etiqueta.
    ruta: "POST /api/ganchos/etiquetar",
    tipo: "ganchos",
    pedir: async () => {
      const cuenta = nuevoId();
      db.prepare("INSERT INTO cuenta_competencia (id, marca_id, persona_id, red, usuario, creado_en, actualizado_en) VALUES (?, ?, ?, 'instagram', 'rival', ?, ?)").run(cuenta, ids.marca_id, ids.persona_id, T, T);
      db.prepare("INSERT INTO video_competencia (id, marca_id, persona_id, cuenta_competencia_id, url, transcripcion, creado_en, actualizado_en) VALUES (?, ?, ?, ?, 'https://instagram.com/reel/x', '¿Sabías esto?', ?, ?)").run(nuevoId(), ids.marca_id, ids.persona_id, cuenta, T, T);
      return ganchos.POST(peticion("POST", "/api/ganchos/etiquetar", { cookie }));
    },
  },
  {
    ruta: "POST /api/carruseles/:id/cerrar { confirmar, token_confirmacion }",
    tipo: "carrusel",
    pedir: async () => {
      const id = carrusel({ imagenes: 2 });
      const v = await (await carCerrarVp.POST(peticion("POST", "/x", { cookie }), params({ id }))).json();
      return carCerrar.POST(peticion("POST", "/x", { cookie, cuerpo: { confirmar: true, token_confirmacion: v.token_confirmacion } }), params({ id }));
    },
  },
  {
    ruta: "POST /api/videos-competencia/:id/contenido { accion: guion }",
    tipo: "competencia_guion",
    pedir: async () => {
      const cuenta = nuevoId(), video = nuevoId();
      db.prepare("INSERT INTO cuenta_competencia (id, marca_id, persona_id, red, usuario, creado_en, actualizado_en) VALUES (?, ?, ?, 'instagram', 'rival', ?, ?)").run(cuenta, ids.marca_id, ids.persona_id, T, T);
      db.prepare("INSERT INTO video_competencia (id, marca_id, persona_id, cuenta_competencia_id, url, transcripcion, creado_en, actualizado_en) VALUES (?, ?, ?, ?, 'https://instagram.com/reel/y', '¿Sabías esto?', ?, ?)").run(video, ids.marca_id, ids.persona_id, cuenta, T, T);
      return contenido.POST(peticion("POST", "/x", { cookie, cuerpo: { accion: "guion" } }), params({ id: video }));
    },
  },
  {
    ruta: "POST /api/competencia/:id/buscar { confirmar, token_confirmacion }",
    tipo: "competencia_buscar",
    pedir: async () => {
      const cuenta = nuevoId();
      db.prepare("INSERT INTO cuenta_competencia (id, marca_id, persona_id, red, usuario, creado_en, actualizado_en) VALUES (?, ?, ?, 'instagram', 'rival', ?, ?)").run(cuenta, ids.marca_id, ids.persona_id, T, T);
      guardarClave(db, ids, "scrapecreators", "sc_clave_de_prueba_regla2_1234");
      const v = await (await compPrevia.POST(peticion("POST", "/x", { cookie }), params({ id: cuenta }))).json();
      return compBuscar.POST(peticion("POST", "/x", { cookie, cuerpo: { confirmar: true, token_confirmacion: v.token_confirmacion } }), params({ id: cuenta }));
    },
  },
  {
    ruta: "POST /api/videos-competencia/:id/clonar { confirmar, token_confirmacion }",
    tipo: "estilo_enlace",
    pedir: async () => {
      const cuenta = nuevoId(), video = nuevoId();
      db.prepare("INSERT INTO cuenta_competencia (id, marca_id, persona_id, red, usuario, creado_en, actualizado_en) VALUES (?, ?, ?, 'instagram', 'rival', ?, ?)").run(cuenta, ids.marca_id, ids.persona_id, T, T);
      db.prepare("INSERT INTO video_competencia (id, marca_id, persona_id, cuenta_competencia_id, url, creado_en, actualizado_en) VALUES (?, ?, ?, ?, 'https://www.instagram.com/reel/z/', ?, ?)").run(video, ids.marca_id, ids.persona_id, cuenta, T, T);
      guardarClave(db, ids, "scrapecreators", "sc_clave_de_prueba_regla2_1234");
      guardarBranding(ids.marca_id, { accent: "#FF0066", good: "#00AA55", bad: "#CC0000", ink: "#101010" });
      const v = await (await clonPrevia.POST(peticion("POST", "/x", { cookie }), params({ id: video }))).json();
      return clonar.POST(peticion("POST", "/x", { cookie, cuerpo: { confirmar: true, token_confirmacion: v.token_confirmacion } }), params({ id: video }));
    },
  },
];

/** Carrusel de 2 slides con el kit de marca completo y el estado del motor escrito a mano (lib/carruseles.ts lo lee de ahí). */
function carrusel(o: { imagenes: number; para_elegir?: number[]; originales?: number[] }): string {
  const id = nuevoId();
  if (!db.prepare("SELECT 1 FROM marca_carrusel WHERE marca_id = ?").get(ids.marca_id)) {
    db.prepare("INSERT INTO marca_carrusel (id, marca_id, persona_id, handle, angulo, ropa, fotos_json, estilos_json, creado_en, actualizado_en) VALUES (?, ?, ?, '@ana', 'Ventas', 'camisa azul', '[\"foto_a.png\"]', '[\"estilo_a.png\"]', ?, ?)").run(nuevoId(), ids.marca_id, ids.persona_id, T, T);
    // cerrar pide la ubicación por defecto de la marca (va en los datos de los JPG)
    const u = nuevoId();
    db.prepare("INSERT INTO ubicacion (id, marca_id, ciudad, pais, latitud, longitud, creado_en, actualizado_en) VALUES (?, ?, 'Mazatlán', 'México', 23.2, -106.4, ?, ?)").run(u, ids.marca_id, T, T);
    db.prepare("UPDATE marca SET ubicacion_defecto_id = ? WHERE id = ?").run(u, ids.marca_id);
  }
  db.prepare("INSERT INTO carrusel (id, marca_id, persona_id, origen, nombre, titulo, slides, fase, creado_en, actualizado_en) VALUES (?, ?, ?, 'guion', ?, 'C', 2, ?, ?, ?)").run(
    id, ids.marca_id, ids.persona_id, `c_${id.toLowerCase()}`, o.imagenes ? "revision" : o.para_elegir ? "elegir" : "ficha", T, T,
  );
  const imagenes = Array.from({ length: o.imagenes }, (_x, i) => ({ n: i + 1, archivo: `carruseles/perfiles/x/${i + 1}.png`, version: 1 }));
  escribir(`carruseles/estado/c_${id.toLowerCase()}.json`, JSON.stringify({ slides: 2, ficha: { cabecera: { titulo: "C" }, slides: [{}, {}] }, imagenes, para_elegir: o.para_elegir ?? [], originales: o.originales ?? [] }));
  return id;
}

/** Edición 1 hecha a mano (como la dejan editar + pipeline), con spec.json válido y el segments.json de su trabajo. */
function edicionHecha(): string {
  const { clip } = brutoYClip();
  const trabajo_id = nuevoId(), id = nuevoId();
  const spec = JSON.parse(fs.readFileSync(path.resolve(__dirname, "../../../motores/reelkit/estilos/maestria/spec.json"), "utf8"));
  spec.cta.keyword = "UNO";
  escribir(`ediciones/${id}/spec.json`, JSON.stringify(spec));
  escribir(`ediciones/${id}/transcripcion.json`, JSON.stringify({ palabras: [{ texto: "Hola", inicio: 0.5, fin: 1 }] }));
  escribir(`trabajos/${trabajo_id}/salida/proyecto/segments.json`, JSON.stringify({ speed: 1, segments: [[0, 5]] }));
  db.prepare("INSERT INTO trabajo (id, marca_id, persona_id, tipo, pesado, estado, entrada_json, creado_en, actualizado_en) VALUES (?, ?, ?, 'reelkit', 1, 'hecho', ?, ?, ?)").run(
    trabajo_id, ids.marca_id, ids.persona_id, JSON.stringify({ dominio: { clip_id: clip } }), T, T,
  );
  crearEdicion(db, { ...ids, id, clip_origen_id: clip, carpeta: `ediciones/${id}`, origen: "estilo", trabajo_id, estado: "hecha" });
  return id;
}

describe("regla 2: las rutas largas responden 202 con un trabajo_id que existe en /api/trabajos/:id", () => {
  it.each(RUTAS)("$ruta → 202 y trabajo «$tipo»", async ({ pedir, tipo }) => {
    const r = await pedir();
    expect(r.status, await r.clone().text()).toBe(202);
    const cuerpo = await r.json();
    expect(cuerpo.trabajo_id).toMatch(/^[0-9A-Z]{26}$/);
    const t = await trabajo.GET(peticion("GET", `/api/trabajos/${cuerpo.trabajo_id}`, { cookie }), params({ id: cuerpo.trabajo_id }));
    expect(t.status).toBe(200);
    const j = await t.json();
    expect(j).toMatchObject({ id: cuerpo.trabajo_id, tipo, marca_id: ids.marca_id });
    expect(["pendiente", "en_curso", "hecho", "fallido"]).toContain(j.estado);
  });

  it("la lista cubre todas las rutas de la API que devuelven trabajo_id (una ruta larga nueva tiene que entrar aquí)", () => {
    const API = path.resolve(__dirname, "../../src/app/api");
    const conTrabajo: string[] = [];
    const recorrer = (d: string) => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, e.name);
        if (e.isDirectory()) recorrer(p);
        else if (e.name === "route.ts" && /trabajo_id/.test(fs.readFileSync(p, "utf8"))) conTrabajo.push(path.relative(API, path.dirname(p)));
      }
    };
    recorrer(API);
    // ediciones/[id]/chat responde 200 a propósito (diseño 2026-12-13 §9): espera a Claude y devuelve su respuesta; el render
    // que encola (trabajo_id) se sigue igual. Su 200 con trabajo_id se prueba en ediciones-chat.test.ts.
    const cubiertas = ["brutos", "transcripciones", "brutos/[id]/recortar", "clips/[id]/versiones", "clips/[id]/editar", "clips/[id]/paginas", "estilos", "estilos/[id]/transcribir", "estilos/[id]/reanalizar", "estilos/[id]/validar", "estilos/[id]/afinar", "estilos/enlace", "estilos/local", "ediciones/[id]/cambios", "ediciones/[id]/chat",
      "carruseles/[id]/generar", "carruseles/[id]/slides/[n]/corregir", "carruseles/[id]/elegir", "carruseles/[id]/descripcion", "carruseles/[id]/cerrar", "carruseles/[id]/ficha-ia", "ganchos/etiquetar", "jugo",
      "videos-competencia/[id]/contenido", "competencia/[id]/buscar", "videos-competencia/[id]/clonar"];
    expect(conTrabajo.sort()).toEqual(cubiertas.sort());
  });
});
