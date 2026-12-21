import { describe, it, expect } from "vitest";
import { normalizarUsuario, usuarioValido, vecesSobreMedia, superaMedia, validarTitulo, cuerpoSubirBruto, minutosSegundos, versionesDeResultado, errorDeResultado, unirVersiones, tituloBruto } from "@/lib/pantallas-b";

describe("lógica de las pantallas B", () => {
  it("normaliza y valida el usuario de Instagram", () => {
    expect(normalizarUsuario(" @Maestria.Mx ")).toBe("maestria.mx");
    expect(usuarioValido("@ok_1")).toBe(true);
    expect(usuarioValido("con espacio")).toBe(false);
    expect(usuarioValido("")).toBe(false);
  });
  it("formatea «veces sobre la media»", () => {
    expect(vecesSobreMedia(2.5, "es")).toBe("2,5×");
    expect(vecesSobreMedia(2.5, "en")).toBe("2.5×");
    expect(vecesSobreMedia(null, "es")).toBe("—");
  });
  it("veces sobre la media: miles agrupados como numero() y nunca «Infinity»", () => {
    expect(vecesSobreMedia(1234, "es")).toBe("1.234×");
    expect(vecesSobreMedia(1234, "en")).toBe("1,234×");
    expect(vecesSobreMedia(1234.567, "es")).toBe("1.234,57×");
    expect(vecesSobreMedia(12.3456, "en")).toBe("12.35×");
    expect(vecesSobreMedia(3, "es")).toBe("3×");
    expect(vecesSobreMedia(Infinity, "es")).toBe("—");
    expect(superaMedia(1.01)).toBe(true);
    expect(superaMedia(1)).toBe(false);
    expect(superaMedia(null)).toBe(false);
  });
  it("título opcional de 1 a 120 caracteres", () => {
    expect(validarTitulo("   ")).toEqual({ ok: true, titulo: undefined });
    expect(validarTitulo("  Hola ")).toEqual({ ok: true, titulo: "Hola" });
    expect(validarTitulo("a".repeat(120)).ok).toBe(true);
    expect(validarTitulo("a".repeat(121)).ok).toBe(false);
  });
  it("distingue enlace y ruta al subir un bruto", () => {
    expect(cuerpoSubirBruto("https://x.com/v.mp4")).toEqual({ url: "https://x.com/v.mp4" });
    expect(cuerpoSubirBruto(" /Users/a/b.mp4 ")).toEqual({ archivo: "/Users/a/b.mp4" });
    expect(cuerpoSubirBruto("  ")).toBeNull();
  });
  it("formatea duraciones", () => {
    expect(minutosSegundos(83.4)).toBe("1:23");
    expect(minutosSegundos(null)).toBe("—");
  });
  it("lee las versiones y el error del resultado de un trabajo", () => {
    expect(versionesDeResultado({ datos: { versiones: [{ numero: 1, formato: "base" }, { formato: "franjas_titulo" }] } })).toEqual([
      { numero: 1, formato: "base" },
      { numero: 2, formato: "franjas_titulo" },
    ]);
    expect(versionesDeResultado(null)).toEqual([]);
    expect(versionesDeResultado({ datos: {} })).toEqual([]);
    expect(errorDeResultado({ error: { mensaje: "falló" } })).toBe("falló");
    expect(errorDeResultado({ error: "x" })).toBe("x");
    expect(errorDeResultado({ datos: {} })).toBeNull();
  });
  it("une las versiones de la API con el formato del trabajo cuando coincide el número", () => {
    const api = [{ id: "a", formato: "vertical_completo", limpio: true }, { id: "b", formato: "vertical_completo", limpio: false }];
    expect(unirVersiones(api, [{ numero: 1, formato: "base" }, { numero: 2, formato: "franjas_titulo" }])).toEqual([
      { id: "a", formato: "base", limpio: true, numero: 1 },
      { id: "b", formato: "franjas_titulo", limpio: false, numero: 2 },
    ]);
    expect(unirVersiones(api, [])[1].formato).toBe("vertical_completo");
    expect(unirVersiones([], [])).toEqual([]);
  });
});

