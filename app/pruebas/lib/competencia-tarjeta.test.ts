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

// Front fácil (plan 2026-12-20 §2b): tarjeta compacta; abajo solo «×N su media» y las vistas, lo demás en la ficha.
it("abajo solo veces y vistas: ni duración ni marca de red", async () => {
  await pintar(V);
  const inf = caja.querySelector(".v2-inf")!;
  expect(inf.children).toHaveLength(2);
  expect(caja.querySelector(".v2-dur")).toBeNull();
  expect(inf.querySelector(".red")).toBeNull();
});

// A 375 px «258,3× su media · 12,4 M vistas» no cabe en un renglón: sin «·» (separa el hueco) y cada cifra entera.
it("sin «·» que pueda quedar colgando: veces y vistas son dos piezas que saltan de renglón enteras", async () => {
  await pintar(V);
  const inf = caja.querySelector(".v2-inf")!;
  expect(inf.textContent).not.toContain("·");
  const [veces, vistas] = [...inf.children] as HTMLElement[];
  expect(veces.textContent).toContain("×");
  expect(vistas.textContent).toContain("vistas");
  for (const s of [veces, vistas]) expect(s.className).toContain("whitespace-nowrap");
});

it("sin foto, el @usuario se recorta con «…» en vez de partirse a mitad de palabra", async () => {
  await pintar({ ...V, usuario: "una_cuenta_con_nombre_larguisimo" });
  const nombre = [...caja.querySelectorAll("span")].find((s) => s.textContent === "@una_cuenta_con_nombre_larguisimo")!;
  expect(nombre.className).toContain("truncate");
  expect(nombre.className).not.toContain("overflow-wrap:anywhere");
  expect(nombre.getAttribute("title")).toBe("@una_cuenta_con_nombre_larguisimo");
});

// Añadido del dueño (20-dic): la foto del gancho siempre visible; si falla, color con la primera frase, nunca un hueco.
it("con foto, la imagen del gancho; si no carga, fondo de color con la primera frase", async () => {
  await pintar({ ...V, fotograma_url: "/api/videos-competencia/V1/fotograma", texto: "Nadie te cuenta esto. Y luego más texto" } as VideoGaleria);
  const img = caja.querySelector("img")!;
  expect(img.getAttribute("src")).toBe("/api/videos-competencia/V1/fotograma");
  await act(async () => { img.dispatchEvent(new Event("error")); });
  expect(caja.querySelector("img")).toBeNull();
  const reserva = caja.querySelector("[data-sin-foto]")!;
  expect(reserva.textContent).toContain("Nadie te cuenta esto.");
  expect(reserva.textContent).not.toContain("Y luego");
  expect(reserva.className).not.toContain("vidrio"); // el color del marco se ve, no un panel gris
});

it("sin foto ni texto queda la marca de la red y el @usuario (nunca vacío)", async () => {
  await pintar({ ...V, fotograma_url: null, texto: null } as VideoGaleria);
  const reserva = caja.querySelector("[data-sin-foto]")!;
  expect(reserva.querySelector(".red.ig")).not.toBeNull();
  expect(reserva.textContent).toContain("@rival");
});
