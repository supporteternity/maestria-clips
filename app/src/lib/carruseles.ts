// Carruseles (F7, api-local.md regla 56; diseño docs/superpowers/specs/2026-12-14-carruseles-design.md).
// La app guarda en `carrusel` lo que enseña la lista (fase, slides, cta, descripción, variaciones) y en
// datos/carruseles/estado/c_<id>.json el último `estado_carrusel` del motor (ficha, avisos, imágenes…). Los archivos
// viven en el espacio del kit: datos/carruseles/perfiles/m_<marca>/{marca,fichas,virales,salida}/ (motores.md, «Motor carrusel»).
import fs from "node:fs";
import path from "node:path";
import type Database from "better-sqlite3";
import type { CarruselPublico, FaseCarrusel, FichaCarrusel, GastoCarrusel, MarcaCarrusel } from "@/contratos/tipos";
import { ErrorApiLocal, ok, type Contexto } from "./api";
import { carpetaDatos } from "./base";
import { colaDeLaApp, leerTrabajo } from "./trabajos";
import { ejecutarMotor, ErrorMotorApp, type ResultadoMotor } from "./motores";
import type { ContextoTrabajo } from "./cola";
import { leerSecreto, simulando } from "./conexiones";
import { mesDe } from "./competencia";
import { formatoLogo, rutaLogoDeLaMarca } from "./marca";
import { leerBranding } from "./branding";
import { FUENTES } from "./replica";
import { nuevoId } from "./ulid";
import { ahoraIso } from "./fechas";
import { apuntarGastoScrapeCreators } from "./integraciones";

type Ids = { marca_id: string; persona_id: string };

// ── Errores con datos de más (falta, avisos_ficha, trabajo_id) ──

/** Error de la API con campos extra dentro de `error` (regla 56: `falta`, `avisos_ficha`, `trabajo_id`). */
export class ErrorCarrusel extends ErrorApiLocal {
  constructor(codigo: string, mensaje: string, estado: number, mensaje_en: string, public extra: Record<string, unknown>) {
    super(codigo, mensaje, estado, { mensaje_en });
  }
}

/** Envuelve el manejador de una ruta (dentro de `conSesion`) para responder un ErrorCarrusel con sus campos extra. */
export function conExtras<P>(m: (req: Request, ctx: Contexto, p: P) => Promise<Response>) {
  return async (req: Request, ctx: Contexto, p: P): Promise<Response> => {
    try {
      return await m(req, ctx, p);
    } catch (e) {
      if (e instanceof ErrorCarrusel) return ok({ error: { codigo: e.codigo, mensaje: e.message, mensaje_en: e.mensaje_en, ...e.extra } }, e.estado);
      throw e;
    }
  };
}

const invalido = (mensaje: string, mensaje_en: string, campo?: string) => new ErrorApiLocal("datos_invalidos", mensaje, 400, { mensaje_en, ...(campo ? { campo } : {}) });
export const noEncontrado = () =>
  new ErrorApiLocal("no_encontrado", "No encuentro ese carrusel. Puede que se haya borrado.", 404, { mensaje_en: "I can't find that carousel. It may have been deleted." });

// ── Carpetas ──

export const carpetaCarruseles = () => path.join(carpetaDatos(), "carruseles");
export const carpetaPerfil = (marca_id: string) => path.join(carpetaCarruseles(), "perfiles", `m_${marca_id.toLowerCase()}`);
export const nombreCarrusel = (id: string) => `c_${id.toLowerCase()}`;
const archivoEstado = (id: string) => path.join(carpetaCarruseles(), "estado", `${nombreCarrusel(id)}.json`);

/** Ruta absoluta dentro de la carpeta del perfil de la marca, o null si se sale (`..`, rutas absolutas). */
function dentroDelPerfil(marca_id: string, absoluta: string): string | null {
  const base = path.resolve(carpetaPerfil(marca_id));
  const r = path.resolve(absoluta);
  return r.startsWith(base + path.sep) && fs.existsSync(r) && fs.statSync(r).isFile() ? r : null;
}

// ── Kit de marca del carrusel (marca_carrusel) ──

export const MAX_FOTOS = 2;
export const MAX_ESTILOS = 3;
export const MAXIMO_FOTO_BYTES = 15 * 1024 * 1024;
const NOMBRE_FOTO = /^(foto|estilo)_[0-9a-z]{26}\.(png|jpg|webp)$/;

interface FilaMarcaCarrusel {
  id: string;
  handle: string;
  azul: string;
  angulo: string;
  ropa: string;
  tope_imagenes_dia: number;
  fotos_json: string;
  estilos_json: string;
}

function filaMarca(db: Database.Database, marca_id: string): FilaMarcaCarrusel | undefined {
  return db.prepare("SELECT * FROM marca_carrusel WHERE marca_id = ? AND eliminado_en IS NULL").get(marca_id) as FilaMarcaCarrusel | undefined;
}

