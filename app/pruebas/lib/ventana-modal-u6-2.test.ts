// @vitest-environment jsdom
// U6-2 (auditoría 17-dic): las ventanas modales atrapan Tab, se cierran con Escape (aunque el foco esté fuera) y devuelven
// el foco al cerrar; las cajas de confirmar gasto ponen el foco en su título para que el lector de pantalla diga el coste.
import { afterEach, describe, expect, it } from "vitest";
import { createElement, act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { useVentanaModal, enfocarAlMontar } from "@/componentes/useVentanaModal";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let raiz: Root;
let caja: HTMLDivElement;
afterEach(async () => {
  await act(async () => raiz.unmount());
  caja.remove();
});

function Ventana({ alCerrar }: { alCerrar: () => void }) {
  const ref = useVentanaModal<HTMLDivElement>(alCerrar);
  return createElement("div", { ref, role: "dialog", "aria-modal": "true" }, createElement("button", { id: "uno" }, "uno"), createElement("button", { id: "dos" }, "dos"));
}

function Pagina() {
  const [abierta, setAbierta] = useState(false);
  return createElement(
    "div",
    null,
    createElement("button", { id: "abrir", onClick: () => setAbierta(true) }, "abrir"),
    abierta && createElement(Ventana, { alCerrar: () => setAbierta(false) }),
  );
}

const tecla = (key: string, shiftKey = false) => document.dispatchEvent(new KeyboardEvent("keydown", { key, shiftKey, bubbles: true, cancelable: true }));
const id = (x: string) => document.getElementById(x) as HTMLElement;

describe("useVentanaModal", () => {
  it("Tab da la vuelta dentro, Escape en document cierra y el foco vuelve al botón que la abrió", async () => {
    caja = document.createElement("div");
    document.body.appendChild(caja);
    raiz = createRoot(caja);
    await act(async () => raiz.render(createElement(Pagina)));
    id("abrir").focus();
    await act(async () => id("abrir").click());
    id("dos").focus();
    await act(async () => tecla("Tab"));
    expect(document.activeElement?.id).toBe("uno");
    await act(async () => tecla("Tab", true));
    expect(document.activeElement?.id).toBe("dos");
    // con el foco fuera (en el body), Tab vuelve dentro
    (document.activeElement as HTMLElement).blur();
    await act(async () => tecla("Tab"));
    expect(document.activeElement?.id).toBe("uno");
    await act(async () => tecla("Escape"));
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(document.activeElement?.id).toBe("abrir");
  });
});

describe("useVentanaModal con un pliegue (CConfirmarGasto: «¿Qué hará?» va tras los botones)", () => {
  it("Tab desde el último botón llega al <summary>, y Mayús+Tab desde el primero vuelve a él", async () => {
    function ConPliegue() {
      const ref = useVentanaModal<HTMLDivElement>(() => {});
      return createElement(
        "div",
        { ref, role: "dialog" },
        createElement("button", { id: "si" }, "Sí"),
        createElement("button", { id: "no" }, "Cancelar"),
        createElement("details", null, createElement("summary", { id: "pliegue" }, "¿Qué hará?"), "texto"),
      );
    }
    caja = document.createElement("div");
    document.body.appendChild(caja);
    raiz = createRoot(caja);
    await act(async () => raiz.render(createElement(ConPliegue)));
    id("no").focus();
    await act(async () => tecla("Tab"));
    expect(document.activeElement?.id).not.toBe("si");
    id("si").focus();
    await act(async () => tecla("Tab", true));
    expect(document.activeElement?.id).toBe("pliegue");
  });
});

describe("enfocarAlMontar", () => {
  it("pone el foco en el título de la caja de gasto al aparecer y no lo roba al volver a pintar", async () => {
    function Caja() {
      const [n, setN] = useState(0);
      return createElement(
        "div",
        { role: "dialog" },
        createElement("p", { ref: enfocarAlMontar, tabIndex: -1, id: "titulo" }, "Cuesta 3 créditos"),
        createElement("button", { id: "otro", onClick: () => setN(n + 1) }, String(n)),
      );
    }
    caja = document.createElement("div");
    document.body.appendChild(caja);
    raiz = createRoot(caja);
    await act(async () => raiz.render(createElement(Caja)));
    expect(document.activeElement?.id).toBe("titulo");
    id("otro").focus();
    await act(async () => id("otro").click());
    expect(document.activeElement?.id).toBe("otro");
  });
});
