import { describe, it, expect } from "vitest";
import { formatoMetrica, formatoRetencion, vistaVigente, puedeConfirmar, clavePedido, enlacePublicar, seleccionInicial, etiquetaVersion, etiquetaClip, urlVideoVersion, marcasPublicacion, filasConBotonGanador, buscarClipDeVersion, etiquetaVersionReserva, textoIdioma, claveReintento, ofreceReintento, leerUmbral, enlaceVersionRoto } from "@/lib/publicar-ui";

describe("publicar-ui", () => {
  it("una métrica null es «no disponible» (null), no 0", () => {
    expect(formatoMetrica(null, "es")).toBeNull();
    expect(formatoMetrica(undefined, "es")).toBeNull();
    expect(formatoMetrica(0, "es")).toBe("0");
    expect(formatoMetrica(1234, "en")).toBe("1,234");
  });
  it("la retención se muestra en porcentaje", () => {
    expect(formatoRetencion(null, "es")).toBeNull();
    expect(formatoRetencion(0.5, "en")).toBe("50 %");
    expect(formatoRetencion(42, "en")).toBe("42 %");
  });
  it("la vista previa caduca", () => {
    const ahora = Date.parse("2026-12-09T10:00:00Z");
    expect(vistaVigente("2026-12-09T10:05:00Z", ahora)).toBe(true);
    expect(vistaVigente("2026-12-09T09:59:00Z", ahora)).toBe(false);
    expect(vistaVigente("basura", ahora)).toBe(false);
  });
  it("solo se puede confirmar con vista previa vigente y del mismo pedido", () => {
    const ahora = Date.parse("2026-12-09T10:00:00Z");
    const vista = { caduca_en: "2026-12-09T10:05:00Z" };
    const base = { version_id: "V", cuenta_social_id: "C", tipo: "trial", texto: "hola", programada_para: "" };
    const k = clavePedido(base);
    expect(puedeConfirmar(null, null, k, ahora)).toBe(false);
    expect(puedeConfirmar(vista, k, k, ahora)).toBe(true);
    expect(puedeConfirmar(vista, k, clavePedido({ ...base, texto: "otro" }), ahora)).toBe(false);
    expect(puedeConfirmar({ caduca_en: "2026-12-09T09:00:00Z" }, k, k, ahora)).toBe(false);
  });
  it("espacios en los extremos no cambian el pedido", () => {
    const b = { version_id: "V", cuenta_social_id: "C", tipo: "trial", texto: "hola", programada_para: "" };
    expect(clavePedido({ ...b, version_id: " V ", texto: " hola " })).toBe(clavePedido(b));
  });
  it("el enlace a Publicar lleva la versión y su clip, y Publicar arranca con los dos elegidos (defecto 1)", () => {
    const enlace = enlacePublicar("V 1", "C/2");
    expect(enlace).toBe("/publicar?version=V%201&clip=C%2F2");
    const params = new URL(enlace, "http://x").searchParams;
    expect(seleccionInicial(params)).toEqual({ versionId: "V 1", clipId: "C/2", carruselId: "" });
    expect(seleccionInicial(new URLSearchParams(""))).toEqual({ versionId: "", clipId: "", carruselId: "" });
  });
  it("el selector de versión dice el número y el formato traducido, no el id (defecto 2)", () => {
    const traducir = (k: string) => ({ "b.ver.formato_vertical_completo": "Vertical completo" })[k] ?? k;
    expect(etiquetaVersion("vertical_completo", 1, traducir)).toBe("2 · Vertical completo");
    expect(etiquetaVersion("raro", 0, traducir)).toBe("1 · raro");
    expect(etiquetaVersion("", 0, traducir)).toBe("1 · —");
  });
  it("el selector de clip dice el número y los tiempos en minutos, sin trozos de id (defecto 4)", () => {
    expect(etiquetaClip({ inicio_s: 0, fin_s: 30 }, 0)).toBe("Clip 1 · 0:00–0:30");
    expect(etiquetaClip({ inicio_s: 83.4, fin_s: 142.6 }, 2)).toBe("Clip 3 · 1:23–2:23");
  });
  it("en Publicar, el clip editado con un estilo (con su número de edición) también lo dice", () => {
    expect(etiquetaClip({ inicio_s: 0, fin_s: 54, puntuacion: null }, 0, "editado", 3)).toBe("Clip 1 · 0:00–0:54 · editado 3");
    expect(etiquetaClip({ inicio_s: 0, fin_s: 54, puntuacion: null }, 0, "editado")).toBe("Clip 1 · 0:00–0:54");
    expect(etiquetaClip({ inicio_s: 0, fin_s: 54, puntuacion: 65 }, 1, "editado")).toBe("Clip 2 · 0:00–0:54");
  });
  it("la vista previa enseña el vídeo de la versión con la ruta de la regla 18 (defecto 3)", () => {
    expect(urlVideoVersion(" V/1 ")).toBe("/api/versiones/V%2F1/video");
  });
});