const lista = (json: string): string[] => {
  try {
    const v = JSON.parse(json);
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
};

export interface KitMarca {
  marca: MarcaCarrusel;
  completa: boolean;
  falta: string[];
}

export function leerMarcaCarrusel(db: Database.Database, marca_id: string): KitMarca {
  const f = filaMarca(db, marca_id);
  const fotos = f ? lista(f.fotos_json) : [];
  const estilos = f ? lista(f.estilos_json) : [];
  const url = (n: string) => ({ nombre: n, url: `/api/carruseles/marca/fotos/${n}` });
  const marca: MarcaCarrusel = {
    handle: f?.handle ?? "",
    azul: f?.azul ?? "#1A79FB",
    angulo: f?.angulo ?? "",
    ropa: f?.ropa ?? "",
    tope_imagenes_dia: f?.tope_imagenes_dia ?? 60,
    fotos: fotos.map(url),
    estilos: estilos.map(url),
  };
  // Lo que exige el kit al generar (ficha.py: fotos, referencia de estilo, ropa y color; el color tiene valor por defecto).
  const falta = [!marca.handle && "handle", !marca.angulo && "angulo", !marca.ropa && "ropa", !fotos.length && "fotos", !marca.estilos.length && "estilos"].filter((x): x is string => !!x);
  return { marca, completa: falta.length === 0, falta };
}

/** Crea la fila de marca_carrusel si no existe (con los valores por defecto) y devuelve su id. */
function asegurarMarca(db: Database.Database, ids: Ids): string {
  const f = filaMarca(db, ids.marca_id);
  if (f) return f.id;
  const id = nuevoId();
  const t = ahoraIso();
  db.prepare("INSERT INTO marca_carrusel (id, marca_id, persona_id, creado_en, actualizado_en) VALUES (?, ?, ?, ?, ?)").run(id, ids.marca_id, ids.persona_id, t, t);
  return id;
}

export function guardarMarcaCarrusel(db: Database.Database, ids: Ids, cuerpo: Record<string, unknown>): KitMarca {
  const cambios: Record<string, string | number> = {};
  if (cuerpo.handle !== undefined) {
    const h = typeof cuerpo.handle === "string" ? cuerpo.handle.trim() : "";
    if (h && !/^@[A-Za-z0-9._]{1,30}$/.test(h)) throw invalido("El handle empieza por @ y lleva letras, números, punto o guion bajo (hasta 30).", "The handle starts with @ and has letters, numbers, dot or underscore (up to 30).", "handle");
    cambios.handle = h;
  }
  if (cuerpo.azul !== undefined) {
    if (typeof cuerpo.azul !== "string" || !/^#[0-9A-Fa-f]{6}$/.test(cuerpo.azul)) throw invalido("El color va en formato #RRGGBB.", "The colour goes in #RRGGBB format.", "azul");
    cambios.azul = cuerpo.azul.toUpperCase();
  }
  for (const campo of ["angulo", "ropa"] as const) {
    if (cuerpo[campo] === undefined) continue;
    const v = cuerpo[campo];
    if (typeof v !== "string" || v.trim().length > 500) throw invalido(`«${campo}» es un texto de hasta 500 caracteres.`, `"${campo}" is a text of up to 500 characters.`, campo);
    cambios[campo] = v.trim();
  }
  if (cuerpo.tope_imagenes_dia !== undefined) {
    const t = cuerpo.tope_imagenes_dia;
    if (typeof t !== "number" || !Number.isInteger(t) || t < 1 || t > 500) throw invalido("El tope de imágenes al día va de 1 a 500.", "The daily image limit goes from 1 to 500.", "tope_imagenes_dia");
    cambios.tope_imagenes_dia = t;
  }
  const id = asegurarMarca(db, ids);
  const claves = Object.keys(cambios);
  if (claves.length) {
    db.prepare(`UPDATE marca_carrusel SET ${claves.map((k) => `${k} = ?`).join(", ")}, actualizado_en = ? WHERE id = ?`).run(...claves.map((k) => cambios[k]), ahoraIso(), id);
  }
  return leerMarcaCarrusel(db, ids.marca_id);
}

const carpetaFoto = (marca_id: string, tipo: "foto" | "estilo") => path.join(carpetaPerfil(marca_id), "marca", tipo === "foto" ? "fotos" : "estilo");

export function subirFotoMarca(db: Database.Database, ids: Ids, tipo: unknown, bytes: Uint8Array): KitMarca {
  if (tipo !== "foto" && tipo !== "estilo") throw invalido("«tipo» es «foto» (personaje) o «estilo» (referencia de estilo).", "\"tipo\" is \"foto\" (character) or \"estilo\" (style reference).", "tipo");
  if (bytes.length > MAXIMO_FOTO_BYTES) {
    throw new ErrorApiLocal("archivo_demasiado_grande", "La imagen pasa de 15 MB. Usa una más ligera.", 413, { mensaje_en: "The image is over 15 MB. Use a lighter one.", campo: "archivo" });
  }
  const formato = formatoLogo(bytes);
  if (!formato) throw invalido("La imagen tiene que ser JPG, PNG o WebP.", "The image must be JPG, PNG or WebP.", "archivo");
  const id = asegurarMarca(db, ids);
  const f = filaMarca(db, ids.marca_id)!;
  const columna = tipo === "foto" ? "fotos_json" : "estilos_json";
  const actuales = lista(f[columna]);
  const max = tipo === "foto" ? MAX_FOTOS : MAX_ESTILOS;
  if (actuales.length >= max) {
    throw new ErrorApiLocal("limite_fotos", tipo === "foto" ? `Ya tienes ${MAX_FOTOS} fotos del personaje. Borra una para subir otra.` : `Ya tienes ${MAX_ESTILOS} referencias de estilo. Borra una para subir otra.`, 409, {
      mensaje_en: tipo === "foto" ? `You already have ${MAX_FOTOS} character photos. Delete one to upload another.` : `You already have ${MAX_ESTILOS} style references. Delete one to upload another.`,
    });
  }
  const nombre = `${tipo}_${nuevoId().toLowerCase()}.${formato.ext}`;
  const carpeta = carpetaFoto(ids.marca_id, tipo);
  fs.mkdirSync(carpeta, { recursive: true });
  fs.writeFileSync(path.join(carpeta, nombre), bytes);
  db.prepare(`UPDATE marca_carrusel SET ${columna} = ?, actualizado_en = ? WHERE id = ?`).run(JSON.stringify([...actuales, nombre]), ahoraIso(), id);
  return leerMarcaCarrusel(db, ids.marca_id);
}

const fotoNoEncontrada = () => new ErrorApiLocal("no_encontrado", "No encuentro esa imagen del kit de marca.", 404, { mensaje_en: "I can't find that brand kit image." });

/** Ruta absoluta de una foto o referencia de estilo del kit que está en la lista; si no, 404. */
export function archivoFotoMarca(db: Database.Database, marca_id: string, nombre: string): string {
  const f = filaMarca(db, marca_id);
  const tipo = String(nombre).startsWith("foto_") ? "foto" : "estilo";
  if (!f || !NOMBRE_FOTO.test(nombre) || !lista(tipo === "foto" ? f.fotos_json : f.estilos_json).includes(nombre)) throw fotoNoEncontrada();
  const r = dentroDelPerfil(marca_id, path.join(carpetaFoto(marca_id, tipo), nombre));
  if (!r) throw fotoNoEncontrada();
  return r;
}

/** Quita la imagen de la lista y la saca de la carpeta que lee el kit (va a marca_borradas/, no se pierde). */
export function borrarFotoMarca(db: Database.Database, marca_id: string, nombre: string): KitMarca {
  const f = filaMarca(db, marca_id);
  const tipo = String(nombre).startsWith("foto_") ? "foto" : "estilo";
  const columna = tipo === "foto" ? "fotos_json" : "estilos_json";
  if (!f || !NOMBRE_FOTO.test(nombre) || !lista(f[columna]).includes(nombre)) throw fotoNoEncontrada();
  const origen = path.join(carpetaFoto(marca_id, tipo), nombre);
  if (fs.existsSync(origen)) {
    const papelera = path.join(carpetaPerfil(marca_id), "marca_borradas");
    fs.mkdirSync(papelera, { recursive: true });
    fs.renameSync(origen, path.join(papelera, nombre));
  }
  db.prepare(`UPDATE marca_carrusel SET ${columna} = ?, actualizado_en = ? WHERE id = ?`).run(JSON.stringify(lista(f[columna]).filter((n) => n !== nombre)), ahoraIso(), f.id);
  return leerMarcaCarrusel(db, marca_id);
}

export function tipoImagen(ruta: string): string {
  const e = path.extname(ruta).toLowerCase();
  return e === ".png" ? "image/png" : e === ".webp" ? "image/webp" : "image/jpeg";
}

export function responderImagen(ruta: string): Response {
  const bytes = fs.readFileSync(ruta);
  return new Response(new Uint8Array(bytes), {
    status: 200,
    headers: { "content-type": tipoImagen(ruta), "content-length": String(bytes.length), "cache-control": "no-store", "x-content-type-options": "nosniff" },
  });
}

// ── Estado del motor ──

/** `estado_carrusel` del motor (motores.md, «Motor carrusel»), más lo que anota la app. */
export interface EstadoCarrusel {
  slides: number;
  fase: Exclude<FaseCarrusel, "generando" | "fallido">;
  ficha: FichaCarrusel;
  avisos_ficha: string[];
  imagenes: { n: number; archivo: string; version: number }[];
  para_elegir: number[];
  originales: number[];
  descripcion: string | null;
  variaciones: string[];
  cerrado: boolean;
  gastadas_24h: number;
  tope: number;
  /** La última comprobación de la ficha falló (`ficha_con_fallos`): no se deja generar. */
  ficha_con_fallos?: boolean;
}

const ESTADO_VACIO: EstadoCarrusel = {
  slides: 0,
  fase: "ficha",
  ficha: { cabecera: {}, slides: [] },
  avisos_ficha: [],
  imagenes: [],
  para_elegir: [],
  originales: [],
  descripcion: null,
  variaciones: [],
  cerrado: false,
  gastadas_24h: 0,
  tope: 60,
};

export function leerEstado(id: string): EstadoCarrusel {
  try {
    return { ...ESTADO_VACIO, ...(JSON.parse(fs.readFileSync(archivoEstado(id), "utf8")) as Partial<EstadoCarrusel>) };
  } catch {
    return { ...ESTADO_VACIO };
  }
}

function guardarEstado(id: string, e: EstadoCarrusel): void {
  fs.mkdirSync(path.dirname(archivoEstado(id)), { recursive: true });
  fs.writeFileSync(archivoEstado(id), JSON.stringify(e));
}

/** Lo del motor, saneado: solo los campos y tipos del contrato. */
function estadoDelMotor(v: unknown): Partial<EstadoCarrusel> | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const numeros = (x: unknown) => (Array.isArray(x) ? x.filter((n): n is number => Number.isInteger(n) && n > 0) : []);
  const textos = (x: unknown) => (Array.isArray(x) ? x.filter((s): s is string => typeof s === "string") : []);
  const r: Partial<EstadoCarrusel> = {};
  if (Number.isInteger(o.slides)) r.slides = o.slides as number;
  if (o.fase === "ficha" || o.fase === "revision" || o.fase === "elegir" || o.fase === "cerrado") r.fase = o.fase;
  const f = o.ficha as Record<string, unknown> | undefined;
  if (f && typeof f === "object" && f.cabecera && typeof f.cabecera === "object" && Array.isArray(f.slides)) r.ficha = f as unknown as FichaCarrusel;
  if (Array.isArray(o.avisos_ficha)) r.avisos_ficha = textos(o.avisos_ficha);
  if (typeof o.ficha_ok === "boolean") r.ficha_con_fallos = !o.ficha_ok;
  if (Array.isArray(o.imagenes)) {
    r.imagenes = (o.imagenes as Record<string, unknown>[])
      .filter((i) => i && Number.isInteger(i.n) && typeof i.archivo === "string")
      .map((i) => ({ n: i.n as number, archivo: i.archivo as string, version: Number.isInteger(i.version) ? (i.version as number) : 1 }));
  }
  if (Array.isArray(o.para_elegir)) r.para_elegir = numeros(o.para_elegir);
  if (Array.isArray(o.originales)) r.originales = numeros(o.originales);
  if (o.descripcion === null || typeof o.descripcion === "string") r.descripcion = o.descripcion as string | null;
  if (Array.isArray(o.variaciones)) r.variaciones = textos(o.variaciones);
  if (typeof o.cerrado === "boolean") r.cerrado = o.cerrado;
  if (Number.isFinite(o.gastadas_24h)) r.gastadas_24h = o.gastadas_24h as number;
  if (Number.isFinite(o.tope)) r.tope = o.tope as number;
  return r;
}

/** Órdenes que, si fallan, dejan el carrusel en fase `fallido`. Las demás (corregir, elegir, cerrar…) dejan la fase que
 * diga el motor: un fallo al corregir un slide no obliga a pagar otra vez todas las imágenes (revisión del 14-dic). */
const FALLAN_EL_CARRUSEL = new Set(["bajar", "ficha_ia", "generar"]);
/** Órdenes que dejan la ficha comprobada (sin fallos) al salir bien. */
const FICHA_BUENA = new Set(["guion", "ficha_ia", "comprobar"]);

/** Guarda en la base y en el archivo de estado lo que dejó una orden (bien o mal). */
function aplicarEstado(db: Database.Database, id: string, orden: string, estado: unknown, error: { codigo: string } | null): void {
  const previo = leerEstado(id);
  const delMotor = estadoDelMotor(estado) ?? {};
  const nuevo: EstadoCarrusel = { ...previo, ...delMotor };
  // Manda lo que diga el motor (ficha_ok); si no lo dice, la orden: comprobar sale bien aunque la ficha tenga avisos.
  if (error?.codigo === "ficha_con_fallos") nuevo.ficha_con_fallos = true;
  else if (!error && FICHA_BUENA.has(orden) && delMotor.ficha_con_fallos === undefined) nuevo.ficha_con_fallos = false;
  guardarEstado(id, nuevo);
  const fase: FaseCarrusel = error && FALLAN_EL_CARRUSEL.has(orden) ? "fallido" : nuevo.fase;
  const cab = nuevo.ficha.cabecera ?? {};
  const fondo = cab.fondo === "claro" ? "claro" : "oscuro";
  const slides = nuevo.slides || nuevo.ficha.slides.length;
  const fila = db.prepare("SELECT titulo FROM carrusel WHERE id = ?").get(id) as { titulo: string } | undefined;
  const titulo = fila?.titulo || (typeof cab.titulo === "string" ? cab.titulo.slice(0, 200) : "");
  db.prepare(
    `UPDATE carrusel SET fase = ?, estado = ?, slides = ?, cta = ?, fondo = ?, titulo = ?, descripcion = ?, variaciones_json = ?, actualizado_en = ? WHERE id = ?`,
  ).run(
    fase,
    fase === "cerrado" ? "listo" : fase === "fallido" ? "fallido" : "borrador",
    slides,
    typeof cab.cta === "string" ? cab.cta : "",
    fondo,
    titulo,
    nuevo.descripcion,
    JSON.stringify(nuevo.variaciones),
    ahoraIso(),
    id,
  );
}

// ── Lectura y forma pública ──

interface FilaCarrusel {
  id: string;
  marca_id: string;
  origen: "instagram" | "guion";
  titulo: string;
  enlace_origen: string | null;
  slides: number;
  cta: string;
  fondo: "oscuro" | "claro";
  fase: FaseCarrusel;
  descripcion: string | null;
  variaciones_json: string;
  trabajo_id: string | null;
  creado_en: string;
  actualizado_en: string;
}

function publico(db: Database.Database, f: FilaCarrusel): CarruselPublico {
  const e = leerEstado(f.id);
  const base = `/api/carruseles/${f.id}`;
  const t = f.trabajo_id ? leerTrabajo(db, f.marca_id, f.trabajo_id) : null;
  const res = (t?.resultado ?? null) as { error?: unknown; codigo?: unknown } | null;
  return {
    id: f.id,
    titulo: f.titulo,
    origen: f.origen,
    enlace_origen: f.enlace_origen,
    slides: f.slides,
    cta: f.cta,
    fondo: f.fondo,
    fase: f.fase,
    ficha: e.ficha,
    avisos_ficha: e.avisos_ficha,
    imagenes: e.imagenes.map((i) => ({ n: i.n, url: `${base}/slides/${i.n}`, version: i.version })),
    para_elegir: e.para_elegir.map((k) => ({ k, url: `${base}/revisar/${k}` })),
    originales: e.originales.map((n) => ({ n, url: `${base}/original/${n}` })),
    descripcion: f.descripcion,
    variaciones: lista(f.variaciones_json),
    trabajo: t
      ? {
          id: t.id,
          estado: t.estado,
          paso: t.paso,
          error: t.estado === "fallido" && res ? { codigo: typeof res.codigo === "string" ? res.codigo : "fallo_carrusel", mensaje: String(res.error ?? "") } : null,
        }
      : null,
    creado_en: f.creado_en,
    actualizado_en: f.actualizado_en,
  };
}

/** `generando` sin un trabajo vivo (la app se cerró a medias y recuperarTrasCierre lo dio por fallido): la fase real es
 * la del último estado del motor; si no, el carrusel quedaría bloqueado para siempre. */
function conFaseReal(db: Database.Database, f: FilaCarrusel): FilaCarrusel {
  if (f.fase !== "generando" || trabajoEnCurso(db, f.marca_id, f.id)) return f;
  const fase = leerEstado(f.id).fase;
  db.prepare("UPDATE carrusel SET fase = ?, actualizado_en = ? WHERE id = ? AND fase = 'generando'").run(fase, ahoraIso(), f.id);
  return { ...f, fase };
}

function filaDe(db: Database.Database, marca_id: string, id: string): FilaCarrusel {
  const f = db.prepare("SELECT * FROM carrusel WHERE id = ? AND marca_id = ? AND eliminado_en IS NULL").get(id, marca_id) as FilaCarrusel | undefined;
  if (!f) throw noEncontrado();
  return conFaseReal(db, f);
}

export function leerCarrusel(db: Database.Database, marca_id: string, id: string): CarruselPublico {
  return publico(db, filaDe(db, marca_id, id));
}

export function listarCarruseles(db: Database.Database, marca_id: string): CarruselPublico[] {
  const filas = db.prepare("SELECT * FROM carrusel WHERE marca_id = ? AND eliminado_en IS NULL ORDER BY creado_en DESC, id DESC").all(marca_id) as FilaCarrusel[];
  return filas.map((f) => publico(db, conFaseReal(db, f)));
}

export function borrarCarrusel(db: Database.Database, marca_id: string, id: string): void {
  filaDe(db, marca_id, id);
  exigirLibre(db, marca_id, id);
  db.prepare("UPDATE carrusel SET eliminado_en = ?, actualizado_en = ? WHERE id = ?").run(ahoraIso(), ahoraIso(), id);
}

// ── Imágenes ──

function imagenNoEncontrada() {
  return new ErrorApiLocal("no_encontrado", "No encuentro esa imagen del carrusel.", 404, { mensaje_en: "I can't find that carousel image." });
}

const entero = (v: string) => (/^[1-9][0-9]{0,2}$/.test(v) ? Number(v) : null);

/** Archivo de un slide (`slides`), de una imagen para elegir (`revisar`) o de un slide del original (`original`). */
export function archivoImagen(db: Database.Database, marca_id: string, id: string, clase: "slides" | "revisar" | "original", valor: string): string {
  filaDe(db, marca_id, id);
  const n = entero(valor);
  const e = leerEstado(id);
  const perfil = carpetaPerfil(marca_id);
  let ruta: string | null = null;
  if (n !== null && clase === "slides") {
    const i = e.imagenes.find((x) => x.n === n);
    if (i) ruta = path.resolve(carpetaDatos(), i.archivo);
  } else if (n !== null && clase === "revisar" && e.para_elegir.includes(n)) {
    ruta = path.join(perfil, "salida", nombreCarrusel(id), "_revisar", `orden_${String(n).padStart(2, "0")}.png`);
  } else if (n !== null && clase === "original" && e.originales.includes(n)) {
    ruta = path.join(perfil, "virales", nombreCarrusel(id), `slide_${String(n).padStart(2, "0")}.jpg`);
  }
  const r = ruta ? dentroDelPerfil(marca_id, ruta) : null;
  if (!r) throw imagenNoEncontrada();
  return r;
}

// ── Trabajos del motor ──

/** Un paso del trabajo `carrusel`: la orden del motor y lo que añade (motores.md, «Motor carrusel»). */
export type PasoCarrusel = { orden: string } & Record<string, unknown>;

export interface EntradaCarrusel {
  carrusel_id: string;
  pasos: PasoCarrusel[];
  dominio: { carrusel_id: string };
}

/** Id del trabajo `carrusel` de ese carrusel que está en cola o en curso; null si no hay. */
export function trabajoEnCurso(db: Database.Database, marca_id: string, carrusel_id: string): string | null {
  const f = db
    .prepare(
      `SELECT id FROM trabajo WHERE estado IN ('en_cola','en_curso') AND eliminado_en IS NULL AND marca_id = ? AND tipo = 'carrusel'
         AND json_extract(entrada_json, '$.dominio.carrusel_id') = ? ORDER BY id LIMIT 1`,
    )
    .get(marca_id, carrusel_id) as { id: string } | undefined;
  return f?.id ?? null;
}

export function exigirLibre(db: Database.Database, marca_id: string, carrusel_id: string): void {
  const t = trabajoEnCurso(db, marca_id, carrusel_id);
  if (t) {
    throw new ErrorCarrusel("carrusel_ocupado", "Este carrusel ya tiene un trabajo en marcha. Espera a que termine.", 409, "This carousel already has a job running. Wait for it to finish.", { trabajo_id: t });
  }
}

/** Encola un trabajo `carrusel` con sus pasos (no debe haber otro del mismo carrusel: llamar antes a exigirLibre). */
export function encolarCarrusel(db: Database.Database, ids: Ids, carrusel_id: string, pasos: PasoCarrusel[]): string {
  exigirLibre(db, ids.marca_id, carrusel_id);
  const entrada: EntradaCarrusel = { carrusel_id, pasos, dominio: { carrusel_id } };
  const t = colaDeLaApp(db).encolar({ marca_id: ids.marca_id, persona_id: ids.persona_id, tipo: "carrusel", entrada });
  const generando = pasos.some((p) => p.orden === "generar" || p.orden === "corregir");
  db.prepare(`UPDATE carrusel SET trabajo_id = ?, ${generando ? "fase = 'generando', " : ""}actualizado_en = ? WHERE id = ?`).run(t.id, ahoraIso(), carrusel_id);
  return t.id;
}

/** Espera a que termine un trabajo (para las órdenes ligeras que la ruta espera: guion, ficha). */
export function esperarTrabajo(db: Database.Database, trabajo_id: string): Promise<void> {
  const cola = colaDeLaApp(db);
  return new Promise((resolver) => {
    const terminado = () => ["hecho", "fallido"].includes(cola.obtener(trabajo_id)?.estado ?? "fallido");
    if (terminado()) return resolver();
    const quitar = cola.escuchar(trabajo_id, () => {
      if (terminado()) {
        quitar();
        resolver();
      }
    });
  });
}

/** Opciones comunes de cada orden: el kit de marca y la ubicación por defecto de la marca. */
function opcionesComunes(db: Database.Database, marca_id: string, carrusel_id: string) {
  const { marca } = leerMarcaCarrusel(db, marca_id);
  const m = db.prepare("SELECT idioma_textos, ubicacion_defecto_id FROM marca WHERE id = ?").get(marca_id) as { idioma_textos: string; ubicacion_defecto_id: string | null } | undefined;
  const u = m?.ubicacion_defecto_id
    ? (db.prepare("SELECT ciudad, estado, pais, codigo, latitud, longitud FROM ubicacion WHERE id = ? AND eliminado_en IS NULL").get(m.ubicacion_defecto_id) as
        | { ciudad: string; estado: string | null; pais: string; codigo: string | null; latitud: number; longitud: number }
        | undefined)
    : undefined;
  return {
    carrusel_id,
    marca: {
      handle: marca.handle,
      azul: marca.azul,
      angulo: marca.angulo,
      ropa: marca.ropa,
      idioma: m?.idioma_textos ?? "neutro",
      tope_imagenes_dia: marca.tope_imagenes_dia,
      fotos: marca.fotos.map((f) => f.nombre),
      estilos: marca.estilos.map((f) => f.nombre),
    },
    ubicacion: u ? { ciudad: u.ciudad, estado: u.estado ?? "", pais: u.pais, codigo: u.codigo ?? "", lat: u.latitud, lon: u.longitud } : null,
  };
}

export const CREDITOS_BAJAR = 1; // ScrapeCreators /v1/instagram/post: 1 crédito (diseño, decisión 3)

/** Manejador del trabajo `carrusel` (lo registra colaDeLaApp): ejecuta los pasos en orden y guarda el estado de cada uno. */
export async function ejecutarTrabajoCarrusel(db: Database.Database, ctx: ContextoTrabajo, entrada: EntradaCarrusel): Promise<{ datos: Record<string, unknown> }> {
  const persona = db.prepare("SELECT persona_id FROM trabajo WHERE id = ?").get(ctx.trabajo_id) as { persona_id: string };
  const id = entrada.carrusel_id;
  let ultimo: ResultadoMotor | null = null;
  for (const [i, paso] of entrada.pasos.entries()) {
    const entorno: Record<string, string> = {};
    let deshacerGasto: (() => void) | null = null;
    if (paso.orden === "bajar") {
      const clave = leerSecreto(db, ctx.marca_id, "scrapecreators");
      if (!simulando() && !clave) {
        aplicarEstado(db, id, paso.orden, null, { codigo: "sin_clave" });
        throw new ErrorApiLocal("sin_clave", "Falta la clave de ScrapeCreators. Añádela en Ajustes → Conexiones.", 400, { mensaje_en: "The ScrapeCreators key is missing. Add it in Settings → Connections." });
      }
      if (clave) entorno.SCRAPECREATORS_API_KEY = clave;
      // Se apunta ANTES de pedir, como competencia y estilo desde un enlace: si falla a medias, el gasto queda anotado.
      deshacerGasto = apuntarGastoScrapeCreators(db, { marca_id: ctx.marca_id, persona_id: persona.persona_id }, CREDITOS_BAJAR, `carrusel bajar ${String(paso.enlace ?? "")}`, mesDe(new Date()));
    }
    const parte = 1 / entrada.pasos.length;
    try {
      ultimo = await ejecutarMotor({
        motor: "carrusel",
        trabajo_id: ctx.trabajo_id,
        marca_id: ctx.marca_id,
        entradas: {},
        opciones: { ...opcionesComunes(db, ctx.marca_id, id), ...paso },
        subcarpeta: `${i + 1}_${paso.orden}`,
        ...(Object.keys(entorno).length ? { entorno } : {}),
        alProgreso: (ev) => ctx.avisar(i * parte + ev.progreso * parte, ev.paso),
      });
    } catch (e) {
      const codigo = e instanceof ErrorMotorApp || e instanceof ErrorApiLocal ? e.codigo : "fallo_carrusel";
      const datos = e instanceof ErrorMotorApp ? e.datos : undefined;
      // bajar.py marca así el error cuando ScrapeCreators responde credits_charged: 0
      if (deshacerGasto && e instanceof ErrorMotorApp && e.detalle.includes("SIN_COBRO_SCRAPECREATORS")) deshacerGasto();
      aplicarEstado(db, id, paso.orden, datos?.estado_carrusel, { codigo });
      throw e;
    }
    const estado = ultimo.datos.estado_carrusel as { avisos_ficha?: unknown } | undefined;
    // B3: el texto que no cabe en la plantilla solo llega en `avisos`: se enseña con los de la ficha (los rehace la siguiente orden)
    const conAvisos = paso.orden === "plantilla" && ultimo.avisos.length && estado
      ? { ...estado, avisos_ficha: [...(Array.isArray(estado.avisos_ficha) ? estado.avisos_ficha : []), ...ultimo.avisos] }
      : estado;
    aplicarEstado(db, id, paso.orden, conAvisos, null);
  }
  return { datos: { carrusel_id: id, orden: ultimo?.datos.orden ?? null, codigo_kit: ultimo?.datos.codigo_kit ?? null } };
}

// ── Crear ──

function crearFila(db: Database.Database, ids: Ids, datos: { origen: "guion" | "instagram"; titulo: string; enlace_origen: string | null }): string {
  const id = nuevoId();
  const t = ahoraIso();
  db.prepare(
    "INSERT INTO carrusel (id, marca_id, persona_id, origen, nombre, titulo, enlace_origen, fase, creado_en, actualizado_en) VALUES (?, ?, ?, ?, ?, ?, ?, 'ficha', ?, ?)",
  ).run(id, ids.marca_id, ids.persona_id, datos.origen, nombreCarrusel(id), datos.titulo, datos.enlace_origen, t, t);
  return id;
}

export const GUION_MAXIMO = 20_000;

/** POST /api/carruseles { modo: "guion", imagenes?: "plantilla" }: crea el carrusel y su ficha (orden `guion`), esperando al motor. */
export async function crearDesdeGuion(db: Database.Database, ids: Ids, cuerpo: Record<string, unknown>): Promise<CarruselPublico> {
  const titulo = typeof cuerpo.titulo === "string" ? cuerpo.titulo.trim() : "";
  if (!titulo || titulo.length > 200) throw invalido("Escribe un título de 1 a 200 caracteres.", "Type a title of 1 to 200 characters.", "titulo");
  const guion = typeof cuerpo.guion === "string" ? cuerpo.guion : "";
  if (guion.length > GUION_MAXIMO) throw invalido(`El guion pasa de ${GUION_MAXIMO} caracteres.`, `The script is over ${GUION_MAXIMO} characters.`, "guion");
  if (!/^\s*SLIDE\s+\d+/im.test(guion)) {
    throw new ErrorApiLocal("guion_sin_slides", "El guion va en bloques «SLIDE 1», «SLIDE 2»… y no encuentro ninguno.", 400, {
      mensaje_en: "The script goes in blocks \"SLIDE 1\", \"SLIDE 2\"… and I can't find any.",
      campo: "guion",
    });
  }
  const bloques = guion.match(/^\s*SLIDE\s+\d+/gim)?.length ?? 0;
  if (bloques > 20) throw invalido(`El guion tiene ${bloques} bloques «SLIDE n»: el máximo es 20.`, `The script has ${bloques} "SLIDE n" blocks: the maximum is 20.`, "guion");
  const id = crearFila(db, ids, { origen: "guion", titulo, enlace_origen: null });
  const t = encolarCarrusel(db, ids, id, [{ orden: "guion", guion, titulo }]);
  await esperarTrabajo(db, t);
  try {
    exigirSinFallo(db, ids.marca_id, t);
  } catch (e) {
    // Sin ficha no hay carrusel: no se deja una fila a medias en la lista.
    db.prepare("UPDATE carrusel SET eliminado_en = ?, actualizado_en = ? WHERE id = ?").run(ahoraIso(), ahoraIso(), id);
    throw e;
  }
  // B3: «Con mi plantilla (gratis)»: los slides en local con el color, la letra y el logo de la marca, sin Codex. No se
  // espera: el detalle sigue el trabajo.
  if (cuerpo.imagenes === "plantilla") {
    const logo = rutaLogoDeLaMarca(db, ids.marca_id);
    // Solo letras de FUENTES (todas en motores/comun/letras): otra haría fallar el motor con opciones_invalidas.
    const letra = leerBranding(ids.marca_id)?.letra;
    const conLetra = letra && (FUENTES as readonly string[]).includes(letra) ? { letra } : {};
    encolarCarrusel(db, ids, id, [{ orden: "plantilla", ...(logo ? { logo } : {}), ...conLetra }]);
  }
  return leerCarrusel(db, ids.marca_id, id);
}

/** Tras una orden ligera que la ruta espera: si el trabajo falló, responde su error. */
function exigirSinFallo(db: Database.Database, marca_id: string, trabajo_id: string, salvo: string[] = []): void {
  const t = leerTrabajo(db, marca_id, trabajo_id);
  if (t?.estado !== "fallido") return;
  const r = (t.resultado ?? {}) as { error?: string; codigo?: string };
  const codigo = r.codigo ?? "fallo_carrusel";
  if (salvo.includes(codigo)) return;
  const estado = codigo === "marca_incompleta" ? 409 : codigo === "guion_sin_slides" ? 400 : 502;
  throw new ErrorApiLocal(codigo, r.error || "El motor de carruseles no pudo terminar.", estado, {
    mensaje_en: "The carousel engine could not finish. Look at Logs → Errors.",
  });
}

/** Enlace de un post de Instagram (/p/…) limpio; un reel o un enlace de otro sitio es `no_es_carrusel`. */
export function enlaceCarrusel(valor: unknown): string {
  if (typeof valor !== "string" || !valor.trim()) throw invalido("Pega el enlace del carrusel de Instagram (instagram.com/p/…).", "Paste the link of the Instagram carousel (instagram.com/p/…).", "enlace");
  let u: URL;
  try {
    u = new URL(valor.trim());
  } catch {
    throw invalido("Pega el enlace del carrusel de Instagram (instagram.com/p/…).", "Paste the link of the Instagram carousel (instagram.com/p/…).", "enlace");
  }
  const host = u.hostname.toLowerCase();
  const m = /^\/p\/([A-Za-z0-9_-]+)\/?$/.exec(u.pathname);
  if ((u.protocol !== "https:" && u.protocol !== "http:") || (host !== "instagram.com" && !host.endsWith(".instagram.com")) || !m) {
    throw new ErrorApiLocal("no_es_carrusel", "Ese enlace no es un carrusel de Instagram (instagram.com/p/…). Los reels no valen.", 400, {
      mensaje_en: "That link is not an Instagram carousel (instagram.com/p/…). Reels are not valid.",
      campo: "enlace",
    });
  }
  return `https://www.instagram.com/p/${m[1]}/`;
}

/** POST /api/carruseles { modo: "instagram", confirmar, token }: crea el carrusel y encola bajar + ficha_ia. */
export function crearDesdeInstagram(db: Database.Database, ids: Ids, enlace: string): { trabajo_id: string; carrusel_id: string } {
  const id = crearFila(db, ids, { origen: "instagram", titulo: "", enlace_origen: enlace });
  const trabajo_id = encolarCarrusel(db, ids, id, [{ orden: "bajar", enlace }, { orden: "ficha_ia" }]);
  return { trabajo_id, carrusel_id: id };
}

// ── Ficha ──

function fichaValida(v: unknown): FichaCarrusel {
  const mala = () => invalido("La ficha es { cabecera: { campo: texto }, slides: [{ campo: texto }, …] } con 1 a 20 slides.", "The card is { cabecera: { field: text }, slides: [{ field: text }, …] } with 1 to 20 slides.", "ficha");
  const textos = (o: unknown) => !!o && typeof o === "object" && !Array.isArray(o) && Object.values(o as object).every((x) => typeof x === "string" && x.length <= 5000);
  if (!v || typeof v !== "object") throw mala();
  const f = v as Record<string, unknown>;
  if (!textos(f.cabecera) || !Array.isArray(f.slides) || f.slides.length < 1 || f.slides.length > 20 || !f.slides.every(textos)) throw mala();
  return { cabecera: f.cabecera as Record<string, string>, slides: f.slides as Record<string, string>[] };
}

const cerrado = () =>
  new ErrorApiLocal("carrusel_cerrado", "Este carrusel ya está cerrado: no se puede cambiar.", 409, { mensaje_en: "This carousel is already closed: it can't be changed." });

export async function guardarFicha(db: Database.Database, ids: Ids, id: string, cuerpo: Record<string, unknown>): Promise<CarruselPublico> {
  const f = filaDe(db, ids.marca_id, id);
  const ficha = fichaValida(cuerpo.ficha);
  if (f.fase === "cerrado") throw cerrado();
  const t = encolarCarrusel(db, ids, id, [{ orden: "guardar_ficha", ficha }, { orden: "comprobar" }]);
  await esperarTrabajo(db, t);
  exigirSinFallo(db, ids.marca_id, t, ["ficha_con_fallos"]);
  return leerCarrusel(db, ids.marca_id, id);
}

// ── Lo que gasta: comprobaciones y vista previa ──

export interface VistaPreviaCarrusel {
  que_pasara: string;
  que_pasara_en: string;
  gasto: GastoCarrusel;
  token_confirmacion: string;
  caduca_en: string;
}

const sinImagenes = () =>
  new ErrorApiLocal("sin_imagenes", "Primero genera los slides del carrusel (y elige las imágenes si Codex las rehízo).", 409, {
    mensaje_en: "First generate the carousel slides (and choose the images if Codex redid them).",
  });

/** El carrusel existe, es de la marca, no tiene un trabajo en marcha y no está cerrado. */
export function carruselParaCambiar(db: Database.Database, marca_id: string, id: string): { fila: FilaCarruselPublica; estado: EstadoCarrusel } {
  const fila = filaDe(db, marca_id, id);
  exigirLibre(db, marca_id, id);
  if (fila.fase === "cerrado") throw cerrado();
  return { fila, estado: leerEstado(id) };
}
export type FilaCarruselPublica = Pick<FilaCarrusel, "id" | "titulo" | "slides" | "fase">;

function exigirMarcaCompleta(db: Database.Database, marca_id: string): void {
  const k = leerMarcaCarrusel(db, marca_id);
  if (!k.completa) {
    throw new ErrorCarrusel("marca_incompleta", "Al kit de marca del carrusel le falta algo: el handle, el ángulo, la ropa, al menos una foto del personaje o una referencia de estilo.", 409, "The carousel brand kit is missing something: the handle, the angle, the outfit, at least one character photo or a style reference.", { falta: k.falta });
  }
}

/** Todos los slides tienen imagen y no hay nada por elegir. */
const imagenesCompletas = (e: EstadoCarrusel, slides: number) => slides > 0 && e.para_elegir.length === 0 && e.imagenes.length >= slides;

const cupo = (db: Database.Database, marca_id: string, e: EstadoCarrusel) => ({ gastadas_24h: e.gastadas_24h, tope: e.tope || leerMarcaCarrusel(db, marca_id).marca.tope_imagenes_dia });

export function comprobarGenerar(db: Database.Database, marca_id: string, id: string): { slides: number; gasto: GastoCarrusel } {
  const { fila, estado } = carruselParaCambiar(db, marca_id, id);
  exigirMarcaCompleta(db, marca_id);
  if (estado.ficha_con_fallos || fila.slides < 1) {
    throw new ErrorCarrusel("ficha_con_fallos", "La ficha tiene fallos: corrígelos antes de generar.", 409, "The card has errors: fix them before generating.", { avisos_ficha: estado.avisos_ficha });
  }
  return { slides: fila.slides, gasto: { creditos_scrapecreators: 0, imagenes_codex: fila.slides, llamadas_claude: 0, cupo: cupo(db, marca_id, estado) } };
}

export interface PedidoCorregir {
  n: number;
  cambio: string;
  rediseno: boolean;
}

export function comprobarCorregir(db: Database.Database, marca_id: string, id: string, nTexto: string, cuerpo: Record<string, unknown>): { pedido: PedidoCorregir; gasto: GastoCarrusel } {
  const { fila, estado } = carruselParaCambiar(db, marca_id, id);
  if (!imagenesCompletas(estado, fila.slides)) throw sinImagenes();
  const n = entero(nTexto);
  if (n === null || n > fila.slides) throw invalido(`El slide va de 1 a ${fila.slides}.`, `The slide goes from 1 to ${fila.slides}.`, "n");
  const cambio = typeof cuerpo.cambio === "string" ? cuerpo.cambio.trim() : "";
  if (!cambio || cambio.length > 500) throw invalido("Escribe el cambio (de 1 a 500 caracteres).", "Type the change (1 to 500 characters).", "cambio");
  if (cuerpo.rediseno !== undefined && typeof cuerpo.rediseno !== "boolean") throw invalido("«rediseno» es true o false.", "\"rediseno\" is true or false.", "rediseno");
  // El motor rediseña a partir del slide original (carrusel.sh: «No existe el slide original»): sin él fallaría tras gastar la cola.
  if (cuerpo.rediseno === true && !estado.originales.includes(n)) {
    throw new ErrorApiLocal("sin_originales", "Esta lámina no tiene original (el carrusel se hizo desde un guion o la lámina es nueva): retócala sin «Rediseñar».", 409, {
      mensaje_en: "This slide has no original (the carousel was made from a script or the slide is new): touch it up without \"Redesign\".",
    });
  }
  exigirMarcaCompleta(db, marca_id);
  return { pedido: { n, cambio, rediseno: cuerpo.rediseno === true }, gasto: { creditos_scrapecreators: 0, imagenes_codex: 1, llamadas_claude: 0, cupo: cupo(db, marca_id, estado) } };
}

/** Rehacer la ficha de un carrusel de Instagram con el original ya bajado: 1 llamada a Claude y ningún crédito de
 * ScrapeCreators (si `ficha_ia` falló tras `bajar`, antes había que crearlo otra vez y pagar otro crédito). */
export function comprobarRehacerFicha(db: Database.Database, marca_id: string, id: string): GastoCarrusel {
  const { fila } = carruselParaCambiar(db, marca_id, id);
  if (!leerEstado(fila.id).originales.length) {
    throw new ErrorApiLocal("sin_originales", "Este carrusel no tiene el original de Instagram bajado: créalo otra vez desde su enlace.", 409, {
      mensaje_en: "This carousel doesn't have the Instagram original downloaded: create it again from its link.",
    });
  }
  return { creditos_scrapecreators: 0, imagenes_codex: 0, llamadas_claude: 1 };
}

export function comprobarDescripcion(db: Database.Database, marca_id: string, id: string): GastoCarrusel {
  // La descripción no toca las imágenes: se puede rehacer también con el carrusel cerrado.
  const fila = filaDe(db, marca_id, id);
  exigirLibre(db, marca_id, id);
  if (fila.slides < 1) throw new ErrorApiLocal("ficha_vacia", "El carrusel todavía no tiene ficha.", 409, { mensaje_en: "The carousel has no card yet." });
  return { creditos_scrapecreators: 0, imagenes_codex: 0, llamadas_claude: 2 };
}

export function elegirOrden(db: Database.Database, ids: Ids, id: string, cuerpo: Record<string, unknown>): string {
  const fila = filaDe(db, ids.marca_id, id);
  exigirLibre(db, ids.marca_id, id);
  if (fila.fase === "cerrado") throw cerrado();
  const e = leerEstado(id);
  if (!e.para_elegir.length) throw new ErrorApiLocal("nada_que_elegir", "No hay imágenes para elegir en este carrusel.", 409, { mensaje_en: "There are no images to choose in this carousel." });
  const orden = cuerpo.orden;
  // El kit pide exactamente un número por slide (carrusel.sh elegir).
  if (!Array.isArray(orden) || orden.length !== fila.slides || new Set(orden).size !== orden.length || !orden.every((k) => Number.isInteger(k) && e.para_elegir.includes(k as number))) {
    throw invalido(`«orden» es una lista sin repetir de ${fila.slides} imágenes para elegir (${e.para_elegir.join(", ")}), una por slide y en orden.`, `"orden" is a list without repeats of ${fila.slides} images to choose (${e.para_elegir.join(", ")}), one per slide and in order.`, "orden");
  }
  return encolarCarrusel(db, ids, id, [{ orden: "elegir", lista: orden as number[] }]);
}

/** Lo que cerrar comprueba antes de encolar; la vista previa lo repite para decir qué pasará. */
export function comprobarCerrar(db: Database.Database, marca_id: string, id: string): { slides: number; lugar: string } {
  const { fila, estado } = carruselParaCambiar(db, marca_id, id);
  if (!imagenesCompletas(estado, fila.slides)) throw sinImagenes();
  // Sin ubicación el kit escribe la de Newark en los JPG (carrusel.sh ubicacion): mejor pedirla.
  const u = opcionesComunes(db, marca_id, id).ubicacion;
  if (!u) {
    throw new ErrorApiLocal("sin_ubicacion", "Para cerrar el carrusel, pon antes la ubicación por defecto de la marca en Ajustes → Marca: va en los datos de las imágenes.", 409, {
      mensaje_en: "To close the carousel, first set the brand's default location in Settings → Brand: it goes in the images' data.",
    });
  }
  return { slides: fila.slides, lugar: [u.ciudad, u.estado, u.pais].filter(Boolean).join(", ") };
}

export function cerrarCarrusel(db: Database.Database, ids: Ids, id: string): string {
  comprobarCerrar(db, ids.marca_id, id);
  return encolarCarrusel(db, ids, id, [{ orden: "cerrar" }]);
}

export const quePasara = {
  instagram: (enlace: string) => ({
    que_pasara: `Se bajará el carrusel de Instagram ${enlace} con ScrapeCreators (1 crédito) y Claude redactará la ficha mirando sus slides.`,
    que_pasara_en: `The Instagram carousel ${enlace} will be downloaded with ScrapeCreators (1 credit) and Claude will write the card by looking at its slides.`,
  }),
  generar: (n: number) => ({
    que_pasara: `Codex hará ${n} ${n === 1 ? "imagen" : "imágenes"}, una por slide, con tu kit de marca.`,
    que_pasara_en: `Codex will make ${n} ${n === 1 ? "image" : "images"}, one per slide, with your brand kit.`,
  }),
  corregir: (n: number) => ({
    que_pasara: `Codex rehará el slide ${n} con el cambio que pides (1 imagen).`,
    que_pasara_en: `Codex will redo slide ${n} with the change you ask for (1 image).`,
  }),
  ficha_ia: () => ({
    que_pasara: "Claude volverá a redactar la ficha mirando los slides del original ya bajado, sin volver a bajarlo (1 llamada, 0 créditos).",
    que_pasara_en: "Claude will write the card again by looking at the slides of the original already downloaded, without downloading it again (1 call, 0 credits).",
  }),
  cerrar: (n: number, lugar: string) => ({
    que_pasara: `Se dejarán ${n} JPG de 1080×1350 listos para subir, sin metadatos y con la ubicación ${lugar}. El carrusel quedará cerrado y no se podrá cambiar; las copias de trabajo de Codex van a la papelera. No gasta.`,
    que_pasara_en: `${n} JPG files of 1080×1350 will be left ready to upload, without metadata and with the location ${lugar}. The carousel will be closed and can't be changed; Codex's working copies go to the trash. It costs nothing.`,
  }),
  descripcion: () => ({
    que_pasara: "Claude escribirá la descripción del carrusel con 5 hashtags y 5 variaciones (2 llamadas).",
    que_pasara_en: "Claude will write the carousel description with 5 hashtags and 5 variations (2 calls).",
  }),
};

export function exigirConfirmacion(cuerpo: Record<string, unknown>): string {
  if (cuerpo.confirmar !== true || typeof cuerpo.token_confirmacion !== "string" || !cuerpo.token_confirmacion) {
    throw new ErrorApiLocal("sin_confirmacion", "Esto gasta: pide antes la vista previa y confirma con su token.", 400, { mensaje_en: "This spends: ask for the preview first and confirm with its token." });
  }
  return cuerpo.token_confirmacion;
}

/** Al confirmar generar: la ficha no cambió de slides desde la vista previa (lo que se enseñó es lo que se gasta). */
export function exigirMismosSlides(carga: { slides?: number }, slides: number): void {
  if (carga.slides !== slides) {
    throw new ErrorApiLocal("ficha_cambiada", "La ficha cambió desde la vista previa. Pide otra vista previa para ver lo que se gastará.", 409, {
      mensaje_en: "The card changed since the preview. Ask for another preview to see what will be spent.",
    });
  }
}

/** El token es de este carrusel (y de este slide, al corregir). */
export function exigirMismoCarrusel(carga: { carrusel_id: string }, id: string): void {
  if (carga.carrusel_id !== id) throw new ErrorApiLocal("token_invalido", "El token de confirmación no es válido. Pide otra vista previa.", 400);
}

// ── ZIP ──

export function noCerrado() {
  return new ErrorApiLocal("no_cerrado", "El carrusel todavía no está cerrado. Ciérralo para descargarlo o publicarlo.", 409, {
    mensaje_en: "The carousel is not closed yet. Close it to download or publish it.",
  });
}

/** Archivos del ZIP: 1.jpg…N.jpg, descripcion.txt y variaciones.txt. Solo con la fase `cerrado`. */
export function archivosZip(db: Database.Database, marca_id: string, id: string): { titulo: string; jpgs: { nombre: string; ruta: string }[]; descripcion: string; variaciones: string[] } {
  const f = filaDe(db, marca_id, id);
  if (f.fase !== "cerrado") throw noCerrado();
  const e = leerEstado(id);
  const jpgs = [...e.imagenes].sort((a, b) => a.n - b.n).map((i) => ({ nombre: `${i.n}.jpg`, ruta: archivoImagen(db, marca_id, id, "slides", String(i.n)) }));
  return { titulo: f.titulo, jpgs, descripcion: f.descripcion ?? "", variaciones: lista(f.variaciones_json) };
}

