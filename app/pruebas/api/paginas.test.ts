// FR-043 (regla 46): páginas oficiales de lo que se menciona en un clip. POST encola el trabajo «paginas»: Claude con
// WebSearch saca las menciones y su página oficial, el navegador sin ventana las captura y lee su texto, y Claude (sin
// herramientas) compara lo dicho con la página. Claude y el navegador son falsos: no se llama a nada de verdad.
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { prepararApp, peticion, cookieDe, params } from "../ayuda";
import * as sesion from "@/app/api/sesion/route";
import * as marcaRuta from "@/app/api/marca/route";
import * as paginas from "@/app/api/clips/[id]/paginas/route";
import * as captura from "@/app/api/clips/[id]/paginas/[pid]/captura/route";
import { fijarEjecutorIA } from "@/lib/ia";
import { fijarNavegadorPaginas } from "@/lib/paginas";
import { colaDeLaApp } from "@/lib/trabajos";
import type { Ejecutor } from "@/integraciones/comun/ejecutor";
import { nuevoId } from "@/lib/ulid";
import type Database from "better-sqlite3";

let db: Database.Database;
let datos: string;
let cookie: string;
let ids: { marca_id: string; persona_id: string };
let simularAntes: string | undefined;
const T = "2026-12-01T00:00:00Z";

const PALABRAS = [
  { texto: "FUERA_ANTES", inicio: 9.0, fin: 9.4 }, // fuera del clip (10–16)
  { texto: "Notion", inicio: 10.2, fin: 10.6 },
  { texto: "cuesta", inicio: 10.7, fin: 11.0 },
  { texto: "5", inicio: 11.1, fin: 11.3 },
  { texto: "euros.", inicio: 11.4, fin: 11.8 },
  { texto: "FUERA_DESPUES", inicio: 17.0, fin: 17.4 },
];

beforeEach(async () => {
  simularAntes = process.env.MCLIPS_SIMULAR;
  delete process.env.MCLIPS_SIMULAR;
  ({ db, datos } = prepararApp());
  cookie = cookieDe(await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: "ana@ejemplo.com", contrasena: "contrasena-larga" } })));
  ids = { marca_id: (db.prepare("SELECT id FROM marca").get() as { id: string }).id, persona_id: (db.prepare("SELECT id FROM persona").get() as { id: string }).id };
});
afterEach(() => {
  fijarEjecutorIA(null);
  fijarNavegadorPaginas(null);
  if (simularAntes === undefined) delete process.env.MCLIPS_SIMULAR;
  else process.env.MCLIPS_SIMULAR = simularAntes;
});

function clip(conTranscripcion = true): string {
  const bruto = nuevoId(), c = nuevoId();
  let tr: string | null = null;
  if (conTranscripcion) {
    tr = `brutos/${bruto}/transcripcion.json`;
    fs.mkdirSync(path.join(datos, `brutos/${bruto}`), { recursive: true });
    fs.writeFileSync(path.join(datos, tr), JSON.stringify({ idioma: "es", palabras: PALABRAS }));
  }
  db.prepare("INSERT INTO bruto (id, marca_id, persona_id, origen, transcripcion_ruta, creado_en, actualizado_en) VALUES (?, ?, ?, 'archivo', ?, ?, ?)").run(bruto, ids.marca_id, ids.persona_id, tr, T, T);
  db.prepare("INSERT INTO clip (id, marca_id, persona_id, bruto_id, inicio_s, fin_s, ruta, creado_en, actualizado_en) VALUES (?, ?, ?, ?, 10, 16, 'clips/x.mp4', ?, ?)").run(c, ids.marca_id, ids.persona_id, bruto, T, T);
  return c;
}

const MENCIONES = {
  menciones: [
    { nombre: "Notion", url: "https://www.notion.com/pricing", frase: "Notion cuesta 5 euros." },
    { nombre: "Ejemplo", url: "https://ejemplo.com/", frase: "Ejemplo es gratis." },
  ],
};

