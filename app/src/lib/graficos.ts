// Diseño 2026-12-14 graficos-animados: gráficos animados de HyperFrames en los reels. El estilo guarda la gramática
// (`graficos`: cada cuánto y qué tipos, copiada del Reel de referencia) y, al editar cada clip, Claude elige los de ese
// clip con lo que dice la persona (`graficos_clip`). Mismos límites que el motor (motores/reelkit/kit/engine/graficos.py):
// lo que no vale se quita aquí y el motor lo vuelve a sanear.
import fs from "node:fs";
import type Database from "better-sqlite3";
import path from "node:path";
import { pedirJsonAClaude } from "./ia";
import { carpetaDatos } from "./base";
import { simulando } from "./conexiones";
import { hayBlender, objeto3d as objeto3dDeBlender } from "./blender";

import { CAMPOS, OBJETOS_3D, OBLIGATORIOS, QUE_ES, TIPOS_GRAFICO, validarGraficosEstilo, type TipoGrafico } from "./graficos-reglas";

import { graficosPorReglas } from "./graficos-por-reglas";

export { TIPOS_GRAFICO, validarGraficosEstilo, graficosPorReglas, type TipoGrafico };

type Obj = Record<string, unknown>;
const objeto = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
const numero = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

export interface GraficoClip extends Obj {
  tipo: TipoGrafico;
  t: number;
  dur: number;
}

/** Se queda con los gráficos que valen (tipo del estilo, dentro del clip, campos obligatorios) y explica los demás. */
export function limpiarGraficosClip(v: unknown, tipos: readonly string[], duracion: number): { lista: GraficoClip[]; errores: string[] } {
  if (!Array.isArray(v)) return { lista: [], errores: ["«graficos» tiene que ser una lista de gráficos."] };
  const lista: GraficoClip[] = [];
  const errores: string[] = [];
  v.slice(0, 20).forEach((g, i) => {
    const mal = (m: string) => errores.push(`Gráfico ${i + 1}: ${m}`);
    if (!objeto(g) || !(TIPOS_GRAFICO as readonly unknown[]).includes(g.tipo)) return mal(`el tipo tiene que ser uno de: ${tipos.join(", ")}.`);
    const tipo = g.tipo as TipoGrafico;
    if (!tipos.includes(tipo)) return mal(`este estilo no usa «${tipo}»; usa: ${tipos.join(", ")}.`);
    if (!numero(g.t) || g.t < 0 || g.t > duracion) return mal(`«t» tiene que ser un segundo del clip (0–${duracion.toFixed(1)}).`);
    const limpio: GraficoClip = { tipo, t: +g.t.toFixed(2), dur: numero(g.dur) ? Math.min(5, Math.max(1.2, +g.dur.toFixed(2))) : 3 };
    for (const [campo, max] of Object.entries(CAMPOS[tipo])) {
      if (g[campo] === undefined || g[campo] === null) continue;
      if (typeof g[campo] !== "string") return mal(`«${campo}» tiene que ser texto.`);
      limpio[campo] = (g[campo] as string).trim().slice(0, max);
    }
    for (const campo of OBLIGATORIOS[tipo] ?? []) if (!limpio[campo]) return mal(`a «${tipo}» le falta «${campo}».`);
    if (tipo === "dato") {
      if (!numero(g.valor) || g.valor < 0 || g.valor > 1e9) return mal("«valor» tiene que ser un número de 0 a 1.000.000.000.");
      limpio.valor = g.valor;
    }
    if (tipo === "objeto3d") {
      if (!(OBJETOS_3D as readonly unknown[]).includes(g.objeto)) return mal(`«objeto» tiene que ser uno de: ${OBJETOS_3D.join(", ")}.`);
      limpio.objeto = g.objeto;
    }
    if (tipo === "lista") {
      const items = Array.isArray(g.items) ? g.items.filter((x): x is string => typeof x === "string" && !!x.trim()).map((x) => x.trim().slice(0, 40)) : [];
      if (items.length < 2 || items.length > 4) return mal("«items» tiene que tener de 2 a 4 textos.");
      limpio.items = items;
    }
    lista.push(limpio);
  });
  return { lista, errores };
}

