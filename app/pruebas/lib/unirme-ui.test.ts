// @vitest-environment jsdom
// R3 · «Unirme a un servidor» en la entrada (Onboarding) y en Ajustes → Servidor central (V2-FR-094). fetch es un doble:
// /api/sesion dice el modo, /api/central/unirme une y /api/central/contrasena-nueva guarda la contraseña.
import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";

vi.mock("next/navigation", () => {
  const router = { push: () => undefined, replace: () => undefined };
  return { useSearchParams: () => new URLSearchParams(), usePathname: () => "/bienvenida", useRouter: () => router };
});

const { ProveedorIdioma } = await import("@/componentes/Idioma");
const { Onboarding } = await import("@/componentes/Onboarding");
const { BloqueUnirmeAjustes, tokensInvitacion, invitacionEnLaUrl, enlaceAuthHaciaAqui } = await import("@/componentes/Unirme");
const f2 = await import("@/i18n/v2/f2");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const json = (cuerpo: unknown, status = 200) => new Response(JSON.stringify(cuerpo), { status, headers: { "content-type": "application/json" } });
let raiz: Root | null = null;
let caja: HTMLDivElement;
const CODIGO = Buffer.from(JSON.stringify({ url: "http://127.0.0.1:54321", anon: "anon" })).toString("base64url");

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

function servidor(modo: "local" | "central", unirme: () => Response = () => json({ activo: true, url: "http://127.0.0.1:54321" })) {
  const llamadas: { url: string; cuerpo: unknown }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (entrada: RequestInfo | URL, init?: RequestInit) => {
      const url = String(entrada);
      llamadas.push({ url, cuerpo: init?.body ? JSON.parse(String(init.body)) : undefined });
      if (url === "/api/sesion") return json(modo === "central" ? { modo: "central", hay_cuenta: true, sesion_abierta: false } : { hay_cuenta: false, sesion_abierta: false });
      if (url === "/api/marca/publica") return json({ nombre: null, tiene_logo: false });
      if (url === "/api/central/unirme") return unirme();
      if (url === "/api/central/contrasena-nueva") return json({ cambiada: true });
      return json({ error: { codigo: "no_esperada", mensaje: url } }, 404);
    }),
  );
  return llamadas;
}

async function pintar(elemento: Parameters<typeof createElement>[0], ruta = "/bienvenida") {
  history.replaceState(null, "", ruta);
  caja = document.createElement("div");
  document.body.appendChild(caja);
  raiz = createRoot(caja);
  await act(async () => raiz!.render(createElement(ProveedorIdioma, null, createElement(elemento))));
}

const campo = (n: string) => caja.querySelector(`[name="${n}"]`) as HTMLInputElement;
function escribir(input: HTMLInputElement, valor: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, valor);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}
const enviar = () => (caja.querySelector('form button[type="submit"]') as HTMLButtonElement).click();
const boton = (texto: string) => [...caja.querySelectorAll("button")].find((b) => b.textContent?.includes(texto)) as HTMLButtonElement;

describe("tokensInvitacion e invitacionEnLaUrl", () => {
  it("solo los tokens de una invitación (type=invite), y el enlace sin el hash", () => {
    expect(tokensInvitacion("#access_token=A&refresh_token=R&type=invite")).toEqual({ access_token: "A", refresh_token: "R" });
    expect(tokensInvitacion("#access_token=A&refresh_token=R&type=recovery")).toBeNull();
    expect(tokensInvitacion("#error=access_denied&error_code=otp_expired")).toBeNull();
    const v = invitacionEnLaUrl(`http://127.0.0.1:4317/bienvenida?unirme=${CODIGO}#access_token=A&refresh_token=R&type=invite`);
    expect(v).toEqual({ enlace: `http://127.0.0.1:4317/bienvenida?unirme=${CODIGO}`, tokens: { access_token: "A", refresh_token: "R" } });
    expect(invitacionEnLaUrl("http://127.0.0.1:4317/bienvenida")).toEqual({ enlace: null, tokens: null });
  });
});

describe("enlaceAuthHaciaAqui (pegar el enlace del email sin abrirlo)", () => {
  it("cambia la vuelta a esta app y deja el resto igual", () => {
    const vuelta = `http://127.0.0.1:4317/bienvenida?unirme=${CODIGO}`;
    const delEmail = `http://127.0.0.1:54321/auth/v1/verify?token=abc&type=invite&redirect_to=${encodeURIComponent(vuelta)}`;
    const aqui = new URL(enlaceAuthHaciaAqui(delEmail, "http://127.0.0.1:5000")!);
    expect(`${aqui.origin}${aqui.pathname}`).toBe("http://127.0.0.1:54321/auth/v1/verify");
    expect([aqui.searchParams.get("token"), aqui.searchParams.get("type")]).toEqual(["abc", "invite"]);
    expect(aqui.searchParams.get("redirect_to")).toBe(`http://127.0.0.1:5000/bienvenida?unirme=${CODIGO}`);
  });
  it("null con el enlace de vuelta, el código solo o algo que no es de Auth", () => {
    expect(enlaceAuthHaciaAqui(`http://127.0.0.1:4317/bienvenida?unirme=${CODIGO}`, "http://127.0.0.1:5000")).toBeNull();
    expect(enlaceAuthHaciaAqui(CODIGO, "http://127.0.0.1:5000")).toBeNull();
    expect(enlaceAuthHaciaAqui("http://127.0.0.1:54321/auth/v1/verify?token=abc&redirect_to=http%3A%2F%2Fx%2F", "http://127.0.0.1:5000")).toBeNull();
  });
});

