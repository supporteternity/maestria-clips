// F4a · piezas de la pantalla Revisión (V.revision de docs/maqueta-v2.html), del envío y de «Brutos del cliente».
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

import { TarjetaEnvio, ListaMisEnvios, haceCuanto } from "@/componentes/RevCola";
import { FormEnvio, cuerpoEnvio, clipsConVersiones } from "@/componentes/RevEnvio";
import { ListaBrutosCliente } from "@/componentes/BVideos";
import type { EnvioVisto } from "@/lib/central/revision";
import { es, en } from "@/i18n/v2/f4a";

const ENVIO: EnvioVisto = {
  id: "E1",
  cliente_id: "C1",
  clipper: { id: "P1", nombre: "Mateo R.", en_prueba: true },
  cuenta: { id: "K1", red: "instagram", usuario: "hugo.ai.clips2" },
  version_ids: ["v1", "v2", "v3", "v4", "v5"],
  enlace_drive: "https://drive.google.com/drive/folders/mateo",
  tipo: "trial",
  estado: "pendiente",
  comentario: null,
  creado_en: "2026-12-15T10:00:00Z",
};
const nada = () => undefined;

describe("textos f4a", () => {
  it("las mismas claves en es y en, todas con «v2.f4a.»", () => {
    expect(Object.keys(en).sort()).toEqual(Object.keys(es).sort());
    expect(Object.keys(es).every((k) => k.startsWith("v2.f4a."))).toBe(true);
  });
});

describe("TarjetaEnvio (director)", () => {
  const html = renderToStaticMarkup(createElement(TarjetaEnvio, { envio: ENVIO, ahora: Date.parse("2026-12-15T10:08:00Z"), ocupado: false, alHacer: nada }));

  it("enseña al clipper en prueba, la cuenta, las 5 versiones y cuándo llegó", () => {
    expect(html).toContain("Mateo R.");
    expect(html).toContain("En prueba");
    expect(html).toContain("@hugo.ai.clips2");
    expect(html).toContain("5 versiones");
    expect(html).toContain("hace 8 min");
  });

  it("«Ver en Drive» abre la carpeta del envío en otra pestaña", () => {
    expect(html).toMatch(/<a[^>]*href="https:\/\/drive\.google\.com\/drive\/folders\/mateo"[^>]*target="_blank"[^>]*>.*Ver en Drive/);
    expect(html).toContain('rel="noopener noreferrer"');
  });

  it("tiene comentario, «Pedir cambios», «Aprobar y publicar» y «Dar el check»", () => {
    for (const k of ["v2.f4a.comentario", "v2.f4a.pedir_cambios", "v2.f4a.aprobar", "v2.f4a.check"] as const) expect(html).toContain(es[k]);
  });

  it("si el clipper ya tiene el check, no ofrece darlo otra vez", () => {
    const otro = renderToStaticMarkup(createElement(TarjetaEnvio, { envio: { ...ENVIO, clipper: { ...ENVIO.clipper, en_prueba: false } }, ahora: Date.now(), ocupado: false, alHacer: nada }));
    expect(otro).not.toContain(es["v2.f4a.check"]);
    expect(otro).toContain(es["v2.f4a.con_check"]);
  });

  it("un enlace que no es http no se pinta como enlace", () => {
    const raro = renderToStaticMarkup(createElement(TarjetaEnvio, { envio: { ...ENVIO, enlace_drive: "javascript:alert(1)" }, ahora: Date.now(), ocupado: false, alHacer: nada }));
    expect(raro).not.toContain("javascript:");
  });
});

describe("ListaMisEnvios (clipper)", () => {
  it("con cambios pedidos enseña el estado y el comentario del director", () => {
    const html = renderToStaticMarkup(createElement(ListaMisEnvios, { envios: [{ ...ENVIO, estado: "cambios", comentario: "Más corto el gancho" }], ahora: Date.now() }));
    expect(html).toContain("Cambios pedidos");
    expect(html).toContain("Comentario: Más corto el gancho");
  });

  it("sin envíos lo dice", () => {
    expect(renderToStaticMarkup(createElement(ListaMisEnvios, { envios: [], ahora: Date.now() }))).toContain(es["v2.f4a.sin_envios"]);
  });
});

