// Hallazgo 5 del ensayo R3-11: ElevenLabs, HeyGen, VoiceStudio y Codex están fuera de la v1 (decisión del dueño).
// No se enseñan en Bienvenida ni en Ajustes; el código y la API siguen igual.
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { conexionesVisibles } from "@/lib/conexiones-ui";
import type { ConexionPublica } from "@/contratos/tipos";

const fila = (servicio: string) => ({ servicio }) as unknown as ConexionPublica;

describe("conexiones que se enseñan en la v1", () => {
  it("quedan Claude, Zernio y ScrapeCreators, en el orden de la API", () => {
    const todas = ["claude", "codex", "zernio", "scrapecreators", "elevenlabs", "heygen", "voicestudio"].map(fila);
    expect(conexionesVisibles(todas).map((c) => c.servicio)).toEqual(["claude", "zernio", "scrapecreators"]);
  });

  it("Bienvenida y Ajustes (E3: «Otras conexiones» de AjConexiones) pintan la lista filtrada", () => {
    for (const f of ["src/componentes/Onboarding.tsx", "src/componentes/AjConexiones.tsx"]) {
      const fuente = fs.readFileSync(path.join(__dirname, "../..", f), "utf8");
      expect(fuente, f).toMatch(/conexionesVisibles\((lista|conexiones)/);
      expect(fuente, f).not.toMatch(/\{lista!?\.map\(\(c\) => \(\s*<FilaConexion/);
    }
  });
});
