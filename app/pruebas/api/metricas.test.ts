import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { prepararApp, peticion, cookieDe } from "../ayuda";
import * as sesion from "@/app/api/sesion/route";
import * as metricas from "@/app/api/metricas/route";
import * as leerAhora from "@/app/api/metricas/leer-ahora/route";
import * as ganadores from "@/app/api/ganadores/route";
import { calcularGanadores, percentil, leerMetricasAhora, UMBRAL_PEGANDO } from "@/lib/metricas";
import { guardarClave } from "@/lib/conexiones";
import { fetchFalso } from "@/integraciones/comun/fetch-falso";
import { crearClienteZernio } from "@/integraciones/zernio/cliente";
import { nuevoId } from "@/lib/ulid";
import analiticasGrabadas from "@/integraciones/zernio/grabadas/analiticas.json";
import type Database from "better-sqlite3";

let db: Database.Database;
let cookie: string;
let ids: { marca_id: string; persona_id: string };
let cuenta: string;

const AHORA = new Date("2026-12-10T12:00:00.000Z");
const hace = (horas: number) => new Date(AHORA.getTime() - horas * 3_600_000).toISOString().replace(/\.\d+Z$/, "Z");

// Las rutas (p. ej. POST /api/ganadores) usan el reloj real: se fija a AHORA para que las «menos de 48 h» no dependan
// del día en que se pasa la prueba (el 12-dic falló la de A6). Solo Date; los temporizadores siguen siendo reales.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(AHORA);
});
afterEach(() => {
  vi.useRealTimers();
});

beforeEach(async () => {
  ({ db } = prepararApp());
  cookie = cookieDe(await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: "ana@ejemplo.com", contrasena: "contrasena-larga" } })));
  ids = { marca_id: (db.prepare("SELECT id FROM marca").get() as { id: string }).id, persona_id: (db.prepare("SELECT id FROM persona").get() as { id: string }).id };
  cuenta = nuevoId();
  db.prepare("INSERT INTO cuenta_social (id, marca_id, persona_id, red, usuario, zernio_cuenta_id, creado_en, actualizado_en) VALUES (?, ?, ?, 'instagram', 'x', 'Z1', 'a', 'a')").run(cuenta, ids.marca_id, ids.persona_id);
});

/** Publicación ya publicada, con su versión (huella propia) y, si se da, una lectura de vistas. */
function publicacion(o: { publicada_hace_h: number; vistas?: number; lectura_hace_h?: number; zernio?: string | null; huella?: string; estado?: "pendiente" | "publicada"; cuenta_id?: string }): string {
  const bruto = nuevoId(), clip = nuevoId(), v = nuevoId(), p = nuevoId();
  const t = "2026-12-01T00:00:00Z";
  db.prepare("INSERT INTO bruto (id, marca_id, persona_id, origen, creado_en, actualizado_en) VALUES (?, ?, ?, 'archivo', ?, ?)").run(bruto, ids.marca_id, ids.persona_id, t, t);
  db.prepare("INSERT INTO clip (id, marca_id, persona_id, bruto_id, inicio_s, fin_s, creado_en, actualizado_en) VALUES (?, ?, ?, ?, 0, 30, ?, ?)").run(clip, ids.marca_id, ids.persona_id, bruto, t, t);
  db.prepare("INSERT INTO version (id, marca_id, persona_id, clip_id, formato, huella_dhash, limpio, creado_en, actualizado_en) VALUES (?, ?, ?, ?, 'vertical_completo', ?, 1, ?, ?)").run(v, ids.marca_id, ids.persona_id, clip, o.huella ?? `["${p.slice(-16).toLowerCase()}","1234567890abcdef"]`, t, t);
  db.prepare("INSERT INTO publicacion (id, marca_id, persona_id, version_id, cuenta_social_id, tipo, estado, zernio_post_id, publicada_en, creado_en, actualizado_en) VALUES (?, ?, ?, ?, ?, 'trial', ?, ?, ?, ?, ?)").run(p, ids.marca_id, ids.persona_id, v, o.cuenta_id ?? cuenta, o.estado ?? "publicada", o.zernio === undefined ? `Z${p}` : o.zernio, o.estado === "pendiente" ? null : hace(o.publicada_hace_h), t, t);
  if (o.vistas !== undefined) {
    const l = hace(o.lectura_hace_h ?? 0);
    db.prepare("INSERT INTO metrica (id, marca_id, persona_id, publicacion_id, leida_en, vistas, creado_en, actualizado_en) VALUES (?, ?, ?, ?, ?, ?, ?, ?)").run(nuevoId(), ids.marca_id, ids.persona_id, p, l, o.vistas, l, l);
  }
  return p;
}

