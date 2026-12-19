// T5 (diseño 2026-12-18 §3, §5, §6 y §8): la búsqueda «más honda» en la cola. Hasta 3 páginas (crédito anotado antes de
// cada una), TikTok con 1 página `latest` de referencia para la mediana, fotos de pago para los reels nuevos sin vídeo,
// y la ruta que encola (202) con 409 si ya hay una búsqueda de esa cuenta. Fetch y motor falsos: ni red ni créditos.
import { describe, it, expect, beforeEach, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import type Database from "better-sqlite3";
import { prepararApp, peticion, cookieDe, params } from "../ayuda";
import * as sesion from "@/app/api/sesion/route";
import * as competencia from "@/app/api/competencia/route";
import * as previa from "@/app/api/competencia/[id]/buscar/vista-previa/route";
import * as buscar from "@/app/api/competencia/[id]/buscar/route";
import * as unaCuenta from "@/app/api/competencia/[id]/route";
import * as videosRuta from "@/app/api/videos-competencia/route";
import { olvidarTokens } from "@/lib/confirmacion";
import { buscarReels, borrarCompetencia, ejecutarBusqueda, leerCompetencia, FOTOS_PAGO_MAX, PAGINAS_POR_BUSQUEDA } from "@/lib/competencia";
import { guardarClave } from "@/lib/conexiones";
import { colaDeLaApp, leerTrabajo } from "@/lib/trabajos";
import { fetchFalso } from "@/integraciones/comun/fetch-falso";
import type { Grabada } from "@/integraciones/comun/http";

// Motor «descargar» (modo fotogramas) falso: «video» si trae video_url (salvo las que contienen «falla»), si no «imagen».
const motor = vi.hoisted(() => ({ items: [] as { id: string; video_url: string | null; imagen_url: string | null }[][] }));
vi.mock("@/lib/motores", async (original) => {
  const m = await original<typeof import("@/lib/motores")>();
  return {
    ...m,
    ejecutarMotor: async (p: { motor: string; trabajo_id: string; subcarpeta?: string; opciones?: Record<string, unknown> }) => {
      if (p.motor !== "descargar" || p.opciones?.modo !== "fotogramas") throw new Error(`motor no previsto: ${p.motor}`);
      const items = p.opciones.items as { id: string; video_url: string | null; imagen_url: string | null }[];
      motor.items.push(items);
      const carpeta = path.join(process.env.MCLIPS_DATOS!, "trabajos", p.trabajo_id, p.subcarpeta ?? "");
      fs.mkdirSync(path.join(carpeta, "salida"), { recursive: true });
      const fotogramas: Record<string, string | null> = {};
      for (const it of items) {
        const origen = it.video_url && !it.video_url.includes("falla") ? "video" : it.imagen_url ? "imagen" : null;
        fotogramas[it.id] = origen;
        if (origen) fs.writeFileSync(path.join(carpeta, "salida", `competencia-${it.id}.jpg`), `jpg ${origen}`);
      }
      return { estado: "ok", archivos: [], datos: { fotogramas }, avisos: [], tiempos_s: {}, carpeta };
    },
  };
});

let db: Database.Database;
let datos: string;
let cookie: string;
let ids: { marca_id: string; persona_id: string };
let cuenta: string;
const CLAVE = "sc_clave_de_prueba_honda_1234";

beforeEach(async () => {
  ({ db, datos } = prepararApp());
  olvidarTokens();
  motor.items = [];
  cookie = cookieDe(await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: "ana@ejemplo.com", contrasena: "contrasena-larga" } })));
  ids = { marca_id: (db.prepare("SELECT id FROM marca").get() as { id: string }).id, persona_id: (db.prepare("SELECT id FROM persona").get() as { id: string }).id };
  cuenta = await crearCuenta("instagram", "rival_uno");
  guardarClave(db, ids, "scrapecreators", CLAVE);
});