describe("límites de Publicar (A9)", () => {
  it("(a) con un enlace antiguo que solo trae ?version=, busca el clip de esa versión con GET /api/clips/:id/versiones", async () => {
    const versionesDe: Record<string, string[] | null> = { C1: ["V1", "V2"], C2: null, C3: ["V3"], C4: ["V4"] };
    const pedidos: string[] = [];
    const leer = async (clip: string) => { pedidos.push(clip); return versionesDe[clip] ?? null; };
    const clips = [{ id: "C1" }, { id: "C2" }, { id: "C3" }, { id: "C4" }];
    expect(await buscarClipDeVersion("V3", clips, leer)).toBe("C3");
    expect(pedidos).toEqual(["C1", "C2", "C3"]); // para en cuanto lo encuentra; un clip que falla no corta la búsqueda
    expect(await buscarClipDeVersion("NO", clips, leer)).toBeNull();
    expect(await buscarClipDeVersion("  ", clips, leer)).toBeNull();
  });
  it("(b) la opción de reserva del selector de versión dice algo legible, nunca el id", () => {
    const traducir = (k: string) => ({ "p.pub_version_enlace_buscando": "Versión del enlace (buscando su clip…)", "p.pub_version_enlace": "Versión del enlace" })[k] ?? k;
    expect(etiquetaVersionReserva(true, traducir)).toBe("Versión del enlace (buscando su clip…)");
    expect(etiquetaVersionReserva(false, traducir)).toBe("Versión del enlace");
    expect(etiquetaVersionReserva(false, traducir)).not.toMatch(/01M9/);
  });
});

describe("ganadores y «pegando» en Métricas (A6)", () => {
  const datos = {
    ganadores: [
      { publicacion_id: "P1", huella_dhash: "h1", motivo: "p80" as const, vistas: 50_000, pegando: true },
      { publicacion_id: "P2", huella_dhash: "h2", motivo: "manual" as const, vistas: 300, pegando: false },
      { publicacion_id: null, huella_dhash: "h9", motivo: "manual" as const, vistas: null, pegando: false },
    ],
    p80: { instagram: 40_000 },
    aviso: null,
    pegando: ["P1", "P3"],
  };
  it("cada publicación sabe si es ganadora (y por qué) y si va pegando", () => {
    expect(marcasPublicacion("P1", datos)).toEqual({ ganador: "p80", pegando: true });
    expect(marcasPublicacion("P2", datos)).toEqual({ ganador: "manual", pegando: false });
    expect(marcasPublicacion("P3", datos)).toEqual({ ganador: null, pegando: true });
    expect(marcasPublicacion("P4", datos)).toEqual({ ganador: null, pegando: false });
    expect(marcasPublicacion("P1", null)).toEqual({ ganador: null, pegando: false });
  });
  it("el botón «Marcar como ganador» sale una vez por publicación (en su lectura más reciente) y no en las que ya ganan", () => {
    const filas = [
      { id: "M3", publicacion_id: "P3" },
      { id: "M2", publicacion_id: "P1" },
      { id: "M1", publicacion_id: "P3" },
      { id: "M0", publicacion_id: "P4" },
    ];
    expect([...filasConBotonGanador(filas, datos)]).toEqual(["M3", "M0"]);
    expect([...filasConBotonGanador(filas, null)]).toEqual(["M3", "M2", "M0"]);
  });
  it("FR-032 (regla 44): una copia del mismo vídeo (en `publicaciones`) también es ganadora y no lleva el botón", () => {
    const conCopia = { ...datos, ganadores: [{ publicacion_id: "P1", huella_dhash: "h1", motivo: "p80" as const, vistas: 50_000, pegando: true, publicaciones: ["P1", "P5"] }] };
    expect(marcasPublicacion("P5", conCopia)).toEqual({ ganador: "p80", pegando: true });
    expect([...filasConBotonGanador([{ id: "M5", publicacion_id: "P5" }], conCopia)]).toEqual([]);
  });
});

