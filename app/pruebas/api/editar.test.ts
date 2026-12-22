// POST /api/clips/:id/editar y POST /api/estilos/:id/validar (contrato, reglas 14–15) con un kit de reelkit falso
// y los motores Python y ffmpeg reales sobre un vídeo sintético.
import { describe, it, expect, beforeAll, beforeEach, afterEach, onTestFinished, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { videoDePrueba } from "../video-prueba";
import { prepararApp, peticion, cookieDe, params } from "../ayuda";
import * as sesion from "@/app/api/sesion/route";
import * as editar from "@/app/api/clips/[id]/editar/route";
import * as validar from "@/app/api/estilos/[id]/validar/route";
import { colaDeLaApp } from "@/lib/trabajos";
import { fijarEspacioLibre } from "@/lib/sistema";
import { fijarLogo } from "@/lib/marca";

// Renderizan vídeo con ffmpeg: con la máquina cargada superan los 5 s por defecto.
vi.setConfig({ testTimeout: 90_000 }); // cola real con el kit falso: con el Mac cargado pasaba de 30 s
import { nuevoId } from "@/lib/ulid";
import type Database from "better-sqlite3";

const KIT_FALSO = `
import os, shutil, sys
def detect_speech(src, noise=-35, min_sil=0.2, pad=0.06):
    return [[0.0, 3.0]]
if __name__ == "__main__":
    a = sys.argv[1:]
    if a[0] == "init":
        os.makedirs(os.path.join(a[1], "assets"), exist_ok=True)
        open(os.path.join(a[1], "index.html"), "w").write("<html></html>")
    elif a[0] == "render":
        import json
        if json.load(open("spec.json")).get("romper"):
            sys.exit("check con errores: corrígelos antes de renderizar")
        os.makedirs("renders", exist_ok=True)
        shutil.copy("assets/talk_tight.mp4", "renders/" + a[1] + ".mp4")
        print("OK renders/" + a[1] + ".mp4")
`;

let db: Database.Database;
let datos: string;
let cookie: string;
let muestra: string; // vídeo sintético de 6 s
let kit: string;
let ids: { marca_id: string; persona_id: string };
const T = "2026-12-01T00:00:00Z";

beforeAll(() => {
  const c = fs.mkdtempSync(path.join(os.tmpdir(), "mclips-edit-"));
  muestra = videoDePrueba(["-f", "lavfi", "-i", "mandelbrot=size=320x180:rate=15", "-f", "lavfi", "-i", "sine=frequency=440", "-t", "6", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac"]);
  kit = path.join(c, "kit");
  fs.mkdirSync(kit);
  fs.writeFileSync(path.join(kit, "reelkit.py"), KIT_FALSO);
});

beforeEach(async () => {
  ({ db, datos } = prepararApp());
  process.env.MCLIPS_REELKIT = kit;
  cookie = cookieDe(await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: "ana@ejemplo.com", contrasena: "contrasena-larga" } })));
  ids = { marca_id: (db.prepare("SELECT id FROM marca").get() as { id: string }).id, persona_id: (db.prepare("SELECT id FROM persona").get() as { id: string }).id };
});
afterEach(() => delete process.env.MCLIPS_REELKIT);

function ponerArchivo(relativa: string, origen: string): string {
  const destino = path.join(datos, relativa);
  fs.mkdirSync(path.dirname(destino), { recursive: true });
  fs.copyFileSync(origen, destino);
  return relativa;
}

const PALABRAS = [
  { texto: "antes", inicio: 9.0, fin: 9.4 }, // fuera del clip (10–16)
  { texto: "hola", inicio: 10.5, fin: 11.0 },
  { texto: "mundo.", inicio: 12.0, fin: 12.5 },
  { texto: "cortada", inicio: 15.8, fin: 16.2 }, // acaba después del final del clip: fuera
  { texto: "despues", inicio: 17.0, fin: 17.4 },
];

