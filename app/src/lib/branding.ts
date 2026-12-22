// Branding de la marca (diseño 2026-12-13 estilo-desde-enlace §5–6): colores (accent, good, bad, ink), letra y @usuario
// en datos/marca/m_<marca_id>/branding.json (diseño 2026-12-18 marca-y-versiones §2: uno por marca, como
// carruseles/perfiles/m_<id>), sin cambios de esquema. El logo no va aquí: ya está en marca.logo_ruta.
// Al editar un clip se pone encima del spec del estilo (aplicarBranding), como ponerPalabra.
import fs from "node:fs";
import path from "node:path";
import type Database from "better-sqlite3";
import { ErrorApiLocal } from "./api";
import { carpetaDatos } from "./base";
import { ahoraIso } from "./fechas";
import { FUENTES, modoDeSpec } from "./replica";

export const COLORES_BRANDING = ["accent", "good", "bad", "ink"] as const;
export const LETRA_MAXIMA = 60;
const HEX = /^#[0-9a-fA-F]{6}$/;
/** La misma regla que el handle del carrusel (carruseles.ts). */
const HANDLE = /^@[A-Za-z0-9._]{1,30}$/;

export interface Branding {
  accent: string;
  good: string;
  bad: string;
  ink: string;
  /** Letra de la marca: una de las que trae el editor (replica.FUENTES). Va al render como spec.brand.font. */
  letra?: string | null;
  /** @usuario de la marca (opcional). Sale en el cierre del vídeo como spec.brand.handle. */
  handle?: string | null;
}

/** Antes de §2 había un solo archivo para todas: se sigue leyendo si es de esa marca, para no perder colores. */
const archivoViejo = () => path.join(carpetaDatos(), "marca", "branding.json");
const archivo = (marca_id: string) => path.join(carpetaDatos(), "marca", `m_${marca_id.toLowerCase()}`, "branding.json");

function leerArchivo(ruta: string): Record<string, unknown> | null {
  try {
    return JSON.parse(fs.readFileSync(ruta, "utf8")) as Record<string, unknown>;
  } catch {
    return null;
  }
}

/** El branding de la marca, o null si no hay, no se lee o es de otra marca. */
export function leerBranding(marca_id: string): Branding | null {
  try {
    const j = fs.existsSync(archivo(marca_id)) ? leerArchivo(archivo(marca_id)) : leerArchivo(archivoViejo());
    if (!j || j.marca_id !== marca_id) return null;
    if (!COLORES_BRANDING.every((c) => typeof j[c] === "string" && HEX.test(j[c] as string))) return null;
    return {
      accent: j.accent as string,
      good: j.good as string,
      bad: j.bad as string,
      ink: j.ink as string,
      letra: typeof j.letra === "string" && j.letra.trim() ? j.letra.trim() : null,
      handle: typeof j.handle === "string" && HANDLE.test(j.handle) ? j.handle : null,
    };
  } catch {
    return null;
  }
}

const invalido = (mensaje: string, mensaje_en: string, campo: string) => new ErrorApiLocal("datos_invalidos", mensaje, 400, { mensaje_en, campo });

/** Comprueba lo que llega en PUT /api/marca/branding. null = quitarlo. */
export function brandingValido(v: unknown): Branding | null {
  if (v === null) return null;
  if (!v || typeof v !== "object" || Array.isArray(v)) {
    throw invalido("Envía { branding: { accent, good, bad, ink, letra?, handle? } } o { branding: null } para quitarlo.", "Send { branding: { accent, good, bad, ink, letra?, handle? } } or { branding: null } to remove it.", "branding");
  }
  const o = v as Record<string, unknown>;
  const permitidos = new Set<string>([...COLORES_BRANDING, "letra", "handle"]);
  for (const k of Object.keys(o)) if (!permitidos.has(k)) throw invalido(`Sobra el campo «${k}». Se admiten: accent, good, bad, ink, letra y handle.`, `The field "${k}" is not allowed. Allowed: accent, good, bad, ink, letra and handle.`, k);
  for (const c of COLORES_BRANDING) {
    if (typeof o[c] !== "string" || !HEX.test(o[c] as string)) throw invalido(`El color «${c}» tiene que ser #rrggbb (por ejemplo #1F7AF5).`, `The colour "${c}" must be #rrggbb (for example #1F7AF5).`, c);
  }
  let letra: string | null = null;
  if (o.letra !== undefined && o.letra !== null) {
    if (typeof o.letra !== "string" || o.letra.trim().length > LETRA_MAXIMA || /[\r\n<>{};]/.test(o.letra)) {
      throw invalido(`La letra es un nombre de hasta ${LETRA_MAXIMA} caracteres, en una línea.`, `The font is a name of up to ${LETRA_MAXIMA} characters, on one line.`, "letra");
    }
    letra = o.letra.trim() || null;
    if (letra && !(FUENTES as readonly string[]).includes(letra)) {
      throw invalido(`La letra tiene que ser una de las que trae el editor: ${FUENTES.join(", ")}.`, `The font must be one of the editor's own: ${FUENTES.join(", ")}.`, "letra");
    }
  }
  let handle: string | null = null;
  if (o.handle !== undefined && o.handle !== null) {
    handle = typeof o.handle === "string" ? o.handle.trim() || null : "";
    if (handle !== null && !HANDLE.test(handle)) {
      throw invalido("El @usuario empieza por @ y lleva letras, números, punto o guion bajo (hasta 30).", "The @handle starts with @ and has letters, numbers, dot or underscore (up to 30).", "handle");
    }
  }
  return { accent: o.accent as string, good: o.good as string, bad: o.bad as string, ink: o.ink as string, letra, handle };
}

