// Trabajos: la cola de la app con los motores ya registrados, y lectura de trabajos para la API.
import { planificarGraficos } from "./graficos";
import { prepararObjetoGancho } from "./gancho-3d";
import { prepararImagenes } from "./imagenes-edicion";
import { planificarBroll } from "./broll";
import type Database from "better-sqlite3";
import type { Trabajo } from "@/contratos/tipos";
import { obtenerCola, pasoDe, type Cola } from "./cola";
import fs from "node:fs";
import path from "node:path";
import { carpetaDatos } from "./base";
import { leerBruto, rutaEnDatos } from "./brutos";
import { carpetaTrabajo, ejecutarMotor } from "./motores";
import { gancho, alFallar, recortarTramo, type Dominio, type PasoRecortar } from "./pipeline";
import { ErrorApiLocal } from "./api";
import { espacioLibre } from "./sistema";
import { buscarPaginas } from "./paginas";
import { analizarReel, type EntradaEnlace } from "./estilo-enlace";
import { ejecutarTrabajoCarrusel, type EntradaCarrusel } from "./carruseles";
import { etiquetarGanchos, type EntradaGanchos } from "./ganchos";
import { prepararGanchosDelTrabajo } from "./ganchos-del-trabajo";
import { ajustesGanchos } from "./ganchos-aprenden";
import { ejecutarJugo } from "./jugo";
import { ejecutarBusqueda } from "./competencia";
import { guionDesdeCompetencia, type EntradaGuionCompetencia } from "./competencia-contenido";
import { ejecutarAfinar, TIPO_AFINAR, type EntradaAfinar } from "./afinar-estilo";

/** Regla 38: por debajo de esto libre en la carpeta de datos, no se encola un trabajo pesado. */
export const MINIMO_LIBRE_PESADO_BYTES = 2 * 1024 ** 3;
export const MENSAJE_SIN_ESPACIO = "No queda espacio en el disco: libera espacio o limpia lo publicado en Sistema.";

/** Motores de vídeo y Whisper: una sola tarea pesada a la vez (FR-041). */
const MOTORES: { tipo: string; pesado: boolean }[] = [
  { tipo: "transcribir", pesado: true },
  { tipo: "recortar", pesado: true },
  { tipo: "reelkit", pesado: true },
  { tipo: "versiones", pesado: true },
  { tipo: "descargar", pesado: false }, // solo espera a la red: no bloquea a los pesados
  { tipo: "limpiar", pesado: false },
  { tipo: "huella", pesado: false },
  { tipo: "parecido", pesado: false }, // R8: compara la prueba de un estilo con el reel copiado (lib/parecido.ts)
];

/** M5-3: tiempo máximo de cada motor en minutos (antes 2 h todos: un render colgado bloqueaba la cola pesada 2 h).
 *  transcribir no tiene: Whisper tarda según lo que dure el bruto y se queda con las 2 h de ejecutarMotor. */
const MINUTOS_MAXIMOS: Record<string, number> = { reelkit: 45, versiones: 45, recortar: 30, descargar: 60, huella: 10, limpiar: 5, parecido: 10 };

/** El tiempo máximo del motor de ese tipo; MCLIPS_MOTOR_TIMEOUT_MS, si está, manda sobre todos. */
export function tiempoMaximoDe(tipo: string): number | undefined {
  const variable = Number(process.env.MCLIPS_MOTOR_TIMEOUT_MS);
  if (variable) return variable;
  return MINUTOS_MAXIMOS[tipo] ? MINUTOS_MAXIMOS[tipo] * 60_000 : undefined;
}

export interface EntradaMotor {
  entradas: Record<string, string>;
  opciones?: Record<string, unknown>;
  /** Ids de lo que se está trabajando (bruto_id, clip_id…): lo usa lo que se guarda al terminar. */
  dominio?: Dominio;
  /** Solo reelkit (F10, ampliar un clip): antes del render se corta este tramo del bruto y su vídeo es `entradas.video`. */
  recortar?: PasoRecortar;
}