describe("A10: etiqueta del clip en Versiones (sin el id ULID en bruto)", () => {
  it("lleva el tramo, la puntuación si la hay y el número del clip", async () => {
    const { etiquetaClip } = await import("@/lib/pantallas-b");
    expect(etiquetaClip({ id: "01JZZZZZZZZZZZZZZZZZZZZZZZ", inicio_s: 0, fin_s: 30, puntuacion: 0.876 }, 0, "Clip")).toBe("Clip 1 · 0:00–0:30 · 0.88");
    expect(etiquetaClip({ id: "01JYYYYYYYYYYYYYYYYYYYYYYY", inicio_s: 65, fin_s: 92, puntuacion: null }, 2, "Clip")).toBe("Clip 3 · 1:05–1:32");
  });
  it("un clip editado con un estilo (sin puntuación: pipeline.ts) lo dice, para no confundirlo con el original (ensayo R3-11)", async () => {
    const { etiquetaClip } = await import("@/lib/pantallas-b");
    expect(etiquetaClip({ inicio_s: 0, fin_s: 54, puntuacion: null }, 0, "Clip", "editado", 2)).toBe("Clip 1 · 0:00–0:54 · editado 2");
    expect(etiquetaClip({ inicio_s: 0, fin_s: 54, puntuacion: null }, 0, "Clip", "editado")).toBe("Clip 1 · 0:00–0:54");
    expect(etiquetaClip({ inicio_s: 0, fin_s: 54, puntuacion: 65 }, 1, "Clip", "editado")).toBe("Clip 2 · 0:00–0:54 · 65");
  });
});

describe("A10: ids en bruto fuera de Logs", () => {
  it("acorta los ULID de una ruta a sus 5 últimos caracteres", async () => {
    const { acortarIds } = await import("@/lib/pantallas-b");
    expect(acortarIds("PUT /api/cuentas/01M9F5GDE6J3EW4PDSGHVRFJQ0")).toBe("PUT /api/cuentas/…RFJQ0");
    expect(acortarIds("POST /api/clips/01M9F5GDE6J3EW4PDSGHVRFJQ0/versiones")).toBe("POST /api/clips/…RFJQ0/versiones");
    expect(acortarIds("GET /api/sistema")).toBe("GET /api/sistema");
  });
});

describe("P5 · FR-011: ordenar los vídeos de la competencia", () => {
  const v = (id: string, vistas: number | null, veces: number | null) => ({ id, vistas, veces_sobre_media: veces });
  const lista = [v("A", 100, 2), v("B", null, 3), v("C", 900, null), v("D", 500, 0.5), v("E", 500, 2)];
  it("por veces sobre la media: descendente, los null al final y luego por id", async () => {
    const { ordenarVideos } = await import("@/lib/pantallas-b");
    expect(ordenarVideos(lista, "veces").map((x) => x.id)).toEqual(["B", "A", "E", "D", "C"]);
  });
  it("por vistas: descendente, los null al final y luego por id; no cambia la lista original", async () => {
    const { ordenarVideos } = await import("@/lib/pantallas-b");
    expect(ordenarVideos(lista, "vistas").map((x) => x.id)).toEqual(["C", "D", "E", "A", "B"]);
    expect(lista.map((x) => x.id)).toEqual(["A", "B", "C", "D", "E"]);
  });
});

