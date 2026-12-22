// C5 · Pantalla «Carruseles» pintada en el servidor: lista, nuevo carrusel, detalle por fase, caja del gasto y kit de marca.
import { describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { traducir, type ClaveTexto } from "@/i18n/textos";
import type { CarruselPublico } from "@/contratos/tipos";

vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(), usePathname: () => "/carruseles", useRouter: () => ({ push: () => undefined, replace: () => undefined }) }));
vi.mock("@/componentes/Idioma", async (original) => {
  const real = await original<typeof import("@/componentes/Idioma")>();
  return { ...real, useIdioma: () => ({ idioma: "es", cambiar: () => undefined, t: (k: ClaveTexto, v?: Record<string, string | number>) => traducir("es", k, v) }) };
});

import { ListaCarruseles, KCarruseles } from "@/componentes/KCarruseles";
import { ElegirImagenes, KNuevoCarrusel } from "@/componentes/KNuevoCarrusel";
import { DetalleCarrusel } from "@/componentes/KCarrusel";
import { CajaGasto } from "@/componentes/KConfirmarGasto";
import { FormularioMarca } from "@/componentes/KMarcaCarrusel";
import { KDescripcionCarrusel } from "@/componentes/KDescripcionCarrusel";
import { Corregir } from "@/componentes/KSlidesCarrusel";

const es = (k: ClaveTexto, v?: Record<string, string | number>) => traducir("es", k, v);
const pintar = (el: ReturnType<typeof createElement>) => renderToStaticMarkup(el);
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const BASE: CarruselPublico = {
  id: "01CAR",
  titulo: "Errores con la IA",
  origen: "instagram",
  enlace_origen: "https://www.instagram.com/p/ABC/",
  slides: 2,
  cta: "GUÍA",
  fondo: "oscuro",
  fase: "ficha",
  ficha: { cabecera: { carrusel: "c_01car", slides: "2", cta: "GUÍA", fondo: "oscuro" }, slides: [{ titular: "El 90 % usa mal la IA", personaje: "si" }, { titular: "Comenta GUÍA" }] },
  avisos_ficha: [],
  imagenes: [],
  para_elegir: [],
  originales: [{ n: 1, url: "/api/carruseles/01CAR/original/1" }],
  descripcion: null,
  variaciones: [],
  trabajo: null,
  creado_en: "2026-12-14T10:00:00Z",
  actualizado_en: "2026-12-14T10:00:00Z",
};
const IMGS = [
  { n: 1, url: "/api/carruseles/01CAR/slides/1", version: 2 },
  { n: 2, url: "/api/carruseles/01CAR/slides/2", version: 1 },
];
const detalle = (c: CarruselPublico) => pintar(createElement(DetalleCarrusel, { carrusel: c, poner: () => undefined, recargar: async () => undefined }));

describe("lista", () => {
  it("la pantalla tiene su título para lectores, el subtítulo, «Nuevo carrusel», el kit de marca y la lista cargando", () => {
    const html = pintar(createElement(KCarruseles));
    expect(html).toContain(`<h1 id="titulo-pantalla" class="sr-only">${es("car.titulo")}</h1>`);
    expect(html).toContain(esc(es("car.sub")));
    expect(html).toContain(es("car.nuevo"));
    expect(html).toContain(es("car.marca.titulo"));
    expect(html).toContain('id="marca-carrusel"');
    expect(html).toContain(es("app.cargando"));
  });

  it("cada carrusel: enlace a su detalle, miniatura del slide 1, título, fase y fecha", () => {
    const html = pintar(createElement(ListaCarruseles, { carruseles: [{ ...BASE, fase: "revision", imagenes: IMGS }] }));
    expect(html).toContain('href="/carruseles/01CAR"');
    expect(html).toContain('src="/api/carruseles/01CAR/slides/1?v=2"');
    expect(html).toContain("Errores con la IA");
    expect(html).toContain(es("car.fase.revision"));
    expect(html).toContain(es("car.slides_n", { n: 2 }));
    expect(html).toMatch(/Creado el .*2026/);
  });

  it("sin imágenes enseña el original; sin nada, el aviso; vacía, el texto de vacío", () => {
    expect(pintar(createElement(ListaCarruseles, { carruseles: [BASE] }))).toContain('src="/api/carruseles/01CAR/original/1"');
    expect(pintar(createElement(ListaCarruseles, { carruseles: [{ ...BASE, originales: [] }] }))).toContain(es("car.sin_miniatura"));
    expect(pintar(createElement(ListaCarruseles, { carruseles: [] }))).toContain(esc(es("car.vacio")));
  });
  it("vacía: botón «Nuevo carrusel» que lleva al flujo de la izquierda", () => {
    const html = pintar(createElement(ListaCarruseles, { carruseles: [] }));
    expect(html).toMatch(/<a[^>]*href="#car-nuevo"[^>]*data-car-vacio-nuevo[^>]*>.*Nuevo carrusel/);
    expect(pintar(createElement(KNuevoCarrusel))).toContain('id="car-nuevo"');
  });
});

