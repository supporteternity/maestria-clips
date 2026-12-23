// Diseño 2026-12-23 chat-lo-que-faltaba, trozo 3: objetos 3D e imágenes en cualquier momento del Reel y quitar gráficos.
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import type Database from "better-sqlite3";
import { prepararApp } from "../ayuda";
import { aplicarCambios, leerRespuestaChat, type ContextoCambios, type EstadoEdicion } from "@/lib/edicion-cambios";
import { choquesDeGraficos, conIdsDeGraficos, graficosEnReel } from "@/lib/graficos-edicion";
import { TIPOS_GRAFICO } from "@/lib/graficos-reglas";
import { planificarGraficos, promptGraficos } from "@/lib/graficos";
import { imagenesDisponibles, prepararImagenes } from "@/lib/imagenes-edicion";
import { subirFotoMarca, borrarFotoMarca } from "@/lib/carruseles";
import { validarSpecEdicion } from "@/lib/spec-edicion";
import { describirCambio } from "@/lib/estudio-vista";
import { fijarEjecutorIA } from "@/lib/ia";

type Obj = Record<string, unknown>;
const DE_SERIE = JSON.parse(fs.readFileSync(path.resolve(__dirname, "../../../motores/reelkit/estilos/maestria/spec.json"), "utf8"));
const base = (extra: Obj = {}): EstadoEdicion => ({ spec: { ...structuredClone(DE_SERIE), cta: { ...DE_SERIE.cta, keyword: "GRATIS" }, ...extra }, cortes: [], recorte: { inicio_s: 0, fin_s: 22 }, velocidad: 1 });
const CTX: ContextoCambios = {
  segments: { speed: 1, segments: [[0, 10], [12, 22]] },
  palabras: [{ w: "Hola" }],
  recorte_original: { inicio_s: 0, fin_s: 22 },
  duracion_bruto_s: 60,
  duracion_reel_s: 20,
  imagenes: [{ id: "logo" }, { id: "foto_a" }],
};
const aplicar = (cambios: unknown[], b = base(), ctx = CTX) => aplicarCambios(b, cambios, ctx);
const lista = (r: ReturnType<typeof aplicar>) => {
  if (!r.ok) throw new Error(JSON.stringify(r.errores));
  return r.resultado.spec.graficos_clip as Obj[];
};
const objeto3d = (x: Obj = {}) => ({ op: "anadir_objeto", t_s: 12, dur_s: 3, objeto: "cohete", ...x });
const imagen = (x: Obj = {}) => ({ op: "anadir_imagen", t_s: 5, dur_s: 2.5, imagen: "logo", ...x });

describe("ids de los gráficos", () => {
  it("los de antes, sin id, lo reciben por orden; los que lo traen lo conservan, y uno nuevo no repite", () => {
    const s = conIdsDeGraficos({ graficos_clip: [{ tipo: "nota", t: 1 }, { tipo: "dato", t: 5, id: "g7" }, { tipo: "golpe", t: 9, id: "g7" }] });
    expect((s.graficos_clip as Obj[]).map((g) => g.id)).toEqual(["g8", "g7", "g9"]);
    expect(conIdsDeGraficos(s)).toBe(s);
    expect(conIdsDeGraficos(null)).toBeNull();
  });
  it("quitar uno no mueve los ids de los demás", () => {
    const b = base({ graficos_clip: [{ tipo: "nota", t: 1, texto: "a" }, { tipo: "nota", t: 6, texto: "b" }, { tipo: "nota", t: 14, texto: "c" }] });
    const r = aplicar([{ op: "quitar_grafico", id: "g1" }, { op: "quitar_grafico", id: "g3" }, imagen()], b);
    expect(lista(r).map((g) => [g.id, g.texto ?? g.imagen])).toEqual([["g2", "b"], ["g4", "logo"]]);
    expect(b.spec.graficos_clip).toHaveLength(3); // la base no se toca
  });
});

