// D9 (20-dic): vista previa en vivo del estilo. POST /api/estilos/:id/vista-previa compone (motores/reelkit/vista_previa.py,
// sin renderizar) la muestra del estilo con los ajustes del panel aún sin guardar; GET /api/estilos/:id/vista-previa/...
// sirve esa carpeta (y el player de HyperFrames del repo) sin salir de ella.
import { describe, it, expect, beforeEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { prepararApp, peticion, cookieDe, params } from "../ayuda";
import { videoDePrueba } from "../video-prueba";
import * as sesion from "@/app/api/sesion/route";
import * as vista from "@/app/api/estilos/[id]/vista-previa/route";
import * as archivo from "@/app/api/estilos/[id]/vista-previa/[...ruta]/route";
import { nuevoId } from "@/lib/ulid";
import * as estiloRuta from "@/app/api/estilos/[id]/route";
import { afterEach } from "vitest";
import type Database from "better-sqlite3";

let db: Database.Database;
let datos: string;
let cookie: string;
const T = "2026-12-01T00:00:00Z";
const SPEC_SERIE = path.resolve(__dirname, "../../../motores/reelkit/estilos/maestria/spec.json");

beforeEach(async () => {
  ({ db, datos } = prepararApp());
  cookie = cookieDe(await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: "ana@ejemplo.com", contrasena: "contrasena-larga" } })));
});