describe("nuevo carrusel", () => {
  it("dos pestañas accesibles y, por defecto, el enlace de Instagram con «Ver lo que gasta» apagado", () => {
    const html = pintar(createElement(KNuevoCarrusel));
    expect(html).toContain('role="tablist"');
    expect(html).toMatch(/role="tab"[^>]*aria-selected="true"[^>]*>.*Copiar de Instagram/);
    expect(html).toContain(es("car.nuevo_guion"));
    expect(html).toContain(es("car.enlace"));
    expect(html).toMatch(/<button[^>]*data-car-ver-coste[^>]*disabled/);
  });
  it("B3: en «Mi guion» se elige Codex (de pago) o mi plantilla (gratis), con la plantilla marcada", () => {
    const html = pintar(createElement(ElegirImagenes, { valor: "plantilla", alCambiar: () => undefined }));
    expect(html).toContain(esc(es("v2.b3.codex")));
    expect(html).toContain(esc(es("v2.b3.plantilla")));
    expect(html).toMatch(/<input[^>]*checked=""[^>]*value="plantilla"/);
    expect(html).toContain(esc(es("v2.b3.plantilla_ayuda")));
  });
  it("dice cuántas láminas caben y que todas llevan el mismo estilo", () => {
    expect(pintar(createElement(KNuevoCarrusel))).toContain(esc(es("car.reglas_laminas")));
  });
});

describe("caja del gasto", () => {
  it("lo que pasará, cada gasto, el cupo y los botones", () => {
    const html = pintar(
      createElement(CajaGasto, {
        previa: { que_pasara: "Codex dibujará 5 slides.", gasto: { creditos_scrapecreators: 0, imagenes_codex: 5, llamadas_claude: 0, cupo: { gastadas_24h: 10, tope: 60 } }, token_confirmacion: "tk" },
        enviando: false,
        alConfirmar: () => undefined,
        alCancelar: () => undefined,
      }),
    );
    expect(html).toContain('role="dialog"');
    expect(html).toContain("Codex dibujará 5 slides.");
    expect(html).toContain(es("car.gasto.codex", { n: 5 }));
    expect(html).toContain(es("car.gasto.cupo", { n: 10, tope: 60, quedan: 50 }));
    expect(html).toContain(es("car.confirmar"));
    expect(html).toContain(es("car.cancelar"));
  });

  it("si se llega al tope mensual de ScrapeCreators, pide marcar la casilla y «Confirmar» empieza apagado", () => {
    const html = pintar(
      createElement(CajaGasto, {
        previa: { que_pasara: "Se bajará el carrusel.", gasto: { creditos_scrapecreators: 1, imagenes_codex: 0, llamadas_claude: 1 }, token_confirmacion: "tk", requiere_confirmacion_extra: true },
        enviando: false,
        alConfirmar: () => undefined,
        alCancelar: () => undefined,
      }),
    );
    expect(html).toContain('type="checkbox"');
    expect(html).toContain(esc(es("b.comp.confirmar_tope_marca")));
    expect(html).toMatch(/<button[^>]*data-car-confirmar[^>]*disabled/);
  });
});

