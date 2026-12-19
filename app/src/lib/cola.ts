// Cola de trabajos. Las tareas pesadas (transcribir, renderizar) van de una en una con un único ejecutor (FR-041);
// las ligeras se ejecutan en cuanto llegan.
import { EventEmitter } from "node:events";
import fs from "node:fs";
import path from "node:path";
import type Database from "better-sqlite3";
import type { EventoProgreso, Trabajo } from "@/contratos/tipos";
import { nuevoId } from "./ulid";
import { ahoraIso } from "./fechas";
import { registrarError, registrarActividad } from "./registro";
import { carpetaDatos } from "./base";

/** Error que se anota al abrir la app si una publicación se estaba enviando (lib/publicaciones.ts lo reconoce para darlo en inglés, regla 41). */
export const ERROR_CIERRE_PUBLICANDO = "La app se cerró mientras se enviaba una publicación: no sé si Zernio la recibió.";

export interface ContextoTrabajo {
  trabajo_id: string;
  marca_id: string;
  avisar(progreso: number, paso: string): void;
}

export type Manejador = (entrada: unknown, ctx: ContextoTrabajo) => Promise<unknown>;

interface Registro {
  pesado: boolean;
  manejador: Manejador;
}

function aTrabajo(f: Record<string, unknown>): Trabajo {
  return {
    id: f.id as string,
    marca_id: f.marca_id as string,
    tipo: f.tipo as string,
    pesado: f.pesado === 1,
    estado: f.estado as Trabajo["estado"],
    progreso: f.progreso as number,
    creado_en: f.creado_en as string,
    actualizado_en: f.actualizado_en as string,
    eliminado_en: (f.eliminado_en as string) ?? null,
  };
}

// D3-1: instrumentation.ts carga su propia copia de este módulo. La cola única y los pasos viven en globalThis para que
// las dos copias compartan un solo ejecutor de pesadas (FR-041) y vean los mismos pasos.
const CLAVE_COLA = Symbol.for("mclips.cola");
const CLAVE_PASOS = Symbol.for("mclips.pasosVivos");
type GlobalCola = typeof globalThis & { [CLAVE_COLA]?: Cola | null; [CLAVE_PASOS]?: Map<string, string> };
const g = globalThis as GlobalCola;

/** Último paso avisado de cada trabajo en marcha (informe 17, punto 4). Solo en memoria: no pide migración. */
const pasosVivos = (g[CLAVE_PASOS] ??= new Map<string, string>());

/** El paso en el que va un trabajo en curso, o null si no ha avisado ninguno (o ya terminó). */
export function pasoDe(trabajo_id: string): string | null {
  return pasosVivos.get(trabajo_id) ?? null;
}

/**
 * Regla 51: JSON con las claves de los objetos ordenadas (de forma recursiva), para que el mismo trabajo con las claves
 * en otro orden se reconozca como igual. Los datos no cambian (las listas conservan su orden); al leerlo con JSON.parse
 * sale lo mismo que con JSON.stringify.
 */
export function jsonCanonico(valor: unknown): string {
  const ordenar = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(ordenar);
    if (v && typeof v === "object" && Object.getPrototypeOf(v) === Object.prototype) {
      const o = v as Record<string, unknown>;
      return Object.fromEntries(Object.keys(o).sort().map((k) => [k, ordenar(o[k])]));
    }
    return v;
  };
  return JSON.stringify(ordenar(valor));
}

export class Cola {
  private manejadores = new Map<string, Registro>();
  private eventos = new EventEmitter();
  private pesadaActiva = false;
  private enMarcha = new Set<string>();
  private esperando: (() => void)[] = [];

  constructor(private db: Database.Database) {
    this.eventos.setMaxListeners(100);
  }

  registrar(tipo: string, opciones: { pesado: boolean }, manejador: Manejador): void {
    this.manejadores.set(tipo, { pesado: opciones.pesado, manejador });
  }

