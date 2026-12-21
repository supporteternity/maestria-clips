// Fase 7 · R8 (diseño docs/superpowers/specs/2026-12-20-replica-fiel-design.md): el parecido entre el reel copiado y el
// render de prueba del estilo. Al acabar la validación de un estilo copiado se encola el motor `parecido`
// (motores/parecido) y su resultado se guarda en analisis.json → `parecido`. Lo lee GET /api/estilos/:id/parecido.
import fs from "node:fs";
import path from "node:path";
import type Database from "better-sqlite3";
import { obtenerCola } from "./cola";
import { ErrorMotorApp, type ResultadoMotor } from "./motores";
import { rutaEnDatos } from "./brutos";
import { ahoraIso } from "./fechas";
import { modoDeSpec } from "./replica";
import { registrarError } from "./registro";

export const ASPECTOS = ["ritmo", "subtitulos", "color", "sonidos", "zooms"] as const;
export type Aspecto = (typeof ASPECTOS)[number];

export interface Parecido {
  nota: number;
  /** null: no se pudo medir (p. ej. sonidos sin el audio del reel original). */
  por_aspecto: Record<Aspecto, number | null>;
  afinable: Aspecto[];
  /** false con el estilo en modo «marca»: el color se mide pero no cuenta para la nota ni se afina. */
  cuenta_color: boolean;
  /** Las medidas de la referencia y del render (las usa Afinar para Claude). */
  medidas: { referencia: unknown; render: unknown };
  desde: "video" | "fotogramas";
  calculado_en: string;
}

const esNota = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 100;
const objeto = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** El `parecido` que devuelve el motor (o el guardado), comprobado; null si no tiene la forma del contrato. */
export function validarParecido(v: unknown): Omit<Parecido, "calculado_en"> & { calculado_en?: string } | null {
  if (!objeto(v) || !esNota(v.nota) || !objeto(v.por_aspecto) || !Array.isArray(v.afinable)) return null;
  const por = v.por_aspecto;
  if (!ASPECTOS.every((a) => por[a] === null || esNota(por[a]))) return null;
  if (!v.afinable.every((a) => (ASPECTOS as readonly unknown[]).includes(a))) return null;
  return {
    nota: Math.round(v.nota),
    por_aspecto: Object.fromEntries(ASPECTOS.map((a) => [a, por[a] === null ? null : Math.round(por[a] as number)])) as Record<Aspecto, number | null>,
    afinable: v.afinable as Aspecto[],
    cuenta_color: v.cuenta_color !== false,
    medidas: objeto(v.medidas) ? { referencia: v.medidas.referencia ?? null, render: v.medidas.render ?? null } : { referencia: null, render: null },
    desde: v.desde === "video" ? "video" : "fotogramas",
    ...(typeof v.calculado_en === "string" ? { calculado_en: v.calculado_en } : {}),
  };
}

function leerJson(ruta: string): Record<string, unknown> | null {
  try {
    const j = JSON.parse(fs.readFileSync(ruta, "utf8"));
    return objeto(j) ? j : null;
  } catch {
    return null;
  }
}

function escribirJson(ruta: string, datos: unknown): void {
  const temporal = `${ruta}.${process.pid}.tmp`;
  fs.writeFileSync(temporal, JSON.stringify(datos, null, 2));
  fs.renameSync(temporal, ruta);
}

/** El parecido guardado en analisis.json de la carpeta del estilo; null si aún no hay (o no vale). */
export function leerParecido(carpetaEstilo: string): Parecido | null {
  const p = validarParecido(leerJson(path.join(carpetaEstilo, "analisis.json"))?.parecido);
  return p && p.calculado_en ? (p as Parecido) : null;
}

/** Quita el parecido guardado (la prueba va a cambiar): la pantalla enseña «Calculando el parecido…» hasta el nuevo. */
export function olvidarParecido(carpetaEstilo: string): void {
  const ruta = path.join(carpetaEstilo, "analisis.json");
  const a = leerJson(ruta);
  if (a && "parecido" in a) {
    delete a.parecido;
    escribirJson(ruta, a);
  }
}

const FOTOGRAMA = /^f_(\d{2,3})_(\d+(?:\.\d+)?)s\.jpg$/;