describe("métricas", () => {
  it("sin publicaciones no hay nada que leer", async () => {
    const r = await leerAhora.POST(peticion("POST", "/api/metricas/leer-ahora", { cookie }));
    expect(await r.json()).toEqual({ lecturas: 0, sin_datos: [], actualizadas: 0, retiradas: [], a_cero: [] });
  });

  it("lee de Zernio (grabado), guarda la lectura y deja la retención como no disponible; lo que Zernio no trae va a sin_datos", async () => {
    const buena = publicacion({ publicada_hace_h: 5, zernio: "65f1c0a9e2b5af0012ab34cd" });
    const rara = publicacion({ publicada_hace_h: 5, zernio: "NO-ESTA-EN-ZERNIO" });
    const j = await (await leerAhora.POST(peticion("POST", "/api/metricas/leer-ahora", { cookie }))).json();
    expect(j).toEqual({ lecturas: 1, sin_datos: [rara], actualizadas: 0, retiradas: [], a_cero: [] });
    const l = (await (await metricas.GET(peticion("GET", `/api/metricas?publicacion=${buena}`, { cookie }))).json()).metricas;
    expect(l).toHaveLength(1);
    expect(l[0]).toMatchObject({ publicacion_id: buena, vistas: 14800, likes: 342, comentarios: 28, compartidos: 12, guardados: 45, retencion: null });
    expect((await (await metricas.GET(peticion("GET", `/api/metricas?publicacion=${rara}`, { cookie }))).json()).metricas).toEqual([]);
  });

  it("simulado: dos posts creados en Zernio (cada uno con su id) reciben cada uno su lectura grabada", async () => {
    const zernio = crearClienteZernio({ simular: true });
    const pedido = { cuentaId: "Z1", texto: "t", videoUrl: "u", trial: null, claveIdempotencia: "k" };
    const [ida, idb] = [(await zernio.crearPublicacion(pedido)).postId!, (await zernio.crearPublicacion(pedido)).postId!];
    expect(ida).not.toBe(idb);
    const a = publicacion({ publicada_hace_h: 5, zernio: ida });
    const b = publicacion({ publicada_hace_h: 4, zernio: idb });
    const j = await (await leerAhora.POST(peticion("POST", "/api/metricas/leer-ahora", { cookie }))).json();
    expect(j).toEqual({ lecturas: 2, sin_datos: [], actualizadas: 0, retiradas: [], a_cero: [] });
    for (const p of [a, b]) {
      const l = (await (await metricas.GET(peticion("GET", `/api/metricas?publicacion=${p}`, { cookie }))).json()).metricas;
      expect(l).toHaveLength(1);
      expect(l[0]).toMatchObject({ vistas: 14800, likes: 342, comentarios: 28, compartidos: 12, guardados: 45 });
    }
  });

  it("sin simulación: sin clave no pide nada; con clave la manda por cabecera y el fallo del servicio no deja lecturas", async () => {
    publicacion({ publicada_hace_h: 5, zernio: "65f1c0a9e2b5af0012ab34cd" });
    const f = fetchFalso(() => ({ _origen: "p", status: 500, cuerpo: {} }));
    const sin = await leerMetricasAhora(db, ids, { fetch: f.fetch, simular: false }).catch((x) => x);
    expect(sin.codigo).toBe("sin_clave");
    expect(f.llamadas).toHaveLength(0);
    guardarClave(db, ids, "zernio", "zk_clave_de_prueba_9999");
    const e = await leerMetricasAhora(db, ids, { fetch: f.fetch, simular: false }).catch((x) => x);
    expect(e.codigo).toBeTruthy();
    expect(f.llamadas[0].cabeceras.authorization).toBe("Bearer zk_clave_de_prueba_9999");
    expect((db.prepare("SELECT COUNT(*) n FROM metrica").get() as { n: number }).n).toBe(0);
  });
});

