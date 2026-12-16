// @vitest-environment jsdom
// E3 · Ajustes → «Conexiones de tu equipo» (V.ajustes de docs/maqueta-v2.html): 5 filas con su chip y «Reconectar»,
// que abre el flujo que ya había (probar sesión, guardar clave, carpeta de Drive, programas que faltan). Lo demás de la
// tarjeta de claves de la v1 sigue en «Otras conexiones»; «Repetir onboarding» al pie (solo en central).
import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import fs from "node:fs";
import path from "node:path";
import type { ConexionPublica, Servicio } from "@/contratos/tipos";
import { filasConexiones, type DatosConexiones, type EstadoDrive } from "@/lib/conexiones-estado";

const { ProveedorIdioma } = await import("@/componentes/Idioma");
const { AjConexiones } = await import("@/componentes/AjConexiones");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const json = (cuerpo: unknown, status = 200) => new Response(JSON.stringify(cuerpo), { status, headers: { "content-type": "application/json" } });
const SERVICIOS: Servicio[] = ["claude", "codex", "zernio", "scrapecreators", "elevenlabs", "heygen", "voicestudio", "pexels", "blender", "pixabay"];
const con = (servicio: Servicio, estado: ConexionPublica["estado"] = "sin_configurar", ultimos4: string | null = null): ConexionPublica => ({
  servicio,
  estado,
  configurada: estado !== "sin_configurar",
  ultimos4,
  comprobada_en: null,
});
const req = (id: string, ok = true) => ({ id, ok, detalle: ok ? `${id} 1.0` : `${id} no está instalado`, detalle_en: ok ? `${id} 1.0` : `${id} is not installed`, como_arreglar: ok ? null : `brew install ${id}` });

function estado(o: { conexiones?: Partial<Record<Servicio, ConexionPublica>>; faltan?: string[]; drive?: EstadoDrive } = {}) {
  const conexiones = SERVICIOS.map((s) => o.conexiones?.[s] ?? con(s));
  const requisitos = ["ffmpeg", "ffprobe", "python", "claude"].map((id) => req(id, !(o.faltan ?? []).includes(id)));
  const d: DatosConexiones = { conexiones, requisitos, drive: o.drive ?? "sin_central" };
  return { ...d, filas: filasConexiones(d) };
}
const TODO_BIEN = estado({
  conexiones: { claude: con("claude", "probada"), codex: con("codex", "probada"), zernio: con("zernio", "probada", "wxyz") },
  drive: "con_carpeta",
});

let raiz: Root | null = null;
let caja: HTMLDivElement;
let pedidas: { url: string; metodo: string }[] = [];

afterEach(async () => {
  if (raiz) await act(async () => raiz!.unmount());
  raiz = null;
  caja?.remove();
  document.getElementById("mi-perfil")?.remove();
  vi.unstubAllGlobals();
});

const esperar = async () => {
  for (let i = 0; i < 20; i++) await act(async () => new Promise((r) => setTimeout(r, 5)));
};

async function pintar(datos: ReturnType<typeof estado>, opciones: { modo?: "local" | "central"; probar?: (s: string) => Response } = {}) {
  pedidas = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (entrada: RequestInfo | URL, init?: RequestInit) => {
      const url = String(entrada);
      pedidas.push({ url, metodo: init?.method ?? "GET" });
      if (url === "/api/conexiones/estado") return json(datos);
      if (url === "/api/sesion") return json({ modo: opciones.modo ?? "local", hay_cuenta: true, sesion_abierta: true });
      const m = /^\/api\/conexiones\/(\w+)\/probar$/.exec(url);
      if (m && opciones.probar) return opciones.probar(m[1]);
      return json({ error: { codigo: "no_encontrado", mensaje: "no" } }, 404);
    }),
  );
  caja = document.createElement("div");
  document.body.appendChild(caja);
  raiz = createRoot(caja);
  await act(async () => raiz!.render(createElement(ProveedorIdioma, null, createElement(AjConexiones))));
  await esperar();
}

