// Dos flujos encadenados por las rutas (noche A2), con dobles y sin renderizar (versiones = filas + archivo mínimo):
//  (a) escribir descripciones (Claude falso) → vista previa de publicar → confirmar → lo que llega a Zernio (falso) en
//      /v1/posts es la descripción guardada (descripción + línea en blanco + 5 hashtags; el gancho no va: contrato,
//      regla 24) y, en español latino, con «AI» y nunca «IA» (FR-008).
//  (b) varias lecturas de métricas seguidas (POST /api/metricas/leer-ahora, cada una con analíticas distintas) →
//      GET /api/ganadores: el 20 % mejor (P80) con 48 h y la ÚLTIMA lectura (FR-029), «pegando» (FR-030, umbral de la
//      marca), y marcar a mano (POST /api/ganadores) con la lista de ganadores.
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { prepararApp, peticion, cookieDe, params } from "../ayuda";
import * as sesion from "@/app/api/sesion/route";
import * as marcaRuta from "@/app/api/marca/route";
import * as cuentas from "@/app/api/cuentas/route";
import * as descripciones from "@/app/api/clips/[id]/descripciones/route";
import * as versiones from "@/app/api/clips/[id]/versiones/route";
import * as previa from "@/app/api/publicaciones/vista-previa/route";
import * as publicar from "@/app/api/publicaciones/route";
import * as leerAhora from "@/app/api/metricas/leer-ahora/route";
import * as metricas from "@/app/api/metricas/route";
import * as ganadores from "@/app/api/ganadores/route";
import { fijarEjecutorIA } from "@/lib/ia";
import { olvidarTokens } from "@/lib/confirmacion";
import { reiniciarLimites } from "@/lib/limite";
import { guardarClave } from "@/lib/conexiones";
import { fetchFalso } from "@/integraciones/comun/fetch-falso";
import type { Ejecutor } from "@/integraciones/comun/ejecutor";
import { nuevoId } from "@/lib/ulid";
import type Database from "better-sqlite3";

const CLAVE = "zk_clave_de_prueba_flujo_desc_1234";
const grabada = (status: number, cuerpo: unknown) => ({ _origen: "prueba", status, cuerpo });

let db: Database.Database;
let datos: string;
let cookie: string;
let ids: { marca_id: string; persona_id: string };

/** Huella de dos fotogramas distinta para cada n (1–9): nibbles repetidos, a ≥16 bits de cualquier otra y nunca lisa. */
const huella = (n: number) => JSON.stringify([String(n).repeat(16), String(n).repeat(16)]);

/** Ejecuta `fn` sin simulación y con el fetch global cambiado por el falso (nunca sale a internet). */
async function sinSimular<T>(f: ReturnType<typeof fetchFalso>, fn: () => Promise<T>): Promise<T> {
  const antes = process.env.MCLIPS_SIMULAR;
  process.env.MCLIPS_SIMULAR = "0";
  vi.stubGlobal("fetch", f.fetch);
  try {
    return await fn();
  } finally {
    process.env.MCLIPS_SIMULAR = antes;
    vi.unstubAllGlobals();
  }
}

beforeEach(async () => {
  ({ db, datos } = prepararApp());
  olvidarTokens();
  reiniciarLimites();
  cookie = cookieDe(await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: "ana@ejemplo.com", contrasena: "contrasena-larga" } })));
  ids = { marca_id: (db.prepare("SELECT id FROM marca").get() as { id: string }).id, persona_id: (db.prepare("SELECT id FROM persona").get() as { id: string }).id };
  guardarClave(db, ids, "zernio", CLAVE);
});
afterEach(() => {
  fijarEjecutorIA(null);
  vi.unstubAllGlobals();
});

