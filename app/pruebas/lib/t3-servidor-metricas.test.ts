// T3 · V2-FR-092: «Preparar mi Supabase» deja lista la lectura horaria (fijar_destino_metricas + secreto
// METRICAS_HORA_CLAVE de la función). V2-FR-091: lo que no se puede comprobar sin escribir se dice. API de gestión SIMULADA.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it, expect, beforeEach } from "vitest";
import { apiGestionSimulada, crearClienteGestion, type ApiSimulada } from "@/lib/central/gestion-supabase";
import { escrituraSinComprobar, leerPaquete, preparar, vistaPrevia, type Paquete } from "@/lib/central/servidor";
import { ErrorApiLocal } from "@/lib/api";

const REF = "abcdefghijklmnopqrst";
const TOKEN = "sbp_prueba_falso_0123456789_abcdef_0123";
const REAL = path.resolve(__dirname, "../../../central/supabase");

let api: ApiSimulada;
const cliente = () => crearClienteGestion({ token: TOKEN, fetch: api.fetch });
let paquete: Paquete;

beforeEach(() => {
  api = apiGestionSimulada({ ref: REF, token: TOKEN });
  paquete = leerPaquete(REAL);
});

describe("preparar con el paquete real: lectura horaria", () => {
  it("guarda METRICAS_HORA_CLAVE por la API de secretos y fija el destino con la misma clave", async () => {
    const r = await preparar(cliente(), REF, paquete);
    expect(r.lectura_horaria).toBe("fijada");
    const clave = api.estado.valoresSecretos.get("METRICAS_HORA_CLAVE");
    expect(clave).toMatch(/^[A-Za-z0-9_-]{40,}$/);
    expect(api.estado.destinoMetricas).toEqual({ url: `https://${REF}.supabase.co/functions/v1/metricas-hora`, clave });
    expect(api.escrituras()).toContain("secrets:METRICAS_HORA_CLAVE");
  });

  it("el destino se fija después de aplicar la migración que trae fijar_destino_metricas y de publicar metricas-hora", async () => {
    await preparar(cliente(), REF, paquete);
    const orden = api.escrituras();
    const fijar = orden.findIndex((e) => e.includes("fijar_destino_metricas"));
    expect(fijar).toBeGreaterThan(orden.indexOf("deploy:metricas-hora"));
    expect(fijar).toBeGreaterThan(orden.indexOf("secrets:METRICAS_HORA_CLAVE"));
  });

  it("dos veces: la segunda no cambia la clave ni escribe", async () => {
    await preparar(cliente(), REF, paquete);
    const clave = api.estado.valoresSecretos.get("METRICAS_HORA_CLAVE");
    const antes = api.escrituras().length;
    const r2 = await preparar(cliente(), REF, paquete);
    expect(r2.lectura_horaria).toBe("ya_estaba");
    expect(api.escrituras().length).toBe(antes);
    expect(api.estado.valoresSecretos.get("METRICAS_HORA_CLAVE")).toBe(clave);
  });

  it("si el secreto está pero falta el destino en Vault, pone los dos con una clave nueva", async () => {
    await preparar(cliente(), REF, paquete);
    api.estado.destinoMetricas = null;
    const r = await preparar(cliente(), REF, paquete);
    expect(r.lectura_horaria).toBe("fijada");
    const destino = api.estado.destinoMetricas as { clave: string } | null; // TS lo da por null tras la línea de arriba
    expect(destino?.clave).toBe(api.estado.valoresSecretos.get("METRICAS_HORA_CLAVE"));
  });

  it("sin permiso de secretos, para y dice cuál falta", async () => {
    api = apiGestionSimulada({ ref: REF, token: TOKEN, faltan: ["secrets"] });
    const e = (await preparar(cliente(), REF, paquete).catch((x: unknown) => x)) as ErrorApiLocal;
    expect(e).toBeInstanceOf(ErrorApiLocal);
    expect(e.codigo).toBe("servidor_sin_permiso");
    expect(e.message).toContain("Edge function secrets");
  });

  it("si fijar el destino falla, el error no lleva la clave", async () => {
    const base = api.fetch;
    let clave = "";
    api = {
      ...api,
      fetch: async (url, init) => {
        const cuerpo = typeof init?.body === "string" ? init.body : "";
        const query = cuerpo ? String((JSON.parse(cuerpo) as { query?: string }).query ?? "") : "";
        if (query.startsWith("select public.fijar_destino_metricas(")) {
          clave = /, '([A-Za-z0-9_-]{40,})'\)/.exec(query)?.[1] ?? "";
          return new Response(JSON.stringify({ message: `ERROR: algo con ${clave}` }), { status: 400 });
        }
        return base(url, init);
      },
    };
    const e = (await preparar(cliente(), REF, paquete).catch((x: unknown) => x)) as ErrorApiLocal;
    expect(e).toBeInstanceOf(ErrorApiLocal);
    expect(clave.length).toBeGreaterThan(30);
    expect(JSON.stringify({ m: e.message, en: e.mensaje_en })).not.toContain(clave);
  });
});

describe("vistaPrevia: la lectura horaria", () => {
  it("en un proyecto vacío dice que se fijará, con su destino, el secreto y lo que queda sin comprobar", async () => {
    const v = await vistaPrevia(cliente(), REF, paquete);
    expect(v.lectura_horaria).toMatchObject({
      destino: `https://${REF}.supabase.co/functions/v1/metricas-hora`,
      secreto: "METRICAS_HORA_CLAVE",
      pendiente: true,
    });
    expect(v.lectura_horaria?.sin_comprobar.length).toBeGreaterThan(0);
    expect(api.escrituras()).toEqual([]);
  });

  it("ya preparado: no está pendiente", async () => {
    await preparar(cliente(), REF, paquete);
    expect((await vistaPrevia(cliente(), REF, paquete)).lectura_horaria?.pendiente).toBe(false);
  });

  it("un paquete sin metricas-hora no la menciona", async () => {
    const raiz = fs.mkdtempSync(path.join(os.tmpdir(), "mclips-paquete-"));
    fs.mkdirSync(path.join(raiz, "migrations"));
    fs.writeFileSync(path.join(raiz, "migrations", "20261215000100_base.sql"), "create table public.persona (id uuid primary key);\n");
    const v = await vistaPrevia(cliente(), REF, leerPaquete(raiz));
    expect(v.lectura_horaria).toBeNull();
    expect((await preparar(cliente(), REF, leerPaquete(raiz))).lectura_horaria).toBe("no_aplica");
  });
});

describe("V2-FR-091: la escritura no se puede comprobar sin cambiar nada", () => {
  it("lista los permisos de escritura que se comprobarán al preparar (menos los que ya faltan)", () => {
    expect(escrituraSinComprobar([])).toEqual(["database", "migrations", "edge_functions", "secrets"]);
    expect(escrituraSinComprobar(["secrets"])).toEqual(["database", "migrations", "edge_functions"]);
  });
});
