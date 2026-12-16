// T2 (V2-FR-080): la pantalla Logs en modo central enseña Rol y Cliente (y la persona con su clave), como `V.logs` de
// docs/maqueta-v2.html; Errores enseña quién y de qué cliente. La búsqueda y el filtro por acción van a la ruta.
import { describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { traducir, type ClaveTexto } from "@/i18n/textos";
import type { ActividadCentralVista, ErrorCentralVista } from "@/lib/central/logs-central";

vi.mock("@/componentes/Idioma", async (original) => {
  const real = await original<typeof import("@/componentes/Idioma")>();
  return { ...real, useIdioma: () => ({ idioma: "es", cambiar: () => undefined, t: (k: ClaveTexto, v?: Record<string, string | number>) => traducir("es", k, v) }) };
});
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(), usePathname: () => "/logs", useRouter: () => ({ push: () => undefined }) }));

import { ListaActividad, ListaErrores, rutaActividad } from "@/componentes/Logs";

const fila = (extra: Partial<ActividadCentralVista>): ActividadCentralVista => ({
  id: "01A1",
  marca_id: "01HUGO",
  quien: "persona",
  tipo: "publicacion.publicar",
  donde: "POST /api/publicaciones",
  resultado: "ok",
  nota: null,
  creado_en: "2026-12-15T10:00:00Z",
  actualizado_en: "2026-12-15T10:00:00Z",
  eliminado_en: null,
  persona_id: "p1",
  persona_nombre: "Luis",
  rol: "admin",
  clave_nombre: null,
  cliente_nombre: "Hugo · Digital Guidance",
  ...extra,
});

describe("Logs en modo central", () => {
  it("la tabla de actividad lleva las columnas Rol y Cliente, con la persona, su rol y su clave", () => {
    const html = renderToStaticMarkup(
      createElement(ListaActividad, { central: true, datos: [fila({}), fila({ id: "01A2", quien: "claude_mcp", persona_nombre: "Fernando", rol: "superadmin", clave_nombre: "Claude de Fernando", cliente_nombre: null })] }),
    );
    expect(html).toContain(">Rol<");
    expect(html).toContain(">Cliente<");
    expect(html).toContain("Luis");
    expect(html).toContain("Administrador");
    expect(html).toContain("Hugo · Digital Guidance");
    expect(html).toContain("clave «Claude de Fernando»");
    expect(html).toContain("Superadmin");
  });

  it("en modo local la tabla sigue sin Rol ni Cliente", () => {
    const html = renderToStaticMarkup(createElement(ListaActividad, { datos: [fila({})] }));
    expect(html).not.toContain(">Rol<");
    expect(html).not.toContain(">Cliente<");
  });

  it("Errores enseña quién y de qué cliente cuando vienen del central", () => {
    const e: ErrorCentralVista = {
      id: "01E1", marca_id: "01HUGO", sitio: "trabajo.render", texto: "ffmpeg no encontrado", codigo: null, veces: 1, primero_en: "2026-12-15T10:00:00Z", ultimo_en: "2026-12-15T10:00:00Z",
      arreglado_en: null, arreglado_por: null, creado_en: "2026-12-15T10:00:00Z", actualizado_en: "2026-12-15T10:00:00Z", eliminado_en: null,
      persona_id: "p1", persona_nombre: "Mateo R.", rol: "clipper", quien: "persona", clave_nombre: null, cliente_nombre: "Hugo",
    };
    const html = renderToStaticMarkup(createElement(ListaErrores, { central: true, datos: [e], marcando: null, onMarcar: () => undefined }));
    expect(html).toContain("Mateo R.");
    expect(html).toContain("Hugo");
  });

  it("C6: Errores en modo central lleva las columnas Quién y Rol, con la persona, su clave, el canal, el rol y el cliente", () => {
    const base: ErrorCentralVista = {
      id: "01E1", marca_id: "01HUGO", sitio: "trabajo.render", texto: "ffmpeg no encontrado", codigo: null, veces: 1, primero_en: "2026-12-15T10:00:00Z", ultimo_en: "2026-12-15T10:00:00Z",
      arreglado_en: null, arreglado_por: null, creado_en: "2026-12-15T10:00:00Z", actualizado_en: "2026-12-15T10:00:00Z", eliminado_en: null,
      persona_id: "p1", persona_nombre: "Navarro", rol: "director", quien: "persona", clave_nombre: null, cliente_nombre: "Hugo",
    };
    const mcp: ErrorCentralVista = { ...base, id: "01E2", persona_nombre: "Fernando", rol: "superadmin", quien: "claude_mcp", clave_nombre: "Claude de Fernando", cliente_nombre: "Fernando" };
    const html = renderToStaticMarkup(
      createElement(ListaErrores, {
        central: true,
        datos: [base, mcp],
        marcando: null,
        onMarcar: () => undefined,
      }),
    );
    expect(html).toContain(">Quién<");
    expect(html).toContain(">Rol<");
    expect(html).toContain("Navarro");
    expect(html).toContain("Director");
    expect(html).toContain("Fernando · clave «Claude de Fernando»");
    expect(html).toContain("Superadmin");
    expect(html).toContain(">Claude · MCP<");
    expect(html).toContain("Hugo");
  });

  it("C6: en modo local Errores sigue sin Quién ni Rol", () => {
    const e = { id: "01E1", marca_id: "m", sitio: "s", texto: "t", codigo: null, veces: 2, primero_en: "2026-12-15T10:00:00Z", ultimo_en: "2026-12-15T10:00:00Z", arreglado_en: null, arreglado_por: null, creado_en: "2026-12-15T10:00:00Z", actualizado_en: "2026-12-15T10:00:00Z", eliminado_en: null };
    const html = renderToStaticMarkup(createElement(ListaErrores, { datos: [e], marcando: null, onMarcar: () => undefined }));
    expect(html).not.toContain(">Rol<");
    expect(html).not.toContain(">Quién<");
  });

  it("la búsqueda y la acción van en la consulta de /api/actividad", () => {
    expect(rutaActividad("", "")).toBe("/api/actividad?limite=200");
    expect(rutaActividad(" Lucía G. ", "publicar")).toBe("/api/actividad?limite=200&buscar=Luc%C3%ADa+G.&accion=publicar");
  });
});
