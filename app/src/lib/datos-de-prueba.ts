// Blindaje de los servidores de prueba (15-dic). Un `next dev` sobre una copia de datos en el scratchpad, sin
// MCLIPS_SIMULAR=1, llamó a Zernio de verdad con la clave de la copia (el lector horario lee al arrancar). Regla: si la
// carpeta de datos está en una carpeta temporal del sistema y MCLIPS_SIMULAR no está puesta, el servidor se pone solo en
// simulación (lo heredan las rutas y los motores) y el lector horario no arranca. Con MCLIPS_SIMULAR=0 puesta a mano se
// permiten las llamadas reales a propósito. Los datos movidos a otro disco (FR-039) y los del 4317 no son temporales.
import os from "node:os";
import path from "node:path";

const TEMPORALES = ["/tmp", "/private/tmp", "/var/folders", "/private/var/folders"];

function dentroDe(ruta: string, carpeta: string): boolean {
  const base = path.resolve(carpeta);
  return ruta === base || ruta.startsWith(base.endsWith(path.sep) ? base : base + path.sep);
}

export function enCarpetaTemporal(ruta: string, tmpdir: string = os.tmpdir()): boolean {
  const r = path.resolve(ruta);
  return [...TEMPORALES, tmpdir].some((c) => dentroDe(r, c));
}

export interface DecisionArranque {
  forzarSimulacion: boolean;
  lector: boolean;
  aviso?: string;
}

export function decidirArranque(entorno: NodeJS.ProcessEnv | Record<string, string | undefined>, tmpdir: string = os.tmpdir()): DecisionArranque {
  const datos = entorno.MCLIPS_DATOS;
  if (entorno.MCLIPS_SIMULAR !== undefined || !datos || !enCarpetaTemporal(datos, tmpdir)) return { forzarSimulacion: false, lector: true };
  return {
    forzarSimulacion: true,
    lector: false,
    aviso: `[mclips] Datos en una carpeta temporal (${datos}) y sin MCLIPS_SIMULAR: arranco en simulación (MCLIPS_SIMULAR=1) y sin lector horario, para no llamar a servicios reales con datos de prueba. Para llamadas reales a propósito, arranca con MCLIPS_SIMULAR=0.`,
  };
}
