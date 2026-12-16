// Maestria Clips · copia de la base antes de actualizar en Windows (la llama windows/actualizar.ps1).
//   node windows/copia-base.cjs <carpeta app> <maestria.db> <copia.db>
// En Windows no suele haber sqlite3: se usa el better-sqlite3 que ya trae la app. VACUUM INTO y no copiar el archivo: la
// base va en modo WAL y lo último escrito puede estar solo en maestria.db-wal (SC-009). Después se comprueba que la copia
// está sana. Sale con 0 si todo va bien; con otro código (y un mensaje) si no. Nunca toca la base original.
'use strict';
const path = require('node:path');
const fs = require('node:fs');
const { createRequire } = require('node:module');

const [app, origen, destino] = process.argv.slice(2);
if (!app || !origen || !destino) {
  console.error('Uso: node copia-base.cjs <carpeta app> <maestria.db> <copia.db>');
  process.exit(2);
}
if (fs.existsSync(destino)) {
  console.error(`Ya existe ${destino}: no se pisa.`);
  process.exit(2);
}
let Database;
try {
  Database = createRequire(path.join(app, 'package.json'))('better-sqlite3');
} catch (e) {
  console.error(`No encuentro better-sqlite3 en ${app} (¿faltan las dependencias de la app?): ${e.message}`);
  process.exit(3);
}
try {
  fs.mkdirSync(path.dirname(destino), { recursive: true });
  const db = new Database(origen, { fileMustExist: true });
  try {
    db.prepare('VACUUM INTO ?').run(destino);
  } finally {
    db.close();
  }
  const copia = new Database(destino, { readonly: true, fileMustExist: true });
  let estado;
  try {
    estado = copia.pragma('integrity_check', { simple: true });
  } finally {
    copia.close();
  }
  if (estado !== 'ok') {
    console.error(`La copia no está bien (integrity_check: ${estado}).`);
    process.exit(4);
  }
  console.log(destino);
} catch (e) {
  console.error(`No se pudo copiar la base: ${e.message}`);
  process.exit(1);
}
