// F8 (Versiones v2): lógica pura del estudio (vídeo + chat con Claude). Contrato: GET /api/clips/:id/ediciones,
// GET /api/ediciones/:id, POST /api/ediciones/:id/chat y /cambios (diseño 2026-12-13 §7–§9).
import { describe, expect, it } from "vitest";
import { traducir } from "@/i18n/textos";
import { CLAVES_REPLICA } from "@/lib/edicion-cambios";
import {
  antesDespues,
  claveErrorChat,
  claveTextoClaude,
  claseInsignia,
  motivosDelError,
  muestraNoSePuede,
  recorteA40,
  contarHoy,
  describirCambio,
  edicionDelEstudio,
  edicionEnMarcha,
  horaLocal,
  hiloDelChat,
  leerDetalleEdicion,
  leerEstudio,
  masRapida,
  numeroCorto,
  posicionesCortes,
  resumenCalidad,
  textoArreglarCalidad,
  validarMensaje,
  validarPalabra,
} from "@/lib/estudio-vista";

const ed = (o: Record<string, unknown>) => ({ padre_id: null, origen: "estilo", pedido: null, estado: "hecha", clip_id: null, estilo: null, trabajo_id: null, creado_en: "2026-12-13T10:00:00Z", ...o });
const ESTUDIO = {
  clip_origen_id: "c0",
  ediciones: [
    ed({ id: "E1", numero: 1, clip_id: "c1", estilo: { id: "S1", nombre: "Maestria" } }),
    ed({ id: "E2", numero: 2, padre_id: "E1", origen: "chat", pedido: "Cambia la palabra", clip_id: "c2", creado_en: "2026-12-13T11:00:00Z", cambios: [{ op: "poner", clave: "cta.keyword", valor: "GRATIS" }] }),
    ed({ id: "E3", numero: 3, padre_id: "E2", origen: "cambio_directo", clip_id: "c3", creado_en: "2026-12-13T12:00:00Z", cambios_json: JSON.stringify([{ op: "recuperar_tramo", id: "c1" }]) }),
  ],
  chat: [
    { id: "M1", rol: "persona", texto: "Cambia la palabra", resultado: null, edicion_base_id: "E1", edicion_nueva_id: null, no_se_puede: [], creado_en: "2026-12-13T10:59:00Z" },
    { id: "M2", rol: "claude", texto: "Hecho.", resultado: "cambio", edicion_base_id: "E1", edicion_nueva_id: "E2", no_se_puede: [], creado_en: "2026-12-13T11:00:00Z" },
    { id: "M3", rol: "persona", texto: "Ponlo en amarillo", resultado: null, edicion_base_id: "E3", edicion_nueva_id: null, no_se_puede: [], creado_en: "2026-12-13T12:30:00Z" },
    { id: "M4", rol: "claude", texto: "Eso no.", resultado: "no_se_puede", edicion_base_id: "E3", edicion_nueva_id: null, no_se_puede: [{ que: "Amarillo", por_que: "Solo el color de la marca", alternativa: "Más palabras en verde" }], creado_en: "2026-12-13T12:31:00Z" },
  ],
};

