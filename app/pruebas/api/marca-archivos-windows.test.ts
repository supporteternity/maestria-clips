// F10 · Windows: subir un DOCX a Mi marca sin textutil (solo existe en macOS). Se simula Windows cambiando
// process.platform; no se lanza ningún programa. [sin probar en un PC real]
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { prepararApp, peticion, cookieDe } from "../ayuda";
import { zip } from "../zip-minimo";
import * as sesion from "@/app/api/sesion/route";
import * as archivos from "@/app/api/marca/archivos/route";

let datos: string;
let cookie: string;
const plataformaReal = process.platform;
const ponerPlataforma = (p: NodeJS.Platform) => Object.defineProperty(process, "platform", { value: p, configurable: true });

function subir(archivo: File) {
  const form = new FormData();
  form.set("tipo", "cliente_ideal");
  form.set("archivo", archivo);
  return archivos.POST(new Request("http://127.0.0.1:3000/api/marca/archivos", { method: "POST", headers: { cookie }, body: form }));
}

beforeEach(async () => {
  ({ datos } = prepararApp());
  cookie = cookieDe(await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: "ana@ejemplo.com", contrasena: "contrasena-larga" } })));
  ponerPlataforma("win32");
});
afterEach(() => ponerPlataforma(plataformaReal));

describe("POST /api/marca/archivos en Windows", () => {
  it("un DOCX se lee sin textutil y la ruta de la base va con «/»", async () => {
    const docx = zip([{ nombre: "word/document.xml", datos: '<w:document><w:body><w:p><w:r><w:t>Dueñas de pymes</w:t></w:r></w:p></w:body></w:document>' }]);
    const r = await subir(new File([new Uint8Array(docx)], "cliente.docx"));
    expect(r.status).toBe(201);
    const a = await r.json();
    expect(a.texto_extraido).toBe("Dueñas de pymes");
    expect(a.ruta).toMatch(/^marca\/[^\\/]+\.docx$/);
    expect(fs.existsSync(path.join(datos, a.ruta))).toBe(true);
  });

  it("un PDF se guarda sin texto (no hay PDFKit): la persona puede pegar el texto", async () => {
    const r = await subir(new File(["%PDF-1.4 hola"], "oferta.pdf"));
    expect(r.status).toBe(201);
    expect((await r.json()).texto_extraido).toBeNull();
  });
});
