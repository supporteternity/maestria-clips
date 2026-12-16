// @vitest-environment jsdom
// C3 (pasada visual en modo central): en Ajustes el menú v2 (más largo, con el selector de cliente encima) se desplazaba para
// enseñar «Ajustes» y tapaba «Inicio»; al ir luego a Sistema (que no está en el menú del admin) se quedaba desplazado. Como en
// docs/maqueta-v2.html, el menú del rol se queda arriba en cada pantalla; el de la v1 (modo local) sigue enseñando el activo (A5).
import { describe, expect, it } from "vitest";
import { colocarMenu } from "@/componentes/Cabecera";

function caja(top: number, bottom: number) {
  return () => ({ top, bottom, left: 0, right: 0, width: 0, height: bottom - top, x: 0, y: top, toJSON: () => null }) as DOMRect;
}

function menu(scrollTop: number) {
  const nav = document.createElement("nav");
  nav.getBoundingClientRect = caja(100, 500);
  Object.defineProperty(nav, "scrollTop", { value: scrollTop, writable: true });
  const a = document.createElement("a");
  a.className = "on";
  a.getBoundingClientRect = caja(560, 600); // «Ajustes», por debajo del hueco del menú
  nav.appendChild(a);
  return nav;
}

describe("colocarMenu", () => {
  it("menú del rol (v2): vuelve arriba aunque el activo quede abajo, así «Inicio» se ve", () => {
    const nav = menu(153);
    colocarMenu(nav, true);
    expect(nav.scrollTop).toBe(0);
  });

  it("menú de la v1 (modo local): enseña el activo, como en A5", () => {
    const nav = menu(0);
    colocarMenu(nav, false);
    expect(nav.scrollTop).toBe(100);
  });

  it("sin menú no hace nada", () => {
    expect(() => colocarMenu(null, true)).not.toThrow();
  });
});