describe("haceCuanto", () => {
  it("minutos, horas y días", () => {
    const base = Date.parse("2026-12-15T12:00:00Z");
    expect(haceCuanto("2026-12-15T11:52:00Z", base)).toBe("8 min");
    expect(haceCuanto("2026-12-15T09:00:00Z", base)).toBe("3 h");
    expect(haceCuanto("2026-12-13T12:00:00Z", base)).toBe("2 d");
    expect(haceCuanto("2026-12-15T12:00:30Z", base)).toBe("0 min");
  });
});

describe("enviar a revisión", () => {
  it("clipsConVersiones: solo los clips en estado «versiones», con su título", () => {
    const galeria = [
      { id: "B1", nombre: "Directo", duracion_s: 600, creado_en: "x", clips: [
        { id: "C1", estado: "versiones", primera_frase: "Hola a todos", inicio_s: 0, fin_s: 30 },
        { id: "C2", estado: "editado", primera_frase: null, inicio_s: 30, fin_s: 60 },
      ] },
    ] as never;
    expect(clipsConVersiones(galeria)).toEqual([{ id: "C1", titulo: "«Hola a todos»" }]);
  });

  it("cuerpoEnvio: cuenta, versiones marcadas, modo y el enlace solo si lo hay", () => {
    expect(cuerpoEnvio({ cuenta: "K1", versiones: ["a", "b"], tipo: "trial", enlace: "  " })).toEqual({ cuenta_social_id: "K1", version_ids: ["a", "b"], tipo: "trial" });
    expect(cuerpoEnvio({ cuenta: "K1", versiones: ["a"], tipo: "feed", enlace: " https://drive.google.com/x " })).toEqual({ cuenta_social_id: "K1", version_ids: ["a"], tipo: "feed", enlace_drive: "https://drive.google.com/x" });
    expect(cuerpoEnvio({ cuenta: "", versiones: ["a"], tipo: "trial", enlace: "" })).toBeNull();
    expect(cuerpoEnvio({ cuenta: "K1", versiones: [], tipo: "trial", enlace: "" })).toBeNull();
  });

  it("cuerpoEnvio: con la cuenta compartida de otro manda enlaces_version de las versiones marcadas (recortados); si falta uno, null", () => {
    const enlaces = { a: " https://drive.google.com/file/d/aa/view ", b: "https://drive.google.com/file/d/bb/view", c: "https://drive.google.com/file/d/cc/view" };
    expect(cuerpoEnvio({ cuenta: "K2", versiones: ["a", "b"], tipo: "trial", enlace: "", porVersion: true, enlaces })).toEqual({
      cuenta_social_id: "K2", version_ids: ["a", "b"], tipo: "trial", enlaces_version: { a: "https://drive.google.com/file/d/aa/view", b: "https://drive.google.com/file/d/bb/view" },
    });
    expect(cuerpoEnvio({ cuenta: "K2", versiones: ["a", "b"], tipo: "trial", enlace: "", porVersion: true, enlaces: { a: "https://drive.google.com/file/d/aa/view", b: " " } })).toBeNull();
    // S1-1: solo enlaces de archivo de Drive.
    expect(cuerpoEnvio({ cuenta: "K2", versiones: ["a", "b"], tipo: "trial", enlace: "", porVersion: true, enlaces: { a: "https://drive.google.com/file/d/aa/view", b: "https://www.youtube.com/watch?v=b" } })).toBeNull();
    // Con otra cuenta no se mandan aunque estén escritos.
    expect(cuerpoEnvio({ cuenta: "K1", versiones: ["a"], tipo: "trial", enlace: "", porVersion: false, enlaces })).toEqual({ cuenta_social_id: "K1", version_ids: ["a"], tipo: "trial" });
  });

  it("FormEnvio con la cuenta compartida de otro clipper elegida explica que hace falta el enlace de cada archivo", () => {
    const html = renderToStaticMarkup(createElement(FormEnvio, { clips: [{ id: "C1", titulo: "«Hola»" }], cuentas: [{ id: "K2", red: "instagram", usuario: "hugo.compartida", compartida_de_otro: true }], carpetaDrive: null, alCerrar: nada, alEnviado: nada }));
    expect(html).toContain(es["v2.f4a.enlaces_version_ayuda"]);
  });

  it("FormEnvio con una cuenta propia no pide enlaces por versión", () => {
    const html = renderToStaticMarkup(createElement(FormEnvio, { clips: [{ id: "C1", titulo: "«Hola»" }], cuentas: [{ id: "K1", red: "instagram", usuario: "hugo.ai.clips2", compartida_de_otro: false }], carpetaDrive: null, alCerrar: nada, alEnviado: nada }));
    expect(html).not.toContain(es["v2.f4a.enlaces_version_ayuda"]);
  });

  it("FormEnvio sin cuentas avisa de que hay que pedir una", () => {
    const html = renderToStaticMarkup(createElement(FormEnvio, { clips: [{ id: "C1", titulo: "«Hola»" }], cuentas: [], carpetaDrive: null, alCerrar: nada, alEnviado: nada }));
    expect(html).toContain(es["v2.f4a.sin_cuentas"]);
    expect(html).toContain('role="dialog"');
  });

  it("FormEnvio con cuentas ofrece la cuenta, el modo y el enlace de Drive", () => {
    const html = renderToStaticMarkup(createElement(FormEnvio, { clips: [{ id: "C1", titulo: "«Hola»" }], cuentas: [{ id: "K1", red: "instagram", usuario: "hugo.ai.clips2", compartida_de_otro: false }], carpetaDrive: "https://drive.google.com/mia", alCerrar: nada, alEnviado: nada }));
    expect(html).toContain("@hugo.ai.clips2");
    expect(html).toContain(es["v2.f4a.modo_trial"]);
    expect(html).toContain(es["v2.f4a.enlace"]);
    expect(html).toContain('placeholder="https://drive.google.com/mia"');
  });
});

