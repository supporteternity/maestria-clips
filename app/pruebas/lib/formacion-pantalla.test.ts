// F9 · pantalla Formación y onboarding de la v2 (agente A12): V.formacion y onboarding() de la maqueta v2.
import { describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { traducir, type ClaveTexto } from "@/i18n/textos";

vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(), usePathname: () => "/formacion", useRouter: () => ({ push: () => undefined, replace: () => undefined }) }));
vi.mock("@/componentes/Idioma", async (original) => {
  const real = await original<typeof import("@/componentes/Idioma")>();
  return { ...real, useIdioma: () => ({ idioma: "es", cambiar: () => undefined, t: (k: ClaveTexto, v?: Record<string, string | number>) => traducir("es", k, v) }) };
});

import { FormacionCuerpo, cuerpoLeccion, lineas, Formacion } from "@/componentes/Formacion";
import { OnboardingV2Cuerpo, siguientePaso, alternarPaso } from "@/componentes/OnboardingV2";
import PaginaFormacion from "@/app/formacion/page";
import { es, en } from "@/i18n/v2/f9";
import type { DatosFormacion } from "@/app/api/central/formacion/datos";

const datos: DatosFormacion = {
  cliente: { id: "01JCJ0HN000000000000000000", nombre: "Hugo · Digital Guidance" },
  rol: "clipper",
  puede_crear: false,
  lecciones: [
    {
      id: "L1", cliente_id: null, titulo: "Crear multicuentas sin que te bloqueen", duracion: "12 min",
      video_url: "https://iframe.mediadelivery.net/play/1/abc", video_embebido: "https://iframe.mediadelivery.net/embed/1/abc",
      resumen: "Un clipper puede llevar hasta 5 cuentas.", pasos: ["Email nuevo", "Crear cuenta"], mapa: ["Email nuevo", "Crear cuenta", "Conectar en Zernio"], orden: 1, vista: true,
    },
    { id: "L2", cliente_id: "01JCJ0HN000000000000000000", titulo: "Trial Reels: elegir ganadores", duracion: "8 min", video_url: null, video_embebido: null, resumen: "", pasos: [], mapa: [], orden: 2, vista: false },
  ],
};

