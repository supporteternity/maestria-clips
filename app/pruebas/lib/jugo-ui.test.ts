// @vitest-environment jsdom
// Tanda 3 §16 (revisión): «Sacar el jugo» no deja confirmar con la vista previa de otras casillas. Si la nueva vista
// previa falla (p. ej. 429 tope_claude) o aún no ha llegado, Confirmar queda apagado y no se gasta el token viejo.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ProveedorIdioma } from "@/componentes/Idioma";
import { BotonJugo, FichaJugo, ListaJugos } from "@/componentes/JJugo";
import { traducir } from "@/i18n/textos";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const json = (cuerpo: unknown, status = 200) => new Response(JSON.stringify(cuerpo), { status, headers: { "content-type": "application/json" } });
let raiz: Root;
let caja: HTMLDivElement;
const boton = (texto: string) => [...caja.querySelectorAll("button")].find((b) => b.textContent?.trim() === texto) ?? null;

async function esperar(condicion: () => unknown, que: string) {
  for (let i = 0; i < 100; i++) {
    if (condicion()) return;
    await act(async () => {
      await new Promise((r) => setTimeout(r, 10));
    });
  }
  throw new Error(`No llegó: ${que}`);
}

beforeEach(() => localStorage.setItem("mclips_idioma", "es"));

async function pintar(nodo: ReturnType<typeof createElement>) {
  caja = document.createElement("div");
  document.body.appendChild(caja);
  raiz = createRoot(caja);
  await act(async () => raiz.render(createElement(ProveedorIdioma, null, nodo)));
}
const PARTE_OK = { estado: "hecha", motivo: null, codigo: null };
const NO_PEDIDA = { estado: "no_pedida", motivo: null, codigo: null };
const JUGO = { id: "J1", clip_id: "C1", estado: "con_fallos", carrusel_id: null, llamadas: 2, aviso: null, creado_en: "2026-12-18T10:00:00Z", textos: [], guiones: [] };
afterEach(async () => {
  await act(async () => raiz.unmount());
  caja.remove();
  vi.unstubAllGlobals();
});

describe("BotonJugo", () => {
  it("si la vista previa de las casillas nuevas falla, Confirmar se apaga (no vale la de antes)", async () => {
    const cuerpos: Record<string, unknown>[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
        const cuerpo = JSON.parse(String(init?.body ?? "{}"));
        cuerpos.push(cuerpo);
        if (cuerpo.partes.length === 3) return json({ gasto: { llamadas_claude: 3 }, aviso: null, token_confirmacion: "T3" });
        return json({ error: { codigo: "tope_claude", mensaje: "No caben" } }, 429);
      }),
    );
    caja = document.createElement("div");
    document.body.appendChild(caja);
    raiz = createRoot(caja);
    await act(async () => raiz.render(createElement(ProveedorIdioma, null, createElement(BotonJugo, { clipId: "C1" }))));
    await act(async () => boton(traducir("es", "jugo.boton"))!.click());
    const CONFIRMAR = traducir("es", "jugo.confirmar");
    await esperar(() => boton(CONFIRMAR) && !boton(CONFIRMAR)!.disabled, "la vista previa de 3");
    await act(async () => (caja.querySelector('input[type="checkbox"]') as HTMLInputElement).click());
    await esperar(() => caja.querySelector('[role="alert"]'), "el fallo de la nueva vista previa");
    expect(boton(CONFIRMAR)!.disabled).toBe(true);
    expect(caja.textContent).not.toContain("3 llamadas");
    expect(cuerpos.some((c) => c.confirmar)).toBe(false);
  });
});