async function crearCuenta(red: string, usuario: string): Promise<string> {
  return (await (await competencia.POST(peticion("POST", "/api/competencia", { cookie, cuerpo: { red, usuario } }))).json()).cuenta.id;
}

const gastados = () => (db.prepare("SELECT COALESCE(SUM(creditos),0) n FROM credito_gasto WHERE servicio = 'scrapecreators'").get() as { n: number }).n;
const hace = (dias: number) => Math.floor(Date.now() / 1000) - dias * 86400;
const ok = (cuerpo: unknown): Grabada => ({ _origen: "prueba", status: 200, cuerpo });
const videoDe = (id: string) => db.prepare("SELECT * FROM video_competencia WHERE id_externo = ?").get(id) as Record<string, unknown> | undefined;
const cuentaDe = (id = cuenta) => leerCompetencia(db, ids.marca_id, id)!;

/** Reel de Instagram como lo trae la respuesta real (dentro de `media`). */
function reel(code: string, vistas: number, o: { video?: boolean; dias?: number } = {}) {
  return {
    media: {
      code,
      play_count: vistas,
      taken_at: hace(o.dias ?? 10),
      ...(o.video === false ? {} : { video_versions: [{ url: `https://scontent.cdninstagram.com/v/${code}.mp4` }] }),
      image_versions2: { candidates: [{ url: `https://scontent.cdninstagram.com/i/${code}.jpg` }] },
    },
  };
}
const paginaIG = (items: unknown[], siguiente?: string) => ok({ items, ...(siguiente ? { paging_info: { max_id: siguiente } } : {}) });
const postIG = (url: URL, sufijo = "") => ok({ data: { xdt_shortcode_media: { video_url: `https://scontent.cdninstagram.com/pagado/${url.searchParams.get("url")!.split("/").at(-2)}${sufijo}.mp4` } } });

function aweme(id: string, vistas: number, o: { video?: boolean } = {}) {
  return {
    aweme_id: id,
    desc: `vídeo ${id}`,
    create_time: hace(10),
    statistics: { play_count: vistas, digg_count: 1, comment_count: 1 },
    video: { duration: 30000, ...(o.video === false ? {} : { play_addr: { url_list: [`https://v16.tiktokcdn.com/${id}.mp4`] } }), origin_cover: { url_list: [`https://p16.tiktokcdn.com/${id}.jpg`] } },
  };
}
const paginaTT = (lista: unknown[], cursor: number, mas: boolean) => ok({ aweme_list: lista, max_cursor: cursor, has_more: mas });

/** Busca directo (sin cola) con el fetch falso. */
const buscarCon = (responder: (m: string, u: URL) => Grabada, o: { confirmarTope?: boolean; id?: string } = {}) => {
  const f = fetchFalso(responder);
  return { f, r: buscarReels(db, ids, cuentaDe(o.id), { fetch: f.fetch, simular: false, confirmarTope: o.confirmarTope ?? true }) };
};