/** Bruto (con o sin transcripción) y un clip de 10 a 16 s con su vídeo. */
function clipConBruto(conTranscripcion = true): { clip: string; bruto: string } {
  const bruto = nuevoId(), clip = nuevoId();
  let tr: string | null = null;
  if (conTranscripcion) {
    tr = `brutos/${bruto}/transcripcion.json`;
    fs.mkdirSync(path.join(datos, `brutos/${bruto}`), { recursive: true });
    fs.writeFileSync(path.join(datos, tr), JSON.stringify({ idioma: "es", palabras: PALABRAS }));
  }
  db.prepare("INSERT INTO bruto (id, marca_id, persona_id, origen, ruta, transcripcion_ruta, creado_en, actualizado_en) VALUES (?, ?, ?, 'archivo', ?, ?, ?, ?)").run(bruto, ids.marca_id, ids.persona_id, `brutos/${bruto}/original.mp4`, tr, T, T);
  const ruta = ponerArchivo(`clips/${clip}.mp4`, muestra);
  db.prepare("INSERT INTO clip (id, marca_id, persona_id, bruto_id, inicio_s, fin_s, ruta, creado_en, actualizado_en) VALUES (?, ?, ?, ?, 10, 16, ?, ?, ?)").run(clip, ids.marca_id, ids.persona_id, bruto, ruta, T, T);
  return { clip, bruto };
}

function estilo(estado: "borrador" | "validado" | "roto", carpeta = true, archivos = ["spec.json", "muestra.mp4", "transcripcion.json"]): string {
  const id = nuevoId();
  const rel = `estilos/${id}`;
  if (carpeta) {
    for (const f of archivos) {
      if (f === "muestra.mp4") ponerArchivo(`${rel}/muestra.mp4`, muestra);
      else if (f === "spec.json") { fs.mkdirSync(path.join(datos, rel), { recursive: true }); fs.writeFileSync(path.join(datos, rel, f), JSON.stringify({ scenes: [] })); }
      else { fs.mkdirSync(path.join(datos, rel), { recursive: true }); fs.writeFileSync(path.join(datos, rel, f), JSON.stringify({ palabras: PALABRAS.slice(1, 3).map((p) => ({ ...p, inicio: p.inicio - 10, fin: p.fin - 10 })) })); }
    }
  }
  db.prepare("INSERT INTO estilo (id, marca_id, persona_id, nombre, carpeta, motor, estado, creado_en, actualizado_en) VALUES (?, ?, ?, 'Maestría', ?, 'reelkit', ?, ?, ?)").run(id, ids.marca_id, ids.persona_id, rel, estado, T, T);
  return id;
}

const pedirEditar = (clip: string, cuerpo: unknown) => editar.POST(peticion("POST", `/api/clips/${clip}/editar`, { cookie, cuerpo }), params({ id: clip }));
const pedirValidar = (id: string) => validar.POST(peticion("POST", `/api/estilos/${id}/validar`, { cookie }), params({ id }));
async function terminar(r: Response) {
  expect(r.status, await r.clone().text()).toBe(202);
  const { trabajo_id } = await r.json();
  await colaDeLaApp(db).esperarVacia();
  return db.prepare("SELECT estado, resultado_json FROM trabajo WHERE id = ?").get(trabajo_id) as { estado: string; resultado_json: string };
}