describe("BotonJugo: gasto y aviso (JF2, JD7/JF5)", () => {
  it("enseña N llamadas y hasta el máximo si hay que reintentar (2N si el servidor no lo da)", async () => {
    let max: number | undefined = 6;
    vi.stubGlobal("fetch", vi.fn(async () => json({ gasto: { llamadas_claude: 3, ...(max ? { llamadas_claude_max: max } : {}) }, aviso: null, token_confirmacion: "T" })));
    await pintar(createElement(BotonJugo, { clipId: "C1" }));
    await act(async () => boton(traducir("es", "jugo.boton"))!.click());
    await esperar(() => caja.textContent?.includes("3 llamadas"), "el gasto");
    expect(caja.textContent).toContain("3 llamadas a tu Claude (hasta 6 si hay que reintentar)");
    max = undefined;
    await act(async () => (caja.querySelector('input[type="checkbox"]') as HTMLInputElement).click());
    await act(async () => (caja.querySelector('input[type="checkbox"]') as HTMLInputElement).click());
    await esperar(() => caja.textContent?.includes("3 llamadas"), "el gasto sin máximo");
    expect(caja.textContent).toContain("(hasta 6 si hay que reintentar)");
  });

  it("en inglés, el aviso con código sale en inglés", async () => {
    localStorage.setItem("mclips_idioma", "en");
    vi.stubGlobal("fetch", vi.fn(async () => json({ gasto: { llamadas_claude: 2, llamadas_claude_max: 4 }, aviso: "La transcripción pasa de 12000 caracteres: se usa el principio.", aviso_codigo: "transcripcion_recortada", token_confirmacion: "T" })));
    await pintar(createElement(BotonJugo, { clipId: "C1" }));
    await act(async () => boton(traducir("en", "jugo.boton"))!.click());
    await esperar(() => caja.querySelector('[role="note"]'), "el aviso");
    expect(caja.textContent).toContain("2 calls to your Claude (up to 4 if a retry is needed)");
    expect(caja.querySelector('[role="note"]')!.textContent).toBe(traducir("en", "jugo.aviso.transcripcion_recortada"));
    expect(caja.textContent).not.toContain("transcripción");
  });
});

describe("BotonJugo sin red", () => {
  it("si la vista previa no llega (error_red, mensaje vacío), enseña el fallo de red", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => {
      throw new TypeError("sin red");
    }));
    await pintar(createElement(BotonJugo, { clipId: "C1" }));
    await act(async () => boton(traducir("es", "jugo.boton"))!.click());
    await esperar(() => caja.querySelector('[role="alert"]')?.textContent, "el aviso de red");
    expect(caja.querySelector('[role="alert"]')!.textContent).toBe(traducir("es", "app.error_red"));
  });
});

