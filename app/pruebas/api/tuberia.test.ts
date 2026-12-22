// Bruto → transcribir → recortar → versiones por la API, con motores reales (ffmpeg, python) y vídeos sintéticos.
import { describe, it, expect, beforeAll, beforeEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { videoDePrueba } from "../video-prueba";
import { prepararApp, peticion, cookieDe, params } from "../ayuda";
import * as sesion from "@/app/api/sesion/route";
import * as brutos from "@/app/api/brutos/route";
import * as clipsDe from "@/app/api/brutos/[id]/clips/route";
import * as recortar from "@/app/api/brutos/[id]/recortar/route";
import * as transcripciones from "@/app/api/transcripciones/route";
import * as versiones from "@/app/api/clips/[id]/versiones/route";
import { colaDeLaApp } from "@/lib/trabajos";
import { fijarLectorCentralGanchos } from "@/lib/ganchos-del-trabajo";
import { nuevoId } from "@/lib/ulid";
import type Database from "better-sqlite3";

let db: Database.Database;
let datos: string;
let cookie: string;
let carpeta: string;
let largo: string;

beforeAll(() => {
  carpeta = fs.mkdtempSync(path.join(os.tmpdir(), "mclips-tub-"));
  largo = videoDePrueba(["-f", "lavfi", "-i", "mandelbrot=size=320x180:rate=15", "-f", "lavfi", "-i", "sine=frequency=440", "-t", "130", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac"]);
}, 60_000); // codificar 130 s usa ~4 núcleos: con otros ficheros de prueba en paralelo pasaba de los 10 s por defecto (fallo intermitente del fichero entero)

beforeEach(async () => {
  ({ db, datos } = prepararApp());
  cookie = cookieDe(await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: "ana@ejemplo.com", contrasena: "contrasena-larga" } })));
});

const subir = (cuerpo: unknown) => brutos.POST(peticion("POST", "/api/brutos", { cookie, cuerpo }));
const hecho = async (r: Response) => {
  expect(r.status, await r.clone().text()).toBe(202);
  const { trabajo_id } = await r.json();
  await colaDeLaApp(db).esperarVacia();
  return db.prepare("SELECT estado, resultado_json FROM trabajo WHERE id = ?").get(trabajo_id) as { estado: string; resultado_json: string };
};

function transcripcionDe(segundos: number) {
  const palabras: unknown[] = [];
  let t = 0;
  let n = 0;
  while (t < segundos - 4) {
    for (let i = 0; i < 6; i++) {
      palabras.push({ texto: `palabra${n++}${i === 5 ? "." : ""}`, inicio: +t.toFixed(3), fin: +(t + 0.4).toFixed(3) });
      t += 0.5;
    }
    t += 0.6;
  }
  return { idioma: "es", modelo: "prueba", duracion_s: segundos, texto: "", segmentos: [], palabras };
}

/** Dos tramos de 9 frases (~31,7 s cada uno) con 8 s de silencio en medio: da exactamente 2 clips de algo más de 30 s. */
const DOS_TRAMOS_S = 74;
function transcripcionDosTramos() {
  const uno = transcripcionDe(36).palabras as { texto: string; inicio: number; fin: number }[]; // 9 frases: 0 → 31,7 s
  const desplazar = 31.7 + 8;
  const dos = uno.map((p, i) => ({ texto: `otra${i}${p.texto.endsWith(".") ? "." : ""}`, inicio: +(p.inicio + desplazar).toFixed(3), fin: +(p.fin + desplazar).toFixed(3) }));
  return { idioma: "es", modelo: "prueba", duracion_s: DOS_TRAMOS_S, texto: "", segmentos: [], palabras: [...uno, ...dos] };
}

