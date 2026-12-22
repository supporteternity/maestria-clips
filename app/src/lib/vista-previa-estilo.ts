// D9 (20-dic): vista previa en vivo del estilo. Cada cambio del panel de ajustes (sin guardar) compone de nuevo la muestra del
// estilo con motores/reelkit/vista_previa.py (build del kit, sin render: tarda poco) en datos/vistas-previas/<estilo>/<clave>/,
// y <hyperframes-player> la carga desde GET /api/estilos/:id/vista-previa/<clave>/index.html. El spec del estilo no cambia.
import fs from "node:fs";
import path from "node:path";
import { spawn, type ChildProcess } from "node:child_process";
import type Database from "better-sqlite3";
import { ErrorApiLocal } from "./api";
import { carpetaDatos } from "./base";
import { aplicarAjustes } from "./ajustes-estilo";
import { aplicarBranding, leerBranding } from "./branding";
import { carpetaDeEstilo, faltanParaValidar } from "./estilos";
import { finDelGanchoEnClip, graficosPorReglas, leerPalabras, limpiarGraficosClip, validarGraficosEstilo } from "./graficos";
import { lanzamientoMotor, matarGrupo, raizProyecto } from "./motores";
import { nuevoId } from "./ulid";

/** Navegador 21-dic (6): con el equipo muy cargado 60 s no bastaban. MCLIPS_VISTA_PREVIA_MAX_MS, para las pruebas. */
const tiempoMaxMs = () => Number(process.env.MCLIPS_VISTA_PREVIA_MAX_MS) || 180_000;
/** La composición en curso de cada estilo: al pedir otra, la anterior sobra y se para con todo su grupo de procesos. */
const enCurso = new Map<string, ChildProcess>();
/** AV-2: las que paró otra petición del mismo estilo (otra pestaña): no fallaron, se rechazan aparte. */
const reemplazadas = new WeakSet<ChildProcess>();
class Reemplazada extends Error {}
class Lenta extends Error {}

function componer(estilo_id: string, args: string[]): Promise<void> {
  const anterior = enCurso.get(estilo_id);
  if (anterior?.pid) {
    reemplazadas.add(anterior);
    matarGrupo(anterior.pid, "SIGTERM");
  }
  const l = lanzamientoMotor();
  return new Promise((bien, mal) => {
    const hijo = spawn(l.programa, args, { detached: l.detached, windowsHide: true, stdio: ["ignore", "ignore", "pipe"] });
    enCurso.set(estilo_id, hijo);
    let errores = "";
    hijo.stderr?.on("data", (d: Buffer) => { errores = (errores + d.toString()).slice(-4000); });
    let agotada = false;
    const reloj = setTimeout(() => {
      agotada = true;
      if (hijo.pid) matarGrupo(hijo.pid, "SIGKILL");
    }, tiempoMaxMs());
    const acabar = (e?: Error) => {
      clearTimeout(reloj);
      if (enCurso.get(estilo_id) === hijo) enCurso.delete(estilo_id);
      // Solo si además falló: la que ya había salido bien (solo faltaba su «close») vale.
      if (e && reemplazadas.has(hijo)) mal(new Reemplazada());
      else if (e && agotada) mal(new Lenta());
      else if (e) mal(e);
      else bien();
    };
    hijo.on("error", (e) => acabar(e));
    hijo.on("close", (codigo) => acabar(codigo === 0 ? undefined : new Error(errores.trim().split("\n").pop() || `código ${codigo}`)));
  });
}
const CLAVE = /^[0-9A-Z]{26}$/; // nuevoId: ordena por fecha, así «la más nueva» es la mayor
const SEGMENTO = /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}$/; // ni «..», ni «/», ni nada raro: lo que escribe el kit
/** Lo que se sirve del repo (motores/comun/vendor/hyperframes-player) en lugar de la carpeta. */
const VENDOR = new Set(["hyperframes-player.global.js", "hyperframe.runtime.iife.js"]);

