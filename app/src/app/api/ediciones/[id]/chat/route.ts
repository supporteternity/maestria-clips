// POST /api/ediciones/:id/chat { texto } (Versiones v2, diseño 2026-12-13 §3–§5, §7, §8 y §10): la persona pide un cambio con
// sus palabras; Claude (sin herramientas) lo traduce a la lista cerrada de cambios del §4; la app la valida y, si cambia algo,
// crea la edición hija (origen chat) y encola su render, como POST /api/ediciones/:id/cambios.
// 200 { mensaje_id, respuesta, edicion_id?, trabajo_id?, no_se_puede } · 400 · 404 · 409 chat_en_curso / edicion_en_curso /
// sin_segmentos / claude_no_conectado · 422 cambio_invalido { motivos } · 429 tope_chat { tope, reinicia_en } ·
// 502 respuesta_invalida · 503 sin_conexion.
import type Database from "better-sqlite3";
import { ok, fallo, conSesion, leerJson, ErrorApiLocal, type Contexto } from "@/lib/api";
import { exigirEditar } from "@/lib/central/rol-edicion";
import { pedirJsonAClaude } from "@/lib/ia";
import { registrarActividad, registrarError } from "@/lib/registro";
import {
  aplicarALaEdicion,
  cargarEdicionMedida,
  crearEdicionHija,
  edicionEnCursoDeOrigen,
  exigirMontaje,
  respuestaCambioInvalido,
  respuestaEnCurso,
  type EdicionCargada,
} from "@/lib/cambiar-edicion";
import { construirPromptChat, construirPromptReintento, inicioDelDiaLocal, SITIO_CHAT, TOPE_PEDIDO, topeDiario } from "@/lib/edicion-chat";
import { leerRespuestaChat } from "@/lib/edicion-cambios";
import { chatEnVuelo, datosDelPrompt, guardarMensaje, historialReciente, mensajesDeHoy, reiniciaEn } from "@/lib/chat-edicion";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const TIEMPO_CLAUDE_MS = 120_000;
const NO_VALIDO = "Claude no ha devuelto un cambio válido. No se ha tocado nada.";
const NO_VALIDO_EN = "Claude did not return a valid change. Nothing has been touched.";
const NO_APLICABLE = "Claude ha propuesto un cambio que no se puede hacer. No se ha tocado nada.";

/** Logs (§10): el resultado del chat y la edición nueva, sin copiar el prompt ni el pedido. */
function anotar(db: Database.Database, ctx: Contexto, resultado: string): void {
  registrarActividad(db, { marca_id: ctx.marca_id, persona_id: ctx.persona_id, quien: ctx.quien, tipo: "clip.editar", donde: "edicion.chat", resultado });
}