describe("POST /api/clips/:id/editar", () => {
  it("renderiza con el estilo, crea un clip nuevo con el vídeo editado y deja el original intacto", async () => {
    const { clip, bruto } = clipConBruto();
    const t = await terminar(await pedirEditar(clip, { estilo_id: estilo("validado"), spec: { scenes: [] } }));
    expect(t.estado).toBe("hecho");
    const clips = db.prepare("SELECT * FROM clip WHERE bruto_id = ? AND eliminado_en IS NULL ORDER BY id").all(bruto) as { id: string; inicio_s: number; fin_s: number; ruta: string }[];
    expect(clips).toHaveLength(2);
    const nuevo = clips.find((c) => c.id !== clip)!;
    expect(JSON.parse(t.resultado_json).datos.clip_id).toBe(nuevo.id);
    expect([nuevo.inicio_s, nuevo.fin_s]).toEqual([10, 16]);
    expect(fs.statSync(path.join(datos, nuevo.ruta)).size).toBeGreaterThan(1000);
    expect(clips.find((c) => c.id === clip)!.ruta).toBe(`clips/${clip}.mp4`);
  });

  it("al motor le llegan solo las palabras del clip, con los tiempos en su reloj", async () => {
    const { clip } = clipConBruto();
    await terminar(await pedirEditar(clip, { estilo_id: estilo("validado"), spec: { scenes: [] } }));
    const carpeta = path.join(datos, "ediciones");
    const tr = fs.readdirSync(carpeta).map((d) => path.join(carpeta, d, "transcripcion.json")).find(fs.existsSync)!;
    const p = JSON.parse(fs.readFileSync(tr, "utf8")).palabras;
    expect(p.map((x: { texto: string }) => x.texto)).toEqual(["hola", "mundo."]);
    expect(p[0]).toMatchObject({ inicio: 0.5, fin: 1 });
    expect(p[1]).toMatchObject({ inicio: 2, fin: 2.5 });
  });

  it("507 sin_espacio al encolar: no deja la carpeta ediciones/<id> huérfana ni crea trabajo ni edición", async () => {
    const { clip } = clipConBruto();
    const e = estilo("validado");
    fijarEspacioLibre(() => 2 * 1024 ** 3 - 1);
    try {
      const r = await pedirEditar(clip, { estilo_id: e });
      expect(r.status).toBe(507);
      expect((await r.json()).error.codigo).toBe("sin_espacio");
    } finally {
      fijarEspacioLibre(null);
    }
    const carpeta = path.join(datos, "ediciones");
    expect(fs.existsSync(carpeta) ? fs.readdirSync(carpeta) : []).toEqual([]);
    expect((db.prepare("SELECT COUNT(*) n FROM trabajo").get() as { n: number }).n).toBe(0);
    expect((db.prepare("SELECT COUNT(*) n FROM edicion").get() as { n: number }).n).toBe(0);
  });

  it("logo de Mi marca: el render lleva entradas.logo con el logo actual; sin logo propio o si no es imagen, no lleva", async () => {
    const entradaDe = (trabajo_id: string) => JSON.parse((db.prepare("SELECT entrada_json FROM trabajo WHERE id = ?").get(trabajo_id) as { entrada_json: string }).entrada_json);
    const e = estilo("validado");
    // El logo se decide al encolar (editar-con-estilo.ts): el render no hace falta. Un reelkit falso que devuelve el vídeo
    // en el acto evita 3 renders (~9 s cada uno; con el Mac muy cargado la prueba pasaba de los 90 s).
    const real = path.resolve(process.cwd(), "..", "motores");
    const raiz = fs.mkdtempSync(path.join(os.tmpdir(), "mclips-edit-raiz-"));
    fs.mkdirSync(path.join(raiz, "motores", "reelkit"), { recursive: true });
    fs.writeFileSync(
      path.join(raiz, "motores", "reelkit", "ejecutar.py"),
      `import shutil, sys\nsys.path.insert(0, ${JSON.stringify(real)})\nfrom comun import motor\ndef trabajo(ctx):\n    d = ctx.salida / "video.mp4"\n    shutil.copyfile(ctx.ruta_entrada("video"), d)\n    ctx.anadir_archivo(d, "video")\nsys.exit(motor.ejecutar("reelkit", trabajo))\n`,
    );
    process.env.MCLIPS_RAIZ = raiz;
    onTestFinished(() => void delete process.env.MCLIPS_RAIZ);
    const pedir = async () => {
      const r = await pedirEditar(clipConBruto().clip, { estilo_id: e });
      expect(r.status).toBe(202);
      const { trabajo_id } = await r.json();
      await colaDeLaApp(db).esperarVacia();
      return entradaDe(trabajo_id).entradas;
    };
    expect((await pedir()).logo).toBeUndefined();
    fs.mkdirSync(path.join(datos, "marca"), { recursive: true });
    fs.writeFileSync(path.join(datos, "marca/logo-A.limpio.png"), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]));
    fijarLogo(db, ids.marca_id, "marca/logo-A.limpio.png");
    expect((await pedir()).logo).toBe(path.join(datos, "marca/logo-A.limpio.png"));
    fs.writeFileSync(path.join(datos, "marca/logo-B.png"), "<svg></svg>");
    fijarLogo(db, ids.marca_id, "marca/logo-B.png");
    expect((await pedir()).logo).toBeUndefined();
  });

  it("si el render falla, el trabajo falla y no se crea ningún clip", async () => {
    const { clip, bruto } = clipConBruto();
    const t = await terminar(await pedirEditar(clip, { estilo_id: estilo("validado"), spec: { romper: true } }));
    expect(t.estado).toBe("fallido");
    expect((db.prepare("SELECT COUNT(*) AS n FROM clip WHERE bruto_id = ?").get(bruto) as { n: number }).n).toBe(1);
  });

  it("sin spec usa el spec.json de la carpeta del estilo", async () => {
    const { clip, bruto } = clipConBruto();
    const ok = await terminar(await pedirEditar(clip, { estilo_id: estilo("validado") }));
    expect(ok.estado).toBe("hecho");
    // Prueba de que se usa el del estilo: ese spec hace romper al motor de prueba.
    const e = estilo("validado");
    fs.writeFileSync(path.join(datos, "estilos", e, "spec.json"), JSON.stringify({ romper: true }));
    const t = await terminar(await pedirEditar(clip, { estilo_id: e }));
    expect(t.estado).toBe("fallido");
    expect((db.prepare("SELECT COUNT(*) AS n FROM clip WHERE bruto_id = ? AND eliminado_en IS NULL").get(bruto) as { n: number }).n).toBe(2);
  });

  it("sin spec y sin spec.json en el estilo → 409 estilo_incompleto", async () => {
    const { clip } = clipConBruto();
    const r = await pedirEditar(clip, { estilo_id: estilo("validado", true, ["muestra.mp4", "transcripcion.json"]) });
    expect(r.status).toBe(409);
    expect((await r.json()).error.codigo).toBe("estilo_incompleto");
  });

  it("estilo sin validar → 409 estilo_no_validado", async () => {
    const { clip } = clipConBruto();
    for (const e of ["borrador", "roto"] as const) {
      const r = await pedirEditar(clip, { estilo_id: estilo(e), spec: {} });
      expect(r.status).toBe(409);
      expect((await r.json()).error.codigo).toBe("estilo_no_validado");
    }
  });

  it("bruto sin transcribir → 409 sin_transcripcion", async () => {
    const { clip } = clipConBruto(false);
    const r = await pedirEditar(clip, { estilo_id: estilo("validado"), spec: {} });
    expect(r.status).toBe(409);
    expect((await r.json()).error.codigo).toBe("sin_transcripcion");
  });

  it("400 sin estilo o con spec que no es un objeto; 404 si no existe el clip o el estilo", async () => {
    const { clip } = clipConBruto();
    const e = estilo("validado");
    expect((await pedirEditar(clip, { spec: {} })).status).toBe(400);
    expect((await pedirEditar(clip, { estilo_id: e, spec: [1] })).status).toBe(400);
    expect((await pedirEditar(clip, { estilo_id: e, spec: "x" })).status).toBe(400);
    expect((await pedirEditar(clip, { estilo_id: "NO-EXISTE", spec: {} })).status).toBe(404);
    expect((await pedirEditar("NO-EXISTE", { estilo_id: e, spec: {} })).status).toBe(404);
  });

  it("sin sesión → 401", async () => {
    const r = await editar.POST(peticion("POST", "/api/clips/x/editar", { cuerpo: {} }), params({ id: "x" }));
    expect(r.status).toBe(401);
  });
});

