// @vitest-environment jsdom
// U2 · onboarding de la v2: los pasos que la app ya sabe comprobar salen hechos solos (V2-FR-071, auditoría 16-dic §6).
// Fuente: GET /api/conexiones/estado (solo lectura y local: --version de ffmpeg/Python, conexiones guardadas de Claude,
// Codex y Zernio, y la carpeta de Drive del perfil). Nada que gaste créditos. Se siguen pudiendo marcar a mano.
import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { pasosComprobados, unirComprobados } from "@/app/api/central/formacion/tipos";

const { ProveedorIdioma } = await import("@/componentes/Idioma");
const { OnboardingV2 } = await import("@/componentes/OnboardingV2");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const fila = (id: string, semaforo: string) => ({ id, semaforo, motivo: "x" });

describe("pasosComprobados (filas de /api/conexiones/estado → pasos del onboarding)", () => {
  it("sistema, claude, codex, zernio y drive en verde → sus pasos; cuentas nunca sale sola", () => {
    expect(pasosComprobados([fila("claude", "ok"), fila("codex", "ok"), fila("zernio", "ok"), fila("drive", "ok"), fila("sistema", "ok")])).toEqual(["ffmpeg", "claude", "codex", "zernio", "drive"]);
  });

  it("lo que no está en verde (aviso, mal, neutro) o no viene no cuenta", () => {
    expect(pasosComprobados([fila("claude", "aviso"), fila("codex", "mal"), fila("zernio", "ok"), fila("drive", "neutro"), fila("sistema", "aviso")])).toEqual(["zernio"]);
    expect(pasosComprobados([])).toEqual([]);
    expect(pasosComprobados([fila("otra", "ok")])).toEqual([]);
  });

  it("unirComprobados añade los que faltan, en el orden de los pasos, y nunca quita ninguno", () => {
    expect(unirComprobados(["cuentas"], ["zernio", "ffmpeg"])).toEqual(["ffmpeg", "zernio", "cuentas"]);
    expect(unirComprobados(["ffmpeg", "drive"], [])).toEqual(["ffmpeg", "drive"]);
  });
});

const json = (cuerpo: unknown, status = 200) => new Response(JSON.stringify(cuerpo), { status, headers: { "content-type": "application/json" } });

let raiz: Root | null = null;
let caja: HTMLDivElement;
let puts: Record<string, unknown>[] = [];
let pedidas: string[] = [];

afterEach(async () => {
  if (raiz) await act(async () => raiz!.unmount());
  raiz = null;
  caja?.remove();
  vi.unstubAllGlobals();
});

const esperar = async () => {
  for (let i = 0; i < 20; i++) await act(async () => new Promise((r) => setTimeout(r, 5)));
};

async function pintar(hechos: string[], filas: unknown[] | null) {
  puts = [];
  pedidas = [];
  let guardado = { plataforma: "mac", hechos, pospuesto: false };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (entrada: RequestInfo | URL, init?: RequestInit) => {
      const url = String(entrada);
      pedidas.push(url);
      if (url === "/api/central/formacion/onboarding" && init?.method === "PUT") {
        const cambio = JSON.parse(String(init.body)) as Record<string, unknown>;
        puts.push(cambio);
        guardado = { ...guardado, ...cambio } as typeof guardado;
        return json({ progreso: guardado });
      }
      if (url === "/api/central/formacion/onboarding") return json({ progreso: guardado, pasos: [], mostrar: true });
      if (url === "/api/conexiones/estado") return filas ? json({ conexiones: [], requisitos: [], drive: "con_carpeta", filas }) : json({ error: { codigo: "x", mensaje: "no" } }, 500);
      return json({ error: { codigo: "no_encontrado", mensaje: "no" } }, 404);
    }),
  );
  caja = document.createElement("div");
  document.body.appendChild(caja);
  raiz = createRoot(caja);
  await act(async () => raiz!.render(createElement(ProveedorIdioma, null, createElement(OnboardingV2))));
  await esperar();
}

const ventana = () => document.body.querySelector('[role="dialog"]')!;
const pasoBoton = (texto: string) => [...ventana().querySelectorAll<HTMLButtonElement>("li > button")].find((b) => b.textContent?.includes(texto))!;

describe("OnboardingV2 · pasos comprobados solos", () => {
  it("al abrirlo mira el estado de este equipo y guarda como hechos los pasos en verde (sin quitar los marcados a mano)", async () => {
    await pintar(["cuentas"], [fila("sistema", "ok"), fila("claude", "ok"), fila("codex", "aviso"), fila("zernio", "ok"), fila("drive", "ok")]);
    expect(pedidas).toContain("/api/conexiones/estado");
    expect(puts).toEqual([{ hechos: ["ffmpeg", "claude", "zernio", "drive", "cuentas"] }]);
    expect(pasoBoton("Instalar ffmpeg").className).toContain("hecho");
    expect(pasoBoton("Conectar Codex").className).not.toContain("hecho");
    // Se nota que lo ha comprobado la app (y no la persona).
    expect(pasoBoton("Instalar ffmpeg").textContent).toContain("Comprobado en este equipo");
    expect(pasoBoton("Conectar tus cuentas").textContent).not.toContain("Comprobado en este equipo");
  });

  it("si todo lo comprobado ya estaba hecho, no guarda nada", async () => {
    await pintar(["ffmpeg", "zernio"], [fila("sistema", "ok"), fila("zernio", "ok")]);
    expect(puts).toEqual([]);
  });

  it("sin estado (falla la ruta): sigue a mano, sin guardar nada", async () => {
    await pintar([], null);
    expect(puts).toEqual([]);
    expect(pasoBoton("Instalar ffmpeg").className).not.toContain("hecho");
  });

  it("un paso comprobado se puede seguir marcando como pendiente a mano", async () => {
    await pintar([], [fila("zernio", "ok")]);
    expect(puts).toEqual([{ hechos: ["zernio"] }]);
    await act(async () => pasoBoton("Crear tu cuenta de Zernio").click());
    const deshacer = [...ventana().querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent?.includes("Marcar como pendiente"))!;
    await act(async () => deshacer.click());
    await esperar();
    expect(puts.at(-1)).toEqual({ hechos: [] });
    expect(pasoBoton("Crear tu cuenta de Zernio").className).not.toContain("hecho");
  });
});