async function conversar(ctx: Contexto, base: EdicionCargada, pedido: string): Promise<Response> {
  const { db } = ctx;
  const ids = { marca_id: ctx.marca_id, persona_id: ctx.persona_id };
  const comun = { ...ids, clip_origen_id: base.clipOrigen.id, edicion_base_id: base.edicion.id };
  const historial = historialReciente(db, ctx.marca_id, base.clipOrigen.id);
  guardarMensaje(db, { ...comun, rol: "persona", texto: pedido });
  const prompt = construirPromptChat(datosDelPrompt(db, ctx.marca_id, base, pedido, historial));

  // Los errores de Claude (sin conexión, sin sesión, cuota, tiempo, salida que no es JSON) se propagan tal cual; el chat
  // guarda que hubo un error para que el historial no quede con una pregunta sin respuesta.
  const pedir = async (p: string) => {
    try {
      return await pedirJsonAClaude(db, ids, SITIO_CHAT, p, { timeoutMs: TIEMPO_CLAUDE_MS });
    } catch (e) {
      guardarMensaje(db, { ...comun, rol: "claude", texto: (e as Error)?.message || "Error al hablar con Claude.", resultado: "error" });
      anotar(db, ctx, `error: ${(e as { codigo?: string })?.codigo ?? "desconocido"}`);
      throw e;
    }
  };
  // Como mucho DOS llamadas a Claude por mensaje (§8): un solo reintento, si la respuesta no tiene la forma pedida o si
  // la tiene pero su lista de cambios no se puede aplicar (entonces con los motivos).
  let llamadas = 1;
  let leida = leerRespuestaChat(await pedir(prompt));
  if (!leida.ok) {
    llamadas++;
    leida = leerRespuestaChat(await pedir(construirPromptReintento(prompt, leida.errores)));
  }
  if (!leida.ok) {
    guardarMensaje(db, { ...comun, rol: "claude", texto: NO_VALIDO, resultado: "invalido" });
    registrarError(db, { ...ids, sitio: SITIO_CHAT, texto: `respuesta_invalida: ${leida.errores.join(" | ")}`.slice(0, 2000) });
    anotar(db, ctx, "invalido");
    return fallo("respuesta_invalida", NO_VALIDO, 502, {}, { mensaje_en: NO_VALIDO_EN });
  }

  let { respuesta, cambios, no_se_puede } = leida.respuesta;
  let r = aplicarALaEdicion(db, ctx.marca_id, base, cambios);
  if (!r.ok && llamadas < 2) {
    const motivos = r.motivos.map((m) => (m.indice >= 0 ? `cambio ${m.indice + 1}: ${m.motivo}` : m.motivo));
    const otra = leerRespuestaChat(await pedir(construirPromptReintento(prompt, motivos)));
    if (otra.ok) {
      ({ respuesta, cambios, no_se_puede } = otra.respuesta);
      r = aplicarALaEdicion(db, ctx.marca_id, base, cambios);
    }
  }
  if (!r.ok) {
    // La respuesta de Claude no se aplica (todo o nada) ni se enseña como si se hubiera hecho.
    guardarMensaje(db, { ...comun, rol: "claude", texto: NO_APLICABLE, resultado: "invalido" });
    anotar(db, ctx, "invalido: cambio no aplicable");
    return respuestaCambioInvalido(r.motivos);
  }
  if (r.cambiado) {
    const hecho = crearEdicionHija(db, ids, base, r.nuevo, { origen: "chat", cambios, pedido });
    if ("en_curso" in hecho) {
      guardarMensaje(db, { ...comun, rol: "claude", texto: "Otra edición de este clip empezó mientras Claude pensaba. No se ha tocado nada.", resultado: "error" });
      anotar(db, ctx, "error: edicion_en_curso");
      return ok(respuestaEnCurso(hecho.en_curso), 409);
    }
    const mensaje_id = guardarMensaje(db, { ...comun, rol: "claude", texto: respuesta, resultado: "cambio", edicion_nueva_id: hecho.edicion_id, no_se_puede });
    anotar(db, ctx, `cambio: edición ${hecho.edicion_id}`);
    return ok({ mensaje_id, respuesta, edicion_id: hecho.edicion_id, trabajo_id: hecho.trabajo_id, no_se_puede });
  }
  // Sin cambios: «no se puede» si Claude dice qué no se puede; si no (pide que se aclare algo), resultado null.
  const mensaje_id = guardarMensaje(db, { ...comun, rol: "claude", texto: respuesta, resultado: no_se_puede.length ? "no_se_puede" : null, no_se_puede });
  anotar(db, ctx, no_se_puede.length ? `no_se_puede: ${no_se_puede.length}` : "sin_cambios");
  return ok({ mensaje_id, respuesta, no_se_puede });
}

// Tipo de actividad de una ruta vecina (editar un clip): el texto de un tipo nuevo va en i18n/textos.ts.
export const POST = conSesion<{ id: string }>("clip.editar", async (req, ctx, { id }) => {
  exigirEditar(ctx);
  const { texto } = await leerJson(req);
  if (typeof texto !== "string" || !texto.trim() || texto.trim().length > TOPE_PEDIDO) {
    throw new ErrorApiLocal("datos_invalidos", `Escribe qué quieres cambiar (de 1 a ${TOPE_PEDIDO} caracteres).`, 400, { mensaje_en: `Type what you want to change (1 to ${TOPE_PEDIDO} characters).`, campo: "texto" });
  }
  const pedido = texto.trim();
  const base = await cargarEdicionMedida(ctx.db, ctx.marca_id, id);
  if (!base) return fallo("no_encontrado", "No existe esa edición.", 404, {}, { mensaje_en: "That edit does not exist." });

  const ahora = new Date();
  const tope = topeDiario();
  if (mensajesDeHoy(ctx.db, ctx.marca_id, inicioDelDiaLocal(ahora)) >= tope) {
    return ok(
      {
        error: {
          codigo: "tope_chat",
          mensaje: `Hoy ya has usado los ${tope} cambios con Claude. Se reinicia a las 00:00.`,
          mensaje_en: `You have used today's ${tope} changes with Claude. It resets at 00:00.`,
          tope,
          reinicia_en: reiniciaEn(ahora),
        },
      },
      429,
    );
  }
  const enVuelo = chatEnVuelo();
  if (enVuelo.has(ctx.marca_id)) {
    throw new ErrorApiLocal("chat_en_curso", "Claude todavía está con el cambio anterior. Espera a que responda.", 409, { mensaje_en: "Claude is still working on the previous change. Wait for its answer." });
  }
  const ya = edicionEnCursoDeOrigen(ctx.db, ctx.marca_id, base.clipOrigen.id);
  if (ya) return ok(respuestaEnCurso(ya), 409);
  exigirMontaje(base);

  // Mirar y marcar sin await en medio: nada se cuela entre los dos.
  enVuelo.add(ctx.marca_id);
  try {
    return await conversar(ctx, base, pedido);
  } finally {
    enVuelo.delete(ctx.marca_id);
  }
});
