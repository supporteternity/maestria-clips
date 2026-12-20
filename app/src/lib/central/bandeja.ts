// Bandeja hacia el central (B4). Lo local se escribe siempre primero; lo que va al central se encola aquí y se envía con
// upsert por id (mismo ULID que en local): reintentar o enviar dos veces nunca duplica (Review Focus 2 y 4).
import type Database from "better-sqlite3";
import { nuevoId } from "../ulid";
import { ahoraIso } from "../fechas";
import { hayCentral } from "./config";
import { crearClienteCentral } from "./cliente";
import { registrarError } from "../registro";
import type { TablaBandeja } from "./tipos";

/** Encola una fila para el central. En modo local no hace nada (la v1 no cambia). */
export function encolarCentral(db: Database.Database, tabla: TablaBandeja, fila: Record<string, unknown>): void {
  if (!hayCentral()) return;
  const ahora = ahoraIso();
  db.transaction(() => {
    // Upsert: solo vale la última copia. Si una vieja quedara pendiente (falló por la red), al reintentarla pisaría a la nueva.
    if (!SOLO_INSERTAR.has(tabla) && typeof fila.id === "string") {
      db.prepare("DELETE FROM bandeja_central WHERE tabla = ? AND json_valid(fila) AND json_extract(fila, '$.id') = ?").run(tabla, fila.id);
    }
    db.prepare("INSERT INTO bandeja_central (id, tabla, fila, intentos, creado_en, actualizado_en) VALUES (?, ?, ?, 0, ?, ?)").run(nuevoId(), tabla, JSON.stringify(fila), ahora, ahora);
  })();
}

/** Rol de la persona en ese cliente según su sesión central abierta (para `actividad.rol`); null si no lo sabemos. */
export function rolEn(db: Database.Database, persona_id: string, cliente_id: string): string | null {
  if (!hayCentral()) return null;
  const f = db.prepare("SELECT rol_activo FROM sesion_central WHERE persona_id = ? AND cliente_activo = ? ORDER BY actualizado_en DESC LIMIT 1").get(persona_id, cliente_id) as
    | { rol_activo: string | null }
    | undefined;
  return f?.rol_activo ?? null;
}

/** Tipo del contrato: los Reels normales son «feed»; un carrusel, «carrusel». */
function tipoCentral(tipo: string, carrusel_id: string | null): "trial" | "feed" | "carrusel" {
  if (carrusel_id) return "carrusel";
  return tipo === "trial" ? "trial" : "feed";
}

/** La publicación tal como va al central (contrato): misma id, cliente = marca, versión (o carrusel) por su ULID. */
export function filaPublicacion(db: Database.Database, id: string): Record<string, unknown> | null {
  const p = db
    .prepare(
      `SELECT p.id, p.marca_id, p.persona_id, p.version_id, p.carrusel_id, p.cuenta_social_id, p.tipo, p.estado, p.zernio_post_id, p.publicada_en, p.eliminado_en,
              v.huella_dhash, v.clip_id, v.gancho_pantalla, v.gancho_origen, v.gancho_tipo
         FROM publicacion p LEFT JOIN version v ON v.id = p.version_id WHERE p.id = ?`,
    )
    .get(id) as Record<string, string | null> | undefined;
  if (!p) return null;
  return {
    id: p.id,
    cliente_id: p.marca_id,
    cuenta_social_id: p.cuenta_social_id,
    persona_id: p.persona_id,
    version_id: p.version_id ?? p.carrusel_id,
    huella_dhash: p.huella_dhash ?? "",
    tipo: tipoCentral(p.tipo!, p.carrusel_id),
    estado: p.estado,
    zernio_post_id: p.zernio_post_id,
    publicada_en: p.publicada_en,
    eliminado_en: p.eliminado_en,
    // Decisión 3.6 (central 20261223000100): el gancho quemado, para aprender del cliente entero. Sin gancho, la fila de
    // siempre (también contra un central sin esa migración).
    ...(p.gancho_pantalla ? { gancho: p.gancho_pantalla, gancho_origen: p.gancho_origen, gancho_tipo: p.gancho_tipo } : {}),
  };
}

/**
 * Una publicación acaba de quedar publicada: va al central, y con ella su evento «subido» (para metas y KPIs). El evento
 * lleva el id de la publicación: una por publicación, sin duplicar aunque se encole otra vez. Los carruseles no tienen clip.
 */
export function alQuedarPublicada(db: Database.Database, id: string): void {
  if (!hayCentral()) return;
  const fila = filaPublicacion(db, id);
  if (!fila) return;
  encolarCentral(db, "publicacion", fila);
  const v = db.prepare("SELECT v.clip_id FROM publicacion p JOIN version v ON v.id = p.version_id WHERE p.id = ?").get(id) as { clip_id: string } | undefined;
  if (v) {
    encolarCentral(db, "evento_clip", { id, cliente_id: fila.cliente_id, persona_id: fila.persona_id, clip_id: v.clip_id, tipo: "subido", ocurrido_en: fila.publicada_en ?? ahoraIso() });
  }
}

