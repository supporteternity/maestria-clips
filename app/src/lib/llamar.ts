// Llamadas de la interfaz a la API local. Devuelve siempre { datos } o { error } con el formato del contrato.
// Con la interfaz en inglés, el mensaje del error sale de `mensaje_en` o de su código (lib/errores-ui.ts, reglas 32 y 41).
import { idiomaGuardado, traducirError, type ErrorApi } from "./errores-ui";

export type Resultado<T> = { datos: T; error?: undefined; estado: number } | { datos?: undefined; error: ErrorApi; estado: number };

export async function llamar<T>(ruta: string, opciones: { metodo?: string; cuerpo?: unknown; signal?: AbortSignal } = {}): Promise<Resultado<T>> {
  try {
    const r = await fetch(ruta, {
      method: opciones.metodo ?? "GET",
      headers: opciones.cuerpo === undefined ? undefined : { "content-type": "application/json" },
      body: opciones.cuerpo === undefined ? undefined : JSON.stringify(opciones.cuerpo),
      credentials: "same-origin",
      cache: "no-store",
      signal: opciones.signal,
    });
    const json = await r.json().catch(() => null);
    if (!r.ok) {
      const error = json?.error ?? { codigo: "error_red", mensaje: `HTTP ${r.status}` };
      return { error: traducirError(error, idiomaGuardado(), ruta), estado: r.status };
    }
    return { datos: json as T, estado: r.status };
  } catch {
    return { error: { codigo: "error_red", mensaje: "" }, estado: 0 };
  }
}
