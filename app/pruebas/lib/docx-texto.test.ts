// F10 · Windows: el texto de un DOCX sin textutil (que solo existe en macOS). El ZIP se arma aquí, sin programas.
import { describe, it, expect } from "vitest";
import { zip } from "../zip-minimo";
import { archivoDeZip, textoDeDocumentXml, textoDeDocxSinTextutil } from "@/lib/docx-texto";

const DOCUMENTO = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
<w:p><w:r><w:t>Cliente ideal:</w:t></w:r><w:r><w:t xml:space="preserve"> dueñas de </w:t></w:r><w:r><w:t>pymes &amp; autónomas</w:t></w:r></w:p>
<w:p/>
<w:p><w:pPr><w:jc w:val="left"/></w:pPr><w:r><w:t>Edad</w:t><w:tab/><w:t>30–45 &#8220;años&#8221;</w:t><w:br/><w:t>Madrid</w:t></w:r></w:p>
</w:body></w:document>`;

describe("textoDeDocxSinTextutil", () => {
  it("saca los párrafos, tabuladores, saltos y entidades de word/document.xml (deflate)", () => {
    const docx = zip([{ nombre: "[Content_Types].xml", datos: "<Types/>" }, { nombre: "word/document.xml", datos: DOCUMENTO }]);
    expect(textoDeDocxSinTextutil(docx)).toBe("Cliente ideal: dueñas de pymes & autónomas\n\nEdad\t30–45 “años”\nMadrid");
  });
  it("también sin comprimir", () => {
    expect(archivoDeZip(zip([{ nombre: "word/document.xml", datos: "hola", sinComprimir: true }]), "word/document.xml")?.toString()).toBe("hola");
  });
  it("null si no es un ZIP, no tiene word/document.xml o queda vacío", () => {
    expect(textoDeDocxSinTextutil(Buffer.from("PK\x03\x04 esto no es un zip"))).toBeNull();
    expect(textoDeDocxSinTextutil(zip([{ nombre: "otro.xml", datos: "<a/>" }]))).toBeNull();
    expect(textoDeDocxSinTextutil(zip([{ nombre: "word/document.xml", datos: "<w:document><w:body><w:p/></w:body></w:document>" }]))).toBeNull();
  });
  it("textoDeDocumentXml no deja etiquetas", () => {
    expect(textoDeDocumentXml(DOCUMENTO)).not.toMatch(/[<>]/);
  });
});