/** Lo que el motor necesita: la prueba, y el reel (si sigue) o sus fotogramas con su segundo. null si falta algo. */
export function entradaParecido(carpetaEstilo: string): { entradas: Record<string, string>; opciones: Record<string, unknown> } | null {
  const analisis = leerJson(path.join(carpetaEstilo, "analisis.json"));
  const prueba = path.join(carpetaEstilo, "prueba.mp4");
  if (!analisis || !fs.existsSync(prueba)) return null;
  const spec = leerJson(path.join(carpetaEstilo, "spec.json")) ?? {};
  const opciones: Record<string, unknown> = { modo: modoDeSpec(spec) };
  if (typeof analisis.duracion_s === "number" && analisis.duracion_s > 0) opciones.duracion_s = analisis.duracion_s;
  const reel = path.join(carpetaEstilo, "referencia", "reel.mp4");
  if (fs.existsSync(reel)) return { entradas: { render: prueba, referencia: reel }, opciones };
  // El reel se borra por derechos (Competencia): quedan los fotogramas y lo que ya se midió.
  const carpetaFotos = path.join(carpetaEstilo, "referencia", "fotogramas");
  const fotos = fs.existsSync(carpetaFotos) ? fs.readdirSync(carpetaFotos).map((f) => FOTOGRAMA.exec(f)).filter((m): m is RegExpExecArray => !!m) : [];
  if (!fotos.length) return null;
  const entradas: Record<string, string> = { render: prueba };
  const tiempos: Record<string, number> = {};
  for (const m of fotos) {
    const clave = `fotograma_${m[1]}`;
    entradas[clave] = path.join(carpetaFotos, m[0]);
    tiempos[clave] = Number(m[2]);
  }
  return { entradas, opciones: { ...opciones, fotogramas: tiempos } };
}

/**
 * Tras validar un estilo copiado de un enlace (pipeline.ts, gancho de reelkit): encola el motor `parecido`. Nunca lanza:
 * si no se puede (estilo sin analisis.json, sin fotogramas…), la validación sigue bien y no hay nota.
 */
export function encolarParecido(db: Database.Database, ids: { marca_id: string; persona_id: string }, estilo_id: string): string | null {
  try {
    const fila = db.prepare("SELECT carpeta FROM estilo WHERE id = ? AND marca_id = ? AND eliminado_en IS NULL").get(estilo_id, ids.marca_id) as { carpeta: string | null } | undefined;
    const carpeta = rutaEnDatos(fila?.carpeta ?? null);
    const entrada = carpeta ? entradaParecido(carpeta) : null;
    if (!carpeta || !entrada) return null;
    olvidarParecido(carpeta);
    const t = obtenerCola(db).encolar({ ...ids, tipo: "parecido", entrada: { ...entrada, dominio: { parecido_estilo_id: estilo_id } } });
    return t.id;
  } catch (e) {
    registrarError(db, { ...ids, sitio: "estilo.parecido", texto: `no se pudo encolar el parecido: ${(e as Error).message}`.slice(0, 500) });
    return null;
  }
}

/** Gancho de pipeline.ts para el trabajo `parecido`: guarda datos.parecido en analisis.json del estilo. */
export async function guardarParecido(db: Database.Database, ctx: { marca_id: string }, d: Record<string, string>, r: ResultadoMotor): Promise<void> {
  const p = validarParecido(r.datos.parecido);
  if (!p) throw new ErrorMotorApp("resultado_invalido", "El motor de parecido no devolvió una nota válida.", JSON.stringify(r.datos.parecido ?? null).slice(0, 500));
  const fila = db.prepare("SELECT carpeta FROM estilo WHERE id = ? AND marca_id = ? AND eliminado_en IS NULL").get(d.parecido_estilo_id, ctx.marca_id) as { carpeta: string | null } | undefined;
  const carpeta = rutaEnDatos(fila?.carpeta ?? null);
  const ruta = carpeta ? path.join(carpeta, "analisis.json") : null;
  const analisis = ruta ? leerJson(ruta) : null;
  if (!ruta || !analisis) return; // el estilo se borró mientras tanto: no hay dónde guardarlo
  escribirJson(ruta, { ...analisis, parecido: { ...p, calculado_en: ahoraIso() } });
}

/** ¿Hay una prueba, un parecido o un «Afinar» de este estilo en cola o en curso? */
export function calculandoParecido(db: Database.Database, marca_id: string, estilo_id: string): boolean {
  return !!db
    .prepare(
      `SELECT 1 FROM trabajo WHERE marca_id = ? AND estado IN ('en_cola','en_curso') AND eliminado_en IS NULL
         AND ((tipo = 'parecido' AND json_extract(entrada_json, '$.dominio.parecido_estilo_id') = ?)
           OR (tipo = 'reelkit' AND json_extract(entrada_json, '$.dominio.validar_estilo_id') = ?)
           OR (tipo = 'estilo_afinar' AND json_extract(entrada_json, '$.estilo_id') = ?)) LIMIT 1`,
    )
    .get(marca_id, estilo_id, estilo_id, estilo_id);
}