describe("Onboarding: el enlace del email abierto en la app", () => {
  it("modo local: rellena el enlace solo, quita los tokens de la URL, une y pide la contraseña con los tokens", async () => {
    const llamadas = servidor("local");
    await pintar(Onboarding, `/bienvenida?unirme=${CODIGO}#access_token=AT&refresh_token=RT&type=invite`);
    await esperar(() => campo("enlace"), "el paso de unirse");
    expect(location.search + location.hash).toBe("");
    expect(campo("enlace").value).toBe(`http://localhost:3000/bienvenida?unirme=${CODIGO}`);
    await act(async () => enviar());
    await esperar(() => campo("repetir"), "el paso de la contraseña");
    // Con el token de la invitación: así se une también una instalación nueva, sin cuenta local (A8).
    expect(llamadas.find((l) => l.url === "/api/central/unirme")?.cuerpo).toEqual({ enlace: `http://localhost:3000/bienvenida?unirme=${CODIGO}`, access_token: "AT" });
    await act(async () => {
      escribir(campo("contrasena"), "contrasena-nueva-1");
      escribir(campo("repetir"), "contrasena-nueva-1");
    });
    await act(async () => enviar());
    await esperar(() => caja.textContent?.includes("Contraseña guardada"), "la vuelta a entrar");
    expect(llamadas.find((l) => l.url === "/api/central/contrasena-nueva")?.cuerpo).toEqual({ access_token: "AT", refresh_token: "RT", contrasena: "contrasena-nueva-1" });
    expect(campo("enlace")).toBeNull();
  });

  it("ya en modo central (se unió antes) con los tokens: directa a elegir la contraseña", async () => {
    servidor("central");
    await pintar(Onboarding, `/bienvenida?unirme=${CODIGO}#access_token=AT&refresh_token=RT&type=invite`);
    await esperar(() => campo("repetir"), "el paso de la contraseña");
    expect(campo("enlace")).toBeNull();
  });

  it("modo local sin enlace: «¿Te han invitado? Unirme a un servidor» lleva a pegarlo; error del servidor a la vista", async () => {
    servidor("local", () => json({ error: { codigo: "enlace_invalido", mensaje: "Ese enlace no es una invitación de Maestria Clips." } }, 400));
    await pintar(Onboarding);
    await esperar(() => caja.querySelector("[data-ir-unirme]"), "el enlace a unirse");
    await act(async () => boton("Unirme a un servidor").click());
    await esperar(() => campo("enlace"), "el paso de unirse");
    await act(async () => escribir(campo("enlace"), "https://example.com"));
    await act(async () => enviar());
    await esperar(() => caja.querySelector("[role=alert]"), "el error");
    expect(caja.querySelector("[role=alert]")!.textContent).toContain("no es una invitación");
  });

  it("sin tokens, tras unirse vuelve a entrar con el aviso", async () => {
    servidor("local");
    await pintar(Onboarding, `/bienvenida?unirme=${CODIGO}`);
    await esperar(() => campo("enlace"), "el paso de unirse");
    await act(async () => enviar());
    await esperar(() => caja.textContent?.includes("ya usa el servidor de tu equipo"), "el aviso");
    expect(caja.querySelector("[data-ir-unirme]")).toBeNull();
  });

  it("en modo central no se ofrece unirse", async () => {
    servidor("central");
    await pintar(Onboarding);
    await esperar(() => campo("contrasena") ?? caja.querySelector("#contrasena"), "la entrada");
    expect(caja.querySelector("[data-ir-unirme]")).toBeNull();
  });
});

describe("Ajustes: BloqueUnirmeAjustes", () => {
  it("URL + anon a mano: une y manda a entrar", async () => {
    const llamadas = servidor("local");
    await pintar(BloqueUnirmeAjustes, "/ajustes");
    await act(async () => boton("Pegar la URL y la clave pública").click());
    await act(async () => {
      escribir(campo("url"), "https://abcdefghijklmnopqrst.supabase.co");
      escribir(campo("anon"), "anon");
    });
    await act(async () => enviar());
    await esperar(() => caja.querySelector('a[href="/bienvenida"]'), "el enlace a entrar");
    expect(llamadas.find((l) => l.url === "/api/central/unirme")?.cuerpo).toEqual({ url: "https://abcdefghijklmnopqrst.supabase.co", anon: "anon" });
  });
});

describe("textos de f2", () => {
  it("las mismas claves en español e inglés", () => {
    expect(Object.keys(f2.en).sort()).toEqual(Object.keys(f2.es).sort());
  });
});
