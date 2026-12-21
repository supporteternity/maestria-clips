// @vitest-environment jsdom
// Competencia visual (diseño 2026-12-18 §1, T12): la pantalla monta cuentas → «Lo más viral» → «Tú contra ellos».
// Lo que protegía la prueba vieja de la tabla sigue en pie: el ancho lo decide la caja (@container, 2 columnas en móvil),
// el orden es por veces sobre la media y nada se desliza de lado. La tabla y el selector veces/vistas ya no existen.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ProveedorIdioma } from "@/componentes/Idioma";
import { BCompetencia } from "@/componentes/BCompetencia";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false;
// La ficha usa el router (el guion hecho abre /guiones): fuera de Next no hay router montado.
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => undefined }) }));

const json = (cuerpo: unknown, status = 200) => new Response(JSON.stringify(cuerpo), { status, headers: { "content-type": "application/json" } });
const CUENTAS = [
  { id: "K1", red: "instagram", usuario: "rival", media_vistas: 9477, ultima_busqueda_en: null, virales: 1 },
  { id: "K2", red: "tiktok", usuario: "otra.cuenta", media_vistas: 1200, ultima_busqueda_en: null, virales: 0 },
];
const base = { url: "https://www.instagram.com/reel/x/", fotograma_url: null, fotograma_origen: null, estilo_id: null, texto: null, gancho_tipo: null };
const VIDEOS = [
  { ...base, id: "V1", cuenta_competencia_id: "K1", red: "instagram", usuario: "rival", vistas: 1, veces_sobre_media: 1.2, duracion_s: 30 },
  { ...base, id: "V2", cuenta_competencia_id: "K2", red: "tiktok", usuario: "otra.cuenta", vistas: 9477, veces_sobre_media: 0.5, duracion_s: 70 },
  { ...base, id: "V3", cuenta_competencia_id: "K1", red: "instagram", usuario: "rival", vistas: 120000, veces_sobre_media: 4.25, duracion_s: 25 },
];
// Con `retener` puesto, las lecturas de vídeos esperan hasta soltarlo (para ver la pantalla a media recarga).
let retener: Promise<void> | null = null;
const fetchFalso = vi.fn(async (entrada: RequestInfo | URL, init?: RequestInit) => {
  const url = String(entrada);
  if (url === "/api/competencia" && init?.method === "POST") return json({ id: "K3" }, 201);
  if (url === "/api/competencia") return json({ competencia: CUENTAS });
  if (url === "/api/videos-competencia") {
    if (retener) await retener;
    return json({ videos: VIDEOS });
  }
  if (url === "/api/reels") return json({ reels: [] });
  return json({ error: { codigo: "no_encontrado", mensaje: url } }, 404);
});

