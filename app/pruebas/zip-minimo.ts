// Ayuda de pruebas: un ZIP mínimo armado a mano (para los DOCX de F10 · Windows), sin programas externos.
import zlib from "node:zlib";

/** Un ZIP mínimo (cabeceras locales + directorio central), con cada archivo deflate o sin comprimir. */
export function zip(archivos: { nombre: string; datos: string; sinComprimir?: boolean }[]): Buffer {
  const locales: Buffer[] = [];
  const centrales: Buffer[] = [];
  let desplazamiento = 0;
  for (const a of archivos) {
    const crudo = Buffer.from(a.datos, "utf8");
    const datos = a.sinComprimir ? crudo : zlib.deflateRawSync(crudo);
    const nombre = Buffer.from(a.nombre, "utf8");
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(a.sinComprimir ? 0 : 8, 8);
    local.writeUInt32LE(datos.length, 18);
    local.writeUInt32LE(crudo.length, 22);
    local.writeUInt16LE(nombre.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(a.sinComprimir ? 0 : 8, 10);
    central.writeUInt32LE(datos.length, 20);
    central.writeUInt32LE(crudo.length, 24);
    central.writeUInt16LE(nombre.length, 28);
    central.writeUInt32LE(desplazamiento, 42);
    locales.push(local, nombre, datos);
    centrales.push(central, nombre);
    desplazamiento += 30 + nombre.length + datos.length;
  }
  const cd = Buffer.concat(centrales);
  const fin = Buffer.alloc(22);
  fin.writeUInt32LE(0x06054b50, 0);
  fin.writeUInt16LE(archivos.length, 8);
  fin.writeUInt16LE(archivos.length, 10);
  fin.writeUInt32LE(cd.length, 12);
  fin.writeUInt32LE(desplazamiento, 16);
  return Buffer.concat([...locales, cd, fin]);
}

