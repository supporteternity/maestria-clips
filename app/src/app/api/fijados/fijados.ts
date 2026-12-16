// F8 · Fijados estilo YouTube (V2-FR-063): lo que hacen las rutas /api/fijados. Generar lanza el motor `fijado_youtube`
// (frame + bloc de frases → una imagen 1080×1350 por frase) y guarda cada imagen en datos/fijados/<trabajo>/. Publicar
// manda cada imagen suelta por Zernio (en simulación con MCLIPS_SIMULAR=1) y, en modo central, la encola en la bandeja
// de la oleada 1 como `publicacion` con `tipo: 'fijado'`. Fijarla en el perfil se hace a mano (ver AVISO_FIJAR).
import fs from "node:fs";
import path from "node:path";
import type Database from "better-sqlite3";
import { ErrorApiLocal, type Contexto } from "@/lib/api";
import { carpetaDatos } from "@/lib/base";
import { ejecutarMotor, ErrorMotorApp, carpetaTrabajo } from "@/lib/motores";
import { formatoLogo, leerMarca } from "@/lib/marca";
import { rutaEnDatos } from "@/lib/brutos";
import { nuevoId } from "@/lib/ulid";
import { ahoraIso } from "@/lib/fechas";
import { leerSecreto, simulando } from "@/lib/conexiones";
import { exigirClaveZernio, comprobarPublicarDirectoDePersona, publicarImagenSuelta } from "@/lib/publicaciones";
import { registrarError } from "@/lib/registro";
import { crearClienteZernio } from "@/integraciones/zernio/cliente";
import { ErrorIntegracion } from "@/integraciones/comun/http";
import { encolarCentral } from "@/lib/central/bandeja";
import { hayCentral } from "@/lib/central/config";
import { exigirEditar } from "@/lib/central/rol-edicion";
import { lineasDelBloc, problemaDelBloc } from "@/componentes/FijBloc";

export const MOTOR_FIJADOS = "fijado_youtube";
export const MAXIMO_FRAME_BYTES = 15 * 1024 * 1024;
const MAX_CANAL = 60;

/**
 * [sin comprobar] si Instagram deja fijar publicaciones por API (spec V2-FR-063, «Pendientes»). Hasta saberlo, la app
 * publica y explica cómo fijarlo a mano.
 */
export const AVISO_FIJAR =
  "Publicado. Para fijarlo arriba del perfil, hazlo a mano en Instagram: abre la publicación, toca ··· y elige «Fijar en tu perfil». La app no lo fija sola porque no sabemos si Instagram lo deja hacer desde fuera.";
export const AVISO_FIJAR_EN =
  "Published. To pin it to the top of the profile, do it by hand in Instagram: open the post, tap ··· and choose \"Pin to your profile\". The app does not pin it itself because we don't know whether Instagram allows it from outside.";

export interface FijadoPublico {
  id: string;
  trabajo_id: string;
  n: number;
  frase: string;
  url: string;
  estado: "generado" | "publicada" | "fallida";
  cuenta_social_id: string | null;
  zernio_post_id: string | null;
  publicada_en: string | null;
  error: string | null;
  creado_en: string;
}

interface FilaFijado {
  id: string;
  trabajo_id: string;
  n: number;
  frase: string;
  ruta: string;
  estado: FijadoPublico["estado"];
  cuenta_social_id: string | null;
  zernio_post_id: string | null;
  publicada_en: string | null;
  error: string | null;
  creado_en: string;
}

const COLUMNAS = "id, trabajo_id, n, frase, ruta, estado, cuenta_social_id, zernio_post_id, publicada_en, error, creado_en";

function publico(f: FilaFijado): FijadoPublico {
  const { ruta: _ruta, ...resto } = f;
  void _ruta;
  return { ...resto, url: `/api/fijados/${f.id}/imagen` };
}

/**
 * Publicar (B7): en modo central, un clipper solo tras el check (403 en_prueba, «Envíalo a revisión»), también con su
 * clave de CLI. `en_prueba` sale del central o de `sesion_central` (A1). Modo local: como la v1.
 */
async function exigirPublicar(ctx: Contexto): Promise<void> {
  if (ctx.rol_central === null && ctx.quien === "persona") return;
  await comprobarPublicarDirectoDePersona(ctx.db, ctx.persona_id, ctx.marca_id, ctx.rol_central);
}