let raiz: Root;
let caja: HTMLDivElement;
async function esperar(condicion: () => unknown, que: string) {
  for (let i = 0; i < 200; i++) {
    if (condicion()) return;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error(`No llegó: ${que}`);
}

beforeEach(() => {
  vi.stubGlobal("fetch", fetchFalso);
  caja = document.createElement("div");
  document.body.appendChild(caja);
  raiz = createRoot(caja);
});
afterEach(() => {
  retener = null;
  raiz.unmount();
  caja.remove();
  vi.unstubAllGlobals();
  localStorage.clear();
});

async function pintar(idioma: "es" | "en" = "es") {
  localStorage.setItem("mclips_idioma", idioma);
  raiz.render(createElement(ProveedorIdioma, null, createElement(BCompetencia)));
  const tuVs = idioma === "es" ? "Tú contra ellos" : "You vs them";
  await esperar(() => caja.querySelector("[data-reel]") && titulos().includes(tuVs) && caja.querySelector(".kpi"), "la galería, los KPI y Tú contra ellos");
}

const titulos = () => [...caja.querySelectorAll("h2")].map((h) => h.textContent);
const llamadasVideos = () => fetchFalso.mock.calls.filter(([u]) => String(u) === "/api/videos-competencia").length;

describe("Competencia · pantalla integrada (T12)", () => {
  it("orden de arriba abajo: cuentas, lo más viral, Tú contra ellos; sin tabla ni selector veces/vistas", async () => {
    await pintar();
    const t = titulos();
    expect(t.indexOf("Lo más viral")).toBeGreaterThan(-1);
    expect(t.indexOf("Tú contra ellos")).toBeGreaterThan(t.indexOf("Lo más viral"));
    expect(caja.textContent).toContain("Mira qué les funciona a otros y conviértelo en tu contenido");
    await esperar(() => caja.textContent?.includes("@otra.cuenta"), "las cuentas");
    expect(caja.querySelector("table")).toBeNull();
    expect([...caja.querySelectorAll("button")].some((b) => b.textContent === "Vistas")).toBe(false);
  });

  it("la rejilla decide por el ancho de su caja (@container, 2 columnas en móvil) y ordena por veces sobre la media", async () => {
    await pintar();
    const rejilla = caja.querySelector("[data-reel]")!.parentElement!;
    expect(rejilla.className).toContain("grid-cols-2");
    expect(rejilla.closest(".\\@container")).not.toBeNull();
    // Por defecto solo los que superan la media, de más a menos.
    expect([...caja.querySelectorAll("[data-reel]")].map((b) => b.getAttribute("data-reel"))).toEqual(["V3", "V1"]);
  });

  it("los KPI siguen contando lo leído", async () => {
    await pintar();
    const kpi = (rotulo: string) => [...caja.querySelectorAll(".kpi")].find((k) => k.textContent?.includes(rotulo))?.querySelector("b")?.textContent;
    expect(kpi("Cuentas que sigues")).toBe("2");
    expect(kpi("Vídeos encontrados")).toBe("3");
    expect(kpi("Sobre su media")).toBe("2");
  });

  it("tocar una tarjeta abre la ficha del reel; al cerrarla se va y la galería se recarga", async () => {
    await pintar();
    const antes = llamadasVideos();
    (caja.querySelector('[data-reel="V3"]') as HTMLButtonElement).click();
    await esperar(() => document.getElementById("ficha-reel-titulo"), "la ficha");
    expect(document.getElementById("ficha-reel-titulo")!.textContent).toContain("rival");
    (document.querySelector('#ficha-reel-titulo button') as HTMLButtonElement).click();
    await esperar(() => !document.getElementById("ficha-reel-titulo"), "la ficha cerrada");
    await esperar(() => llamadasVideos() > antes, "recarga de vídeos");
  });

  it("si la pantalla se recarga (cambia una cuenta) con la ficha abierta, la ficha y «Tú contra ellos» no se desmontan", async () => {
    await pintar();
    (caja.querySelector('[data-reel="V3"]') as HTMLButtonElement).click();
    await esperar(() => document.getElementById("ficha-reel-titulo"), "la ficha");
    let soltar!: () => void;
    retener = new Promise((r) => { soltar = r; });
    const antes = llamadasVideos();
    // Alta de una cuenta: CCuentas avisa del cambio y la pantalla vuelve a leer (lo mismo que al terminar una búsqueda).
    (caja.querySelector("section button.vigilada.anadir") as HTMLButtonElement).click();
    await esperar(() => caja.querySelector("form input"), "el formulario de alta");
    const entrada = caja.querySelector("form input") as HTMLInputElement;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(entrada, "nueva.cuenta");
    entrada.dispatchEvent(new Event("input", { bubbles: true }));
    await esperar(() => !(entrada.form!.querySelector('button[type="submit"]') as HTMLButtonElement).disabled, "el botón de añadir");
    entrada.form!.requestSubmit();
    await esperar(() => llamadasVideos() > antes, "la recarga de vídeos");
    await new Promise((r) => setTimeout(r, 30));
    expect(document.getElementById("ficha-reel-titulo")).not.toBeNull();
    expect(titulos()).toContain("Tú contra ellos");
    soltar();
  });

  it("en inglés", async () => {
    await pintar("en");
    expect(titulos()).toContain("Most viral");
  });
});