function estilo(o: { muestra?: boolean; marca_id?: string } = {}): string {
  const id = nuevoId();
  const dir = path.join(datos, "estilos", id);
  fs.mkdirSync(dir, { recursive: true });
  fs.copyFileSync(SPEC_SERIE, path.join(dir, "spec.json"));
  if (o.muestra !== false) {
    fs.copyFileSync(videoDePrueba(["-f", "lavfi", "-i", "testsrc=size=180x320:rate=30:duration=6", "-f", "lavfi", "-i", "sine=frequency=440:duration=6", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest"]), path.join(dir, "muestra.mp4"));
    const palabras = Array.from({ length: 10 }, (_, i) => ({ texto: `hola${i}`, inicio: i * 0.5, fin: i * 0.5 + 0.4 }));
    fs.writeFileSync(path.join(dir, "transcripcion.json"), JSON.stringify({ palabras }));
  }
  if (o.marca_id) db.prepare("INSERT OR IGNORE INTO marca (id, nombre, creado_en, actualizado_en) VALUES (?, 'Otra', ?, ?)").run(o.marca_id, T, T);
  const m = o.marca_id ?? (db.prepare("SELECT id FROM marca").get() as { id: string }).id;
  const p = (db.prepare("SELECT id FROM persona").get() as { id: string }).id;
  db.prepare("INSERT INTO estilo (id, marca_id, persona_id, nombre, carpeta, motor, estado, creado_en, actualizado_en) VALUES (?, ?, ?, ?, ?, 'reelkit', 'validado', ?, ?)").run(id, m, p, `E${id}`, `estilos/${id}`, T, T);
  return id;
}

const crear = (id: string, cuerpo: unknown = {}, conCookie = true) => vista.POST(peticion("POST", `/api/estilos/${id}/vista-previa`, { cuerpo, ...(conCookie ? { cookie } : {}) }), params({ id }));
/** `url` como la devuelve POST (/api/estilos/<id>/vista-previa/<clave>/index.html) o los segmentos tal cual. */
const pedir = (id: string, ruta: string[], conCookie = true) =>
  archivo.GET(peticion("GET", `/api/estilos/${id}/vista-previa/${ruta.join("/")}`, conCookie ? { cookie } : {}), { params: Promise.resolve({ id, ruta }) });
const segmentos = (url: string) => url.split("/vista-previa/")[1].split("/");

describe("POST /api/estilos/:id/vista-previa", () => {
  it("compone la muestra con los ajustes pedidos sin tocar el spec del estilo; GET sirve su index.html con el runtime local", async () => {
    const id = estilo();
    const antes = fs.readFileSync(path.join(datos, "estilos", id, "spec.json"), "utf8");
    const r = await crear(id, { tam_subtitulos: 124 });
    expect(r.status, await r.clone().text()).toBe(200);
    const { url } = await r.json();
    expect(url).toMatch(new RegExp(`^/api/estilos/${id}/vista-previa/[0-9A-Z]{26}/index\\.html$`));
    const index = await pedir(id, segmentos(url));
    expect(index.status).toBe(200);
    expect(index.headers.get("content-type")).toContain("text/html");
    expect(await index.text()).toContain('<script src="hyperframe.runtime.iife.js"></script>');
    const captions = await pedir(id, [segmentos(url)[0], "compositions", "captions.html"]);
    expect(await captions.text()).toContain("124px");
    expect(fs.readFileSync(path.join(datos, "estilos", id, "spec.json"), "utf8")).toBe(antes);
  });

  it("guarda solo la última vista previa del estilo", async () => {
    const id = estilo();
    const primera = segmentos((await (await crear(id, { tam_subtitulos: 90 })).json()).url);
    const segunda = segmentos((await (await crear(id, { tam_subtitulos: 100 })).json()).url);
    expect((await pedir(id, segunda)).status).toBe(200);
    expect((await pedir(id, primera)).status).toBe(404);
    expect(fs.readdirSync(path.join(datos, "vistas-previas", id))).toEqual([segunda[0]]);
  });

  it("400 con ajustes que no valen (como PUT /ajustes)", async () => {
    const r = await crear(estilo(), { tam_subtitulos: 999 });
    expect(r.status).toBe(400);
    expect((await r.json()).error).toMatchObject({ codigo: "datos_invalidos", campo: "tam_subtitulos" });
  });

  it("409 sin_muestra si el estilo no tiene muestra con la que componer", async () => {
    const r = await crear(estilo({ muestra: false }));
    expect(r.status).toBe(409);
    const e = (await r.json()).error;
    expect(e.codigo).toBe("sin_muestra");
    expect(e.mensaje_en).toBeTruthy();
  });

  it("404 si no existe o es de otra marca; 401 sin sesión", async () => {
    expect((await crear("NOEXISTE")).status).toBe(404);
    expect((await crear(estilo({ marca_id: "M-OTRA" }))).status).toBe(404);
    expect((await crear(estilo(), {}, false)).status).toBe(401);
  });
});

describe("GET /api/estilos/:id/vista-previa/...", () => {
  it("sirve el player y el runtime de HyperFrames del repo", async () => {
    const id = estilo();
    const player = await pedir(id, ["hyperframes-player.global.js"]);
    expect(player.status).toBe(200);
    expect(player.headers.get("content-type")).toContain("javascript");
    const clave = segmentos((await (await crear(id)).json()).url)[0];
    expect((await pedir(id, [clave, "hyperframe.runtime.iife.js"])).status).toBe(200);
  });

  it("no sale de la carpeta: .., %2e%2e, rutas absolutas y enlaces simbólicos dan 404", async () => {
    const id = estilo();
    const clave = segmentos((await (await crear(id)).json()).url)[0];
    const carpeta = path.join(datos, "vistas-previas", id, clave);
    fs.writeFileSync(path.join(datos, "secreto.txt"), "SECRETO");
    fs.symlinkSync(path.join(datos, "secreto.txt"), path.join(carpeta, "enlace.html"));
    fs.symlinkSync(datos, path.join(carpeta, "carpeta-enlace"));
    for (const ruta of [
      [clave, "..", "..", "..", "secreto.txt"],
      [clave, "%2e%2e", "%2e%2e", "%2e%2e", "secreto.txt"],
      [clave, "/etc/passwd"],
      [clave, "a/../../../../secreto.txt"],
      ["..", "..", "secreto.txt"],
      [clave, "enlace.html"],
      [clave, "carpeta-enlace", "secreto.txt"],
      [clave, "spec.json\0.html"],
      [clave],
    ]) {
      const r = await pedir(id, ruta);
      expect(r.status, ruta.join("/")).toBe(404);
      expect(await r.text()).not.toContain("SECRETO");
    }
  });

  it("otra marca no entra (ni a la vista previa ni al player) y sin sesión 401", async () => {
    const otro = estilo({ marca_id: "M-OTRA" });
    expect((await pedir(otro, ["hyperframes-player.global.js"])).status).toBe(404);
    const id = estilo();
    const url = (await (await crear(id)).json()).url;
    expect((await pedir(otro, segmentos(url))).status).toBe(404);
    expect((await pedir(id, segmentos(url), false)).status).toBe(401);
  });
});

describe("revisión D9", () => {
  const python = process.env.MCLIPS_PYTHON;
  afterEach(() => {
    if (python === undefined) delete process.env.MCLIPS_PYTHON;
    else process.env.MCLIPS_PYTHON = python;
  });

  it("si la composición falla, el mensaje no enseña rutas del equipo (es y en dicen lo mismo)", async () => {
    const id = estilo();
    const falso = path.join(datos, "python-que-falla.sh");
    fs.writeFileSync(falso, "#!/bin/sh\necho \"PIL.UnidentifiedImageError: /Users/alguien/datos/estilos/x/producto.png\" >&2\nexit 1\n", { mode: 0o755 });
    process.env.MCLIPS_PYTHON = falso;
    const r = await crear(id);
    expect(r.status).toBe(500);
    const cuerpo = JSON.stringify(await r.json());
    expect(cuerpo).not.toContain("/Users/");
    expect(cuerpo).toContain("No se pudo preparar la vista previa.");
  });

  it("AV-2: si otra petición del mismo estilo la reemplaza, la primera da 409 vista_previa_reemplazada (no 500)", async () => {
    const id = estilo();
    const lento = path.join(datos, "python-lento.sh");
    fs.writeFileSync(lento, "#!/bin/sh\nsleep 1\nexit 0\n", { mode: 0o755 });
    process.env.MCLIPS_PYTHON = lento;
    const primera = crear(id, { tam_subtitulos: 90 });
    await new Promise((r) => setTimeout(r, 200));
    const segunda = await crear(id, { tam_subtitulos: 100 });
    const r = await primera;
    expect(r.status).toBe(409);
    expect((await r.json()).error.codigo).toBe("vista_previa_reemplazada");
    expect(segunda.status, await segunda.clone().text()).toBe(200);
  });

  it("navegador 21-dic (6): si la composición pasa del tope, 503 vista_previa_lenta con mensaje es/en (no 500)", async () => {
    const id = estilo();
    const lento = path.join(datos, "python-muy-lento.sh");
    fs.writeFileSync(lento, "#!/bin/sh\nsleep 5\nexit 0\n", { mode: 0o755 });
    process.env.MCLIPS_PYTHON = lento;
    const tope = process.env.MCLIPS_VISTA_PREVIA_MAX_MS;
    process.env.MCLIPS_VISTA_PREVIA_MAX_MS = "300";
    try {
      const r = await crear(id);
      expect(r.status).toBe(503);
      const e = (await r.json()).error;
      expect(e.codigo).toBe("vista_previa_lenta");
      expect(e.mensaje).toContain("El equipo va muy cargado");
      expect(e.mensaje_en).toContain("The computer is under heavy load");
    } finally {
      if (tope === undefined) delete process.env.MCLIPS_VISTA_PREVIA_MAX_MS;
      else process.env.MCLIPS_VISTA_PREVIA_MAX_MS = tope;
    }
  });

  it("AV-2 (navegador 21-dic): dos pestañas con los mismos ajustes comparten la composición en curso; las dos dan 200", async () => {
    const id = estilo();
    const cuenta = path.join(datos, "veces.txt");
    const lento = path.join(datos, "python-lento-cuenta.sh");
    fs.writeFileSync(lento, `#!/bin/sh\necho x >> "${cuenta}"\nsleep 1\nexit 0\n`, { mode: 0o755 });
    process.env.MCLIPS_PYTHON = lento;
    const a = crear(id, { tam_subtitulos: 90 });
    await new Promise((r) => setTimeout(r, 200));
    const [ra, rb] = await Promise.all([a, crear(id, { tam_subtitulos: 90 })]);
    expect(ra.status, await ra.clone().text()).toBe(200);
    expect(rb.status, await rb.clone().text()).toBe(200);
    expect((await ra.json()).url).toBe((await rb.json()).url);
    expect(fs.readFileSync(cuenta, "utf8").trim().split("\n")).toHaveLength(1);
  });

  it("borrar el estilo borra sus vistas previas", async () => {
    const id = estilo();
    expect((await crear(id)).status).toBe(200);
    expect(fs.existsSync(path.join(datos, "vistas-previas", id))).toBe(true);
    const r = await estiloRuta.DELETE(peticion("DELETE", `/api/estilos/${id}`, { cookie }), params({ id }));
    expect(r.status, await r.clone().text()).toBe(200);
    expect(fs.existsSync(path.join(datos, "vistas-previas", id))).toBe(false);
  });
});

describe("auditoría: gráficos en la vista previa", () => {
  // Sin Claude, la vista previa lleva los gráficos de las reglas (graficosPorReglas) de la transcripción de la muestra.
  function conFrases(): string {
    const id = estilo();
    const dir = path.join(datos, "estilos", id);
    fs.copyFileSync(videoDePrueba(["-f", "lavfi", "-i", "testsrc=size=180x320:rate=30:duration=16", "-f", "lavfi", "-i", "sine=frequency=440:duration=16", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest"]), path.join(dir, "muestra.mp4"));
    const texto = "Hola a todos. No es suerte sino trabajo duro cada día. Y esto es gratis para ti, de verdad. Antes grababa mal y ahora grabo bien. Gracias por verlo.";
    const palabras = texto.split(" ").map((w, i) => ({ texto: w, inicio: i * 0.55, fin: i * 0.55 + 0.45 }));
    fs.writeFileSync(path.join(dir, "transcripcion.json"), JSON.stringify({ palabras }));
    return id;
  }
  const compuesto = async (id: string, cuerpo: unknown) => {
    const r = await crear(id, cuerpo);
    expect(r.status, await r.clone().text()).toBe(200);
    const carpeta = path.join(datos, "vistas-previas", id, segmentos((await r.json()).url)[0]);
    const spec = JSON.parse(fs.readFileSync(path.join(carpeta, "spec.json"), "utf8")) as { graficos_clip?: { tipo: string }[] };
    const html = (fs.readdirSync(carpeta, { recursive: true }) as string[]).filter((f) => f.endsWith(".html")).sort().map((f) => fs.readFileSync(path.join(carpeta, f), "utf8")).join("\n");
    return { spec, html };
  };

  it("con gráficos activos el spec de la vista previa lleva graficos_clip por reglas (sin objeto3d); sin gráficos, no", async () => {
    const id = conFrases();
    const con = await compuesto(id, { graficos: true, graficos_cada_s: 4 });
    expect(con.spec.graficos_clip?.length).toBeGreaterThan(0);
    expect(con.spec.graficos_clip!.some((g) => g.tipo === "objeto3d")).toBe(false);
    const sin = await compuesto(id, { graficos: false });
    expect(sin.spec.graficos_clip).toBeUndefined();
  });

  it("un ajuste de gráficos (versus partida, trazo a mano) cambia el HTML compuesto", async () => {
    const id = conFrases();
    const base = await compuesto(id, { graficos: true, graficos_cada_s: 4 });
    expect(base.spec.graficos_clip!.some((g) => g.tipo === "versus")).toBe(true);
    const partida = await compuesto(id, { graficos: true, graficos_cada_s: 4, versus: "partida" });
    expect(partida.html).not.toBe(base.html);
    const mano = await compuesto(id, { graficos: true, graficos_cada_s: 4, trazo: "mano" });
    expect(mano.html).not.toBe(base.html);
  });
});