describe("detalle por fase", () => {
  it("ficha: casillas editables, original al lado, «Generar con Codex», sin cierre ni publicar", () => {
    const html = detalle(BASE);
    expect(html).toContain('value="El 90 % usa mal la IA"');
    expect(html).toContain(es("car.cas.titular"));
    expect(html).toContain(es("car.cab.cta"));
    expect(html).toContain(`aria-label="${es("car.original_n", { n: 1 })}"`);
    expect(html).toContain(es("car.generar"));
    expect(html).toContain(es("car.ver_original"));
    expect(html).not.toContain("data-car-cierre");
    expect(html).not.toContain("/publicar?carrusel=");
    expect(html).toContain(es("car.slides_vacio"));
  });

  it("ficha: la regla de láminas a la vista y «Añadir» apagado con 20", () => {
    expect(detalle(BASE)).toContain(esc(es("car.reglas_laminas")));
    const veinte = { ...BASE, slides: 20, ficha: { cabecera: {}, slides: Array.from({ length: 20 }, () => ({ titular: "x" })) } };
    expect(detalle(veinte)).toMatch(/<button[^>]*disabled[^>]*>(?:(?!<\/button>).)*Añadir un slide/);
    expect(detalle(BASE)).not.toMatch(/<button[^>]*disabled[^>]*>(?:(?!<\/button>).)*Añadir un slide/);
  });

  it("corregir: sin lámina original, «Rediseñar» apagado y explicado", () => {
    const sin = pintar(createElement(Corregir, { carrusel: { ...BASE, origen: "guion", originales: [] }, n: 1, alCerrar: () => undefined, alTrabajo: () => undefined, alError: () => undefined }));
    expect(sin).toMatch(/<input type="checkbox"[^>]*disabled/);
    expect(sin).toContain(esc(es("car.rediseno_sin_guion")));
    const otra = pintar(createElement(Corregir, { carrusel: BASE, n: 2, alCerrar: () => undefined, alTrabajo: () => undefined, alError: () => undefined }));
    expect(otra).toContain(esc(es("car.rediseno_sin_original")));
    const con = pintar(createElement(Corregir, { carrusel: BASE, n: 1, alCerrar: () => undefined, alTrabajo: () => undefined, alError: () => undefined }));
    expect(con).not.toMatch(/<input type="checkbox"[^>]*disabled/);
    expect(con).not.toContain(esc(es("car.rediseno_sin_original")));
  });

  it("avisos de la comprobación a la vista", () => {
    const html = detalle({ ...BASE, avisos_ficha: ["El slide 2 no tiene titular"] });
    expect(html).toContain(esc(es("car.avisos")));
    expect(html).toContain("El slide 2 no tiene titular");
  });

  it("revisión: rejilla con «Corregir», descripción, «Cerrar el carrusel» y «Volver a generar»", () => {
    const html = detalle({ ...BASE, fase: "revision", imagenes: IMGS });
    expect(html).toContain('src="/api/carruseles/01CAR/slides/2?v=1"');
    expect(html).toMatch(/data-car-corregir="1"/);
    expect(html).toContain(es("car.regenerar"));
    expect(html).toContain(es("car.escribir_descripcion"));
    expect(html).toContain(es("car.cerrar"));
    expect(html).not.toContain("data-car-zip");
  });

  it("elegir: las imágenes por elegir como botones con aria-pressed y «Usar estas» apagado", () => {
    const html = detalle({ ...BASE, fase: "elegir", para_elegir: [{ k: 1, url: "/api/carruseles/01CAR/revisar/1" }, { k: 2, url: "/api/carruseles/01CAR/revisar/2" }, { k: 3, url: "/api/carruseles/01CAR/revisar/3" }] });
    expect(html).toContain(es("car.elegir_titulo"));
    expect(html).toMatch(/aria-pressed="false"[^>]*aria-label="Imagen 3"/);
    expect(html).toMatch(/<button[^>]*data-car-usar[^>]*disabled/);
    expect(html).not.toContain("data-car-generar");
  });

  it("cerrado: ficha solo de lectura, ZIP y «Publicar» que lleva a Publicar con el carrusel", () => {
    const html = detalle({ ...BASE, fase: "cerrado", imagenes: IMGS, descripcion: "Mira esto #ia", variaciones: ["Var 1", "Var 2"] });
    expect(html).toContain(es("car.ficha_solo_lectura"));
    expect(html).toContain('href="/api/carruseles/01CAR/zip"');
    expect(html).toContain('href="/publicar?carrusel=01CAR"');
    expect(html).toContain("Mira esto #ia");
    expect(html).toContain(es("car.variacion_n", { n: 2 }));
    expect(html).not.toContain("data-car-generar");
    expect(html).not.toContain("data-car-cerrar");
  });

  it("de Instagram sin ficha (falló la ficha): «Rehacer la ficha» sin volver a bajar, y no «Generar»", () => {
    const html = detalle({ ...BASE, fase: "fallido", ficha: { cabecera: {}, slides: [] }, slides: 0 });
    expect(html).toContain("data-car-rehacer-ficha");
    expect(html).toContain(es("car.rehacer_ficha"));
    expect(html).toContain(esc(es("car.rehacer_ficha_ayuda")));
    expect(html).not.toContain("data-car-generar");
  });

  it("un trabajo en marcha se sigue y apaga lo que lanzaría otro", () => {
    const html = detalle({ ...BASE, fase: "generando", trabajo: { id: "T1", estado: "en_curso", paso: null, error: null } });
    expect(html).toContain('data-car-trabajo="T1"');
    expect(html).toContain(es("car.trabajo_en_marcha"));
    expect(html).not.toContain("data-car-generar");
  });

  it("el error del último trabajo, en el idioma de la interfaz (por su código)", () => {
    const html = detalle({ ...BASE, fase: "fallido", trabajo: { id: "T1", estado: "fallido", paso: null, error: { codigo: "codex_limite", mensaje: "usage limit" } } });
    expect(html).toContain(esc(es("car.trabajo_fallo", { error: es("car.err.codex_limite") })));
    expect(html).not.toContain("usage limit");
  });
});

