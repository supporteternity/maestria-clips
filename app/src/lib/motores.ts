// Ejecutor de motores (contracts/motores.md): crea datos/trabajos/<id>/, escribe entrada.json, lanza el motor
// de Python, sigue su progreso por la salida estándar y lee resultado.json. El motor nunca toca la base.
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { spawn, spawnSync } from "node:child_process";
import { carpetaDatos } from "./base";
import { esWindows, ordenParaPararArbol, programaPython, type OpcionesPlataforma } from "@/integraciones/comun/plataforma";
import type { EventoProgreso } from "@/contratos/tipos";

export class ErrorMotorApp extends Error {
  /** Los `datos` de resultado.json cuando el motor falla pero los escribe (motor carrusel: estado_carrusel tras el fallo). */
  public datos?: Record<string, unknown>;
  constructor(
    public codigo: string,
    mensaje: string,
    public detalle: string = "",
  ) {
    super(mensaje);
  }
}

export interface PedidoMotor {
  motor: string;
  trabajo_id: string;
  marca_id: string;
  /** clave → ruta absoluta del archivo. Se enlaza (o copia) dentro de la carpeta del trabajo con un nombre seguro. */
  entradas: Record<string, string>;
  opciones?: Record<string, unknown>;
  alProgreso?: (e: EventoProgreso) => void;
  /** Tiempo máximo del motor (por defecto MCLIPS_MOTOR_TIMEOUT_MS o 2 horas). Al pasarse se mata y el trabajo falla. */
  tiempoMaximoMs?: number;
  /** Subcarpeta dentro de la carpeta del trabajo (para lanzar un motor auxiliar dentro de otro trabajo). */
  subcarpeta?: string;
  /** Variables de entorno extra solo para esta ejecución (por ejemplo una clave de servicio descifrada). */
  entorno?: Record<string, string>;
}

export interface ArchivoMotor {
  /** Relativa a la carpeta del trabajo, como la escribe el motor. */
  ruta: string;
  ruta_absoluta: string;
  tipo: string;
  bytes: number;
}

export interface ResultadoMotor {
  estado: "ok";
  archivos: ArchivoMotor[];
  datos: Record<string, unknown>;
  avisos: string[];
  tiempos_s: Record<string, number>;
  carpeta: string;
}

const NOMBRE = /^[a-z][a-z0-9_]*$/; // objeto3d lleva un dígito (2026-12-14)
const NOMBRE_SUBCARPETA = /^[a-z0-9_]+$/;

const hijosVivos = new Set<number>();
let enganchado = false;
/** M5-3: cómo parar el motor en curso de cada trabajo (lo usa POST /api/trabajos/:id/cancelar).
 *  shortcut: uno por trabajo (el último lanzado); si un trabajo lanzara dos motores a la vez, un Set por trabajo. */
const paradas = new Map<string, () => void>();

/** Para el motor que esté corriendo para ese trabajo; false si no hay ninguno. El trabajo falla con «cancelado». */
export function cancelarMotor(trabajo_id: string): boolean {
  const parar = paradas.get(trabajo_id);
  if (!parar) return false;
  parar();
  return true;
}

/** Cómo se lanza un motor (F10): el Python del sistema y, salvo en Windows (sin grupos de procesos), en su propio grupo. */
export function lanzamientoMotor(o: OpcionesPlataforma = {}): { programa: string; detached: boolean } {
  return { programa: programaPython(o), detached: !esWindows(o.plataforma) };
}

export interface OpcionesMatar {
  plataforma?: NodeJS.Platform;
  matar?: (pid: number, senal: NodeJS.Signals) => void;
  ejecutarSync?: (archivo: string, args: string[]) => void;
}

/**
 * Para el motor y todo lo que haya lanzado (python y sus ffmpeg/whisper): en macOS/Linux, la señal a su grupo de
 * procesos; en Windows, «taskkill /T /F» del árbol (allí no hay grupos ni SIGTERM). Síncrono: sirve también al salir.
 */
