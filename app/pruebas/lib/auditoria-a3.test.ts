// A3 · Auditoría senior de la interfaz: fallos de seguimiento que se tragaban, respuestas fuera de orden,
// mensajes vacíos con la red caída y etiquetas accesibles fijas en español.
import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { traducir, type ClaveTexto } from "@/i18n/textos";
import type { Resultado } from "@/lib/llamar";

// La interfaz en inglés para las pruebas de etiquetas (useIdioma lee el idioma en un efecto, que aquí no corre).
const idiomaPrueba = vi.hoisted(() => ({ actual: "es" as "es" | "en" }));
vi.mock("@/componentes/Idioma", async (original) => {
  const real = await original<typeof import("@/componentes/Idioma")>();
  return {
    ...real,
    useIdioma: () => ({ idioma: idiomaPrueba.actual, cambiar: () => undefined, t: (k: ClaveTexto, v?: Record<string, string | number>) => traducir(idiomaPrueba.actual, k, v) }),
  };
});

import { SeguirTrabajoVista } from "@/componentes/SeguirTrabajo";
import { leerCarga, type Carga } from "@/componentes/useCarga";
import { textoFalloLimpieza } from "@/componentes/GSistema";
import { CabeceraVista, urlLogoCabecera } from "@/componentes/Cabecera";
import { ProveedorIdioma } from "@/componentes/Idioma";
import { IntroEntrada } from "@/componentes/Onboarding";

afterEach(() => {
  idiomaPrueba.actual = "es";
  vi.unstubAllGlobals();
});

describe("A3 · SeguirTrabajo no se queda en «En cola» si la lectura falla", () => {
  it("con un fallo enseña el aviso y Reintentar (antes se tragaba el error y la barra seguía en 0 %)", () => {
    const h = renderToStaticMarkup(createElement(SeguirTrabajoVista, { visto: null, fallo: "No se pudo hablar con la app.", alReintentar: () => undefined }));
    expect(h).toMatch(/role="alert"/);
    expect(h).toContain("No se pudo hablar con la app.");
    expect(h).toContain(traducir("es", "app.reintentar"));
    expect(h).not.toMatch(/role="progressbar"/);
  });

  it("sin fallo sigue enseñando el estado y la barra", () => {
    const h = renderToStaticMarkup(createElement(SeguirTrabajoVista, { visto: { id: "T", tipo: "x", estado: "en_curso", progreso: 0.5, resultado: null }, fallo: null, alReintentar: () => undefined }));
    expect(h).toContain(traducir("es", "trabajo.en_curso"));
    expect(h).toMatch(/aria-valuenow="50"/);
    expect(h).not.toMatch(/role="alert"/);
  });
});

describe("A3 · useCarga: gana la última lectura pedida", () => {
  function leerFalso() {
    const pendientes: ((r: Resultado<string>) => void)[] = [];
    const leer = <T,>() => new Promise<Resultado<T>>((ok) => pendientes.push(ok as (r: Resultado<string>) => void));
    return { leer, pendientes };
  }

  it("una respuesta vieja que llega tarde no pisa la nueva", async () => {
    const { leer, pendientes } = leerFalso();
    const turnos = { actual: 0 };
    const vistos: Carga<string>[] = [];
    const primera = leerCarga<string>("/api/x?v=0", turnos, (c) => vistos.push(c), leer);
    const segunda = leerCarga<string>("/api/x?v=1", turnos, (c) => vistos.push(c), leer);
    pendientes[1]({ datos: "nueva", estado: 200 });
    await segunda;
    pendientes[0]({ datos: "vieja", estado: 200 });
    await primera;
    expect(vistos.at(-1)).toEqual({ cargando: false, datos: "nueva" });
    expect(vistos.some((c) => !c.cargando && c.datos === "vieja")).toBe(false);
  });

  it("al desmontar (turno anulado) no se escribe nada", async () => {
    const { leer, pendientes } = leerFalso();
    const turnos = { actual: 0 };
    const vistos: Carga<string>[] = [];
    const p = leerCarga<string>("/api/x", turnos, (c) => vistos.push(c), leer);
    turnos.actual++;
    pendientes[0]({ error: { codigo: "error_red", mensaje: "" }, estado: 0 });
    await p;
    expect(vistos).toEqual([{ cargando: true }]);
  });

  it("401 es «sin sesión» y lo demás «red»", async () => {
    const turnos = { actual: 0 };
    const vistos: Carga<string>[] = [];
    await leerCarga<string>("/api/x", turnos, (c) => vistos.push(c), async () => ({ error: { codigo: "sin_sesion", mensaje: "" }, estado: 401 }));
    await leerCarga<string>("/api/x", turnos, (c) => vistos.push(c), async () => ({ error: { codigo: "error_red", mensaje: "" }, estado: 0 }));
    expect(vistos.filter((c) => !c.cargando)).toEqual([{ cargando: false, fallo: "sin_sesion" }, { cargando: false, fallo: "red" }]);
  });
});

