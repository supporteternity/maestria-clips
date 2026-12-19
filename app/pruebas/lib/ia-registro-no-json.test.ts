// T15 (prueba real, 19-dic): «Clonar edición» falló con «no es JSON» y el registro solo guardaba los 300 primeros
// caracteres: no se podía saber si la respuesta llegó cortada o mal formada. Ahora guarda también su longitud y el final.
import { it, expect, beforeEach, afterEach } from "vitest";
import { prepararApp } from "../ayuda";
import { fijarEjecutorIA, pedirJsonAClaude } from "@/lib/ia";
import type { Ejecutor } from "@/integraciones/comun/ejecutor";
import { crearCuenta } from "@/lib/sesion";
import type Database from "better-sqlite3";

let db: Database.Database;
let ids: { marca_id: string; persona_id: string };
const SALIDA = "```json\n{\"spec\":{\"_nota\":\"" + "una frase de la nota ".repeat(250) + "y aquí se corta FINAL_CORTADO";

beforeEach(() => {
  ({ db } = prepararApp());
  const c = crearCuenta(db, "ana@ejemplo.com", "contrasena-larga");
  ids = { marca_id: c.marca.id, persona_id: c.persona.id };
  const falso: Ejecutor = async (_p, args) => {
    if (args.includes("--version")) return { codigo: 0, salida: "2.1.337 (Claude Code)" };
    if (args[0] === "auth") return { codigo: 0, salida: JSON.stringify({ loggedIn: true }) };
    return { codigo: 0, salida: SALIDA, stdout: SALIDA };
  };
  fijarEjecutorIA(falso);
});
afterEach(() => fijarEjecutorIA(null));

it("sin JSON, el error guardado dice la longitud de la respuesta y cómo acaba", async () => {
  await expect(pedirJsonAClaude(db, ids, "estilos.enlace", "mira")).rejects.toMatchObject({ codigo: "respuesta_invalida" });
  const { texto } = db.prepare("SELECT texto FROM error_app WHERE sitio = 'estilos.enlace'").get() as { texto: string };
  expect(texto).toContain(`${SALIDA.length} caracteres`);
  expect(texto).toContain("FINAL_CORTADO");
  expect(texto.length).toBeLessThanOrEqual(2000);
});
