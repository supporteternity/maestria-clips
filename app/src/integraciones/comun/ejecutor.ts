// Ejecuta un programa local (claude, codex…) sin shell, con tiempo máximo. Inyectable en las pruebas.
// En Windows (F10) los .cmd de npm (codex.cmd, claude.cmd si vino por npm) se lanzan por cmd.exe con los argumentos
// escapados (plataforma.ts, comoLanzar). [sin probar en un PC real]
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import { comoLanzar, type OpcionesPlataforma } from './plataforma';

export interface ResultadoEjecucion {
  /** Código de salida; null si no llegó a terminar. */
  codigo: number | null;
  /** stdout + stderr, recortados. */
  salida: string;
  /** Solo stdout, recortado (los ejecutores falsos de las pruebas pueden no darlo: entonces vale `salida`). */
  stdout?: string;
  /** Solo stderr, recortado. */
  stderr?: string;
  fallo?: 'no_instalado' | 'tiempo' | 'otro';
}

/** `maxBuffer`: bytes de salida como máximo (1 MB si no se dice); el DOM de una página web puede pasar de eso.
 *  `alStdout`: cada trozo de stdout según llega (chat en vivo); el resultado final sigue trayendo la salida entera. */
export type Ejecutor = (
  programa: string,
  args: string[],
  opciones?: { timeoutMs?: number; maxBuffer?: number; alStdout?: (trozo: string) => void },
) => Promise<ResultadoEjecucion>;

const esArchivo = (ruta: string) => {
  try {
    return fs.statSync(ruta).isFile();
  } catch {
    return false;
  }
};

/** El ejecutor real; plataforma, entorno y `existe` solo se cambian en las pruebas (simular Windows). */
export const crearEjecutorReal = (o: OpcionesPlataforma & { existe?: (ruta: string) => boolean } = {}): Ejecutor => (programa, args, opciones = {}) =>
  new Promise((resolve) => {
    const l = comoLanzar(programa, args, { ...o, existe: o.existe ?? esArchivo });
    // stdin se cierra al momento: sin eso, `claude -p` espera 3 s a una entrada que nunca llega («no stdin data received in 3s»).
    const hijo = execFile(
      l.archivo,
      l.args,
      {
        timeout: opciones.timeoutMs ?? 15_000,
        maxBuffer: opciones.maxBuffer ?? 1024 * 1024,
        windowsHide: true,
        shell: false,
        ...(l.windowsVerbatimArguments ? { windowsVerbatimArguments: true } : {}),
      },
      (err, stdout, stderr) => {
        const out = `${stdout ?? ''}`.trim();
        const errTexto = `${stderr ?? ''}`.trim();
        const salida = `${stdout ?? ''}${stderr ?? ''}`.trim();
        const partes = { salida, stdout: out, stderr: errTexto };
        if (!err) return resolve({ codigo: 0, ...partes });
        const e = err as NodeJS.ErrnoException & { killed?: boolean; signal?: string | null; code?: number | string };
        if (e.code === 'ENOENT') return resolve({ codigo: null, salida: '', stdout: '', stderr: '', fallo: 'no_instalado' });
        if (e.killed || e.signal === 'SIGTERM') return resolve({ codigo: null, ...partes, fallo: 'tiempo' });
        if (typeof e.code === 'number') return resolve({ codigo: e.code, ...partes });
        resolve({ codigo: null, ...partes, fallo: 'otro' });
      },
    );
    if (opciones.alStdout) hijo.stdout?.on('data', (d) => opciones.alStdout?.(String(d)));
    hijo.stdin?.end();
  });

export const ejecutorReal: Ejecutor = crearEjecutorReal();
