// R2 · Revisión: los dos enlaces del envío (V2-FR-030) y la lista de encargos con su estado (V2-FR-052).
// Se pintan con datos fijos (renderToStaticMarkup): lo que se ve y los enlaces que llevan.
import { describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { traducir, type ClaveTexto } from "@/i18n/textos";

vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(), usePathname: () => "/", useRouter: () => ({ push: () => undefined, replace: () => undefined }) }));
vi.mock("@/componentes/Idioma", async (original) => {
  const real = await original<typeof import("@/componentes/Idioma")>();
  return { ...real, useIdioma: () => ({ idioma: "es", cambiar: () => undefined, t: (k: ClaveTexto, v?: Record<string, string | number>) => traducir("es", k, v) }) };
});

import { TarjetaEnvio, ListaEncargos } from "@/componentes/RevCola";
import type { EnvioVisto } from "@/lib/central/revision";
import type { EncargoVisto } from "@/lib/central/encargos-lista";
import { es } from "@/i18n/v2/f4a";

const ENVIO: EnvioVisto = {
  id: "E1",
  cliente_id: "C1",
  clipper: { id: "P1", nombre: "Mateo R.", en_prueba: true },
  cuenta: { id: "K1", red: "instagram", usuario: "hugo.ai.clips2" },
  version_ids: ["v1"],
  enlace_drive: "https://drive.google.com/drive/folders/envio-1",
  carpeta_perfil: "https://drive.google.com/drive/folders/mateo",
  tipo: "trial",
  estado: "pendiente",
  comentario: null,
  creado_en: "2026-12-15T10:00:00Z",
};
const nada = () => undefined;
const tarjeta = (e: EnvioVisto) => renderToStaticMarkup(createElement(TarjetaEnvio, { envio: e, ahora: Date.parse("2026-12-15T10:08:00Z"), ocupado: false, alHacer: nada }));
const enlaces = (html: string) => [...html.matchAll(/<a[^>]*href="([^"]+)"/g)].map((m) => m[1]);

describe("TarjetaEnvio: los dos enlaces (V2-FR-030)", () => {
  it("«Ver en Drive» lleva al envío y «Carpeta del perfil», a la carpeta del clipper, los dos en otra pestaña", () => {
    const html = tarjeta(ENVIO);
    expect(enlaces(html)).toEqual(["https://drive.google.com/drive/folders/envio-1", "https://drive.google.com/drive/folders/mateo"]);
    expect(html).toMatch(/href="https:\/\/drive\.google\.com\/drive\/folders\/mateo"[^>]*target="_blank"[^>]*>.*Carpeta del perfil/);
  });

  it("si el envío usó la carpeta del perfil (el mismo enlace), solo un botón", () => {
    expect(enlaces(tarjeta({ ...ENVIO, enlace_drive: ENVIO.carpeta_perfil! }))).toEqual([ENVIO.carpeta_perfil]);
  });

  it("sin carpeta en el perfil (o sin dato), solo el del envío; una carpeta que no es http no se pinta", () => {
    expect(enlaces(tarjeta({ ...ENVIO, carpeta_perfil: null }))).toEqual([ENVIO.enlace_drive]);
    const { carpeta_perfil: _quitada, ...sin } = ENVIO;
    expect(enlaces(tarjeta(sin))).toEqual([ENVIO.enlace_drive]);
    expect(tarjeta({ ...ENVIO, carpeta_perfil: "javascript:alert(1)" })).not.toContain("javascript:");
  });
});

const BASE: EncargoVisto = {
  id: "N1",
  tipo: "publicar",
  para: { id: "P1", nombre: "Mateo R.", soy_yo: false },
  pedido_por: { id: "P2", nombre: "Navarro", soy_yo: true },
  estado: "pendiente",
  motivo: null,
  creado_en: "2026-12-15T09:00:00Z",
  actualizado_en: "2026-12-15T09:00:00Z",
};
const AHORA = Date.parse("2026-12-15T12:00:00Z");
const lista = (encargos: EncargoVisto[]) => renderToStaticMarkup(createElement(ListaEncargos, { encargos, ahora: AHORA }));

describe("ListaEncargos (V2-FR-052)", () => {
  it("pendiente: tipo, para quién, estado y cuánto lleva esperando", () => {
    const html = lista([BASE]);
    expect(html).toContain("Publicar");
    expect(html).toContain("para Mateo R.");
    expect(html).toContain(es["v2.f4a.encargo_estado_pendiente"]);
    expect(html).toContain("lleva 3 h esperando");
  });

  it("en curso también dice cuánto lleva; hecho dice cuándo terminó", () => {
    expect(lista([{ ...BASE, estado: "en_curso" }])).toContain("lleva 3 h esperando");
    const hecho = lista([{ ...BASE, tipo: "crear_versiones", estado: "hecho", actualizado_en: "2026-12-15T11:52:00Z" }]);
    expect(hecho).toContain("Crear versiones");
    expect(hecho).toContain(es["v2.f4a.encargo_estado_hecho"]);
    expect(hecho).toContain("hace 8 min");
    expect(hecho).not.toContain("esperando");
  });

  it("fallido enseña el motivo; los demás no", () => {
    const html = lista([{ ...BASE, estado: "fallido", motivo: "Esta versión no está en este equipo.", actualizado_en: "2026-12-15T11:00:00Z" }]);
    expect(html).toContain(es["v2.f4a.encargo_estado_fallido"]);
    expect(html).toContain("Motivo: Esta versión no está en este equipo.");
    expect(lista([BASE])).not.toContain("Motivo:");
  });

  it("si es para mí dice «para ti»; sin nombre, «alguien del equipo»", () => {
    expect(lista([{ ...BASE, para: { id: "P1", nombre: "Mateo R.", soy_yo: true } }])).toContain("para ti");
    expect(lista([{ ...BASE, para: { id: "P9", nombre: null, soy_yo: false } }])).toContain("para alguien del equipo");
  });

  it("vacía, lo dice", () => {
    expect(lista([])).toContain(es["v2.f4a.encargos_vacio"]);
  });
});
