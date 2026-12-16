// Ensayo del 15-dic (ESTADO 23:07): en modo central, /bienvenida seguía con los pasos 3–5 de la v1 (Conexiones, Ubicación,
// Listo) y el modal de OnboardingV2 se abría encima, tapando sus botones. OnboardingV2.tsx dice que la v1 es solo para el
// modo local: en central, tras entrar (o con la sesión ya abierta), se va a Inicio y allí se encarga OnboardingV2.
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { destinoTrasEntrar } from "@/lib/conexiones-ui";

describe("destinoTrasEntrar", () => {
  it("en modo central, siempre Inicio (el onboarding es el de la v2)", () => {
    expect(destinoTrasEntrar("central", false)).toBe("inicio");
    expect(destinoTrasEntrar("central", true)).toBe("inicio");
  });
  it("en modo local, como antes: Inicio si ya está configurada; si no, Conexiones", () => {
    expect(destinoTrasEntrar("local", true)).toBe("inicio");
    expect(destinoTrasEntrar("local", false)).toBe("conexiones");
    expect(destinoTrasEntrar(undefined, false)).toBe("conexiones");
  });
});

describe("Onboarding (v1) en modo central", () => {
  const f = fs.readFileSync(path.resolve(__dirname, "../../src/componentes/Onboarding.tsx"), "utf8");
  it("con la sesión ya abierta, decide con destinoTrasEntrar y el modo de /api/sesion", () => {
    expect(f).toMatch(/llamar<\{[^}]*modo\?: string[^}]*\}>\("\/api\/sesion"\)[\s\S]{0,400}destinoTrasEntrar\(r\.datos\.modo/);
  });
  it("al entrar, decide con destinoTrasEntrar antes de ir a Conexiones", () => {
    expect(f).toMatch(/alEntrar=\{[\s\S]{0,700}destinoTrasEntrar\([\s\S]{0,200}window\.location\.assign\("\/"\)/);
  });
});
