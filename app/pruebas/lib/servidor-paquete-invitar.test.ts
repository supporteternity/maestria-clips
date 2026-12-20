// R3 · «Preparar mi Supabase» publica también la Edge Function `invitar` (leerPaquete lee cada carpeta de
// central/supabase/functions con index.ts). Se sube solo su carpeta: no puede importar nada de fuera ni llevar sus pruebas.
import fs from "node:fs";
import path from "node:path";
import { describe, it, expect } from "vitest";
import { leerPaquete } from "@/lib/central/servidor";

const PAQUETE = path.resolve(__dirname, "../../../central/supabase");

describe("paquete del central: función invitar", () => {
  const invitar = leerPaquete(PAQUETE).funciones.find((f) => f.slug === "invitar");

  it("va en el paquete, con su huella y sin la prueba de Deno", () => {
    expect(invitar).toBeDefined();
    expect(invitar!.rutas).toEqual(["index.ts", "manejador.ts"]);
    expect(invitar!.huella).toMatch(/^[0-9a-f]{64}$/);
  });

  it("solo importa de su carpeta", () => {
    for (const r of invitar!.rutas) {
      const codigo = fs.readFileSync(path.join(invitar!.carpeta, r), "utf8");
      for (const m of codigo.matchAll(/from\s+['"]([^'"]+)['"]/g)) expect(m[1]).toMatch(/^\.\/[^/]+$/);
    }
  });
});

// El deno.json de mcp solo sirve a sus pruebas (`@/` → app/src, que no existe en el servidor): no se sube.
describe("paquete del central: función mcp", () => {
  const mcp = leerPaquete(PAQUETE).funciones.find((f) => f.slug === "mcp");

  it("va sin deno.json ni pruebas", () => {
    expect(mcp).toBeDefined();
    expect(mcp!.rutas).toEqual(["afirmar.ts", "almacen.ts", "index.ts", "nucleo.ts", "permisos.ts"]);
  });

  it("solo importa de su carpeta", () => {
    for (const r of mcp!.rutas) {
      const codigo = fs.readFileSync(path.join(mcp!.carpeta, r), "utf8");
      for (const m of codigo.matchAll(/from\s+['"]([^'"]+)['"]/g)) expect(m[1]).toMatch(/^\.\/[^/]+$/);
    }
  });
});