describe("Instagram: hasta 3 páginas", () => {
  it("3 páginas con cursor = 3 créditos, cada uno anotado antes de su petición", async () => {
    const antes: number[] = [];
    const { f, r } = buscarCon((_m, u) => {
      antes.push(gastados());
      const max = u.searchParams.get("max_id");
      if (!max) return paginaIG([reel("A1", 100), reel("A2", 200)], "c2");
      if (max === "c2") return paginaIG([reel("B1", 300)], "c3");
      return paginaIG([reel("C1", 400)], "c4");
    });
    const res = await r;
    expect(PAGINAS_POR_BUSQUEDA).toBe(3);
    expect(f.llamadas.map((l) => l.url.searchParams.get("max_id"))).toEqual([null, "c2", "c3"]);
    expect(antes).toEqual([1, 2, 3]);
    expect(res).toMatchObject({ paginas: 3, creditos: 3, nuevos: 4, actualizados: 0, fotos_pagadas: 0, incompleta: false });
    expect(gastados()).toBe(3);
  });

  it("para en la 2 si no hay siguiente", async () => {
    const { f, r } = buscarCon((_m, u) => (u.searchParams.get("max_id") ? paginaIG([reel("B1", 300)]) : paginaIG([reel("A1", 100)], "c2")));
    expect(await r).toMatchObject({ paginas: 2, creditos: 2 });
    expect(f.llamadas).toHaveLength(2);
  });

  it("una página sin ids nuevos corta (y se cobra, porque ya se pidió)", async () => {
    const { f, r } = buscarCon(() => paginaIG([reel("A1", 100)], "otra"));
    expect(await r).toMatchObject({ paginas: 2, nuevos: 1 });
    expect(f.llamadas).toHaveLength(2);
    expect((db.prepare("SELECT COUNT(*) n FROM video_competencia").get() as { n: number }).n).toBe(1);
  });

  it("falla la página 3: quedan las de la 1 y la 2 e incompleta", async () => {
    const { r } = buscarCon((_m, u) => {
      const max = u.searchParams.get("max_id");
      if (!max) return paginaIG([reel("A1", 100)], "c2");
      if (max === "c2") return paginaIG([reel("B1", 300)], "c3");
      return { _origen: "prueba", status: 500, cuerpo: { error: "caído" } };
    });
    const res = await r;
    expect(res).toMatchObject({ incompleta: true, paginas: 2, creditos: 3, nuevos: 2 });
    expect(videoDe("A1")).toBeTruthy();
    expect(videoDe("B1")).toBeTruthy();
    expect(cuentaDe().ultima_busqueda_en).toEqual(expect.any(String));
  });

  it("una página > 1 sin reels legibles es el fin, no un error", async () => {
    const { r } = buscarCon((_m, u) => (u.searchParams.get("max_id") ? ok({ items: [] }) : paginaIG([reel("A1", 100)], "c2")));
    expect(await r).toMatchObject({ incompleta: false, paginas: 1, creditos: 2 });
  });

  it("rellena id_externo, texto, publicado_en, likes y comentarios", async () => {
    const item = reel("A1", 100);
    Object.assign(item.media, { like_count: 7, comment_count: 3, caption: { text: "x".repeat(2500) } });
    await buscarCon(() => paginaIG([item])).r;
    const v = videoDe("A1")!;
    expect(v).toMatchObject({ likes: 7, comentarios: 3, publicado_en: expect.any(String) });
    expect((v.texto as string).length).toBe(2000);
  });

  it("mediana y recálculo de un vídeo viejo con la media nueva", async () => {
    await buscarCon(() => paginaIG([reel("A1", 100), reel("A2", 200), reel("A3", 300)])).r;
    expect(cuentaDe().media_vistas).toBe(200);
    expect(videoDe("A3")!.veces_sobre_media).toBe(1.5);
    // Otra búsqueda trae solo reels nuevos: la mediana sale de TODOS los vivos de la cuenta y el viejo se recalcula.
    await buscarCon(() => paginaIG([reel("N1", 1000), reel("N2", 2000)])).r;
    expect(cuentaDe().media_vistas).toBe(300); // 100, 200, 300, 1000, 2000
    expect(videoDe("A1")!.veces_sobre_media).toBe(0.33);
    expect(videoDe("N2")!.veces_sobre_media).toBe(6.67);
  });

  it("un reel repetido en dos cuentas no rompe la búsqueda", async () => {
    await buscarCon(() => paginaIG([reel("COLAB", 100), reel("A1", 50)])).r;
    const otra = await crearCuenta("instagram", "rival_dos");
    const res = await buscarCon(() => paginaIG([reel("COLAB", 150), reel("B1", 70)]), { id: otra }).r;
    expect(res).toMatchObject({ nuevos: 1, actualizados: 1 });
    expect(videoDe("COLAB")!.vistas).toBe(150);
    expect((db.prepare("SELECT COUNT(*) n FROM video_competencia").get() as { n: number }).n).toBe(3);
  });

  it("escribe ultima_busqueda_en al terminar y no cambia al transcribir", async () => {
    expect(cuentaDe().ultima_busqueda_en).toBeNull();
    await buscarCon(() => paginaIG([reel("A1", 100)])).r;
    const fecha = cuentaDe().ultima_busqueda_en;
    expect(fecha).toEqual(expect.any(String));
    db.prepare("UPDATE video_competencia SET transcripcion = 'hola', actualizado_en = '2099-01-01' WHERE id_externo = 'A1'").run();
    expect(cuentaDe().ultima_busqueda_en).toBe(fecha);
  });

  it("402 en la página 1 → sin_creditos con su mensaje en inglés; nada guardado", async () => {
    const e = await buscarCon(() => ({ _origen: "prueba", status: 402, cuerpo: {} })).r.catch((x) => x);
    expect(e.codigo).toBe("sin_creditos");
    expect(e.mensaje_en).toMatch(/credits/i);
    expect((db.prepare("SELECT COUNT(*) n FROM video_competencia").get() as { n: number }).n).toBe(0);
    expect(cuentaDe().ultima_busqueda_en).toBeNull();
  });

  it("403 «age restricted» con credits_charged 0 → aviso de restricción de edad (es y en) y el crédito no cuenta", async () => {
    const cuerpo = { success: true, credits_remaining: 1245, credits_charged: 0, error: "forbidden", errorStatus: 403, message: "Profile is age restricted" };
    const e = await buscarCon(() => ({ _origen: "prueba", status: 403, cuerpo })).r.catch((x) => x);
    expect(e.codigo).toBe("cuenta_restringida");
    expect(e.message).toMatch(/restricción de edad/);
    expect(e.mensaje_en).toMatch(/age restriction/i);
    expect(gastados()).toBe(0);
  });

  it("otro 403 sigue siendo sin_permiso y el crédito queda apuntado (no dice que no cobró)", async () => {
    const e = await buscarCon(() => ({ _origen: "prueba", status: 403, cuerpo: { message: "Forbidden" } })).r.catch((x) => x);
    expect(e.codigo).toBe("sin_permiso");
    expect(gastados()).toBe(1);
  });
});

