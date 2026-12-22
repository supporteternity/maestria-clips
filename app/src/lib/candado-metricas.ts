// B5: candado `<datos>/metricas.candado` para que la app abierta y la medición con la app cerrada (LaunchAgent) no lean
// las métricas a la vez. Dentro va `{ pid, desde }`. Uno de un proceso muerto o de más de 30 min se borra y se reintenta
// una vez; si no, la pasada se salta (la cadencia la retoma en la siguiente).
import fs from "node:fs";

export const CADUCA_MS = 30 * 60_000;

function abandonado(ruta: string, ahora: number): boolean {
  let o: { pid?: unknown; desde?: unknown };
  try {
    o = JSON.parse(fs.readFileSync(ruta, "utf8"));
  } catch {
    // Vacío o a medio escribir: solo se da por abandonado si el archivo es viejo (el otro puede estar escribiéndolo).
    try {
      return ahora - fs.statSync(ruta).mtimeMs > CADUCA_MS;
    } catch {
      return true; // ya no existe
    }
  }
  const desde = typeof o.desde === "string" ? Date.parse(o.desde) : NaN;
  if (!Number.isFinite(desde) || ahora - desde > CADUCA_MS) return true;
  if (typeof o.pid !== "number") return true;
  try {
    process.kill(o.pid, 0);
    return false;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "ESRCH"; // EPERM: vive, pero es de otro usuario
  }
}

/** Toma el candado y devuelve con qué soltarlo, o null si otro lo tiene. */
export function tomarCandado(ruta: string, ahora: number = Date.now()): (() => void) | null {
  const contenido = JSON.stringify({ pid: process.pid, desde: new Date(ahora).toISOString() });
  for (let intento = 0; intento < 2; intento++) {
    try {
      fs.writeFileSync(ruta, contenido, { flag: "wx" });
      return () => {
        try {
          if (fs.readFileSync(ruta, "utf8") === contenido) fs.unlinkSync(ruta);
        } catch {
          /* ya no está: nada que soltar */
        }
      };
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
      if (intento > 0 || !abandonado(ruta, ahora)) return null;
      try {
        fs.unlinkSync(ruta);
      } catch {
        /* otro lo borró antes: se reintenta igual */
      }
    }
  }
  return null;
}