/** Mensajes en inglés de los errores del motor que puede ver la persona (regla 41). */
const ERRORES_MOTOR_EN: Record<string, string> = {
  sin_frame: "The frame is missing: upload a photo or pick a frame from a video.",
  segundo_fuera: "That second is past the end of the video. Pick an earlier one.",
  video_ilegible: "The video frame could not be read. Try another second or another video.",
  frame_ilegible: "The photo could not be read. Try another one (JPG or PNG).",
  render_fallido: "The pin images could not be drawn. Check that HyperFrames is installed.",
  motor_desconocido: "The pin engine is not available in this app yet.",
};

export function listarFijados(db: Database.Database, marca_id: string): FijadoPublico[] {
  const filas = db
    .prepare(`SELECT ${COLUMNAS} FROM fijado WHERE marca_id = ? AND eliminado_en IS NULL ORDER BY creado_en DESC, trabajo_id DESC, n ASC LIMIT 300`)
    .all(marca_id) as FilaFijado[];
  return filas.map(publico);
}

/** Ruta absoluta del JPG de un fijado de la marca; 404 si no existe o el archivo ya no está. */
export function archivoFijado(db: Database.Database, marca_id: string, id: string): string {
  const f = db.prepare("SELECT ruta FROM fijado WHERE id = ? AND marca_id = ? AND eliminado_en IS NULL").get(id, marca_id) as { ruta: string } | undefined;
  const ruta = f ? rutaEnDatos(f.ruta) : null;
  if (!ruta || !fs.existsSync(ruta)) throw new ErrorApiLocal("no_encontrado", "No encuentro esa imagen.", 404, { mensaje_en: "I can't find that image." });
  return ruta;
}

const invalido = (es: string, en: string, campo: string) => new ErrorApiLocal("datos_invalidos", es, 400, { mensaje_en: en, campo });

