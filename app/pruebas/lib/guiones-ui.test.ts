// Front fácil · Fase 3: lógica pura de la pantalla Guiones (redirección de /videos, «Grabar y editar», enlace pegado,
// tema opcional, foto del vídeo de origen y el botón único «Sacar el guion»).
import { describe, expect, it, vi } from "vitest";
import { destinoGuiones, guionDeGrabar, sacarGuion, segundosDeGuion, temaDelGuion, urlGrabar, videoDeEnlace, videoDeGuion, type FaseGuion } from "@/lib/guiones-ui";

describe("destinoGuiones", () => {
  it("?guion=<id> y #guiones de /videos van a /guiones; lo demás se queda", () => {
    expect(destinoGuiones("?guion=G 1", "#guiones")).toBe("/guiones?guion=G%201");
    expect(destinoGuiones("?guion=G2", "")).toBe("/guiones?guion=G2");
    expect(destinoGuiones("", "#guiones")).toBe("/guiones");
    expect(destinoGuiones("?bruto=B1", "")).toBeNull();
    expect(destinoGuiones("?guion=", "")).toBeNull();
  });
});

describe("urlGrabar / guionDeGrabar", () => {
  it("lleva a Editar (/versiones) y hace ida y vuelta con el id y el tema", () => {
    const url = urlGrabar({ id: "G1", tema: "Ventas & más" });
    expect(url.startsWith("/versiones?")).toBe(true);
    expect(guionDeGrabar(url.slice("/versiones".length))).toEqual({ id: "G1", tema: "Ventas & más" });
    expect(guionDeGrabar("?bruto=B1")).toBeNull();
  });
});

describe("segundosDeGuion", () => {
  it("estima la duración a ~2,5 palabras por segundo", () => {
    expect(segundosDeGuion("")).toBe(0);
    expect(segundosDeGuion("   ")).toBe(0);
    expect(segundosDeGuion(Array(95).fill("palabra").join(" "))).toBe(38);
    expect(segundosDeGuion("Nadie te cuenta\n esto  de vender")).toBe(3);
    expect(segundosDeGuion("hola")).toBe(1);
  });
});

describe("videoDeEnlace", () => {
  const videos = [{ id: "V1", url: "https://www.instagram.com/reel/ABC_1/" }, { id: "V2", url: "https://www.tiktok.com/@x/video/123" }];
  it("encuentra el reel por su código aunque el enlace cambie de forma", () => {
    expect(videoDeEnlace(videos, " https://instagram.com/p/ABC_1/?igsh=zz ")?.id).toBe("V1");
    expect(videoDeEnlace(videos, "https://www.instagram.com/reels/ABC_1")?.id).toBe("V1");
    expect(videoDeEnlace(videos, "https://m.tiktok.com/@y/video/123?lang=es")?.id).toBe("V2");
  });
  it("sin código o sin vídeo igual, null", () => {
    expect(videoDeEnlace(videos, "hola")).toBeNull();
    expect(videoDeEnlace(videos, "https://www.instagram.com/reel/OTRO/")).toBeNull();
  });
});

describe("temaDelGuion", () => {
  it("lo escrito; si no, el sugerido; si no, el nombre de la estructura", () => {
    expect(temaDelGuion(" mío ", { nombre: "E", tema_sugerido: "sug" })).toBe("mío");
    expect(temaDelGuion("  ", { nombre: "E", tema_sugerido: "sug" })).toBe("sug");
    expect(temaDelGuion("", { nombre: "E" })).toBe("E");
  });
});

describe("videoDeGuion", () => {
  it("guion → estructura → vídeo; sin estructura o sin vídeo, null", () => {
    const es = [{ id: "E1", video_competencia_id: "V1" }, { id: "E2", video_competencia_id: null }];
    const vs = [{ id: "V1" }];
    expect(videoDeGuion({ estructura_id: "E1" }, es, vs)?.id).toBe("V1");
    expect(videoDeGuion({ estructura_id: "E2" }, es, vs)).toBeNull();
    expect(videoDeGuion({ estructura_id: null }, es, vs)).toBeNull();
  });
});