/**
 * T4 (V2-FR-026): una publicación programada (pendiente con su hora) va al central tal cual, sin evento «subido»: así
 * las reglas de los otros equipos (4 días, 30–45 min, 10 al día) la ven. Si aún no tiene hora (en curso), no sube.
 */
export function alQuedarProgramada(db: Database.Database, id: string): void {
  if (!hayCentral()) return;
  const fila = filaPublicacion(db, id);
  if (!fila || fila.estado !== "pendiente" || !fila.publicada_en) return;
  encolarCentral(db, "publicacion", fila);
}

/**
 * T4: una publicación que ya estaba en el central como programada (`antes`: pendiente con hora) ha fallado: sube como
 * fallida para que deje de contar en las reglas. Una que nunca subió (en curso, sin hora) no sube al fallar.
 */
export function alQuedarFallida(db: Database.Database, id: string, antes: { estado: string; publicada_en: string | null } | undefined): void {
  if (!hayCentral() || !antes || antes.estado !== "pendiente" || !antes.publicada_en) return;
  const fila = filaPublicacion(db, id);
  if (!fila || fila.estado !== "fallida") return;
  encolarCentral(db, "publicacion", fila);
}

/**
 * Decisión 3.6: el trabajo «ganchos» acaba de etiquetar el gancho quemado de una versión. Sus publicaciones que ya
 * subieron (publicadas, o programadas con hora) vuelven a la bandeja con su gancho_tipo: el central lo deja rellenar si
 * iba vacío (publicacion_proteger, 20261223000100) y así aprende el tipo de los ganchos del cliente entero. Sin gancho
 * quemado no hace nada: la fila sería la de siempre.
 */
export function alEtiquetarGancho(db: Database.Database, version_id: string): void {
  if (!hayCentral()) return;
  const pubs = db
    .prepare(
      `SELECT p.id FROM publicacion p JOIN version v ON v.id = p.version_id
        WHERE p.version_id = ? AND v.gancho_pantalla IS NOT NULL
          AND (p.estado = 'publicada' OR (p.estado = 'pendiente' AND p.publicada_en IS NOT NULL))
        ORDER BY p.id`,
    )
    .all(version_id) as { id: string }[];
  for (const { id } of pubs) {
    const fila = filaPublicacion(db, id);
    if (fila) encolarCentral(db, "publicacion", fila);
  }
}

/** Una pasada de versiones de un clip ha terminado: evento «editado» con el id del trabajo (uno por pasada). */
export function alTerminarVersiones(db: Database.Database, d: { trabajo_id: string; cliente_id: string; persona_id: string; clip_id: string }): void {
  encolarCentral(db, "evento_clip", { id: d.trabajo_id, cliente_id: d.cliente_id, persona_id: d.persona_id, clip_id: d.clip_id, tipo: "editado", ocurrido_en: ahoraIso() });
}

const POR_PASADA = 500;
/** F1c: una fila que el central rechaza (error con código de Postgres) deja de reintentarse al llegar a este número de intentos. */
export const MAX_INTENTOS_BANDEJA = 10;
export const SITIO_BANDEJA = "central.bandeja";
/**
 * Contrato del central (desvío de A): actividad y errores solo se insertan (ON CONFLICT DO NOTHING: la RLS no deja
 * actualizarlos); el resto, upsert normal por id (la segunda vez actualiza la fila).
 */
const SOLO_INSERTAR = new Set(["actividad", "error_app"]);
let cadena: Promise<unknown> = Promise.resolve();

/**
 * Envía lo que haya en la bandeja (en orden de llegada, así el cliente va antes que sus cuentas y estas antes que sus
 * publicaciones). Cada fila: upsert por id; si sale bien se borra; si no, intentos + 1 y el error. Una pasada a la vez.
 * D3-2: una fila con persona_id sube con el token de ESA persona (`tokens`, o `token` si es suyo); si esa persona no tiene
 * sesión, la fila ni se lee: espera sin gastar intentos. Las filas sin persona, con `token`.
 */
export function vaciarBandeja(db: Database.Database, token: string, tokens: Map<string, string> = new Map()): Promise<{ enviadas: number; fallidas: number }> {
  const p = cadena.then(() => vaciar(db, token, tokens));
  cadena = p.catch(() => {});
  return p;
}

interface FilaBandeja {
  id: string;
  tabla: string;
  fila: string;
  intentos: number;
}

/** El token de la persona de la fila (persona_id), si tiene sesión. */
function tokenDeLaFila(f: FilaBandeja, deQuien: Map<string, string>): string | undefined {
  try {
    const persona = (JSON.parse(f.fila) as { persona_id?: unknown }).persona_id;
    return typeof persona === "string" ? deQuien.get(persona) : undefined;
  } catch {
    return undefined;
  }
}

/** `sub` del JWT del central, sin comprobar la firma (solo para saber a quién anotar el error). */
function subDe(token: string): string | null {
  try {
    const sub = (JSON.parse(Buffer.from(token.split(".")[1] ?? "", "base64url").toString("utf8")) as { sub?: unknown }).sub;
    return typeof sub === "string" && sub ? sub : null;
  } catch {
    return null;
  }
}

