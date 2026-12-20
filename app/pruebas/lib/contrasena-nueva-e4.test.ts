// @vitest-environment jsdom
// E4 · página /contrasena-nueva: recoge la sesión de recuperación del hash del enlace del email (flujo implícito), la quita de
// la barra de direcciones, pide la contraseña dos veces y la manda a POST /api/central/contrasena-nueva. Enlace caducado o
// usado → mensaje y vuelta a «Cambiar contraseña».
import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement, act, StrictMode } from "react";
import { createRoot, type Root } from "react-dom/client";

vi.mock("next/navigation", () => {
  const router = { push: () => undefined, replace: () => undefined };
  return { useSearchParams: () => new URLSearchParams(), usePathname: () => "/contrasena-nueva", useRouter: () => router };
});

const { ProveedorIdioma } = await import("@/componentes/Idioma");
const { ContrasenaNueva } = await import("@/componentes/ContrasenaNueva");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const json = (cuerpo: unknown, status = 200) => new Response(JSON.stringify(cuerpo), { status, headers: { "content-type": "application/json" } });
let raiz: Root | null = null;
let caja: HTMLDivElement;

afterEach(async () => {
  if (raiz) await act(async () => raiz!.unmount());
  raiz = null;
  caja?.remove();
  vi.unstubAllGlobals();
  history.replaceState(null, "", "/");
});

async function esperar(condicion: () => unknown, que: string) {
  for (let i = 0; i < 100; i++) {
    if (condicion()) return;
    await act(async () => {
      await new Promise((r) => setTimeout(r, 10));
    });
  }
  throw new Error(`No llegó: ${que}\n${caja.innerHTML}`);
}

function servidor(respuesta: () => Response = () => json({ cambiada: true })) {
  const llamadas: { url: string; cuerpo: unknown }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (entrada: RequestInfo | URL, init?: RequestInit) => {
      llamadas.push({ url: String(entrada), cuerpo: init?.body ? JSON.parse(String(init.body)) : undefined });
      return respuesta();
    }),
  );
  return llamadas;
}

async function pintar(hash: string, estricto = false) {
  history.replaceState(null, "", `/contrasena-nueva${hash}`);
  caja = document.createElement("div");
  document.body.appendChild(caja);
  raiz = createRoot(caja);
  await act(async () => {
    const arbol = createElement(ProveedorIdioma, null, createElement(ContrasenaNueva));
    raiz!.render(estricto ? createElement(StrictMode, null, arbol) : arbol);
  });
}

const campo = (n: string) => caja.querySelector(`[name="${n}"]`) as HTMLInputElement;
function escribir(input: HTMLInputElement, valor: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, valor);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}
const enviar = () => (caja.querySelector('button[type="submit"]') as HTMLButtonElement).click();
const BUENO = "#access_token=AT&expires_in=3600&refresh_token=RT&token_type=bearer&type=recovery";

describe("/contrasena-nueva (E4)", () => {
  it("con el enlace bueno: quita los tokens de la URL, guarda y manda a la entrada", async () => {
    const llamadas = servidor();
    await pintar(BUENO);
    await esperar(() => campo("contrasena"), "el formulario");
    expect(location.hash).toBe("");
    expect(campo("contrasena").type).toBe("password");
    expect(campo("contrasena").autocomplete).toBe("new-password");
    await act(async () => {
      escribir(campo("contrasena"), "nueva-contrasena-1");
      escribir(campo("repetir"), "nueva-contrasena-1");
    });
    await act(async () => enviar());
    await esperar(() => caja.textContent?.includes("Contraseña cambiada"), "el aviso");
    expect(llamadas).toEqual([{ url: "/api/central/contrasena-nueva", cuerpo: { access_token: "AT", refresh_token: "RT", contrasena: "nueva-contrasena-1" } }]);
    expect((caja.querySelector('a[href="/bienvenida"]') as HTMLAnchorElement).textContent).toContain("Ir a entrar");
  });

  it("en StrictMode (next dev ejecuta el efecto dos veces) el formulario sigue saliendo aunque el hash ya se haya quitado", async () => {
    servidor();
    await pintar(BUENO, true);
    await esperar(() => campo("contrasena"), "el formulario");
    expect(location.hash).toBe("");
  });

  it("las dos no coinciden o es corta: no llama y lo dice", async () => {
    const llamadas = servidor();
    await pintar(BUENO);
    await esperar(() => campo("contrasena"), "el formulario");
    await act(async () => {
      escribir(campo("contrasena"), "nueva-contrasena-1");
      escribir(campo("repetir"), "nueva-contrasena-2");
    });
    await act(async () => enviar());
    await esperar(() => caja.querySelector("[role=alert]"), "el error");
    expect(caja.querySelector("[role=alert]")!.textContent).toContain("no coinciden");
    expect(campo("repetir").getAttribute("aria-invalid")).toBe("true");
    await act(async () => {
      escribir(campo("contrasena"), "corta");
      escribir(campo("repetir"), "corta");
    });
    await act(async () => enviar());
    await esperar(() => caja.querySelector("[role=alert]")?.textContent?.includes("entre 8 y 72"), "el error de largo");
    expect(llamadas).toEqual([]);
  });

  it("el enlace caducado (Supabase vuelve con #error=…otp_expired): mensaje y vuelta a «Cambiar contraseña»", async () => {
    const llamadas = servidor();
    await pintar("#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired");
    await esperar(() => caja.textContent?.includes("caducado"), "el mensaje");
    expect(caja.querySelector('a[href="/ajustes#contrasena"]')).toBeTruthy();
    expect(campo("contrasena")).toBeNull();
    expect(llamadas).toEqual([]);
  });

  it("sin tokens en la URL: lo mismo", async () => {
    servidor();
    await pintar("");
    await esperar(() => caja.textContent?.includes("caducado"), "el mensaje");
  });

  it("si el servidor dice enlace_caducado (ya usado), pasa al mensaje de caducado", async () => {
    servidor(() => json({ error: { codigo: "enlace_caducado", mensaje: "El enlace ha caducado o ya se usó." } }, 400));
    await pintar(BUENO);
    await esperar(() => campo("contrasena"), "el formulario");
    await act(async () => {
      escribir(campo("contrasena"), "nueva-contrasena-1");
      escribir(campo("repetir"), "nueva-contrasena-1");
    });
    await act(async () => enviar());
    await esperar(() => caja.querySelector('a[href="/ajustes#contrasena"]'), "la vuelta a Ajustes");
  });

  it("otro error del servidor (misma contraseña) se enseña junto al campo", async () => {
    servidor(() => json({ error: { codigo: "contrasena_igual", mensaje: "Esa es tu contraseña de ahora. Escribe una distinta.", campo: "contrasena" } }, 400));
    await pintar(BUENO);
    await esperar(() => campo("contrasena"), "el formulario");
    await act(async () => {
      escribir(campo("contrasena"), "nueva-contrasena-1");
      escribir(campo("repetir"), "nueva-contrasena-1");
    });
    await act(async () => enviar());
    await esperar(() => caja.querySelector("[role=alert]"), "el error");
    expect(caja.querySelector("[role=alert]")!.textContent).toContain("distinta");
    expect(campo("contrasena").getAttribute("aria-invalid")).toBe("true");
  });
});
