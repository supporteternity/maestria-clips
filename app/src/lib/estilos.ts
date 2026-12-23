// Añadir un estilo (contrato, regla 26, B6 opción A, FR-020): formulario multipart → estilos/<id>/ con spec.json, muestra.mp4,
// transcripcion.json (si llega) y capturas/. Nada se guarda hasta que todo se ha comprobado; si algo falla, no queda ni fila ni carpeta.
import fs from "node:fs";
import path from "node:path";
import type Database from "better-sqlite3";
import { ErrorApiLocal } from "./api";
import { carpetaDatos } from "./base";
import { nuevoId } from "./ulid";
import { ahoraIso } from "./fechas";
import { medirDuracion, rutaEnDatos } from "./brutos";
import { capturasDeEstilo, huecosDeSpec } from "./capturas";
import { raizProyecto } from "./motores";
import { CARPETA_POR_DEFECTO, normalizarCarpeta } from "./estilos-carpetas";
import { validarCarpetaEstilo } from "./estilos-validador";
import { colaDeLaApp } from "./trabajos";
import { aplicarBranding, leerBranding } from "./branding";
import { rutaLogoDeLaMarca } from "./marca";
import type { Trabajo } from "@/contratos/tipos";

export const NOMBRE_MAXIMO = 60;
export const SPEC_MAXIMO_BYTES = 1024 * 1024;
export const MUESTRA_MAXIMA_BYTES = 200 * 1024 * 1024;
export const MUESTRA_MAXIMA_S = 15;
export const CAPTURA_MAXIMA_BYTES = 5 * 1024 * 1024;
export const CAPTURAS_MAXIMAS = 10;
const CAMPOS = new Set(["nombre", "motor", "spec", "muestra", "transcripcion", "capturas"]);
const UNICOS = ["nombre", "motor", "spec", "muestra", "transcripcion"];

export interface EstiloPublico {
  id: string;
  nombre: string;
  motor: string;
  estado: string;
  validado_en: string | null;
  creado_en: string;
}

/** Regla 41: `datos_invalidos` con el mensaje en inglés y el campo que falla. */
const invalido = (mensaje: string, mensaje_en: string, campo?: string) => new ErrorApiLocal("datos_invalidos", mensaje, 400, { mensaje_en, campo });

/** Formato de imagen por sus bytes mágicos (no por el nombre): png, jpg o webp; null si no es ninguno. */
export function formatoImagen(b: Buffer): "png" | "jpg" | "webp" | null {
  if (b.length >= 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "png";
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpg";
  if (b.length >= 12 && b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WEBP") return "webp";
  return null;
}

/** Nombre de captura que admite reelkit (solo a-z y _, ver capturas.ts), sin repetir dentro del estilo. */
export function nombreCaptura(original: string, usados: Set<string>): string {
  const base =
    path
      .parse(original)
      .name.normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z]+/g, "_")
      .replace(/^_+|_+$/g, "") || "captura";
  let nombre = base;
  for (let i = 0; usados.has(nombre); i++) nombre = `${base}_${String.fromCharCode(97 + (i % 26)).repeat(Math.floor(i / 26) + 1)}`;
  usados.add(nombre);
  return nombre;
}

/** Transcripción con el formato del motor transcribir: un objeto con `palabras` = [{ texto, inicio, fin }] y tiempos válidos. */
export function transcripcionValida(v: unknown): boolean {
  if (!v || typeof v !== "object" || Array.isArray(v)) return false;
  const palabras = (v as { palabras?: unknown }).palabras;
  if (!Array.isArray(palabras)) return false;
  return palabras.every((p) => {
    if (!p || typeof p !== "object") return false;
    const { texto, inicio, fin } = p as Record<string, unknown>;
    return typeof texto === "string" && typeof inicio === "number" && typeof fin === "number" && Number.isFinite(inicio) && Number.isFinite(fin) && inicio >= 0 && fin >= inicio;
  });
}

