// F8 · Pantalla «Fijados YouTube» (maqueta v2, V.fijados) pintada en el servidor: frame, bloc de hasta 100 líneas,
// «Generar versiones», versiones con su estado y «Publicar» con el aviso de fijar a mano. Textos en es y en.
import { describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { traducir, type ClaveTexto } from "@/i18n/textos";
import { es as textosEs, en as textosEn } from "@/i18n/v2/f8";
import type { FijadoPublico } from "@/app/api/fijados/fijados";
import type { Resultado } from "@/lib/llamar";

vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(), usePathname: () => "/fijados", useRouter: () => ({ push: () => undefined, replace: () => undefined }) }));
vi.mock("@/componentes/Idioma", async (original) => {
  const real = await original<typeof import("@/componentes/Idioma")>();
  return { ...real, useIdioma: () => ({ idioma: "es", cambiar: () => undefined, t: (k: ClaveTexto, v?: Record<string, string | number>) => traducir("es", k, v) }) };
});

import { FijBloc, lineasDelBloc, problemaDelBloc, MAX_FRASES } from "@/componentes/FijBloc";
import { FijPantalla, publicarConVistaPrevia } from "@/componentes/FijPantalla";
import { FijVersiones, porEnviar } from "@/componentes/FijVersiones";
import PaginaFijados from "@/app/fijados/page";

const es = (k: ClaveTexto, v?: Record<string, string | number>) => traducir("es", k, v);
const pintar = (el: ReturnType<typeof createElement>) => renderToStaticMarkup(el);
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const fijado = (n: number, extra: Partial<FijadoPublico> = {}): FijadoPublico => ({
  id: `01FIJ${n}`,
  trabajo_id: "01TANDA",
  n,
  frase: `Frase ${n}`,
  url: `/api/fijados/01FIJ${n}/imagen`,
  estado: "generado",
  cuenta_social_id: null,
  zernio_post_id: null,
  publicada_en: null,
  error: null,
  creado_en: "2026-12-15T10:00:00Z",
  ...extra,
});

describe("bloc de frases", () => {
  it("una frase por línea, sin las vacías ni los espacios de sobra", () => {
    expect(lineasDelBloc("  Uno \n\n\tDos  dos\r\n \nTres")).toEqual(["Uno", "Dos dos", "Tres"]);
  });

  it("acepta hasta 100 líneas y avisa con 101", () => {
    const cien = Array.from({ length: MAX_FRASES }, (_, i) => `F${i}`);
    expect(problemaDelBloc(cien)).toBeNull();
    const p = problemaDelBloc([...cien, "otra"]);
    expect(p?.codigo).toBe("demasiadas_frases");
    expect(es(p!.clave, p!.valores)).toContain("100");
    expect(problemaDelBloc([])?.codigo).toBe("sin_frases");
    expect(problemaDelBloc(["x".repeat(151)])?.codigo).toBe("frase_larga");
  });

  it("el cuadro cuenta las frases y, con 101, enseña el aviso", () => {
    const t = es;
    expect(pintar(createElement(FijBloc, { texto: "Uno\nDos", cambiar: () => undefined, t }))).toContain(esc(es("v2.f8.cuenta", { n: 2, max: 100 })));
    const ciento_una = Array.from({ length: 101 }, (_, i) => `F${i}`).join("\n");
    expect(pintar(createElement(FijBloc, { texto: ciento_una, cambiar: () => undefined, t }))).toContain(esc(es("v2.f8.error.demasiadas", { n: 101, max: 100, sobran: 1 })));
  });
});

describe("pantalla", () => {
  it("la página pinta la pantalla de fijados (ya no la reserva «en preparación»)", () => {
    const html = pintar(createElement(PaginaFijados));
    expect(html).toContain(`<h1 id="titulo-pantalla" class="sr-only">${esc(es("v2.nav.fijados"))}</h1>`);
    expect(html).not.toContain(esc(es("pantalla.en_construccion")));
  });

  it("como la maqueta: frame (subir foto o elegir de un vídeo), bloc, canal y «Generar versiones»", () => {
    const html = pintar(createElement(FijPantalla));
    for (const k of ["v2.f8.titulo", "v2.f8.frame", "v2.f8.subir_foto", "v2.f8.elegir_video", "v2.f8.bloc", "v2.f8.canal", "v2.f8.generar", "v2.f8.versiones"] as ClaveTexto[]) {
      expect(html, k).toContain(esc(es(k)));
    }
    expect(html).toContain('accept="image/jpeg,image/png,image/webp"');
    expect(html).toContain(esc(es("v2.f8.vacio")));
  });

  it("visualizaciones y días: dos campos opcionales y vacíos, con «déjalo vacío si no quieres que salga» (es y en)", () => {
    const html = pintar(createElement(FijPantalla));
    for (const k of ["v2.f8.visualizaciones", "v2.f8.dias", "v2.f8.cifra_ayuda"] as ClaveTexto[]) expect(html, k).toContain(esc(es(k)));
    expect(es("v2.f8.cifra_ayuda")).toMatch(/déjalo vacío si no quieres que salga/i);
    expect(html).toMatch(/<input id="fij-visualizaciones"[^>]*value=""/);
    expect(html).toMatch(/<input id="fij-dias"[^>]*min="1"[^>]*max="365"[^>]*value=""/);
    for (const k of ["v2.f8.visualizaciones", "v2.f8.dias", "v2.f8.cifra_ayuda"]) {
      expect(textosEn[k as keyof typeof textosEn], k).toBeTruthy();
      expect(textosEn[k as keyof typeof textosEn]).not.toBe(textosEs[k as keyof typeof textosEs]);
    }
  });
});

