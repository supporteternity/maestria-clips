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
import { exigirClaveZernio, comprobarPublicarDirectoDePersona, publicarImagenSuelta, publicacionesDelEquipo, publicacionesEnVuelo } from "@/lib/publicaciones";
import { registrarError } from "@/lib/registro";
import { emitirToken, consumirToken } from "@/lib/confirmacion";
import { crearClienteZernio, horaPublicacion, type PostZernio } from "@/integraciones/zernio/cliente";
import { ErrorIntegracion } from "@/integraciones/comun/http";
import { encolarCentral } from "@/lib/central/bandeja";
import { hayCentral } from "@/lib/central/config";
import { exigirEditar } from "@/lib/central/rol-edicion";
import { horaParaSubir } from "@/lib/central/encargos";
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
  /** P4-3: `en_zernio` = Zernio lo tiene (con id) y aún no ha salido; `dudoso` = se envió y no se sabe si llegó. */
  estado: "generado" | "en_zernio" | "dudoso" | "publicada" | "fallida";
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

/** POST /api/fijados (multipart): frases, canal, visualizaciones y dias (opcionales) y `archivo` (foto) o `bruto_id` + `segundo`. */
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
  // Las cifras («visualizaciones · hace N días») salen en el idioma de los textos de la marca, no en el de la interfaz.
  const idioma = (db.prepare("SELECT idioma_textos FROM marca WHERE id = ?").get(marca_id) as { idioma_textos?: string } | undefined)?.idioma_textos === "en" ? "en" : "es";
  const opciones: Record<string, unknown> = { frases, canal, idioma };
  // Cifras de la línea de abajo: opcionales y sin valores por defecto (los mismos topes que el motor).
  const vistasCrudas = form.get("visualizaciones");
  const vistas = typeof vistasCrudas === "string" ? vistasCrudas.trim() : "";
  if (vistas) {
    if (vistas.length > 20) throw invalido("Las visualizaciones son un texto de hasta 20 caracteres.", "Views is a text of up to 20 characters.", "visualizaciones");
    opciones.visualizaciones = vistas;
  }
  const diasCrudos = form.get("dias");
  const diasTexto = typeof diasCrudos === "string" ? diasCrudos.trim() : "";
  if (diasTexto) {
    const dias = /^\d+$/.test(diasTexto) ? Number(diasTexto) : NaN;
    if (!(dias >= 1 && dias <= 365)) throw invalido("Los días son un número entero de 1 a 365.", "Days must be a whole number from 1 to 365.", "dias");
    opciones.dias = dias;
  }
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

const ACCION_PUBLICAR = "fijados.publicar";
interface PedidoFijados {
  ids: string[];
  cuenta_social_id: string;
}

/** Comprueba los fijados y la cuenta de un pedido de publicar (vista previa y confirmación). Los ids, sin repetidos (L2). */
function prepararPedido(db: Database.Database, marca_id: string, cuerpo: Record<string, unknown>) {
  const crudos = cuerpo.ids;
  if (!Array.isArray(crudos) || !crudos.length || crudos.length > 100 || !crudos.every((x) => typeof x === "string")) {
    throw invalido("«ids» es una lista de 1 a 100 fijados.", "\"ids\" is a list of 1 to 100 pins.", "ids");
  }
  const ids = [...new Set(crudos as string[])];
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
  const existe = db.prepare("SELECT 1 FROM fijado WHERE id = ? AND marca_id = ? AND eliminado_en IS NULL");
  if (ids.some((id) => !existe.get(id, marca_id))) throw new ErrorApiLocal("no_encontrado", "Alguno de esos fijados no existe.", 404, { mensaje_en: "Some of those pins do not exist." });
  return { ids, cuenta: { ...cuenta, zernio_cuenta_id: cuenta.zernio_cuenta_id } };
}

/**
 * POST /api/fijados/publicar/vista-previa { ids, cuenta_social_id } (M4, regla 1 de api-local.md): no publica nada; dice
 * qué pasará y da un token de un solo uso (10 min) para publicar exactamente eso.
 */