function leerJsonDe(b: Buffer): unknown {
  try {
    return JSON.parse(b.toString("utf8"));
  } catch {
    return undefined;
  }
}

/** Contenedor mp4 (ISO BMFF) por sus bytes: la caja «ftyp» va al principio. Equivale al formato «mov,mp4,…» que exigía la regla 26. */
function esMp4(archivo: string): boolean {
  const fd = fs.openSync(archivo, "r");
  try {
    const b = Buffer.alloc(8);
    return fs.readSync(fd, b, 0, 8, 0) === 8 && b.subarray(4, 8).toString("latin1") === "ftyp";
  } finally {
    fs.closeSync(fd);
  }
}

/** Duración de la muestra: mp4 con pista de vídeo, medida con `medirDuracion` de brutos.ts; null si no lo es. */
async function duracionMp4(archivo: string): Promise<number | null> {
  if (!esMp4(archivo)) return null;
  return medirDuracion(archivo);
}

const unArchivo = (v: FormDataEntryValue | undefined): v is File => typeof v === "object" && v !== null && typeof (v as File).arrayBuffer === "function";

/** Lee y comprueba el formulario, guarda la carpeta y la fila. Devuelve el estilo y si hay que transcribir la muestra. */
export async function crearEstilo(
  db: Database.Database,
  ids: { marca_id: string; persona_id: string },
  form: FormData,
): Promise<{ estilo: EstiloPublico; muestra: string; transcribir: boolean }> {
  // 1. Campos: ni más ni repetidos.
  const valores = new Map<string, FormDataEntryValue[]>();
  for (const [k, v] of form.entries()) {
    if (!CAMPOS.has(k)) throw invalido(`Sobra el campo «${k}». Se admiten: ${[...CAMPOS].join(", ")}.`, `The field "${k}" is not allowed. Allowed: ${[...CAMPOS].join(", ")}.`, k);
    valores.set(k, [...(valores.get(k) ?? []), v]);
  }
  for (const k of UNICOS) if ((valores.get(k)?.length ?? 0) > 1) throw invalido(`El campo «${k}» va una sola vez.`, `The field "${k}" goes only once.`, k);
  const uno = (k: string) => valores.get(k)?.[0];

  // 2. Nombre y motor.
  const nombreDado = uno("nombre");
  const nombre = typeof nombreDado === "string" ? nombreDado.trim() : "";
  if (!nombre || nombre.length > NOMBRE_MAXIMO) throw invalido(`Escribe un nombre de 1 a ${NOMBRE_MAXIMO} caracteres.`, `Type a name of 1 to ${NOMBRE_MAXIMO} characters.`, "nombre");
  const motor = uno("motor");
  if (motor !== undefined && motor !== "reelkit") throw invalido("El motor no es válido: en la v1 solo «reelkit».", "The engine is not valid: in v1 only \"reelkit\".", "motor");

  // 3. Spec: archivo JSON que es un objeto, hasta 1 MB.
  const spec = uno("spec");
  if (!unArchivo(spec)) throw invalido("Falta el spec del estilo (archivo spec.json).", "The style spec is missing (spec.json file).", "spec");
  if (spec.size > SPEC_MAXIMO_BYTES) throw invalido("El spec pasa de 1 MB.", "The spec is over 1 MB.", "spec");
  const specBytes = Buffer.from(await spec.arrayBuffer());
  const specJson = leerJsonDe(specBytes);
  if (!specJson || typeof specJson !== "object" || Array.isArray(specJson)) throw invalido("El spec tiene que ser un archivo JSON con un objeto ({ … }).", "The spec must be a JSON file with an object ({ … }).", "spec");

  // 4. Transcripción opcional.
  const tr = uno("transcripcion");
  let trBytes: Buffer | null = null;
  if (tr !== undefined) {
    if (!unArchivo(tr)) throw invalido("La transcripción tiene que ir como archivo JSON.", "The transcript must be sent as a JSON file.", "transcripcion");
    trBytes = Buffer.from(await tr.arrayBuffer());
    if (!transcripcionValida(leerJsonDe(trBytes))) throw invalido(
      "La transcripción no tiene el formato del motor transcribir (un objeto con «palabras»: texto, inicio y fin).",
      "The transcript does not have the format of the transcribe engine (an object with \"palabras\": text, start and end).",
      "transcripcion",
    );
  }

  // 5. Capturas opcionales: 0 a 10 imágenes PNG, JPEG o WebP de hasta 5 MB.
  const capturasDadas = valores.get("capturas") ?? [];
  if (capturasDadas.length > CAPTURAS_MAXIMAS) throw invalido(`Como mucho ${CAPTURAS_MAXIMAS} capturas.`, `${CAPTURAS_MAXIMAS} screenshots at most.`, "capturas");
  const usados = new Set<string>();
  const capturas: { nombre: string; bytes: Buffer }[] = [];
  for (const c of capturasDadas) {
    if (!unArchivo(c)) throw invalido("Cada captura tiene que ser un archivo de imagen.", "Each screenshot must be an image file.", "capturas");
    if (c.size > CAPTURA_MAXIMA_BYTES) throw invalido(`La captura «${c.name}» pasa de 5 MB.`, `The screenshot "${c.name}" is over 5 MB.`, "capturas");
    const bytes = Buffer.from(await c.arrayBuffer());
    const ext = formatoImagen(bytes);
    if (!ext) throw invalido(`La captura «${c.name}» no es una imagen PNG, JPEG o WebP.`, `The screenshot "${c.name}" is not a PNG, JPEG or WebP image.`, "capturas");
    capturas.push({ nombre: `${nombreCaptura(c.name, usados)}.${ext}`, bytes });
  }
  // Regla 48: cada hueco de captura del spec (el `img` de una capa `window`) necesita su captura; si no, el render falla.
  for (const hueco of huecosDeSpec(specJson)) {
    if (!usados.has(hueco)) throw invalido(
      `Este estilo necesita la captura «${hueco}»: sube una imagen llamada ${hueco}.png (o .jpg o .webp).`,
      `This style needs the screenshot "${hueco}": upload an image named ${hueco}.png (or .jpg or .webp).`,
      "capturas",
    );
  }

  // 6. Muestra: presencia y tamaño antes de leerla.
  const muestra = uno("muestra");
  if (!unArchivo(muestra)) throw invalido("Falta la muestra del estilo (un mp4 de hasta 15 s).", "The style sample is missing (an mp4 of up to 15 s).", "muestra");
  if (muestra.size > MUESTRA_MAXIMA_BYTES) throw new ErrorApiLocal("muestra_larga", "La muestra pasa de 200 MB. Usa un mp4 de hasta 15 s.", 413);

  // 7. Nombre repetido (sin distinguir mayúsculas; los borrados no cuentan). Se mira aquí y otra vez justo antes de la fila,
  // porque entre medias se espera a medir la muestra y otro estilo con el mismo nombre podría colarse.
  const clave = nombre.toLocaleLowerCase("es");
  const exigirNombreLibre = () => {
    const nombres = db.prepare("SELECT nombre FROM estilo WHERE marca_id = ? AND eliminado_en IS NULL").all(ids.marca_id) as { nombre: string }[];
    if (nombres.some((n) => n.nombre.toLocaleLowerCase("es") === clave)) throw new ErrorApiLocal("nombre_repetido", `Ya tienes un estilo llamado «${nombre}». Elige otro nombre.`, 409);
  };
  exigirNombreLibre();

  // 8. Carpeta: se escribe todo, se mide la muestra y solo entonces la fila. Cualquier fallo borra la carpeta.
  const id = nuevoId();
  const relativa = `estilos/${id}`;
  const dir = path.join(carpetaDatos(), relativa);
  try {
    fs.mkdirSync(dir, { recursive: true });
    const rutaMuestra = path.join(dir, "muestra.mp4");
    fs.writeFileSync(rutaMuestra, Buffer.from(await muestra.arrayBuffer()));
    const duracion = await duracionMp4(rutaMuestra);
    if (duracion === null) throw invalido("La muestra no se puede leer como vídeo mp4. Expórtala de nuevo como mp4.", "The sample cannot be read as an mp4 video. Export it again as mp4.", "muestra");
    if (duracion > MUESTRA_MAXIMA_S) throw new ErrorApiLocal("muestra_larga", `La muestra dura ${duracion.toFixed(1)} s: como mucho ${MUESTRA_MAXIMA_S} s.`, 413);
    fs.writeFileSync(path.join(dir, "spec.json"), specBytes);
    if (trBytes) fs.writeFileSync(path.join(dir, "transcripcion.json"), trBytes);
    if (capturas.length) {
      fs.mkdirSync(path.join(dir, "capturas"));
      for (const c of capturas) fs.writeFileSync(path.join(dir, "capturas", c.nombre), c.bytes);
    }
    exigirNombreLibre();
    const ahora = ahoraIso();
    db.prepare("INSERT INTO estilo (id, marca_id, persona_id, nombre, carpeta, motor, estado, creado_en, actualizado_en) VALUES (?, ?, ?, ?, ?, 'reelkit', 'borrador', ?, ?)").run(
      id, ids.marca_id, ids.persona_id, nombre, relativa, ahora, ahora,
    );
    const estilo = db.prepare("SELECT id, nombre, motor, estado, validado_en, creado_en FROM estilo WHERE id = ?").get(id) as EstiloPublico;
    return { estilo, muestra: rutaMuestra, transcribir: !trBytes };
  } catch (e) {
    fs.rmSync(dir, { recursive: true, force: true });
    throw e;
  }
}