describe("versiones", () => {
  const base = { cuentas: [{ id: "01C", usuario: "hugo_ig" }], cuenta: "01C", elegirCuenta: () => undefined, alPublicar: () => undefined, ocupado: false, aviso: null, t: es };

  it("una imagen por fijado con su frase de texto alternativo y su estado", () => {
    const html = pintar(createElement(FijVersiones, { ...base, fijados: [fijado(1), fijado(2, { estado: "publicada", zernio_post_id: "zp" }), fijado(3, { estado: "fallida", error: "mal" })] }));
    expect(html).toContain('src="/api/fijados/01FIJ1/imagen"');
    expect(html).toContain('alt="Frase 2"');
    expect(html).toContain(esc(es("v2.f8.estado.publicada")));
    expect(html).toContain(esc(es("v2.f8.estado.fallida")));
    expect(html).toContain("@hugo_ig");
    expect(html).toContain(esc(es("v2.f8.publicar")));
  });

  // P4-3 / U6-1 (auditoría 17-dic): estado propio para lo que está en Zernio y lo dudoso; solo se reenvía lo que toca.
  it("«En Zernio» y «Sin confirmar» tienen su chip y su ayuda; lo que está en Zernio no cuenta para «Publicar»", () => {
    const html = pintar(createElement(FijVersiones, { ...base, fijados: [fijado(1, { estado: "en_zernio", zernio_post_id: "zp" }), fijado(2, { estado: "dudoso" })] }));
    expect(html).toContain(esc(es("v2.f8.estado.en_zernio")));
    expect(html).toContain(esc(es("v2.f8.estado.dudoso")));
    expect(html).toContain(esc(es("v2.f8.ayuda.en_zernio")));
    expect(porEnviar({ estado: "en_zernio" })).toBe(false);
    expect(porEnviar({ estado: "publicada" })).toBe(false);
    for (const e of ["generado", "fallida", "dudoso"] as const) expect(porEnviar({ estado: e }), e).toBe(true);
    const soloEnZernio = pintar(createElement(FijVersiones, { ...base, fijados: [fijado(1, { estado: "en_zernio", zernio_post_id: "zp" })] }));
    expect(soloEnZernio).toContain(esc(es("v2.f8.nada_que_publicar")));
  });

  it("tras publicar enseña cómo fijarlo a mano", () => {
    const html = pintar(createElement(FijVersiones, { ...base, fijados: [fijado(1, { estado: "publicada" })], aviso: "fijar_a_mano" }));
    expect(html).toContain(esc(es("v2.f8.aviso_fijar")));
  });

  it("sin cuentas, no deja publicar y dice dónde conectarlas", () => {
    const html = pintar(createElement(FijVersiones, { ...base, cuentas: [], cuenta: "", fijados: [fijado(1)] }));
    expect(html).toContain(esc(es("v2.f8.sin_cuentas")));
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>[^<]*<svg|<button[^>]*disabled=""/);
  });
});

describe("publicar (M4)", () => {
  it("pide la vista previa y publica con su token; si la vista previa falla, no publica", async () => {
    const llamadas: { ruta: string; cuerpo: unknown }[] = [];
    const llamar = async <T,>(ruta: string, o: { metodo?: string; cuerpo?: unknown } = {}): Promise<Resultado<T>> => {
      llamadas.push({ ruta, cuerpo: o.cuerpo });
      const datos = ruta.endsWith("/vista-previa") ? { token_confirmacion: "conf_x" } : { fijados: [] };
      return { datos: datos as T, estado: 200 };
    };
    const r = await publicarConVistaPrevia(llamar, ["a", "b"], "c1");
    expect(r.error).toBeUndefined();
    expect(llamadas).toEqual([
      { ruta: "/api/fijados/publicar/vista-previa", cuerpo: { ids: ["a", "b"], cuenta_social_id: "c1" } },
      { ruta: "/api/fijados/publicar", cuerpo: { confirmar: true, token_confirmacion: "conf_x" } },
    ]);
    llamadas.length = 0;
    const mal = async <T,>(ruta: string): Promise<Resultado<T>> => {
      llamadas.push({ ruta, cuerpo: null });
      return { error: { codigo: "cuenta_inactiva", mensaje: "no" }, estado: 400 };
    };
    expect((await publicarConVistaPrevia(mal, ["a"], "c1")).error?.codigo).toBe("cuenta_inactiva");
    expect(llamadas).toHaveLength(1);
  });
});

describe("textos", () => {
  it("todas las claves de f8 están en los dos idiomas y no están vacías", () => {
    expect(Object.keys(textosEn).sort()).toEqual(Object.keys(textosEs).sort());
    for (const [k, v] of [...Object.entries(textosEs), ...Object.entries(textosEn)]) {
      expect(k.startsWith("v2.f8."), k).toBe(true);
      expect(v.trim(), k).not.toBe("");
    }
  });
});
