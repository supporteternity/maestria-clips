// Estado de una publicación ya enviada a Zernio (ensayo real R3-11, hallazgos 1–3 del informe 32 §10).
// - aplicarEstadoPost: lo que dice Zernio de una `pendiente` → publicada (con la hora real) o fallida (con su motivo).
// - seguirPublicacion: tras publicar, si Zernio aún la tiene en curso («publishing»), la consulta a los pocos segundos
//   en vez de esperar a la lectura horaria. Nunca lanza: si no hay respuesta, la lectura horaria la recoge.
import type Database from "better-sqlite3";
import { leerSecreto, simulando } from "./conexiones";
import { ahoraIso } from "./fechas";
import { registrarError } from "./registro";
import { alQuedarFallida, alQuedarPublicada } from "./central/bandeja";
import { crearClienteZernio, horaPublicacion, type PostZernio } from "@/integraciones/zernio/cliente";
import type { Fetch } from "@/integraciones/comun/http";

type Ids = { marca_id: string; persona_id: string };
export type EstadoSeguido = "pendiente" | "publicada" | "fallida";

/** Esperas (en ms) entre consultas tras publicar: unos 4 minutos en total. */
export const ESPERAS_SEGUIMIENTO_MS = [5_000, 15_000, 30_000, 60_000, 120_000];

/**
 * Aplica a una publicación `pendiente` lo que dice Zernio. Devuelve el estado nuevo, o null si no cambia
 * (programada, en cola, publicándose). `sitio`: dónde queda el error en Logs si falló.
 */
export function aplicarEstadoPost(db: Database.Database, ids: Ids, publicacionId: string, post: PostZernio, sitio: string): "publicada" | "fallida" | null {
  const t = ahoraIso();
  const fallos = (post.platforms ?? []).filter((x) => x.status === "failed");
  if (post.status === "failed" || post.status === "partial" || fallos.length) {
    const motivo = fallos.map((x) => `${x.platform ?? "?"}: ${x.errorMessage ?? "sin motivo"}`).join("; ") || `estado ${post.status}`;
    const e = registrarError(db, { ...ids, sitio, texto: `Zernio no pudo publicar ${post._id}: ${motivo}` });
    const antes = db.prepare("SELECT estado, publicada_en FROM publicacion WHERE id = ?").get(publicacionId) as { estado: string; publicada_en: string | null } | undefined;
    db.prepare("UPDATE publicacion SET estado = 'fallida', error_id = ?, actualizado_en = ? WHERE id = ?").run(e.id, t, publicacionId);
    alQuedarFallida(db, publicacionId, antes); // T4: si estaba en el central como programada, sube como fallida
    return "fallida";
  }
  if (post.status === "published") {
    const url = post.platforms?.find((x) => x.platformPostUrl)?.platformPostUrl ?? null; // mejoras 19-dic: enlace en recientes
    db.prepare("UPDATE publicacion SET estado = 'publicada', publicada_en = ?, url = COALESCE(?, url), error_id = NULL, actualizado_en = ? WHERE id = ?").run(horaPublicacion(post) ?? t, url, t, publicacionId);
    alQuedarPublicada(db, publicacionId); // v2 (B4): al central, solo en modo central
    return "publicada";
  }
  return null;
}

/** Sigue una publicación recién enviada hasta que Zernio diga publicada o fallida, o se acaben las esperas. */
export async function seguirPublicacion(
  db: Database.Database,
  ids: Ids,
  publicacionId: string,
  opciones: { fetch?: Fetch; simular?: boolean; esperas?: number[]; dormir?: (ms: number) => Promise<void> } = {},
): Promise<EstadoSeguido> {
  const simular = opciones.simular ?? simulando();
  const esperas = opciones.esperas ?? ESPERAS_SEGUIMIENTO_MS;
  const dormir = opciones.dormir ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms).unref?.()));
  const leer = () =>
    db.prepare("SELECT estado, zernio_post_id FROM publicacion WHERE id = ? AND eliminado_en IS NULL").get(publicacionId) as { estado: EstadoSeguido; zernio_post_id: string | null } | undefined;
  const zernio = crearClienteZernio({ clave: () => leerSecreto(db, ids.marca_id, "zernio"), simular, fetch: opciones.fetch });
  for (const ms of esperas) {
    const f = leer();
    if (!f || f.estado !== "pendiente" || !f.zernio_post_id) return f?.estado ?? "pendiente";
    await dormir(ms);
    try {
      const post = await zernio.obtenerPublicacion(f.zernio_post_id);
      const nuevo = post ? aplicarEstadoPost(db, ids, publicacionId, post, "publicar.seguimiento") : null;
      if (nuevo) return nuevo;
    } catch {
      // Sin respuesta ahora: se vuelve a probar en la siguiente espera; si no, la lectura horaria lo recoge.
    }
  }
  return leer()?.estado ?? "pendiente";
}
