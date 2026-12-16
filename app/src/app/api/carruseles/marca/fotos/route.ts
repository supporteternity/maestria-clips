// POST /api/carruseles/marca/fotos multipart { tipo: "foto"|"estilo", archivo } (regla 56): JPG, PNG o WebP de hasta
// 15 MB, a marca/fotos/ o marca/estilo/ del perfil del kit. Máximo 2 fotos y 3 estilos (409 limite_fotos).
import { exigirEditar } from "@/lib/central/rol-edicion";
import { ok, conSesion, ErrorApiLocal } from "@/lib/api";
import { MAXIMO_FOTO_BYTES, subirFotoMarca } from "@/lib/carruseles";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const DEMASIADO_GRANDE = () =>
  new ErrorApiLocal("archivo_demasiado_grande", "La imagen pasa de 15 MB. Usa una más ligera.", 413, { mensaje_en: "The image is over 15 MB. Use a lighter one.", campo: "archivo" });
/** Margen para las cabeceras del formulario multipart sobre el tope del archivo. */
const MARGEN_FORMULARIO = 1024 * 1024;

export const POST = conSesion("carrusel.marca_subir_foto", async (req, ctx) => {
  exigirEditar(ctx);
  // formData() lee el cuerpo entero: uno que ya dice ser enorme se rechaza antes (como marca/musica).
  const largo = Number(req.headers.get("content-length"));
  if (Number.isFinite(largo) && largo > MAXIMO_FOTO_BYTES + MARGEN_FORMULARIO) throw DEMASIADO_GRANDE();
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    throw new ErrorApiLocal("datos_invalidos", "Envía la imagen como formulario (multipart/form-data).", 400, { mensaje_en: "Send the image as a form (multipart/form-data).", campo: "archivo" });
  }
  const archivo = form.get("archivo");
  if (!(archivo instanceof File)) throw new ErrorApiLocal("datos_invalidos", "Falta la imagen.", 400, { mensaje_en: "The image is missing.", campo: "archivo" });
  if (archivo.size > MAXIMO_FOTO_BYTES) throw DEMASIADO_GRANDE();
  return ok(subirFotoMarca(ctx.db, ctx, form.get("tipo"), new Uint8Array(await archivo.arrayBuffer())), 201);
});