describe("P5 · FR-013: transcribir un vídeo de la competencia", () => {
  const URL_REEL = "https://www.instagram.com/reel/abc/";
  type Llamada = { ruta: string; cuerpo: unknown };
  function falsos(respuestas: Record<string, unknown>) {
    const llamadas: Llamada[] = [];
    return {
      llamadas,
      deps: {
        llamar: async (ruta: string, o: { metodo?: string; cuerpo?: unknown } = {}) => {
          llamadas.push({ ruta, cuerpo: o.cuerpo });
          const r = respuestas[ruta] as { error?: unknown } | undefined;
          return (r && "error" in r ? { error: r.error, estado: 409 } : { datos: r, estado: 202 }) as never;
        },
      },
    };
  }

  it("sabe si un vídeo ya está transcrito y cuál es su bruto (por su enlace)", async () => {
    const { brutoDeVideo } = await import("@/lib/pantallas-b");
    const brutos = [
      { id: "B1", url: "https://otro", transcripcion_ruta: "brutos/B1/transcripcion.json" },
      { id: "B2", url: URL_REEL, transcripcion_ruta: null },
    ];
    expect(brutoDeVideo(brutos, URL_REEL)).toEqual({ id: "B2", transcrito: false });
    expect(brutoDeVideo([{ ...brutos[1], transcripcion_ruta: "brutos/B2/transcripcion.json" }], URL_REEL)).toEqual({ id: "B2", transcrito: true });
    expect(brutoDeVideo(brutos, "https://nada")).toBeNull();
    // si hay varios brutos con el mismo enlace, manda el transcrito
    expect(brutoDeVideo([...brutos, { id: "B3", url: URL_REEL, transcripcion_ruta: "x" }], URL_REEL)).toEqual({ id: "B3", transcrito: true });
  });

  // T16 (diseño 2026-12-18 §7.5): «Transcribir» pide el texto a ScrapeCreators por la ruta de contenido, sin bajar el reel.
  const VISTA = "/api/videos-competencia/V1/contenido/vista-previa";
  const CONTENIDO = "/api/videos-competencia/V1/contenido";
  const PREVIA = { coste_creditos: 1, llamadas_claude: 0, que_pasara: "1 crédito", que_pasara_en: "1 credit", avisos: [], avisos_en: [], token_confirmacion: "TOK", requiere_confirmacion_extra: false };
  const nuncaBaja = (llamadas: Llamada[]) => expect(llamadas.filter((l) => l.ruta === "/api/brutos" || l.ruta === "/api/transcripciones")).toEqual([]);

  it("sin texto: vista previa con accion texto, pide el sí y confirma con el token; nunca baja el reel", async () => {
    const { transcribirVideoCompetencia } = await import("@/lib/pantallas-b");
    const f = falsos({ [VISTA]: PREVIA, [CONTENIDO]: { de: "transcripcion" } });
    const vistas: unknown[] = [];
    const r = await transcribirVideoCompetencia("V1", { ...f.deps, confirmar: async (v) => { vistas.push(v); return { confirmarTope: false }; } });
    expect(r).toEqual({ ok: true, de: "transcripcion" });
    expect(vistas).toEqual([PREVIA]);
    expect(f.llamadas).toEqual([
      { ruta: VISTA, cuerpo: { accion: "texto" } },
      { ruta: CONTENIDO, cuerpo: { accion: "texto", confirmar: true, token_confirmacion: "TOK" } },
    ]);
    nuncaBaja(f.llamadas);
  });

  it("«Cancelar» no llama a contenido", async () => {
    const { transcribirVideoCompetencia } = await import("@/lib/pantallas-b");
    const f = falsos({ [VISTA]: PREVIA });
    expect(await transcribirVideoCompetencia("V1", { ...f.deps, confirmar: async () => null })).toEqual({ ok: false, cancelado: true });
    expect(f.llamadas.map((l) => l.ruta)).toEqual([VISTA]);
  });

  it("si se pasaría el tope y se confirma igual, manda confirmar_tope", async () => {
    const { transcribirVideoCompetencia } = await import("@/lib/pantallas-b");
    const f = falsos({ [VISTA]: { ...PREVIA, requiere_confirmacion_extra: true }, [CONTENIDO]: { de: "transcripcion" } });
    await transcribirVideoCompetencia("V1", { ...f.deps, confirmar: async () => ({ confirmarTope: true }) });
    expect(f.llamadas[1]!.cuerpo).toEqual({ accion: "texto", confirmar: true, token_confirmacion: "TOK", confirmar_tope: true });
  });

  it("sin coste (más de 2 minutos: el pie) no pide el sí y devuelve de: pie", async () => {
    const { transcribirVideoCompetencia } = await import("@/lib/pantallas-b");
    const f = falsos({ [VISTA]: { ...PREVIA, coste_creditos: 0, token_confirmacion: undefined }, [CONTENIDO]: { de: "pie" } });
    let pedido = false;
    expect(await transcribirVideoCompetencia("V1", { ...f.deps, confirmar: async () => { pedido = true; return { confirmarTope: false }; } })).toEqual({ ok: true, de: "pie" });
    expect(pedido).toBe(false);
    expect(f.llamadas[1]).toEqual({ ruta: CONTENIDO, cuerpo: { accion: "texto" } });
  });

  it("devuelve el error de la vista previa o de contenido y no sigue", async () => {
    const { transcribirVideoCompetencia } = await import("@/lib/pantallas-b");
    const confirmar = async () => ({ confirmarTope: false });
    const vista = falsos({ [VISTA]: { error: { codigo: "sin_clave", mensaje: "Falta la clave." } } });
    expect(await transcribirVideoCompetencia("V1", { ...vista.deps, confirmar })).toEqual({ ok: false, error: { codigo: "sin_clave", mensaje: "Falta la clave." } });
    expect(vista.llamadas).toHaveLength(1);
    const red = falsos({ [VISTA]: PREVIA, [CONTENIDO]: { error: { codigo: "sin_conexion", mensaje: "Sin conexión." } } });
    expect(await transcribirVideoCompetencia("V1", { ...red.deps, confirmar })).toEqual({ ok: false, error: { codigo: "sin_conexion", mensaje: "Sin conexión." } });
  });

  it("codifica el id del vídeo en la ruta", async () => {
    const { transcribirVideoCompetencia } = await import("@/lib/pantallas-b");
    const f = falsos({ "/api/videos-competencia/a%2Fb/contenido/vista-previa": PREVIA });
    await transcribirVideoCompetencia("a/b", { ...f.deps, confirmar: async () => null });
    expect(f.llamadas[0]!.ruta).toBe("/api/videos-competencia/a%2Fb/contenido/vista-previa");
  });

  it("regla 45 · códigos nuevos de los motores (sin_imagen, sin_conexion, opciones_invalidas) salen en inglés", async () => {
    const { errorDeResultado } = await import("@/lib/pantallas-b");
    for (const codigo of ["sin_imagen", "sin_conexion", "opciones_invalidas"]) {
      const en = errorDeResultado({ error: "Mensaje del motor en español.", codigo }, "en");
      expect(en, codigo).not.toBe("Mensaje del motor en español.");
      expect(en, codigo).not.toMatch(/[áéíóúñ¿¡]/i);
      // En español manda el mensaje del motor.
      expect(errorDeResultado({ error: "Mensaje del motor en español.", codigo }, "es")).toBe("Mensaje del motor en español.");
    }
  });

  it("video_corto en español deja el mensaje del motor, que da los segundos", async () => {
    const { errorDeResultado } = await import("@/lib/pantallas-b");
    const motor = "El vídeo dura 2.0 s y la huella necesita más de 3 s.";
    expect(errorDeResultado({ error: motor, codigo: "video_corto" }, "es")).toBe(motor);
  });
});

