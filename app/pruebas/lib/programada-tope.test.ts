// Auditoría 20-dic §6.8: programada_para con el mismo tope que el central (publicacion_proteger): 60 días como mucho.
import { describe, it, expect } from "vitest";
import type Database from "better-sqlite3";
import { prepararPublicacion } from "@/lib/publicaciones";
import { ErrorApiLocal } from "@/lib/api";

const ahora = new Date("2026-12-20T10:00:00Z");
const dias = (n: number) => new Date(ahora.getTime() + n * 86_400_000).toISOString();
// La fecha se valida antes de tocar la base: sin base basta para ver el error (o el siguiente, el de la cuenta).
const sinBase = { prepare: () => ({ get: () => undefined }) } as unknown as Database.Database;

function error(programada_para: string): ErrorApiLocal | null {
  try {
    prepararPublicacion(sinBase, "m1", { version_id: "v1", cuenta_social_id: "c1", programada_para }, ahora);
    return null;
  } catch (e) {
    return e as ErrorApiLocal;
  }
}

describe("programada_para con tope", () => {
  it("a más de 60 días: datos_invalidos en español e inglés", () => {
    const e = error(dias(61));
    expect(e?.codigo).toBe("datos_invalidos");
    expect(e?.message).toMatch(/60 días/);
    expect(e?.mensaje_en).toMatch(/60 days/);
  });
  it("a 60 días justos pasa la fecha (falla después, por la cuenta)", () => {
    expect(error(dias(60))?.codigo).toBe("no_encontrado");
  });
});