describe("leerEstudio", () => {
  it("lee ediciones (orden por número) y chat (orden por fecha); los cambios salen de `cambios` o de `cambios_json`", () => {
    const e = leerEstudio(ESTUDIO)!;
    expect(e.clip_origen_id).toBe("c0");
    expect(e.ediciones.map((x) => x.id)).toEqual(["E1", "E2", "E3"]);
    expect(e.ediciones[1].cambios).toEqual([{ op: "poner", clave: "cta.keyword", valor: "GRATIS" }]);
    expect(e.ediciones[2].cambios).toEqual([{ op: "recuperar_tramo", id: "c1" }]);
    expect(e.ediciones[0].cambios).toBeNull();
    expect(e.chat.map((m) => m.id)).toEqual(["M1", "M2", "M3", "M4"]);
    expect(e.chat[3].no_se_puede[0].alternativa).toBe("Más palabras en verde");
  });
  it("descarta lo que no tiene forma y da null sin lista de ediciones", () => {
    expect(leerEstudio({})).toBeNull();
    expect(leerEstudio(null)).toBeNull();
    const e = leerEstudio({ clip_origen_id: "c0", ediciones: [{ id: "X" }, ed({ id: "E1", numero: 1 })], chat: [{ id: "M", rol: "otro", texto: "x" }, "basura"] })!;
    expect(e.ediciones.map((x) => x.id)).toEqual(["E1"]);
    expect(e.chat).toEqual([]);
    expect(leerEstudio({ ediciones: [], chat: null })!.chat).toEqual([]);
    // cambios_json roto: sin cambios, sin romper
    expect(leerEstudio({ ediciones: [ed({ id: "E1", numero: 1, cambios_json: "{no" })] })!.ediciones[0].cambios).toBeNull();
  });
});

describe("qué edición enseña el estudio", () => {
  const e = leerEstudio(ESTUDIO)!;
  it("la del clip de la dirección; si es el original, la más nueva hecha", () => {
    expect(edicionDelEstudio(e.ediciones, "c2")?.id).toBe("E2");
    expect(edicionDelEstudio(e.ediciones, "c0")?.id).toBe("E3");
    const conCola = [...e.ediciones, { ...e.ediciones[2], id: "E4", numero: 4, estado: "en_cola" as const, clip_id: null }];
    expect(edicionDelEstudio(conCola, "c0")?.id).toBe("E3");
    expect(edicionDelEstudio([], "c0")).toBeNull();
  });
  it("Antes = el clip de la edición padre (o el original si no hay padre); Después = el de la elegida", () => {
    expect(antesDespues(e, e.ediciones[2])).toEqual({ antes: "c2", antesNumero: 2, despues: "c3" });
    expect(antesDespues(e, e.ediciones[0])).toEqual({ antes: "c0", antesNumero: null, despues: "c1" });
  });
  it("la edición en marcha (en cola o en curso, con su trabajo)", () => {
    expect(edicionEnMarcha(e.ediciones)).toBeNull();
    const m = [...e.ediciones, { ...e.ediciones[2], id: "E4", numero: 4, estado: "en_curso" as const, clip_id: null, trabajo_id: "T4" }];
    expect(edicionEnMarcha(m)).toMatchObject({ id: "E4", numero: 4, trabajo_id: "T4" });
    expect(edicionEnMarcha([{ ...m[3], trabajo_id: null }])).toBeNull();
  });
});

describe("hilo del chat", () => {
  it("cada respuesta de Claude lleva su edición (número, cambios, padre para deshacer); los cambios directos salen como aviso", () => {
    const e = leerEstudio(ESTUDIO)!;
    const h = hiloDelChat(e);
    expect(h.map((x) => x.tipo)).toEqual(["persona", "claude", "directo", "persona", "claude"]);
    const c = h[1];
    if (c.tipo !== "claude") throw new Error();
    expect(c.edicion?.numero).toBe(2);
    expect(c.edicion?.cambios).toEqual([{ op: "poner", clave: "cta.keyword", valor: "GRATIS" }]);
    expect(c.padre).toMatchObject({ id: "E1", numero: 1, clip_id: "c1" });
    const d = h[2];
    if (d.tipo !== "directo") throw new Error();
    expect(d.edicion.numero).toBe(3);
    expect(d.padre?.numero).toBe(2);
    const n = h[4];
    if (n.tipo !== "claude") throw new Error();
    expect(n.edicion).toBeNull();
    expect(n.mensaje.no_se_puede).toHaveLength(1);
  });
});