describe("descripción", () => {
  it("cada texto con su «Copiar» accesible", () => {
    const html = pintar(createElement(KDescripcionCarrusel, { carrusel: { ...BASE, fase: "cerrado", descripcion: "Hola", variaciones: ["A"] }, activo: true, alTrabajo: () => undefined, alError: () => undefined }));
    expect(html).toContain(`aria-label="${es("car.copiar_que", { que: es("car.descripcion") })}"`);
    expect(html).toContain(`aria-label="${es("car.copiar_que", { que: es("car.variacion_n", { n: 1 }) })}"`);
    expect(html).toContain(es("car.reescribir_descripcion"));
  });
});

describe("kit de marca", () => {
  const MARCA = { handle: "@maria", azul: "#1F7AF5", angulo: "IA", ropa: "", tope_imagenes_dia: 60, fotos: [{ nombre: "f1.jpg", url: "/api/carruseles/marca/fotos/f1.jpg" }], estilos: [] };
  it("incompleto: dice qué falta; fotos con «Quitar» y hueco para subir", () => {
    const html = pintar(createElement(FormularioMarca, { estado: { marca: MARCA, completa: false, falta: ["angulo"] }, alCambiar: () => undefined }));
    expect(html).toContain(es("car.marca.falta", { falta: es("car.marca.falta_angulo") }));
    for (const k of ["car.marca.identidad", "car.marca.personaje", "car.marca.estilos", "car.marca.estilos_ayuda"] as const) expect(html).toContain(esc(es(k)));
    // Tres tarjetas en orden: Identidad (@, color, tope), Personaje (fotos, ángulo, ropa) y Referencias.
    const i = (x: string) => html.indexOf(x);
    expect(i(es("car.marca.identidad"))).toBeLessThan(i('id="car-m-handle"'));
    expect(i('id="car-m-tope"')).toBeLessThan(i(es("car.marca.personaje")));
    expect(i(es("car.marca.personaje"))).toBeLessThan(i('data-car-fotos="foto"'));
    expect(i('data-car-fotos="foto"')).toBeLessThan(i('id="car-m-angulo"'));
    expect(i('id="car-m-ropa"')).toBeLessThan(i('data-car-fotos="estilo"'));
    expect(html).toContain('value="@maria"');
    expect(html).toContain('src="/api/carruseles/marca/fotos/f1.jpg"');
    expect(html).toContain(`aria-label="${es("car.marca.quitar", { nombre: "f1.jpg" })}"`);
    expect(html).toContain('accept="image/jpeg,image/png,image/webp"');
    expect(html).toContain(">1/2<");
    expect(html).toContain(">0/3<");
  });
  it("completo: lo dice; «Guardar el kit» apagado sin cambios", () => {
    const html = pintar(createElement(FormularioMarca, { estado: { marca: MARCA, completa: true, falta: [] }, alCambiar: () => undefined }));
    expect(html).toContain(es("car.marca.completa"));
    expect(html).toMatch(/<button[^>]*data-car-marca-guardar[^>]*disabled/);
  });
});