/** Si el spec está dentro de datos/estilos/, lo copia a <trabajo>/plan/spec.json y devuelve { spec } con la copia. */
function copiaSiEsDeEstilo(spec: string | undefined, trabajo_id: string): { spec?: string } {
  if (!spec) return {};
  const estilos = path.resolve(carpetaDatos(), "estilos") + path.sep;
  if (!path.resolve(spec).startsWith(estilos) || !fs.existsSync(spec)) return {};
  const dir = path.join(carpetaTrabajo(trabajo_id), "plan");
  fs.mkdirSync(dir, { recursive: true });
  const copia = path.join(dir, "spec.json");
  fs.copyFileSync(spec, copia);
  return { spec: copia };
}

/** Parte de un trabajo con dos motores (recortar → reelkit): lo que avisa el primero va de 0 a esto; el segundo, el resto. */
const PARTE_RECORTAR = 0.3;

/**
 * Mejoras 19-dic: tras bajar un vídeo se encola su transcripción (la misma entrada que POST /api/transcripciones, así la
 * cola no la repite si ya hay una igual). Si no se puede encolar (sin espacio…), la descarga sigue bien: queda «Transcribir».
 */
function transcribirTrasDescargar(db: Database.Database, cola: Cola, marca_id: string, persona_id: string, bruto_id: unknown): void {
  if (typeof bruto_id !== "string") return;
  const b = leerBruto(db, marca_id, bruto_id);
  const ruta = b && !b.transcripcion_ruta ? rutaEnDatos(b.ruta ?? null) : null;
  if (!ruta) return;
  try {
    cola.encolar({ marca_id, persona_id, tipo: "transcribir", entrada: { entradas: { video: ruta }, opciones: {}, dominio: { bruto_id } } });
  } catch {
    // sin transcripción automática: el botón «Transcribir» sigue ahí
  }
}

const preparadas = new WeakSet<Cola>();