describe("/api/brutos", () => {
  it("sube un vídeo por su ruta: lo trae a datos/brutos, mide su duración y lo lista", async () => {
    const r = await subir({ archivo: largo });
    expect(r.status).toBe(201);
    const b = (await r.json()).bruto;
    expect(b).toMatchObject({ origen: "archivo", transcripcion_ruta: null });
    expect(b.duracion_s).toBeGreaterThan(129);
    expect(b.ruta).toMatch(/^brutos\/[0-9A-Z]{26}\/original\.mp4$/);
    expect(fs.existsSync(path.join(datos, b.ruta))).toBe(true);
    expect(fs.existsSync(largo)).toBe(true); // el original no se toca
    expect((await (await brutos.GET(peticion("GET", "/api/brutos", { cookie }))).json()).brutos).toHaveLength(1);
  });

  it("sube una carpeta: un bruto por cada vídeo y avisa de lo que se salta", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mclips-carpeta-"));
    fs.copyFileSync(largo, path.join(dir, "a.mp4"));
    fs.copyFileSync(largo, path.join(dir, "b.MOV"));
    fs.writeFileSync(path.join(dir, "notas.txt"), "no es vídeo");
    fs.writeFileSync(path.join(dir, "roto.mp4"), "no es un vídeo de verdad");
    const j = await (await subir({ carpeta: dir })).json();
    expect(j.brutos).toHaveLength(2);
    // Hallazgo 4 del ensayo: se guarda el nombre real de cada archivo.
    expect(j.brutos.map((b: { nombre: string }) => b.nombre).sort()).toEqual(["a.mp4", "b.MOV"]);
    expect(j.saltados.map((s: { nombre: string }) => s.nombre).sort()).toEqual(["notas.txt", "roto.mp4"]);
  });

  it("A2: un enlace roto dentro de la carpeta se salta y no tumba la subida de los demás", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mclips-carpeta-"));
    fs.copyFileSync(largo, path.join(dir, "a.mp4"));
    fs.symlinkSync(path.join(dir, "ya-no-existe.mp4"), path.join(dir, "enlace.mp4"));
    const r = await subir({ carpeta: dir });
    expect(r.status, await r.clone().text()).toBe(201);
    const j = await r.json();
    expect(j.brutos).toHaveLength(1);
    expect(j.saltados.map((s: { nombre: string }) => s.nombre)).toEqual(["enlace.mp4"]);
  });

  it("no acepta un audio como bruto (aunque tenga duración) ni un formato no admitido", async () => {
    const audio = videoDePrueba(["-f", "lavfi", "-i", "sine=frequency=440:duration=5", "-c:a", "aac"]);
    expect((await (await subir({ archivo: audio })).json()).error.codigo).toBe("video_ilegible");
    const m4a = path.join(carpeta, "voz.m4a");
    fs.copyFileSync(audio, m4a);
    expect((await (await subir({ archivo: m4a })).json()).error.codigo).toBe("formato_no_admitido");
    expect((db.prepare("SELECT COUNT(*) n FROM bruto").get() as { n: number }).n).toBe(0);
  });

  it("guarda una copia propia: si la persona re-exporta sobre su archivo, el bruto no cambia", async () => {
    const mio = path.join(carpeta, "editable.mp4");
    fs.copyFileSync(largo, mio);
    const b = (await (await subir({ archivo: mio })).json()).bruto;
    const copia = path.join(datos, b.ruta);
    expect(b.nombre).toBe("editable.mp4");
    expect(fs.statSync(copia).ino).not.toBe(fs.statSync(mio).ino);
    fs.writeFileSync(mio, "re-exportado encima");
    expect(fs.statSync(copia).size).toBe(b.bytes);
  });

  it("rechaza lo que no sea un vídeo legible, rutas relativas e inexistentes", async () => {
    const texto = path.join(carpeta, "texto.mp4");
    fs.writeFileSync(texto, "hola");
    expect((await (await subir({ archivo: texto })).json()).error.codigo).toBe("video_ilegible");
    expect((await (await subir({ archivo: "relativo/v.mp4" })).json()).error.codigo).toBe("datos_invalidos");
    expect((await (await subir({ archivo: path.join(carpeta, "nada.mp4") })).json()).error.codigo).toBe("no_encontrado");
    expect((await (await subir({ archivo: carpeta })).json()).error.codigo).toBe("no_encontrado");
    expect((await subir({})).status).toBe(400);
    expect((db.prepare("SELECT COUNT(*) n FROM bruto").get() as { n: number }).n).toBe(0);
  });
});