/** Deshace un estilo recién creado (si encolar su transcripción falla): sin fila ni carpeta. */
export function deshacerEstilo(db: Database.Database, id: string): void {
  db.prepare("DELETE FROM estilo WHERE id = ?").run(id);
  fs.rmSync(path.join(carpetaDatos(), "estilos", id), { recursive: true, force: true });
}

/** Estilo vivo de la marca con su carpeta; null si no existe, es de otra marca o está borrado (todo da 404). */
/** Carpeta absoluta (dentro de datos) de un estilo vivo de la marca; null si no existe, está borrado o es de otra marca. */
/** La foto del gancho del reel original: el primer fotograma guardado (referencia/fotogramas/f_nn_<t>s.jpg) desde
 *  look.entrada_negro_s del spec (C5: antes es negro; si no hay ninguno, el primero), o null si el estilo no viene de un
 *  reel (p. ej. «Desde un vídeo mío»). La galería la prefiere a la foto de la prueba. */
export function fotoGanchoOriginal(carpeta: string | null): string | null {
  if (!carpeta) return null;
  const dir = path.join(carpeta, "referencia", "fotogramas");
  let negro = 0;
  try {
    const s = (JSON.parse(fs.readFileSync(path.join(carpeta, "spec.json"), "utf8")) as { look?: { entrada_negro_s?: unknown } }).look?.entrada_negro_s;
    if (typeof s === "number" && Number.isFinite(s)) negro = s;
  } catch {
    // Sin spec (o roto): el primer fotograma.
  }
  try {
    const fotos = fs.readdirSync(dir).filter((f) => /^f_[\w.]+\.jpg$/.test(f)).sort();
    const segundo = (f: string) => Number(/_([\d.]+)s\.jpg$/.exec(f)?.[1] ?? NaN);
    const primera = fotos.find((f) => segundo(f) >= negro) ?? fotos[0];
    return primera ? path.join(dir, primera) : null;
  } catch {
    return null;
  }
}

