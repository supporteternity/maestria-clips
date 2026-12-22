// Música de la marca (diseño 2026-12-14, parte B; contrato api-local.md, regla 55).
// GET: las pistas de la marca (sin rutas del disco). POST: sube una pista (multipart `archivo`): MP3, M4A o WAV por bytes
// mágicos, ≤ 30 MB y de 5 s a 15 min, a datos/marca/musica/<id>.<ext>. El nombre visible es el del archivo sin extensión.
import { ok, conSesion, ErrorApiLocal } from "@/lib/api";
import { guardarPista, listarPistasConBpm, MAXIMO_PISTA_BYTES } from "@/lib/musica";
import { exigirEditar } from "@/lib/central/rol-edicion";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = conSesion("marca.listar_musica", async (_req, ctx) => ok({ pistas: await listarPistasConBpm(ctx.db, ctx.marca_id) })); // con bpm (Fase 7 · R3)

const DEMASIADO_GRANDE = () =>
  new ErrorApiLocal("archivo_demasiado_grande", "La pista pasa de 30 MB. Sube una más ligera.", 413, {
    mensaje_en: "The track is larger than 30 MB. Upload a lighter one.",
    campo: "archivo",
  });
/** Margen para las cabeceras del formulario multipart sobre el tope del archivo. */
const MARGEN_FORMULARIO = 1024 * 1024;

export const POST = conSesion("marca.subir_musica", async (req, ctx) => {
  exigirEditar(ctx);
  // Revisión del 14-dic: formData() lee el cuerpo entero; un cuerpo que ya dice ser enorme se rechaza antes.
  const largo = Number(req.headers.get("content-length"));
  if (Number.isFinite(largo) && largo > MAXIMO_PISTA_BYTES + MARGEN_FORMULARIO) throw DEMASIADO_GRANDE();
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    throw new ErrorApiLocal("datos_invalidos", "Envía la pista como formulario (multipart/form-data).", 400, {
      mensaje_en: "Send the track as a form (multipart/form-data).",
      campo: "archivo",
    });
  }
  const archivo = form.get("archivo");
  if (!(archivo instanceof File)) {
    throw new ErrorApiLocal("datos_invalidos", "Falta el archivo de la pista.", 400, { mensaje_en: "The track file is missing.", campo: "archivo" });
  }
  // Sin Content-Length (o con uno falso), el tamaño real del archivo.
  if (archivo.size > MAXIMO_PISTA_BYTES) throw DEMASIADO_GRANDE();
  const bytes = new Uint8Array(await archivo.arrayBuffer());
  return ok(await guardarPista(ctx.db, ctx, { nombre: archivo.name, bytes }), 201);
});