/** La cola de la app, con un manejador por cada motor. La entrada del trabajo es { entradas, opciones }. */
export function colaDeLaApp(db: Database.Database): Cola {
  const cola = obtenerCola(db);
  if (!preparadas.has(cola)) {
    preparadas.add(cola);
    // Regla 38: antes de encolar algo pesado se mira el espacio libre (507 sin_espacio, sin encolar nada).
    const encolar = cola.encolar.bind(cola);
    cola.encolar = (datos) => {
      if (MOTORES.some((m) => m.pesado && m.tipo === datos.tipo) && espacioLibre() < MINIMO_LIBRE_PESADO_BYTES) {
        throw new ErrorApiLocal("sin_espacio", MENSAJE_SIN_ESPACIO, 507);
      }
      return encolar(datos);
    };
    for (const { tipo, pesado } of MOTORES) {
      cola.registrar(tipo, { pesado }, async (entrada, ctx) => {
        const e = entrada as EntradaMotor;
        // F10: con `recortar`, primero el tramo del bruto (mismo trabajo, un solo progreso) y luego reelkit sobre él.
        // Si falla cualquiera de los dos, alFallar deja la edición fallida.
        const previo = tipo === "reelkit" && e.recortar ? e.recortar : null;
        let avisoGraficos: string | null = null;
        let avisoBroll: string | null = null;
        let avisoGanchos: string | null = null;
        let opciones = e.opciones;
        let dominio = e.dominio ?? {};
        const r = await (async () => {
          let entradas = previo ? { ...e.entradas, video: await recortarTramo(ctx, previo, (p, paso) => ctx.avisar(p * PARTE_RECORTAR, paso)) } : e.entradas;
          // Diseño 2026-12-14 graficos-animados: con un estilo que trae `graficos`, Claude elige los del clip antes del render.
          if (tipo === "reelkit") {
            const persona = db.prepare("SELECT persona_id FROM trabajo WHERE id = ?").get(ctx.trabajo_id) as { persona_id: string } | undefined;
            if (persona) {
              const quien = { marca_id: ctx.marca_id, persona_id: persona.persona_id };
              // Validar un estilo renderiza con el spec.json del propio estilo: gráficos y B-roll se planifican sobre una
              // copia en la carpeta del trabajo; si no, quedaban escritos en el estilo y toda edición los repetía (14-dic).
              entradas = { ...entradas, ...copiaSiEsDeEstilo(entradas.spec, ctx.trabajo_id) };
              const gr = await planificarGraficos(db, quien, entradas.spec, entradas.transcripcion, ctx.trabajo_id);
              avisoGraficos = gr.aviso;
              entradas = { ...entradas, ...gr.entradas };
              // Diseño 2026-12-14 broll: después, el B-roll (stock, tramos de otros brutos de la persona o capturas de páginas oficiales del clip).
              const clip = e.dominio?.clip_id ? (db.prepare("SELECT bruto_id FROM clip WHERE id = ?").get(e.dominio.clip_id) as { bruto_id: string | null } | undefined) : undefined;
              const b = await planificarBroll(db, quien, entradas.spec, entradas.transcripcion, clip?.bruto_id ?? null, (e.dominio?.clip_id as string | undefined) ?? null);
              entradas = { ...entradas, ...b.entradas };
              avisoBroll = b.aviso;
              // Diseño 2026-12-14 gancho-3d: el objeto 3D de Blender que pide el gancho (o el ya hecho de la edición base).
              const g3 = await prepararObjetoGancho(entradas.spec, { trabajo_id: ctx.trabajo_id, marca_id: ctx.marca_id });
              entradas = { ...entradas, ...g3.entradas };
              if (g3.aviso) avisoGraficos = avisoGraficos ? `${avisoGraficos} ${g3.aviso}` : g3.aviso;
              // Diseño 2026-12-23: las imágenes que añadió la persona desde el chat (Mi marca, logo o páginas del clip).
              const im = prepararImagenes(db, entradas.spec, { marca_id: ctx.marca_id, clip_id: (e.dominio?.clip_id as string | undefined) ?? null });
              entradas = { ...entradas, ...im.entradas };
              if (im.aviso) avisoGraficos = avisoGraficos ? `${avisoGraficos} ${im.aviso}` : im.aviso;
            }
          }
          // Decisión 3.6 (Ganchos que aprenden): con el interruptor de la marca, Claude escribe los 5 ganchos antes del motor.
          if (tipo === "versiones") {
            const persona = db.prepare("SELECT persona_id FROM trabajo WHERE id = ?").get(ctx.trabajo_id) as { persona_id: string } | undefined;
            if (persona) {
              if (ajustesGanchos(db, ctx.marca_id).ganchos_ia) ctx.avisar(0, "escribiendo los ganchos");
              const g = await prepararGanchosDelTrabajo(db, { marca_id: ctx.marca_id, persona_id: persona.persona_id }, { opciones: opciones ?? {}, dominio });
              if (Array.isArray(g.opciones.ganchos)) opciones = g.opciones;
              dominio = g.dominio;
              avisoGanchos = g.aviso;
            }
          }
          return ejecutarMotor({
            motor: tipo,
            trabajo_id: ctx.trabajo_id,
            marca_id: ctx.marca_id,
            entradas,
            opciones,
            tiempoMaximoMs: tiempoMaximoDe(tipo),
            alProgreso: (ev) => ctx.avisar(previo ? PARTE_RECORTAR + ev.progreso * (1 - PARTE_RECORTAR) : ev.progreso, ev.paso),
          });
        })().catch((err) => {
          alFallar(db, ctx, tipo, dominio);
          throw err;
        });
        const alFinal = gancho(tipo);
        if (alFinal) {
          const persona = db.prepare("SELECT persona_id FROM trabajo WHERE id = ?").get(ctx.trabajo_id) as { persona_id: string };
          await alFinal(db, ctx, dominio, r, persona);
          // El vídeo ya aprobado que baja un encargo del central (transcribir: "no") solo se publica: no se transcribe.
          if (tipo === "descargar" && dominio.transcribir !== "no") transcribirTrasDescargar(db, cola, ctx.marca_id, persona.persona_id, r.datos.bruto_id);
        }
        const extras = ([avisoGraficos, avisoBroll, avisoGanchos] as (string | null)[]).filter((x): x is string => !!x);
        return { datos: r.datos, archivos: r.archivos, avisos: extras.length ? [...(r.avisos ?? []), ...extras] : r.avisos, tiempos_s: r.tiempos_s };
      });
    }
    // FR-043 (regla 46): páginas oficiales de un clip. No es un motor de vídeo: espera a Claude y a la red, no es pesado.
    cola.registrar("paginas", { pesado: false }, async (entrada, ctx) => {
      const { clip_id } = entrada as { clip_id: string };
      const persona = db.prepare("SELECT persona_id FROM trabajo WHERE id = ?").get(ctx.trabajo_id) as { persona_id: string };
      const r = await buscarPaginas(db, { marca_id: ctx.marca_id, persona_id: persona.persona_id }, clip_id, ctx.avisar);
      return { datos: { clip_id, paginas: r.paginas.length } };
    });
    // Estilo desde un enlace (diseño 2026-12-13): pesado porque transcribe con Whisper. Ver lib/estilo-enlace.ts.
    cola.registrar("estilo_enlace", { pesado: true }, async (entrada, ctx) => {
      const persona = db.prepare("SELECT persona_id FROM trabajo WHERE id = ?").get(ctx.trabajo_id) as { persona_id: string };
      return analizarReel(db, { marca_id: ctx.marca_id, persona_id: persona.persona_id }, entrada as EntradaEnlace, ctx);
    });
    // Carruseles (regla 56): el motor `carrusel` espera a Codex, Claude o ScrapeCreators; no es pesado. Uno a la vez por
    // carrusel lo asegura lib/carruseles.ts (409 carrusel_ocupado) y el kit, una generación de Codex a la vez.
    cola.registrar("carrusel", { pesado: false }, async (entrada, ctx) => ejecutarTrabajoCarrusel(db, ctx, entrada as EntradaCarrusel));
    // Etiquetas de gancho (diseño 2026-12-14-etiquetas-gancho): una llamada a Claude por vídeo; espera a Claude, no es pesado.
    cola.registrar("ganchos", { pesado: false }, async (entrada, ctx) => {
      const persona = db.prepare("SELECT persona_id FROM trabajo WHERE id = ?").get(ctx.trabajo_id) as { persona_id: string };
      return etiquetarGanchos(db, { marca_id: ctx.marca_id, persona_id: persona.persona_id }, entrada as EntradaGanchos, ctx.avisar);
    });
    // «Sacar todo el jugo» (tanda 3 §16): espera a Claude (y al motor de carruseles, orden guion); no es pesado.
    cola.registrar("jugo", { pesado: false }, async (entrada, ctx) => ejecutarJugo(db, ctx, entrada as { jugo_id: string }));
    // Competencia (diseño 2026-12-18 §3 y §6): búsqueda honda con fotos y fotogramas; espera a la red, no es pesada.
    cola.registrar("competencia_buscar", { pesado: false }, async (entrada, ctx) => ejecutarBusqueda(db, ctx, entrada as Parameters<typeof ejecutarBusqueda>[2]));
    // Fase 7 · R8 «Afinar»: 1 llamada a Claude y luego encola la prueba nueva del estilo; espera a Claude, no es pesado.
    cola.registrar(TIPO_AFINAR, { pesado: false }, async (entrada, ctx) => {
      const persona = db.prepare("SELECT persona_id FROM trabajo WHERE id = ?").get(ctx.trabajo_id) as { persona_id: string };
      return ejecutarAfinar(db, { marca_id: ctx.marca_id, persona_id: persona.persona_id }, entrada as EntradaAfinar);
    });
    // Competencia → guion (diseño 2026-12-18 §7.3): texto del reel, estructura y guion encadenados; espera a Claude, no es pesado.
    cola.registrar("competencia_guion", { pesado: false }, async (entrada, ctx) => {
      const persona = db.prepare("SELECT persona_id FROM trabajo WHERE id = ?").get(ctx.trabajo_id) as { persona_id: string };
      return guionDesdeCompetencia(db, { marca_id: ctx.marca_id, persona_id: persona.persona_id }, entrada as EntradaGuionCompetencia, ctx.avisar);
    });
  }
  return cola;
}