it("cuenta borrada mientras esperaba en la cola: código propio (no el de clips) con mensaje_en", async () => {
  borrarCompetencia(db, ids.marca_id, cuenta);
  const e = await ejecutarBusqueda(db, { trabajo_id: "t-x", marca_id: ids.marca_id, avisar: () => {} }, { dominio: { cuenta_competencia_id: cuenta } }).catch((x) => x);
  expect(e.codigo).toBe("cuenta_borrada");
  expect(e.mensaje_en).toMatch(/competitor account/);
  expect(gastados()).toBe(0);
});

describe("TikTok: página de referencia `latest` y populares", () => {
  let tt: string;
  beforeEach(async () => {
    tt = await crearCuenta("tiktok", "rival_tt");
  });

  it("la página 1 va con sort_by=latest y la 2 y la 3 con popular (la 2 sin cursor, la 3 con el suyo)", async () => {
    const { f, r } = buscarCon((_m, u) => {
      if (u.searchParams.get("sort_by") === "latest") return paginaTT([aweme("L1", 10000), aweme("L2", 9000), aweme("L3", 11000)], 111, false);
      return u.searchParams.get("max_cursor") ? paginaTT([aweme("P3", 900000)], 333, true) : paginaTT([aweme("P2", 1000000)], 222, true);
    }, { id: tt });
    const res = await r;
    expect(f.llamadas.map((l) => [l.url.searchParams.get("sort_by"), l.url.searchParams.get("max_cursor")])).toEqual([
      ["latest", null],
      ["popular", null],
      ["popular", "222"],
    ]);
    // La mediana es la de la referencia (10 000), no la de todos: los populares salen «Viral» (≥ 3).
    expect(cuentaDe(tt).media_vistas).toBe(10000);
    expect(videoDe("P2")!.veces_sobre_media).toBe(100);
    expect(res.virales).toBe(2);
    expect(res.creditos).toBe(3);
  });

  it("has_more false en populares corta", async () => {
    const { f, r } = buscarCon((_m, u) => (u.searchParams.get("sort_by") === "latest" ? paginaTT([aweme("L1", 10)], 1, true) : paginaTT([aweme("P2", 99)], 2, false)), { id: tt });
    expect(await r).toMatchObject({ paginas: 2 });
    expect(f.llamadas).toHaveLength(2);
  });

  it("sin página de referencia legible: error como página 1 y la media anterior queda intacta", async () => {
    db.prepare("UPDATE cuenta_competencia SET media_vistas = 1234 WHERE id = ?").run(tt);
    const e = await buscarCon(() => ok({ aweme_list: [{ sin: "id" }] }), { id: tt }).r.catch((x) => x);
    expect(e.codigo).toBe("respuesta_inesperada");
    expect(e.mensaje_en).toEqual(expect.any(String));
    expect(cuentaDe(tt).media_vistas).toBe(1234);
  });

  it("referencia vacía (aweme_list []): la media anterior queda intacta y los populares se miden con ella", async () => {
    db.prepare("UPDATE cuenta_competencia SET media_vistas = 1000 WHERE id = ?").run(tt);
    const { r } = buscarCon((_m, u) => (u.searchParams.get("sort_by") === "latest" ? paginaTT([], 1, false) : paginaTT([aweme("P2", 5000)], 2, false)), { id: tt });
    await r;
    expect(cuentaDe(tt).media_vistas).toBe(1000);
    expect(videoDe("P2")!.veces_sobre_media).toBe(5);
  });

  it("vídeo sin play_addr: foto de pago con /v2/tiktok/video", async () => {
    const { f, r } = buscarCon((_m, u) => {
      if (u.pathname === "/v2/tiktok/video") return ok({ aweme_detail: { video: { play_addr: { url_list: ["https://v16.tiktokcdn.com/pagado.mp4"] } } } });
      return u.searchParams.get("sort_by") === "latest" ? paginaTT([aweme("L1", 10, { video: false })], 1, false) : paginaTT([], 0, false);
    }, { id: tt });
    expect(await r).toMatchObject({ fotos_pagadas: 1 });
    expect(f.llamadas.some((l) => l.url.pathname === "/v2/tiktok/video")).toBe(true);
    expect(videoDe("L1")).toMatchObject({ fotograma_origen: "video", creditos_gastados: 1 });
  });
});