describe("contador del día y tope", () => {
  it("cuenta los mensajes de la persona desde las 00:00 hora local", () => {
    const ahora = new Date(2026, 11, 13, 18, 0, 0);
    const hoy = new Date(2026, 11, 13, 0, 5).toISOString();
    const ayer = new Date(2026, 11, 12, 23, 55).toISOString();
    const chat = [
      { rol: "persona", creado_en: hoy },
      { rol: "claude", creado_en: hoy },
      { rol: "persona", creado_en: ayer },
      { rol: "persona", creado_en: hoy },
    ] as const;
    expect(contarHoy(chat, ahora)).toBe(2);
  });
  it("hora local HH:MM de reinicia_en; null si no es una fecha", () => {
    const d = new Date(2026, 11, 14, 0, 0, 0);
    expect(horaLocal(d.toISOString())).toBe("00:00");
    expect(horaLocal(new Date(2026, 11, 14, 9, 7).toISOString())).toBe("09:07");
    expect(horaLocal("mañana")).toBeNull();
    expect(horaLocal(undefined)).toBeNull();
  });
});

describe("errores del chat", () => {
  it("cada código tiene su texto; los demás usan el mensaje de la API", () => {
    expect(claveErrorChat("chat_en_curso")).toBe("v2.err.chat_en_curso");
    expect(claveErrorChat("edicion_en_curso")).toBe("v2.err.edicion_en_curso");
    expect(claveErrorChat("claude_no_conectado")).toBe("v2.err.claude_no_conectado");
    expect(claveErrorChat("cambio_invalido")).toBe("v2.err.cambio_invalido");
    expect(claveErrorChat("tope_chat")).toBe("v2.err.tope_chat");
    expect(claveErrorChat("respuesta_invalida")).toBe("v2.err.respuesta_invalida");
    expect(claveErrorChat("sin_conexion")).toBe("v2.err.sin_conexion");
    expect(claveErrorChat("no_encontrado")).toBe("v2.err.no_encontrado");
    expect(claveErrorChat("sin_segmentos")).toBe("v2.err.sin_segmentos"); // contrato regla 54: base sin montaje propio
    expect(claveErrorChat("error_red")).toBe("app.error_red");
    expect(claveErrorChat("datos_invalidos")).toBeNull();
  });
});

describe("caja de texto y palabra del cierre", () => {
  it("1–500 caracteres sin contar los espacios de los bordes", () => {
    expect(validarMensaje("  ")).toEqual({ ok: false, n: 0 });
    expect(validarMensaje(" hola ")).toEqual({ ok: true, n: 4 });
    expect(validarMensaje("x".repeat(500)).ok).toBe(true);
    expect(validarMensaje("x".repeat(501))).toEqual({ ok: false, n: 501 });
  });
  it("la palabra del cierre: una línea, 1–30", () => {
    expect(validarPalabra(" GRATIS ")).toBe("GRATIS");
    expect(validarPalabra("")).toBeNull();
    expect(validarPalabra("a\nb")).toBeNull();
    expect(validarPalabra("x".repeat(31))).toBeNull();
  });
});

describe("sugerencias gratis", () => {
  it("«Un poco más rápido»: +0,07 con tope 1,25; null si ya está al tope", () => {
    expect(masRapida(1)).toBe(1.07);
    expect(masRapida(1.14)).toBe(1.21);
    expect(masRapida(1.21)).toBe(1.25);
    expect(masRapida(1.25)).toBeNull();
    expect(masRapida(undefined)).toBe(1.07);
  });
});