export interface TrabajoPublico extends Trabajo {
  /** Lo que devolvió el trabajo al terminar (o { error } si falló); null mientras no termina. */
  resultado: unknown;
  /** El paso en el que va (el mismo texto que el SSE) mientras está en curso; null en los demás estados. */
  paso: string | null;
  /** H38: los ids del objeto del trabajo (clip_id, bruto_id, estilo_id, validar_estilo_id…); nunca rutas ni opciones. */
  dominio: Record<string, string> | null;
  /** Prueba real 20-dic: el nombre del estilo de una edición (dominio.estilo_id), para nombrar su barra en el Inicio. */
  estilo_nombre: string | null;
}

function dominioDe(tipo: string, entrada_json: unknown): Record<string, string> | null {
  let e: Record<string, unknown>;
  try {
    e = JSON.parse(String(entrada_json)) as Record<string, unknown>;
  } catch {
    return null;
  }
  const d = (e?.dominio && typeof e.dominio === "object" ? e.dominio : tipo === "paginas" ? { clip_id: e?.clip_id } : {}) as Record<string, unknown>;
  const ids = Object.fromEntries(Object.entries(d).filter(([k, v]) => k.endsWith("_id") && typeof v === "string"));
  return Object.keys(ids).length ? (ids as Record<string, string>) : null;
}

