// Galería de Versiones v2 (diseño docs/superpowers/specs/2026-12-13-versiones-chat-design.md §1 y §9): los clips ORIGINALES
// (los recortados) agrupados por bruto. Un clip editado no sale como tarjeta aparte: su clip original enseña el estado, el
// estilo y el número de ediciones, y su póster y su vídeo son los de la última edición hecha (o los del original).
// Solo lectura.
//
// Decisiones (no fijadas en el diseño):
// - «versiones» cuenta las versiones vivas de los clips EDITADOS del original (el flujo v2: editar → versiones). Las
//   versiones hechas sobre el clip sin editar (flujo antiguo, semilla de simulación) no lo cambian; sí cuentan para
//   «publicado».
// - «publicado» = alguna versión del original o de sus clips editados está en una publicación «publicada» no borrada
//   (lo mismo que GET /api/clips); una pendiente o fallida no cuenta.
// - Solo cuentan como hechas las ediciones cuyo clip editado sigue vivo (si se borró, no hay nada que enseñar).
// - gancho_pt: la puntuación de «recortar» va de 1 a 99 (entero, puntuacion.py); la de antes iba de 0 a 1 (decimal) y
//   se pasa a 0–100.
import fs from "node:fs";
import path from "node:path";
import type Database from "better-sqlite3";
import { rutaEnDatos } from "./brutos";
import { estadoReal, palabrasDelClip, type EstadoEdicion, type PalabraBruto } from "./ediciones";

export const ESTADOS_GALERIA = ["sin_editar", "editando", "editado", "versiones", "publicado"] as const;
export type EstadoGaleria = (typeof ESTADOS_GALERIA)[number];
export const ORDENES_GALERIA = ["recientes", "gancho", "cortos"] as const;
export type OrdenGaleria = (typeof ORDENES_GALERIA)[number];
export const LARGO_PRIMERA_FRASE = 90;

export interface ClipGaleria {
  id: string;
  bruto_id: string;
  inicio_s: number;
  fin_s: number;
  duracion_s: number;
  estado: EstadoGaleria;
  estilo: { id: string; nombre: string } | null;
  primera_frase: string;
  gancho_pt: number | null;
  ediciones: number;
  edicion_id: string | null;
  clip_origen_id: string;
  poster: string;
  video: string;
}

export interface BrutoGaleria {
  id: string;
  nombre: string;
  duracion_s: number | null;
  creado_en: string;
  clips: ClipGaleria[];
}

export interface FiltroGaleria {
  estado?: EstadoGaleria;
  orden?: OrdenGaleria;
  q?: string;
}

/** Sin acentos, en minúsculas y con los espacios juntos: para buscar «como ganar» en «¿Cómo GANAR…?». */
export function normalizarBusqueda(t: string): string {
  return t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
}

/** Las palabras del principio, como mucho `max` caracteres y sin partir ninguna (una sola palabra larga se corta). */
export function primeraFrase(palabras: readonly { texto: string }[], max = LARGO_PRIMERA_FRASE): string {
  let r = "";
  for (const p of palabras) {
    const w = String(p.texto ?? "").trim();
    if (!w) continue;
    const siguiente = r ? `${r} ${w}` : w;
    if (siguiente.length > max) return r || w.slice(0, max);
    r = siguiente;
  }
  return r;
}

/** Puntuación de «recortar» → 0–100 (null sin puntuación). */
export function ganchoPt(puntuacion: number | null): number | null {
  if (puntuacion === null || !Number.isFinite(puntuacion)) return null;
  // Un 1 exacto se lee en la escala nueva (1–99): en la vieja (0–1) no salía nunca un 1 redondo.
  const pt = puntuacion < 1 ? puntuacion * 100 : puntuacion;
  return Math.max(0, Math.min(100, Math.round(pt)));
}

