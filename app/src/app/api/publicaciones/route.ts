// POST /api/publicaciones: paso 2 de 2. Solo con confirmar:true y el token de la vista previa; publica exactamente lo previsualizado.
import { ok, conSesion, leerJson, ErrorApiLocal } from "@/lib/api";
import { listarPublicaciones, ultimosTipos, LIMITE_PUBLICACIONES, LIMITE_PUBLICACIONES_MAX } from "@/lib/publicaciones";
import { consumirToken } from "@/lib/confirmacion";
import { prepararPublicacion, publicar, comprobarPublicarDirecto, type PedidoPublicar } from "@/lib/publicaciones";
import { tokenDe } from "@/lib/sesion";
import { hayCentral } from "@/lib/central/config";
import { tokenCentralDe } from "@/lib/central/sesion-central";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = conSesion("publicacion.publicar", async (req, ctx) => {
  // v2 (F4b): un clipper en prueba no publica directo (403 en_prueba); el encargo aprobado no pasa por esta ruta.
  const local = tokenDe(req);
  const tokenCentral = hayCentral() && local && ctx.quien === "persona" ? await tokenCentralDe(local) : null;
  await comprobarPublicarDirecto(ctx, tokenCentral, local);
  const cuerpo = await leerJson(req);
  if (cuerpo.confirmar !== true || typeof cuerpo.token_confirmacion !== "string" || !cuerpo.token_confirmacion) {
    throw new ErrorApiLocal("sin_confirmacion", "Para publicar hace falta confirmar con el token de la vista previa. Pide antes la vista previa.");
  }
  const pedido = consumirToken<PedidoPublicar>("publicar", ctx.marca_id, cuerpo.token_confirmacion);
  // Las reglas y el archivo se comprueban otra vez: ha podido pasar tiempo (o otra subida) desde la vista previa.
  const preparada = prepararPublicacion(ctx.db, ctx.marca_id, pedido as unknown as Record<string, unknown>);
  // Regla 37: los avisos (p. ej. un 409 de duplicado sin id) van al lado de la publicación, en español y en inglés.
  const { avisos, avisos_en, ...publicacion } = await publicar(ctx.db, ctx, preparada, { tokenCentral });
  return ok({ publicacion, avisos, avisos_en }, 201);
});

// T8-5: ?limite= (1–1000, por defecto 500) y ?antes=<id> para seguir; `siguiente` es el cursor de la página siguiente o null.
export const GET = conSesion("publicacion.listar", async (req, ctx) => {
  const q = new URL(req.url).searchParams;
  const texto = q.get("limite");
  const limite = texto === null ? LIMITE_PUBLICACIONES : Number(texto);
  if (!Number.isInteger(limite) || limite < 1 || limite > LIMITE_PUBLICACIONES_MAX) {
    throw new ErrorApiLocal("datos_invalidos", `El límite va de 1 a ${LIMITE_PUBLICACIONES_MAX}.`, 400, { mensaje_en: `The limit goes from 1 to ${LIMITE_PUBLICACIONES_MAX}.`, campo: "limite" });
  }
  const publicaciones = listarPublicaciones(ctx.db, ctx.marca_id, { limite, antes: q.get("antes") ?? undefined });
  // Mejoras 19-dic: con el último tipo de cada cuenta, Publicar propone Trial o normal sin otra petición.
  return ok({ publicaciones, siguiente: publicaciones.length === limite ? publicaciones[publicaciones.length - 1].id : null, ultimos_tipos: ultimosTipos(ctx.db, ctx.marca_id) });
});