describe("línea de tiempo", () => {
  it("cada corte en % del Reel; sin reloj del Reel, al borde (inicio o fin según dónde cae en el clip)", () => {
    const cortes = [
      { id: "c1", desde_clip: 12, hasta_clip: 12.6, desde_reel: 11.8, hasta_reel: 11.8 },
      { id: "c2", desde_clip: 30, hasta_clip: 31, desde_reel: 20, hasta_reel: 25 },
      { id: "c3", desde_clip: 0, hasta_clip: 2, desde_reel: null, hasta_reel: null },
      { id: "c4", desde_clip: 50, hasta_clip: 55, desde_reel: null, hasta_reel: null },
    ];
    const p = posicionesCortes(cortes, 40, 55);
    expect(p[0]).toMatchObject({ id: "c1", izquierda: 29.5, borde: null });
    expect(p[0].ancho).toBeGreaterThanOrEqual(1.2); // se ve aunque en el Reel ya no dure nada
    expect(p[1]).toMatchObject({ id: "c2", izquierda: 50, ancho: 12.5, borde: null });
    expect(p[2]).toMatchObject({ id: "c3", izquierda: 0, borde: "inicio" });
    expect(p[3]).toMatchObject({ id: "c4", borde: "fin" });
    expect(p[3].izquierda + p[3].ancho).toBeCloseTo(100);
  });
  it("sin duración del Reel, todos al borde sin romper", () => {
    const p = posicionesCortes([{ id: "c1", desde_clip: 1, hasta_clip: 2, desde_reel: 1, hasta_reel: 2 }], 0, 10);
    expect(Number.isFinite(p[0].izquierda)).toBe(true);
  });
});

describe("control de calidad", () => {
  const calidad = {
    semaforo: "ambar" as const,
    medidas: [
      { id: "silencios", valor: 0.3, estado: "verde" as const, texto_es: "Sin silencios", texto_en: "No silences", arreglo_es: "" },
      { id: "ritmo", valor: 2.6, estado: "ambar" as const, texto_es: "Ritmo 2,6", texto_en: "Pace 2.6", arreglo_es: "Sube la velocidad un poco" },
      { id: "gancho", valor: 0, estado: "rojo" as const, texto_es: "Sin gancho", texto_en: "No hook", arreglo_es: "Pon un texto de gancho en los 3 primeros segundos" },
      { id: "x", valor: null, estado: "sin_medir" as const, texto_es: "Sin medir", texto_en: "Not measured", arreglo_es: "Nada" },
    ],
  };
  it("resumen: verdes de las medidas medidas", () => {
    expect(resumenCalidad(calidad)).toEqual({ verdes: 1, total: 3, arreglables: 2 });
  });
  it("el texto para Claude lleva los arreglos de lo que no está en verde, y cabe en 500", () => {
    const t = textoArreglarCalidad(calidad);
    expect(t).toContain("Sube la velocidad un poco");
    expect(t).toContain("Pon un texto de gancho");
    expect(t).not.toContain("Nada");
    expect(t.length).toBeLessThanOrEqual(500);
    const largo = { ...calidad, medidas: Array.from({ length: 20 }, (_, i) => ({ ...calidad.medidas[2], id: `m${i}`, arreglo_es: "x".repeat(60) })) };
    expect(textoArreglarCalidad(largo).length).toBeLessThanOrEqual(500);
  });
  it("D7: las informativas no cuentan en «verdes de N» ni en lo que se pide arreglar", () => {
    const conInfo = { ...calidad, informativas: [
      { id: "quietud", valor: 5, estado: "ambar" as const, texto_es: "Ventana más quieta: 1,0–6,0 s.", texto_en: "Stillest", t: 1 },
      { id: "destellos", valor: 0, estado: "verde" as const, texto_es: "Sin destellos", texto_en: "No flashes", t: null },
    ] };
    expect(resumenCalidad(conInfo)).toEqual(resumenCalidad(calidad));
    expect(textoArreglarCalidad(conInfo)).toBe(textoArreglarCalidad(calidad));
  });
});

