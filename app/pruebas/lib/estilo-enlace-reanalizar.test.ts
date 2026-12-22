// Revisión adversarial (22-dic, A2): al volver a analizar, un estilo guardado antes de P6 (sin cta.activo) no borra el
// cta.activo false que acaba de detectar Claude; el que la persona apagó en Ajustes se queda apagado.
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { conAjustesGuardados } from "@/lib/estilo-enlace";

const DE_SERIE = JSON.parse(fs.readFileSync(path.resolve(__dirname, "../../../motores/reelkit/estilos/maestria/spec.json"), "utf8"));
const copia = () => JSON.parse(JSON.stringify(DE_SERIE)) as Record<string, any>;

function conViejo(viejo: Record<string, unknown>) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "reanalizar-"));
  fs.writeFileSync(path.join(dir, "spec.json"), JSON.stringify(viejo));
  return dir;
}

describe("conAjustesGuardados: el cierre", () => {
  it("un viejo sin cta.activo no enciende el cierre que el análisis nuevo apaga", () => {
    const nuevo = copia();
    nuevo.cta.activo = false;
    expect((conAjustesGuardados(conViejo(copia()), nuevo).cta as { activo?: unknown }).activo).toBe(false);
  });
  it("el que la persona apagó se queda apagado aunque el análisis nuevo traiga cierre", () => {
    const viejo = copia();
    viejo.cta.activo = false;
    expect((conAjustesGuardados(conViejo(viejo), copia()).cta as { activo?: unknown }).activo).toBe(false);
  });
});

// Auditoría 22-dic (C2): lo que el spec viejo no tenía (los valores por defecto de leerAjustes) no pisa al análisis nuevo.
describe("conAjustesGuardados: anim, cierre y gancho", () => {
  it("sin anim, cta.style ni hook.anim en el viejo, se queda lo del análisis nuevo", () => {
    const viejo = copia();
    viejo.look = { ...viejo.look, caption: { size: 60 } };
    viejo.cta = { ...viejo.cta };
    delete viejo.cta.style;
    viejo.hook = { words: 4 };
    const nuevo = copia();
    nuevo.look = { ...nuevo.look, caption: { anim: "fundido", fundido_s: 0.2, size: 30, mezcla: "diferencia" } };
    nuevo.cta = { ...nuevo.cta, style: "texto" };
    nuevo.hook = { words: 4, anim: "desenfoque" };
    const r = conAjustesGuardados(conViejo(viejo), nuevo) as Record<string, any>;
    expect(r.look.caption.anim).toBe("fundido");
    expect(r.cta.style).toBe("texto");
    expect(r.hook.anim).toBe("desenfoque");
  });
  it("una anim pildora guardada quita la mezcla que trae el análisis nuevo", () => {
    const viejo = copia();
    viejo.look = { ...viejo.look, caption: { anim: "pildora" } };
    const nuevo = copia();
    nuevo.look = { ...nuevo.look, caption: { anim: "pop", mezcla: "diferencia" } };
    const r = conAjustesGuardados(conViejo(viejo), nuevo) as Record<string, any>;
    expect(r.look.caption).toEqual({ anim: "pildora" });
  });
});