describe("aplicarCambios: anadir_objeto, anadir_imagen y quitar_grafico", () => {
  it("el segundo del Reel se guarda en el reloj del clip, con el texto y el índice de su cambio", () => {
    const r = aplicar([imagen({ texto: " Mi logo " }), objeto3d({ texto: null })]);
    expect(lista(r)).toEqual([
      { id: "g1", tipo: "imagen", imagen: "logo", t: 5, dur: 2.5, texto: "Mi logo" },
      { id: "g2", tipo: "objeto3d", objeto: "cohete", t: 14, dur: 3 },
    ]);
    expect(r.ok && [...r.graficos_nuevos]).toEqual([["g1", 0], ["g2", 1]]);
  });
  it("no vale: imagen que no está en la lista (ni una ruta ni una URL), objeto inventado, segundos o textos fuera, campos de más", () => {
    for (const c of [
      imagen({ imagen: "/etc/passwd" }), imagen({ imagen: "https://x.com/a.jpg" }), imagen({ imagen: "foto_de_otro" }), objeto3d({ objeto: "dragón" }),
      imagen({ t_s: 21 }), imagen({ t_s: -1 }), imagen({ dur_s: 1 }), imagen({ dur_s: 6 }), imagen({ texto: "x".repeat(41) }), objeto3d({ texto: "a\nb" }),
      imagen({ archivo: "assets/x.png" }), { op: "quitar_grafico", id: "g1" },
    ]) expect(aplicar([c]).ok, JSON.stringify(c)).toBe(false);
    const sin = aplicar([imagen()], base(), { ...CTX, imagenes: [] });
    expect(!sin.ok && sin.errores[0].motivo).toMatch(/Mi marca/);
  });
  it("con 20 gráficos no cabe otro (el motor solo mira 20), pero sí si se quita uno antes", () => {
    const b = () => base({ graficos_clip: Array.from({ length: 20 }, (_, i) => ({ tipo: "nota", t: i, texto: "x" })) });
    expect(aplicar([imagen()], b()).ok).toBe(false);
    expect(aplicar([{ op: "quitar_grafico", id: "g4" }, imagen()], b()).ok).toBe(true);
  });
  it("si el estilo pide gráficos y aún no se han elegido, lo apunta para que el render los elija", () => {
    const graficos = { cada_s: 5, tipos: ["nota"] };
    const r = aplicar([imagen()], base({ graficos }));
    expect(r.ok && r.resultado.spec.graficos_por_elegir).toBe(true);
    const ya = aplicar([imagen()], base({ graficos, graficos_clip: [] }));
    expect(ya.ok && ya.resultado.spec).not.toHaveProperty("graficos_por_elegir");
  });
  it("la respuesta de Claude con las tres operaciones se lee, y el spec resultante vale", () => {
    expect(leerRespuestaChat({ respuesta: "Hecho.", cambios: [objeto3d(), imagen({ texto: "Hola" }), { op: "quitar_grafico", id: "g1" }], no_se_puede: [] }).ok).toBe(true);
    const r = aplicar([objeto3d(), imagen()], base({ graficos: { cada_s: 5, tipos: ["nota"] } }));
    expect(validarSpecEdicion(r.ok && r.resultado.spec, { estiloTieneEscenas: false }).errores).toEqual([]);
    for (const g of [{ tipo: "imagen", imagen: "../x", t: 1 }, { tipo: "imagen", imagen: "logo", archivo: "/etc/x.png", origen: "/x", t: 1 }, { tipo: "objeto3d", objeto: "dragón", t: 1 }]) {
      expect(validarSpecEdicion(base({ graficos_clip: [g] }).spec, { estiloTieneEscenas: false }).ok).toBe(false);
    }
  });
  it("se cuentan en la lista de cambios en los dos idiomas", () => {
    expect(describirCambio(objeto3d({ t_s: 12.5 }) as never, "en")).toEqual({ clave: "v2.cambio.anadir_objeto", valor: "rocket · 12.5 s" });
    expect(describirCambio(imagen() as never, "es")).toEqual({ clave: "v2.cambio.anadir_imagen", valor: "5 s" });
  });
});