describe("leerDetalleEdicion", () => {
  it("lee lo editable, cortes, recorte, palabras y calidad; null sin id", () => {
    const d = leerDetalleEdicion({
      id: "E3", numero: 3, clip_origen_id: "c0", clip_id: "c3", estado: "hecha",
      editable: { "cta.keyword": "GRATIS", velocidad: 1.1 },
      cortes: [{ id: "c1", desde_clip: 1, hasta_clip: 2, desde_reel: null, hasta_reel: null }, { id: 5 }],
      recorte: { inicio_s: 10, fin_s: 60, min_inicio_s: 0, max_fin_s: 70 },
      duracion_reel_s: 42.5,
      palabras: [{ i: 0, t: 0.1, fin: 0.4, w: "Hola" }],
      calidad: { semaforo: "verde", medidas: [{ id: "a", valor: 1, estado: "verde", texto_es: "A", texto_en: "A", arreglo_es: "" }, { id: "roto" }] },
      video: "/api/clips/c3/video", poster: null,
    })!;
    expect(d.editable["cta.keyword"]).toBe("GRATIS");
    expect(d.velocidad).toBe(1.1);
    expect(d.cortes).toHaveLength(1);
    expect(d.recorte?.fin_s).toBe(60);
    expect(d.duracion_reel_s).toBe(42.5);
    expect(d.calidad?.medidas).toHaveLength(1);
    expect(leerDetalleEdicion({})).toBeNull();
    expect(leerDetalleEdicion({ id: "E", pistas: [{ id: "P1", nombre: "Lo-fi", duracion_s: 30 }, { id: 3 }, "x"] })!.pistas).toEqual([{ id: "P1", nombre: "Lo-fi" }]);
    expect(leerDetalleEdicion({ id: "E" })!.pistas).toEqual([]);
    expect(leerDetalleEdicion({ id: "E", calidad: "x" })!.calidad).toBeNull();
    expect(d.calidad?.informativas).toEqual([]); // calidades guardadas antes de D7 no las traen
    const info = leerDetalleEdicion({ id: "E", calidad: { semaforo: "verde", medidas: [], informativas: [
      { id: "quietud", valor: 4.2, estado: "ambar", texto_es: "Q", texto_en: "Q en", t: 1.5 }, { id: "x", estado: "rojo", texto_es: "no" }, "roto",
      { id: "primer_vistazo", valor: null, estado: "verde", texto_es: "V" },
    ] } })!.calidad!.informativas;
    expect(info).toEqual([
      { id: "quietud", valor: 4.2, estado: "ambar", texto_es: "Q", texto_en: "Q en", t: 1.5 },
      { id: "primer_vistazo", valor: null, estado: "verde", texto_es: "V", texto_en: "V", t: null },
    ]);
    expect(leerDetalleEdicion({ id: "E" })!.velocidad).toBe(1);
  });
});