describe("FichaJugo", () => {
  const ficha = (extra: Record<string, unknown> = {}) => ({ jugo: { ...JUGO, partes: { textos: { estado: "fallida", motivo: "la respuesta de Claude no valía dos veces", codigo: "respuesta_invalida_2" }, guiones: { estado: "fallida", motivo: "algo raro", codigo: "error" }, carrusel: { estado: "fallida", motivo: "otro motivo", codigo: "codigo_nuevo" } }, ...extra } });

  it("en inglés traduce el motivo por código, también «error» (F2); con un código desconocido enseña el motivo tal cual (JD7/JF5)", async () => {
    localStorage.setItem("mclips_idioma", "en");
    vi.stubGlobal("fetch", vi.fn(async () => json(ficha({ aviso: "La transcripción pasa…", aviso_codigo: "transcripcion_recortada" }))));
    await pintar(createElement(FichaJugo, { id: "J1" }));
    await esperar(() => caja.querySelectorAll('[role="alert"]').length === 3, "las tres partes fallidas");
    expect(caja.textContent).toContain(traducir("en", "jugo.motivo.respuesta_invalida_2"));
    expect(caja.textContent).not.toContain("no valía");
    // El fallo genérico no esconde el detalle: el motivo original va detrás, entre paréntesis.
    expect(caja.textContent).toContain("Something went wrong preparing this part. (algo raro)");
    expect(caja.textContent).toContain("otro motivo");
    expect(caja.querySelector('[role="note"]')!.textContent).toBe(traducir("en", "jugo.aviso.transcripcion_recortada"));
  });

  it("«Reintentar» dice que gasta 1 llamada, se apaga mientras envía y enseña el error (JF3)", async () => {
    let soltar: (r: Response) => void = () => undefined;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
        if (init?.method === "POST") return new Promise<Response>((r) => (soltar = r));
        return json(ficha());
      }),
    );
    await pintar(createElement(FichaJugo, { id: "J1" }));
    const ETQ = traducir("es", "jugo.reintentar");
    expect(ETQ).toBe("Reintentar (1 llamada a Claude, hasta 2)");
    expect(traducir("en", "jugo.reintentar")).toBe("Try again (1 Claude call, up to 2)");
    await esperar(() => boton(ETQ), "el botón de reintentar");
    await act(async () => boton(ETQ)!.click());
    expect(boton(ETQ)!.disabled).toBe(true);
    await act(async () => soltar(json({ error: { codigo: "tope_claude", mensaje: "Tope de Claude de hoy alcanzado." } }, 429)));
    await esperar(() => caja.textContent?.includes("Tope de Claude de hoy alcanzado."), "el error del reintento");
    expect([...caja.querySelectorAll('[role="alert"]')].some((a) => a.textContent?.includes("Tope de Claude de hoy alcanzado."))).toBe(true);
    expect(boton(ETQ)!.disabled).toBe(false);
  });

  it("«Guardar en Guiones» enseña el error (JF3)", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
        if (init?.method === "POST") return json({ error: { codigo: "interno", mensaje: "No se pudo guardar." } }, 500);
        return json({ jugo: { ...JUGO, estado: "hecho", partes: { textos: NO_PEDIDA, guiones: PARTE_OK, carrusel: NO_PEDIDA }, guiones: [{ n: 1, angulo: "Ángulo", texto: "Guion", guion_id: null }] } });
      }),
    );
    await pintar(createElement(FichaJugo, { id: "J1" }));
    const ETQ = traducir("es", "jugo.guardar_guion");
    await esperar(() => boton(ETQ), "el botón de guardar");
    await act(async () => boton(ETQ)!.click());
    await esperar(() => caja.querySelector('[role="alert"]')?.textContent?.includes("No se pudo guardar."), "el error al guardar");
  });

  it("mientras carga dice «Cargando…» dentro de la pantalla; un 404 dice que no existe, no fallo de red (JF8)", async () => {
    let soltar: (r: Response) => void = () => undefined;
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>((r) => (soltar = r))));
    await pintar(createElement(FichaJugo, { id: "NO" }));
    expect(caja.querySelector("section")?.textContent).toContain(traducir("es", "app.cargando"));
    await act(async () => soltar(json({ error: { codigo: "no_encontrado", mensaje: "No existe." } }, 404)));
    await esperar(() => caja.querySelector('[role="alert"]'), "el aviso del 404");
    expect(caja.querySelector("section")?.textContent).toContain(traducir("es", "jugo.no_encontrado"));
    expect(caja.textContent).not.toContain(traducir("es", "app.error_red"));
  });

  it("copiar: el fallo del portapapeles se avisa y «Copiado» se anuncia (JF8); redes con su nombre (JF9)", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ jugo: { ...JUGO, estado: "hecho", partes: { textos: PARTE_OK, guiones: NO_PEDIDA, carrusel: NO_PEDIDA }, textos: [{ red: "tiktok", titulo: null, texto: "Hola" }, { red: "youtube", titulo: "T", texto: "Adiós" }] } })));
    const escribir = vi.fn(async (_texto: string): Promise<void> => {
      throw new Error("denegado");
    });
    Object.defineProperty(navigator, "clipboard", { value: { writeText: escribir }, configurable: true });
    await pintar(createElement(FichaJugo, { id: "J1" }));
    await esperar(() => boton(traducir("es", "jugo.copiar")), "los textos");
    expect(caja.textContent).toContain("TikTok");
    expect(caja.textContent).toContain("YouTube");
    const copiar = boton(traducir("es", "jugo.copiar"))!;
    expect(copiar.getAttribute("aria-live")).toBe("polite");
    await act(async () => copiar.click());
    await esperar(() => caja.querySelector('[role="alert"]'), "el aviso del portapapeles");
    expect(caja.querySelector('[role="alert"]')!.textContent).toBe(traducir("es", "jugo.copiar_fallo"));
    escribir.mockImplementation(async () => undefined);
    await act(async () => copiar.click());
    await esperar(() => boton(traducir("es", "jugo.copiado")), "«Copiado»");
  });
});