/**
 * La fila descartada va a Logs → Errores (sitio «central.bandeja», con el código de Postgres). Se anota en su cliente y
 * a nombre de su persona si están en este equipo; si no, en el primer cliente local y a nombre de quien tiene la sesión.
 */
function anotarRechazo(db: Database.Database, token: string, f: FilaBandeja, codigo: string, motivo: string): void {
  let fila: Record<string, unknown> = {};
  try {
    fila = JSON.parse(f.fila) as Record<string, unknown>;
  } catch {
    /* la fila ya no se puede leer: se anota igual */
  }
  // Un error de la propia bandeja que el central rechaza no vuelve a la bandeja (así no hay un bucle sin fin).
  if (f.tabla === "error_app" && fila.sitio === SITIO_BANDEJA) return;
  const existe = (tabla: "marca" | "persona", id: unknown) => typeof id === "string" && !!db.prepare(`SELECT 1 FROM ${tabla} WHERE id = ?`).get(id);
  const candidatoMarca = f.tabla === "cliente" ? fila.id : fila.cliente_id;
  const marca_id = existe("marca", candidatoMarca)
    ? (candidatoMarca as string)
    : ((db.prepare("SELECT id FROM marca WHERE eliminado_en IS NULL ORDER BY id LIMIT 1").get() as { id: string } | undefined)?.id ?? null);
  const yo = subDe(token);
  const persona_id = existe("persona", fila.persona_id) ? (fila.persona_id as string) : existe("persona", yo) ? yo : null;
  const texto = `El servidor central ha rechazado ${MAX_INTENTOS_BANDEJA} veces una fila de «${f.tabla}» (${String(fila.id ?? f.id)}) y deja de reintentarse. Código ${codigo}: ${motivo}`;
  if (!marca_id || !persona_id) {
    console.error(`[mclips] ${SITIO_BANDEJA}: ${texto}`);
    return;
  }
  registrarError(db, { marca_id, persona_id, sitio: SITIO_BANDEJA, texto, codigo });
}

async function vaciar(db: Database.Database, token: string, tokens: Map<string, string>): Promise<{ enviadas: number; fallidas: number }> {
  const yo = subDe(token);
  const deQuien = new Map(tokens);
  if (yo && !deQuien.has(yo)) deQuien.set(yo, token);
  // Sin saber de quién es el token (no es un JWT), todo con él, como antes.
  const filas = (
    yo
      ? db
          .prepare(
            `SELECT id, tabla, fila, intentos FROM bandeja_central
              WHERE json_valid(fila) = 0 OR json_type(fila, '$.persona_id') IS NOT 'text'
                 OR json_extract(fila, '$.persona_id') IN (SELECT value FROM json_each(?))
              ORDER BY id LIMIT ?`,
          )
          .all(JSON.stringify([...deQuien.keys()]), POR_PASADA)
      : db.prepare("SELECT id, tabla, fila, intentos FROM bandeja_central ORDER BY id LIMIT ?").all(POR_PASADA)
  ) as FilaBandeja[];
  if (!filas.length) return { enviadas: 0, fallidas: 0 };
  const clientes = new Map<string, ReturnType<typeof crearClienteCentral>>();
  let enviadas = 0;
  let fallidas = 0;
  for (const f of filas) {
    const t = tokenDeLaFila(f, deQuien) ?? token;
    if (!clientes.has(t)) clientes.set(t, crearClienteCentral(t));
    const central = clientes.get(t)!;
    let error: string | null = null;
    // Código de Postgres (o de PostgREST) cuando el central RECHAZA la fila; vacío si es la red la que falla.
    let codigo = "";
    try {
      const r = await central.from(f.tabla).upsert(JSON.parse(f.fila), { onConflict: "id", ignoreDuplicates: SOLO_INSERTAR.has(f.tabla) });
      if (r.error) {
        error = r.error.message || String(r.error.code ?? "error");
        codigo = String(r.error.code ?? "");
      }
    } catch (e) {
      error = (e as Error)?.message || String(e);
    }
    if (error === null) {
      db.prepare("DELETE FROM bandeja_central WHERE id = ?").run(f.id);
      enviadas += 1;
      continue;
    }
    fallidas += 1;
    const intentos = f.intentos + 1;
    // F1c: un fallo de red nunca la saca (espera a que vuelva la red); un rechazo, al décimo intento va a Errores.
    if (codigo && intentos >= MAX_INTENTOS_BANDEJA) {
      db.prepare("DELETE FROM bandeja_central WHERE id = ?").run(f.id);
      anotarRechazo(db, t, f, codigo, error);
      continue;
    }
    db.prepare("UPDATE bandeja_central SET intentos = ?, ultimo_error = ?, actualizado_en = ? WHERE id = ?").run(intentos, error.slice(0, 500), ahoraIso(), f.id);
  }
  return { enviadas, fallidas };
}