describe("H45: un clip con una edición en curso no se edita otra vez", () => {
  const ediciones = (clip: string) =>
    (db.prepare("SELECT id FROM trabajo WHERE tipo = 'reelkit' AND json_extract(entrada_json, '$.dominio.clip_id') = ? ORDER BY id").all(clip) as { id: string }[]).map((f) => f.id);
  /** Una edición del clip ya en marcha, metida a mano (en_curso: la cola no la despacha). */
  function edicionAMano(clip: string, cambios: { estado?: string; eliminado_en?: string | null; tipo?: string } = {}): string {
    const id = nuevoId();
    db.prepare("INSERT INTO trabajo (id, marca_id, persona_id, tipo, pesado, estado, entrada_json, creado_en, actualizado_en, eliminado_en) VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?, ?)").run(
      id, ids.marca_id, ids.persona_id, cambios.tipo ?? "reelkit", cambios.estado ?? "en_curso",
      JSON.stringify({ entradas: {}, opciones: {}, dominio: { clip_id: clip, estilo_id: "X" } }), T, T, cambios.eliminado_en ?? null,
    );
    return id;
  }

  it("dos pulsaciones seguidas: la segunda → 409 edicion_en_curso con el id del trabajo en curso, y solo hay un trabajo", async () => {
    const { clip } = clipConBruto();
    const e = estilo("validado");
    const r1 = await pedirEditar(clip, { estilo_id: e });
    expect(r1.status).toBe(202);
    const { trabajo_id } = await r1.json();
    const r2 = await pedirEditar(clip, { estilo_id: e, palabra: "OTRA" });
    expect(r2.status).toBe(409);
    const { error } = await r2.json();
    expect(error).toMatchObject({ codigo: "edicion_en_curso", mensaje: "Este clip ya se está editando. Espera a que acabe.", trabajo_id });
    expect(error.mensaje_en).toBeTruthy();
    expect(ediciones(clip)).toEqual([trabajo_id]);
    await colaDeLaApp(db).esperarVacia();
  });

  it("dos peticiones a la vez: una entra (202) y la otra no (409); un solo trabajo y una sola carpeta de edición", async () => {
    const { clip } = clipConBruto();
    const e = estilo("validado");
    const rs = await Promise.all([pedirEditar(clip, { estilo_id: e }), pedirEditar(clip, { estilo_id: e })]);
    expect(rs.map((r) => r.status).sort()).toEqual([202, 409]);
    expect(ediciones(clip)).toHaveLength(1);
    expect(fs.readdirSync(path.join(datos, "ediciones"))).toHaveLength(1);
    await colaDeLaApp(db).esperarVacia();
  });

  it("una edición en curso del clip (en_cola o en_curso) bloquea; hecha, fallida o borrada no", async () => {
    const { clip } = clipConBruto();
    const e = estilo("validado");
    const activa = edicionAMano(clip);
    const r = await pedirEditar(clip, { estilo_id: e });
    expect(r.status).toBe(409);
    expect((await r.json()).error.trabajo_id).toBe(activa);
    db.prepare("UPDATE trabajo SET estado = 'hecho' WHERE id = ?").run(activa);
    edicionAMano(clip, { estado: "fallido" });
    edicionAMano(clip, { estado: "en_curso", eliminado_en: T });
    expect((await terminar(await pedirEditar(clip, { estilo_id: e }))).estado).toBe("hecho");
  });

  it("no bloquean la edición de otro clip ni otro tipo de trabajo del mismo clip", async () => {
    const { clip } = clipConBruto();
    const otro = clipConBruto().clip;
    edicionAMano(otro);
    edicionAMano(clip, { tipo: "versiones" });
    expect((await terminar(await pedirEditar(clip, { estilo_id: estilo("validado") }))).estado).toBe("hecho");
  });
});