describe("publicar-ui · P3 (reintento, textos en inglés, umbral y enlace roto)", () => {
  it("texto según el idioma: el …_en en inglés si llega; si no, el del servidor", () => {
    expect(textoIdioma("Hola", "Hello", "en")).toBe("Hello");
    expect(textoIdioma("Hola", "Hello", "es")).toBe("Hola");
    expect(textoIdioma("Hola", undefined, "en")).toBe("Hola");
    expect(textoIdioma("Hola", null, "en")).toBe("Hola");
    expect(textoIdioma(null, null, "en")).toBeNull();
  });

  it("el reintento lleva su propia clave de pedido, distinta de cualquier pedido del formulario", () => {
    expect(claveReintento("P1")).toBe(claveReintento("P1"));
    expect(claveReintento("P1")).not.toBe(claveReintento("P2"));
    expect(claveReintento("P1")).not.toBe(clavePedido({ version_id: "P1", cuenta_social_id: "", tipo: "trial", texto: "", programada_para: "" }));
    // puedeConfirmar sigue siendo quien decide: la vista del reintento vale para su clave y no para la del formulario
    const vista = { caduca_en: new Date(Date.now() + 60_000).toISOString() };
    expect(puedeConfirmar(vista, claveReintento("P1"), claveReintento("P1"))).toBe(true);
    expect(puedeConfirmar(vista, claveReintento("P1"), clavePedido({ version_id: "V", cuenta_social_id: "C", tipo: "trial", texto: "", programada_para: "" }))).toBe(false);
  });

  it("solo se ofrece reintentar lo fallido o dudoso que el servidor marca como reintentable", () => {
    expect(ofreceReintento({ estado: "fallida", reintentable: true })).toBe(true);
    expect(ofreceReintento({ estado: "pendiente", reintentable: true })).toBe(true);
    expect(ofreceReintento({ estado: "pendiente", reintentable: false })).toBe(false);
    expect(ofreceReintento({ estado: "publicada", reintentable: true })).toBe(false);
    expect(ofreceReintento({ estado: "fallida", reintentable: false })).toBe(false); // p. ej. se está enviando ahora mismo
  });

  it("umbral de «pegando»: entero de 100 a 10.000.000 (acepta puntos o espacios de miles); si no, null", () => {
    expect(leerUmbral("100")).toBe(100);
    expect(leerUmbral(" 10.000.000 ")).toBe(10_000_000);
    expect(leerUmbral("25 000")).toBe(25_000);
    expect(leerUmbral("99")).toBeNull();
    expect(leerUmbral("10000001")).toBeNull();
    expect(leerUmbral("1500,5")).toBeNull();
    expect(leerUmbral("1e4")).toBeNull();
    expect(leerUmbral("")).toBeNull();
    expect(leerUmbral("abc")).toBeNull();
  });

  it("enlace con una versión que no existe: roto cuando ya se buscó su clip y no apareció, o su clip no la tiene", () => {
    const clips = [{ id: "C1" }];
    const base = { versionEnlace: "VX", versionId: "VX", buscando: false, clips, clipId: "", versiones: null };
    expect(enlaceVersionRoto(base)).toBe(true); // buscado y sin clip
    expect(enlaceVersionRoto({ ...base, buscando: true })).toBe(false); // aún buscando
    expect(enlaceVersionRoto({ ...base, clips: "cargando" })).toBe(false);
    expect(enlaceVersionRoto({ ...base, clips: "fallo" })).toBe(false); // sin clips no se puede saber
    expect(enlaceVersionRoto({ ...base, clipId: "C1", versiones: "cargando" })).toBe(false);
    expect(enlaceVersionRoto({ ...base, clipId: "C1", versiones: [{ id: "V1" }] })).toBe(true); // ?version=&clip= que no casan
    expect(enlaceVersionRoto({ ...base, clipId: "C1", versiones: [{ id: "VX" }] })).toBe(false);
    expect(enlaceVersionRoto({ ...base, clipId: "CX", versiones: "fallo" })).toBe(true); // ?clip= que tampoco existe
    expect(enlaceVersionRoto({ ...base, versionEnlace: "" , versionId: ""})).toBe(false); // sin enlace
    expect(enlaceVersionRoto({ ...base, versionId: "V1" })).toBe(false); // la persona ya eligió otra
  });
});

// ── N6: «Programar a esa hora» (FR-031, Historia 3 esc. 3) y avisos en inglés (regla 36) ──
import { primeraHoraValida, valorFechaLocal, avisosIdioma } from "@/lib/publicar-ui";