export async function vistaPreviaFijados(ctx: Contexto, cuerpo: Record<string, unknown>) {
  await exigirPublicar(ctx);
  const { ids, cuenta } = prepararPedido(ctx.db, ctx.marca_id, cuerpo);
  const pedido: PedidoFijados = { ids, cuenta_social_id: cuenta.id };
  const { token, caduca_en } = emitirToken(ACCION_PUBLICAR, ctx.marca_id, pedido);
  const n = ids.length;
  return {
    que_pasara: `Se publicará${n === 1 ? "" : "n"} ${n} imagen${n === 1 ? "" : "es"} suelta${n === 1 ? "" : "s"} en el feed de @${cuenta.usuario} por Zernio${n === 1 ? "" : ", con 30–45 min entre subidas"}. Fijarlas en el perfil es a mano.`,
    que_pasara_en: `${n} single image${n === 1 ? "" : "s"} will be published to @${cuenta.usuario}'s feed through Zernio${n === 1 ? "" : ", 30–45 min apart"}. Pinning them to the profile is done by hand.`,
    coste_creditos: null,
    avisos: [] as string[],
    avisos_en: [] as string[],
    token_confirmacion: token,
    caduca_en,
  };
}

/** POST /api/fijados/publicar { confirmar: true, token_confirmacion }: publica lo de la vista previa, cada fijado una imagen suelta. */
export async function publicarFijados(ctx: Contexto, cuerpo: Record<string, unknown>): Promise<{ fijados: FijadoPublico[]; aviso_fijar: string; aviso_fijar_en: string }> {
  await exigirPublicar(ctx);
  const { db, marca_id, persona_id } = ctx;
  if (cuerpo.confirmar !== true || typeof cuerpo.token_confirmacion !== "string" || !cuerpo.token_confirmacion) {
    throw new ErrorApiLocal("sin_confirmacion", "Para publicar hace falta confirmar con el token de la vista previa. Pide antes la vista previa.", 400, {
      mensaje_en: "Publishing needs confirming with the preview's token. Ask for the preview first.",
      campo: "token_confirmacion",
    });
  }
  const pedido = consumirToken<PedidoFijados>(ACCION_PUBLICAR, marca_id, cuerpo.token_confirmacion);
  // Se vuelve a comprobar: en los 10 min del token la cuenta o los fijados pudieron cambiar.
  const { ids, cuenta } = prepararPedido(db, marca_id, pedido as unknown as Record<string, unknown>);
  const simular = simulando();
  exigirClaveZernio(db, marca_id, simular);
  const zernio = crearClienteZernio({ clave: () => leerSecreto(db, marca_id, "zernio"), simular });
  // Regla 30–45 min (P4-3): lo de otros equipos en esa cuenta, como en las demás publicaciones.
  const { externas } = await publicacionesDelEquipo(db, cuenta.id);
  const actualizar = db.prepare("UPDATE fijado SET estado = ?, cuenta_social_id = ?, zernio_post_id = ?, publicada_en = ?, error = ?, actualizado_en = ? WHERE id = ?");

  // Dos «Publicar» a la vez (doble clic, CLI, MCP) leerían los mismos «generado» y enviarían dos veces: los ids se apartan
  // aquí, sin ningún await entre comprobar y apartar, en el mismo conjunto que las publicaciones (los ULID no chocan).
  const enVuelo = publicacionesEnVuelo();
  if (ids.some((id) => enVuelo.has(id))) {
    throw new ErrorApiLocal("en_envio", "Alguno de esos fijados se está enviando ahora mismo. Espera a que termine.", 409, { mensaje_en: "Some of those pins are being sent right now. Wait for it to finish." });
  }
  ids.forEach((id) => enVuelo.add(id));
  try {
    // Se vuelven a leer ya apartados: durante el await de arriba otro «Publicar» pudo terminar y cambiarlos.
    const frescas = ids.map((id) => db.prepare(`SELECT ${COLUMNAS} FROM fijado WHERE id = ?`).get(id) as FilaFijado);
    for (const f of frescas) {
      // Ya publicado, o ya en Zernio (con id): no se reenvía nunca.
      if (f.estado === "publicada" || f.estado === "en_zernio") continue;
      const fallar = (texto: string) => {
        actualizar.run("fallida", cuenta.id, null, null, texto.slice(0, 500), ahoraIso(), f.id);
        registrarError(db, { marca_id, persona_id, sitio: "fijados.publicar", texto });
      };
      const enDuda = (texto: string) => {
        actualizar.run("dudoso", cuenta.id, null, f.publicada_en, texto.slice(0, 500), ahoraIso(), f.id);
        registrarError(db, { marca_id, persona_id, sitio: "fijados.publicar", texto });
      };
      const guardar = (estado: "en_zernio" | "publicada", postId: string | null, cuando: string | null, nota: string | null = null) => {
        actualizar.run(estado, cuenta.id, postId, cuando, nota, ahoraIso(), f.id);
        subirAlCentral(db, { id: f.id, marca_id, persona_id, cuenta_social_id: cuenta.id }, estado, postId, cuando);
      };
      /** El post de Zernio que ya es este fijado: publicado → publicada; si no, en_zernio (con su hora si estaba programado). */
      const guardarHallado = (post: PostZernio, programada: string | null) =>
        post.status === "published" ? guardar("publicada", post._id, horaPublicacion(post) ?? ahoraIso()) : guardar("en_zernio", post._id, programada);
      const buscar = () => zernio.buscarDuplicado({ cuentaId: cuenta.zernio_cuenta_id!, texto: f.frase, desde: f.creado_en, descartar: deOtroFijado(db, f.id) });
      try {
        // Ya enviado otra vez (dudoso, o fallido): antes de reenviarlo, ¿lo tiene Zernio? Si no se puede saber, no se reenvía.
        if (f.cuenta_social_id && (f.estado === "dudoso" || f.estado === "fallida")) {
          let hallado: PostZernio | null;
          try {
            hallado = await buscar();
          } catch (e) {
            enDuda(`No pude comprobar en Zernio si este fijado ya estaba (${(e as Error)?.message || String(e)}). No lo reenvío para no duplicarlo: inténtalo en unos minutos.`);
            continue;
          }
          if (hallado) {
            guardarHallado(hallado, f.publicada_en);
            continue;
          }
        }
        const hora = horaParaSubir(db, cuenta.id, externas);
        const programada = hora ? hora.toISOString() : null;
        const ruta = archivoFijado(db, marca_id, f.id);
        // L3: como publicar(), queda en duda con su cuenta y su hora antes de enviarlo; si la app se cierra a mitad, el
        // siguiente «Publicar» lo busca en Zernio antes de reenviarlo. La respuesta de Zernio lo cambia enseguida.
        actualizar.run("dudoso", cuenta.id, null, programada, null, ahoraIso(), f.id);
        let enviado = false;
        let r;
        try {
          r = await publicarImagenSuelta(zernio, {
            cuentaId: cuenta.zernio_cuenta_id,
            texto: f.frase,
            nombre: `${f.id}.jpg`,
            datos: fs.readFileSync(ruta),
            claveIdempotencia: f.id,
            programadaPara: programada ?? undefined,
            alSubir: () => (enviado = true),
          });
        } catch (e) {
          // Se envió y no hubo respuesta (o fue un 5xx): no se sabe si llegó. Queda en duda con su hora (cuenta para la regla).
          if (enviado && e instanceof ErrorIntegracion && (e.status === null || e.status >= 500)) {
            actualizar.run("dudoso", cuenta.id, null, programada, e.message.slice(0, 500), ahoraIso(), f.id);
            registrarError(db, { marca_id, persona_id, sitio: "fijados.publicar", texto: e.message });
            continue;
          }
          throw e;
        }
        if (r.estado === "fallida") {
          fallar(`Zernio no pudo publicar: ${r.errores.join("; ")}`);
          continue;
        }
        if (r.duplicado) {
          // 409: ese contenido ya estaba en la cuenta. Cuenta como hecho: se busca su post para guardar el id.
          let hallado: PostZernio | null = null;
          try {
            hallado = await buscar();
          } catch {
            /* sin id: queda publicado igualmente */
          }
          if (hallado) guardarHallado(hallado, programada);
          else guardar("publicada", null, ahoraIso(), "Zernio dice que esta imagen ya estaba en la cuenta (409), pero no encontré su publicación.");
          continue;
        }
        if (r.estado === "publicada") guardar("publicada", r.postId, r.publicadaEn ?? ahoraIso());
        else guardar("en_zernio", r.postId, programada);
      } catch (e) {
        if (e instanceof ErrorApiLocal || e instanceof ErrorIntegracion) {
          fallar(e.message);
          continue;
        }
        throw e;
      }
    }
  } finally {
    ids.forEach((id) => enVuelo.delete(id));
  }
  const final = ids.map((id) => db.prepare(`SELECT ${COLUMNAS} FROM fijado WHERE id = ?`).get(id) as FilaFijado);
  return { fijados: final.map(publico), aviso_fijar: AVISO_FIJAR, aviso_fijar_en: AVISO_FIJAR_EN };
}