type Obj = Record<string, unknown>;
const objeto = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);

/**
 * Auditoría 21-dic: en la cola los gráficos del clip los elige Claude (planificarGraficos), así que la vista previa salía
 * siempre sin ellos y tocar «Gráficos», «cada X s», «Versus» o «Trazo» no cambiaba nada. Aquí, los de las reglas (sin
 * Claude ni red, y nunca objeto3d: pide Blender) sobre la transcripción de la muestra, como hace la cola sin Claude.
 */
function conGraficosPorReglas(spec: Obj, carpeta: string): Obj {
  const g = spec.graficos;
  if (!objeto(g) || Array.isArray(spec.graficos_clip)) return spec;
  const e: string[] = [];
  validarGraficosEstilo(g, e);
  if (e.length) return spec;
  const tipos = (g.tipos as string[]).filter((t) => t !== "objeto3d");
  const palabras = leerPalabras(path.join(carpeta, "transcripcion.json"));
  if (!tipos.length || !palabras.length) return spec;
  const duracion = Math.max(...palabras.map((p) => p.fin));
  const hook = objeto(spec.hook) ? spec.hook : null;
  // La muestra va sin acelerar ni recortar (vista_previa.py): el gancho acaba a velocidad 1.
  const desde = Math.max(1, hook ? finDelGanchoEnClip(palabras, typeof hook.dur === "number" ? hook.dur : 2, 1) + 0.3 : 1);
  const cta = objeto(spec.cta) && typeof spec.cta.keyword === "string" && spec.cta.keyword !== "PALABRA" ? spec.cta.keyword : undefined;
  const lista = limpiarGraficosClip(graficosPorReglas(palabras, tipos, g.cada_s as number, desde, duracion, cta), tipos, duracion).lista;
  return lista.length ? { ...spec, graficos_clip: lista } : spec;
}

const noEncontrado = () => new ErrorApiLocal("no_encontrado", "No existe ese estilo.", 404, { mensaje_en: "That style doesn't exist." });
const carpetaDeVistas = (estilo_id: string) => path.join(carpetaDatos(), "vistas-previas", estilo_id);

/** AV-2 (navegador 21-dic): la composición en curso de cada estilo y la receta con la que se pidió. Otra pestaña con los
 * mismos ajustes la comparte en vez de matarla (si no, las dos se reemplazaban una a otra y una se quedaba sin vista). */
const pedidasEnCurso = new Map<string, { receta: string; promesa: Promise<{ url: string }> }>();

/** Compone la vista previa con los ajustes pedidos (como PUT /ajustes) y devuelve su URL. Solo guarda la última del estilo. */
export async function crearVistaPrevia(db: Database.Database, marca_id: string, estilo_id: string, pedido: Record<string, unknown>): Promise<{ url: string }> {
  const carpeta = carpetaDeEstilo(db, marca_id, estilo_id);
  if (!carpeta) throw noEncontrado();
  let spec: Record<string, unknown>;
  try {
    spec = JSON.parse(fs.readFileSync(path.join(carpeta, "spec.json"), "utf8")) as Record<string, unknown>;
  } catch {
    throw new ErrorApiLocal("spec_ilegible", "La receta del estilo (spec.json) está dañada.", 409, { mensaje_en: "The style's recipe (spec.json) is damaged." });
  }
  const r = aplicarAjustes(spec, pedido);
  if (!r.ok) throw new ErrorApiLocal("datos_invalidos", r.errores[0].mensaje, 400, { mensaje_en: r.errores[0].mensaje_en, campo: r.errores[0].campo });
  if (faltanParaValidar(carpeta).some((a) => a !== "spec.json")) {
    throw new ErrorApiLocal("sin_muestra", "Este estilo no tiene un vídeo de muestra con el que verlo en vivo.", 409, { mensaje_en: "This style has no sample video to preview it live." });
  }
  // Como la validación (encolarValidacion): la prueba sale con los colores y la letra de Mi marca si el estilo los pide.
  const receta = JSON.stringify(conGraficosPorReglas(aplicarBranding(r.spec, leerBranding(marca_id)), carpeta));
  const igual = pedidasEnCurso.get(estilo_id);
  if (igual?.receta === receta) return igual.promesa;
  const promesa = componerVista(estilo_id, carpeta, receta);
  pedidasEnCurso.set(estilo_id, { receta, promesa });
  try {
    return await promesa;
  } finally {
    if (pedidasEnCurso.get(estilo_id)?.promesa === promesa) pedidasEnCurso.delete(estilo_id);
  }
}