describe("A3 · Limpiar lo publicado sin red no deja el mensaje vacío", () => {
  const t = (k: ClaveTexto, v?: Record<string, string | number>) => traducir("es", k, v);
  it("error_red → el texto común de la red (antes: «No se pudo limpiar: »)", () => {
    expect(textoFalloLimpieza({ codigo: "error_red", mensaje: "" }, t)).toBe(traducir("es", "g.lim_fallo", { mensaje: traducir("es", "app.error_red") }));
  });
  it("otro error → su mensaje", () => {
    expect(textoFalloLimpieza({ codigo: "token_caducado", mensaje: "La vista previa caducó." }, t)).toBe("No se pudo limpiar: La vista previa caducó.");
  });
});

describe("A3 · etiquetas accesibles en el idioma de la interfaz", () => {
  it("la navegación principal de la cabecera no dice «Principal» en inglés", () => {
    idiomaPrueba.actual = "en";
    vi.stubGlobal("localStorage", { getItem: () => null });
    // SelectorIdioma usa el contexto real: va dentro del proveedor.
    const h = renderToStaticMarkup(createElement(ProveedorIdioma, null, createElement(CabeceraVista, { ruta: "/logs", estado: { sesion: true, nombre: null, email: null, errores: 0 } })));
    expect(h).toContain(`aria-label="${traducir("en", "a3.nav_principal")}"`);
    expect(h).not.toContain('aria-label="Principal"');
  });

  it("la lista de pasos del onboarding no dice «Pasos» en inglés", () => {
    idiomaPrueba.actual = "en";
    // Los pasos solo salen en modo local (en central no hay cuenta local ni clave): la entrada espera a saber el modo.
    const h = renderToStaticMarkup(createElement(IntroEntrada, { paso: "cuenta", central: false }));
    expect(h).toContain(`aria-label="${traducir("en", "a3.pasos")}"`);
    expect(h).not.toContain('aria-label="Pasos"');
  });

  it("en español siguen diciendo lo mismo", () => {
    expect(traducir("es", "a3.nav_principal")).toBe("Principal");
    expect(traducir("es", "a3.pasos")).toBe("Pasos");
  });
});

describe("A3 · el logo de la cabecera solo se pide si la marca tiene logo", () => {
  function fetchFalso(publica: { status: number; cuerpo: unknown }) {
    const pedidas: string[] = [];
    vi.stubGlobal("localStorage", { getItem: () => null });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        pedidas.push(url);
        return new Response(JSON.stringify(publica.cuerpo), { status: publica.status });
      }),
    );
    return pedidas;
  }

  it("sin logo no hay petición a /api/marca/logo (antes: dos 404 en la consola en cada pantalla)", async () => {
    const pedidas = fetchFalso({ status: 200, cuerpo: { nombre: "Maestria", tiene_logo: false } });
    expect(await urlLogoCabecera()).toBeNull();
    expect(pedidas).toEqual(["/api/marca/publica"]);
  });

  it("con logo, la URL con un ?v= nuevo para no reutilizar el anterior", async () => {
    fetchFalso({ status: 200, cuerpo: { nombre: "Maestria", tiene_logo: true } });
    expect(await urlLogoCabecera()).toMatch(/^\/api\/marca\/logo\?v=\d+$/);
  });

  it("si /api/marca/publica falla, el de Maestria (null)", async () => {
    fetchFalso({ status: 500, cuerpo: { error: { codigo: "interno", mensaje: "x" } } });
    expect(await urlLogoCabecera()).toBeNull();
  });
});