describe("ListaJugos", () => {
  it("dice «Cargando…» mientras llega y de qué contenido es cada paquete (JF8, JF9)", async () => {
    let soltar: (r: Response) => void = () => undefined;
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>((r) => (soltar = r))));
    await pintar(createElement(ListaJugos));
    expect(caja.textContent).toContain(traducir("es", "app.cargando"));
    await act(async () => soltar(json({ jugos: [{ ...JUGO, contenido_nombre: "Clip 3 de Entrevista", partes: { textos: PARTE_OK, guiones: PARTE_OK, carrusel: NO_PEDIDA } }] })));
    await esperar(() => caja.querySelector("li"), "la lista");
    expect(caja.querySelector("li")!.textContent).toContain("Clip 3 de Entrevista");
    expect(caja.textContent).not.toContain(traducir("es", "app.cargando"));
  });
  it("dos paquetes de clips distintos del mismo bruto no se ven iguales: llevan el clip (F3)", async () => {
    const partes = { textos: PARTE_OK, guiones: PARTE_OK, carrusel: NO_PEDIDA };
    vi.stubGlobal("fetch", vi.fn(async () => json({ jugos: [{ ...JUGO, id: "J1", clip_id: "C1", clip_inicio_s: 30, clip_fin_s: 60, contenido_nombre: "Entrevista", partes }, { ...JUGO, id: "J2", clip_id: "C2", clip_inicio_s: 60, clip_fin_s: 95, contenido_nombre: "Entrevista", partes }, { ...JUGO, id: "J3", clip_id: null, contenido_nombre: "Entrevista", partes }] })));
    await pintar(createElement(ListaJugos));
    await esperar(() => caja.querySelectorAll("li").length === 3, "la lista");
    const [a, b, c] = [...caja.querySelectorAll("li a")].map((x) => x.textContent);
    expect(a).toContain("Entrevista · 0:30–1:00 ·");
    expect(b).toContain("Entrevista · 1:00–1:35 ·");
    expect(c).not.toContain("–");
  });
});

describe("Jugo: «1 llamada» en singular (J4)", () => {
  it("el gasto y la ficha dicen «1 llamada» y en inglés «1 call»", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ gasto: { llamadas_claude: 1, llamadas_claude_max: 2 }, aviso: null, token_confirmacion: "T" })));
    await pintar(createElement(BotonJugo, { clipId: "C1" }));
    await act(async () => boton(traducir("es", "jugo.boton"))!.click());
    await esperar(() => caja.textContent?.includes("1 llamada"), "el gasto");
    expect(caja.textContent).toContain("1 llamada a tu Claude (hasta 2 si hay que reintentar)");
    expect(traducir("en", "jugo.gasto", { n: 1, max: 2 })).toBe("1 call to your Claude (up to 2 if a retry is needed) · 0 credits");
    await act(async () => raiz.unmount());
    caja.remove();
    vi.stubGlobal("fetch", vi.fn(async () => json({ jugo: { ...JUGO, llamadas: 1, partes: { textos: PARTE_OK, guiones: NO_PEDIDA, carrusel: NO_PEDIDA } } })));
    await pintar(createElement(FichaJugo, { id: "J1" }));
    await esperar(() => caja.textContent?.includes("1 llamada"), "la ficha");
    expect(caja.textContent).toContain("1 llamada a Claude");
    expect(traducir("en", "jugo.llamadas", { n: 1 })).toBe("1 call to Claude");
  });
});

describe("BotonJugo: el aviso de fallo (F4)", () => {
  it("se borra al desmarcar todas las partes", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ error: { codigo: "tope_claude", mensaje: "No caben" } }, 429)));
    await pintar(createElement(BotonJugo, { clipId: "C1" }));
    await act(async () => boton(traducir("es", "jugo.boton"))!.click());
    await esperar(() => caja.querySelector('[role="alert"]'), "el fallo");
    for (const c of [...caja.querySelectorAll('input[type="checkbox"]')] as HTMLInputElement[]) await act(async () => c.click());
    expect(caja.querySelector('[role="alert"]')).toBeNull();
  });
});