export function carpetaDeEstilo(db: Database.Database, marca_id: string, id: string): string | null {
  return rutaEnDatos(estiloVivo(db, marca_id, id)?.carpeta ?? null);
}

function estiloVivo(db: Database.Database, marca_id: string, id: string): (EstiloPublico & { carpeta: string }) | null {
  const e = db.prepare("SELECT id, nombre, motor, estado, validado_en, creado_en, carpeta FROM estilo WHERE id = ? AND marca_id = ? AND eliminado_en IS NULL").get(id, marca_id) as
    | (EstiloPublico & { carpeta: string })
    | undefined;
  return e ?? null;
}

const noEncontrado = () => new ErrorApiLocal("no_encontrado", "No existe ese estilo.", 404);

/** Borrado lógico (regla 29): pone eliminado_en y deja la carpeta. El nombre queda libre (la regla 26 no cuenta los borrados). */
export function borrarEstilo(db: Database.Database, marca_id: string, id: string): EstiloPublico {
  const e = estiloVivo(db, marca_id, id);
  if (!e) throw noEncontrado();
  const ahora = ahoraIso();
  db.prepare("UPDATE estilo SET eliminado_en = ?, actualizado_en = ? WHERE id = ? AND marca_id = ?").run(ahora, ahora, id, marca_id);
  // D9: las vistas previas del estilo son temporales (la carpeta del estilo sí se queda, regla 29).
  fs.rmSync(path.join(carpetaDatos(), "vistas-previas", id), { recursive: true, force: true });
  const { carpeta: _carpeta, ...publico } = e;
  return publico;
}

