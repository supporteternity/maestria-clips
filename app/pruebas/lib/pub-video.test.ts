// @vitest-environment jsdom
// Front fácil (agente P): la miniatura de Publicar y Trial Reels enseña siempre la foto del gancho; si falla o no hay,
// queda el fondo de color con la frase, nunca un hueco ni una imagen rota.
import { afterEach, describe, expect, it } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { PubVideo, fondoDe } from "@/componentes/PubVideo";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let raiz: Root | null = null;
let caja: HTMLDivElement;
afterEach(async () => {
  if (raiz) await act(async () => raiz!.unmount());
  raiz = null;
  caja?.remove();
});

async function pintar(props: Parameters<typeof PubVideo>[0]) {
  caja = document.createElement("div");
  document.body.appendChild(caja);
  raiz = createRoot(caja);
  await act(async () => raiz!.render(createElement(PubVideo, props)));
}

describe("PubVideo", () => {
  it("con foto: la imagen encima de la frase; si la foto falla, se quita y queda la frase sobre color", async () => {
    await pintar({ id: "V1", poster: "/api/versiones/V1/poster", frase: "Nadie te cuenta esto" });
    const img = caja.querySelector("img")!;
    expect(img.getAttribute("src")).toBe("/api/versiones/V1/poster");
    expect(caja.querySelector(".pub3-frase")?.textContent).toBe("Nadie te cuenta esto");
    await act(async () => img.dispatchEvent(new Event("error")));
    expect(caja.querySelector("img")).toBeNull();
    expect(caja.querySelector(".pub3-frase")?.textContent).toBe("Nadie te cuenta esto");
    expect(caja.querySelector(".pub3-foto")?.className).toMatch(/pub3-f[1-6]/);
  });

  it("sin alPulsar es una caja; con alPulsar, un botón con su nombre y aria-pressed", async () => {
    await pintar({ id: "C1", poster: null, frase: "Clip 1", etiqueta: "Clip 1: elegirlo", alPulsar: () => undefined, elegido: true });
    const b = caja.querySelector("button")!;
    expect(b.getAttribute("aria-label")).toBe("Clip 1: elegirlo");
    expect(b.getAttribute("aria-pressed")).toBe("true");
    expect(caja.querySelector("img")).toBeNull();
    expect(caja.querySelector("video")).toBeNull(); // el vídeo no se baja hasta pasar el ratón
  });

  it("el fondo es siempre el mismo para el mismo vídeo", () => {
    expect(fondoDe("V1")).toBe(fondoDe("V1"));
    expect(new Set(["a", "b", "c", "d", "e", "f", "g", "h"].map(fondoDe)).size).toBeGreaterThan(1);
  });
});
