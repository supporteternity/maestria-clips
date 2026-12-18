// @vitest-environment jsdom
// Decisión 3.6 (diseño 2026-12-16-ganchos-que-aprenden §6): cada versión enseña el gancho que lleva quemado en el vídeo
// y su origen (chip «IA aprende», «Plantilla», «Primera frase» o «A mano»). Las de antes (sin gancho guardado), nada.
import { afterEach, describe, expect, it } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ProveedorIdioma } from "@/componentes/Idioma";
import { VVersiones } from "@/componentes/VClip";
import { traducir } from "@/i18n/textos";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let raiz: Root | null = null;
let caja: HTMLDivElement;
afterEach(async () => {
  if (raiz) await act(async () => raiz!.unmount());
  raiz = null;
  caja?.remove();
  localStorage.clear();
});

describe("Versiones · gancho en el vídeo", () => {
  it("enseña el gancho quemado con su origen; sin él, no pinta la línea", async () => {
    localStorage.setItem("mclips_idioma", "es");
    caja = document.createElement("div");
    document.body.appendChild(caja);
    raiz = createRoot(caja);
    const versiones = [
      { id: "V1", numero: 1, formato: "base", limpio: true, gancho: null, descripcion: null, gancho_pantalla: "Nadie te cuenta esto", gancho_origen: "ia" },
      { id: "V2", numero: 2, formato: "base", limpio: true, gancho: null, descripcion: null, gancho_pantalla: null, gancho_origen: null },
    ];
    await act(async () => raiz!.render(createElement(ProveedorIdioma, null, createElement(VVersiones, { clipId: "C", versiones, etiquetaFormato: (f: string) => f }))));
    const fichas = caja.querySelectorAll("li.v2-ver");
    expect(fichas[0].textContent).toContain(traducir("es", "v2.gan.en_video"));
    expect(fichas[0].textContent).toContain("Nadie te cuenta esto");
    expect(fichas[0].textContent).toContain(traducir("es", "v2.gan.origen_ia"));
    expect(fichas[1].textContent).not.toContain(traducir("es", "v2.gan.en_video"));
  });
});
