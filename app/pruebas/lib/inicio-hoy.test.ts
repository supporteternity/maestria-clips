// Inicio local nuevo (diseño 2026-12-19-mejoras-plataforma, tanda 1): objetivos de hoy por cuenta, «Toca publicar»,
// avisos de contenido y de qué vídeo es cada trabajo. Lógica pura.
import { describe, expect, it } from "vitest";
import { avisosContenido, destinoTrabajo, objetivosDeHoy, tocaPublicar } from "@/lib/inicio-hoy";

const dia = (iso: string) => iso.slice(0, 10);
const HOY = "2026-12-19";
const cuentas = [
  { id: "CA", usuario: "cuenta.a", meta_reels_dia: 1, meta_trials_dia: 3 },
  { id: "CB", usuario: "cuenta.b", meta_reels_dia: null, meta_trials_dia: 2 },
  { id: "CC", usuario: "sin.metas", meta_reels_dia: null, meta_trials_dia: 0 },
];
const pub = (id: string, cuenta: string, tipo: string, publicada_en: string | null, estado = "publicada", carrusel_id: string | null = null) => ({
  id,
  cuenta_social_id: cuenta,
  tipo,
  estado,
  publicada_en,
  carrusel_id,
});

describe("objetivosDeHoy", () => {
  const pubs = [
    pub("P1", "CA", "trial", "2026-12-19T09:00:00Z"),
    pub("P2", "CA", "trial", "2026-12-19T10:00:00Z"),
    pub("P3", "CA", "normal", "2026-12-18T23:00:00Z"), // ayer
    pub("P4", "CA", "trial", null, "pendiente"),
    pub("P5", "CA", "trial", "2026-12-19T11:00:00Z", "fallida"),
    pub("P6", "CB", "trial", "2026-12-19T08:00:00Z"),
    pub("P7", "CB", "trial", "2026-12-19T09:00:00Z"),
    pub("P8", "CB", "normal", "2026-12-19T09:30:00Z", "publicada", "CAR1"), // un carrusel no es un Reel
  ];

  it("una fila por cuenta con meta (>0): lo publicado hoy por tipo, sin pendientes, fallidas, carruseles ni días anteriores", () => {
    const o = objetivosDeHoy(cuentas, pubs, HOY, dia);
    expect(o.map((f) => [f.usuario, f.metas, f.cumplida])).toEqual([
      ["cuenta.a", [{ tipo: "trial", meta: 3, hechas: 2 }, { tipo: "normal", meta: 1, hechas: 0 }], false],
      ["cuenta.b", [{ tipo: "trial", meta: 2, hechas: 2 }], true],
    ]);
    expect(o[0].publicadas.map((p) => p.id)).toEqual(["P1", "P2"]);
    expect(o[1].publicadas.map((p) => p.id)).toEqual(["P6", "P7"]);
  });

  it("sin cuentas o sin metas: lista vacía", () => {
    expect(objetivosDeHoy([], pubs, HOY, dia)).toEqual([]);
    expect(objetivosDeHoy([cuentas[2]], pubs, HOY, dia)).toEqual([]);
  });
});

describe("tocaPublicar", () => {
  const objetivos = objetivosDeHoy(cuentas, [pub("P1", "CA", "trial", "2026-12-19T09:00:00Z")], HOY, dia);

  it("por cada cuenta y tipo con meta pendiente y versiones listas: cuántas faltan, las versiones y el enlace a Publicar", () => {
    expect(tocaPublicar(objetivos, { CA: 4, CB: 0 })).toEqual({
      estado: "toca",
      filas: [
        { cuenta_id: "CA", usuario: "cuenta.a", tipo: "trial", faltan: 2, versiones: 4, href: "/publicar?cuenta=CA&tipo=trial" },
        { cuenta_id: "CA", usuario: "cuenta.a", tipo: "normal", faltan: 1, versiones: 4, href: "/publicar?cuenta=CA&tipo=normal" },
      ],
    });
  });

  it("metas pendientes pero sin versiones listas: no toca publicar (toca crear versiones)", () => {
    expect(tocaPublicar(objetivos, {})).toEqual({ estado: "sin_versiones", filas: [] });
  });

  it("todo cumplido, o sin metas", () => {
    const hechas = objetivosDeHoy([cuentas[1]], [pub("A", "CB", "trial", "2026-12-19T08:00:00Z"), pub("B", "CB", "trial", "2026-12-19T09:00:00Z")], HOY, dia);
    expect(tocaPublicar(hechas, { CB: 5 })).toEqual({ estado: "cumplidas", filas: [] });
    expect(tocaPublicar([], { CB: 5 })).toEqual({ estado: "sin_metas", filas: [] });
  });
});

describe("destinoTrabajo", () => {
  const brutos = [{ id: "B1", nombre: "entrevista.mp4", creado_en: "2026-12-18T10:00:00Z" }];
  const clips = [{ id: "K1", bruto_id: "B1" }];

  it("el vídeo del trabajo (por clip o por bruto) y a dónde lleva", () => {
    expect(destinoTrabajo({ tipo: "reelkit", dominio: { clip_id: "K1", estilo_id: "S1" } }, brutos, clips)).toEqual({ bruto: brutos[0], href: "/versiones?clip=K1" });
    expect(destinoTrabajo({ tipo: "transcribir", dominio: { bruto_id: "B1" } }, brutos, clips)).toEqual({ bruto: brutos[0], href: "/videos" });
    expect(destinoTrabajo({ tipo: "reelkit", dominio: { validar_estilo_id: "S1" } }, brutos, clips)).toEqual({ bruto: null, href: "/estilos" });
    expect(destinoTrabajo({ tipo: "huella" }, brutos, clips)).toEqual({ bruto: null, href: null });
    expect(destinoTrabajo({ tipo: "reelkit", dominio: { clip_id: "OTRO" } }, brutos, clips)).toEqual({ bruto: null, href: "/versiones?clip=OTRO" });
  });
});

describe("avisosContenido", () => {
  it("por vídeo: ediciones listas sin versiones (al primer clip) y versiones listas para publicar", () => {
    const galeria = [
      {
        id: "B1",
        nombre: "entrevista.mp4",
        creado_en: "2026-12-18T10:00:00Z",
        clips: [
          { id: "K1", estado: "editado", ediciones: 2 },
          { id: "K2", estado: "editado", ediciones: 1 },
          { id: "K3", estado: "versiones", ediciones: 1 },
          { id: "K4", estado: "publicado", ediciones: 1 },
        ],
      },
      { id: "B2", nombre: "", creado_en: "2026-12-17T10:00:00Z", clips: [{ id: "K5", estado: "sin_editar", ediciones: 0 }] },
    ];
    expect(avisosContenido(galeria)).toEqual([
      { tipo: "ediciones", bruto: { nombre: "entrevista.mp4", creado_en: "2026-12-18T10:00:00Z" }, n: 3, href: "/versiones?clip=K1" },
      { tipo: "versiones", bruto: { nombre: "entrevista.mp4", creado_en: "2026-12-18T10:00:00Z" }, n: 1, href: "/versiones?clip=K3" },
    ]);
  });
});