describe("P3-1 (regla 41): sin la clave de Zernio, métricas da el mismo sin_clave que Publicar, con mensaje_en", () => {
  it("al leer analíticas y al mirar las pendientes; y por la ruta leer-ahora", async () => {
    const f = fetchFalso(() => ({ _origen: "p", status: 500, cuerpo: {} }));
    publicacion({ publicada_hace_h: 5, zernio: "Z-PUB" });
    const a = await leerMetricasAhora(db, ids, { fetch: f.fetch, simular: false }).catch((x) => x);
    expect(a).toMatchObject({ codigo: "sin_clave", message: "Falta la clave de Zernio. Añádela en Ajustes → Conexiones.", mensaje_en: "The Zernio key is missing. Add it in Settings → Connections." });
    db.prepare("DELETE FROM publicacion").run();
    publicacion({ publicada_hace_h: 1, estado: "pendiente", zernio: "Z-PEND" });
    const b = await leerMetricasAhora(db, ids, { fetch: f.fetch, simular: false }).catch((x) => x);
    expect(b).toMatchObject({ codigo: "sin_clave", mensaje_en: a.mensaje_en });
    expect(f.llamadas).toHaveLength(0);
    const antes = process.env.MCLIPS_SIMULAR;
    process.env.MCLIPS_SIMULAR = "0";
    try {
      const r = await leerAhora.POST(peticion("POST", "/api/metricas/leer-ahora", { cookie }));
      expect(r.status).toBe(400);
      expect((await r.json()).error).toMatchObject({ codigo: "sin_clave", mensaje_en: a.mensaje_en });
    } finally {
      process.env.MCLIPS_SIMULAR = antes;
    }
  });
});

describe("H28: tope de páginas de analíticas", () => {
  /** Zernio falso: cada página de GET /v1/analytics trae 50 posts (ninguno nuestro) o los que se digan. */
  function analiticas(porPagina: (pagina: number) => number) {
    return fetchFalso((_m, url) => {
      const pagina = Number(url.searchParams.get("page") ?? 1);
      const posts = Array.from({ length: porPagina(pagina) }, (_, i) => ({ _id: `OTRO-${pagina}-${i}`, analytics: { views: 1 } }));
      return { _origen: "prueba", status: 200, cuerpo: { posts, pagination: { page: pagina, limit: 50 } } };
    });
  }
  const avisos = () => db.prepare("SELECT texto FROM error_app WHERE sitio = 'metricas.leer'").all() as { texto: string }[];

  it("si llega a 10 páginas llenas sin cubrir el rango, lo deja en Logs (no en silencio)", async () => {
    guardarClave(db, ids, "zernio", "zk_clave_de_prueba_9999");
    const p = publicacion({ publicada_hace_h: 5, zernio: "NO-LLEGA" });
    const f = analiticas(() => 50);
    const r = await leerMetricasAhora(db, ids, { fetch: f.fetch, simular: false, ahora: AHORA });
    expect(f.llamadas.filter((l) => l.url.pathname.endsWith("/v1/analytics"))).toHaveLength(10); // R3-11: antes va la consulta de Reels borrados
    expect(r.sin_datos).toEqual([p]);
    const a = avisos();
    expect(a).toHaveLength(1);
    expect(a[0].texto).toMatch(/10 páginas/);
  });

  it("si la última página no está llena, no hay aviso", async () => {
    guardarClave(db, ids, "zernio", "zk_clave_de_prueba_9999");
    publicacion({ publicada_hace_h: 5, zernio: "NO-LLEGA" });
    const f = analiticas((pagina) => (pagina < 3 ? 50 : 7));
    await leerMetricasAhora(db, ids, { fetch: f.fetch, simular: false, ahora: AHORA });
    expect(f.llamadas.filter((l) => l.url.pathname.endsWith("/v1/analytics"))).toHaveLength(3);
    expect(avisos()).toHaveLength(0);
  });
});