describe("describir un cambio (lista de cambios de cada edición)", () => {
  it("cada operación con su clave de texto y sus datos", () => {
    expect(describirCambio({ op: "poner", clave: "cta.keyword", valor: "GRATIS" }, "es")).toEqual({ clave: "v2.cambio.cta.keyword", valor: "GRATIS" });
    expect(describirCambio({ op: "poner", clave: "velocidad", valor: 1.07 }, "es")).toEqual({ clave: "v2.cambio.velocidad", valor: "1,07×" });
    expect(describirCambio({ op: "anadir", clave: "captions.highlight", valores: ["100", "dólares"] }, "es")).toEqual({ clave: "v2.cambio.anadir.captions.highlight", valor: "100, dólares" });
    expect(describirCambio({ op: "quitar_tramo", desde_s: 11.8, hasta_s: 12.4 }, "es")).toEqual({ clave: "v2.cambio.quitar_tramo", valor: "11,8 s → 12,4 s" });
    expect(describirCambio({ op: "quitar_tramo", desde_s: 11.8, hasta_s: 12.4 }, "en")).toEqual({ clave: "v2.cambio.quitar_tramo", valor: "11.8 s → 12.4 s" });
    expect(describirCambio({ op: "recuperar_tramo", id: "c1" }, "es")).toEqual({ clave: "v2.cambio.recuperar_tramo", valor: "" });
    expect(describirCambio({ op: "recorte", inicio_s: 12, fin_s: 55 }, "es")).toEqual({ clave: "v2.cambio.recorte", valor: "0:12 → 0:55" });
    expect(describirCambio({ op: "anadir_apoyo", t_s: 8.5, dur_s: 2, stock: "pixabay:7" }, "es")).toEqual({ clave: "v2.cambio.anadir_apoyo_stock", valor: "8,5 s" });
    expect(describirCambio({ op: "anadir_apoyo", t_s: 8, dur_s: 2, bruto_id: "B", desde_s: 0 }, "en")).toEqual({ clave: "v2.cambio.anadir_apoyo", valor: "8 s" });
    expect(describirCambio({ op: "cambiar_apoyo", id: "b0", stock: "pixabay:7" }, "es")).toEqual({ clave: "v2.cambio.cambiar_apoyo_stock", valor: "" });
    expect(describirCambio({ op: "poner", clave: "rara", valor: "x" }, "es")).toEqual({ clave: "v2.cambio.otro", valor: "rara: x" });
    expect(describirCambio({ op: "poner_par", clave: "captions.fix", de: "aki", a: "aquí" }, "es")).toEqual({ clave: "v2.cambio.otro", valor: "captions.fix: aki → aquí" });
  });
  it("F11: cada clave nueva tiene su etiqueta en los dos idiomas y un valor legible", () => {
    for (const clave of CLAVES_REPLICA) {
      const d = describirCambio({ op: "poner", clave, valor: null }, "es");
      expect(d.clave, clave).toBe(`v2.cambio.${clave}`);
      expect(traducir("es", d.clave), clave).not.toBe(traducir("en", d.clave));
    }
    const es = (c: Record<string, unknown>) => {
      const d = describirCambio(c as never, "es");
      return `${traducir("es", d.clave)}: ${d.valor}`;
    };
    const en = (c: Record<string, unknown>) => {
      const d = describirCambio(c as never, "en");
      return `${traducir("en", d.clave)}: ${d.valor}`;
    };
    expect(es({ op: "poner", clave: "hook.words", valor: 5 })).toBe("Palabras del gancho: 5");
    expect(es({ op: "poner", clave: "hook.dur", valor: 1.5 })).toBe("Duración del gancho: 1,5 s");
    expect(es({ op: "poner", clave: "hook.style", valor: "box" })).toBe("Estilo del gancho: en caja");
    expect(es({ op: "poner", clave: "hook", valor: null })).toBe("Gancho: fuera");
    expect(en({ op: "poner", clave: "hook", valor: null })).toBe("Hook: off");
    expect(es({ op: "poner", clave: "transitions.kinds", valor: ["whip", "flash"] })).toBe("Transiciones: barrido, destello");
    expect(en({ op: "poner", clave: "transitions.kinds", valor: ["whip", "flash"] })).toBe("Transitions: whip pan, flash");
    expect(es({ op: "poner", clave: "transitions.intro", valor: null })).toBe("Transición del principio: fuera");
    expect(es({ op: "poner", clave: "look.caption.size", valor: 110 })).toBe("Tamaño del subtítulo: 110 px");
    expect(es({ op: "poner", clave: "look.caption.anim", valor: "type" })).toBe("Animación del subtítulo: palabra a palabra");
    expect(es({ op: "poner", clave: "presenter.face_y", valor: 700 })).toBe("Altura de la cara: 700 px");
    expect(es({ op: "poner", clave: "presenter.auto.zoom", valor: 1.2 })).toBe("Zoom automático: 1,2×");
    expect(es({ op: "poner", clave: "audio.sfx", valor: "propios" })).toBe("Efectos de sonido: propios");
    expect(en({ op: "poner", clave: "audio.sfx", valor: "propios" })).toBe("Sound effects: our own");
    expect(es({ op: "poner", clave: "audio.riser", valor: true })).toBe("Subida antes del cierre: sí");
    expect(en({ op: "poner", clave: "audio.pop", valor: false })).toBe("Pop on keywords: no");
    // Música de la marca (diseño 2026-12-14, parte B).
    expect(es({ op: "poner", clave: "musica.pista", valor: "01ABC" })).toBe("Música de fondo: puesta");
    expect(es({ op: "poner", clave: "musica.pista", valor: null })).toBe("Música de fondo: fuera");
    expect(en({ op: "poner", clave: "musica.pista", valor: "01ABC" })).toBe("Background music: on");
    expect(es({ op: "poner", clave: "musica.volumen", valor: 20 })).toBe("Volumen de la música: 20 %");
    expect(en({ op: "poner", clave: "musica.volumen", valor: 20 })).toBe("Music volume: 20%");
    // Revisión F11: con la lista de pistas, la etiqueta dice el nombre; sin ella (o si se borró), «puesta».
    const pistas = [{ id: "01ABC", nombre: "Trap suave" }];
    expect(describirCambio({ op: "poner", clave: "musica.pista", valor: "01ABC" }, "es", pistas).valor).toBe("«Trap suave»");
    expect(describirCambio({ op: "poner", clave: "musica.pista", valor: "01ABC" }, "en", pistas).valor).toBe("“Trap suave”");
    expect(describirCambio({ op: "poner", clave: "musica.pista", valor: "OTRA" }, "es", pistas).valor).toBe("puesta");
  });
  it("números cortos según idioma", () => {
    expect(numeroCorto(11.8, "es")).toBe("11,8");
    expect(numeroCorto(12, "es")).toBe("12");
    expect(numeroCorto(1.25, "en")).toBe("1.25");
  });
});