interface Palabra {
  texto: string;
  inicio: number;
  fin: number;
}

/**
 * Segundo del clip en que acaba el gancho, contando como el motor: solo la voz (los silencios se cortan, con un hueco
 * de hasta 0,25 s) y acelerada (x1,08 si no se dice otra). Antes de ese segundo no puede haber gráficos (el motor los quitaría).
 */
export function finDelGanchoEnClip(palabras: Palabra[], durGancho: number, velocidad = 1.08): number {
  let voz = 0;
  for (let i = 0; i < palabras.length; i++) {
    const p = palabras[i];
    voz += Math.max(0, p.fin - p.inicio) + (i > 0 ? Math.min(0.25, Math.max(0, p.inicio - palabras[i - 1].fin)) : 0);
    if (voz / velocidad >= durGancho) return p.fin;
  }
  return palabras.length ? palabras[palabras.length - 1].fin : 0;
}

/** El prompt para Claude: transcripción con tiempos, los tipos que usa el estilo, el ritmo y desde cuándo. */
export function promptGraficos(g: { cada_s: number; tipos: string[]; destacar?: string }, palabras: Palabra[], duracion: number, desde = 2): string {
  const tipos = g.tipos.filter((t): t is TipoGrafico => (TIPOS_GRAFICO as readonly string[]).includes(t));
  return [
    "Eres editor de reels verticales (1080×1920) que retienen: pones gráficos animados que subrayan lo que dice la persona.",
    `Clip de ${duracion.toFixed(1)} s. Transcripción (segundo y palabra):`,
    palabras.map((p) => `[${p.inicio.toFixed(2)}] ${p.texto}`).join(" ").slice(0, 8000),
    "",
    "Tipos de gráfico que usa este estilo (solo estos):",
    ...tipos.map((t) => `- ${t}: ${QUE_ES[t]} Campos: ${Object.entries(CAMPOS[t]).map(([c, n]) => `${c} (≤ ${n})`).join(", ")}${t === "dato" ? ", valor (número)" : ""}${t === "lista" ? ", items (2–4, ≤ 40)" : ""}${t === "objeto3d" ? ", objeto (de la lista). Encajan así: dinero → monedas, logro o ganar → trofeo, idea → bombilla, crecer o lanzar → cohete, sí/bien → check, no/mal → cruz, gratis o regalo → regalo, información o contenido → carpeta, amor o familia → corazon, energía o rapidez → rayo, tiempo → reloj, trabajo o empleo → maletin, lo mejor o calidad → estrella, crecer o subir → flecha, seguridad o secreto → candado, anunciar o gritar → megafono, objetivo o meta → diana, hogar o casa → casa" : ""}.`),
    "",
    "Reglas:",
    '1. Devuelve SOLO un JSON: {"graficos": [{"tipo", "t", "dur", …campos}]}.',
    `2. Como mucho uno cada ${g.cada_s} s, sin que se pisen; ninguno antes del segundo ${desde.toFixed(1)} (va el gancho) ni en los 5 últimos (va el cierre).`,
    "3. `t` = el segundo en que la persona dice lo que el gráfico subraya (de la transcripción); `dur` de 1,2 a 5 s.",
    "4. Los textos salen de lo que DICE la persona, en su idioma, cortos y con gancho. No inventes datos: `dato` solo con un número que diga.",
    `5. Pon unos ${Math.max(1, Math.floor((duracion - desde - 5) / g.cada_s))} gráficos (el reel tiene que tener ritmo) y usa cada tipo de la lista al menos una vez si encaja con lo que dice. No repitas el mismo tipo dos veces seguidas.`,
    ...(g.destacar && tipos.includes(g.destacar as TipoGrafico) ? [`6. Este estilo destaca un tipo: al menos la mitad de los gráficos tienen que ser «${g.destacar}» (ese sí puede repetirse, con contenido distinto cada vez).`] : []),
  ].join("\n");
}