describe("los estilos no pueden pedir imágenes", () => {
  it("«imagen» no es un tipo de estilo ni sale en el prompt que elige los gráficos", () => {
    expect(TIPOS_GRAFICO).not.toContain("imagen");
    expect(promptGraficos({ cada_s: 5, tipos: ["imagen", "nota"] }, [], 20)).not.toMatch(/- imagen:/);
  });
});

describe("choquesDeGraficos: con las mismas cuentas que el motor", () => {
  const m = (t: number) => t;
  const L = { gancho: 2.05, cierre: 18, hayCierre: true };
  const nuevo = (t: number, dur = 2, id = "n") => ({ id, tipo: "imagen", t, dur });
  const choque = (g: Obj, otros: Obj[] = [], apoyos: { id: string; a: number; z: number }[] = []) => choquesDeGraficos([...otros, g], new Set(["n"]), apoyos, m, L);
  const nota = { id: "g1", tipo: "nota", t: 6, dur: 3 };

  it("gancho, cierre, otro gráfico (con 0,3 s de aire) y vídeo de apoyo: motivo y segundos libres", () => {
    expect(choque(nuevo(1))[0].motivo).toBe("No cabe del 1 al 3 s: ahí está el gancho (hasta el 2,1 s). Segundos libres: 2,1–17,8.");
    expect(choque(nuevo(17))[0].motivo).toMatch(/ahí entra el cierre \(en el 18 s\)/);
    const c = choque(nuevo(9.1), [nota]);
    expect(c[0].motivo).toMatch(/otro gráfico \(g1, 6–9 s\)\. Segundos libres: 2,1–5,7, 9,3–17,8\./);
    expect(c[0].motivo_en).toMatch(/another graphic .*Free seconds: 2\.1–5\.7, 9\.3–17\.8\./);
    expect(choque(nuevo(12), [], [{ id: "b0", a: 13, z: 14.5 }])[0].motivo).toMatch(/vídeo de apoyo \(b0, 13–14,5 s\)/);
  });
  it("lo que cabe justo, cabe; y dos nuevos que se pisan entre sí, no", () => {
    for (const t of [2.1, 9.3, 15.8]) expect(choque(nuevo(t), [nota]), String(t)).toEqual([]);
    expect(choquesDeGraficos([nuevo(5, 2, "a"), nuevo(6, 2, "b")], new Set(["a", "b"]), [], m, L).map((x) => x.id)).toEqual(["b"]);
  });
  it("graficosEnReel acorta y quita como graficos.py", () => {
    const r = graficosEnReel([{ id: "g1", tipo: "nota", t: 1, dur: 3 }, { id: "g2", tipo: "nota", t: 4, dur: 5 }, { id: "g3", tipo: "nota", t: 7, dur: 2 }, { id: "g4", tipo: "nota", t: 8, dur: 2 }, { id: "g5", tipo: "nota", t: 17 }], m, L);
    expect(r.map((x) => [x.id, x.a, +x.z.toFixed(2)])).toEqual([["g2", 4, 6.7], ["g3", 7, 9]]);
  });
});