describe("P5 · FR-046: subir un bruto de más de 5 GB", () => {
  it("reconoce el 409 archivo_grande y prepara el reenvío con aceptar_grande", async () => {
    const { pideAceptarGrande, conAceptarGrande } = await import("@/lib/pantallas-b");
    expect(pideAceptarGrande({ codigo: "archivo_grande", mensaje: "pesa 6 GB" }, 409)).toBe(true);
    expect(pideAceptarGrande({ codigo: "sin_espacio", mensaje: "" }, 409)).toBe(false);
    expect(pideAceptarGrande({ codigo: "archivo_grande", mensaje: "" }, 400)).toBe(false);
    expect(pideAceptarGrande(undefined, 409)).toBe(false);
    expect(conAceptarGrande({ archivo: "/Users/a/enorme.mov" })).toEqual({ archivo: "/Users/a/enorme.mov", aceptar_grande: true });
  });
  it("saca los GB del mensaje de la API para el aviso traducido", async () => {
    const { gbDeMensaje } = await import("@/lib/pantallas-b");
    expect(gbDeMensaje("«enorme.mov» pesa 6.2 GB (más de 5 GB): tardará bastante")).toBe("6.2");
    expect(gbDeMensaje("otra cosa")).toBeNull();
  });
});

describe("P5 · repaso: cada fallo junto a su botón", () => {
  it("el de «Escribir guion» va junto al formulario del guion; los de transcribir y extraer, junto a sus botones", async () => {
    const { lugarDelFallo } = await import("@/lib/pantallas-b");
    expect(lugarDelFallo("guion")).toBe("guion");
    expect(lugarDelFallo("estructura")).toBe("acciones");
    expect(lugarDelFallo("transcribir")).toBe("acciones");
  });
});