describe("(a) descripciones → publicar: el texto que llega a Zernio", () => {
  const T = "2026-12-01T00:00:00Z";
  const FORMATOS = ["base", "vertical_completo", "franjas_titulo", "titulo_subrayado", "titulo_desaparece"];

  /** Clip transcrito (10–16 s) con sus 5 versiones limpias, cada una con su archivo mínimo y su huella. */
  function clipConVersiones(): { clip: string; versiones: string[] } {
    const bruto = nuevoId(), clip = nuevoId();
    const tr = `brutos/${bruto}/transcripcion.json`;
    fs.mkdirSync(path.join(datos, `brutos/${bruto}`), { recursive: true });
    fs.writeFileSync(path.join(datos, tr), JSON.stringify({ idioma: "es", palabras: [{ texto: "La", inicio: 10.5, fin: 10.7 }, { texto: "IA", inicio: 10.8, fin: 11.1 }, { texto: "vende.", inicio: 11.2, fin: 11.6 }] }));
    db.prepare("INSERT INTO bruto (id, marca_id, persona_id, origen, transcripcion_ruta, creado_en, actualizado_en) VALUES (?, ?, ?, 'archivo', ?, ?, ?)").run(bruto, ids.marca_id, ids.persona_id, tr, T, T);
    db.prepare("INSERT INTO clip (id, marca_id, persona_id, bruto_id, inicio_s, fin_s, ruta, creado_en, actualizado_en) VALUES (?, ?, ?, ?, 10, 16, 'clips/x.mp4', ?, ?)").run(clip, ids.marca_id, ids.persona_id, bruto, T, T);
    fs.mkdirSync(path.join(datos, "versiones"), { recursive: true });
    const vs = FORMATOS.map((formato, i) => {
      const id = nuevoId(), creado = `2026-12-01T00:00:0${i + 1}Z`;
      fs.writeFileSync(path.join(datos, `versiones/${id}.mp4`), "video de prueba");
      db.prepare("INSERT INTO version (id, marca_id, persona_id, clip_id, formato, huella_dhash, ruta, limpio, creado_en, actualizado_en) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)").run(
        id, ids.marca_id, ids.persona_id, clip, formato, huella(i + 1), `versiones/${id}.mp4`, creado, creado,
      );
      return id;
    });
    return { clip, versiones: vs };
  }

  /** Claude falso que contesta con «IA» en hashtags, ganchos y descripciones (en latino la app lo cambia a «AI»). */
  function claudeConIA(vs: string[]): Ejecutor {
    return async (_programa, args) => {
      if (args.includes("--version")) return { codigo: 0, salida: "2.1.337 (Claude Code)" };
      if (args[0] === "auth") return { codigo: 0, salida: JSON.stringify({ loggedIn: true }) };
      return {
        codigo: 0,
        salida: JSON.stringify({
          hashtags: ["#IA", "#ventas", "#emprender", "#negocio_local", "#tiendas"],
          versiones: vs.map((id, i) => ({ id, gancho: `La IA vende por ti ${i + 1}`, descripcion: `Cómo usar la IA en tu tienda (${i + 1}). Comenta «IA».` })),
        }),
      };
    };
  }

  function zernio() {
    return fetchFalso((metodo, url) => {
      if (url.pathname.endsWith("/media/presign")) return grabada(200, { uploadUrl: "https://almacen.invalid/s", publicUrl: "https://media.zernio.com/v.mp4", expiresIn: 3600 });
      if (metodo === "PUT") return grabada(200, null);
      if (url.pathname.endsWith("/v1/posts") && metodo === "POST") return grabada(201, { post: { _id: "P_DESC", status: "published", platforms: [{ platform: "instagram", status: "published" }] } });
      return grabada(404, { error: "no previsto" });
    });
  }

  it("latino: descripciones con «AI» → vista previa sin texto → confirmar: Zernio recibe exactamente la descripción guardada (sin el gancho)", async () => {
    await marcaRuta.PUT(peticion("PUT", "/api/marca", { cookie, cuerpo: { idioma_textos: "latino" } }));
    const { clip, versiones: vs } = clipConVersiones();
    fijarEjecutorIA(claudeConIA(vs));
    const r = await descripciones.POST(peticion("POST", `/api/clips/${clip}/descripciones`, { cookie, cuerpo: { tema: "IA para tiendas" } }), params({ id: clip }));
    expect(r.status, await r.clone().text()).toBe(200);
    const d = await r.json();
    const HASHTAGS = "#AI #ventas #emprender #negocio_local #tiendas";
    expect(d.hashtags.join(" ")).toBe(HASHTAGS);
    const elegida = d.versiones.find((v: { id: string }) => v.id === vs[1]);
    expect(elegida.gancho).toBe("La AI vende por ti 2");
    expect(elegida.descripcion).toBe(`Cómo usar la AI en tu tienda (2). Comenta «AI».\n\n${HASHTAGS}`);
    expect(JSON.stringify(d)).not.toMatch(/\bIA\b/);
    // Lo mismo que se guardó es lo que lee Versiones (regla 28).
    const leidas = (await (await versiones.GET(peticion("GET", `/api/clips/${clip}/versiones`, { cookie }), params({ id: clip }))).json()).versiones;
    expect(leidas.find((v: { id: string }) => v.id === vs[1])).toMatchObject({ gancho: elegida.gancho, descripcion: elegida.descripcion });

    const cuenta = (await (await cuentas.POST(peticion("POST", "/api/cuentas", { cookie, cuerpo: { red: "instagram", usuario: "tienda_viva", zernio_cuenta_id: "66b2e19d8c3f5a7e9d0b1c2d" } }))).json()).cuenta.id;
    const p = await previa.POST(peticion("POST", "/api/publicaciones/vista-previa", { cookie, cuerpo: { version_id: vs[1], cuenta_social_id: cuenta, tipo: "trial", texto: "" } }));
    expect(p.status, await p.clone().text()).toBe(200);
    const vp = await p.json();
    expect(vp.que_pasara).toContain("Cómo usar la AI en tu tienda (2)");
    expect(vp.que_pasara).toContain("#AI");
    expect(vp.que_pasara).not.toContain("La AI vende por ti"); // el gancho no va en el texto
    const f = zernio();
    const c = await sinSimular(f, () => publicar.POST(peticion("POST", "/api/publicaciones", { cookie, cuerpo: { confirmar: true, token_confirmacion: vp.token_confirmacion } })));
    expect(c.status, await c.clone().text()).toBe(201);
    const enviados = f.llamadas.filter((l) => l.metodo === "POST" && l.url.pathname.endsWith("/v1/posts"));
    expect(enviados).toHaveLength(1);
    expect((enviados[0].cuerpo as { content: string }).content).toBe(elegida.descripcion);
  });

  it("con un texto escrito, manda el texto y no la descripción; y en neutro la «IA» se queda como está", async () => {
    const { clip, versiones: vs } = clipConVersiones();
    fijarEjecutorIA(claudeConIA(vs));
    const d = await (await descripciones.POST(peticion("POST", `/api/clips/${clip}/descripciones`, { cookie, cuerpo: { idioma: "neutro" } }), params({ id: clip }))).json();
    expect(d.versiones[0].descripcion).toContain("Cómo usar la IA en tu tienda (1)");
    expect(d.hashtags).toContain("#IA");
    const cuenta = (await (await cuentas.POST(peticion("POST", "/api/cuentas", { cookie, cuerpo: { red: "instagram", usuario: "tienda_viva", zernio_cuenta_id: "66b2e19d8c3f5a7e9d0b1c2d" } }))).json()).cuenta.id;
    const propio = `Mi texto\n\n${d.hashtags.join(" ")}`;
    const vp = await (await previa.POST(peticion("POST", "/api/publicaciones/vista-previa", { cookie, cuerpo: { version_id: vs[0], cuenta_social_id: cuenta, tipo: "trial", texto: propio } }))).json();
    const f = zernio();
    const c = await sinSimular(f, () => publicar.POST(peticion("POST", "/api/publicaciones", { cookie, cuerpo: { confirmar: true, token_confirmacion: vp.token_confirmacion } })));
    expect(c.status, await c.clone().text()).toBe(201);
    expect((f.llamadas.find((l) => l.metodo === "POST" && l.url.pathname.endsWith("/v1/posts"))!.cuerpo as { content: string }).content).toBe(propio);
  });
});