export function matarGrupo(pid: number, senal: NodeJS.Signals, o: OpcionesMatar = {}): void {
  try {
    const orden = ordenParaPararArbol(pid, o.plataforma);
    if (orden) (o.ejecutarSync ?? ((a, args) => spawnSync(a, args, { windowsHide: true, stdio: "ignore", timeout: 10_000 })))(orden.archivo, orden.args);
    else (o.matar ?? process.kill)(-pid, senal);
  } catch {
    /* ya terminó */
  }
}

export function raizProyecto(): string {
  return process.env.MCLIPS_RAIZ || path.resolve(process.cwd(), "..");
}

/** Carpeta del trabajo dentro de datos/. */
export function carpetaTrabajo(trabajo_id: string): string {
  return path.join(carpetaDatos(), "trabajos", trabajo_id);
}

function extensionSegura(ruta: string): string {
  const e = path.extname(ruta).toLowerCase();
  return /^\.[a-z0-9]{1,8}$/.test(e) ? e : "";
}

function traerEntrada(origen: string, destino: string): void {
  fs.mkdirSync(path.dirname(destino), { recursive: true });
  fs.rmSync(destino, { force: true });
  try {
    fs.linkSync(origen, destino); // sin gastar disco si es el mismo volumen
  } catch {
    fs.copyFileSync(origen, destino);
  }
}