function publico(f: Record<string, unknown>): TrabajoPublico {
  let resultado: unknown = null;
  if (typeof f.resultado_json === "string") {
    try {
      resultado = JSON.parse(f.resultado_json);
    } catch {
      resultado = null;
    }
  }
  // M12 del 13-dic: la ruta absoluta del disco no sale de la app (nadie la lee del resultado guardado); queda `ruta`.
  const archivos = (resultado as { archivos?: unknown } | null)?.archivos;
  if (Array.isArray(archivos)) {
    resultado = { ...(resultado as object), archivos: archivos.map((a) => (a && typeof a === "object" ? (({ ruta_absoluta: _, ...resto }) => resto)(a as Record<string, unknown>) : a)) };
  }
  return {
    id: f.id as string,
    marca_id: f.marca_id as string,
    tipo: f.tipo as string,
    pesado: f.pesado === 1,
    estado: f.estado as Trabajo["estado"],
    progreso: f.progreso as number,
    resultado,
    paso: f.estado === "en_curso" ? pasoDe(f.id as string) : null,
    dominio: dominioDe(f.tipo as string, f.entrada_json),
    estilo_nombre: typeof f.estilo_nombre === "string" ? f.estilo_nombre : null,
    creado_en: f.creado_en as string,
    actualizado_en: f.actualizado_en as string,
    eliminado_en: (f.eliminado_en as string) ?? null,
  };
}

export function listarTrabajos(db: Database.Database, marca_id: string, limite = 100): TrabajoPublico[] {
  return (
    db
      .prepare(
        `SELECT t.*, s.nombre AS estilo_nombre FROM trabajo t
         LEFT JOIN estilo s ON s.marca_id = t.marca_id
           AND s.id = CASE WHEN json_valid(t.entrada_json) THEN json_extract(t.entrada_json, '$.dominio.estilo_id') END
         WHERE t.marca_id = ? AND t.eliminado_en IS NULL ORDER BY t.id DESC LIMIT ?`,
      )
      .all(marca_id, limite) as Record<string, unknown>[]
  ).map(publico);
}

export function leerTrabajo(db: Database.Database, marca_id: string, id: string): TrabajoPublico | null {
  const f = db.prepare("SELECT * FROM trabajo WHERE id = ? AND marca_id = ? AND eliminado_en IS NULL").get(id, marca_id) as Record<string, unknown> | undefined;
  return f ? publico(f) : null;
}

/**
 * H45: id de la edición (reelkit) del clip que está en cola o en curso; null si no hay. Filtra antes por estado
 * (idx_trabajo_estado): solo mira los trabajos activos. Llamarla en la misma transacción que encola.
 */
export function edicionEnCurso(db: Database.Database, marca_id: string, clip_id: string): string | null {
  const f = db
    .prepare(
      `SELECT id FROM trabajo WHERE estado IN ('en_cola','en_curso') AND eliminado_en IS NULL AND marca_id = ? AND tipo = 'reelkit'
         AND json_extract(entrada_json, '$.dominio.clip_id') = ? ORDER BY id LIMIT 1`,
    )
    .get(marca_id, clip_id) as { id: string } | undefined;
  return f?.id ?? null;
}
