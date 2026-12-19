// @vitest-environment jsdom
// T14 (pasada visual, 19-dic): la tarjeta de un reel sin duración no pinta una caja negra con «–».
import { afterEach, expect, it } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ProveedorIdioma } from "@/componentes/Idioma";
import { CTarjetaReel, type VideoGaleria } from "@/componentes/CTarjetaReel";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const V = {
  id: "V1", red: "instagram", usuario: "rival", vistas: 1000, veces_sobre_media: 2, duracion_s: 32,
  fotograma_url: null, fotograma_origen: null, estilo_id: null, texto: null,
} as unknown as VideoGaleria;

let raiz: Root;
let caja: HTMLDivElement;
async function pintar(v: VideoGaleria) {
  caja = document.createElement("div");
  document.body.appendChild(caja);
  raiz = createRoot(caja);
  await act(async () => raiz.render(createElement(ProveedorIdioma, null, createElement(CTarjetaReel, { video: v, alAbrir: () => {} }))));
}
afterEach(async () => {
  await act(async () => raiz.unmount());
  caja.remove();
});

it("con duración enseña su caja; sin duración no hay caja", async () => {
  await pintar(V);
  expect(caja.querySelector(".v2-dur")?.textContent).toBe("0:32");
  await act(async () => raiz.unmount());
  caja.remove();
  await pintar({ ...V, duracion_s: null });
  expect(caja.querySelector(".v2-dur")).toBeNull();
});