/**
 * Muestra que hay que volver a transcribir (regla 29): 404 si el estilo no está; 409 `estilo_completo` si su carpeta ya tiene
 * transcripcion.json; 409 `estilo_incompleto` si falta muestra.mp4. Devuelve la ruta absoluta de la muestra.
 */
export function muestraSinTranscribir(db: Database.Database, marca_id: string, id: string): string {
  const e = estiloVivo(db, marca_id, id);
  if (!e) throw noEncontrado();
  const carpeta = rutaEnDatos(e.carpeta);
  if (carpeta && fs.existsSync(path.join(carpeta, "transcripcion.json"))) {
    throw new ErrorApiLocal("estilo_completo", "Este estilo ya tiene su transcripción: pulsa Validar.", 409);
  }
  const muestra = carpeta ? path.join(carpeta, "muestra.mp4") : null;
  if (!muestra || !fs.existsSync(muestra)) throw new ErrorApiLocal("estilo_incompleto", "A la carpeta del estilo le falta: muestra.mp4.", 409);
  return muestra;
}

/** Regla 15: lo que necesita la carpeta de un estilo para validarlo (POST /api/estilos/:id/validar). */
export const ARCHIVOS_PARA_VALIDAR = ["spec.json", "muestra.mp4", "transcripcion.json"] as const;

/** Lo que le falta a la carpeta (absoluta, ya dentro de datos) para validar; todo si no hay carpeta. */
export function faltanParaValidar(carpeta: string | null): string[] {
  return ARCHIVOS_PARA_VALIDAR.filter((a) => !carpeta || !fs.existsSync(path.join(carpeta, a)));
}

/**
 * Encola la validación (reelkit) de un estilo con su muestra (regla 15). Diseño 2026-12-18 competencia §7.4 paso 4: la
 * prueba sale con la marca, como editar-con-estilo: el branding va en una copia temporal del spec y el logo de Mi marca
 * en las entradas; el spec.json del estilo no cambia. Lanza 404 no_encontrado y 409 estilo_incompleto.
 */