/** Pone un `yt-dlp` falso en el PATH (sin red): copia `origen` a donde diga «-o» o falla con el código dado. */
function conYtDlpFalso<T>(cuerpo: { copiar?: string; falla?: boolean }, fn: () => Promise<T>): Promise<T> {
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), "mclips-ytdlp-"));
  const guion = cuerpo.falla
    ? "#!/bin/sh\necho 'ERROR: HTTP Error 404: Not Found' >&2\nexit 1\n"
    : `#!/bin/sh\nwhile [ $# -gt 0 ]; do case "$1" in -o) plantilla="$2"; shift;; esac; shift; done\ndestino=$(printf '%s' "$plantilla" | sed 's/%(ext)s/mp4/')\ncp '${cuerpo.copiar}' "$destino"\n`;
  fs.writeFileSync(path.join(bin, "yt-dlp"), guion, { mode: 0o755 });
  const antes = process.env.PATH;
  process.env.PATH = `${bin}${path.delimiter}${antes}`;
  return fn().finally(() => {
    process.env.PATH = antes;
  });
}

describe("/api/brutos por enlace (motor descargar)", () => {
  // Enlace a la propia máquina: en simulación (vitest pone MCLIPS_SIMULAR=1) solo estos pasan por yt-dlp (N9),
  // así la prueba usa el yt-dlp falso sin quitar la simulación ni poder salir a internet.
  const URL = "http://127.0.0.1:9/reel/EJEMPLO/";

  it("encola la descarga (202), guarda el vídeo como bruto de origen «url» y devuelve el id del bruto", async () => {
    await conYtDlpFalso({ copiar: largo }, async () => {
      const t = await hecho(await subir({ url: URL }));
      expect(t.estado, t.resultado_json).toBe("hecho");
    });
    const b = db.prepare("SELECT id, origen, url, ruta, duracion_s, bytes FROM bruto").get() as { id: string; origen: string; url: string; ruta: string; duracion_s: number; bytes: number };
    expect(b).toMatchObject({ origen: "url", url: URL });
    expect(b.duracion_s).toBeGreaterThan(100);
    expect(fs.existsSync(path.join(datos, b.ruta))).toBe(true);
    const r = JSON.parse((db.prepare("SELECT resultado_json FROM trabajo").get() as { resultado_json: string }).resultado_json);
    expect(r.datos.bruto_id).toBe(b.id);
    expect((await (await brutos.GET(peticion("GET", "/api/brutos", { cookie }))).json()).brutos).toHaveLength(1);
  });

  it("mejoras 19-dic: al terminar la descarga se encola la transcripción sola (una vez)", async () => {
    await conYtDlpFalso({ copiar: largo }, async () => {
      const t = await hecho(await subir({ url: URL }));
      expect(t.estado, t.resultado_json).toBe("hecho");
    });
    const b = db.prepare("SELECT id FROM bruto").get() as { id: string };
    const tr = db.prepare("SELECT entrada_json FROM trabajo WHERE tipo = 'transcribir'").all() as { entrada_json: string }[];
    expect(tr).toHaveLength(1);
    expect(JSON.parse(tr[0].entrada_json).dominio).toEqual({ bruto_id: b.id });
  });

  it("FR-046 (H18): «aceptar_grande: true» con el enlace llega al trabajo; sin él (o si no es true) no", async () => {
    await conYtDlpFalso({ falla: true }, async () => {
      for (const [cuerpo, esperado] of [[{ url: URL, aceptar_grande: true }, "si"], [{ url: URL }, undefined], [{ url: URL, aceptar_grande: "si" }, undefined]] as const) {
        const r = await subir(cuerpo);
        expect(r.status).toBe(202);
        const { trabajo_id } = await r.json();
        await colaDeLaApp(db).esperarVacia();
        const entrada = JSON.parse((db.prepare("SELECT entrada_json FROM trabajo WHERE id = ?").get(trabajo_id) as { entrada_json: string }).entrada_json);
        expect(entrada.dominio.aceptar_grande).toBe(esperado);
        expect(entrada.opciones.aceptar_grande).toBe(esperado ? true : undefined); // M5-2: el motor quita su tope de 5 GB
      }
    });
  });

  it("un enlace que no es http(s) se rechaza al momento (400) y no crea ningún trabajo", async () => {
    for (const url of ["ftp://ejemplo.com/v.mp4", "file:///etc/passwd", "no es un enlace", "https://"]) {
      const r = await subir({ url });
      expect(r.status).toBe(400);
      expect((await r.json()).error.codigo).toBe("datos_invalidos");
    }
    expect((db.prepare("SELECT COUNT(*) n FROM trabajo").get() as { n: number }).n).toBe(0);
  });

  it("si el enlace está caído el trabajo falla con un mensaje claro y no queda ningún bruto a medias", async () => {
    await conYtDlpFalso({ falla: true }, async () => {
      const t = await hecho(await subir({ url: URL }));
      expect(t.estado).toBe("fallido");
      expect(JSON.parse(t.resultado_json).error).toMatch(/No se pudo descargar/);
    });
    expect((db.prepare("SELECT COUNT(*) n FROM bruto").get() as { n: number }).n).toBe(0);
  });

  it("si el archivo descargado no cabe o no se lee como vídeo, falla y no guarda nada", async () => {
    const texto = path.join(carpeta, "pagina.mp4");
    fs.writeFileSync(texto, "<html>inicia sesión</html>");
    await conYtDlpFalso({ copiar: texto }, async () => {
      const t = await hecho(await subir({ url: URL }));
      expect(t.estado).toBe("fallido");
    });
    expect((db.prepare("SELECT COUNT(*) n FROM bruto").get() as { n: number }).n).toBe(0);
  });
});