/** Para buscarDuplicado: un post cuyo id ya es de otro fijado no puede ser este. */
function deOtroFijado(db: Database.Database, id: string): (zernioId: string) => boolean {
  const q = db.prepare("SELECT 1 FROM fijado WHERE zernio_post_id = ? AND id <> ?");
  return (zernioId) => !!q.get(zernioId, id);
}

/**
 * Al central como `publicacion` con `tipo: 'fijado'` (version_id = id del fijado: no hay versión de vídeo). Publicado,
 * con su evento de siempre; programado (en Zernio con hora), como `pendiente` con su hora, igual que alQuedarProgramada,
 * para que las reglas de los otros equipos lo vean. Sin hora (en cola en Zernio) no sube hasta que salga.
 */
function subirAlCentral(
  db: Database.Database,
  f: { id: string; marca_id: string; persona_id: string; cuenta_social_id: string },
  estado: "en_zernio" | "publicada" | "fallida",
  zernio_post_id: string | null,
  cuando: string | null,
): void {
  if (!hayCentral()) return;
  if (estado === "en_zernio" && !cuando) return;
  encolarCentral(db, "publicacion", {
    id: f.id,
    cliente_id: f.marca_id,
    cuenta_social_id: f.cuenta_social_id,
    persona_id: f.persona_id,
    version_id: f.id,
    huella_dhash: "",
    tipo: "fijado",
    estado: estado === "en_zernio" ? "pendiente" : estado,
    zernio_post_id,
    publicada_en: estado === "fallida" ? null : cuando,
    eliminado_en: null,
  });
}