/** POST /api/fijados (multipart): frases, canal (opcional) y `archivo` (foto) o `bruto_id` + `segundo`. */
export async function generarFijados(ctx: Contexto, form: FormData): Promise<{ trabajo_id: string; fijados: FijadoPublico[] }> {
  exigirEditar(ctx);
  const { db, marca_id, persona_id } = ctx;
  const frasesCrudas = form.get("frases");
  const frases = lineasDelBloc(typeof frasesCrudas === "string" ? frasesCrudas : "");
  const problema = problemaDelBloc(frases);
  if (problema) throw new ErrorApiLocal(problema.codigo, problema.es, 400, { mensaje_en: problema.en, campo: "frases" });

  const canalCrudo = form.get("canal");
  const canal = (typeof canalCrudo === "string" ? canalCrudo.replace(/\s+/g, " ").trim() : "") || leerMarca(db, marca_id).nombre;
  if (canal.length > MAX_CANAL) throw invalido(`El canal tiene como máximo ${MAX_CANAL} caracteres.`, `The channel has at most ${MAX_CANAL} characters.`, "canal");

  const trabajo_id = nuevoId();
  const entradas: Record<string, string> = {};
  const opciones: Record<string, unknown> = { frases, canal };
  const archivo = form.get("archivo");
  const bruto_id = form.get("bruto_id");
  let temporal: string | null = null;
  if (archivo instanceof File) {
    if (archivo.size > MAXIMO_FRAME_BYTES) {
      throw new ErrorApiLocal("archivo_demasiado_grande", "La foto pasa de 15 MB. Usa una más ligera.", 413, { mensaje_en: "The photo is over 15 MB. Use a lighter one.", campo: "archivo" });
    }
    const bytes = new Uint8Array(await archivo.arrayBuffer());
    const formato = formatoLogo(bytes);
    if (!formato) throw invalido("La foto tiene que ser JPG, PNG o WebP.", "The photo must be JPG, PNG or WebP.", "archivo");
    temporal = path.join(carpetaDatos(), "fijados", "frames", `${trabajo_id}.${formato.ext}`);
    fs.mkdirSync(path.dirname(temporal), { recursive: true });
    fs.writeFileSync(temporal, bytes);
    entradas.frame = temporal;
  } else if (typeof bruto_id === "string" && bruto_id) {
    const b = db.prepare("SELECT ruta FROM bruto WHERE id = ? AND marca_id = ? AND eliminado_en IS NULL").get(bruto_id, marca_id) as { ruta: string | null } | undefined;
    const ruta = b ? rutaEnDatos(b.ruta) : null;
    if (!ruta || !fs.existsSync(ruta)) throw new ErrorApiLocal("no_encontrado", "No encuentro ese vídeo.", 404, { mensaje_en: "I can't find that video." });
    const segundo = Number(form.get("segundo") ?? 0);
    if (!Number.isFinite(segundo) || segundo < 0) throw invalido("El segundo tiene que ser un número de 0 en adelante.", "The second must be a number from 0 up.", "segundo");
    entradas.video = ruta;
    opciones.segundo = segundo;
  } else {
    throw new ErrorApiLocal("sin_frame", "Falta el frame: sube una foto o elige un fotograma de un vídeo.", 400, { mensaje_en: ERRORES_MOTOR_EN.sin_frame, campo: "archivo" });
  }

  try {
    const r = await ejecutarMotor({ motor: MOTOR_FIJADOS, trabajo_id, marca_id, entradas, opciones });
    const lista = Array.isArray(r.datos.fijados) ? (r.datos.fijados as { n: number; frase: string; ruta: string }[]) : [];
    if (lista.length !== frases.length) {
      throw new ErrorApiLocal("resultado_invalido", "El motor de fijados no devolvió una imagen por frase.", 502, { mensaje_en: "The pin engine did not return one image per phrase." });
    }
    const destino = path.join(carpetaDatos(), "fijados", trabajo_id);
    fs.mkdirSync(destino, { recursive: true });
    const ahora = ahoraIso();
    const insertar = db.prepare(
      "INSERT INTO fijado (id, marca_id, persona_id, trabajo_id, n, frase, ruta, estado, creado_en, actualizado_en) VALUES (?, ?, ?, ?, ?, ?, ?, 'generado', ?, ?)",
    );
    const copias = lista.map((f) => {
      const origen = path.resolve(r.carpeta, f.ruta);
      if (!origen.startsWith(path.resolve(r.carpeta) + path.sep) || !fs.existsSync(origen)) {
        throw new ErrorApiLocal("resultado_invalido", "Falta una imagen del motor de fijados.", 502, { mensaje_en: "An image from the pin engine is missing." });
      }
      const nombre = `fijado-${String(f.n).padStart(2, "0")}.jpg`;
      fs.copyFileSync(origen, path.join(destino, nombre));
      return { ...f, ruta: `fijados/${trabajo_id}/${nombre}` };
    });
    db.transaction(() => {
      for (const f of copias) insertar.run(nuevoId(), marca_id, persona_id, trabajo_id, f.n, f.frase, f.ruta, ahora, ahora);
    })();
    fs.rmSync(carpetaTrabajo(trabajo_id), { recursive: true, force: true }); // ya copiadas: la carpeta del trabajo sobra
    const filas = db.prepare(`SELECT ${COLUMNAS} FROM fijado WHERE trabajo_id = ? ORDER BY n`).all(trabajo_id) as FilaFijado[];
    return { trabajo_id, fijados: filas.map(publico) };
  } catch (e) {
    if (e instanceof ErrorMotorApp) {
      throw new ErrorApiLocal(e.codigo, e.message, 422, { mensaje_en: ERRORES_MOTOR_EN[e.codigo] ?? "The pin images could not be made. Check Logs → Errors." });
    }
    throw e;
  } finally {
    if (temporal) fs.rmSync(temporal, { force: true });
  }
}