describe("fotos de pago (reels nuevos sin vídeo en el listado)", () => {
  it("2 reels nuevos sin vídeo = 2 créditos anotados antes, fotograma real y 1 crédito en cada reel", async () => {
    const antes: number[] = [];
    const { r } = buscarCon((_m, u) => {
      if (u.pathname === "/v1/instagram/post") {
        antes.push(gastados());
        return postIG(u);
      }
      return paginaIG([reel("SV1", 500, { video: false }), reel("SV2", 400, { video: false }), reel("CV", 300)]);
    });
    const res = await r;
    expect(antes).toEqual([2, 3]);
    expect(res).toMatchObject({ paginas: 1, fotos_pagadas: 2, creditos: 3, portadas: 0 });
    expect(videoDe("SV1")).toMatchObject({ fotograma_origen: "video", creditos_gastados: 1 });
    expect(videoDe("CV")).toMatchObject({ fotograma_origen: "video", creditos_gastados: 0 });
    // El motor recibe la URL pagada para los que no traían vídeo.
    expect(motor.items[0].find((x) => x.id === videoDe("SV1")!.id)?.video_url).toMatch(/pagado\/SV1/);
  });

  it("si el cliente rechaza la foto antes de pedirla, no se cuenta como pagada ni en el reel", async () => {
    const raro = reel("RARO", 500, { video: false });
    (raro.media as Record<string, unknown>).url = "https://otro.example/reel/RARO/";
    const res = await buscarCon((_m, u) => (u.pathname === "/v1/instagram/post" ? postIG(u) : paginaIG([raro, reel("SV1", 400, { video: false })]))).r;
    expect(res).toMatchObject({ fotos_pagadas: 1, creditos: 2 });
    expect(gastados()).toBe(2);
    expect(db.prepare("SELECT creditos_gastados c FROM video_competencia WHERE url = ?").get("https://otro.example/reel/RARO/")).toEqual({ c: 0 });
    expect(videoDe("SV1")).toMatchObject({ creditos_gastados: 1 });
  });

  it("un reel ya guardado sin vídeo no se paga otra vez", async () => {
    const responder = (_m: string, u: URL) => (u.pathname === "/v1/instagram/post" ? postIG(u) : paginaIG([reel("SV1", 500, { video: false })]));
    await buscarCon(responder).r;
    const res = await buscarCon(responder).r;
    expect(res.fotos_pagadas).toBe(0);
    expect(videoDe("SV1")!.creditos_gastados).toBe(1);
  });

  it("con 40 nuevos sin vídeo solo se pagan 36, los más vistos", async () => {
    const pagados: string[] = [];
    const items = Array.from({ length: 40 }, (_, i) => reel(`R${String(i).padStart(2, "0")}`, (i + 1) * 100, { video: false }));
    const res = await buscarCon((_m, u) => {
      if (u.pathname === "/v1/instagram/post") {
        pagados.push(u.searchParams.get("url")!.split("/").at(-2)!);
        return postIG(u);
      }
      return paginaIG(items);
    }).r;
    expect(FOTOS_PAGO_MAX).toBe(36);
    expect(res).toMatchObject({ fotos_pagadas: 36, creditos: 37 });
    expect(pagados).not.toContain("R00");
    expect(pagados).not.toContain("R03");
    expect(pagados[0]).toBe("R39");
  });

  it("tope a 3 sin confirmar_tope: paga hasta el tope y el resto se queda con la portada", async () => {
    db.prepare("UPDATE marca SET tope_creditos_mes = 3").run();
    const res = await buscarCon(
      (_m, u) => (u.pathname === "/v1/instagram/post" ? postIG(u) : paginaIG([reel("SV1", 500, { video: false }), reel("SV2", 400, { video: false }), reel("SV3", 300, { video: false })])),
      { confirmarTope: false },
    ).r;
    expect(res).toMatchObject({ fotos_pagadas: 2, fotos_paradas_por_tope: 1, portadas: 1, creditos: 3 });
    expect(gastados()).toBe(3);
    expect(videoDe("SV3")).toMatchObject({ fotograma_origen: "imagen", creditos_gastados: 0 });
  });

  it("falla la descarga del vídeo pagado → portada; falla la petición de pago → no tumba al resto", async () => {
    const res = await buscarCon((_m, u) => {
      if (u.pathname === "/v1/instagram/post") {
        if (u.searchParams.get("url")!.includes("ROTO")) return { _origen: "prueba", status: 500, cuerpo: {} };
        return postIG(u, "-falla");
      }
      return paginaIG([reel("SV1", 500, { video: false }), reel("ROTO", 400, { video: false })]);
    }).r;
    expect(res).toMatchObject({ fotos_pagadas: 2, creditos: 3, portadas: 2 });
    expect(videoDe("SV1")).toMatchObject({ fotograma_origen: "imagen", creditos_gastados: 1 });
    expect(videoDe("ROTO")).toMatchObject({ fotograma_origen: "imagen", creditos_gastados: 1 });
  });
});

