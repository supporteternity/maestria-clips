// F7 (V2-FR-060), auditoría 16-dic §6: al bajar estilos del central, lo bajado pasa el validador de carpeta en este
// equipo (sin render). Si no pasa, no queda como validado y el motivo se apunta en error_app; un estilo que falla no
// rompe la bajada del resto. Con un doble de supabase-js (tabla estilo_publicado y Storage «estilos»).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type Database from "better-sqlite3";
import type { SupabaseClient } from "@supabase/supabase-js";
import { baseDePrueba } from "../ayuda";
import { asegurarMarcaLocal } from "@/lib/central/clientes";
import { fijarFabricaCentral } from "@/lib/central/cliente";
import { sincronizarEstilos } from "@/lib/estilos-central";
import { estilosDelMenu } from "@/lib/estilos-menu";

const HUGO = "01JCJ0HN000000000000000000";
const PERSONA = "00000000-0000-4000-a000-000000000005";
const BUENO = { spec: JSON.stringify({ brand: { accent: "#2b59d1" } }), transcripcion: JSON.stringify({ palabras: [{ texto: "hola", inicio: 0, fin: 0.5 }] }) };

interface Publicado {
  id: string;
  nombre: string;
  version: number;
  archivos: Record<string, string>;
  /** El Storage falla al bajar este. */
  falla?: boolean;
}

/** Doble mínimo de supabase-js: lo que usa sincronizarEstilos. */
function dobleCentral(publicados: Publicado[]): SupabaseClient {
  const fila = (p: Publicado) => ({ id: p.id, cliente_id: HUGO, ambito: "cliente", nombre: p.nombre, carpeta: "Viral", ruta_storage: `${HUGO}/${p.id}/v${p.version}`, version: p.version, eliminado_en: null });
  const consulta = { select: () => consulta, is: () => consulta, or: () => consulta, then: (ok: (r: unknown) => unknown) => Promise.resolve({ data: publicados.map(fila), error: null }).then(ok) };
  const dePublicado = (ruta: string) => publicados.find((p) => ruta.startsWith(`${HUGO}/${p.id}/v${p.version}`));
  const almacen = {
    list: async (base: string) => {
      const p = dePublicado(base);
      return { data: Object.keys(p?.archivos ?? {}).map((name) => ({ name, id: `id-${name}` })), error: null };
    },
    download: async (ruta: string) => {
      const p = dePublicado(ruta)!;
      if (p.falla) return { data: null, error: { message: "fetch failed" } };
      return { data: new Blob([p.archivos[ruta.split("/").at(-1)!]]), error: null };
    },
  };
  return { from: () => consulta, storage: { from: () => almacen } } as unknown as SupabaseClient;
}

let db: Database.Database;
let datos: string;

beforeEach(() => {
  db = baseDePrueba();
  const ahora = new Date().toISOString();
  db.prepare("INSERT INTO persona (id, email, hash_contrasena, hash_recuperacion, creado_en, actualizado_en) VALUES (?, 'mateo@prueba.local', 'central', 'central', ?, ?)").run(PERSONA, ahora, ahora);
  asegurarMarcaLocal(db, { id: HUGO, nombre: "Hugo" });
  datos = fs.mkdtempSync(path.join(os.tmpdir(), "mclips-bajar-"));
  process.env.MCLIPS_DATOS = datos;
});
afterEach(() => {
  fijarFabricaCentral(null);
  fs.rmSync(datos, { recursive: true, force: true });
});

const bajar = (publicados: Publicado[]) => {
  fijarFabricaCentral(() => dobleCentral(publicados));
  return sincronizarEstilos("token", HUGO, { db, persona_id: PERSONA });
};
const archivos = (spec: string) => ({ "spec.json": spec, "transcripcion.json": BUENO.transcripcion });
const fila = (publicado_id: string) =>
  db.prepare("SELECT estado, publicado_version FROM estilo WHERE marca_id = ? AND publicado_id = ? AND eliminado_en IS NULL").get(HUGO, publicado_id) as
    | { estado: string; publicado_version: number }
    | undefined;
const errores = () => (db.prepare("SELECT texto FROM error_app WHERE marca_id = ?").all(HUGO) as { texto: string }[]).map((e) => e.texto);
const menu = () => estilosDelMenu(db, HUGO).map((e) => e.nombre);

describe("sincronizarEstilos pasa lo bajado por el validador de carpeta", () => {
  it("el que pasa entra validado; el que no, no queda validado y su motivo se apunta", async () => {
    const r = await bajar([
      { id: "P1", nombre: "Bueno", version: 1, archivos: archivos(BUENO.spec) },
      { id: "P2", nombre: "Malo", version: 1, archivos: archivos("[]") },
    ]);
    expect(r.bajados).toEqual(["Bueno"]);
    expect(r.rotos.map((x) => x.nombre)).toEqual(["Malo"]);
    expect(fila("P1")?.estado).toBe("validado");
    expect(fila("P2")?.estado).not.toBe("validado");
    expect(menu()).toEqual(["Bueno"]);
    expect(errores().some((t) => t.includes("«Malo»") && t.includes("spec.json"))).toBe(true);
  });

  it("una versión nueva que llega rota deja el estilo bajado sin validar", async () => {
    await bajar([{ id: "P1", nombre: "Explosivo", version: 1, archivos: archivos(BUENO.spec) }]);
    expect(fila("P1")).toMatchObject({ estado: "validado", publicado_version: 1 });
    const r = await bajar([{ id: "P1", nombre: "Explosivo", version: 2, archivos: archivos("[]") }]);
    expect(r.rotos.map((x) => x.nombre)).toEqual(["Explosivo"]);
    expect(fila("P1")?.estado).toBe("roto");
    expect(menu()).toEqual([]);
    expect(errores().some((t) => t.includes("«Explosivo»"))).toBe(true);
    // Cuando el central da una versión buena, vuelve a entrar validado.
    await bajar([{ id: "P1", nombre: "Explosivo", version: 3, archivos: archivos(BUENO.spec) }]);
    expect(fila("P1")).toMatchObject({ estado: "validado", publicado_version: 3 });
    expect(menu()).toEqual(["Explosivo"]);
  });

  it("si uno no se puede bajar, los demás se bajan igual y el fallo se apunta", async () => {
    const r = await bajar([
      { id: "P1", nombre: "Corta", version: 1, archivos: archivos(BUENO.spec), falla: true },
      { id: "P2", nombre: "Bueno", version: 1, archivos: archivos(BUENO.spec) },
    ]);
    expect(r.bajados).toEqual(["Bueno"]);
    expect(r.fallidos.map((x) => x.nombre)).toEqual(["Corta"]);
    expect(fila("P1")).toBeUndefined();
    expect(menu()).toEqual(["Bueno"]);
    expect(errores().some((t) => t.includes("«Corta»"))).toBe(true);
  });
});