describe("N4 · SC-003: «Cuántos clips» al recortar", () => {
  it("vacío manda {} (la duración decide); 1–20 manda max_clips; lo demás no vale", async () => {
    const { cuerpoRecortar } = await import("@/lib/pantallas-b");
    expect(cuerpoRecortar("")).toEqual({});
    expect(cuerpoRecortar("  ")).toEqual({});
    expect(cuerpoRecortar("10")).toEqual({ max_clips: 10 });
    expect(cuerpoRecortar(" 1 ")).toEqual({ max_clips: 1 });
    expect(cuerpoRecortar("20")).toEqual({ max_clips: 20 });
    expect(cuerpoRecortar("0")).toBeNull();
    expect(cuerpoRecortar("21")).toBeNull();
    expect(cuerpoRecortar("2.5")).toBeNull();
    expect(cuerpoRecortar("diez")).toBeNull();
  });
});

describe("N4 · FR-018: subir una carpeta", () => {
  it("con «Carpeta» manda { carpeta }; con «Enlace» solo un http(s); «Archivo» sigue como antes", async () => {
    const { cuerpoSubirBruto } = await import("@/lib/pantallas-b");
    expect(cuerpoSubirBruto(" /Users/a/brutos ", "carpeta")).toEqual({ carpeta: "/Users/a/brutos" });
    expect(cuerpoSubirBruto("  ", "carpeta")).toBeNull();
    expect(cuerpoSubirBruto("https://x.com/v.mp4", "enlace")).toEqual({ url: "https://x.com/v.mp4" });
    expect(cuerpoSubirBruto("/Users/a/b.mp4", "enlace")).toBeNull();
    expect(cuerpoSubirBruto("/Users/a/b.mp4", "archivo")).toEqual({ archivo: "/Users/a/b.mp4" });
    expect(cuerpoSubirBruto("https://x.com/v.mp4", "archivo")).toEqual({ url: "https://x.com/v.mp4" });
  });
  it("resume lo subido y los saltados de la respuesta de POST /api/brutos", async () => {
    const { resumenSubida } = await import("@/lib/pantallas-b");
    expect(resumenSubida({ bruto: { id: "B1" } })).toEqual({ subidos: 1, saltados: [] });
    expect(resumenSubida({ brutos: [{ id: "B1" }, { id: "B2" }], saltados: [{ nombre: "notas.txt", motivo: "No es un vídeo" }] })).toEqual({
      subidos: 2,
      saltados: [{ nombre: "notas.txt", motivo: "No es un vídeo" }],
    });
    expect(resumenSubida({ brutos: [], saltados: [{ nombre: "a.txt", motivo: "No es un vídeo" }, { nombre: 3, motivo: null }] })).toEqual({
      subidos: 0,
      saltados: [{ nombre: "a.txt", motivo: "No es un vídeo" }],
    });
    expect(resumenSubida({ trabajo_id: "T1" })).toBeNull();
    expect(resumenSubida(null)).toBeNull();
  });
});