const pintar = (el: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(el);

describe("textos f9", () => {
  it("las mismas claves en español e inglés, todas v2.f9.*", () => {
    expect(Object.keys(en).sort()).toEqual(Object.keys(es).sort());
    expect(Object.keys(es).every((k) => k.startsWith("v2.f9."))).toBe(true);
  });
});

describe("FormacionCuerpo", () => {
  it("lista las lecciones con su duración y abre la elegida con el vídeo de Bunny embebido", () => {
    const html = pintar(createElement(FormacionCuerpo, { datos, elegida: "L1", pestana: "resumen", alElegir: () => {}, alPestana: () => {}, alMarcar: () => {}, alNueva: () => {}, marcando: false }));
    expect(html).toContain("Crear multicuentas sin que te bloqueen");
    expect(html).toContain("12 min");
    expect(html).toContain("Trial Reels: elegir ganadores");
    expect(html).toContain('src="https://iframe.mediadelivery.net/embed/1/abc"');
    expect(html).toContain("Un clipper puede llevar hasta 5 cuentas.");
    expect(html).not.toContain("Conectar en Zernio");
    expect(html).toContain("Ya la has visto");
    expect(html).toContain("1 de 2 vistas");
    expect(html).not.toContain("Nueva lección");
  });

  it("la pestaña Mapa enseña las paradas en orden", () => {
    const html = pintar(createElement(FormacionCuerpo, { datos, elegida: "L1", pestana: "mapa", alElegir: () => {}, alPestana: () => {}, alMarcar: () => {}, alNueva: () => {}, marcando: false }));
    expect(html.indexOf("Email nuevo")).toBeLessThan(html.indexOf("Conectar en Zernio"));
    expect(html).not.toContain("Un clipper puede llevar");
  });

  it("sin vídeo, el hueco de la maqueta; sin vista, el botón «Marcar como vista»; con permiso, «Nueva lección»", () => {
    const html = pintar(createElement(FormacionCuerpo, { datos: { ...datos, puede_crear: true }, elegida: "L2", pestana: "pasos", alElegir: () => {}, alPestana: () => {}, alMarcar: () => {}, alNueva: () => {}, marcando: false }));
    expect(html).toContain("Vídeo de Bunny · enlace pendiente");
    expect(html).not.toContain("<iframe");
    expect(html).toContain("Marcar como vista");
    expect(html).toContain("Esta lección aún no tiene paso a paso.");
    expect(html).toContain("Nueva lección");
  });

  it("sin lecciones, lo dice (y a quien puede crear, cómo empezar)", () => {
    const vacio = { ...datos, lecciones: [] };
    expect(pintar(createElement(FormacionCuerpo, { datos: vacio, elegida: null, pestana: "resumen", alElegir: () => {}, alPestana: () => {}, alMarcar: () => {}, alNueva: () => {}, marcando: false }))).toContain("Aún no hay lecciones.");
    expect(pintar(createElement(FormacionCuerpo, { datos: { ...vacio, puede_crear: true }, elegida: null, pestana: "resumen", alElegir: () => {}, alPestana: () => {}, alMarcar: () => {}, alNueva: () => {}, marcando: false }))).toContain("Crea la primera");
  });

  it("un enlace de Bunny que no se puede embeber sale como enlace, nunca como iframe", () => {
    const l = { ...datos.lecciones[1], video_url: "https://zona.b-cdn.net/clase.mp4" };
    const html = pintar(createElement(FormacionCuerpo, { datos: { ...datos, lecciones: [l] }, elegida: "L2", pestana: "resumen", alElegir: () => {}, alPestana: () => {}, alMarcar: () => {}, alNueva: () => {}, marcando: false }));
    expect(html).toContain('href="https://zona.b-cdn.net/clase.mp4"');
    expect(html).not.toContain("<iframe");
  });
});

describe("Nueva lección: lo que se manda", () => {
  it("lineas quita las vacías y los espacios", () => {
    expect(lineas(" a \n\n b\n  ")).toEqual(["a", "b"]);
  });

  it("cuerpoLeccion junta el formulario", () => {
    expect(cuerpoLeccion({ titulo: " T ", duracion: "9 min", video_url: " https://iframe.mediadelivery.net/embed/1/2 ", resumen: "R", pasos: "uno\ndos", mapa: "a\nb", para_todos: true })).toEqual({
      titulo: "T", duracion: "9 min", video_url: "https://iframe.mediadelivery.net/embed/1/2", resumen: "R", pasos: ["uno", "dos"], mapa: ["a", "b"], para_todos: true,
    });
  });
});

describe("Onboarding v2", () => {
  it("el siguiente paso es el primero sin hacer; con todo hecho, ninguno", () => {
    expect(siguientePaso([])).toBe("ffmpeg");
    expect(siguientePaso(["ffmpeg", "claude"])).toBe("codex");
    expect(siguientePaso(["ffmpeg", "codex"])).toBe("claude");
    expect(siguientePaso(["ffmpeg", "claude", "codex", "zernio", "drive", "cuentas"])).toBeNull();
  });

  it("alternarPaso marca y desmarca, en el orden de los pasos", () => {
    expect(alternarPaso(["codex"], "ffmpeg")).toEqual(["ffmpeg", "codex"]);
    expect(alternarPaso(["ffmpeg", "codex"], "ffmpeg")).toEqual(["codex"]);
  });

  it("6 pasos como la maqueta, con pestañas Mac y Windows y el prompt del paso que va", () => {
    const html = pintar(createElement(OnboardingV2Cuerpo, { progreso: { plataforma: "mac", hechos: ["ffmpeg", "claude"], pospuesto: false }, abierto: "codex", alPlataforma: () => {}, alAbrir: () => {}, alAlternar: () => {}, guardando: false }));
    for (const k of ["ffmpeg", "claude", "codex", "zernio", "drive", "cuentas"]) expect(html).toContain(traducir("es", `v2.f9.onb_paso_${k}` as ClaveTexto));
    expect(html).toContain('aria-selected="true"');
    expect(html).toContain("Instala Codex en mi Mac");
    expect(html).toContain("paso hecho");
    expect(html).toContain("paso va");
    expect(html).not.toContain("sin probar en un PC real");
  });

  it("en Windows, los textos dicen «sin probar en un PC real»", () => {
    const html = pintar(createElement(OnboardingV2Cuerpo, { progreso: { plataforma: "windows", hechos: [], pospuesto: false }, abierto: "ffmpeg", alPlataforma: () => {}, alAbrir: () => {}, alAlternar: () => {}, guardando: false }));
    expect(html).toContain("sin probar en un PC real");
    expect(html).toContain("winget");
  });
});

describe("página", () => {
  it("/formacion pinta la pantalla Formación (no la reserva)", () => {
    const html = pintar(createElement(PaginaFormacion));
    expect(html).not.toContain(traducir("es", "pantalla.en_construccion"));
    expect(html).toContain("Formación");
    expect(Formacion).toBeTypeOf("function");
  });
});
