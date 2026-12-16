// R5 · 2d (T6, 20261218001500_clave_zernio_sin_usuario.sql): el rol usuario ya no guarda la clave de Zernio; el central
// responde 42501. La app lo dice con un mensaje propio (no el de las cuentas), en español y en inglés.
import { describe, it, expect, afterEach } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { fijarFabricaCentral } from "@/lib/central/cliente";
import { guardarClaveZernioCentral } from "@/lib/central/cuentas-central";

afterEach(() => fijarFabricaCentral(null));

describe("guardarClaveZernioCentral con el rol usuario", () => {
  it("42501 → 403 sin_permiso que habla de Zernio y no enseña la clave", async () => {
    fijarFabricaCentral(() => ({ rpc: async () => ({ data: null, error: { message: "No puedes guardar una clave de Zernio", code: "42501" } }) }) as unknown as SupabaseClient);
    const e = await guardarClaveZernioCentral("tok", "sk_secreta_123456").catch((x) => x);
    expect(e).toMatchObject({ codigo: "sin_permiso", estado: 403 });
    expect(e.message).toMatch(/Zernio/);
    expect(e.message).not.toMatch(/esa cuenta/);
    expect(e.mensaje_en).toMatch(/Zernio/);
    expect(JSON.stringify(e) + e.message).not.toContain("sk_secreta");
  });
});