describe("N6 · primeraHoraValida", () => {
  const MIN = 60_000;
  const ahora = new Date("2026-12-09T20:00:00.000Z");
  const sub = (min: number, extra: Partial<{ estado: string; cuenta_social_id: string; publicada_en: string | null }> = {}) => ({
    estado: "publicada",
    cuenta_social_id: "C1",
    publicada_en: null as string | null,
    creado_en: new Date(ahora.getTime() + min * MIN).toISOString(),
    ...extra,
  });

  it("la subida más reciente de esa cuenta + 30 min, redondeado al minuto siguiente", () => {
    const r = primeraHoraValida([sub(-10), sub(-200)], "C1", ahora);
    expect(r?.toISOString()).toBe("2026-12-09T20:20:00.000Z");
    const conSegundos = [{ ...sub(0), creado_en: "2026-12-09T19:50:20.500Z" }];
    expect(primeraHoraValida(conSegundos, "C1", ahora)?.toISOString()).toBe("2026-12-09T20:21:00.000Z");
  });

  it("usa publicada_en antes que creado_en (como el servidor) y salta huecos encadenados", () => {
    // una programada para las 20:40 (publicada_en) y otra subida a las 19:45: 20:15 choca con la de 20:40 → 21:10
    const r = primeraHoraValida([sub(-15), sub(-300, { estado: "pendiente", publicada_en: "2026-12-09T20:40:00.000Z" })], "C1", ahora);
    expect(r?.toISOString()).toBe("2026-12-09T21:10:00.000Z");
  });

  it("ignora otras cuentas y las fallidas; sin conflicto, null", () => {
    expect(primeraHoraValida([sub(-5, { cuenta_social_id: "C2" }), sub(-5, { estado: "fallida" })], "C1", ahora)).toBeNull();
  });

  it("parte de la hora pedida si la hay (programada)", () => {
    const pedida = new Date("2026-12-10T09:00:00.000Z");
    const r = primeraHoraValida([sub(0, { estado: "pendiente", publicada_en: "2026-12-10T08:50:00.000Z" })], "C1", pedida);
    expect(r?.toISOString()).toBe("2026-12-10T09:20:00.000Z");
  });

  it("valorFechaLocal da el formato de <input type=datetime-local> en la hora local", () => {
    const d = new Date(2026, 11, 9, 7, 5, 0);
    expect(valorFechaLocal(d)).toBe("2026-12-09T07:05");
    expect(new Date(valorFechaLocal(d)).getTime()).toBe(d.getTime());
  });
});

describe("N6 · avisosIdioma (regla 36)", () => {
  it("en inglés usa avisos_en si llega con la misma longitud; si no, los de siempre", () => {
    expect(avisosIdioma(["a"], ["A"], "en")).toEqual(["A"]);
    expect(avisosIdioma(["a"], ["A"], "es")).toEqual(["a"]);
    expect(avisosIdioma(["a"], undefined, "en")).toEqual(["a"]);
    expect(avisosIdioma(["a", "b"], ["A"], "en")).toEqual(["a", "b"]);
  });
});

describe("front fácil · Publicar en tres pasos", async () => {
  const { pasoPublicar, clipsVisibles } = await import("@/lib/publicar-ui");

  it("el paso en curso: sin vídeo el 1, sin cuenta el 2, con los dos el 3 (un carrusel cuenta como vídeo)", () => {
    expect(pasoPublicar({ versionId: "", carruselId: "", cuenta: "A1" })).toBe(1);
    expect(pasoPublicar({ versionId: "V1", carruselId: "", cuenta: "" })).toBe(2);
    expect(pasoPublicar({ versionId: "", carruselId: "K1", cuenta: "" })).toBe(2);
    expect(pasoPublicar({ versionId: "V1", carruselId: "", cuenta: "A1" })).toBe(3);
  });

  it("«Listos para publicar» enseña los clips con versiones sin publicar y el elegido; sin ninguno listo, todos", () => {
    const clips = [{ id: "C1", estado: "con_versiones" }, { id: "C2", estado: "publicado" }, { id: "C3", estado: "sin_versiones" }];
    expect(clipsVisibles(clips, "listos", "").map((c) => c.id)).toEqual(["C1"]);
    expect(clipsVisibles(clips, "listos", "C2").map((c) => c.id)).toEqual(["C1", "C2"]);
    expect(clipsVisibles(clips, "todos", "").map((c) => c.id)).toEqual(["C1", "C2", "C3"]);
    expect(clipsVisibles([{ id: "C2", estado: "publicado" }], "listos", "").map((c) => c.id)).toEqual(["C2"]);
  });
});