describe("regla 48: la palabra del cierre", () => {
  const conPalabra = (id: string) => fs.writeFileSync(path.join(datos, `estilos/${id}/spec.json`), JSON.stringify({ scenes: [], cta: { keyword: "PALABRA", label: "Comenta:" } }));
  const specDeLaEdicion = () => {
    const [d] = fs.readdirSync(path.join(datos, "ediciones"));
    return JSON.parse(fs.readFileSync(path.join(datos, "ediciones", d, "spec.json"), "utf8"));
  };

  it("estilo con «PALABRA» de relleno y sin `palabra` → 400 campo palabra, sin encolar", async () => {
    const { clip } = clipConBruto();
    const id = estilo("validado");
    conPalabra(id);
    for (const cuerpo of [{ estilo_id: id }, { estilo_id: id, palabra: "  " }]) {
      const r = await pedirEditar(clip, cuerpo);
      expect(r.status).toBe(400);
      const { error } = await r.json();
      expect(error.campo).toBe("palabra");
      expect(error.mensaje).toBe("Escribe la palabra que la gente comentará (sale en el cierre del reel).");
    }
    expect((db.prepare("SELECT COUNT(*) n FROM trabajo").get() as { n: number }).n).toBe(0);
  });

  it("con `palabra` la pone en cta.keyword del spec de la edición y deja el del estilo intacto", async () => {
    const { clip } = clipConBruto();
    const id = estilo("validado");
    conPalabra(id);
    expect((await terminar(await pedirEditar(clip, { estilo_id: id, palabra: " SALVAJE " }))).estado).toBe("hecho");
    expect(specDeLaEdicion().cta).toEqual({ keyword: "SALVAJE", label: "Comenta:" });
    expect(JSON.parse(fs.readFileSync(path.join(datos, `estilos/${id}/spec.json`), "utf8")).cta.keyword).toBe("PALABRA");
  });

  // Revisión adversarial (22-dic, A3): sin cierre (cta.activo false) no hay palabra que poner en el cierre.
  it("con cta.activo false no pide la palabra ni la escribe en cta.keyword", async () => {
    const { clip } = clipConBruto();
    const id = estilo("validado");
    fs.writeFileSync(path.join(datos, `estilos/${id}/spec.json`), JSON.stringify({ scenes: [], cta: { keyword: "PALABRA", label: "Comenta:", activo: false } }));
    expect((await terminar(await pedirEditar(clip, { estilo_id: id, palabra: "SALVAJE" }))).estado).toBe("hecho");
    expect(specDeLaEdicion().cta).toEqual({ keyword: "PALABRA", label: "Comenta:", activo: false });
  });

  // Montaje de prueba del 12-dic (informe 32 §10): los estilos del dueño traen el aviso «Comenta <b>PALABRA</b> ↓» y la
  // app solo cambiaba cta.keyword, así que el vídeo decía PALABRA antes del cierre. El aviso es HTML: la palabra va escapada.
  const conAviso = (id: string, keyword = "PALABRA") =>
    fs.writeFileSync(path.join(datos, `estilos/${id}/spec.json`), JSON.stringify({ scenes: [], teaser: { html: "Comenta <b>PALABRA</b> ↓", from: 8 }, cta: { keyword, label: "Comenta:" } }));

  it("con `palabra` la pone también en el aviso de antes del cierre (teaser.html), escapada", async () => {
    const { clip } = clipConBruto();
    const id = estilo("validado");
    conAviso(id);
    expect((await terminar(await pedirEditar(clip, { estilo_id: id, palabra: "SALVAJE" }))).estado).toBe("hecho");
    expect(specDeLaEdicion().teaser).toEqual({ html: "Comenta <b>SALVAJE</b> ↓", from: 8 });
    expect(JSON.parse(fs.readFileSync(path.join(datos, `estilos/${id}/spec.json`), "utf8")).teaser.html).toBe("Comenta <b>PALABRA</b> ↓");
  });

  // Prueba real del 14-dic: un estilo copiado de un Reel trae «Escríbeme PALABRA» en el texto del DM del cierre. Son textos
  // planos (el motor los escapa): la palabra entra tal cual.
  it("con `palabra` la pone también en el texto del DM y en la etiqueta del cierre", async () => {
    const { clip } = clipConBruto();
    const id = estilo("validado");
    fs.writeFileSync(path.join(datos, `estilos/${id}/spec.json`), JSON.stringify({ scenes: [], cta: { keyword: "PALABRA", label: "Escribe PALABRA:", dm_text: "Escríbeme PALABRA y te lo mando" } }));
    expect((await terminar(await pedirEditar(clip, { estilo_id: id, palabra: "A&B$&" }))).estado).toBe("hecho");
    expect(specDeLaEdicion().cta).toMatchObject({ keyword: "A&B$&", label: "Escribe A&B$&:", dm_text: "Escríbeme A&B$& y te lo mando" });
  });

  it("una palabra con símbolos de HTML entra en el aviso como texto", async () => {
    const { clip } = clipConBruto();
    const id = estilo("validado");
    conAviso(id);
    expect((await terminar(await pedirEditar(clip, { estilo_id: id, palabra: "A&B<i>" }))).estado).toBe("hecho");
    expect(specDeLaEdicion().teaser.html).toBe("Comenta <b>A&amp;B&lt;i&gt;</b> ↓");
  });

  it("una palabra con «$&» entra tal cual en el aviso (sin patrones de reemplazo)", async () => {
    const { clip } = clipConBruto();
    const id = estilo("validado");
    conAviso(id);
    expect((await terminar(await pedirEditar(clip, { estilo_id: id, palabra: "GANA$&$1" }))).estado).toBe("hecho");
    expect(specDeLaEdicion().teaser.html).toBe("Comenta <b>GANA$&amp;$1</b> ↓");
  });

  it("sin `palabra` y con la palabra fija del estilo, el aviso dice esa palabra", async () => {
    const { clip } = clipConBruto();
    const id = estilo("validado");
    conAviso(id, "GUIA");
    expect((await terminar(await pedirEditar(clip, { estilo_id: id }))).estado).toBe("hecho");
    expect(specDeLaEdicion().teaser.html).toBe("Comenta <b>GUIA</b> ↓");
  });

  it("400 si `palabra` no es texto o pasa de 30 caracteres", async () => {
    const { clip } = clipConBruto();
    const id = estilo("validado");
    for (const palabra of [3, "X".repeat(31), "DOS\nLINEAS"]) {
      const r = await pedirEditar(clip, { estilo_id: id, palabra });
      expect(r.status).toBe(400);
      expect((await r.json()).error.campo).toBe("palabra");
    }
  });
});

