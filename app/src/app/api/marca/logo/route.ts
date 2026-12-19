// Logo de la marca (contrato, regla 23; FR-006). Por defecto, el de Maestria (/maestria-m.png).
// POST: sube PNG, JPEG o WebP (por bytes mágicos, ≤ 2 MB) a datos/marca/logo-<ulid>.limpio.<ext> (sin fondo blanco ni márgenes: PNG). GET (sin sesión, regla 39): la imagen. DELETE: vuelve al de Maestria.
// Un logo subido antes de la limpieza se limpia en el primer GET o render (limpiarLogoAntiguo; el original se queda en datos/).
import { ok, fallo, conSesion, ErrorApiLocal, exigirPeticionLocal, marcaActual } from "@/lib/api";
import { obtenerBase } from "@/lib/base";
import { MAXIMO_LOGO_BYTES, fijarLogo, formatoLogo, guardarLogo, limpiarLogoAntiguo, logoDeLaMarca } from "@/lib/marca";
import { limpiarLogo } from "@/lib/logo-limpio";
import { exigirEditar } from "@/lib/central/rol-edicion";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Regla 41: cada error lleva su mensaje en inglés.
const invalido = (mensaje: string, mensaje_en: string) => new ErrorApiLocal("datos_invalidos", mensaje, 400, { mensaje_en });
const GRANDE = ["El logo pasa de 2 MB. Usa una imagen más ligera.", "The logo is over 2 MB. Use a lighter image."] as const;

export const POST = conSesion("marca.subir_logo", async (req, ctx) => {
  exigirEditar(ctx); // como PUT /api/marca (diseño 2026-12-18 §2)
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    throw invalido("Envía el logo como formulario (multipart/form-data).", "Send the logo as a form (multipart/form-data).");
  }
  const archivo = form.get("archivo");
  if (!(archivo instanceof File)) throw invalido("Falta el archivo del logo.", "The logo file is missing.");
  if (archivo.size > MAXIMO_LOGO_BYTES) throw invalido(...GRANDE);
  const bytes = new Uint8Array(await archivo.arrayBuffer());
  if (bytes.length > MAXIMO_LOGO_BYTES) throw invalido(...GRANDE);
  const formato = formatoLogo(bytes);
  if (!formato) throw invalido("Formato no admitido: el logo tiene que ser PNG, JPEG o WebP (SVG no).", "Format not supported: the logo must be PNG, JPEG or WebP (not SVG).");

  // Sin cuadrado blanco (diseño 2026-12-18): fuera el fondo blanco liso y los márgenes; si no se puede, el original tal cual.
  let limpio: ReturnType<typeof limpiarLogo>;
  try {
    limpio = limpiarLogo(bytes);
  } catch {
    // ffmpeg no está o agotó el tiempo: el original sin marcar, para que el GET o el render lo limpien después
    return ok(fijarLogo(ctx.db, ctx.marca_id, guardarLogo(bytes, formato.ext, false)), 201);
  }
  return ok(fijarLogo(ctx.db, ctx.marca_id, guardarLogo(limpio?.bytes ?? bytes, limpio?.ext ?? formato.ext)), 201);
});

// Regla 39: el GET no pide sesión (la entrada enseña el logo) y no registra actividad. Sí exige petición local (A8).
export async function GET(req: Request): Promise<Response> {
  const noLocal = exigirPeticionLocal(req);
  if (noLocal) return noLocal;
  const db = obtenerBase();
  const marca_id = marcaActual(db);
  if (marca_id) limpiarLogoAntiguo(db, marca_id);
  const logo = logoDeLaMarca(db);
  if (!logo) return fallo("sin_logo", "La marca no tiene logo propio: se usa el de Maestria.", 404, {}, { mensaje_en: "The brand has no logo of its own: the Maestria one is used." });
  return new Response(new Uint8Array(logo.bytes), {
    status: 200,
    headers: { "content-type": logo.tipo, "content-length": String(logo.bytes.length), "cache-control": "no-store", "x-content-type-options": "nosniff" },
  });
}

export const DELETE = conSesion("marca.quitar_logo", async (_req, ctx) => {
  exigirEditar(ctx);
  return ok(fijarLogo(ctx.db, ctx.marca_id, null));
});