export function encolarValidacion(db: Database.Database, ids: { marca_id: string; persona_id: string }, estilo_id: string): Trabajo {
  const e = estiloVivo(db, ids.marca_id, estilo_id);
  if (!e) throw noEncontrado();
  const carpeta = rutaEnDatos(e.carpeta);
  const faltan = faltanParaValidar(carpeta);
  if (!carpeta || faltan.length) throw new ErrorApiLocal("estilo_incompleto", `A la carpeta del estilo le falta: ${faltan.join(", ")}.`, 409);
  let spec = path.join(carpeta, "spec.json");
  const branding = leerBranding(ids.marca_id);
  if (branding) {
    // Una por estilo (se pisa en cada validación), fuera de la carpeta del estilo para no publicarla con él al central.
    const copia = path.join(carpetaDatos(), "validaciones", estilo_id, "spec.json");
    fs.mkdirSync(path.dirname(copia), { recursive: true });
    fs.writeFileSync(copia, JSON.stringify(aplicarBranding(JSON.parse(fs.readFileSync(spec, "utf8")), branding)));
    spec = copia;
  }
  const logo = rutaLogoDeLaMarca(db, ids.marca_id);
  return colaDeLaApp(db).encolar({
    marca_id: ids.marca_id,
    persona_id: ids.persona_id,
    tipo: "reelkit",
    entrada: {
      entradas: { video: path.join(carpeta, "muestra.mp4"), transcripcion: path.join(carpeta, "transcripcion.json"), spec, ...capturasDeEstilo(carpeta), ...(logo ? { logo } : {}) },
      opciones: {},
      dominio: { validar_estilo_id: estilo_id },
    },
  });
}

/** `tiene_muestra` de GET /api/estilos: hay muestra.mp4 con la que volver a validar, con el mismo criterio que validar. */
export function tieneMuestra(carpetaRelativa: string | null): boolean {
  return !faltanParaValidar(rutaEnDatos(carpetaRelativa)).includes("muestra.mp4");
}

/** Regla 48: el estilo de serie que viene con la app (motores/reelkit/estilos/maestria). */
export const NOMBRE_DE_SERIE = "Maestria (de serie)";

/**
 * Estilos que vienen con la app (motores/reelkit/estilos/<slug>/spec.json): el de serie (regla 48) y, desde la fase 5 del
 * plan v2, los 5 medidos en el repo crear-videos-pro, cada uno en la carpeta del menú del plan (maqueta-v2). Edición
 * estilo 1, Motions combo y Adilet-gringo no están: faltan sus estilo.md. El de serie, en la carpeta por defecto (Viral),
 * como hasta ahora.
 */
export const ESTILOS_DE_SERIE: readonly { slug: string; nombre: string; carpeta_menu: string }[] = [
  { slug: "maestria", nombre: NOMBRE_DE_SERIE, carpeta_menu: CARPETA_POR_DEFECTO },
  { slug: "albert-explosivo", nombre: "Albert explosivo", carpeta_menu: "Viral" },
  { slug: "viral2", nombre: "Viral2", carpeta_menu: "Viral" },
  { slug: "animationviral", nombre: "Animationviral", carpeta_menu: "Viral" },
  { slug: "minecraft", nombre: "Minecraft", carpeta_menu: "Motion" },
  { slug: "edicion-claude-v2", nombre: "Edición Claude v2", carpeta_menu: "Talking head" },
];

/**
 * Ya no lo llama la app (dueño, 22-dic: una instalación nueva no trae estilos); queda para las pruebas que necesitan estilos
 * validados. Crea los estilos que vienen con la app, ya validados, que la marca nunca ha tenido (si borró uno, no vuelve; se mira por
 * nombre, sin distinguir mayúsculas). Uno sin su spec en motores/reelkit/estilos, no se crea.
 */