describe("POST /api/estilos/:id/validar", () => {
  it("render de la muestra bien → el estilo queda validado", async () => {
    const id = estilo("borrador");
    const t = await terminar(await pedirValidar(id));
    expect(t.estado).toBe("hecho");
    const e = db.prepare("SELECT estado, validado_en FROM estilo WHERE id = ?").get(id) as { estado: string; validado_en: string | null };
    expect(e.estado).toBe("validado");
    expect(e.validado_en).toBeTruthy();
    // Regla 49: el render de la prueba queda en la carpeta del estilo para enseñarlo en su ficha.
    expect(fs.statSync(path.join(datos, "estilos", id, "prueba.mp4")).size).toBeGreaterThan(1000);
  });

  it("render que falla → el estilo queda roto y el trabajo fallido", async () => {
    const id = estilo("borrador");
    fs.writeFileSync(path.join(datos, "estilos", id, "spec.json"), JSON.stringify({ romper: true }));
    const t = await terminar(await pedirValidar(id));
    expect(t.estado).toBe("fallido");
    expect((db.prepare("SELECT estado FROM estilo WHERE id = ?").get(id) as { estado: string }).estado).toBe("roto");
  });

  it("falta algo en la carpeta → 409 estilo_incompleto que dice qué falta", async () => {
    const id = estilo("borrador", true, ["spec.json"]);
    const r = await pedirValidar(id);
    expect(r.status).toBe(409);
    const e = (await r.json()).error;
    expect(e.codigo).toBe("estilo_incompleto");
    expect(e.mensaje).toContain("muestra.mp4");
    expect(e.mensaje).toContain("transcripcion.json");
  });

  it("404 si no existe", async () => {
    expect((await pedirValidar("NO-EXISTE")).status).toBe(404);
  });
});

