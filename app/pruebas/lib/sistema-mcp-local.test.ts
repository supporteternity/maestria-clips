// Auditoría 20-dic §6.10: en modo local, Sistema enseña el `claude mcp add` listo para copiar (como ya hace en central),
// el mismo de docs/INSTALAR.md. La clave solo va en el texto justo después de crearla; si no, la variable con un hueco.
import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ProveedorIdioma } from "@/componentes/Idioma";
import { GSistema, comandoMcpLocal } from "@/componentes/GSistema";

afterEach(() => vi.unstubAllGlobals());

describe("comandoMcpLocal", () => {
  it("es el de INSTALAR.md: --scope user, MCLIPS_CLAVE y node <carpeta>/cli/mcp.ts", () => {
    const c = comandoMcpLocal();
    expect(c).toMatch(/^claude mcp add --scope user maestria-clips -e MCLIPS_CLAVE=PEGA_AQUI_TU_CLAVE -- node "[^"]+\/cli\/mcp\.ts"$/);
    expect(c).not.toContain("mclips_");
  });

  it("con la clave recién creada, la lleva puesta", () => {
    expect(comandoMcpLocal("mclips_abc")).toContain("-e MCLIPS_CLAVE=mclips_abc -- node");
  });
});

describe("Sistema en modo local", () => {
  it("enseña el comando para conectar Claude Code, sin ninguna clave", () => {
    vi.stubGlobal("localStorage", { getItem: () => null });
    const html = renderToStaticMarkup(createElement(ProveedorIdioma, null, createElement(GSistema)));
    expect(html).toContain("claude mcp add --scope user maestria-clips -e MCLIPS_CLAVE=PEGA_AQUI_TU_CLAVE");
    expect(html).not.toMatch(/mclips_[A-Za-z0-9_-]{8}/);
  });
});