/** Claude falso: con WebSearch contesta las menciones; sin herramientas, la comparación. Guarda cada llamada. */
function claudeFalso(o: { menciones?: unknown; comparacion?: unknown; conectado?: boolean } = {}) {
  const llamadas: string[][] = [];
  const ejecutor: Ejecutor = async (_p, args) => {
    if (args.includes("--version")) return { codigo: 0, salida: "2.1.337 (Claude Code)" };
    if (args[0] === "auth") return { codigo: o.conectado === false ? 1 : 0, salida: JSON.stringify({ loggedIn: o.conectado !== false }) };
    llamadas.push(args);
    const conBusqueda = args.includes("WebSearch");
    const r = conBusqueda ? (o.menciones ?? MENCIONES) : (o.comparacion ?? { paginas: [{ id: "p1", contradice: true, explicacion: "La página dice 10 € al mes, no 5 €." }, { id: "p2", contradice: false, explicacion: "Coincide." }] });
    return { codigo: 0, salida: typeof r === "string" ? r : JSON.stringify(r) };
  };
  return { ejecutor, llamadas };
}

/** Navegador falso: la captura escribe un JPG y el DOM depende de la URL. `sinCaptura` / `sinTexto`: URLs que fallan. */
function navegadorFalso(o: { sinCaptura?: string[]; sinTexto?: string[] } = {}) {
  const abiertas: string[] = [];
  const ejecutor: Ejecutor = async (_p, args) => {
    const url = args[args.length - 1];
    abiertas.push(url);
    const s = args.find((a) => a.startsWith("--screenshot="));
    if (s) {
      if (!o.sinCaptura?.includes(url)) fs.writeFileSync(s.slice("--screenshot=".length), Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]));
      return { codigo: 0, salida: "" };
    }
    if (o.sinTexto?.includes(url)) return { codigo: 1, salida: "" };
    const dom = url.includes("notion") ? "<html><body><h1>Plus: 10 € al mes</h1></body></html>" : "<html><body><p>Ejemplo es gratis para siempre.</p></body></html>";
    return { codigo: 0, salida: dom, stdout: dom };
  };
  fijarNavegadorPaginas({ navegador: "/nav", ejecutor, resolver: async () => ["93.184.216.34"] }); // S1-5: DNS de mentira, IP pública
  return { abiertas };
}

const pedir = (c: string) => paginas.POST(peticion("POST", `/api/clips/${c}/paginas`, { cookie }), params({ id: c }));
const leer = async (c: string) => (await paginas.GET(peticion("GET", `/api/clips/${c}/paginas`, { cookie }), params({ id: c }))).json();
async function terminar(r: Response) {
  expect(r.status, await r.clone().text()).toBe(202);
  const { trabajo_id } = await r.json();
  await colaDeLaApp(db).esperarVacia();
  const t = db.prepare("SELECT estado, resultado_json FROM trabajo WHERE id = ?").get(trabajo_id) as { estado: string; resultado_json: string };
  return { ...t, resultado: JSON.parse(t.resultado_json ?? "null") };
}

