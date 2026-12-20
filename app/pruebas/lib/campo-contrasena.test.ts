// @vitest-environment jsdom
// CampoContrasena: el campo de contraseña de toda la app, con el ojito a la derecha para enseñarla u ocultarla.
import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";

const { ProveedorIdioma } = await import("@/componentes/Idioma");
const { CampoContrasena } = await import("@/componentes/CampoContrasena");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let raiz: Root | null = null;
let caja: HTMLDivElement;

afterEach(async () => {
  if (raiz) await act(async () => raiz!.unmount());
  raiz = null;
  caja?.remove();
  localStorage.clear();
});

async function pintar(props: Record<string, unknown> = {}) {
  caja = document.createElement("div");
  document.body.appendChild(caja);
  raiz = createRoot(caja);
  await act(async () =>
    raiz!.render(createElement(ProveedorIdioma, null, createElement(CampoContrasena, { name: "clave", autoComplete: "current-password", value: "secreta-1", onChange: () => undefined, ...props }))),
  );
}

const campo = () => caja.querySelector("input") as HTMLInputElement;
const ojo = () => caja.querySelector("button") as HTMLButtonElement;

describe("CampoContrasena", () => {
  it("empieza oculta y pasa al input lo que recibe", async () => {
    await pintar({ id: "x", "aria-invalid": true, maxLength: 72 });
    expect(campo().type).toBe("password");
    expect(campo().name).toBe("clave");
    expect(campo().id).toBe("x");
    expect(campo().autocomplete).toBe("current-password");
    expect(campo().maxLength).toBe(72);
    expect(campo().getAttribute("aria-invalid")).toBe("true");
    expect(campo().value).toBe("secreta-1");
  });

  it("el ojito la enseña y la vuelve a ocultar, y dice qué hace (botón que no envía el formulario)", async () => {
    await pintar();
    expect(ojo().type).toBe("button");
    expect(ojo().getAttribute("aria-label")).toBe("Mostrar contraseña");
    expect(ojo().getAttribute("aria-pressed")).toBe("false");
    await act(async () => ojo().click());
    expect(campo().type).toBe("text");
    expect(ojo().getAttribute("aria-label")).toBe("Ocultar contraseña");
    expect(ojo().getAttribute("aria-pressed")).toBe("true");
    await act(async () => ojo().click());
    expect(campo().type).toBe("password");
  });

  it("en inglés", async () => {
    localStorage.setItem("mclips_idioma", "en");
    await pintar();
    await act(async () => new Promise((r) => setTimeout(r, 10)));
    expect(ojo().getAttribute("aria-label")).toBe("Show password");
  });

  it("ningún componente pinta un <input type=\"password\"> suelto: todos usan CampoContrasena", () => {
    const raizSrc = path.join(__dirname, "../../src");
    const sueltos: string[] = [];
    const recorrer = (d: string) => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, e.name);
        if (e.isDirectory()) recorrer(p);
        else if (/\.tsx$/.test(e.name) && !p.endsWith("CampoContrasena.tsx") && /type=["{]?["']?password/.test(fs.readFileSync(p, "utf8"))) sueltos.push(path.relative(raizSrc, p));
      }
    };
    recorrer(raizSrc);
    expect(sueltos).toEqual([]);
  });
});