  encolar(datos: { marca_id: string; persona_id: string; tipo: string; entrada: unknown }): Trabajo {
    const registro = this.manejadores.get(datos.tipo);
    if (!registro) throw new Error(`No hay quien haga el trabajo «${datos.tipo}»`);
    const entrada_json = jsonCanonico(datos.entrada ?? null);
    // Regla 51 (H33): un pesado igual (misma marca, tipo y entrada) que ya está en cola o en curso no se repite
    // (doble clic, dos POST seguidos): se devuelve ese mismo trabajo. Otra entrada (otro clip, otro título) es otro trabajo.
    if (registro.pesado) {
      const igual = this.db
        .prepare("SELECT id FROM trabajo WHERE marca_id = ? AND tipo = ? AND entrada_json = ? AND estado IN ('en_cola','en_curso') AND eliminado_en IS NULL ORDER BY id LIMIT 1")
        .get(datos.marca_id, datos.tipo, entrada_json) as { id: string } | undefined;
      if (igual) return this.obtener(igual.id)!;
    }
    const ahora = ahoraIso();
    const id = nuevoId();
    this.db
      .prepare(
        `INSERT INTO trabajo (id, marca_id, persona_id, tipo, pesado, estado, entrada_json, creado_en, actualizado_en)
         VALUES (?, ?, ?, ?, ?, 'en_cola', ?, ?, ?)`,
      )
      .run(id, datos.marca_id, datos.persona_id, datos.tipo, registro.pesado ? 1 : 0, entrada_json, ahora, ahora);
    const trabajo = this.obtener(id)!;
    queueMicrotask(() => this.despachar());
    return trabajo;
  }

  obtener(id: string): Trabajo | null {
    const f = this.db.prepare("SELECT * FROM trabajo WHERE id = ?").get(id) as Record<string, unknown> | undefined;
    return f ? aTrabajo(f) : null;
  }

  escuchar(id: string, oyente: (e: EventoProgreso) => void): () => void {
    this.eventos.on(id, oyente);
    return () => this.eventos.off(id, oyente);
  }

  /** Arranca lo que esté en cola: todas las ligeras y, si no hay otra en marcha, la pesada más antigua. */
  despachar(): void {
    const enCola = this.db
      .prepare("SELECT * FROM trabajo WHERE estado = 'en_cola' AND eliminado_en IS NULL ORDER BY id")
      .all() as Record<string, unknown>[];
    for (const f of enCola) {
      const id = f.id as string;
      if (this.enMarcha.has(id) || !this.manejadores.has(f.tipo as string)) continue;
      if (f.pesado === 1) {
        if (this.pesadaActiva) continue;
        this.pesadaActiva = true;
      }
      void this.ejecutar(f);
    }
    this.avisarSiVacia();
  }

  private async ejecutar(f: Record<string, unknown>): Promise<void> {
    const id = f.id as string;
    const tipo = f.tipo as string;
    const pesado = f.pesado === 1;
    this.enMarcha.add(id);
    const marcar = this.db.prepare("UPDATE trabajo SET estado = ?, progreso = ?, resultado_json = ?, actualizado_en = ? WHERE id = ?");
    marcar.run("en_curso", 0, null, ahoraIso(), id);
    const ctx: ContextoTrabajo = {
      trabajo_id: id,
      marca_id: f.marca_id as string,
      avisar: (progreso, paso) => {
        const p = Math.min(Math.max(progreso, 0), 1);
        this.db.prepare("UPDATE trabajo SET progreso = ?, actualizado_en = ? WHERE id = ?").run(p, ahoraIso(), id);
        if (paso) pasosVivos.set(id, paso);
        this.eventos.emit(id, { progreso: p, paso });
      },
    };
    try {
      const resultado = await this.manejadores.get(tipo)!.manejador(JSON.parse(f.entrada_json as string), ctx);
      marcar.run("hecho", 1, JSON.stringify(resultado ?? null), ahoraIso(), id);
      this.eventos.emit(id, { progreso: 1, paso: "hecho" });
    } catch (e) {
      const texto = (e as Error)?.message || String(e);
      // Regla 45: también el código (ErrorMotorApp, ErrorApiLocal), para que la interfaz lo enseñe en su idioma.
      const codigo = (e as { codigo?: unknown })?.codigo;
      const mensajeEn = (e as { mensaje_en?: unknown })?.mensaje_en;
      const fallo: Record<string, string> = { error: texto };
      if (typeof codigo === "string" && codigo) fallo.codigo = codigo;
      if (typeof mensajeEn === "string" && mensajeEn) fallo.mensaje_en = mensajeEn;
      marcar.run("fallido", f.progreso ?? 0, JSON.stringify(fallo), ahoraIso(), id);
      registrarError(this.db, {
        marca_id: f.marca_id as string,
        persona_id: f.persona_id as string,
        sitio: `trabajo.${tipo}`,
        texto,
        codigo: typeof codigo === "string" && codigo ? codigo : undefined,
      });
      this.eventos.emit(id, { progreso: -1, paso: "fallido" });
    } finally {
      pasosVivos.delete(id);
      this.enMarcha.delete(id);
      if (pesado) this.pesadaActiva = false;
      this.despachar();
    }
  }