export function leerPalabras(ruta: string): Palabra[] {
  try {
    const p = (JSON.parse(fs.readFileSync(ruta, "utf8")) as { palabras?: unknown }).palabras;
    return Array.isArray(p) ? (p as Palabra[]).filter((x) => typeof x?.texto === "string" && numero(x.inicio) && numero(x.fin)) : [];
  } catch {
    return [];
  }
}

/**
 * Antes del render (trabajo reelkit): si el spec trae `graficos` y aún no `graficos_clip`, Claude elige los del clip y
 * se escriben en el mismo spec. Devuelve un aviso si no se pudo (el reel sale sin gráficos; la edición no falla).
 */
export async function planificarGraficos(
  db: Database.Database,
  ids: { marca_id: string; persona_id: string },
  rutaSpec: string | undefined,
  rutaTranscripcion: string | undefined,
  trabajo_id = "graficos",
): Promise<{ aviso: string | null; entradas: Record<string, string> }> {
  const nada = { aviso: null, entradas: {} };
  if (!rutaSpec || !rutaTranscripcion) return nada;
  let spec: Obj;
  try {
    spec = JSON.parse(fs.readFileSync(rutaSpec, "utf8")) as Obj;
  } catch {
    return nada;
  }
  // Una edición que parte de otra (chat) ya trae los gráficos: se vuelven a pasar los vídeos de sus objetos 3D.
  if (Array.isArray(spec.graficos_clip)) return { aviso: null, entradas: objetosYaHechos(spec.graficos_clip) };
  if (!objeto(spec.graficos)) return nada;
  const e: string[] = [];
  validarGraficosEstilo(spec.graficos, e);
  if (e.length) return nada;
  const g = spec.graficos as { cada_s: number; tipos: string[] };
  // objeto3d solo si Blender puede hacerlos (y nunca en simulación: Blender tarda y no hace falta para probar).
  const tipos = g.tipos.filter((t) => t !== "objeto3d" || (hayBlender() && !simulando()));
  if (!tipos.length) return nada;
  const palabras = leerPalabras(rutaTranscripcion);
  if (!palabras.length) return nada;
  const duracion = Math.max(...palabras.map((p) => p.fin));
  const hook = objeto(spec.hook) ? spec.hook : null;
  const desde = Math.max(1, hook ? finDelGanchoEnClip(palabras, numero(hook.dur) ? hook.dur : 2) + 0.3 : 1);
  const destacar = typeof (spec.graficos as Obj).destacar === "string" ? ((spec.graficos as Obj).destacar as string) : undefined;
  const prompt = promptGraficos({ cada_s: g.cada_s, tipos, destacar }, palabras, duracion, desde);
  // Ritmo mínimo (revisión del primer reel real, 14-dic): con menos de la mitad de los pedidos el reel se queda muerto;
  // se reintenta pidiendo más y se usa la respuesta más completa.
  const objetivo = Math.max(1, Math.floor((duracion - desde - 5) / g.cada_s));
  const minimo = Math.max(1, Math.ceil(objetivo / 2));
  let errores: string[] = [];
  let mejor: GraficoClip[] = [];
  for (let intento = 0; intento < 2; intento++) {
    const p = intento === 0 ? prompt : `${prompt}\n\nTu respuesta anterior no valía:\n${errores.map((x) => `- ${x}`).join("\n")}\nDevuelve el JSON completo otra vez.`;
    try {
      const r = await pedirJsonAClaude(db, ids, "estilos.graficos", p, {});
      const { lista, errores: malos } = limpiarGraficosClip(r.graficos, tipos, duracion);
      if (lista.length > mejor.length) mejor = lista;
      if (mejor.length >= minimo) break;
      errores = [...malos, `Pusiste ${lista.length} gráficos: pon al menos ${minimo} (unos ${objetivo}), repartidos por todo el clip.`];
    } catch (err) {
      errores = [err instanceof Error ? err.message : String(err)];
    }
  }
  if (mejor.length) {
    const { lista: final, entradas } = await hacerObjetos3d(mejor, spec, rutaSpec, { trabajo_id, marca_id: ids.marca_id });
    if (!final.length) return { aviso: "No se pudieron hacer los gráficos de este clip: el reel sale sin ellos.", entradas: {} };
    fs.writeFileSync(rutaSpec, JSON.stringify({ ...spec, graficos_clip: final }, null, 2));
    return { aviso: null, entradas };
  }
  // Diseño 2026-12-18 §1: sin gráficos de Claude, los de las reglas (nunca objeto3d: no hace falta Blender).
  const cta = objeto(spec.cta) && typeof spec.cta.keyword === "string" && spec.cta.keyword !== "PALABRA" ? spec.cta.keyword : undefined;
  const porReglas = limpiarGraficosClip(graficosPorReglas(palabras, tipos, g.cada_s, desde, duracion, cta), tipos, duracion).lista;
  if (porReglas.length) {
    fs.writeFileSync(rutaSpec, JSON.stringify({ ...spec, graficos_clip: porReglas }, null, 2));
    return { aviso: "Los gráficos de este clip los puso Maestria sin Claude.", entradas: {} };
  }
  return { aviso: "No se pudieron elegir los gráficos de este clip: el reel sale sin ellos.", entradas: {} };
}