/** Guarda (o quita, con null) el branding de la marca. Devuelve lo que queda. */
export function guardarBranding(marca_id: string, b: Branding | null): Branding | null {
  if (!b) {
    fs.rmSync(archivo(marca_id), { force: true });
    // El viejo, solo si es de esta marca: si no, volvería a leerse.
    if (leerArchivo(archivoViejo())?.marca_id === marca_id) fs.rmSync(archivoViejo(), { force: true });
    return null;
  }
  fs.mkdirSync(path.dirname(archivo(marca_id)), { recursive: true });
  const temporal = `${archivo(marca_id)}.${process.pid}.tmp`;
  fs.writeFileSync(temporal, JSON.stringify({ marca_id, ...b, actualizado_en: ahoraIso() }, null, 2));
  fs.renameSync(temporal, archivo(marca_id));
  return leerBranding(marca_id);
}

/** Lo que va al render: el branding guardado, o solo el @usuario si la marca no tiene colores guardados. */
export type BrandingDelRender = Branding | { handle: string };

/** El branding para el render: el guardado y, si no lleva @usuario, el handle del carrusel (marca_carrusel.handle).
 * Sin colores guardados, solo ese handle (los colores siguen siendo los del estilo). */
export function brandingDeLaMarca(db: Database.Database, marca_id: string): BrandingDelRender | null {
  const b = leerBranding(marca_id);
  if (b?.handle) return b;
  const f = db.prepare("SELECT handle FROM marca_carrusel WHERE marca_id = ? AND eliminado_en IS NULL").get(marca_id) as { handle: string } | undefined;
  const handle = f && HANDLE.test(f.handle) ? f.handle : null;
  if (!b) return handle ? { handle } : null;
  return handle ? { ...b, handle } : b;
}

/** Pone los colores (y la letra, si es de la lista, y el @usuario) de la marca en spec.brand: mandan sobre los del estilo
 * (diseño 2026-12-14 estilo-replica). `estilo_accent` guarda el acento original del estilo (§2 de 2026-12-18); al volver a
 * aplicarlo sobre un spec ya con marca (ediciones hijas) se conserva el que ya traía. Sin branding, el spec queda igual.
 * Con spec.modo «identico» (front fácil R4) los colores y la letra del reel se quedan: solo se pone el @usuario (el logo
 * va aparte, en las entradas del render). No cambia el spec que recibe. */
export function aplicarBranding(spec: Record<string, unknown>, b: BrandingDelRender | null): Record<string, unknown> {
  if (!b) return spec;
  const antes = spec.brand && typeof spec.brand === "object" ? (spec.brand as Record<string, unknown>) : {};
  // Solo el @usuario: los colores (y la letra) del estilo se quedan.
  if (!("accent" in b) || modoDeSpec(spec) === "identico") return b.handle && HANDLE.test(b.handle) ? { ...spec, brand: { ...antes, handle: b.handle } } : spec;
  // estilo_accent va siempre (null si el estilo no tenía acento): el motor lo lee como «marca puesta» (estilo.con_marca).
  const previo = "estilo_accent" in antes ? antes.estilo_accent : antes.accent;
  const original = typeof previo === "string" && HEX.test(previo) ? previo : null;
  const font = b.letra && (FUENTES as readonly string[]).includes(b.letra) ? { font: b.letra } : {};
  const handle = b.handle && HANDLE.test(b.handle) ? { handle: b.handle } : {};
  return { ...spec, brand: { accent: b.accent, good: b.good, bad: b.bad, ink: b.ink, ...font, ...handle, estilo_accent: original } };
}