describe("revisión v2: estudio", () => {
  it("leerEstudio lee hoy { usados, tope } (tope del chat POR MARCA); sin él, null", () => {
    expect(leerEstudio({ ...ESTUDIO, hoy: { usados: 7, tope: 40 } })!.hoy).toEqual({ usados: 7, tope: 40 });
    expect(leerEstudio(ESTUDIO)!.hoy).toBeNull();
    expect(leerEstudio({ ...ESTUDIO, hoy: { usados: "x" } })!.hoy).toBeNull();
  });

  it("leerDetalleEdicion lee min_fin_s del recorte", () => {
    const d = leerDetalleEdicion({ id: "E", recorte: { inicio_s: 10, fin_s: 60, min_inicio_s: 0, min_fin_s: 50, max_fin_s: 70 } })!;
    expect(d.recorte).toEqual({ inicio_s: 10, fin_s: 60, min_inicio_s: 0, min_fin_s: 50, max_fin_s: 70 });
  });

  it("«Déjalo en 40 s»: un recorte por el final que deja el Reel en ~40 s; null si ya dura 40 s o menos, o si no cabe en el recorte", () => {
    const det = (o: Record<string, unknown>) => leerDetalleEdicion({ id: "E", editable: { velocidad: 1.1 }, duracion_reel_s: 45, recorte: { inicio_s: 10, fin_s: 60, min_inicio_s: 0, min_fin_s: 50, max_fin_s: 70 }, ...o })!;
    // 5 s de Reel de más × 1,1 = 5,5 s del clip.
    expect(recorteA40(det({}))).toEqual({ op: "recorte", inicio_s: 10, fin_s: 54.5 });
    expect(recorteA40(det({ duracion_reel_s: 40 }))).toBeNull();
    expect(recorteA40(det({ duracion_reel_s: 40.3 }))).toBeNull(); // ya está en ~40 s
    expect(recorteA40(det({ duracion_reel_s: 55 }))).toBeNull(); // haría falta adelantar el fin 16,5 s: más de 10 s
    expect(recorteA40(det({ duracion_reel_s: null }))).toBeNull();
    expect(recorteA40(det({ recorte: null }))).toBeNull();
    expect(recorteA40(det({ recorte: { inicio_s: 10, fin_s: 60, min_inicio_s: 0, max_fin_s: 70 } }))).toBeNull(); // sin min_fin_s
    expect(recorteA40(det({ recorte: { inicio_s: 50, fin_s: 60, min_inicio_s: 40, min_fin_s: 50, max_fin_s: 70 }, duracion_reel_s: 42 }))).toBeNull(); // el clip quedaría < 8 s
    expect(recorteA40(null)).toBeNull();
  });

  it("motivos del 422 en el idioma activo (motivo_en en inglés; si falta, el español)", () => {
    const motivos = [{ indice: 0, motivo: "Hola", motivo_en: "Hello" }, { indice: 1, motivo: "Solo" }, "roto", { indice: 2 }];
    expect(motivosDelError(motivos, "es")).toEqual(["Hola", "Solo"]);
    expect(motivosDelError(motivos, "en")).toEqual(["Hello", "Solo"]);
    expect(motivosDelError(undefined, "en")).toEqual([]);
  });

  it("mensajes de Claude que guarda el servidor: en inglés, invalido y error salen de textos; en español, el texto guardado", () => {
    const m = (resultado: string | null) => ({ id: "M", rol: "claude" as const, texto: "Claude no ha devuelto un cambio válido.", resultado: resultado as never, edicion_base_id: null, edicion_nueva_id: null, no_se_puede: [], creado_en: "" });
    expect(claveTextoClaude(m("invalido"), "en")).toBe("v2.est.claude_invalido");
    expect(claveTextoClaude(m("error"), "en")).toBe("v2.est.claude_error");
    expect(claveTextoClaude(m("invalido"), "es")).toBeNull();
    expect(claveTextoClaude(m("cambio"), "en")).toBeNull();
    expect(claveTextoClaude(m(null), "en")).toBeNull();
  });

  it("el chip «No se puede todavía» solo sale si la lista no está vacía", () => {
    const m = (resultado: string | null, no_se_puede: unknown[]) => ({ resultado, no_se_puede }) as never;
    expect(muestraNoSePuede(m("no_se_puede", []))).toBe(false);
    expect(muestraNoSePuede(m(null, []))).toBe(false);
    expect(muestraNoSePuede(m("no_se_puede", [{ que: "a", por_que: "b" }]))).toBe(true);
  });
});

