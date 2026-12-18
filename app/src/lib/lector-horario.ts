// Lectura automática de métricas: una al arrancar (recupera lo atrasado de cuando la app estaba cerrada) y una por hora
// mientras la app esté abierta. Antes de leer repasa las publicaciones dudosas (Q2-2: pendientes sin id de Zernio).
// Un fallo queda en Logs → Errores y no se reintenta: se vuelve a intentar a la hora siguiente.
import type Database from "better-sqlite3";
import { leerMetricasAhora } from "./metricas";
import { resolverDudosas } from "./publicaciones";
import { registrarActividad, registrarError } from "./registro";

export const INTERVALO_MS = 3_600_000;

export interface LectorHorario {
  parar(): void;
}

interface Opciones {
  db: () => Database.Database;
  leer?: typeof leerMetricasAhora;
  resolver?: (db: Database.Database, ids: { marca_id: string; persona_id: string }) => Promise<{ halladas: string[]; fallidas: string[] }>;
  intervaloMs?: number;
}

// En `next dev` los módulos se recargan: el estado vive en globalThis para que no nazca un segundo temporizador.
const CLAVE = Symbol.for("mclips.lectorHorario");
type Global = typeof globalThis & { [CLAVE]?: LectorHorario };

export function olvidarLector(): void {
  delete (globalThis as Global)[CLAVE];
}

export function iniciarLectorHorario(opciones: Opciones): LectorHorario {
  const g = globalThis as Global;
  if (g[CLAVE]) return g[CLAVE];
  const leer = opciones.leer ?? leerMetricasAhora;
  const resolver = opciones.resolver ?? ((db: Database.Database, ids: { marca_id: string; persona_id: string }) => resolverDudosas(db, ids));
  let leyendo = false;

  // D3-4: todas las marcas (en central, una por cliente), cada una con una persona suya: la de una sesión del central con
  // ese cliente activo, si no la de su última publicación y, si no, la primera (v1: una marca y una persona).
  const marcasConPersona = (db: Database.Database) =>
    db
      .prepare(
        `SELECT m.id AS marca_id, COALESCE(
            (SELECT s.persona_id FROM sesion_central s JOIN persona p ON p.id = s.persona_id AND p.eliminado_en IS NULL
              WHERE s.cliente_activo = m.id ORDER BY s.persona_id LIMIT 1),
            (SELECT pu.persona_id FROM publicacion pu JOIN persona p ON p.id = pu.persona_id AND p.eliminado_en IS NULL
              WHERE pu.marca_id = m.id ORDER BY pu.id DESC LIMIT 1),
            (SELECT id FROM persona WHERE eliminado_en IS NULL ORDER BY id LIMIT 1)) AS persona_id
           FROM marca m WHERE m.eliminado_en IS NULL ORDER BY m.id`,
      )
      .all()
      .filter((f): f is { marca_id: string; persona_id: string } => !!(f as { persona_id: string | null }).persona_id);

  async function leerMarca(ids: { marca_id: string; persona_id: string }): Promise<void> {
    try {
      const db = opciones.db();
      // Q2-2: primero las dudosas (si aparece su id, la lectura de abajo ya la marca publicada). Si falla, se lee igual.
      let dudosas = { halladas: [] as string[], fallidas: [] as string[] };
      try {
        dudosas = await resolver(db, ids);
      } catch (e) {
        registrarError(db, { ...ids, sitio: "publicar.resolver_dudosas", texto: `No pude repasar las publicaciones dudosas: ${(e as Error).message}` });
      }
      const r = await leer(db, ids);
      // Regla 37: la lectura correcta queda en Logs → Actividad, hecha por el sistema (no por la persona).
      registrarActividad(db, {
        ...ids,
        quien: "sistema",
        tipo: "metricas.leer_horaria",
        donde: "lector horario",
        resultado: `ok: ${r.lecturas} lecturas, ${r.actualizadas} publicaciones actualizadas, ${r.sin_datos.length} sin datos${r.retiradas?.length ? `, ${r.retiradas.length} borradas en Instagram` : ""}${r.a_cero?.length ? `, ${r.a_cero.length} a 0 sin guardar` : ""}${dudosas.halladas.length ? `, ${dudosas.halladas.length} dudosas halladas en Zernio` : ""}${dudosas.fallidas.length ? `, ${dudosas.fallidas.length} dudosas pasadas a fallidas` : ""}`,
      });
    } catch (e) {
      try {
        registrarError(opciones.db(), { ...ids, sitio: "metricas.lector_horario", texto: `No se pudieron leer las métricas: ${(e as Error).message}` });
      } catch {
        /* sin base no hay dónde anotarlo; se vuelve a intentar a la hora siguiente */
      }
    }
  }

  async function leerUnaVez(): Promise<void> {
    if (leyendo) return;
    leyendo = true;
    try {
      // Sin cuenta no hay marcas ni personas: no se lee nada. Una marca que falla no corta las demás.
      for (const ids of marcasConPersona(opciones.db())) await leerMarca(ids);
    } catch {
      /* sin base: se vuelve a intentar a la hora siguiente */
    } finally {
      leyendo = false;
    }
  }

  const temporizador = setInterval(() => void leerUnaVez(), opciones.intervaloMs ?? INTERVALO_MS);
  temporizador.unref?.();
  void leerUnaVez();
  const lector: LectorHorario = {
    parar() {
      clearInterval(temporizador);
      if (g[CLAVE] === lector) delete g[CLAVE];
    },
  };
  g[CLAVE] = lector;
  return lector;
}