interface FilaBruto {
  id: string;
  nombre: string | null;
  ruta: string | null;
  url: string | null;
  duracion_s: number | null;
  transcripcion_ruta: string | null;
  creado_en: string;
}
interface FilaClip {
  id: string;
  bruto_id: string;
  inicio_s: number;
  fin_s: number;
  puntuacion: number | null;
  creado_en: string;
}
interface FilaEdicion {
  id: string;
  clip_origen_id: string;
  numero: number;
  estado: EstadoEdicion;
  estado_trabajo: string | null;
  estilo_id: string | null;
  estilo_nombre: string | null;
  clip_salida: string | null;
  clip_vivo: number;
  duracion: number | null;
}

/** El nombre que se enseña del bruto: el del archivo subido o, si no se guardó, el del archivo en disco o la URL. */
function nombreDeBruto(b: FilaBruto): string {
  if (b.nombre && b.nombre.trim()) return b.nombre.trim();
  if (b.url) return b.url;
  return b.ruta ? path.basename(b.ruta) : "";
}

function leerPalabras(rutaRelativa: string | null): PalabraBruto[] {
  const ruta = rutaEnDatos(rutaRelativa);
  if (!ruta) return [];
  try {
    const p = (JSON.parse(fs.readFileSync(ruta, "utf8")) as { palabras?: unknown }).palabras;
    return Array.isArray(p) ? (p.filter((w) => w && typeof w.texto === "string" && Number.isFinite(w.inicio) && Number.isFinite(w.fin)) as PalabraBruto[]) : [];
  } catch {
    return [];
  }
}