describe("insignia «N de M en verde» (maqueta: 5 de 7 con un rojo → ámbar)", () => {
  it("sigue a la cuenta, no al peor valor: todas verdes → ok; la mitad o más → aviso; menos → mal", () => {
    expect(claseInsignia({ verdes: 13, total: 13 })).toBe("ok");
    expect(claseInsignia({ verdes: 12, total: 13 })).toBe("aviso");
    expect(claseInsignia({ verdes: 5, total: 7 })).toBe("aviso");
    expect(claseInsignia({ verdes: 2, total: 4 })).toBe("aviso");
    expect(claseInsignia({ verdes: 1, total: 3 })).toBe("mal");
    expect(claseInsignia({ verdes: 0, total: 0 })).toBe("gris");
  });
});

describe("objeto 3D del gancho en la lista de cambios", () => {
  it("en inglés, el nombre del objeto sale traducido", () => {
    expect(describirCambio({ op: "poner", clave: "hook.objeto", valor: "monedas" } as never, "en").valor).toBe("coins");
    expect(describirCambio({ op: "poner", clave: "hook.objeto", valor: "monedas" } as never, "es").valor).toBe("monedas");
  });
  it("los 18 objetos 3D tienen su nombre en inglés", async () => {
    const { OBJETOS_3D } = await import("@/lib/graficos-reglas");
    for (const o of OBJETOS_3D) expect(describirCambio({ op: "poner", clave: "hook.objeto", valor: o } as never, "en").valor).not.toBe(o);
  });
});
