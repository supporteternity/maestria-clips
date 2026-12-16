// Contrato api-local (A8): toda ruta de /api pide sesión (o clave de CLI) salvo las que el contrato deja abiertas.
// Recorre TODAS las route.ts: una ruta nueva sin conSesion hace fallar esta prueba.
import { describe, it, expect, beforeAll } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { prepararApp, peticion, params } from "../ayuda";

const API = path.resolve(__dirname, "../../src/app/api");
/** Abiertas por contrato: entrar/crear cuenta/salir, recuperar, la marca pública y su logo (regla 39). */
const ABIERTAS = new Set(["GET /api/sesion", "POST /api/sesion", "DELETE /api/sesion", "POST /api/sesion/recuperar", "POST /api/central/contrasena-nueva", "GET /api/marca/publica", "GET /api/marca/logo"]);
const METODOS = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const;

function rutas(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? rutas(p) : e.name === "route.ts" ? [p] : [];
  });
}

beforeAll(() => {
  prepararApp();
});

describe("Rutas de /api sin sesión → 401", () => {
  const archivos = rutas(API);
  it("hay rutas que recorrer", () => expect(archivos.length).toBeGreaterThan(40));

  for (const archivo of archivos) {
    const url = "/api/" + path.relative(API, path.dirname(archivo)).split(path.sep).join("/");
    it(url, async () => {
      const modulo = (await import(archivo)) as Record<string, unknown>;
      const ids = Object.fromEntries([...url.matchAll(/\[(\w+)\]/g)].map((m) => [m[1], "01NOEXISTE00000000000000AA"]));
      for (const metodo of METODOS) {
        const manejador = modulo[metodo] as ((req: Request, extra: unknown) => Promise<Response>) | undefined;
        if (!manejador || ABIERTAS.has(`${metodo} ${url}`)) continue;
        const r = await manejador(peticion(metodo, url, metodo === "GET" || metodo === "DELETE" ? {} : { cuerpo: {} }), params(ids));
        expect(r.status, `${metodo} ${url}`).toBe(401);
        // Una cabecera Authorization falsa tampoco entra.
        const conClave = peticion(metodo, url, metodo === "GET" || metodo === "DELETE" ? {} : { cuerpo: {} });
        conClave.headers.set("authorization", "Bear" + "er mclips_inventada_" + "0".repeat(16)); // armada al vuelo (cli/pruebas/sin-claves)
        conClave.headers.set("x-mclips-quien", "claude_cli");
        expect((await manejador(conClave, params(ids))).status, `${metodo} ${url} con clave falsa`).toBe(401);
      }
    });
  }
});