/**
 * P4-3: al abrir Fijados, cada fijado `en_zernio` se mira en Zernio (solo GET, nunca envía): si ya salió, `publicada`
 * (y sube al central); si Zernio dice que falló, `fallida` sin id (se puede reenviar). Sin clave o sin red, nada cambia.
 */
export async function actualizarFijadosEnZernio(db: Database.Database, marca_id: string, persona_id: string): Promise<void> {
  const filas = db
    .prepare("SELECT id, cuenta_social_id, zernio_post_id, publicada_en FROM fijado WHERE marca_id = ? AND estado = 'en_zernio' AND zernio_post_id IS NOT NULL AND eliminado_en IS NULL")
    .all(marca_id) as { id: string; cuenta_social_id: string; zernio_post_id: string; publicada_en: string | null }[];
  if (!filas.length) return;
  const simular = simulando();
  try {
    exigirClaveZernio(db, marca_id, simular);
  } catch {
    return;
  }
  const zernio = crearClienteZernio({ clave: () => leerSecreto(db, marca_id, "zernio"), simular });
  for (const f of filas) {
    let post: PostZernio | null;
    try {
      post = await zernio.obtenerPublicacion(f.zernio_post_id);
    } catch (e) {
      registrarError(db, { marca_id, persona_id, sitio: "fijados.actualizar", texto: `No pude mirar en Zernio los fijados pendientes: ${(e as Error)?.message || String(e)}` });
      return;
    }
    const sigue = "id = ? AND estado = 'en_zernio'";
    const ids = { id: f.id, marca_id, persona_id, cuenta_social_id: f.cuenta_social_id };
    if (post?.status === "published") {
      const cuando = horaPublicacion(post) ?? ahoraIso();
      if (db.prepare(`UPDATE fijado SET estado = 'publicada', publicada_en = ?, error = NULL, actualizado_en = ? WHERE ${sigue}`).run(cuando, ahoraIso(), f.id).changes) {
        subirAlCentral(db, ids, "publicada", f.zernio_post_id, cuando);
      }
    } else if (post?.status === "failed" || post?.status === "partial") {
      const motivo = (post.platforms ?? []).map((x) => x.errorMessage).filter(Boolean).join("; ") || "Zernio no pudo publicarlo.";
      if (db.prepare(`UPDATE fijado SET estado = 'fallida', zernio_post_id = NULL, publicada_en = NULL, error = ?, actualizado_en = ? WHERE ${sigue}`).run(motivo.slice(0, 500), ahoraIso(), f.id).changes) {
        if (f.publicada_en) subirAlCentral(db, ids, "fallida", f.zernio_post_id, null); // estaba en el central como programado
      }
    }
  }
}