describe("POST y GET /api/clips/:id/paginas", () => {
  it("busca con WebSearch, captura cada página, compara sin herramientas y lo guarda", async () => {
    const c = clip();
    const claude = claudeFalso();
    fijarEjecutorIA(claude.ejecutor);
    const nav = navegadorFalso();
    expect((await leer(c))).toEqual({ paginas: [], buscado_en: null });
    const t = await terminar(await pedir(c));
    expect(t.estado, t.resultado_json).toBe("hecho");

    // 1.ª llamada: búsqueda con WebSearch y nada más; con las palabras del clip (no las de fuera).
    const [busqueda, comparacion] = claude.llamadas;
    expect(busqueda.slice(busqueda.indexOf("--tools"), busqueda.indexOf("--tools") + 2)).toEqual(["--tools", "WebSearch"]);
    expect(busqueda.slice(busqueda.indexOf("--allowedTools"), busqueda.indexOf("--allowedTools") + 2)).toEqual(["--allowedTools", "WebSearch"]);
    const p1 = busqueda[busqueda.indexOf("-p") + 1];
    expect(p1).toContain("Notion cuesta 5 euros.");
    expect(p1).not.toContain("FUERA_ANTES");
    expect(p1).not.toContain("FUERA_DESPUES");
    // 2.ª llamada: sin herramientas, con la frase y el texto de cada página.
    expect(comparacion.slice(comparacion.indexOf("--tools"), comparacion.indexOf("--tools") + 2)).toEqual(["--tools", ""]);
    const p2 = comparacion[comparacion.indexOf("-p") + 1];
    expect(p2).toContain("Plus: 10 € al mes");
    expect(p2).toContain("Notion cuesta 5 euros.");
    expect(nav.abiertas).toEqual(expect.arrayContaining(["https://www.notion.com/pricing", "https://ejemplo.com/"]));

    const g = await leer(c);
    expect(g.buscado_en).toEqual(expect.any(String));
    expect(g.paginas).toEqual([
      { id: "p1", nombre: "Notion", url: "https://www.notion.com/pricing", frase: "Notion cuesta 5 euros.", captura: true, contradice: true, explicacion: "La página dice 10 € al mes, no 5 €." },
      { id: "p2", nombre: "Ejemplo", url: "https://ejemplo.com/", frase: "Ejemplo es gratis.", captura: true, contradice: false, explicacion: "Coincide." },
    ]);
  });

  it("la explicación se pide en el idioma de los textos de la marca", async () => {
    await marcaRuta.PUT(peticion("PUT", "/api/marca", { cookie, cuerpo: { idioma_textos: "en" } }));
    const c = clip();
    const claude = claudeFalso();
    fijarEjecutorIA(claude.ejecutor);
    navegadorFalso();
    await terminar(await pedir(c));
    const p2 = claude.llamadas[1][claude.llamadas[1].indexOf("-p") + 1];
    expect(p2).toContain("en inglés");
  });

  it("FR-008 (H19): con la marca en latino, la explicación se guarda con «AI» y no «IA»", async () => {
    await marcaRuta.PUT(peticion("PUT", "/api/marca", { cookie, cuerpo: { idioma_textos: "latino" } }));
    const c = clip();
    fijarEjecutorIA(claudeFalso({ comparacion: { paginas: [{ id: "p1", contradice: true, explicacion: "La página dice que la IA cuesta 10 €." }, { id: "p2", contradice: false, explicacion: "Coincide." }] } }).ejecutor);
    navegadorFalso();
    await terminar(await pedir(c));
    expect((await leer(c)).paginas[0].explicacion).toBe("La página dice que la AI cuesta 10 €.");
  });

  it("solo URLs http(s), sin repetir y como mucho 4 (el prompt pide hasta 4)", async () => {
    const c = clip();
    const m = (nombre: string, url: string) => ({ nombre, url, frase: `${nombre} dicho.` });
    const claude = claudeFalso({ menciones: { menciones: [m("A", "https://a.com/"), m("Mala", "file:///etc/passwd"), m("A otra vez", "https://a.com/"), m("B", "https://b.com/"), m("C", "https://c.com/"), m("D", "https://d.com/"), m("E", "https://e.com/")] }, comparacion: { paginas: [] } });
    fijarEjecutorIA(claude.ejecutor);
    const nav = navegadorFalso();
    await terminar(await pedir(c));
    expect((await leer(c)).paginas.map((p: { url: string }) => p.url)).toEqual(["https://a.com/", "https://b.com/", "https://c.com/", "https://d.com/"]);
    expect((await leer(c)).paginas.map((p: { id: string }) => p.id)).toEqual(["p1", "p2", "p3", "p4"]);
    expect(claude.llamadas[0][claude.llamadas[0].indexOf("-p") + 1]).toContain("hasta 4 cosas");
    expect(nav.abiertas.some((u) => u.startsWith("file:"))).toBe(false);
  });

  it("la frase se pide con los nombres mal transcritos corregidos y el resto tal cual (Whisper oye «Superbiz» por Supabase)", async () => {
    const c = clip();
    const claude = claudeFalso({ menciones: { menciones: [] }, comparacion: { paginas: [] } });
    fijarEjecutorIA(claude.ejecutor);
    navegadorFalso();
    await terminar(await pedir(c));
    const p1 = claude.llamadas[0][claude.llamadas[0].indexOf("-p") + 1];
    expect(p1).toContain("corrigiendo solo los nombres mal transcritos");
    expect(p1).toContain("sin cambiar nada más");
  });

  it("una página que no se captura se queda sin captura; una sin texto no se compara (contradice null)", async () => {
    const c = clip();
    const claude = claudeFalso({ comparacion: { paginas: [{ id: "p1", contradice: false, explicacion: "Coincide." }] } });
    fijarEjecutorIA(claude.ejecutor);
    navegadorFalso({ sinCaptura: ["https://www.notion.com/pricing"], sinTexto: ["https://ejemplo.com/"] });
    expect((await terminar(await pedir(c))).estado).toBe("hecho");
    const [p1, p2] = (await leer(c)).paginas;
    expect(p1).toMatchObject({ id: "p1", captura: false, contradice: false });
    expect(p2).toMatchObject({ id: "p2", captura: true, contradice: null, explicacion: null });
    const prompt = claude.llamadas[1][claude.llamadas[1].indexOf("-p") + 1];
    expect(prompt).not.toContain("Ejemplo es gratis para siempre");
  });

  it("sin menciones: lista vacía y sin comparar", async () => {
    const c = clip();
    const claude = claudeFalso({ menciones: { menciones: [] } });
    fijarEjecutorIA(claude.ejecutor);
    navegadorFalso();
    expect((await terminar(await pedir(c))).estado).toBe("hecho");
    expect(claude.llamadas).toHaveLength(1);
    expect((await leer(c)).paginas).toEqual([]);
  });

  it("si Claude no devuelve el JSON pedido, el trabajo falla con respuesta_invalida", async () => {
    const c = clip();
    fijarEjecutorIA(claudeFalso({ menciones: "no es json" }).ejecutor);
    navegadorFalso();
    const t = await terminar(await pedir(c));
    expect(t.estado).toBe("fallido");
    expect(t.resultado.codigo).toBe("respuesta_invalida");
  });

  it("volver a buscar sustituye lo anterior (sin capturas viejas)", async () => {
    const c = clip();
    fijarEjecutorIA(claudeFalso().ejecutor);
    navegadorFalso();
    await terminar(await pedir(c));
    fijarEjecutorIA(claudeFalso({ menciones: { menciones: [MENCIONES.menciones[1]] }, comparacion: { paginas: [{ id: "p1", contradice: false, explicacion: "Bien." }] } }).ejecutor);
    await terminar(await pedir(c));
    expect((await leer(c)).paginas.map((p: { nombre: string }) => p.nombre)).toEqual(["Ejemplo"]);
    expect(fs.readdirSync(path.join(datos, "paginas", c)).sort()).toEqual(["p1.jpg", "paginas.json"]);
  });

  it("D3-5: con una búsqueda del mismo clip en cola o en curso, 409 paginas_en_curso (dos POST a la vez: uno solo encola)", async () => {
    const c = clip();
    fijarEjecutorIA(claudeFalso().ejecutor);
    navegadorFalso();
    const [a, b] = await Promise.all([pedir(c), pedir(c)]);
    const [ok, no] = a.status === 202 ? [a, b] : [b, a];
    expect([ok.status, no.status]).toEqual([202, 409]);
    const cuerpo = await no.json();
    expect(cuerpo.error.codigo).toBe("paginas_en_curso");
    expect(db.prepare("SELECT COUNT(*) AS n FROM trabajo WHERE tipo = 'paginas'").get()).toEqual({ n: 1 });
    await terminar(ok);
    // Terminada, se puede volver a buscar.
    await terminar(await pedir(c));
  });

  it("errores antes de encolar: 404 clip, 409 sin_transcripcion, 409 sin_navegador y 409 claude_no_conectado", async () => {
    fijarEjecutorIA(claudeFalso().ejecutor);
    navegadorFalso();
    expect((await pedir("NO")).status).toBe(404);
    const sinTr = await pedir(clip(false));
    expect(sinTr.status).toBe(409);
    expect((await sinTr.json()).error.codigo).toBe("sin_transcripcion");
    fijarNavegadorPaginas({ navegador: null });
    const sinNav = await pedir(clip());
    expect(sinNav.status).toBe(409);
    expect((await sinNav.json()).error).toMatchObject({ codigo: "sin_navegador", mensaje_en: expect.stringMatching(/browser/i) });
    navegadorFalso();
    fijarEjecutorIA(claudeFalso({ conectado: false }).ejecutor);
    const sinClaude = await pedir(clip());
    expect(sinClaude.status).toBe(409);
    expect((await sinClaude.json()).error.codigo).toBe("claude_no_conectado");
    expect((db.prepare("SELECT COUNT(*) n FROM trabajo WHERE tipo = 'paginas'").get() as { n: number }).n).toBe(0);
  });

  it("sin sesión → 401", async () => {
    const c = clip();
    expect((await paginas.POST(peticion("POST", `/api/clips/${c}/paginas`), params({ id: c }))).status).toBe(401);
    expect((await paginas.GET(peticion("GET", `/api/clips/${c}/paginas`), params({ id: c }))).status).toBe(401);
  });
});