async function componerVista(estilo_id: string, carpeta: string, receta: string): Promise<{ url: string }> {
  const clave = nuevoId();
  const destino = path.join(carpetaDeVistas(estilo_id), clave);
  fs.mkdirSync(destino, { recursive: true });
  fs.writeFileSync(path.join(destino, "spec.json"), receta);
  try {
    await componer(estilo_id, [path.join(raizProyecto(), "motores", "reelkit", "vista_previa.py"), carpeta, destino]);
  } catch (e) {
    fs.rmSync(destino, { recursive: true, force: true });
    if (e instanceof Reemplazada) {
      throw new ErrorApiLocal("vista_previa_reemplazada", "Otra petición de este estilo ha pedido una vista previa más nueva.", 409, { mensaje_en: "Another request for this style asked for a newer preview." });
    }
    if (e instanceof Lenta) {
      throw new ErrorApiLocal("vista_previa_lenta", "El equipo va muy cargado; la vista previa tarda demasiado. Prueba en un momento.", 503, { mensaje_en: "The computer is under heavy load; the preview is taking too long. Try again in a moment." });
    }
    // El detalle (puede llevar rutas del equipo) va al registro del servidor, no a la pantalla.
    console.error(`[vista-previa] ${estilo_id}: ${(e as Error).message}`);
    throw new ErrorApiLocal("vista_previa_fallida", "No se pudo preparar la vista previa.", 500, { mensaje_en: "The preview could not be prepared." });
  }
  // Las anteriores sobran; las más nuevas no (si dos se piden a la vez, gana la última).
  for (const otra of fs.readdirSync(carpetaDeVistas(estilo_id))) if (otra < clave) fs.rmSync(path.join(carpetaDeVistas(estilo_id), otra), { recursive: true, force: true });
  return { url: `/api/estilos/${estilo_id}/vista-previa/${clave}/index.html` };
}

/**
 * La ruta absoluta del archivo pedido (segmentos tras /vista-previa/), o null. Nunca sale de la carpeta de la vista previa:
 * cada segmento se filtra y, ya resuelta, la ruta real (sin enlaces) tiene que seguir dentro y ser un archivo normal.
 */
export function archivoDeVistaPrevia(db: Database.Database, marca_id: string, estilo_id: string, ruta: string[]): string | null {
  if (!carpetaDeEstilo(db, marca_id, estilo_id)) return null;
  const ultimo = ruta[ruta.length - 1];
  if ((ruta.length === 1 || (ruta.length === 2 && CLAVE.test(ruta[0]))) && VENDOR.has(ultimo)) {
    return path.join(raizProyecto(), "motores", "comun", "vendor", "hyperframes-player", ultimo);
  }
  const [clave, ...resto] = ruta;
  if (!CLAVE.test(clave ?? "") || !resto.length || !resto.every((s) => SEGMENTO.test(s))) return null;
  try {
    const base = fs.realpathSync(path.join(carpetaDeVistas(estilo_id), clave));
    const pedido = path.join(base, ...resto);
    const real = fs.realpathSync(pedido);
    if (real !== pedido || !real.startsWith(base + path.sep) || !fs.lstatSync(real).isFile()) return null;
    return real;
  } catch {
    return null;
  }
}