describe("antes del render", () => {
  let db: Database.Database;
  let datos: string;
  const antes = { ...process.env };
  const ids = { marca_id: "M", persona_id: "P" };
  const T = "2026-12-01T00:00:00.000Z";
  const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1]);

  beforeEach(() => {
    ({ db, datos } = prepararApp());
    db.prepare("INSERT INTO persona (id, email, hash_contrasena, hash_recuperacion, creado_en, actualizado_en) VALUES ('P', 'a@b.c', 'x', 'y', ?, ?)").run(T, T);
    for (const m of ["M", "OTRA"]) db.prepare("INSERT INTO marca (id, nombre, creado_en, actualizado_en) VALUES (?, 'Marca', ?, ?)").run(m, T, T);
    delete process.env.MCLIPS_SIMULAR;
    process.env.MCLIPS_BLENDER = path.join(datos, "blender");
    fs.writeFileSync(process.env.MCLIPS_BLENDER, "");
    fs.mkdirSync(path.join(datos, "3d"));
    for (const o of ["cohete", "trofeo"]) fs.writeFileSync(path.join(datos, "3d", `${o}_1f7af5_16a34a_e5322d.webm`), o);
  });
  afterEach(() => {
    fijarEjecutorIA(null);
    process.env = { ...antes };
  });
  const escribir = (spec: Obj, id = "E1") => {
    const ruta = path.join(datos, "ediciones", id, "spec.json");
    fs.mkdirSync(path.dirname(ruta), { recursive: true });
    fs.writeFileSync(ruta, JSON.stringify(spec));
    return ruta;
  };
  const leer = (ruta: string) => JSON.parse(fs.readFileSync(ruta, "utf8")) as Obj & { graficos_clip: Obj[] };
  const tr = () => {
    const ruta = path.join(datos, "tr.json");
    fs.writeFileSync(ruta, JSON.stringify({ palabras: Array.from({ length: 60 }, (_, i) => ({ texto: "hola", inicio: i * 0.5, fin: i * 0.5 + 0.4 })) }));
    return ruta;
  };

  it("hace con Blender solo el objeto nuevo, con un número libre, y reutiliza el de la edición base", async () => {
    const viejo = path.join(datos, "ediciones", "E0", "3d", "obj3d_0.webm");
    fs.mkdirSync(path.dirname(viejo), { recursive: true });
    fs.writeFileSync(viejo, "viejo");
    const hecho = { id: "g1", tipo: "objeto3d", objeto: "monedas", t: 4, dur: 3, archivo: "assets/3d/obj3d_0.webm", origen: viejo };
    const ruta = escribir({ graficos: { cada_s: 5, tipos: ["objeto3d"] }, graficos_clip: [hecho, { id: "g2", tipo: "objeto3d", objeto: "cohete", t: 12, dur: 3 }] });
    const r = await planificarGraficos(db, ids, ruta, tr());
    const nuevo = path.join(datos, "ediciones", "E1", "3d", "obj3d_1.webm");
    expect(r).toEqual({ aviso: null, entradas: { obj3d_0: viejo, obj3d_1: nuevo } });
    expect(fs.readFileSync(nuevo, "utf8")).toBe("cohete");
    expect(leer(ruta).graficos_clip).toEqual([hecho, { id: "g2", tipo: "objeto3d", objeto: "cohete", t: 12, dur: 3, archivo: "assets/3d/obj3d_1.webm", origen: nuevo }]);
  });
  it("sin Blender, el Reel sale sin el objeto nuevo y con aviso; lo demás se queda", async () => {
    fs.rmSync(process.env.MCLIPS_BLENDER!);
    const ruta = escribir({ graficos_clip: [{ id: "g1", tipo: "nota", t: 2, texto: "a" }, { id: "g2", tipo: "objeto3d", objeto: "cohete", t: 12, dur: 3 }] });
    const r = await planificarGraficos(db, ids, ruta, tr());
    expect(r.aviso).toMatch(/sin un objeto 3D: no está instalado Blender/);
    expect(leer(ruta).graficos_clip.map((g) => g.id)).toEqual(["g1"]);
  });
  it("una edición sin planificar elige los gráficos del estilo sin perder los de la persona, que mandan si se pisan", async () => {
    const respuesta = JSON.stringify({ graficos: [{ tipo: "golpe", t: 5, dur: 1.5, palabra: "UNO" }, { tipo: "golpe", t: 13, dur: 1.5, palabra: "PISA" }, { tipo: "golpe", t: 21, dur: 1.5, palabra: "DOS" }] });
    fijarEjecutorIA(async (_p, args) => {
      if (args.includes("--version")) return { codigo: 0, salida: "2.1.337 (Claude Code)" };
      if (args[0] === "auth") return { codigo: 0, salida: JSON.stringify({ loggedIn: true }) };
      return { codigo: 0, salida: respuesta, stdout: respuesta };
    });
    const ruta = escribir({ graficos: { cada_s: 8, tipos: ["golpe"] }, graficos_por_elegir: true, graficos_clip: [{ id: "g1", tipo: "objeto3d", objeto: "cohete", t: 12, dur: 3 }] });
    const r = await planificarGraficos(db, ids, ruta, tr());
    expect(Object.keys(r.entradas)).toEqual(["obj3d_0"]);
    const s = leer(ruta);
    expect(s.graficos_clip.map((g) => g.objeto ?? g.palabra)).toEqual(["cohete", "UNO", "DOS"]);
    expect(s).not.toHaveProperty("graficos_por_elegir");
  });
  it("las imágenes son las de la marca y las del clip; las referencias de estilo y las de otra marca no salen", () => {
    subirFotoMarca(db, ids, "foto", PNG);
    subirFotoMarca(db, ids, "estilo", PNG);
    subirFotoMarca(db, { ...ids, marca_id: "OTRA" }, "foto", PNG);
    fs.mkdirSync(path.join(datos, "paginas", "C"), { recursive: true });
    fs.writeFileSync(path.join(datos, "paginas", "C", "p1.jpg"), "jpg");
    fs.writeFileSync(path.join(datos, "paginas", "C", "paginas.json"), JSON.stringify({ paginas: [{ id: "p1", nombre: "Ejemplo", captura: true }, { id: "p2", nombre: "Sin captura", captura: false }], buscado_en: null }));
    const l = imagenesDisponibles(db, "M", "C");
    expect(l.map((x) => x.nombre)).toEqual(["Foto 1", "Ejemplo"]);
    expect(l[0].id).toMatch(/^foto_[0-9a-z]{26}$/);
    expect(l[1].id).toBe("pagina_p1");
    expect(JSON.stringify(l)).not.toContain(datos);
  });
  it("copia la imagen junto al spec; la hija usa esa copia aunque se borre de Mi marca; la que no está se quita con aviso", () => {
    const nombre = subirFotoMarca(db, ids, "foto", PNG).marca.fotos[0].nombre;
    const id = nombre.replace(".png", "");
    const g = { id: "g1", tipo: "imagen", imagen: id, t: 5, dur: 2 };
    const ruta = escribir({ graficos_clip: [g] });
    const r = prepararImagenes(db, ruta, { marca_id: "M", clip_id: "C" });
    const copia = path.join(datos, "ediciones", "E1", "imagenes", "imagen_0.png");
    expect(r).toEqual({ aviso: null, entradas: { imagen_0: copia } });
    expect(leer(ruta).graficos_clip).toEqual([{ ...g, archivo: "assets/imagenes/imagen_0.png", origen: copia }]);

    borrarFotoMarca(db, "M", nombre);
    const hija = escribir({ graficos_clip: [...leer(ruta).graficos_clip, { ...g, id: "g2", t: 9 }] }, "E2");
    const r2 = prepararImagenes(db, hija, { marca_id: "M", clip_id: "C" });
    expect(r2.entradas).toEqual({ imagen_0: copia });
    expect(r2.aviso).toMatch(/sin una imagen/);
    expect(leer(hija).graficos_clip.map((x) => x.id)).toEqual(["g1"]);
  });
  it("una imagen de otra marca o un origen de fuera de las ediciones no se cuela", () => {
    const ajena = subirFotoMarca(db, { ...ids, marca_id: "OTRA" }, "foto", PNG).marca.fotos[0].nombre.replace(".png", "");
    const fuera = path.join(datos, "secreto.png");
    fs.writeFileSync(fuera, "x");
    const ruta = escribir({ graficos_clip: [{ id: "g1", tipo: "imagen", imagen: ajena, t: 5, dur: 2 }, { id: "g2", tipo: "imagen", imagen: "../x", archivo: "assets/imagenes/imagen_0.png", origen: fuera, t: 9, dur: 2 }] });
    const r = prepararImagenes(db, ruta, { marca_id: "M", clip_id: "C" });
    expect(r.entradas).toEqual({});
    expect(leer(ruta).graficos_clip).toEqual([]);
  });
});