describe("rutas: vista previa y 202 + cola", () => {
  const pedirPrevia = (id = cuenta) => previa.POST(peticion("POST", `/api/competencia/${id}/buscar/vista-previa`, { cookie }), params({ id }));
  const confirmar = (cuerpo: object, id = cuenta) => buscar.POST(peticion("POST", `/api/competencia/${id}/buscar`, { cookie, cuerpo }), params({ id }));

  it("vista previa: 3 + hasta 36, coste_max 39 y coste_estimado 3 la primera vez y 3 + X la siguiente", async () => {
    const v = await (await pedirPrevia()).json();
    expect(v).toMatchObject({ coste_creditos: 3, fotos_max: 36, coste_max: 39, coste_estimado: 3, paginas_max: 3, requiere_confirmacion_extra: false });
    expect(v.que_pasara).toMatch(/de 3 a 39 créditos/);
    expect(v.que_pasara).toMatch(/Lo normal: 3/);
    expect(v.que_pasara_en).toMatch(/3 to 39 credits/);
    // Simulación: la grabada trae 1 reel sin vídeo → 1 foto pagada.
    const r = await confirmar({ confirmar: true, token_confirmacion: v.token_confirmacion });
    expect(r.status).toBe(202);
    const { trabajo_id } = await r.json();
    await colaDeLaApp(db).esperarVacia();
    const t = leerTrabajo(db, ids.marca_id, trabajo_id)!;
    expect(t.estado).toBe("hecho");
    expect(t.resultado).toMatchObject({ fotos_pagadas: 1, paginas: 2, creditos: 3 });
    const w = await (await pedirPrevia()).json();
    expect(w.coste_estimado).toBe(4);
    expect(w.que_pasara).toMatch(/La última vez fueron 4/);
  });

  it("estadoTope con el máximo (39): un tope de 20 pide confirmar_tope", async () => {
    db.prepare("UPDATE marca SET tope_creditos_mes = 20").run();
    const v = await (await pedirPrevia()).json();
    expect(v.requiere_confirmacion_extra).toBe(true);
    const r = await confirmar({ confirmar: true, token_confirmacion: v.token_confirmacion });
    expect(r.status).toBe(409);
    expect((await r.json()).error.codigo).toBe("tope_alcanzado");
    expect(gastados()).toBe(0);
  });

  it("sin clave: 400 síncrono ya en la vista previa (antes de la caja de créditos), no encola ni gasta", async () => {
    db.prepare("DELETE FROM conexion").run();
    process.env.MCLIPS_SIMULAR = "0";
    try {
      const v = await pedirPrevia();
      expect(v.status).toBe(400);
      expect((await v.json()).error).toMatchObject({ codigo: "sin_clave", mensaje_en: expect.any(String) });
      const r = await confirmar({ confirmar: true, token_confirmacion: "x" });
      expect(r.status).toBe(400);
      const { error } = await r.json();
      expect(error.codigo).toBe("sin_clave");
      expect(error.mensaje_en).toEqual(expect.any(String));
    } finally {
      process.env.MCLIPS_SIMULAR = "1";
    }
    expect((db.prepare("SELECT COUNT(*) n FROM trabajo").get() as { n: number }).n).toBe(0);
    expect(gastados()).toBe(0);
  });

  it("doble POST de la misma cuenta: 409 busqueda_en_curso (el segundo token sigue valiendo)", async () => {
    process.env.MCLIPS_SIMULAR = "0";
    const fetchAntes = globalThis.fetch;
    const pendientes: (() => void)[] = [];
    globalThis.fetch = (async () => {
      await new Promise<void>((r) => pendientes.push(r));
      return new Response(JSON.stringify({ items: [reel("A1", 100)] }), { status: 200, headers: { "content-type": "application/json" } });
    }) as typeof fetch;
    try {
      const a = await (await pedirPrevia()).json();
      const b = await (await pedirPrevia()).json();
      expect((await confirmar({ confirmar: true, token_confirmacion: a.token_confirmacion })).status).toBe(202);
      const r = await confirmar({ confirmar: true, token_confirmacion: b.token_confirmacion });
      expect(r.status).toBe(409);
      expect((await r.json()).error).toMatchObject({ codigo: "busqueda_en_curso", mensaje_en: expect.any(String) });
      // Otra cuenta sí puede buscar a la vez.
      const otra = await crearCuenta("instagram", "rival_dos");
      const c = await (await pedirPrevia(otra)).json();
      expect((await confirmar({ confirmar: true, token_confirmacion: c.token_confirmacion }, otra)).status).toBe(202);
      const reloj = setInterval(() => pendientes.splice(0).forEach((r) => r()), 5);
      await colaDeLaApp(db).esperarVacia();
      clearInterval(reloj);
    } finally {
      globalThis.fetch = fetchAntes;
      process.env.MCLIPS_SIMULAR = "1";
    }
  });

  it("borrar la cuenta con su búsqueda en marcha: 409 busqueda_en_curso; la búsqueda acaba bien y la cuenta sigue", async () => {
    process.env.MCLIPS_SIMULAR = "0";
    const fetchAntes = globalThis.fetch;
    const pendientes: (() => void)[] = [];
    globalThis.fetch = (async () => {
      await new Promise<void>((r) => pendientes.push(r));
      return new Response(JSON.stringify({ items: [reel("A1", 100)] }), { status: 200, headers: { "content-type": "application/json" } });
    }) as typeof fetch;
    try {
      const v = await (await pedirPrevia()).json();
      const { trabajo_id } = await (await confirmar({ confirmar: true, token_confirmacion: v.token_confirmacion })).json();
      while (!pendientes.length) await new Promise((r) => setTimeout(r, 5)); // ya pidiendo la página 1: en_curso
      const r = await unaCuenta.DELETE(peticion("DELETE", `/api/competencia/${cuenta}`, { cookie }), params({ id: cuenta }));
      expect(r.status).toBe(409);
      expect((await r.json()).error).toMatchObject({ codigo: "busqueda_en_curso", mensaje_en: expect.any(String) });
      const reloj = setInterval(() => pendientes.splice(0).forEach((x) => x()), 5);
      await colaDeLaApp(db).esperarVacia();
      clearInterval(reloj);
      expect(leerTrabajo(db, ids.marca_id, trabajo_id)!.estado).toBe("hecho");
      expect(leerCompetencia(db, ids.marca_id, cuenta)).not.toBeNull();
    } finally {
      globalThis.fetch = fetchAntes;
      process.env.MCLIPS_SIMULAR = "1";
    }
  });

  it("un vídeo vivo de una cuenta ya borrada no sale en GET /api/videos-competencia", async () => {
    const v = await (await pedirPrevia()).json();
    await confirmar({ confirmar: true, token_confirmacion: v.token_confirmacion });
    await colaDeLaApp(db).esperarVacia();
    db.prepare("UPDATE cuenta_competencia SET eliminado_en = '2026-12-02T00:00:00Z' WHERE id = ?").run(cuenta); // vídeos zombi de antes
    const lista = await (await videosRuta.GET(peticion("GET", "/api/videos-competencia", { cookie }))).json();
    expect(lista.videos).toEqual([]);
  });

  it("los fotogramas acaban en datos/posteres/ y el vídeo lista su fotograma_url", async () => {
    const v = await (await pedirPrevia()).json();
    await confirmar({ confirmar: true, token_confirmacion: v.token_confirmacion });
    await colaDeLaApp(db).esperarVacia();
    const f = db.prepare("SELECT id, fotograma_origen FROM video_competencia ORDER BY id").all() as { id: string; fotograma_origen: string }[];
    expect(f.length).toBe(2);
    for (const x of f) {
      expect(x.fotograma_origen).toBe("video");
      expect(fs.existsSync(path.join(datos, "posteres", `competencia-${x.id}.jpg`))).toBe(true);
    }
  });
});