const HEX = /^#[0-9a-fA-F]{6}$/;

/** Hace con Blender los objeto3d de la lista (con los colores de spec.brand) y los deja junto al spec; quita los que fallen. */
async function hacerObjetos3d(lista: GraficoClip[], spec: Obj, rutaSpec: string, ids: { trabajo_id: string; marca_id: string }): Promise<{ lista: GraficoClip[]; entradas: Record<string, string> }> {
  if (!lista.some((x) => x.tipo === "objeto3d")) return { lista, entradas: {} };
  const b = objeto(spec.brand) ? spec.brand : {};
  const color = (k: string, d: string) => (typeof b[k] === "string" && HEX.test(b[k] as string) ? (b[k] as string) : d);
  const colores = { accent: color("accent", "#1F7AF5"), good: color("good", "#16A34A"), bad: color("bad", "#E5322D") };
  const dir = path.join(path.dirname(rutaSpec), "3d");
  const final: GraficoClip[] = [];
  const entradas: Record<string, string> = {};
  let n = 0;
  for (const x of lista) {
    if (x.tipo !== "objeto3d") {
      final.push(x);
      continue;
    }
    try {
      const hecho = await objeto3dDeBlender(String(x.objeto), colores, ids);
      if (!hecho) continue;
      fs.mkdirSync(dir, { recursive: true });
      const destino = path.join(dir, `obj3d_${n}.webm`);
      fs.copyFileSync(hecho, destino);
      entradas[`obj3d_${n}`] = destino;
      final.push({ ...x, archivo: `assets/3d/obj3d_${n}.webm`, origen: destino });
      n++;
    } catch {
      // Blender falló con este objeto: se quita y los demás gráficos siguen
    }
  }
  return { lista: final, entradas };
}

function objetosYaHechos(lista: unknown[]): Record<string, string> {
  const raiz = path.resolve(carpetaDatos()) + path.sep;
  const out: Record<string, string> = {};
  for (const x of lista) {
    if (!objeto(x) || x.tipo !== "objeto3d" || typeof x.archivo !== "string" || typeof x.origen !== "string") continue;
    const m = /^assets\/3d\/(obj3d_\d{1,2})\.webm$/.exec(x.archivo);
    const origen = path.resolve(x.origen);
    if (m && origen.startsWith(raiz) && fs.existsSync(origen)) out[m[1]] = origen;
  }
  return out;
}