describe("sacarGuion (un solo botón)", () => {
  const PREVIA = { coste_creditos: 1, que_pasara: "1 crédito", avisos: [], token_confirmacion: "TOK", requiere_confirmacion_extra: false };
  function deps(respuestas: Record<string, unknown>, si: { confirmarTope: boolean } | null = { confirmarTope: false }) {
    const llamadas: { ruta: string; cuerpo: unknown }[] = [];
    const fases: FaseGuion[] = [];
    const llamar = vi.fn(async (ruta: string, op?: { cuerpo?: unknown }) => {
      llamadas.push({ ruta, cuerpo: op?.cuerpo });
      const r = respuestas[ruta];
      return (r && typeof r === "object" && "error" in r ? { ...r, estado: 500 } : { datos: r, estado: 200 }) as never;
    });
    return { llamadas, fases, d: { llamar, confirmar: vi.fn(async () => si), alFase: (f: FaseGuion) => fases.push(f) } };
  }
  const BASE = "/api/videos-competencia/V1/contenido";
  const OK = { [`${BASE}/vista-previa`]: PREVIA, [BASE]: { de: "transcripcion" }, "/api/estructuras": { estructura: { id: "E1", nombre: "Lista", pasos: [], tema_sugerido: "Vender" } }, "/api/guiones": { guion: { id: "G1", texto: "Hola", version: 1 } } };

  it("sin transcribir: confirma el gasto, transcribe, extrae y escribe con el tema sugerido", async () => {
    const { llamadas, fases, d } = deps(OK);
    const r = await sacarGuion({ id: "V1", transcrito: false }, "", d);
    expect(r).toMatchObject({ ok: true, guion: { id: "G1" }, estructura: { id: "E1" } });
    expect(fases).toEqual(["transcribir", "estructura", "guion"]);
    expect(d.confirmar).toHaveBeenCalledOnce();
    expect(llamadas.map((l) => l.ruta)).toEqual([`${BASE}/vista-previa`, BASE, "/api/estructuras", "/api/guiones"]);
    expect(llamadas[1].cuerpo).toMatchObject({ confirmar: true, token_confirmacion: "TOK" });
    expect(llamadas[3].cuerpo).toEqual({ estructura_id: "E1", tema: "Vender" });
  });

  it("ya transcrito: no pide gasto ni llama a contenido", async () => {
    const { llamadas, fases, d } = deps(OK);
    await sacarGuion({ id: "V1", transcrito: true }, "Mi tema", d);
    expect(fases).toEqual(["estructura", "guion"]);
    expect(d.confirmar).not.toHaveBeenCalled();
    expect(llamadas.at(-1)!.cuerpo).toEqual({ estructura_id: "E1", tema: "Mi tema" });
  });

  it("«Cancelar» en el gasto para todo", async () => {
    const { llamadas, d } = deps(OK, null);
    expect(await sacarGuion({ id: "V1", transcrito: false }, "", d)).toEqual({ ok: false, cancelado: true });
    expect(llamadas.some((l) => l.ruta === BASE || l.ruta === "/api/estructuras")).toBe(false);
  });

  it("reel largo (de: pie) no sigue", async () => {
    const { d } = deps({ ...OK, [BASE]: { de: "pie" } });
    expect(await sacarGuion({ id: "V1", transcrito: false }, "", d)).toEqual({ ok: false, pie: true });
  });

  it("un fallo dice en qué fase fue", async () => {
    const { d } = deps({ ...OK, "/api/guiones": { error: { codigo: "claude_no_conectado", mensaje: "x" } } });
    expect(await sacarGuion({ id: "V1", transcrito: true }, "t", d)).toMatchObject({ ok: false, que: "guion", error: { codigo: "claude_no_conectado" } });
  });
});