describe("regla 37: publicaciones que se quedan en «pendiente»", () => {
  const estadoDe = (id: string) => db.prepare("SELECT estado, publicada_en, error_id FROM publicacion WHERE id = ?").get(id) as { estado: string; publicada_en: string | null; error_id: string | null };
  /** Zernio falso: GET /v1/posts devuelve `posts` (forma supuesta, NO VERIFICADA) y GET /v1/analytics, la grabada. */
  function zernioFalso(posts: Record<string, unknown>[]) {
    return fetchFalso((_m, url) =>
      url.pathname.endsWith("/v1/posts")
        ? { _origen: "prueba", status: 200, cuerpo: { posts, pagination: { page: 1, limit: 50, pages: 1 } } }
        : (analiticasGrabadas as never),
    );
  }

  it("H43 (simulado): una programada (el post de crear-post-programada.json) pasa a publicada cuando ya pasó su hora; antes, no", async () => {
    // P3-4: el cliente simulado da a cada programada el id «<id de la grabada>@<su hora>» y decide él por la hora.
    const ID = "65f1c0a9e2b5af0012ab34ce";
    const pasadaEn = new Date(Date.now() - 3_600_000).toISOString();
    const futuraEn = new Date(Date.now() + 24 * 3_600_000).toISOString();
    const pasada = publicacion({ publicada_hace_h: 1, estado: "pendiente", zernio: `${ID}@${pasadaEn}` });
    db.prepare("UPDATE publicacion SET publicada_en = ? WHERE id = ?").run(pasadaEn, pasada);
    const futura = publicacion({ publicada_hace_h: 1, estado: "pendiente", zernio: `${ID}@${futuraEn}` });
    db.prepare("UPDATE publicacion SET publicada_en = ? WHERE id = ?").run(futuraEn, futura);
    const j = await (await leerAhora.POST(peticion("POST", "/api/metricas/leer-ahora", { cookie }))).json();
    expect(j.actualizadas).toBe(1);
    expect(estadoDe(pasada)).toMatchObject({ estado: "publicada", publicada_en: pasadaEn.replace(/\.\d+Z$/, "Z") }); // la hora se guarda sin milisegundos
    expect(estadoDe(futura).estado).toBe("pendiente");
  });

  it("H43: fuera de simulación ese mismo id no se da por publicado si Zernio no lo trae", async () => {
    guardarClave(db, ids, "zernio", "zk_clave_de_prueba_9999");
    const p = publicacion({ publicada_hace_h: 1, estado: "pendiente", zernio: "65f1c0a9e2b5af0012ab34ce" });
    db.prepare("UPDATE publicacion SET publicada_en = ? WHERE id = ?").run(new Date(Date.now() - 3_600_000).toISOString(), p);
    const r = await leerMetricasAhora(db, ids, { fetch: zernioFalso([]).fetch, simular: false });
    expect(r.actualizadas).toBe(0);
    expect(estadoDe(p).estado).toBe("pendiente");
  });

  it("simulado: la pendiente que Zernio da por publicada pasa a publicada (con la hora de la lectura) y se mide en la misma lectura", async () => {
    const p = publicacion({ publicada_hace_h: 1, estado: "pendiente", zernio: "65f1c0a9e2b5af0012ab34cd" });
    const antes = new Date().toISOString();
    const j = await (await leerAhora.POST(peticion("POST", "/api/metricas/leer-ahora", { cookie }))).json();
    expect(j).toEqual({ lecturas: 1, sin_datos: [], actualizadas: 1, retiradas: [], a_cero: [] });
    const e = estadoDe(p);
    expect(e.estado).toBe("publicada");
    expect(e.publicada_en! >= antes.slice(0, 19)).toBe(true);
    expect((db.prepare("SELECT COUNT(*) n FROM metrica WHERE publicacion_id = ?").get(p) as { n: number }).n).toBe(1);
  });

  it("publicada (con su publishedAt), fallida (error en Logs → metricas.estado) y programada (sin cambios); sin zernio_post_id ni se busca", async () => {
    guardarClave(db, ids, "zernio", "zk_clave_de_prueba_9999");
    const sale = publicacion({ publicada_hace_h: 1, estado: "pendiente", zernio: "65f1c0a9e2b5af0012ab34cd" });
    const falla = publicacion({ publicada_hace_h: 1, estado: "pendiente", zernio: "ZF" });
    const espera = publicacion({ publicada_hace_h: 1, estado: "pendiente", zernio: "ZP" });
    const sinId = publicacion({ publicada_hace_h: 1, estado: "pendiente", zernio: null });
    const f = zernioFalso([
      { _id: "65f1c0a9e2b5af0012ab34cd", status: "published", publishedAt: "2026-12-08T18:00:05Z", platforms: [{ platform: "instagram", status: "published" }] },
      { _id: "ZF", status: "failed", platforms: [{ platform: "instagram", status: "failed", errorMessage: "Media processing failed" }] },
      { _id: "ZP", status: "scheduled", platforms: [{ platform: "instagram", status: "pending" }] },
    ]);
    const r = await leerMetricasAhora(db, ids, { fetch: f.fetch, simular: false });
    expect(r).toEqual({ lecturas: 1, sin_datos: [], actualizadas: 2, retiradas: [], a_cero: [] });
    expect(estadoDe(sale)).toMatchObject({ estado: "publicada", publicada_en: "2026-12-08T18:00:05Z" });
    const ef = estadoDe(falla);
    expect(ef.estado).toBe("fallida");
    const err = db.prepare("SELECT sitio, texto FROM error_app WHERE id = ?").get(ef.error_id) as { sitio: string; texto: string };
    expect(err.sitio).toBe("metricas.estado");
    expect(err.texto).toContain("Media processing failed");
    expect(estadoDe(espera)).toMatchObject({ estado: "pendiente", publicada_en: null, error_id: null });
    expect(estadoDe(sinId)).toMatchObject({ estado: "pendiente", publicada_en: null });
    expect(f.llamadas.filter((l) => l.url.pathname.endsWith("/v1/posts"))).toHaveLength(1);
  });

  it("si no hay pendientes con id, no pregunta a Zernio por ellas; si Zernio falla al listarlas, queda en Logs y no se mide nada", async () => {
    guardarClave(db, ids, "zernio", "zk_clave_de_prueba_9999");
    publicacion({ publicada_hace_h: 5, zernio: "65f1c0a9e2b5af0012ab34cd" });
    const f = zernioFalso([]);
    await leerMetricasAhora(db, ids, { fetch: f.fetch, simular: false });
    expect(f.llamadas.some((l) => l.url.pathname.endsWith("/v1/posts"))).toBe(false);
    publicacion({ publicada_hace_h: 1, estado: "pendiente", zernio: "ZP" });
    const caido = fetchFalso(() => ({ _origen: "p", status: 500, cuerpo: {} }));
    const e = await leerMetricasAhora(db, ids, { fetch: caido.fetch, simular: false }).catch((x) => x);
    expect(e.codigo).toBeTruthy();
    expect((db.prepare("SELECT sitio FROM error_app").all() as { sitio: string }[]).map((x) => x.sitio)).toContain("metricas.estado");
  });
});