export function asegurarEstiloDeSerie(db: Database.Database, ids: { marca_id: string; persona_id: string }): void {
  // Sin distinguir mayúsculas, como el resto de nombres de estilo (regla 26, H40); los borrados también cuentan (no vuelve).
  const nombres = new Set((db.prepare("SELECT nombre FROM estilo WHERE marca_id = ?").all(ids.marca_id) as { nombre: string }[]).map((n) => n.nombre.toLocaleLowerCase("es")));
  for (const e of ESTILOS_DE_SERIE) {
    if (nombres.has(e.nombre.toLocaleLowerCase("es"))) continue;
    const origen = path.join(raizProyecto(), "motores", "reelkit", "estilos", e.slug, "spec.json");
    if (!fs.existsSync(origen)) continue;
    const id = nuevoId();
    const relativa = `estilos/${id}`;
    const dir = path.join(carpetaDatos(), relativa);
    fs.mkdirSync(dir, { recursive: true });
    fs.copyFileSync(origen, path.join(dir, "spec.json"));
    const ahora = ahoraIso();
    db.prepare(
      "INSERT INTO estilo (id, marca_id, persona_id, nombre, carpeta, motor, estado, validado_en, creado_en, actualizado_en, carpeta_menu) VALUES (?, ?, ?, ?, ?, 'reelkit', 'validado', ?, ?, ?, ?)",
    ).run(id, ids.marca_id, ids.persona_id, e.nombre, relativa, ahora, ahora, ahora, e.carpeta_menu);
  }
}

/**
 * Dueño, 22-dic: el zip de entrega lleva los estilos del equipo en <raíz>/estilos-incluidos/<carpeta>/ (fuera de git en
 * este repo; el público de GitHub los lleva sin foto desde el 23-dic), cada uno con su estilo.json { nombre, carpeta_menu?, cancion_original? }. Se cargan una vez por marca,
 * validados, al abrir Estilos; se mira por nombre sin distinguir mayúsculas y los borrados cuentan (uno borrado no vuelve).
 * Uno que no vale (sin estilo.json, sin nombre o con la carpeta rota) se salta y los demás se cargan.
 */
export function importarEstilosIncluidos(db: Database.Database, ids: { marca_id: string; persona_id: string }): void {
  const raiz = path.join(raizProyecto(), "estilos-incluidos");
  if (!fs.existsSync(raiz)) return;
  const nombres = new Set((db.prepare("SELECT nombre FROM estilo WHERE marca_id = ?").all(ids.marca_id) as { nombre: string }[]).map((n) => n.nombre.toLocaleLowerCase("es")));
  for (const entrada of fs.readdirSync(raiz, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    if (entrada.name.startsWith(".") || !entrada.isDirectory()) continue;
    const origen = path.join(raiz, entrada.name);
    let meta: { nombre?: unknown; carpeta_menu?: unknown; cancion_original?: unknown };
    try {
      meta = JSON.parse(fs.readFileSync(path.join(origen, "estilo.json"), "utf8"));
    } catch {
      continue;
    }
    const nombre = typeof meta?.nombre === "string" ? meta.nombre.trim() : "";
    if (!nombre || nombre.length > NOMBRE_MAXIMO || nombres.has(nombre.toLocaleLowerCase("es"))) continue;
    if (!validarCarpetaEstilo(origen, { motor: "reelkit" }).ok) continue;
    const id = nuevoId();
    const relativa = `estilos/${id}`;
    const temporal = path.join(carpetaDatos(), "estilos", `.incluyendo-${id}`);
    try {
      // Clon en APFS: instantáneo y sin ocupar el doble.
      fs.cpSync(origen, temporal, { recursive: true, mode: fs.constants.COPYFILE_FICLONE });
      fs.rmSync(path.join(temporal, "estilo.json"), { force: true });
      fs.renameSync(temporal, path.join(carpetaDatos(), relativa));
    } catch {
      fs.rmSync(temporal, { recursive: true, force: true });
      continue;
    }
    const ahora = ahoraIso();
    db.prepare(
      "INSERT INTO estilo (id, marca_id, persona_id, nombre, carpeta, motor, estado, validado_en, creado_en, actualizado_en, carpeta_menu, cancion_original) VALUES (?, ?, ?, ?, ?, 'reelkit', 'validado', ?, ?, ?, ?, ?)",
    ).run(id, ids.marca_id, ids.persona_id, nombre, relativa, ahora, ahora, ahora, normalizarCarpeta(meta.carpeta_menu) ?? CARPETA_POR_DEFECTO, typeof meta.cancion_original === "string" ? meta.cancion_original : null);
    nombres.add(nombre.toLocaleLowerCase("es"));
  }
}