describe("GET /api/clips/:id/paginas/:pid/captura", () => {
  it("devuelve el JPG; 404 si no existe, si no tiene captura o si el id no es válido", async () => {
    const c = clip();
    fijarEjecutorIA(claudeFalso().ejecutor);
    navegadorFalso({ sinCaptura: ["https://ejemplo.com/"] });
    await terminar(await pedir(c));
    const pedirCaptura = (pid: string) => captura.GET(peticion("GET", `/api/clips/${c}/paginas/${pid}/captura`, { cookie }), params({ id: c, pid }));
    const r = await pedirCaptura("p1");
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toBe("image/jpeg");
    expect(Buffer.from(await r.arrayBuffer()).subarray(0, 3)).toEqual(Buffer.from([0xff, 0xd8, 0xff]));
    for (const malo of ["p2", "p9", "../paginas", "p1.jpg"]) expect((await pedirCaptura(malo)).status, malo).toBe(404);
    expect((await captura.GET(peticion("GET", `/api/clips/OTRO/paginas/p1/captura`, { cookie }), params({ id: "OTRO", pid: "p1" }))).status).toBe(404);
  });
});

describe("en modo simulación (MCLIPS_SIMULAR=1), sin Claude ni navegador de verdad", () => {
  it("da páginas de ejemplo con su captura, una con contradicción, sin abrir nada", async () => {
    process.env.MCLIPS_SIMULAR = "1";
    const c = clip();
    const t = await terminar(await pedir(c));
    expect(t.estado, t.resultado_json).toBe("hecho");
    const g = await leer(c);
    expect(g.paginas.length).toBeGreaterThanOrEqual(2);
    expect(g.paginas.some((p: { contradice: boolean }) => p.contradice === true)).toBe(true);
    for (const p of g.paginas) {
      expect(p.captura).toBe(true);
      const jpg = fs.readFileSync(path.join(datos, "paginas", c, `${p.id}.jpg`));
      expect(jpg.subarray(0, 2)).toEqual(Buffer.from([0xff, 0xd8]));
    }
  });
});
