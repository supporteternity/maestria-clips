// Trabajos de fondo del modo central (los arranca instrumentation.ts): vaciar la bandeja cada 60 s (B4), atender los
// encargos de la persona cada 30 s (B5) y bajar las cuentas del cliente activo cada 5 min (F3a). En modo local no hacen nada. Nunca lanzan: un fallo se reintenta en la siguiente.
import type Database from "better-sqlite3";
import { hayCentral } from "./config";
import { tokenCentralDeAlguna, tokensCentralPorPersona } from "./sesion-central";
import { vaciarBandeja } from "./bandeja";
import { atenderEncargos } from "./encargos";
import { pasadaCuentas } from "./cuentas-central";

export { pasadaCuentas };

export const CADA_BANDEJA_MS = 60_000;
export const CADA_ENCARGOS_MS = 30_000;
export const CADA_CUENTAS_MS = 5 * 60_000;

/** Una pasada de la bandeja con el token de cada persona con sesión (D3-2); null si no toca (modo local o sin sesión). */
export async function pasadaBandeja(db: Database.Database): Promise<{ enviadas: number; fallidas: number } | null> {
  if (!hayCentral()) return null;
  const sesion = await tokenCentralDeAlguna(db);
  if (!sesion) return null;
  return vaciarBandeja(db, sesion.token, await tokensCentralPorPersona(db));
}

/** Una pasada de encargos por cada persona con sesión en este equipo (cada una, los suyos); null si no toca. */
export async function pasadaEncargos(db: Database.Database): Promise<number | null> {
  if (!hayCentral()) return null;
  const tokens = await tokensCentralPorPersona(db);
  if (!tokens.size) return null;
  let atendidos = 0;
  for (const token of tokens.values()) atendidos += await atenderEncargos(db, token);
  return atendidos;
}

// En globalThis, como la base: instrumentation y las rutas (unirme, preparar…) pueden llevar cada una su copia del módulo
// y, con la lista en el módulo, la segunda arrancaba otro juego de pasadas (auditoría 20-dic).
const g = globalThis as { [k: symbol]: NodeJS.Timeout[] | undefined };
const CLAVE = Symbol.for("mclips.central.temporizadores");
const temporizadores = (g[CLAVE] ??= []);

/** Arranca las pasadas de fondo (una vez). Devuelve false en modo local. */
export function iniciarCentral(o: { db: () => Database.Database }): boolean {
  if (!hayCentral() || temporizadores.length) return false;
  const seguro = (f: () => Promise<unknown>) => () => void f().catch((e) => console.error("[mclips] central:", e));
  temporizadores.push(setInterval(seguro(() => pasadaBandeja(o.db())), CADA_BANDEJA_MS));
  temporizadores.push(setInterval(seguro(() => pasadaEncargos(o.db())), CADA_ENCARGOS_MS));
  temporizadores.push(setInterval(seguro(() => pasadaCuentas(o.db())), CADA_CUENTAS_MS));
  for (const t of temporizadores) t.unref?.();
  return true;
}

/** Solo para pruebas. */
export function pararCentral(): void {
  for (const t of temporizadores) clearInterval(t);
  temporizadores.length = 0;
}