describe("Brutos del cliente", () => {
  it("cada enlace con su título, quién lo compartió y «Descargar»", () => {
    const html = renderToStaticMarkup(createElement(ListaBrutosCliente, { brutos: [{ id: "B1", url: "https://youtu.be/abc", titulo: "Directo del martes", de: "Hugo", creado_en: "x" }], bajando: {}, alDescargar: nada }));
    expect(html).toContain("Directo del martes");
    expect(html).toContain("de Hugo");
    expect(html).toContain(es["v2.f4a.descargar"]);
    expect(html).toContain('href="https://youtu.be/abc"');
  });

  it("auditoría 18-dic: sin alDescargar (pantalla «Mis brutos» del usuario) no sale «Descargar»", () => {
    const html = renderToStaticMarkup(createElement(ListaBrutosCliente, { brutos: [{ id: "B1", url: "https://youtu.be/abc", titulo: "Directo", de: "Hugo", creado_en: "x" }], bajando: {} }));
    expect(html).toContain("Directo");
    expect(html).not.toContain("Descargar");
  });

  it("sin título enseña el enlace; sin «de» no pinta «de »", () => {
    const html = renderToStaticMarkup(createElement(ListaBrutosCliente, { brutos: [{ id: "B1", url: "https://youtu.be/abc", titulo: null, de: "", creado_en: "x" }], bajando: {}, alDescargar: nada }));
    expect(html).toContain("https://youtu.be/abc");
    expect(html).not.toContain("de </");
  });

  it("vacía, lo dice", () => {
    expect(renderToStaticMarkup(createElement(ListaBrutosCliente, { brutos: [], bajando: {}, alDescargar: nada }))).toContain(es["v2.f4a.brutos_vacio"]);
  });
});
