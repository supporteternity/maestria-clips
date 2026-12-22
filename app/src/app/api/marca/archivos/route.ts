// POST /api/marca/archivos: sube PDF, DOCX, TXT o MD de cliente ideal, oferta, competencia o tono (FR-007), de hasta 50 MB (regla 43).
// Se extrae el texto de TXT y MD tal cual, el de DOCX con `textutil` y el de PDF con PDFKit (por `osascript`), los dos
// de macOS y sin dependencias. Un DOCX o PDF que no se pueda leer (p. ej. un PDF escaneado) queda con texto_extraido = null.
// F10 · Windows (y Linux): no hay textutil ni PDFKit. El DOCX se lee en la propia app (lib/docx-texto.ts); el PDF queda
// guardado sin texto (como uno escaneado): la persona puede pegar el texto en Mi marca. [sin probar en un PC real]
import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { ok, conSesion, ErrorApiLocal } from "@/lib/api";
import { carpetaDatos } from "@/lib/base";
import { nuevoId } from "@/lib/ulid";
import { TIPOS_ARCHIVO_MARCA, MAXIMO_ARCHIVO_MARCA_BYTES } from "@/lib/configuracion-ui";
import { ahoraIso } from "@/lib/fechas";
import { textoDeDocxSinTextutil } from "@/lib/docx-texto";
import { exigirEditar } from "@/lib/central/rol-edicion";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const TIPOS: readonly string[] = TIPOS_ARCHIVO_MARCA;
const EXTENSIONES = [".pdf", ".docx", ".txt", ".md"];

/** Un DOCX es un ZIP: si no empieza por «PK\x03\x04», no se le pasa a textutil (que lo leería como texto plano). */
const esZip = (b: Buffer) => b.length > 4 && b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04;

/** Texto de un DOCX con `textutil -convert txt -stdout`; null si falla o queda vacío. */
function textoDeDocx(ruta: string): Promise<string | null> {
  return new Promise((resolve) => {
    execFile("textutil", ["-convert", "txt", "-stdout", ruta], { timeout: 15_000, maxBuffer: 5 * 1024 * 1024, shell: false }, (err, stdout) => {
      const texto = err ? "" : `${stdout ?? ""}`.trim();
      resolve(texto ? texto : null);
    });
  });
}

/** Un PDF empieza por «%PDF-»: si no, no se le pasa a PDFKit. */
const esPdf = (b: Buffer) => b.subarray(0, 5).toString("latin1") === "%PDF-";

// JXA: abre el PDF con PDFKit y devuelve su texto (vacío si no se puede abrir o no tiene texto, como uno escaneado).
const LEER_PDF = 'ObjC.import("PDFKit"); function run(a) { const d = $.PDFDocument.alloc.initWithURL($.NSURL.fileURLWithPath(a[0])); if (d.isNil()) return ""; const s = d.string; return s.isNil() ? "" : s.js; }';

/** Texto de un PDF con PDFKit de macOS; null si falla o queda vacío. */
function textoDePdf(ruta: string): Promise<string | null> {
  return new Promise((resolve) => {
    execFile("osascript", ["-l", "JavaScript", "-e", LEER_PDF, ruta], { timeout: 30_000, maxBuffer: 5 * 1024 * 1024, shell: false }, (err, stdout) => {
      const texto = err ? "" : `${stdout ?? ""}`.trim();
      resolve(texto ? texto : null);
    });
  });
}

const DEMASIADO_GRANDE = () =>
  new ErrorApiLocal("archivo_demasiado_grande", "El archivo pasa de 50 MB. Sube uno más pequeño o pega el texto en Mi marca.", 413, {
    mensaje_en: "The file is larger than 50 MB. Upload a smaller one or paste the text in My brand.",
    campo: "archivo",
  });

export const POST = conSesion("marca.subir_archivo", async (req, ctx) => {
  exigirEditar(ctx);
  // formData() lee el cuerpo entero: uno que ya dice ser enorme se rechaza antes (1 MB de margen para el formulario).
  const largo = Number(req.headers.get("content-length"));
  if (Number.isFinite(largo) && largo > MAXIMO_ARCHIVO_MARCA_BYTES + 1024 * 1024) throw DEMASIADO_GRANDE();
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    throw new ErrorApiLocal("datos_invalidos", "Envía el archivo como formulario (multipart/form-data).");
  }
  const tipo = form.get("tipo");
  const archivo = form.get("archivo");
  if (typeof tipo !== "string" || !TIPOS.includes(tipo)) throw new ErrorApiLocal("datos_invalidos", "Tipo no válido: cliente_ideal, oferta, competencia o tono.");
  if (!(archivo instanceof File)) throw new ErrorApiLocal("datos_invalidos", "Falta el archivo.");
  if (archivo.size > MAXIMO_ARCHIVO_MARCA_BYTES) throw DEMASIADO_GRANDE();
  const ext = path.extname(archivo.name).toLowerCase();
  if (!EXTENSIONES.includes(ext)) throw new ErrorApiLocal("datos_invalidos", "Formato no admitido: usa PDF, DOCX, TXT o MD.");

  const id = nuevoId();
  const relativa = path.posix.join("marca", `${id}${ext}`); // en la base, siempre con «/» (también en Windows)
  const absoluta = path.join(carpetaDatos(), "marca", `${id}${ext}`);
  const enMac = process.platform === "darwin";
  fs.mkdirSync(path.dirname(absoluta), { recursive: true });
  const bytes = Buffer.from(await archivo.arrayBuffer());
  fs.writeFileSync(absoluta, bytes);
  const texto =
    ext === ".txt" || ext === ".md"
      ? bytes.toString("utf8")
      : ext === ".docx" && esZip(bytes)
        ? enMac
          ? await textoDeDocx(absoluta)
          : textoDeDocxSinTextutil(bytes)
        : ext === ".pdf" && esPdf(bytes) && enMac
          ? await textoDePdf(absoluta)
          : null;

  const ahora = ahoraIso();
  ctx.db
    .prepare(
      `INSERT INTO archivo_marca (id, marca_id, persona_id, tipo, ruta, nombre, texto_extraido, creado_en, actualizado_en) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(id, ctx.marca_id, ctx.persona_id, tipo, relativa, nombreDocumento(archivo.name), texto, ahora, ahora);
  const fila = ctx.db.prepare("SELECT id, marca_id, tipo, ruta, nombre, texto_extraido, creado_en, actualizado_en, eliminado_en FROM archivo_marca WHERE id = ?").get(id);
  return ok(fila, 201);
});

/** El nombre real del documento (migración 0007): sin carpetas, sin espacios a los lados y de 200 caracteres como mucho. */
function nombreDocumento(nombre: string): string | null {
  const limpio = path.basename(nombre.replace(/\\/g, "/")).trim().slice(0, 200);
  return limpio || null;
}

/** GET /api/marca/archivos (hallazgo 3 del recorrido del 12-dic): los documentos de Mi marca, el más nuevo primero, sin su texto. */
export const GET = conSesion("marca.listar_archivos", async (_req, ctx) => {
  const filas = ctx.db
    .prepare("SELECT id, tipo, nombre, texto_extraido IS NOT NULL AS con_texto, creado_en FROM archivo_marca WHERE marca_id = ? AND eliminado_en IS NULL ORDER BY creado_en DESC, id DESC")
    .all(ctx.marca_id) as { id: string; tipo: string; nombre: string | null; con_texto: number; creado_en: string }[];
  return ok({ archivos: filas.map((f) => ({ ...f, con_texto: f.con_texto === 1 })) });
});