describe("(b) lecturas de métricas encadenadas → ganadores (P80), «pegando» y marcar a mano", () => {
  const hace = (horas: number) => new Date(Date.now() - horas * 3_600_000).toISOString().replace(/\.\d+Z$/, "Z");
  let cuenta: string;

  /** Publicación publicada hace `horas` con su versión (huella n) y su id de Zernio. */
  function publicada(n: number, horas: number): { id: string; zernio: string } {
    const bruto = nuevoId(), clip = nuevoId(), v = nuevoId(), p = nuevoId(), zernio = `Z${n}${p.slice(-6)}`;
    const t = hace(horas);
    db.prepare("INSERT INTO bruto (id, marca_id, persona_id, origen, creado_en, actualizado_en) VALUES (?, ?, ?, 'archivo', ?, ?)").run(bruto, ids.marca_id, ids.persona_id, t, t);
    db.prepare("INSERT INTO clip (id, marca_id, persona_id, bruto_id, inicio_s, fin_s, creado_en, actualizado_en) VALUES (?, ?, ?, ?, 0, 30, ?, ?)").run(clip, ids.marca_id, ids.persona_id, bruto, t, t);
    db.prepare("INSERT INTO version (id, marca_id, persona_id, clip_id, formato, huella_dhash, limpio, creado_en, actualizado_en) VALUES (?, ?, ?, ?, 'base', ?, 1, ?, ?)").run(v, ids.marca_id, ids.persona_id, clip, huella(n), t, t);
    db.prepare("INSERT INTO publicacion (id, marca_id, persona_id, version_id, cuenta_social_id, tipo, estado, zernio_post_id, publicada_en, creado_en, actualizado_en) VALUES (?, ?, ?, ?, ?, 'trial', 'publicada', ?, ?, ?, ?)").run(
      p, ids.marca_id, ids.persona_id, v, cuenta, zernio, t, t, t,
    );
    return { id: p, zernio };
  }

  /** Zernio falso de analíticas: en cada lectura, las vistas que diga `vistas` para cada post. */
  function analiticas(vistas: Record<string, number>) {
    return fetchFalso((metodo, url) => {
      if (url.pathname.endsWith("/v1/analytics")) {
        return grabada(200, { overview: {}, posts: Object.entries(vistas).map(([_id, views]) => ({ _id, platform: "instagram", analytics: { views, likes: 1, comments: 0, shares: 0, saves: 0 } })) });
      }
      return grabada(404, { error: "no previsto" });
    });
  }
  const leer = (vistas: Record<string, number>) => sinSimular(analiticas(vistas), () => leerAhora.POST(peticion("POST", "/api/metricas/leer-ahora", { cookie })));
  const verGanadores = async () => (await (await ganadores.GET(peticion("GET", "/api/ganadores", { cookie }))).json()) as {
    ganadores: { publicacion_id: string | null; motivo: string; vistas: number | null; pegando: boolean; publicaciones: string[] }[];
    p80: Record<string, number>;
    aviso: string | null;
    pegando: string[];
    umbral_pegando: number;
  };

  beforeEach(async () => {
    cuenta = (await (await cuentas.POST(peticion("POST", "/api/cuentas", { cookie, cuerpo: { red: "instagram", usuario: "tienda_viva", zernio_cuenta_id: "66b2e19d8c3f5a7e9d0b1c2d" } }))).json()).cuenta.id;
  });

  it("dos lecturas seguidas: el P80 se recalcula con la última; «pegando» llega cuando una lectura dentro de sus 24 h pasa el umbral", async () => {
    const viejas = [1, 2, 3, 4, 5].map((n) => publicada(n, 72)); // con 48 h: entran en el P80
    const nueva = publicada(6, 2); // reciente: no entra en el P80, sí puede ir «pegando»
    const [A, B, C, D, E] = viejas;

    // Antes de leer nada: no hay ganadores y lo avisa.
    let g = await verGanadores();
    expect(g.ganadores).toEqual([]);
    expect(g.aviso).toMatch(/al menos 5/);

    // Lectura 1
    let r = await leer({ [A.zernio]: 100, [B.zernio]: 200, [C.zernio]: 300, [D.zernio]: 400, [E.zernio]: 500, [nueva.zernio]: 9_000 });
    expect(r.status, await r.clone().text()).toBe(200);
    expect(await r.json()).toMatchObject({ lecturas: 6, sin_datos: [] });
    g = await verGanadores();
    expect(g.p80).toEqual({ instagram: 400 });
    expect(g.ganadores.map((x) => [x.publicacion_id, x.motivo, x.vistas]).sort()).toEqual([[D.id, "p80", 400], [E.id, "p80", 500]].sort());
    expect(g.pegando).toEqual([]); // 9.000 no pasa de 10.000
    expect(g.umbral_pegando).toBe(10_000);

    // Lectura 2: A se dispara y la nueva pasa el umbral
    r = await leer({ [A.zernio]: 5_000, [B.zernio]: 200, [C.zernio]: 300, [D.zernio]: 400, [E.zernio]: 500, [nueva.zernio]: 12_000 });
    expect(r.status).toBe(200);
    g = await verGanadores();
    expect(g.p80).toEqual({ instagram: 500 });
    expect(g.ganadores.map((x) => [x.publicacion_id, x.vistas]).sort()).toEqual([[A.id, 5_000], [E.id, 500]].sort());
    expect(g.ganadores.some((x) => x.publicacion_id === D.id)).toBe(false); // cuenta la última lectura, no la mejor
    expect(g.pegando).toEqual([nueva.id]);
    expect(g.ganadores.some((x) => x.publicacion_id === nueva.id)).toBe(false); // pegando no es ganador

    // Las dos lecturas quedan guardadas (la más reciente primero)
    const l = (await (await metricas.GET(peticion("GET", `/api/metricas?publicacion=${A.id}`, { cookie }))).json()).metricas;
    expect(l.map((m: { vistas: number }) => m.vistas)).toEqual([5_000, 100]);
  });

  it("marcar a mano la que va pegando: sale como ganador manual con pegando y no se duplica al marcarla otra vez", async () => {
    const viejas = [1, 2, 3, 4, 5].map((n) => publicada(n, 72));
    const nueva = publicada(6, 2);
    await leer(Object.fromEntries([...viejas, nueva].map((p, i) => [p.zernio, i === 5 ? 15_000 : (i + 1) * 100])));
    const m = await ganadores.POST(peticion("POST", "/api/ganadores", { cookie, cuerpo: { publicacion_id: nueva.id } }));
    expect(m.status, await m.clone().text()).toBe(201);
    expect((await m.json()).ganador).toMatchObject({ publicacion_id: nueva.id, motivo: "manual", vistas: 15_000, pegando: true, publicaciones: [nueva.id] });
    expect((await ganadores.POST(peticion("POST", "/api/ganadores", { cookie, cuerpo: { publicacion_id: nueva.id } }))).status).toBe(201);
    const g = await verGanadores();
    expect(g.ganadores.filter((x) => x.motivo === "manual")).toHaveLength(1);
    expect(g.ganadores.map((x) => x.publicacion_id).sort()).toEqual([viejas[3].id, viejas[4].id, nueva.id].sort());
    expect((db.prepare("SELECT COUNT(*) n FROM ganador WHERE motivo = 'manual'").get() as { n: number }).n).toBe(1);
  });

  it("con un umbral de «pegando» propio de la marca (regla 31), una lectura de 2.000 ya cuenta", async () => {
    const nueva = publicada(6, 2);
    await marcaRuta.PUT(peticion("PUT", "/api/marca", { cookie, cuerpo: { umbral_pegando: 1_500 } }));
    await leer({ [nueva.zernio]: 2_000 });
    const g = await verGanadores();
    expect(g.umbral_pegando).toBe(1_500);
    expect(g.pegando).toEqual([nueva.id]);
  });

  it("una publicación que Zernio no trae en la lectura va a sin_datos y no cambia los ganadores", async () => {
    const viejas = [1, 2, 3, 4, 5].map((n) => publicada(n, 72));
    await leer(Object.fromEntries(viejas.map((p, i) => [p.zernio, (i + 1) * 100])));
    const r = await leer(Object.fromEntries(viejas.slice(0, 4).map((p, i) => [p.zernio, (i + 1) * 100])));
    expect((await r.json()).sin_datos).toEqual([viejas[4].id]);
    const g = await verGanadores();
    expect(g.ganadores.map((x) => x.publicacion_id).sort()).toEqual([viejas[3].id, viejas[4].id].sort()); // E sigue con su última lectura (500)
  });
});