const fila = (id: string) => caja.querySelector<HTMLElement>(`[data-fila="${id}"]`)!;
const chip = (id: string) => fila(id).querySelector<HTMLElement>("[data-semaforo]")!;
const reconectar = async (id: string) => {
  const b = [...fila(id).querySelectorAll("button")].find((x) => x.textContent === "Reconectar")!;
  await act(async () => b.click());
  await esperar();
};

describe("Ajustes · Conexiones de tu equipo", () => {
  it("las 5 filas de la maqueta, con su chip y su «Reconectar», con todo bien", async () => {
    await pintar(TODO_BIEN);
    expect(caja.textContent).toContain("Conexiones de tu equipo");
    const filas = [...caja.querySelectorAll<HTMLElement>("[data-fila]")];
    expect(filas.map((f) => f.querySelector("b")!.textContent)).toEqual(["Claude", "Codex (ChatGPT)", "Zernio", "Google Drive", "ffmpeg y Python"]);
    expect(filas.map((f) => f.querySelector("[data-semaforo]")!.textContent)).toEqual([
      "Conectado con tu suscripción",
      "Conectado",
      "Clave guardada",
      "Tu carpeta de revisiones",
      "Instalados",
    ]);
    expect(filas.every((f) => f.querySelector("[data-semaforo]")!.className.includes("chip ok"))).toBe(true);
    expect(filas.map((f) => [...f.querySelectorAll("button")].filter((b) => b.textContent === "Reconectar").length)).toEqual([1, 1, 1, 1, 1]);
    expect(fila("zernio").querySelector("button")!.getAttribute("aria-label")).toBe("Reconectar Zernio");
  });

  it("chips aviso y mal según el estado real", async () => {
    await pintar(estado({ conexiones: { claude: con("claude", "error"), zernio: con("zernio", "sin_configurar") }, faltan: ["ffmpeg", "python"], drive: "sin_carpeta" }));
    expect(chip("claude").className).toContain("chip mal");
    expect(chip("claude").textContent).toBe("Hay que volver a conectar");
    expect(chip("codex").className).toContain("chip aviso");
    expect(chip("codex").textContent).toBe("Sin comprobar");
    expect(chip("zernio").textContent).toBe("Sin clave");
    expect(chip("drive").textContent).toBe("Sin carpeta de revisiones");
    expect(chip("sistema").className).toContain("chip mal");
    expect(chip("sistema").textContent).toBe("Falta: ffmpeg, Python");
  });

  it("en modo local, Drive no aplica: chip gris y la explicación al reconectar", async () => {
    await pintar(estado());
    expect(chip("drive").className).toContain("chip gris");
    expect(chip("drive").textContent).toBe("Solo con servidor central");
    await reconectar("drive");
    expect(fila("drive").textContent).toContain("En modo local no hace falta");
  });

  it("Reconectar Zernio: el formulario de la clave de la v1, sin enseñar la clave", async () => {
    await pintar(TODO_BIEN);
    expect(fila("zernio").querySelector("input")).toBeNull();
    await reconectar("zernio");
    const entrada = fila("zernio").querySelector<HTMLInputElement>("input")!;
    expect(entrada.type).toBe("password");
    expect(entrada.value).toBe("");
    expect(fila("zernio").textContent).toContain("Guardar");
    expect(fila("zernio").textContent).toContain("Probar");
    expect(fila("zernio").querySelector("button")!.getAttribute("aria-expanded")).toBe("true");
    await reconectar("zernio");
    expect(fila("zernio").querySelector("input")).toBeNull();
  });

  it("Reconectar Claude: «Probar» comprueba la sesión (POST …/probar, nunca otra cosa) y el chip cambia al momento", async () => {
    await pintar(estado(), { probar: (s) => json(con(s as Servicio, "probada")) });
    expect(chip("claude").textContent).toBe("Sin comprobar");
    await reconectar("claude");
    const probar = [...fila("claude").querySelectorAll("button")].find((b) => b.textContent === "Probar")!;
    await act(async () => probar.click());
    await esperar();
    expect(pedidas.filter((p) => p.metodo !== "GET").map((p) => `${p.metodo} ${p.url}`)).toEqual(["POST /api/conexiones/claude/probar"]);
    expect(chip("claude").textContent).toBe("Conectado con tu suscripción");
    expect(chip("claude").className).toContain("chip ok");
  });

  it("Reconectar Codex: la misma prueba de sesión de Codex", async () => {
    await pintar(estado());
    await reconectar("codex");
    expect([...fila("codex").querySelectorAll("button")].some((b) => b.textContent === "Probar")).toBe(true);
  });

  it("Reconectar ffmpeg y Python: qué falta, cómo instalarlo y «Volver a comprobar»", async () => {
    await pintar(estado({ faltan: ["ffprobe"] }));
    await reconectar("sistema");
    expect(fila("sistema").textContent).toContain("brew install ffprobe");
    const n = pedidas.filter((p) => p.url === "/api/conexiones/estado").length;
    const otraVez = [...fila("sistema").querySelectorAll("button")].find((b) => b.textContent !== "Reconectar")!;
    await act(async () => otraVez.click());
    await esperar();
    expect(pedidas.filter((p) => p.url === "/api/conexiones/estado").length).toBe(n + 1);
  });

  it("Drive en central: lleva a «Mi perfil» si está en la pantalla", async () => {
    const perfil = document.createElement("div");
    perfil.id = "mi-perfil";
    perfil.innerHTML = '<input aria-label="Carpeta">';
    perfil.scrollIntoView = vi.fn();
    document.body.appendChild(perfil);
    await pintar(TODO_BIEN, { modo: "central" });
    await reconectar("drive");
    const ir = [...fila("drive").querySelectorAll("button")].find((b) => b.textContent?.includes("Ir a Mi perfil"))!;
    await act(async () => ir.click());
    expect(perfil.scrollIntoView).toHaveBeenCalled();
    expect(document.activeElement).toBe(perfil.querySelector("input"));
  });

  it("no pierde nada de la v1: «Otras conexiones» con ScrapeCreators, Pexels, Blender y Pixabay (sin las de fuera de la v1)", async () => {
    await pintar(TODO_BIEN);
    const otras = caja.querySelector("details")!;
    expect(otras.querySelector("summary")!.textContent).toContain("Otras conexiones");
    const nombres = [...otras.querySelectorAll("li b")].map((b) => b.textContent);
    expect(nombres).toEqual(["ScrapeCreators", "Pexels", "Blender", "Pixabay"]);
  });

  it("«Repetir onboarding» al pie de la tarjeta en modo central; en local no", async () => {
    await pintar(TODO_BIEN, { modo: "central" });
    const tarjeta = caja.querySelector("[data-aj-conexiones]")!;
    const botones = [...tarjeta.querySelectorAll("button")];
    expect(botones.at(-1)!.textContent).toContain("Repetir onboarding");
    await act(async () => raiz!.unmount());
    raiz = null;
    caja.remove();
    await pintar(TODO_BIEN, { modo: "local" });
    expect(caja.textContent).not.toContain("Repetir onboarding");
  });

  it("si la ruta falla, aviso con reintentar", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ error: { codigo: "x", mensaje: "x" } }, 500)));
    caja = document.createElement("div");
    document.body.appendChild(caja);
    raiz = createRoot(caja);
    await act(async () => raiz!.render(createElement(ProveedorIdioma, null, createElement(AjConexiones))));
    await esperar();
    expect(caja.querySelector('[role="alert"]')).not.toBeNull();
  });

  it("GAjustes monta la tarjeta nueva a la izquierda y ya no la de claves de la v1", () => {
    const g = fs.readFileSync(path.resolve(__dirname, "../../src/componentes/GAjustes.tsx"), "utf8");
    expect(g).toMatch(/<AjConexiones \/>/);
    expect(g).not.toMatch(/function Conexiones\(/);
    expect(g).not.toMatch(/<AjOnboarding \/>/);
    expect(g.indexOf("<AjConexiones />")).toBeLessThan(g.indexOf("<AjustesGlobales />"));
  });
});
