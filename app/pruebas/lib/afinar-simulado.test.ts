// Fase 7 · R8: en simulación (MCLIPS_SIMULAR=1), «Afinar» tiene respuesta grabada y deja al menos un cambio válido
// para cada aspecto afinable (si no, el trabajo acabaría en «respuesta inválida» sin llamar a Claude).
import { describe, it, expect, afterEach } from "vitest";
import type Database from "better-sqlite3";
import { pedirJsonAClaude } from "@/lib/ia";
import { aplicarCambios, promptAfinar, SITIO_AFINAR } from "@/lib/afinar-estilo";
import { ASPECTOS, type Parecido } from "@/lib/parecido";

const SPEC = {
  brand: { accent: "#1F7AF5", good: "#16A34A", bad: "#E5322D", ink: "#111111" },
  captions: { max_words: 3 },
  scenes: [],
  cta: { keyword: "PALABRA", label: "Comenta:" },
  look: { caption: { size: 80, y: 1500 } },
  audio: { sfx_gain: 0.7 },
};

const antes = process.env.MCLIPS_SIMULAR;
afterEach(() => {
  if (antes === undefined) delete process.env.MCLIPS_SIMULAR;
  else process.env.MCLIPS_SIMULAR = antes;
});

describe("Afinar en simulación", () => {
  it.each(ASPECTOS)("aspecto %s: al menos un cambio válido", async (aspecto) => {
    process.env.MCLIPS_SIMULAR = "1";
    const parecido = {
      nota: 50,
      por_aspecto: { ritmo: 90, subtitulos: 90, color: 90, sonidos: 90, zooms: 90, [aspecto]: 30 },
      afinable: [aspecto],
      cuenta_color: true,
      medidas: { referencia: { duracion_s: 10 }, render: { duracion_s: 10 } },
      desde: "fotogramas",
      calculado_en: "2026-12-20T10:00:00Z",
    } as unknown as Parecido;
    const r = await pedirJsonAClaude({} as Database.Database, { marca_id: "m", persona_id: "p" }, SITIO_AFINAR, promptAfinar(SPEC, parecido));
    expect(aplicarCambios(SPEC, r.cambios, [aspecto]).cambiados.length).toBeGreaterThan(0);
  });
});