describe("capturas del estilo (estilos/<id>/capturas/)", () => {
  /** Cabecera JPEG (FF D8 FF): lo que mira el validador; el motor no llega a abrirla en estas pruebas. */
  const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10]);
  function conCapturas(): string {
    const id = estilo("validado");
    const dir = path.join(datos, "estilos", id, "capturas");
    fs.mkdirSync(dir, { recursive: true });
    // 3.5 de DECISIONES-dueño-2026-12-16: editar pasa el validador completo, que mira el contenido de las imágenes (antes «jpg»).
    fs.writeFileSync(path.join(dir, "producto.jpg"), JPG);
    // Un PNG de verdad (1×1): el motor convierte las capturas PNG a JPG y uno falso daría captura_ilegible.
    fs.writeFileSync(path.join(dir, "pagina_oficial.png"), Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==", "base64"));
    fs.writeFileSync(path.join(dir, "notas.txt"), "no es imagen");
    fs.writeFileSync(path.join(dir, "Nombre-Raro.jpg"), JPG); // nombre no válido para el motor
    return id;
  }
  const entradasDelUltimoTrabajo = () => {
    const f = db.prepare("SELECT entrada_json FROM trabajo WHERE tipo = 'reelkit' ORDER BY creado_en DESC, id DESC LIMIT 1").get() as { entrada_json: string };
    return JSON.parse(f.entrada_json).entradas as Record<string, string>;
  };

  it("validar pasa al motor cada imagen de capturas/ como captura_<nombre> e ignora lo que no es imagen o no tiene nombre válido", async () => {
    const id = conCapturas();
    const t = await terminar(await pedirValidar(id));
    expect(t.estado).toBe("hecho");
    const e = entradasDelUltimoTrabajo();
    expect(Object.keys(e).filter((k) => k.startsWith("captura_")).sort()).toEqual(["captura_pagina_oficial", "captura_producto"]);
    expect(e.captura_producto).toBe(path.join(datos, "estilos", id, "capturas", "producto.jpg"));
  });

  it("editar también las pasa", async () => {
    const { clip } = clipConBruto();
    await terminar(await pedirEditar(clip, { estilo_id: conCapturas() }));
    expect(Object.keys(entradasDelUltimoTrabajo()).filter((k) => k.startsWith("captura_")).sort()).toEqual(["captura_pagina_oficial", "captura_producto"]);
  });

  /** Páginas oficiales guardadas de un clip (regla 46), como las deja el trabajo «paginas». */
  function paginasDelClip(clip: string) {
    const dir = path.join(datos, "paginas", clip);
    fs.mkdirSync(dir, { recursive: true });
    const p = (id: string, captura: boolean) => ({ id, nombre: id, url: `https://${id}.com/`, frase: "x", captura, contradice: false, explicacion: null });
    fs.writeFileSync(path.join(dir, "paginas.json"), JSON.stringify({ paginas: [p("p1", true), p("p2", false)], buscado_en: T }));
    fs.writeFileSync(path.join(dir, "p1.jpg"), "jpg");
    return dir;
  }

  it("FR-043 (regla 46): con `paginas`, la captura de la página del clip sustituye a la del estilo en ese hueco", async () => {
    const { clip } = clipConBruto();
    const dir = paginasDelClip(clip);
    const t = await terminar(await pedirEditar(clip, { estilo_id: conCapturas(), paginas: { producto: "p1", nueva: "p1" } }));
    expect(t.estado).toBe("hecho");
    const e = entradasDelUltimoTrabajo();
    expect(e.captura_producto).toBe(path.join(dir, "p1.jpg"));
    expect(e.captura_nueva).toBe(path.join(dir, "p1.jpg"));
    expect(e.captura_pagina_oficial).toMatch(/estilos/); // la del estilo que no se sustituye, sigue
  });

  it("FR-043: `paginas` mal → 400 datos_invalidos sin encolar (hueco con otro nombre, página que no existe o sin captura)", async () => {
    const { clip } = clipConBruto();
    paginasDelClip(clip);
    const est = conCapturas();
    for (const paginas of [{ "Mal-Nombre": "p1" }, { producto: "p7" }, { producto: "p2" }, { producto: 3 }, ["p1"], "p1"]) {
      const r = await pedirEditar(clip, { estilo_id: est, paginas });
      expect(r.status, JSON.stringify(paginas)).toBe(400);
      expect((await r.json()).error).toMatchObject({ codigo: "datos_invalidos", campo: "paginas", mensaje_en: expect.any(String) });
    }
    expect((db.prepare("SELECT COUNT(*) n FROM trabajo WHERE tipo = 'reelkit'").get() as { n: number }).n).toBe(0);
  });

  it("H41 (reglas 46 y 48): un spec propio con un hueco sin captura (ni del estilo ni de una página) → 400 campo capturas, sin encolar", async () => {
    const { clip } = clipConBruto();
    const est = conCapturas(); // trae producto y pagina_oficial
    const spec = (img: string) => ({ scenes: [{ layers: [{ type: "window", img }] }] });
    const r = await pedirEditar(clip, { estilo_id: est, spec: spec("precios") });
    expect(r.status).toBe(400);
    const { error } = await r.json();
    expect(error).toMatchObject({ codigo: "datos_invalidos", campo: "capturas" });
    expect(error.mensaje).toContain("precios");
    expect(error.mensaje_en).toContain("precios");
    expect((db.prepare("SELECT COUNT(*) n FROM trabajo WHERE tipo = 'reelkit'").get() as { n: number }).n).toBe(0);
    expect(fs.existsSync(path.join(datos, "ediciones"))).toBe(false); // no deja carpeta de edición a medias
    // Con la captura del estilo, o con una página del clip para ese hueco, sí se encola.
    expect((await pedirEditar(clip, { estilo_id: est, spec: spec("producto") })).status).toBe(202);
    await colaDeLaApp(db).esperarVacia(); // H45: con esa edición aún en marcha, la siguiente daría 409
    paginasDelClip(clip);
    expect((await pedirEditar(clip, { estilo_id: est, spec: spec("precios"), paginas: { precios: "p1" } })).status).toBe(202);
    await colaDeLaApp(db).esperarVacia();
  });

  it("3.5 (DECISIONES-dueño-2026-12-16): con el spec del estilo, un hueco sin captura → 409 estilo_roto; con una página del clip, se encola", async () => {
    const { clip } = clipConBruto();
    const est = estilo("validado"); // sin carpeta capturas/
    const carpeta = (db.prepare("SELECT carpeta FROM estilo WHERE id = ?").get(est) as { carpeta: string }).carpeta;
    fs.writeFileSync(path.join(datos, carpeta, "spec.json"), JSON.stringify({ scenes: [{ layers: [{ type: "window", img: "producto" }] }] }));
    const r = await pedirEditar(clip, { estilo_id: est });
    expect(r.status).toBe(409);
    expect((await r.json()).error.codigo).toBe("estilo_roto");
    expect((db.prepare("SELECT COUNT(*) n FROM trabajo WHERE tipo = 'reelkit'").get() as { n: number }).n).toBe(0);
    paginasDelClip(clip);
    const r2 = await pedirEditar(clip, { estilo_id: est, paginas: { producto: "p1" } });
    expect(r2.status, await r2.clone().text()).toBe(202);
    await colaDeLaApp(db).esperarVacia();
  });

  it("sin carpeta capturas/ todo sigue igual", async () => {
    await terminar(await pedirValidar(estilo("borrador")));
    expect(Object.keys(entradasDelUltimoTrabajo()).sort()).toEqual(["spec", "transcripcion", "video"]);
  });
});
