// @vitest-environment jsdom
// Prueba real del 20-dic en el 4317 («Vídeo completo» con 5 estilos): cada barra de edición dice su estilo, la que está
// en curso va primero, el paso de versiones no cuenta las salidas de ediciones y «te falta 1» va en singular.
import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { traducir } from "@/i18n/textos";
import { prepararApp, peticion } from "../ayuda";
import * as sesion from "@/app/api/sesion/route";
import { listarTrabajos } from "@/lib/trabajos";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => undefined }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));
const { ProveedorIdioma } = await import("@/componentes/Idioma");
const { InicioVista, resumenInicio } = await import("@/componentes/Inicio");
type DatosInicio = Parameters<typeof resumenInicio>[0];

const ES = (c: Parameters<typeof traducir>[1], v?: Record<string, string | number>) => traducir("es", c, v);
const AHORA = new Date("2026-12-20T10:00:00");

function datos(parcial: Partial<DatosInicio> = {}): DatosInicio {
  return {
    brutos: [{ id: "B1", nombre: "IMG_3282.MOV", creado_en: "2026-12-11T10:00:00Z" }],
    clips: [],
    publicaciones: [],
    metricas: [],
    trabajos: [],
    competencia: [{ id: "R1", usuario: "rival" }],
    conexiones: [{ servicio: "claude", configurada: true }],
    cuentas: [],
    versiones_listas: {},
    galeria: [],
    ...parcial,
  };
}

function pintar(d: DatosInicio): Document {
  vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => undefined });
  const html = renderToStaticMarkup(createElement(ProveedorIdioma, null, createElement(InicioVista, { resumen: resumenInicio(d, AHORA) })));
  return new DOMParser().parseFromString(`<body>${html}</body>`, "text/html");
}

afterEach(() => vi.unstubAllGlobals());

describe("Inicio tras la prueba real del 20-dic", () => {
  it("la lista de trabajos da el nombre del estilo de cada edición", async () => {
    const { db } = prepararApp();
    await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: "ana@ejemplo.com", contrasena: "contrasena-larga" } }));
    const marca = (db.prepare("SELECT id FROM marca").get() as { id: string }).id;
    const persona = (db.prepare("SELECT id FROM persona").get() as { id: string }).id;
    db.prepare("INSERT INTO estilo (id, marca_id, persona_id, nombre, carpeta, motor, estado, creado_en, actualizado_en) VALUES ('S1', ?, ?, 'Minecraft', 'estilos/S1', 'reelkit', 'validado', 'x', 'x')").run(marca, persona);
    const insertar = (id: string, entrada: string) =>
      db
        .prepare("INSERT INTO trabajo (id, marca_id, persona_id, tipo, pesado, estado, entrada_json, creado_en, actualizado_en) VALUES (?, ?, ?, 'reelkit', 1, 'en_cola', ?, 'x', 'x')")
        .run(id, marca, persona, entrada);
    insertar("T1", JSON.stringify({ dominio: { clip_id: "C1", estilo_id: "S1" } }));
    insertar("T2", JSON.stringify({ dominio: { clip_id: "C1" } }));
    insertar("T3", "no es json");
    const por = Object.fromEntries(listarTrabajos(db, marca).map((t) => [t.id, t]));
    expect(por.T1.estilo_nombre).toBe("Minecraft");
    expect(por.T2.estilo_nombre).toBeNull();
    expect(por.T3.estilo_nombre).toBeNull();
  });

  it("cada barra dice su estilo y la que está en curso va primero", () => {
    const trabajos = [
      { id: "T5", tipo: "reelkit", estado: "en_cola", progreso: 0, dominio: { clip_id: "K1", estilo_id: "S5" }, estilo_nombre: "Albert explosivo" },
      { id: "T4", tipo: "reelkit", estado: "en_cola", progreso: 0, dominio: { clip_id: "K1", estilo_id: "S4" }, estilo_nombre: "Reel cartas" },
      { id: "T1", tipo: "reelkit", estado: "en_curso", progreso: 0.3, dominio: { clip_id: "K1", estilo_id: "S1" }, estilo_nombre: "prueba reel" },
    ] as DatosInicio["trabajos"];
    const clips = [{ id: "K1", estado: "sin_versiones", bruto_id: "B1" }] as DatosInicio["clips"];
    const r = resumenInicio(datos({ trabajos, clips }), AHORA);
    expect(r.trabajos.map((t) => t.id)).toEqual(["T1", "T5", "T4"]);
    const filas = [...pintar(datos({ trabajos, clips })).querySelectorAll('section[aria-labelledby="inicio-hoy"] li .fila > :first-child')].map((x) => x.textContent);
    expect(filas).toEqual(["Editando · IMG_3282.MOV · prueba reel", "Editando · IMG_3282.MOV · Albert explosivo", "Editando · IMG_3282.MOV · Reel cartas"]);
  });

  it("el paso de versiones cuenta los clips de la galería (sin las salidas de ediciones ni los que ya tienen versiones en una edición)", () => {
    const clips = [
      { id: "K1", estado: "sin_versiones", bruto_id: "B1" },
      { id: "E1", estado: "sin_versiones", bruto_id: "B1" },
      { id: "E2", estado: "sin_versiones", bruto_id: "B1" },
      { id: "E3", estado: "con_versiones", bruto_id: "B1" },
      { id: "K2", estado: "sin_versiones", bruto_id: "B1" },
    ] as DatosInicio["clips"];
    const galeria = [
      {
        id: "B1",
        nombre: "IMG_3282.MOV",
        creado_en: "2026-12-11T10:00:00Z",
        clips: [
          { id: "K1", estado: "versiones", ediciones: 3 },
          { id: "K2", estado: "sin_editar", ediciones: 0 },
          { id: "K3", estado: "editado", ediciones: 1 },
          { id: "K4", estado: "editando", ediciones: 0 },
        ],
      },
    ];
    expect(resumenInicio(datos({ clips, galeria }), AHORA).pasos).toEqual([
      { clave: "f6.paso_versiones", href: "/versiones", n: 2 },
      { clave: "f6.paso_publicar_1", href: "/publicar", n: 1 },
    ]);
  });

  it("«te falta 1 Reel normal» en singular", () => {
    expect(ES("ini.hoy_toca_fila_1", { usuario: "estudiodemo", cuantas: "1 Reel normal", versiones: "24 versiones listas" })).toBe("@estudiodemo: te falta 1 Reel normal · 24 versiones listas");
    const d = pintar(
      datos({
        cuentas: [{ id: "CA", usuario: "estudiodemo", meta_reels_dia: 1, meta_trials_dia: null }] as DatosInicio["cuentas"],
        versiones_listas: { CA: 24 },
      }),
    );
    expect(d.querySelector('section[aria-labelledby="inicio-toca"]')!.textContent).toContain("@estudiodemo: te falta 1 Reel normal");
  });
});