export function listarGaleria(db: Database.Database, marca_id: string, filtro: FiltroGaleria = {}): BrutoGaleria[] {
  const brutos = db
    .prepare("SELECT id, nombre, ruta, url, duracion_s, transcripcion_ruta, creado_en FROM bruto WHERE marca_id = ?")
    .all(marca_id) as FilaBruto[];
  const porBruto = new Map(brutos.map((b) => [b.id, b]));
  // Clips originales: vivos y que no salieron de ninguna edición (mejoras 19-dic: también si se borró su vídeo original).
  const clips = (
    db
      .prepare(
        `SELECT c.id, c.bruto_id, c.inicio_s, c.fin_s, c.puntuacion, c.creado_en FROM clip c
          WHERE c.marca_id = ? AND c.eliminado_en IS NULL
            AND NOT EXISTS (SELECT 1 FROM edicion e WHERE e.clip_id = c.id)`,
      )
      .all(marca_id) as FilaClip[]
  ).filter((c) => porBruto.has(c.bruto_id));

  const ediciones = db
    .prepare(
      `SELECT e.id, e.clip_origen_id, e.numero, e.estado, t.estado AS estado_trabajo, e.estilo_id, s.nombre AS estilo_nombre,
              COALESCE(e.clip_id, CASE WHEN t.estado = 'hecho' AND json_valid(t.resultado_json) THEN json_extract(t.resultado_json, '$.datos.clip_id') END) AS clip_salida,
              EXISTS (SELECT 1 FROM clip k WHERE k.marca_id = e.marca_id AND k.eliminado_en IS NULL
                        AND k.id = COALESCE(e.clip_id, CASE WHEN t.estado = 'hecho' AND json_valid(t.resultado_json) THEN json_extract(t.resultado_json, '$.datos.clip_id') END)) AS clip_vivo,
              CASE WHEN json_valid(t.resultado_json) THEN json_extract(t.resultado_json, '$.datos.duracion_s') END AS duracion
         FROM edicion e
         LEFT JOIN trabajo t ON t.id = e.trabajo_id AND t.eliminado_en IS NULL
         LEFT JOIN estilo s ON s.id = e.estilo_id
        WHERE e.marca_id = ? AND e.eliminado_en IS NULL
        ORDER BY e.numero`,
    )
    .all(marca_id) as FilaEdicion[];
  const edicionesDe = new Map<string, FilaEdicion[]>();
  for (const e of ediciones) edicionesDe.set(e.clip_origen_id, [...(edicionesDe.get(e.clip_origen_id) ?? []), e]);

  const conVersiones = new Set(
    (db.prepare("SELECT DISTINCT clip_id FROM version WHERE marca_id = ? AND eliminado_en IS NULL").all(marca_id) as { clip_id: string }[]).map((f) => f.clip_id),
  );
  const publicados = new Set(
    (
      db
        .prepare(
          `SELECT DISTINCT v.clip_id FROM version v JOIN publicacion p ON p.version_id = v.id
            WHERE v.marca_id = ? AND p.estado = 'publicada' AND p.eliminado_en IS NULL`,
        )
        .all(marca_id) as { clip_id: string }[]
    ).map((f) => f.clip_id),
  );

  const palabrasDe = new Map<string, PalabraBruto[]>();
  const palabrasDelBruto = (b: FilaBruto) => {
    if (!palabrasDe.has(b.id)) palabrasDe.set(b.id, leerPalabras(b.transcripcion_ruta));
    return palabrasDe.get(b.id)!;
  };

  const q = filtro.q ? normalizarBusqueda(filtro.q) : "";
  const tarjetas: ClipGaleria[] = [];
  const creado = new Map<string, string>();
  for (const c of clips) {
    const eds = (edicionesDe.get(c.id) ?? []).map((e) => ({ ...e, real: estadoReal(e.estado, e.estado_trabajo) }));
    const hechas = eds.filter((e) => e.real === "hecha" && e.clip_salida && e.clip_vivo);
    const ultima = hechas.length ? hechas[hechas.length - 1] : null;
    const editados = eds.map((e) => e.clip_salida).filter((x): x is string => !!x);
    let estado: EstadoGaleria = "sin_editar";
    if ([c.id, ...editados].some((id) => publicados.has(id))) estado = "publicado";
    else if (editados.some((id) => conVersiones.has(id))) estado = "versiones";
    else if (eds.some((e) => e.real === "en_cola" || e.real === "en_curso")) estado = "editando";
    else if (hechas.length) estado = "editado";
    if (filtro.estado && estado !== filtro.estado) continue;

    const frase = primeraFrase(palabrasDelClip(palabrasDelBruto(porBruto.get(c.bruto_id)!), c));
    if (q && !normalizarBusqueda(frase).includes(q)) continue;
    const verDe = ultima?.clip_salida ?? c.id;
    const largo = +(c.fin_s - c.inicio_s).toFixed(3);
    tarjetas.push({
      id: c.id,
      bruto_id: c.bruto_id,
      inicio_s: c.inicio_s,
      fin_s: c.fin_s,
      duracion_s: ultima && typeof ultima.duracion === "number" && Number.isFinite(ultima.duracion) ? ultima.duracion : largo,
      estado,
      estilo: ultima?.estilo_id ? { id: ultima.estilo_id, nombre: ultima.estilo_nombre ?? "" } : null,
      primera_frase: frase,
      gancho_pt: ganchoPt(c.puntuacion),
      ediciones: hechas.length,
      edicion_id: ultima?.id ?? null,
      clip_origen_id: c.id,
      poster: `/api/clips/${verDe}/poster`,
      video: `/api/clips/${verDe}/video`,
    });
    creado.set(c.id, c.creado_en);
  }

  // Orden de los clips; cada bruto va donde cae su primer clip.
  const orden = filtro.orden ?? "recientes";
  const comparar = (a: ClipGaleria, b: ClipGaleria): number => {
    if (orden === "gancho") {
      const d = (b.gancho_pt ?? -1) - (a.gancho_pt ?? -1);
      if (d) return d;
    } else if (orden === "cortos") {
      const d = a.duracion_s - b.duracion_s;
      if (d) return d;
    }
    const f = creado.get(b.id)!.localeCompare(creado.get(a.id)!);
    return f || b.id.localeCompare(a.id);
  };
  tarjetas.sort(comparar);
  const grupos = new Map<string, BrutoGaleria>();
  for (const t of tarjetas) {
    let g = grupos.get(t.bruto_id);
    if (!g) {
      const b = porBruto.get(t.bruto_id)!;
      g = { id: b.id, nombre: nombreDeBruto(b), duracion_s: b.duracion_s, creado_en: b.creado_en, clips: [] };
      grupos.set(t.bruto_id, g);
    }
    g.clips.push(t);
  }
  return [...grupos.values()];
}