describe("N4 · FR-018: motivos de los saltados en el idioma de la interfaz", () => {
  it("reconoce los motivos fijos de la API; los demás se enseñan tal cual", async () => {
    const { claveMotivoSaltado } = await import("@/lib/pantallas-b");
    expect(claveMotivoSaltado("No es un vídeo")).toBe("n4.motivo_no_video");
    expect(claveMotivoSaltado("Se suben como máximo 200 vídeos de una vez")).toBe("n4.motivo_maximo");
    expect(claveMotivoSaltado("No queda espacio en el disco")).toBeNull();
  });
});

describe("N4 · FR-013: chip «Transcrito» de un reel de la competencia", () => {
  it("lo decide video_competencia.transcripcion (no vacía) cuando la API la trae", async () => {
    const { reelTranscrito } = await import("@/lib/pantallas-b");
    const brutoSin = { id: "B1", transcrito: false };
    const brutoCon = { id: "B1", transcrito: true };
    expect(reelTranscrito({ transcripcion: "Hola a todos" }, brutoSin)).toBe(true);
    expect(reelTranscrito({ transcripcion: "   " }, brutoCon)).toBe(false);
    expect(reelTranscrito({ transcripcion: null }, brutoCon)).toBe(false);
    expect(reelTranscrito({ transcripcion: "Hola" }, null)).toBe(true);
  });
  it("si la API no trae el campo, usa el bruto descargado (lo de antes)", async () => {
    const { reelTranscrito } = await import("@/lib/pantallas-b");
    expect(reelTranscrito({}, { transcrito: true })).toBe(true);
    expect(reelTranscrito({}, { transcrito: false })).toBe(false);
    expect(reelTranscrito({}, null)).toBe(false);
  });
});

describe("N4 · fallo de una descarga: se puede subir el archivo a mano", () => {
  it("añade la ayuda al mensaje del fallo, con su punto", async () => {
    const { conAyudaDescarga } = await import("@/lib/pantallas-b");
    const ayuda = "Puedes descargarlo tú y subir el archivo.";
    expect(conAyudaDescarga("Enlace caído.", ayuda)).toBe("Enlace caído. Puedes descargarlo tú y subir el archivo.");
    expect(conAyudaDescarga("Enlace caído", ayuda)).toBe("Enlace caído. Puedes descargarlo tú y subir el archivo.");
    expect(conAyudaDescarga("  ", ayuda)).toBe(ayuda);
  });
});

describe("tituloBruto (hallazgo 4 del ensayo: nada de «original.mp4»)", () => {
  const base = { url: null, nombre: null, creado_en: "2026-12-11T19:05:00Z" };
  it("con enlace, el enlace; si no, el nombre del archivo que se subió", () => {
    expect(tituloBruto({ ...base, url: "https://youtu.be/x", nombre: "y.mp4" }, "es", "UTC")).toEqual({ texto: "https://youtu.be/x" });
    expect(tituloBruto({ ...base, nombre: "Entrevista enero.mov" }, "es", "UTC")).toEqual({ texto: "Entrevista enero.mov" });
  });
  it("los subidos antes de guardar el nombre: la fecha de subida, en el idioma de la interfaz", () => {
    expect(tituloBruto(base, "es", "UTC")).toEqual({ subido: "11 dic 2026, 19:05" });
    expect(tituloBruto(base, "en", "UTC")).toEqual({ subido: "11 Dec 2026, 19:05" });
  });
});

describe("fila del bruto en Vídeos (hallazgo 4)", () => {
  it("usa tituloBruto y ya no saca el nombre de la ruta interna", async () => {
    const fs = await import("node:fs");
    const fuente = fs.readFileSync(new URL("../../src/componentes/BVideos.tsx", import.meta.url), "utf8");
    expect(fuente).toMatch(/tituloBruto\(b, idioma\)/);
    expect(fuente).not.toMatch(/b\.ruta[^\n]*\.split\("\/"\)/);
  });
});
