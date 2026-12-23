// Mejoras 19-dic (decisión 4 del dueño): «Guardar como estilo» en una edición. Crea un estilo NUEVO con el spec completo de
// esa edición (look, subtítulos, transiciones, gancho, gráficos, 3D, audio y música) sobre la carpeta de su estilo de
// origen (muestra, transcripción y capturas, para poder volver a validarlo). Queda validado: ese spec ya se renderizó bien
// en la edición, y su vídeo pasa a ser el prueba.mp4 del estilo nuevo.
import fs from "node:fs";
import path from "node:path";
import type Database from "better-sqlite3";
import { ErrorApiLocal } from "./api";
import { carpetaDatos } from "./base";
import { rutaEnDatos } from "./brutos";
import { obtenerEdicion } from "./ediciones";
import { NOMBRE_MAXIMO, type EstiloPublico } from "./estilos";
import { propiosAEstilo } from "./replica";
import { nuevoId } from "./ulid";
import { ahoraIso } from "./fechas";

const SUFIJO = " (copia de edición)";
const objeto = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** Lo que el render planificó para ESE clip (gráficos, B-roll, vídeo del objeto 3D) fuera: el estilo nuevo lo planifica en
 * cada clip. El color y la letra que se pidieron en el chat pasan a ser los del estilo (propiosAEstilo). */
export function specParaEstilo(spec: Record<string, unknown>): Record<string, unknown> {
  const { graficos_clip: _g, graficos_por_elegir: _p, broll_clip: _b, ...resto } = structuredClone(spec);
  if (objeto(resto.hook)) {
    const { archivo: _a, origen: _o, ...hook } = resto.hook;
    resto.hook = hook;
  }
  propiosAEstilo(resto);
  return resto;
}

export function guardarComoEstilo(db: Database.Database, ids: { marca_id: string; persona_id: string }, edicion_id: string, nombrePedido: unknown): EstiloPublico {
  const e = obtenerEdicion(db, ids.marca_id, edicion_id);
  if (!e) throw new ErrorApiLocal("no_encontrado", "No existe esa edición.", 404, { mensaje_en: "That edit does not exist." });
  if (e.estado !== "hecha" || !e.clip_id) {
    throw new ErrorApiLocal("edicion_no_hecha", "Esta edición aún no ha terminado bien: guárdala como estilo cuando esté hecha.", 409, { mensaje_en: "This edit has not finished well yet: save it as a style once it is done." });
  }
  // El estilo de origen aunque se borrara (su carpeta se queda, regla 29).
  const origen = e.estilo_id
    ? (db.prepare("SELECT nombre, carpeta, motor, carpeta_menu FROM estilo WHERE id = ? AND marca_id = ?").get(e.estilo_id, ids.marca_id) as { nombre: string; carpeta: string; motor: string; carpeta_menu: string } | undefined)
    : undefined;
  const dirOrigen = rutaEnDatos(origen?.carpeta ?? null);
  const specEdicion = rutaEnDatos(`${e.carpeta}/spec.json`);
  if (!origen || !dirOrigen || !fs.existsSync(dirOrigen) || !specEdicion || !fs.existsSync(specEdicion)) {
    throw new ErrorApiLocal("archivo_falta", "No encuentro el estilo o el spec de esta edición.", 409, { mensaje_en: "I cannot find this edit's style or spec." });
  }
  if (nombrePedido !== undefined && typeof nombrePedido !== "string") throw new ErrorApiLocal("datos_invalidos", "El nombre tiene que ser un texto.", 400, { mensaje_en: "The name must be text.", campo: "nombre" });
  const nombre = (nombrePedido?.trim() || `${origen.nombre.slice(0, NOMBRE_MAXIMO - SUFIJO.length)}${SUFIJO}`).trim();
  if (nombre.length > NOMBRE_MAXIMO) throw new ErrorApiLocal("datos_invalidos", `Escribe un nombre de 1 a ${NOMBRE_MAXIMO} caracteres.`, 400, { mensaje_en: `Type a name of 1 to ${NOMBRE_MAXIMO} characters.`, campo: "nombre" });
  const clave = nombre.toLocaleLowerCase("es");
  const nombres = db.prepare("SELECT nombre FROM estilo WHERE marca_id = ? AND eliminado_en IS NULL").all(ids.marca_id) as { nombre: string }[];
  if (nombres.some((n) => n.nombre.toLocaleLowerCase("es") === clave)) {
    throw new ErrorApiLocal("nombre_repetido", `Ya tienes un estilo llamado «${nombre}». Elige otro nombre.`, 409, { mensaje_en: `You already have a style called "${nombre}". Choose another name.` });
  }

  const spec = specParaEstilo(JSON.parse(fs.readFileSync(specEdicion, "utf8")) as Record<string, unknown>);
  const id = nuevoId();
  const relativa = `estilos/${id}`;
  const dir = path.join(carpetaDatos(), relativa);
  try {
    fs.cpSync(dirOrigen, dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "spec.json"), JSON.stringify(spec, null, 2));
    const video = rutaEnDatos((db.prepare("SELECT ruta FROM clip WHERE id = ?").get(e.clip_id) as { ruta: string | null } | undefined)?.ruta ?? null);
    fs.rmSync(path.join(dir, "prueba.mp4"), { force: true });
    if (video && fs.existsSync(video)) fs.copyFileSync(video, path.join(dir, "prueba.mp4"));
    const ahora = ahoraIso();
    db.prepare(
      "INSERT INTO estilo (id, marca_id, persona_id, nombre, carpeta, motor, estado, validado_en, carpeta_menu, creado_en, actualizado_en) VALUES (?, ?, ?, ?, ?, ?, 'validado', ?, ?, ?, ?)",
    ).run(id, ids.marca_id, ids.persona_id, nombre, relativa, origen.motor, ahora, origen.carpeta_menu, ahora, ahora);
  } catch (err) {
    fs.rmSync(dir, { recursive: true, force: true });
    throw err;
  }
  return db.prepare("SELECT id, nombre, motor, estado, validado_en, creado_en FROM estilo WHERE id = ?").get(id) as EstiloPublico;
}