  private avisarSiVacia(): void {
    if (this.enMarcha.size > 0) return;
    const pendiente = this.db.prepare("SELECT 1 FROM trabajo WHERE estado = 'en_cola' AND eliminado_en IS NULL LIMIT 1").get();
    if (pendiente) return;
    const esperando = this.esperando;
    this.esperando = [];
    esperando.forEach((r) => r());
  }

  /** Resuelve cuando no queda nada en cola ni en marcha (útil en pruebas y al cerrar). */
  esperarVacia(): Promise<void> {
    return new Promise((resolver) => {
      this.esperando.push(resolver);
      queueMicrotask(() => this.avisarSiVacia());
    });
  }
}

/** Derechos (diseño competencia §7.4): un clon cortado por el cierre no llegó a su `finally`; se borra aquí lo que dejó. */
function borrarReelAjeno(db: Database.Database, trabajo_id: string, entrada_json: string | null): void {
  let e: { estilo_id?: unknown; video_competencia_id?: unknown } = {};
  try {
    e = JSON.parse(entrada_json ?? "{}");
  } catch {
    return;
  }
  if (!e.video_competencia_id || typeof e.estilo_id !== "string" || !/^[0-9A-Z]{26}$/.test(e.estilo_id)) return;
  const dir = path.join(carpetaDatos(), "estilos", e.estilo_id);
  if (db.prepare("SELECT 1 FROM estilo WHERE id = ?").get(e.estilo_id)) {
    for (const a of ["reel.mp4", "audio.wav"]) fs.rmSync(path.join(dir, "referencia", a), { force: true });
  } else fs.rmSync(dir, { recursive: true, force: true });
  for (const m of ["descargar", "transcribir"]) fs.rmSync(path.join(carpetaDatos(), "trabajos", trabajo_id, m), { recursive: true, force: true });
}

/** Al abrir la app, lo que quedó «en curso» no terminó: pasa a fallido con el motivo «cierre inesperado». */
export function recuperarTrasCierre(db: Database.Database): number {
  const filas = db
    .prepare("SELECT id, marca_id, persona_id, tipo, entrada_json FROM trabajo WHERE estado = 'en_curso' AND eliminado_en IS NULL")
    .all() as { id: string; marca_id: string; persona_id: string; tipo: string; entrada_json: string | null }[];
  const ahora = ahoraIso();
  for (const f of filas) {
    db.prepare("UPDATE trabajo SET estado = 'fallido', resultado_json = ?, actualizado_en = ? WHERE id = ?").run(
      JSON.stringify({ error: "cierre inesperado", codigo: "cierre_inesperado" }),
      ahora,
      f.id,
    );
    if (f.tipo === "estilo_enlace") borrarReelAjeno(db, f.id, f.entrada_json);
    registrarActividad(db, {
      marca_id: f.marca_id,
      persona_id: f.persona_id,
      quien: "sistema",
      tipo: "trabajo.cierre_inesperado",
      donde: `trabajo.${f.tipo}`,
      resultado: "fallido",
    });
  }
  // Una publicación que se estaba enviando cuando se cerró la app: no sabemos si Zernio la recibió.
  // Sigue «pendiente» (cuenta para las reglas, así no se duplica) pero con su error, para poder reintentarla a mano.
  const huerfanas = db
    .prepare("SELECT id, marca_id, persona_id FROM publicacion WHERE estado = 'pendiente' AND zernio_post_id IS NULL AND error_id IS NULL AND eliminado_en IS NULL")
    .all() as { id: string; marca_id: string; persona_id: string }[];
  for (const h of huerfanas) {
    const e = registrarError(db, { marca_id: h.marca_id, persona_id: h.persona_id, sitio: "publicar.zernio", texto: ERROR_CIERRE_PUBLICANDO });
    db.prepare("UPDATE publicacion SET error_id = ?, actualizado_en = ? WHERE id = ?").run(e.id, ahoraIso(), h.id);
  }
  return filas.length;
}

/** Solo para pruebas: olvida la cola para que la siguiente use la base nueva. */
export function reiniciarCola(): void {
  g[CLAVE_COLA] = null;
}

/** Cola única de la app (un solo ejecutor de tareas pesadas por proceso, aunque este módulo se cargue dos veces). */
export function obtenerCola(db: Database.Database): Cola {
  return (g[CLAVE_COLA] ??= new Cola(db));
}