/** POST /api/fijados/publicar { ids, cuenta_social_id, confirmar: true }: cada fijado, una imagen suelta en el feed. */
export async function publicarFijados(ctx: Contexto, cuerpo: Record<string, unknown>): Promise<{ fijados: FijadoPublico[]; aviso_fijar: string; aviso_fijar_en: string }> {
  await exigirPublicar(ctx);
  const { db, marca_id, persona_id } = ctx;
  if (cuerpo.confirmar !== true) {
    throw new ErrorApiLocal("confirmacion_requerida", "Confirma que quieres publicar (confirmar: true).", 400, { mensaje_en: "Confirm that you want to publish (confirmar: true).", campo: "confirmar" });
  }
  const ids = cuerpo.ids;
  if (!Array.isArray(ids) || !ids.length || ids.length > 100 || !ids.every((x) => typeof x === "string")) {
    throw invalido("«ids» es una lista de 1 a 100 fijados.", "\"ids\" is a list of 1 to 100 pins.", "ids");
  }
  const cuenta = db
    .prepare("SELECT id, usuario, zernio_cuenta_id, estado FROM cuenta_social WHERE id = ? AND marca_id = ? AND eliminado_en IS NULL")
    .get(String(cuerpo.cuenta_social_id ?? ""), marca_id) as { id: string; usuario: string; zernio_cuenta_id: string | null; estado: string } | undefined;
  if (!cuenta) throw new ErrorApiLocal("no_encontrado", "No existe esa cuenta.", 404, { mensaje_en: "That account does not exist." });
  if (cuenta.estado !== "activa") {
    throw new ErrorApiLocal("cuenta_inactiva", `@${cuenta.usuario} está ${cuenta.estado}. Actívala antes de publicar.`, 400, { mensaje_en: `@${cuenta.usuario} is not active (${cuenta.estado}). Activate it before publishing.` });
  }
  if (!cuenta.zernio_cuenta_id) {
    throw new ErrorApiLocal("cuenta_sin_zernio", `@${cuenta.usuario} no tiene el identificador de Zernio. Añádelo en la cuenta antes de publicar.`, 400, {
      mensaje_en: `@${cuenta.usuario} has no Zernio ID. Add it to the account before publishing.`,
    });
  }
  const filas = (ids as string[]).map(
    (id) => db.prepare(`SELECT ${COLUMNAS} FROM fijado WHERE id = ? AND marca_id = ? AND eliminado_en IS NULL`).get(id, marca_id) as FilaFijado | undefined,
  );
  if (filas.some((f) => !f)) throw new ErrorApiLocal("no_encontrado", "Alguno de esos fijados no existe.", 404, { mensaje_en: "Some of those pins do not exist." });
  const simular = simulando();
  exigirClaveZernio(db, marca_id, simular);
  const zernio = crearClienteZernio({ clave: () => leerSecreto(db, marca_id, "zernio"), simular });
  const actualizar = db.prepare("UPDATE fijado SET estado = ?, cuenta_social_id = ?, zernio_post_id = ?, publicada_en = ?, error = ?, actualizado_en = ? WHERE id = ?");

  for (const f of filas as FilaFijado[]) {
    if (f.estado === "publicada") continue; // ya está: no se duplica
    const fallar = (texto: string) => {
      actualizar.run("fallida", cuenta.id, null, null, texto.slice(0, 500), ahoraIso(), f.id);
      registrarError(db, { marca_id, persona_id, sitio: "fijados.publicar", texto });
    };
    try {
      const ruta = archivoFijado(db, marca_id, f.id);
      const r = await publicarImagenSuelta(zernio, { cuentaId: cuenta.zernio_cuenta_id, texto: f.frase, nombre: `${f.id}.jpg`, datos: fs.readFileSync(ruta), claveIdempotencia: f.id });
      if (r.estado === "fallida" || r.duplicado) {
        fallar(r.duplicado ? "Zernio dice que esta imagen ya estaba en la cuenta (409)." : `Zernio no pudo publicar: ${r.errores.join("; ")}`);
        continue;
      }
      const estado = r.estado === "publicada" ? "publicada" : "generado";
      const cuando = r.publicadaEn ?? ahoraIso();
      actualizar.run(estado, cuenta.id, r.postId, estado === "publicada" ? cuando : null, null, ahoraIso(), f.id);
      if (estado === "publicada" && hayCentral()) {
        // Contrato del central: publicacion con tipo 'fijado'; version_id es el id del fijado (no hay versión de vídeo).
        encolarCentral(db, "publicacion", {
          id: f.id,
          cliente_id: marca_id,
          cuenta_social_id: cuenta.id,
          persona_id,
          version_id: f.id,
          huella_dhash: "",
          tipo: "fijado",
          estado: "publicada",
          zernio_post_id: r.postId,
          publicada_en: cuando,
          eliminado_en: null,
        });
      }
    } catch (e) {
      if (e instanceof ErrorApiLocal) {
        fallar(e.message);
        continue;
      }
      if (e instanceof ErrorIntegracion) {
        fallar(e.message);
        continue;
      }
      throw e;
    }
  }
  const final = (ids as string[]).map((id) => db.prepare(`SELECT ${COLUMNAS} FROM fijado WHERE id = ?`).get(id) as FilaFijado);
  return { fijados: final.map(publico), aviso_fijar: AVISO_FIJAR, aviso_fijar_en: AVISO_FIJAR_EN };
}
