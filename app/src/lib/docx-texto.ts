// F10 · Windows (y Linux): el texto de un DOCX sin `textutil` (solo existe en macOS) ni dependencias. Un DOCX es un ZIP:
// se busca word/document.xml en el directorio central, se descomprime con zlib (deflate o sin comprimir) y se sacan
// los párrafos (<w:p>) con sus textos (<w:t>), tabuladores y saltos. Cualquier cosa rara → null (como un DOCX ilegible).
import zlib from "node:zlib";

const MAXIMO_XML = 50 * 1024 * 1024;

/** El contenido de un archivo dentro de un ZIP, o null si no está o no se puede leer. */
export function archivoDeZip(zip: Buffer, nombre: string): Buffer | null {
  // Fin del directorio central: firma 0x06054b50 en los últimos 22 + 65535 bytes.
  let fin = -1;
  for (let i = zip.length - 22; i >= Math.max(0, zip.length - 22 - 0xffff); i--) {
    if (zip.readUInt32LE(i) === 0x06054b50) {
      fin = i;
      break;
    }
  }
  if (fin < 0) return null;
  const entradas = zip.readUInt16LE(fin + 10);
  let p = zip.readUInt32LE(fin + 16);
  for (let n = 0; n < entradas && p + 46 <= zip.length; n++) {
    if (zip.readUInt32LE(p) !== 0x02014b50) return null;
    const metodo = zip.readUInt16LE(p + 10);
    const comprimido = zip.readUInt32LE(p + 20);
    const largoNombre = zip.readUInt16LE(p + 28);
    const largoExtra = zip.readUInt16LE(p + 30);
    const largoComentario = zip.readUInt16LE(p + 32);
    const local = zip.readUInt32LE(p + 42);
    const este = zip.subarray(p + 46, p + 46 + largoNombre).toString("utf8");
    p += 46 + largoNombre + largoExtra + largoComentario;
    if (este !== nombre) continue;
    if (local + 30 > zip.length || zip.readUInt32LE(local) !== 0x04034b50) return null;
    const inicio = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
    const datos = zip.subarray(inicio, inicio + comprimido);
    try {
      if (metodo === 0) return Buffer.from(datos);
      if (metodo === 8) return zlib.inflateRawSync(datos, { maxOutputLength: MAXIMO_XML });
    } catch {
      return null;
    }
    return null;
  }
  return null;
}

const ENTIDADES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const desescapar = (s: string) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, e: string) => {
    if (e[0] !== "#") return ENTIDADES[e.toLowerCase()] ?? "";
    const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
    try {
      return String.fromCodePoint(n);
    } catch {
      return "";
    }
  });

/** El texto de word/document.xml: un párrafo por línea. */
export function textoDeDocumentXml(xml: string): string {
  const parrafos: string[] = [];
  for (const m of xml.matchAll(/<w:p[\s>][\s\S]*?<\/w:p>|<w:p\/>/g)) {
    let linea = "";
    for (const t of m[0].matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:tab\/>|<w:br\/>|<w:cr\/>/g)) {
      if (t[1] !== undefined) linea += desescapar(t[1]);
      else linea += t[0] === "<w:tab/>" ? "\t" : "\n";
    }
    parrafos.push(linea);
  }
  return parrafos.join("\n").trim();
}

/** Texto de un DOCX (en memoria); null si no es un DOCX legible o queda vacío. */
export function textoDeDocxSinTextutil(docx: Buffer): string | null {
  const xml = archivoDeZip(docx, "word/document.xml");
  if (!xml) return null;
  const texto = textoDeDocumentXml(xml.toString("utf8"));
  return texto || null;
}