describe("transcribir", () => {
  it("encola el trabajo; si falta el modelo falla con un mensaje claro y el error queda en Logs", async () => {
    const b = (await (await subir({ archivo: largo })).json()).bruto;
    process.env.MCLIPS_WHISPER_MODELO = path.join(carpeta, "no-existe.bin");
    try {
      const t = await hecho(await transcripciones.POST(peticion("POST", "/api/transcripciones", { cookie, cuerpo: { video: b.id } })));
      expect(t.estado).toBe("fallido");
      expect(JSON.parse(t.resultado_json).error).toMatch(/modelo/i);
    } finally {
      delete process.env.MCLIPS_WHISPER_MODELO;
    }
    expect((db.prepare("SELECT transcripcion_ruta t FROM bruto").get() as { t: string | null }).t).toBeNull();
  });

  it("exige un bruto que exista", async () => {
    expect((await transcripciones.POST(peticion("POST", "/api/transcripciones", { cookie, cuerpo: { video: "NOEXISTE" } }))).status).toBe(404);
    expect((await transcripciones.POST(peticion("POST", "/api/transcripciones", { cookie, cuerpo: {} }))).status).toBe(400);
  });
});

describe("recortar y versiones", () => {
  // Coste (12-dic): con el bruto de 130 s de mandelbrot, cada pasada de versiones (5 vídeos de 1080×1920 de dos clips de
  // ~45 s) tardaba 60–70 s y la prueba entera ~155 s de sus 180. Aquí basta lo mínimo que da 2 clips: dos tramos de voz de
  // ~32 s (lo justo por encima del mínimo de 30 s) separados por 8 s de silencio, para que ningún clip los junte, y una
  // imagen barata de codificar (testsrc2) pero con movimiento, para que las 5 huellas sigan siendo distintas.
  let dosTramos: string;
  beforeAll(() => {
    dosTramos = videoDePrueba(["-f", "lavfi", "-i", "testsrc2=size=320x180:rate=15", "-f", "lavfi", "-i", "sine=frequency=440", "-t", String(DOS_TRAMOS_S), "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac"]);
  }, 60_000);

  async function brutoConTranscripcion() {
    const b = (await (await subir({ archivo: dosTramos })).json()).bruto;
    const rel = `brutos/${b.id}/transcripcion.json`;
    fs.writeFileSync(path.join(datos, rel), JSON.stringify(transcripcionDosTramos()));
    db.prepare("UPDATE bruto SET transcripcion_ruta = ? WHERE id = ?").run(rel, b.id);
    return b;
  }

  it("tanda 3 §15: con al menos 10 ganchos medidos dichos (primera_frase), recortar los recibe y el motor saca la nota de cada tipo; con menos, no", async () => {
    const hace = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();
    // Los 6 con más vistas son preguntas, los 4 con menos son historias, el resto «otro»; la plantilla, la de Claude y la
    // manual (las que más vistas sacaron) no cuentan: son texto en pantalla (revisión R1, R-N1, R2 y R7).
    const gancho = (i: number, n: number) => (i >= n - 6 ? `¿Gancho ${i}?` : i < 4 ? `Cuando empecé hace ${i + 2} años` : `Hoy toca ${i}`);
    const medidas = (n: number) => [
      ...Array.from({ length: n }, (_, i) => ({ gancho: gancho(i, n), tipo: null, origen: "primera_frase", publicada_en: hace(72), vistas_24h: (i + 1) * 100 })),
      ...["plantilla", "ia", "manual"].map((origen) => ({ gancho: "Nadie te cuenta esto", tipo: null, origen, publicada_en: hace(72), vistas_24h: 99_999 })),
    ];
    const recortarCon = async (n: number) => {
      fijarLectorCentralGanchos(async () => medidas(n));
      try {
        const b = await brutoConTranscripcion();
        const r = await recortar.POST(peticion("POST", `/api/brutos/${b.id}/recortar`, { cookie, cuerpo: { max_clips: 1 } }), params({ id: b.id }));
        const { trabajo_id } = await r.clone().json();
        const t = await hecho(r);
        expect(t.estado, t.resultado_json).toBe("hecho");
        const { opciones } = JSON.parse((db.prepare("SELECT entrada_json FROM trabajo WHERE id = ?").get(trabajo_id) as { entrada_json: string }).entrada_json);
        return { opciones, datos: JSON.parse(t.resultado_json).datos };
      } finally {
        fijarLectorCentralGanchos(null);
      }
    };
    const con = await recortarCon(12);
    expect(con.opciones.ganchos_medidos.mejores).toEqual([11, 10, 9, 8, 7, 6].map((i) => `¿Gancho ${i}?`));
    expect(con.opciones.ganchos_medidos.peores).toEqual([0, 1, 2, 3].map((i) => `Cuando empecé hace ${i + 2} años`));
    // De punta a punta: el motor de verdad (python) lee la opción y saca las notas.
    const gm = con.datos.ganchos_medidos;
    expect({ mejores: gm.mejores, peores: gm.peores, tipos: Object.keys(gm.notas).sort() }).toEqual({ mejores: 6, peores: 4, tipos: ["historia", "pregunta"] });
    expect(gm.notas.pregunta).toBeCloseTo(1);
    expect(gm.notas.historia).toBeCloseTo(-1);
    const sin = await recortarCon(9); // 9 válidas + plantilla, ia y manual: no llega a 10
    expect(sin.opciones.ganchos_medidos).toBeUndefined();
    expect(sin.datos.ganchos_medidos).toBeUndefined();
  }, 120_000);

  it("no deja recortar sin transcripción", async () => {
    const b = (await (await subir({ archivo: largo })).json()).bruto;
    const r = await recortar.POST(peticion("POST", `/api/brutos/${b.id}/recortar`, { cookie }), params({ id: b.id }));
    expect(r.status).toBe(409);
    expect((await r.json()).error.codigo).toBe("sin_transcripcion");
  });

  it("recorta: guarda los clips puntuados y luego crea 5 versiones limpias con huellas distintas", async () => {
    const b = await brutoConTranscripcion();
    const t = await hecho(await recortar.POST(peticion("POST", `/api/brutos/${b.id}/recortar`, { cookie, cuerpo: { max_clips: 2 } }), params({ id: b.id })));
    expect(t.estado, t.resultado_json).toBe("hecho");
    const lista = (await (await clipsDe.GET(peticion("GET", `/api/brutos/${b.id}/clips`, { cookie }), params({ id: b.id }))).json()).clips;
    expect(lista).toHaveLength(2);
    for (const c of lista) {
      expect(c.puntuacion).toBeGreaterThan(0);
      expect(c.fin_s).toBeGreaterThan(c.inicio_s);
      expect(fs.existsSync(path.join(datos, c.ruta))).toBe(true);
    }
    // otra pasada no duplica: sustituye a los clips anteriores
    await hecho(await recortar.POST(peticion("POST", `/api/brutos/${b.id}/recortar`, { cookie, cuerpo: { max_clips: 2 } }), params({ id: b.id })));
    expect((await (await clipsDe.GET(peticion("GET", `/api/brutos/${b.id}/clips`, { cookie }), params({ id: b.id }))).json()).clips).toHaveLength(2);

    const clip = (await (await clipsDe.GET(peticion("GET", `/api/brutos/${b.id}/clips`, { cookie }), params({ id: b.id }))).json()).clips[0];
    const v = await hecho(await versiones.POST(peticion("POST", `/api/clips/${clip.id}/versiones`, { cookie }), params({ id: clip.id })));
    expect(v.estado, v.resultado_json).toBe("hecho");
    const filas = db.prepare("SELECT * FROM version WHERE clip_id = ? ORDER BY ruta").all(clip.id) as { ruta: string; limpio: number; huella_dhash: string; formato: string }[];
    expect(filas).toHaveLength(5);
    // Cada versión guarda el formato real que devuelve el motor, no uno fijo.
    expect(filas.map((f) => f.formato).sort()).toEqual(["base", "franjas_titulo", "titulo_desaparece", "titulo_subrayado", "vertical_completo"]);
    expect(new Set(filas.map((f) => f.huella_dhash)).size).toBe(5);
    for (const f of filas) {
      expect(f.limpio).toBe(1);
      expect(fs.existsSync(path.join(datos, f.ruta))).toBe(true);
      expect(JSON.parse(f.huella_dhash)).toHaveLength(2);
    }
    // El trabajo auxiliar de limpieza queda dentro de la carpeta del trabajo, no suelto en datos/trabajos
    const trabajos = fs.readdirSync(path.join(datos, "trabajos"));
    expect(trabajos.length).toBe(db.prepare("SELECT COUNT(*) n FROM trabajo").pluck().get());
    // Lo que pasa en una segunda pasada de versiones lo prueba «otra pasada de versiones…», con un motor falso.
  }, 300_000); // una pasada de versiones de verdad: ~70 s con carga 40 (19-dic); el margen es para el Mac muy cargado

  // La regla va en el gancho de la app, no en el motor: con un «versiones» falso (copia el clip 5 veces) no hace falta
  // renderizar otra vez las 5 versiones de verdad (~65 s), que ya prueba «recorta».
  it("otra pasada de versiones sustituye a las anteriores, salvo la que está en una publicación", async () => {
    const real = path.resolve(process.cwd(), "..", "motores");
    const raiz = fs.mkdtempSync(path.join(os.tmpdir(), "mclips-tub-raiz-"));
    fs.mkdirSync(path.join(raiz, "motores", "versiones"), { recursive: true });
    for (const m of ["comun", "recortar", "limpiar"]) fs.symlinkSync(path.join(real, m), path.join(raiz, "motores", m));
    fs.writeFileSync(
      path.join(raiz, "motores", "versiones", "ejecutar.py"),
      [
        "import shutil, sys",
        `sys.path.insert(0, ${JSON.stringify(real)})`,
        "from comun import motor",
        "def trabajo(ctx):",
        "    vs = []",
        '    for n, f in enumerate(["base", "vertical_completo", "franjas_titulo", "titulo_subrayado", "titulo_desaparece"], 1):',
        '        d = ctx.salida / f"v{n}.mp4"',
        '        shutil.copyfile(ctx.ruta_entrada("video"), d)',
        '        ctx.anadir_archivo(d, "video")',
        '        vs.append({"numero": n, "formato": f, "archivo": ctx.archivos[-1]["ruta"], "huella_dhash": [f"{n}a", f"{n}b"]})',
        '    ctx.datos["versiones"] = vs',
        'sys.exit(motor.ejecutar("versiones", trabajo))',
        "",
      ].join("\n"),
    );
    process.env.MCLIPS_RAIZ = raiz;
    try {
      const b = await brutoConTranscripcion();
      await hecho(await recortar.POST(peticion("POST", `/api/brutos/${b.id}/recortar`, { cookie, cuerpo: { max_clips: 1 } }), params({ id: b.id })));
      const clip = (await (await clipsDe.GET(peticion("GET", `/api/brutos/${b.id}/clips`, { cookie }), params({ id: b.id }))).json()).clips[0];
      const pasada = async () => {
        const v = await hecho(await versiones.POST(peticion("POST", `/api/clips/${clip.id}/versiones`, { cookie }), params({ id: clip.id })));
        expect(v.estado, v.resultado_json).toBe("hecho");
        return (db.prepare("SELECT id FROM version WHERE clip_id = ? AND eliminado_en IS NULL").all(clip.id) as { id: string }[]).map((f) => f.id);
      };
      const primera = await pasada();
      expect(primera).toHaveLength(5);

      const idPublicada = primera[0];
      const ahora = new Date().toISOString();
      const marca = (db.prepare("SELECT id FROM marca").get() as { id: string }).id;
      const persona = (db.prepare("SELECT id FROM persona").get() as { id: string }).id;
      const cuenta = nuevoId();
      db.prepare("INSERT INTO cuenta_social (id, marca_id, persona_id, red, usuario, creado_en, actualizado_en) VALUES (?, ?, ?, 'instagram', 'x', ?, ?)").run(cuenta, marca, persona, ahora, ahora);
      db.prepare("INSERT INTO publicacion (id, marca_id, persona_id, version_id, cuenta_social_id, tipo, estado, creado_en, actualizado_en) VALUES (?, ?, ?, ?, ?, 'trial', 'publicada', ?, ?)").run(nuevoId(), marca, persona, idPublicada, cuenta, ahora, ahora);

      const segunda = await pasada();
      expect(segunda).toHaveLength(6); // 5 nuevas + la publicada
      expect(segunda).toContain(idPublicada);
      expect(segunda.filter((id) => primera.includes(id))).toEqual([idPublicada]); // las otras 4 viejas, borradas
    } finally {
      delete process.env.MCLIPS_RAIZ;
    }
  }, 300_000); // L11: dos pasadas con recortar y limpiar reales; con el Mac cargado pasaban de los 30 s

  // H7 (con el sí del dueño, 12-dic): una pasada nueva de «recortar» sustituye solo a los clips sin trabajo hecho. El clip
  // con una edición terminada (POST /api/clips/:id/editar) y el que tiene una versión en una publicación se quedan.
  it("H7: recortar de nuevo un bruto no borra el clip editado ni el que tiene una versión publicada", async () => {
    const b = await brutoConTranscripcion();
    const recortarOtraVez = async () => {
      const t = await hecho(await recortar.POST(peticion("POST", `/api/brutos/${b.id}/recortar`, { cookie, cuerpo: { max_clips: 2 } }), params({ id: b.id })));
      expect(t.estado, t.resultado_json).toBe("hecho");
      return ((await (await clipsDe.GET(peticion("GET", `/api/brutos/${b.id}/clips`, { cookie }), params({ id: b.id }))).json()).clips as { id: string }[]).map((c) => c.id);
    };
    const [editado, publicado] = await recortarOtraVez();
    const ahora = new Date().toISOString();
    const marca = (db.prepare("SELECT id FROM marca").get() as { id: string }).id;
    const persona = (db.prepare("SELECT id FROM persona").get() as { id: string }).id;
    // Edición terminada del primero (lo que guarda el gancho reelkit al acabar: resultado.datos.clip_id).
    db.prepare("INSERT INTO trabajo (id, marca_id, persona_id, tipo, estado, entrada_json, resultado_json, creado_en, actualizado_en) VALUES (?, ?, ?, 'reelkit', 'hecho', '{}', ?, ?, ?)").run(
      nuevoId(), marca, persona, JSON.stringify({ datos: { clip_id: editado } }), ahora, ahora,
    );
    // Una versión del segundo, publicada en una cuenta.
    const version = nuevoId();
    const cuenta = nuevoId();
    db.prepare("INSERT INTO version (id, marca_id, persona_id, clip_id, formato, creado_en, actualizado_en) VALUES (?, ?, ?, ?, 'base', ?, ?)").run(version, marca, persona, publicado, ahora, ahora);
    db.prepare("INSERT INTO cuenta_social (id, marca_id, persona_id, red, usuario, creado_en, actualizado_en) VALUES (?, ?, ?, 'instagram', 'x', ?, ?)").run(cuenta, marca, persona, ahora, ahora);
    db.prepare("INSERT INTO publicacion (id, marca_id, persona_id, version_id, cuenta_social_id, tipo, estado, creado_en, actualizado_en) VALUES (?, ?, ?, ?, ?, 'normal', 'publicada', ?, ?)").run(nuevoId(), marca, persona, version, cuenta, ahora, ahora);

    const segunda = await recortarOtraVez();
    expect(segunda).toHaveLength(4); // los 2 de antes se quedan + 2 nuevos
    expect(segunda).toEqual(expect.arrayContaining([editado, publicado]));

    // Los nuevos, sin trabajo hecho, sí se sustituyen en la pasada siguiente.
    const nuevos = segunda.filter((id) => id !== editado && id !== publicado);
    const tercera = await recortarOtraVez();
    expect(tercera).toHaveLength(4);
    expect(tercera).toEqual(expect.arrayContaining([editado, publicado]));
    for (const id of nuevos) expect(tercera).not.toContain(id);
  }, 120_000);

  it("clip o bruto inexistente: 404", async () => {
    expect((await versiones.POST(peticion("POST", "/api/clips/NOEXISTE/versiones", { cookie }), params({ id: "NOEXISTE" }))).status).toBe(404);
    expect((await recortar.POST(peticion("POST", "/api/brutos/NOEXISTE/recortar", { cookie }), params({ id: "NOEXISTE" }))).status).toBe(404);
    expect((await clipsDe.GET(peticion("GET", "/api/brutos/NOEXISTE/clips", { cookie }), params({ id: "NOEXISTE" }))).status).toBe(404);
  });
});
