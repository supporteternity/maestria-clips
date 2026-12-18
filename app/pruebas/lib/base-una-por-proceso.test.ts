// D3-1 (auditoría 17-dic): instrumentation.ts se empaqueta aparte de las rutas, así que base.ts y cola.ts se cargan dos
// veces en el mismo proceso. Las dos copias tienen que compartir base, cola y pasos (globalThis), y recuperarTrasCierre
// no puede volver a correr en la segunda (marcaría «cierre inesperado» un trabajo que la primera está haciendo).
import { describe, it, expect, afterEach, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { CARPETA_MIGRACIONES } from "../ayuda";
import { crearCuenta } from "@/lib/sesion";

type Base = typeof import("@/lib/base");
type ModCola = typeof import("@/lib/cola");

const cargar = async (): Promise<{ base: Base; cola: ModCola }> => {
  vi.resetModules();
  return { base: await import("@/lib/base"), cola: await import("@/lib/cola") };
};

afterEach(async () => {
  const { base, cola } = await cargar();
  base.fijarBase(null);
  cola.reiniciarCola();
});

describe("una sola base y una sola cola por proceso (D3-1)", () => {
  it("dos copias del módulo comparten base, cola y pasos y no repiten recuperarTrasCierre", async () => {
    process.env.MCLIPS_DATOS = fs.mkdtempSync(path.join(os.tmpdir(), "mclips-d31-"));
    process.env.MCLIPS_MIGRACIONES = CARPETA_MIGRACIONES;
    const a = await cargar();
    a.base.fijarBase(null);
    a.cola.reiniciarCola();
    const db = a.base.obtenerBase();
    const c = crearCuenta(db, "ana@ejemplo.com", "contrasena-larga");
    // Un trabajo que la primera copia está haciendo ahora mismo.
    db.prepare(
      "INSERT INTO trabajo (id, marca_id, persona_id, tipo, pesado, estado, entrada_json, creado_en, actualizado_en) VALUES ('T1', ?, ?, 'x', 1, 'en_curso', 'null', '2026-01-01', '2026-01-01')",
    ).run(c.marca.id, c.persona.id);
    const colaA = a.cola.obtenerCola(db);

    const b = await cargar();
    expect(b.base).not.toBe(a.base); // de verdad son dos copias del módulo
    expect(b.base.obtenerBase()).toBe(db);
    expect((db.prepare("SELECT estado FROM trabajo WHERE id = 'T1'").get() as { estado: string }).estado).toBe("en_curso");
    expect(b.cola.obtenerCola(db)).toBe(colaA);

    // El paso que avisa un trabajo de la cola compartida se ve desde las dos copias.
    let soltar = () => {};
    colaA.registrar("lento", { pesado: false }, async (_e, ctx) => {
      ctx.avisar(0.5, "a medias");
      await new Promise<void>((r) => (soltar = r));
    });
    const t = colaA.encolar({ marca_id: c.marca.id, persona_id: c.persona.id, tipo: "lento", entrada: null });
    await vi.waitFor(() => expect(a.cola.pasoDe(t.id)).toBe("a medias"));
    expect(b.cola.pasoDe(t.id)).toBe("a medias");
    soltar();
    await vi.waitFor(() => expect(colaA.obtener(t.id)?.estado).toBe("hecho"));
    db.close();
  });
});
