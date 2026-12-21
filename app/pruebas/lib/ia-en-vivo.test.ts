// Front fácil 4b (chat en vivo): pedirJsonAClaude con `alTexto` lee `claude -p` por trozos. Formato comprobado con la CLI
// 2.1.353: con --print, `--output-format stream-json` exige `--verbose`; `--include-partial-messages` añade las líneas
// {"type":"stream_event","event":{"type":"content_block_delta","delta":{"type":"text_delta","text":…}}} y al final llega
// {"type":"result","subtype":"success","is_error":false,"result":"<texto entero>"}. Claude SIEMPRE falso.
import { it, expect, beforeEach, afterEach } from "vitest";
import { prepararApp } from "../ayuda";
import { fijarEjecutorIA, pedirJsonAClaude } from "@/lib/ia";
import type { Ejecutor } from "@/integraciones/comun/ejecutor";
import { crearCuenta } from "@/lib/sesion";
import type Database from "better-sqlite3";

let db: Database.Database;
let ids: { marca_id: string; persona_id: string };
let llamadas: string[][];

const linea = (o: unknown) => `${JSON.stringify(o)}\n`;
const delta = (text: string) => linea({ type: "stream_event", event: { type: "content_block_delta", index: 0, delta: { type: "text_delta", text } }, session_id: "s" });
const TROZOS_TEXTO = ['{"respuesta": "Vale, subo', ' los subtítulos.", "cambios": [], ', '"no_se_puede": []}'];
function salidaStream(resultado: { is_error: boolean; result: string }, deltas = TROZOS_TEXTO): string {
  return [
    linea({ type: "system", subtype: "hook_started", hook_name: "SessionStart:startup" }),
    linea({ type: "system", subtype: "init", tools: [] }),
    linea({ type: "stream_event", event: { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } } }),
    ...deltas.map(delta),
    linea({ type: "assistant", message: { content: [{ type: "text", text: deltas.join("") }] } }),
    linea({ type: "result", subtype: resultado.is_error ? "error_during_execution" : "success", ...resultado }),
  ].join("");
}

/** Claude falso que entrega su salida en trozos cortados a mitad de línea, como un tubo de verdad. */
function falso(salida: string, codigo = 0) {
  const e: Ejecutor = async (_p, args, opciones) => {
    if (args.includes("--version")) return { codigo: 0, salida: "2.1.353 (Claude Code)" };
    if (args[0] === "auth") return { codigo: 0, salida: JSON.stringify({ loggedIn: true }) };
    llamadas.push(args);
    for (let i = 0; i < salida.length; i += 37) opciones?.alStdout?.(salida.slice(i, i + 37));
    return { codigo, salida, stdout: salida, stderr: "" };
  };
  fijarEjecutorIA(e);
}

beforeEach(() => {
  ({ db } = prepararApp());
  const c = crearCuenta(db, "ana@ejemplo.com", "contrasena-larga");
  ids = { marca_id: c.marca.id, persona_id: c.persona.id };
  llamadas = [];
});
afterEach(() => fijarEjecutorIA(null));

it("con alTexto: pide stream-json (con --verbose y mensajes parciales), avisa del texto según llega y devuelve el JSON del resultado", async () => {
  const final = TROZOS_TEXTO.join("");
  falso(salidaStream({ is_error: false, result: final }));
  const textos: string[] = [];
  const r = await pedirJsonAClaude(db, ids, "edicion.chat", "pide", { alTexto: (t) => textos.push(t) });
  expect(r).toEqual({ respuesta: "Vale, subo los subtítulos.", cambios: [], no_se_puede: [] });
  const a = llamadas[0];
  expect(a[a.indexOf("--output-format") + 1]).toBe("stream-json");
  expect(a).toContain("--verbose");
  expect(a).toContain("--include-partial-messages");
  expect(a[a.indexOf("--tools") + 1]).toBe("");
  expect(a).toContain("--no-session-persistence");
  // El texto acumulado, trozo a trozo, en orden.
  expect(textos).toEqual([TROZOS_TEXTO[0], TROZOS_TEXTO.slice(0, 2).join(""), final]);
});

it("sin alTexto: la llamada de siempre (salida de texto, sin stream-json)", async () => {
  falso('{"ok": true}');
  expect(await pedirJsonAClaude(db, ids, "edicion.chat", "pide")).toEqual({ ok: true });
  expect(llamadas[0]).not.toContain("--output-format");
  expect(llamadas[0]).not.toContain("--verbose");
});

it("resultado con error de cuota en el stream → respuesta_invalida con causa cuota_claude", async () => {
  falso(salidaStream({ is_error: true, result: "Claude AI usage limit reached|1797817800" }, []), 1);
  await expect(pedirJsonAClaude(db, ids, "edicion.chat", "pide", { alTexto: () => {} })).rejects.toMatchObject({ codigo: "respuesta_invalida", causa: "cuota_claude" });
});

it("resultado con error y código 0 no se toma por bueno aunque el texto parezca JSON", async () => {
  falso(salidaStream({ is_error: true, result: '{"respuesta": "a medias"}' }, []));
  await expect(pedirJsonAClaude(db, ids, "edicion.chat", "pide", { alTexto: () => {} })).rejects.toMatchObject({ codigo: "respuesta_invalida" });
});

it("sin línea result (salida cortada): usa el texto de los trozos", async () => {
  const sinFin = salidaStream({ is_error: false, result: "" }).split("\n").filter((l) => !l.includes('"type":"result"')).join("\n");
  falso(sinFin);
  expect(await pedirJsonAClaude(db, ids, "edicion.chat", "pide", { alTexto: () => {} })).toMatchObject({ respuesta: "Vale, subo los subtítulos." });
});