describe("ganadores", () => {
  it("percentil por rango más cercano", () => {
    expect(percentil([100, 200, 300, 400, 500, 600, 700, 800, 900, 1000], 80)).toBe(800);
    expect(percentil([5], 80)).toBe(5);
    expect(percentil([3, 1, 2], 80)).toBe(3);
  });

  it("con menos de 5 publicaciones medidas no hay P80 y lo dice", () => {
    for (let i = 0; i < 4; i++) publicacion({ publicada_hace_h: 100, vistas: 1000 * (i + 1) });
    const r = calcularGanadores(db, ids.marca_id, AHORA);
    expect(r.ganadores).toEqual([]);
    expect(r.p80).toEqual({});
    expect(r.aviso).toMatch(/al menos 5/);
  });

  it("el 20 % con más vistas, solo con 48 h de vida y última lectura", () => {
    const todas = [100, 200, 300, 400, 500, 600, 700, 800, 900, 1000].map((v) => publicacion({ publicada_hace_h: 100, vistas: v }));
    publicacion({ publicada_hace_h: 10, vistas: 999_999 }); // muy buena, pero con solo 10 h: no cuenta aún
    publicacion({ publicada_hace_h: 100 }); // sin métricas: no cuenta
    const r = calcularGanadores(db, ids.marca_id, AHORA);
    expect(r.p80).toEqual({ instagram: 800 });
    expect(r.ganadores.map((g) => g.vistas).sort((a, b) => (a ?? 0) - (b ?? 0))).toEqual([800, 900, 1000]);
    expect(r.ganadores.every((g) => g.motivo === "p80")).toBe(true);
    // usa la ÚLTIMA lectura: si la peor sube, entra
    db.prepare("INSERT INTO metrica (id, marca_id, persona_id, publicacion_id, leida_en, vistas, creado_en, actualizado_en) VALUES ('M1', ?, ?, ?, ?, 5000, 'a', 'a')").run(ids.marca_id, ids.persona_id, todas[0], hace(-1));
    const r2 = calcularGanadores(db, ids.marca_id, AHORA);
    expect(r2.ganadores.some((g) => g.vistas === 5000)).toBe(true);
    expect(r2.ganadores.some((g) => g.vistas === 100)).toBe(false);
  });

  it("tanda 2 §11: el P80 va por red y solo con las publicadas hace entre 48 h y 30 días", () => {
    const tiktok = nuevoId();
    db.prepare("INSERT INTO cuenta_social (id, marca_id, persona_id, red, usuario, zernio_cuenta_id, creado_en, actualizado_en) VALUES (?, ?, ?, 'tiktok', 't', 'Z2', 'a', 'a')").run(tiktok, ids.marca_id, ids.persona_id);
    const ig = [100, 200, 300, 400, 500].map((v) => publicacion({ publicada_hace_h: 100, vistas: v }));
    const tk = [10, 20, 30, 40, 50].map((v) => publicacion({ publicada_hace_h: 100, vistas: v, cuenta_id: tiktok }));
    const vieja = publicacion({ publicada_hace_h: 40 * 24, vistas: 1_000_000 }); // fuera de la ventana de 30 días
    const r = calcularGanadores(db, ids.marca_id, AHORA);
    expect(r.p80).toEqual({ instagram: 400, tiktok: 40 });
    expect(r.aviso).toBeNull();
    const p80 = r.ganadores.filter((g) => g.motivo === "p80").map((g) => g.publicacion_id).sort();
    expect(p80).toEqual([ig[3], ig[4], tk[3], tk[4]].sort());
    expect(p80).not.toContain(vieja);
  });

  it("«pegando»: más de 10.000 vistas medidas dentro de sus primeras 24 h; una lectura tardía no lo prueba", () => {
    expect(UMBRAL_PEGANDO).toBe(10_000);
    const rapida = publicacion({ publicada_hace_h: 100, vistas: 12_000, lectura_hace_h: 90 }); // 10 h después de publicar
    const tardia = publicacion({ publicada_hace_h: 100, vistas: 12_000, lectura_hace_h: 50 }); // 50 h después
    const justa = publicacion({ publicada_hace_h: 100, vistas: 10_000, lectura_hace_h: 90 }); // 10.000 exactos: no es «más de»
    for (let i = 0; i < 3; i++) publicacion({ publicada_hace_h: 100, vistas: 10 * (i + 1) });
    const r = calcularGanadores(db, ids.marca_id, AHORA);
    expect(r.pegando).toContain(rapida);
    expect(r.pegando).not.toContain(tardia);
    expect(r.pegando).not.toContain(justa);
  });

  it("marcar uno a mano: aparece como manual, es idempotente y exige una publicación con huella", async () => {
    const p = publicacion({ publicada_hace_h: 5 });
    const r1 = await ganadores.POST(peticion("POST", "/api/ganadores", { cookie, cuerpo: { publicacion_id: p } }));
    expect(r1.status).toBe(201);
    await ganadores.POST(peticion("POST", "/api/ganadores", { cookie, cuerpo: { publicacion_id: p } }));
    expect((db.prepare("SELECT COUNT(*) n FROM ganador").get() as { n: number }).n).toBe(1);
    const l = await (await ganadores.GET(peticion("GET", "/api/ganadores", { cookie }))).json();
    expect(l.ganadores).toEqual([expect.objectContaining({ motivo: "manual", publicacion_id: p })]); // con 5 h no entra en el P80, pero se une a su fila
    const noExiste = await ganadores.POST(peticion("POST", "/api/ganadores", { cookie, cuerpo: { publicacion_id: "NO" } }));
    expect(noExiste.status).toBe(404);
    expect((await noExiste.json()).error.codigo).toBe("no_encontrado"); // regla 13 (H13)
    expect((await ganadores.POST(peticion("POST", "/api/ganadores", { cookie, cuerpo: {} }))).status).toBe(400);
    const sinHuella = publicacion({ publicada_hace_h: 5 });
    db.prepare("UPDATE version SET huella_dhash = NULL WHERE id = (SELECT version_id FROM publicacion WHERE id = ?)").run(sinHuella);
    expect((await (await ganadores.POST(peticion("POST", "/api/ganadores", { cookie, cuerpo: { publicacion_id: sinHuella } }))).json()).error.codigo).toBe("sin_huella");
  });

  it("A6: un ganador marcado a mano en una publicación de menos de 48 h se une a su fila (id y vistas) sin cambiar el P80", async () => {
    const medidas = [100, 200, 300, 400, 500, 600, 700, 800, 900, 1000].map((v) => publicacion({ publicada_hace_h: 100, vistas: v }));
    const joven = publicacion({ publicada_hace_h: 5, vistas: 12_345, lectura_hace_h: 1 });
    const r1 = await ganadores.POST(peticion("POST", "/api/ganadores", { cookie, cuerpo: { publicacion_id: joven } }));
    expect((await r1.json()).ganador).toMatchObject({ publicacion_id: joven, motivo: "manual", vistas: 12_345, pegando: true });
    const r = calcularGanadores(db, ids.marca_id, AHORA);
    expect(r.p80).toEqual({ instagram: 800 }); // la joven no entra en el cálculo del 20 %
    expect(r.ganadores.filter((g) => g.motivo === "p80").map((g) => g.publicacion_id).sort()).toEqual([medidas[7], medidas[8], medidas[9]].sort());
    expect(r.ganadores.find((g) => g.motivo === "manual")).toEqual({ publicacion_id: joven, huella_dhash: expect.any(String), motivo: "manual", vistas: 12_345, pegando: true, publicaciones: [joven] });
  });

  // FR-032 (regla 44): un ganador es un vídeo. Dos huellas a 1 bit de distancia por fotograma son el mismo vídeo (huellasParecidas).
  const H1 = '["0f0f0f0f0f0f0f0f","1234567890abcdef"]';
  const H1_COPIA = '["0f0f0f0f0f0f0f0e","1234567890abcdee"]';

  it("FR-032: dos publicaciones del mismo vídeo en el 20 % son un solo ganador con las dos publicaciones", () => {
    const bajas = [100, 200, 300, 400, 500, 600, 700, 800].map((v) => publicacion({ publicada_hace_h: 100, vistas: v }));
    const copia = publicacion({ publicada_hace_h: 100, vistas: 900, huella: H1_COPIA });
    const original = publicacion({ publicada_hace_h: 100, vistas: 1000, huella: H1 });
    const r = calcularGanadores(db, ids.marca_id, AHORA);
    expect(r.p80).toEqual({ instagram: 800 });
    expect(r.ganadores).toHaveLength(2);
    expect(r.ganadores.find((g) => g.publicacion_id === bajas[7])).toMatchObject({ motivo: "p80", publicaciones: [bajas[7]] });
    const video = r.ganadores.find((g) => g.publicacion_id === original);
    expect(video).toMatchObject({ motivo: "p80", vistas: 1000 });
    expect([...(video?.publicaciones ?? [])].sort()).toEqual([copia, original].sort());
  });

  it("FR-032: marcar a mano una copia de un ganador por P80 no crea otro ganador; la copia entra en sus publicaciones", async () => {
    [100, 200, 300, 400, 500, 600, 700, 800, 900].map((v) => publicacion({ publicada_hace_h: 100, vistas: v }));
    const original = publicacion({ publicada_hace_h: 100, vistas: 1000, huella: H1 });
    const copia = publicacion({ publicada_hace_h: 5, huella: H1_COPIA });
    const r1 = await ganadores.POST(peticion("POST", "/api/ganadores", { cookie, cuerpo: { publicacion_id: copia } }));
    expect(r1.status).toBe(201);
    expect((await r1.json()).ganador).toMatchObject({ publicacion_id: original, motivo: "p80", publicaciones: expect.arrayContaining([original, copia]) });
    const r = calcularGanadores(db, ids.marca_id, AHORA);
    expect(r.ganadores).toHaveLength(3); // 800, 900 y el vídeo de 1000 con su copia; antes salían 4 (la copia, aparte)
    expect(r.ganadores.filter((g) => g.publicaciones.includes(copia))).toHaveLength(1);
  });

  it("FR-032: marcar a mano dos copias del mismo vídeo deja una sola fila y un solo ganador con las dos", async () => {
    const a = publicacion({ publicada_hace_h: 5, huella: H1 });
    const b = publicacion({ publicada_hace_h: 4, huella: H1_COPIA });
    expect((await ganadores.POST(peticion("POST", "/api/ganadores", { cookie, cuerpo: { publicacion_id: a } }))).status).toBe(201);
    const r2 = await ganadores.POST(peticion("POST", "/api/ganadores", { cookie, cuerpo: { publicacion_id: b } }));
    expect(r2.status).toBe(201);
    expect((await r2.json()).ganador.publicaciones).toContain(b);
    expect((db.prepare("SELECT COUNT(*) n FROM ganador").get() as { n: number }).n).toBe(1);
    const l = await (await ganadores.GET(peticion("GET", "/api/ganadores", { cookie }))).json();
    expect(l.ganadores).toHaveLength(1);
    expect([...l.ganadores[0].publicaciones].sort()).toEqual([a, b].sort());
  });

  it("regla 32: aviso_en va al lado de aviso, en inglés y con los mismos números (null cuando aviso es null)", async () => {
    for (let i = 0; i < 4; i++) publicacion({ publicada_hace_h: 100, vistas: 1000 * (i + 1) });
    const r = calcularGanadores(db, ids.marca_id, AHORA);
    expect(r.aviso).toMatch(/al menos 5 .* 48 horas .*\(hay 4\)/);
    expect(r.aviso_en).toBe("At least 5 posts that are 48 hours old and have metrics are needed to work out the top 20% (there are 4).");
    publicacion({ publicada_hace_h: 100, vistas: 5000 });
    const r2 = calcularGanadores(db, ids.marca_id, AHORA);
    expect(r2.aviso).toBeNull();
    expect(r2.aviso_en).toBeNull();
    const api = await (await ganadores.GET(peticion("GET", "/api/ganadores", { cookie }))).json();
    expect(api).toHaveProperty("aviso_en");
  });
});