export async function ejecutarMotor(p: PedidoMotor): Promise<ResultadoMotor> {
  const raiz = raizProyecto();
  const script = path.join(raiz, "motores", p.motor, "ejecutar.py");
  if (!NOMBRE.test(p.motor) || !fs.existsSync(script)) {
    throw new ErrorMotorApp("motor_desconocido", `No existe el motor «${p.motor}».`);
  }
  if (p.subcarpeta !== undefined && !NOMBRE_SUBCARPETA.test(p.subcarpeta)) throw new ErrorMotorApp("entrada_invalida", "El nombre de la subcarpeta no es válido.");
  const carpeta = p.subcarpeta ? path.join(carpetaTrabajo(p.trabajo_id), p.subcarpeta) : carpetaTrabajo(p.trabajo_id);
  const entradas: Record<string, string> = {};
  for (const [clave, origen] of Object.entries(p.entradas)) {
    if (!NOMBRE.test(clave)) throw new ErrorMotorApp("entrada_invalida", `El nombre de entrada «${clave}» no es válido.`);
    if (!fs.existsSync(origen) || !fs.statSync(origen).isFile()) {
      throw new ErrorMotorApp("entrada_falta", "No encuentro uno de los archivos que el motor necesita. Puede que se haya movido o borrado.", `entrada ${clave}: ${origen}`);
    }
    const relativa = `entrada/${clave}${extensionSegura(origen)}`;
    traerEntrada(origen, path.join(carpeta, relativa));
    entradas[clave] = relativa;
  }
  fs.mkdirSync(carpeta, { recursive: true });
  fs.rmSync(path.join(carpeta, "resultado.json"), { force: true });
  const rutaEntrada = path.join(carpeta, "entrada.json");
  fs.writeFileSync(
    rutaEntrada,
    JSON.stringify({ version_contrato: 1, trabajo_id: p.trabajo_id, motor: p.motor, marca_id: p.marca_id, entradas, opciones: p.opciones ?? {}, carpeta_salida: "salida/" }),
  );

  const lanzamiento = lanzamientoMotor();
  const hijo = spawn(lanzamiento.programa, [script, "--entrada", rutaEntrada], {
    cwd: raiz,
    env: { ...process.env, MCLIPS_DATOS: carpetaDatos(), ...p.entorno },
    stdio: ["ignore", "pipe", "pipe"],
    detached: lanzamiento.detached, // su propio grupo de procesos, para poder matarlo entero (en Windows, taskkill /T)
    windowsHide: true,
  });
  if (hijo.pid) {
    hijosVivos.add(hijo.pid);
    if (!enganchado) {
      enganchado = true;
      process.on("exit", () => hijosVivos.forEach((pid) => matarGrupo(pid, "SIGKILL"))); // si la app se cierra no quedan motores huérfanos
    }
  }
  const limite = p.tiempoMaximoMs ?? (Number(process.env.MCLIPS_MOTOR_TIMEOUT_MS) || 2 * 60 * 60_000);
  let seColgo = false;
  let cancelado = false;
  const parar = () => {
    if (hijo.pid) {
      matarGrupo(hijo.pid, "SIGTERM");
      setTimeout(() => hijo.pid && matarGrupo(hijo.pid, "SIGKILL"), 3000).unref();
    }
  };
  const reloj = setTimeout(() => {
    seColgo = true;
    parar();
  }, limite);
  const cancelar = () => {
    cancelado = true;
    parar();
  };
  paradas.set(p.trabajo_id, cancelar);
  let cola = "";
  hijo.stderr.on("data", (d: Buffer) => {
    cola = (cola + d.toString("utf8")).slice(-2000);
  });
  readline.createInterface({ input: hijo.stdout }).on("line", (linea) => {
    try {
      const e = JSON.parse(linea) as Partial<EventoProgreso>;
      if (typeof e.progreso === "number" && typeof e.paso === "string") p.alProgreso?.({ progreso: e.progreso, paso: e.paso });
    } catch {
      /* línea que no es un evento: se ignora */
    }
  });
  const codigoSalida = await new Promise<number | null>((resolver, rechazar) => {
    hijo.once("error", (e: NodeJS.ErrnoException) =>
      rechazar(
        e.code === "ENOENT"
          ? new ErrorMotorApp("python_falta", "No encuentro Python en este equipo. Vuelve a ejecutar el instalador.", String(e.message))
          : new ErrorMotorApp("motor_no_arranca", "No se pudo arrancar el motor.", String(e.message)),
      ),
    );
    hijo.once("close", (c) => resolver(c));
  }).finally(() => {
    clearTimeout(reloj);
    if (paradas.get(p.trabajo_id) === cancelar) paradas.delete(p.trabajo_id);
    if (hijo.pid) hijosVivos.delete(hijo.pid);
  });
  if (cancelado) throw new ErrorMotorApp("cancelado", "Cancelaste el trabajo.", "cancelado por la persona");
  if (seColgo) {
    throw new ErrorMotorApp("motor_colgado", "El motor tardó demasiado y se ha cancelado. Prueba con un vídeo más corto o vuelve a intentarlo.", `más de ${Math.round(limite / 1000)} s`);
  }

  const rutaResultado = path.join(carpeta, "resultado.json");
  let resultado: Record<string, any>;
  try {
    resultado = JSON.parse(fs.readFileSync(rutaResultado, "utf8"));
  } catch {
    // M5-5 (regla 38): con el disco lleno el motor ni siquiera puede escribir resultado.json.
    if (/No space left on device|ENOSPC/.test(cola)) throw new ErrorMotorApp("sin_espacio", "No queda espacio en el disco: libera espacio o limpia lo publicado en Sistema.", cola.trim());
    throw new ErrorMotorApp("cierre_inesperado", "El motor se cerró sin dar resultado. Vuelve a intentarlo; si se repite, mira Logs → Errores.", `código de salida ${codigoSalida}: ${cola.trim()}`);
  }
  if (resultado.estado !== "ok") {
    const e = resultado.error ?? {};
    const error = new ErrorMotorApp(String(e.codigo ?? "fallo_motor"), String(e.mensaje ?? "El motor no pudo terminar."), String(e.detalle ?? ""));
    if (resultado.datos && typeof resultado.datos === "object") error.datos = resultado.datos;
    throw error;
  }
  const archivos: ArchivoMotor[] = (resultado.archivos ?? []).map((a: { ruta: string; tipo: string; bytes: number }) => {
    const absoluta = path.resolve(carpeta, a.ruta);
    if (!absoluta.startsWith(path.resolve(carpeta) + path.sep)) {
      throw new ErrorMotorApp("resultado_invalido", "El motor devolvió un archivo fuera de su carpeta.", a.ruta);
    }
    return { ruta: a.ruta, ruta_absoluta: absoluta, tipo: a.tipo, bytes: a.bytes };
  });
  return { estado: "ok", archivos, datos: resultado.datos ?? {}, avisos: resultado.avisos ?? [], tiempos_s: resultado.tiempos_s ?? {}, carpeta };
}
