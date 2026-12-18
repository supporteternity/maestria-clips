// GET /api/fijados (lista de la marca) y POST /api/fijados multipart { frases, canal?, visualizaciones?, dias?, archivo | bruto_id + segundo }:
// genera una imagen estilo YouTube por frase con el motor fijado_youtube (F8, V2-FR-063).
import { ok, conSesion, ErrorApiLocal } from "@/lib/api";
import { actualizarFijadosEnZernio, generarFijados, listarFijados, MAXIMO_FRAME_BYTES } from "./fijados";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Margen para las cabeceras del formulario y las 100 frases sobre el tope de la foto. */
const MARGEN_FORMULARIO = 1024 * 1024;

// P4-3: antes de listar, los que están en Zernio sin salir se miran allí (solo GET).
export const GET = conSesion("fijado.ver", async (_req, ctx) => {
  await actualizarFijadosEnZernio(ctx.db, ctx.marca_id, ctx.persona_id);
  return ok({ fijados: listarFijados(ctx.db, ctx.marca_id) });
});

export const POST = conSesion("fijado.generar", async (req, ctx) => {
  const largo = Number(req.headers.get("content-length"));
  if (Number.isFinite(largo) && largo > MAXIMO_FRAME_BYTES + MARGEN_FORMULARIO) {
    throw new ErrorApiLocal("archivo_demasiado_grande", "La foto pasa de 15 MB. Usa una más ligera.", 413, { mensaje_en: "The photo is over 15 MB. Use a lighter one.", campo: "archivo" });
  }
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    throw new ErrorApiLocal("datos_invalidos", "Envía el bloc y el frame como formulario (multipart/form-data).", 400, { mensaje_en: "Send the phrases and the frame as a form (multipart/form-data)." });
  }
  return ok({ tanda: await generarFijados(ctx, form) }, 201);
});
