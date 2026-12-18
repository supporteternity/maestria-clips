// W4 · F11 sin coste: la Historia 1 de specs/002-maestria-clips-v2/spec.md («Pasada v2 de punta a punta») contra el
// central LOCAL, con cada persona en su equipo (su SQLite y su carpeta de datos, como dos perfiles de macOS):
//   hugo (usuario) comparte el enlace de Drive de un bruto → mateo (clipper) lo ve y lo baja (motor descargar simulado)
//   → lo transcribe, lo recorta y saca 5 versiones (motores reales salvo Whisper, que es un doble con el mismo contrato)
//   → navarro (director) le da el check → coord le asigna su 2.ª cuenta → mateo publica las 5 como Trial Reels en sus 2
//   cuentas (Zernio simulado) → su app manda las publicaciones al central → se apagan los equipos → la lectura horaria
//   (`metricas-hora`, servida con Zernio simulado) guarda las métricas → fernando (superadmin), en su equipo, ve en
//   /api/central/panel y /api/central/publicado las 5 publicaciones de mateo con sus métricas de la última hora (V2-SC-001).
// SQL directo (service_role) solo para preparar datos: el id de Zernio de las cuentas, la semilla fuera de la regla de 30
// minutos y «pasa media hora» entre subidas a la misma cuenta (la regla FR-031 no deja dos subidas seguidas).
//
// Cómo se ejecuta (candado, db reset antes y después, funciones servidas y paradas; arranca y para el local si hacía falta):
//   bash app/pruebas/central/historia1.sh
// Sin funciones servidas (MCLIPS_FUNCIONES distinto de 1) se salta: la historia entera necesita la lectura horaria.
// Nada sale de este equipo salvo hacia 127.0.0.1: MCLIPS_SIMULAR=1 en la app (vitest.config.mts) y en las funciones.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { peticion, params } from "../ayuda";
import { entrarComo } from "../central-fixtura";
import { URL_CENTRAL, ANON, HUGO, CUENTA_MATEO, PUB_MATEO, PUB_LUCIA, PUB_ANA, SEMILLA, servicio, nuevoEquipo, en, type Equipo, type Persona } from "./ayuda-central";
import { vaciarBandeja } from "@/lib/central/bandeja";
import { tokenCentralDe } from "@/lib/central/sesion-central";
import { sincronizarCuentas } from "@/lib/central/cuentas-central";
import { olvidarTokens } from "@/lib/confirmacion";
import { reiniciarLimites } from "@/lib/limite";
import { colaDeLaApp } from "@/lib/trabajos";
import type { Rol } from "@/lib/central/tipos";
import * as clientesRuta from "@/app/api/central/clientes/route";
import * as brutosEnlaceRuta from "@/app/api/central/brutos-enlace/route";
import * as brutosRuta from "@/app/api/brutos/route";
import * as transcripcionesRuta from "@/app/api/transcripciones/route";
import * as recortarRuta from "@/app/api/brutos/[id]/recortar/route";
import * as clipsDeRuta from "@/app/api/brutos/[id]/clips/route";
import * as versionesRuta from "@/app/api/clips/[id]/versiones/route";
import * as cuentasRuta from "@/app/api/cuentas/route";
import * as revisionRuta from "@/app/api/central/revision/route";
import * as revisarRuta from "@/app/api/central/revision/[id]/route";
import * as previaRuta from "@/app/api/publicaciones/vista-previa/route";
import * as publicarRuta from "@/app/api/publicaciones/route";
import * as conexionRuta from "@/app/api/conexiones/[servicio]/route";
import * as panelRuta from "@/app/api/central/panel/route";
import * as publicadoRuta from "@/app/api/central/publicado/route";

// Las versiones son vídeo de verdad (ffmpeg y motores Python): con el Mac cargado, unos minutos.
vi.setConfig({ testTimeout: 600_000, hookTimeout: 180_000 });

const FUNCIONES = process.env.MCLIPS_FUNCIONES === "1";
const CLAVE_METRICAS = process.env.MCLIPS_METRICAS_CLAVE ?? "";
const MOTORES_REALES = path.resolve(__dirname, "../../../motores");
const { fernando: FERNANDO, navarro: NAVARRO, coord: COORD, mateo: MATEO, lucia: LUCIA, hugo: HUGO_U } = SEMILLA;
const marca = String(Date.now()).slice(-7);
const DRIVE_BRUTO = `https://drive.google.com/file/d/h1-bruto-${marca}/view?usp=sharing`;
const DRIVE_MATEO = "https://drive.google.com/drive/folders/h1-mateo";
/** Lo que devuelve la lectura simulada de Zernio (grabadas.ts de metricas-hora) para el post publicado simulado. */
const METRICAS_ZERNIO = { vistas: 14800, likes: 342, comentarios: 28, compartidos: 12 };
const SEGUNDOS_BRUTO = 40;

type Json = Record<string, unknown>;
const json = async (r: Response): Promise<Json> => (await r.json()) as Json;
const hace = (dias: number) => new Date(Date.now() - dias * 86_400_000).toISOString();
const zernioId = (n: number) => `h1${marca}${String(n).padStart(15, "0")}`.slice(0, 24);

/** Transcripción con habla continua (frases de 6 palabras), como la de flujos-punta-a-punta.test.ts. */
function transcripcionDe(segundos: number) {
  const palabras: { texto: string; inicio: number; fin: number }[] = [];
  let t = 0;
  let n = 0;
  while (t < segundos - 4) {
    for (let i = 0; i < 6; i++) {
      palabras.push({ texto: `palabra${n++}${i === 5 ? "." : ""}`, inicio: +t.toFixed(3), fin: +(t + 0.4).toFixed(3) });
      t += 0.5;
    }
    t += 0.6;
  }
  return { idioma: "es", modelo: "prueba", duracion_s: segundos, texto: palabras.map((p) => p.texto).join(" "), segmentos: [], palabras };
}

interface Sesion {
  cookie: string;
  tokenLocal: string;
  rol: Rol;
}

/** Entra en la app de un equipo y elige el cliente Hugo (el selector de la barra lateral). */
async function entrarYElegir(e: Equipo, u: Persona): Promise<Sesion> {
  return en(e, async () => {
    const s = await entrarComo(u);
    const r = await clientesRuta.PUT(peticion("PUT", "/api/central/clientes", { cookie: s.cookie, cuerpo: { cliente_id: HUGO } }));
    expect(r.status, `${u.email} elige Hugo`).toBe(200);
    return { ...s, rol: (await json(r)).rol as Rol };
  });
}

const tokenDe = (e: Equipo, s: Sesion) => en(e, async () => (await tokenCentralDe(s.tokenLocal))!);

/** Una ruta que encola un trabajo (202): espera a la cola del equipo y devuelve el trabajo, que tiene que acabar «hecho». */
async function trabajoHecho(e: Equipo, respuesta: Response): Promise<{ id: string; resultado: Json }> {
  expect(respuesta.status, await respuesta.clone().text()).toBe(202);
  const { trabajo_id } = (await json(respuesta)) as { trabajo_id: string };
  await colaDeLaApp(e.db).esperarVacia();
  const t = e.db.prepare("SELECT estado, resultado_json FROM trabajo WHERE id = ?").get(trabajo_id) as { estado: string; resultado_json: string | null };
  expect(t.estado, t.resultado_json ?? "").toBe("hecho");
  return { id: trabajo_id, resultado: JSON.parse(t.resultado_json ?? "{}") as Json };
}

/** Lo que el central rechazó de la bandeja de un equipo. */
const fallidas = (e: Equipo) => e.db.prepare("SELECT tabla, ultimo_error FROM bandeja_central WHERE intentos > 0").all();

describe.skipIf(!URL_CENTRAL || !ANON || !FUNCIONES)("Historia 1 · pasada v2 de punta a punta contra el central local (F11 sin coste)", () => {
  let sb: SupabaseClient;
  let carpeta: string;
  // Un equipo por persona (dos perfiles de macOS como mínimo: hugo y mateo; navarro, coord y fernando, en los suyos).
  let eqHugo: Equipo;
  let eqMateo: Equipo;
  let eqNavarro: Equipo;
  let eqCoord: Equipo;
  let eqFernando: Equipo;
  let mateo: Sesion;
  /** Sesiones abiertas en cada equipo: al apagarlo, su bandeja ya se ha vaciado (la app la vacía mientras está abierta). */
  const abiertas: [Equipo, Sesion][] = [];
  let bruto = "";
  let clip = "";
  let versiones: string[] = [];
  let cuentaDos = "";
  const publicadas: { id: string; cuenta: string }[] = [];
  let inicioLectura = "";

  beforeAll(async () => {
    sb = servicio();
    // Raíz de motores para esta prueba: todos los reales salvo «transcribir», que deja una transcripción fija sin Whisper.
    carpeta = fs.mkdtempSync(path.join(os.tmpdir(), "mclips-h1-"));
    const raiz = path.join(carpeta, "raiz");
    fs.mkdirSync(path.join(raiz, "motores", "transcribir"), { recursive: true });
    for (const m of fs.readdirSync(MOTORES_REALES)) {
      if (m === "transcribir" || m.startsWith(".")) continue;
      fs.symlinkSync(path.join(MOTORES_REALES, m), path.join(raiz, "motores", m));
    }
    fs.writeFileSync(
      path.join(raiz, "motores", "transcribir", "ejecutar.py"),
      `import json, sys
sys.path.insert(0, ${JSON.stringify(MOTORES_REALES)})
from comun import motor
def trabajo(ctx):
    ctx.ruta_entrada("video")
    d = ctx.salida / "transcripcion.json"
    d.write_text(${JSON.stringify(JSON.stringify(transcripcionDe(SEGUNDOS_BRUTO)))})
    ctx.anadir_archivo(d, "json")
sys.exit(motor.ejecutar("transcribir", trabajo))
`,
    );
    process.env.MCLIPS_RAIZ = raiz;

    eqHugo = nuevoEquipo("h1-hugo");
    eqMateo = nuevoEquipo("h1-mateo");
    eqNavarro = nuevoEquipo("h1-navarro");
    eqCoord = nuevoEquipo("h1-coord");
    eqFernando = nuevoEquipo("h1-fernando");
    // El motor descargar, en simulación, deja el vídeo de ejemplo de la carpeta de datos del equipo (simulacion/
    // version-simulada.mp4): aquí, uno de 40 s con sonido, para que el recorte dé un clip con el que salen 5 versiones.
    const ejemplo = path.join(eqMateo.datos, "simulacion", "version-simulada.mp4");
    fs.mkdirSync(path.dirname(ejemplo), { recursive: true });
    execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "mandelbrot=size=320x180:rate=15", "-f", "lavfi", "-i", "sine=frequency=440", "-t", String(SEGUNDOS_BRUTO), "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", ejemplo]);

    // Preparar datos (service_role). La semilla publica en la cuenta de mateo a la hora del db reset: se pasa a hace 5
    // días para que la regla de 30 minutos no pare la primera subida. Las cuentas de la semilla no traen id de Zernio.
    const r1 = await sb.from("publicacion").update({ publicada_en: hace(5) }).in("id", [PUB_MATEO, PUB_LUCIA, PUB_ANA]);
    expect(r1.error).toBeNull();
    const r2 = await sb.from("cuenta_social").update({ zernio_cuenta_id: zernioId(1) }).eq("id", CUENTA_MATEO);
    expect(r2.error).toBeNull();
    // La lectura horaria solo mira publicaciones con id de Zernio: la de lucía de la semilla no lo trae. Se le pone uno
    // para que la pasada la intente leer y deje en Errores que lucía no tiene clave de Zernio (paso 9).
    const r3 = await sb.from("publicacion").update({ zernio_post_id: `h1-lucia-${marca}` }).eq("id", PUB_LUCIA);
    expect(r3.error).toBeNull();
    // La semilla deja a mateo «en prueba» (V2-FR-030): la historia le da el check antes de publicar.
    const { data: m } = await sb.from("membresia").select("en_prueba").eq("persona_id", MATEO.id).eq("cliente_id", HUGO).single();
    expect(m).toEqual({ en_prueba: true });
  });

  beforeEach(() => {
    olvidarTokens();
    reiniciarLimites();
  });

  afterAll(() => {
    // El central lo deja como la semilla el `supabase db reset` del script; aquí, solo lo de este equipo.
    delete process.env.MCLIPS_RAIZ;
    for (const e of [eqHugo, eqMateo, eqNavarro, eqCoord, eqFernando]) {
      if (!e) continue;
      if (e.db.open) e.db.close();
      fs.rmSync(e.datos, { recursive: true, force: true });
    }
    if (carpeta) fs.rmSync(carpeta, { recursive: true, force: true });
  });

  it("1 · hugo (usuario), en su equipo, comparte el enlace de Drive del bruto en su cliente", async () => {
    const hugo = await entrarYElegir(eqHugo, HUGO_U);
    expect(hugo.rol).toBe("usuario");
    abiertas.push([eqHugo, hugo]);
    const r = await en(eqHugo, () => brutosEnlaceRuta.POST(peticion("POST", "/api/central/brutos-enlace", { cookie: hugo.cookie, cuerpo: { url: DRIVE_BRUTO, titulo: "Directo del martes" } })));
    expect(r.status, await r.clone().text()).toBe(201);
    const { data } = await sb.from("bruto_enlace").select("persona_id, cliente_id, url").eq("url", DRIVE_BRUTO);
    expect(data).toEqual([{ persona_id: HUGO_U.id, cliente_id: HUGO, url: DRIVE_BRUTO }]);
  });

  it("2 · mateo (clipper), en otro equipo, lo ve en «Brutos del cliente» y lo baja (motor descargar simulado)", async () => {
    mateo = await entrarYElegir(eqMateo, MATEO);
    expect(mateo.rol).toBe("clipper");
    abiertas.push([eqMateo, mateo]);
    const lista = await en(eqMateo, async () => json(await brutosEnlaceRuta.GET(peticion("GET", "/api/central/brutos-enlace", { cookie: mateo.cookie }))));
    const compartido = (lista.brutos as { url: string; titulo: string }[]).find((b) => b.url === DRIVE_BRUTO);
    expect(compartido).toMatchObject({ url: DRIVE_BRUTO, titulo: "Directo del martes" });
    const t = await en(eqMateo, async () => trabajoHecho(eqMateo, await brutosRuta.POST(peticion("POST", "/api/brutos", { cookie: mateo.cookie, cuerpo: { url: compartido!.url } }))));
    const fila = eqMateo.db.prepare("SELECT id, url, ruta FROM bruto WHERE marca_id = ? AND url = ? AND eliminado_en IS NULL").get(HUGO, DRIVE_BRUTO) as { id: string; url: string; ruta: string };
    expect(fila, JSON.stringify(t.resultado)).toBeTruthy();
    expect(fs.existsSync(path.join(eqMateo.datos, fila.ruta))).toBe(true);
    bruto = fila.id;
    // En el equipo de hugo no hay nada que pesar: el vídeo solo está en el de mateo (V2-FR-002).
    expect(eqHugo.db.prepare("SELECT COUNT(*) AS n FROM bruto").get()).toEqual({ n: 0 });
  });

  it("3 · mateo saca 5 versiones: transcribe, recorta y crea las versiones del clip", async () => {
    await en(eqMateo, async () => {
      await trabajoHecho(eqMateo, await transcripcionesRuta.POST(peticion("POST", "/api/transcripciones", { cookie: mateo.cookie, cuerpo: { video: bruto } })));
      await trabajoHecho(eqMateo, await recortarRuta.POST(peticion("POST", `/api/brutos/${bruto}/recortar`, { cookie: mateo.cookie, cuerpo: { max_clips: 1 } }), params({ id: bruto })));
      const clips = (await json(await clipsDeRuta.GET(peticion("GET", `/api/brutos/${bruto}/clips`, { cookie: mateo.cookie }), params({ id: bruto })))).clips as { id: string }[];
      expect(clips.length).toBeGreaterThanOrEqual(1);
      clip = clips[0].id;
      await trabajoHecho(eqMateo, await versionesRuta.POST(peticion("POST", `/api/clips/${clip}/versiones`, { cookie: mateo.cookie, cuerpo: {} }), params({ id: clip })));
      const lista = (await json(await versionesRuta.GET(peticion("GET", `/api/clips/${clip}/versiones`, { cookie: mateo.cookie }), params({ id: clip })))).versiones as { id: string; limpio: boolean }[];
      expect(lista).toHaveLength(5);
      expect(lista.every((v) => v.limpio)).toBe(true);
      versiones = lista.map((v) => v.id);
    });
    // Las 5 son vídeos distintos (huella distinta): si no, la regla de los 4 días no dejaría repetir cuenta.
    const huellas = versiones.map((v) => (eqMateo.db.prepare("SELECT huella_dhash FROM version WHERE id = ?").get(v) as { huella_dhash: string }).huella_dhash);
    expect(new Set(huellas).size).toBe(5);
  });

  it("4 · navarro (director) le da el check desde Revisión y coord le asigna su 2.ª cuenta de Instagram", async () => {
    const navarro = await entrarYElegir(eqNavarro, NAVARRO);
    abiertas.push([eqNavarro, navarro]);
    const envio = await en(eqMateo, async () => {
      const r = await revisionRuta.POST(peticion("POST", "/api/central/revision", { cookie: mateo.cookie, cuerpo: { cuenta_social_id: CUENTA_MATEO, version_ids: [versiones[0]], enlace_drive: DRIVE_MATEO } }));
      expect(r.status, await r.clone().text()).toBe(201);
      return ((await json(r)).envio as { id: string }).id;
    });
    const c = await en(eqNavarro, () => revisarRuta.POST(peticion("POST", `/api/central/revision/${envio}`, { cookie: navarro.cookie, cuerpo: { accion: "check" } }), params({ id: envio })));
    expect(c.status, await c.clone().text()).toBe(200);
    const m = await en(eqMateo, async () => json(await revisionRuta.GET(peticion("GET", "/api/central/revision", { cookie: mateo.cookie }))));
    expect(m).toMatchObject({ en_prueba: false, puede_publicar: true });

    const coord = await entrarYElegir(eqCoord, COORD);
    abiertas.push([eqCoord, coord]);
    const r = await en(eqCoord, () =>
      cuentasRuta.POST(peticion("POST", "/api/cuentas", { cookie: coord.cookie, cuerpo: { red: "instagram", usuario: `hugo.clips.mateo2_${marca}`, clipper_id: MATEO.id, zernio_cuenta_id: zernioId(2) } })),
    );
    expect(r.status, await r.clone().text()).toBe(201);
    cuentaDos = ((await json(r)).cuenta as { id: string }).id;
    await sincronizarCuentas(eqMateo.db, await tokenDe(eqMateo, mateo), HUGO);
    const lista = await en(eqMateo, async () => json(await cuentasRuta.GET(peticion("GET", "/api/cuentas", { cookie: mateo.cookie }))));
    const suyas = (lista.cuentas as { id: string; red: string }[]).map((x) => x.id);
    expect(suyas).toEqual(expect.arrayContaining([CUENTA_MATEO, cuentaDos]));
  });

  it("5 · mateo conecta su Zernio en Ajustes → Conexiones: la clave va al Vault del central (para leer con su equipo apagado)", async () => {
    const r = await en(eqMateo, () => conexionRuta.PUT(peticion("PUT", "/api/conexiones/zernio", { cookie: mateo.cookie, cuerpo: { secreto: `sk_h1_${marca}` } }), params({ servicio: "zernio" })));
    expect(r.status, await r.clone().text()).toBe(200);
  });

  it("6 · mateo publica las 5 como Trial Reels en sus 2 cuentas y cada una llega al central con su cliente, su cuenta y su clipper (1.1)", async () => {
    // Las 5 no pueden salir a la vez: dos subidas a la misma cuenta necesitan 30 minutos (FR-031). Se reparten en tres
    // tandas (A,B · A,B · A) y entre tanda y tanda «pasa media hora» (se adelanta el reloj de lo ya publicado).
    const tandas = [
      [CUENTA_MATEO, cuentaDos],
      [CUENTA_MATEO, cuentaDos],
      [CUENTA_MATEO],
    ];
    let n = 0;
    for (const [i, tanda] of tandas.entries()) {
      if (i > 0) await pasaMediaHora();
      for (const cuenta of tanda) {
        const version_id = versiones[n++];
        const p = await en(eqMateo, async () => {
          const previa = await previaRuta.POST(peticion("POST", "/api/publicaciones/vista-previa", { cookie: mateo.cookie, cuerpo: { version_id, cuenta_social_id: cuenta, tipo: "trial" } }));
          expect(previa.status, await previa.clone().text()).toBe(200);
          const { token_confirmacion } = await json(previa);
          const r = await publicarRuta.POST(peticion("POST", "/api/publicaciones", { cookie: mateo.cookie, cuerpo: { confirmar: true, token_confirmacion } }));
          expect(r.status, await r.clone().text()).toBe(201);
          return (await json(r)).publicacion as { id: string; estado: string };
        });
        expect(p.estado).toBe("publicada");
        publicadas.push({ id: p.id, cuenta });
      }
    }
    await en(eqMateo, async () => vaciarBandeja(eqMateo.db, await tokenDe(eqMateo, mateo)));
    expect(fallidas(eqMateo)).toEqual([]);
    const { data } = await sb.from("publicacion").select("id, cliente_id, cuenta_social_id, persona_id, tipo, estado, zernio_post_id").in("id", publicadas.map((p) => p.id));
    expect(data).toHaveLength(5);
    for (const p of publicadas) {
      // S2-2 (central 20261224000100): de un clipper llega «pendiente»; la 7 (metricas-hora) la da por publicada en Zernio.
      expect(data!.find((x) => x.id === p.id)).toMatchObject({ cliente_id: HUGO, cuenta_social_id: p.cuenta, persona_id: MATEO.id, tipo: "trial", estado: "pendiente" });
    }
    expect(data!.every((x) => !!x.zernio_post_id)).toBe(true);
    expect(new Set(publicadas.map((p) => p.cuenta))).toEqual(new Set([CUENTA_MATEO, cuentaDos]));
  });

  /** «Pasa media hora»: lo publicado por mateo (en su equipo y en el central) se adelanta 35 minutos. */
  async function pasaMediaHora(): Promise<void> {
    await en(eqMateo, async () => vaciarBandeja(eqMateo.db, await tokenDe(eqMateo, mateo)));
    const antes = (iso: string) => new Date(Date.parse(iso) - 35 * 60_000).toISOString();
    const locales = eqMateo.db.prepare("SELECT id, publicada_en FROM publicacion WHERE publicada_en IS NOT NULL").all() as { id: string; publicada_en: string }[];
    for (const f of locales) eqMateo.db.prepare("UPDATE publicacion SET publicada_en = ? WHERE id = ?").run(antes(f.publicada_en), f.id);
    const { data } = await sb.from("publicacion").select("id, publicada_en").eq("persona_id", MATEO.id).not("publicada_en", "is", null);
    for (const f of data ?? []) {
      const r = await sb.from("publicacion").update({ publicada_en: antes(f.publicada_en as string) }).eq("id", f.id as string);
      expect(r.error).toBeNull();
    }
  }

  it("7 · con todos los equipos apagados, la lectura horaria (metricas-hora) guarda vistas, likes y comentarios nuevos (1.2)", async () => {
    // Se apagan los equipos: nada de lo que viene usa sus bases ni sus carpetas.
    for (const [e, s] of abiertas) {
      // Ningún trabajo a medias en ningún equipo (los de mateo ya se esperaron uno a uno arriba).
      expect(e.db.prepare("SELECT tipo, estado FROM trabajo WHERE estado IN ('en_cola', 'en_curso') AND eliminado_en IS NULL").all(), e.nombre).toEqual([]);
      await en(e, async () => vaciarBandeja(e.db, await tokenDe(e, s)));
      expect(fallidas(e), e.nombre).toEqual([]);
      e.db.close();
    }
    inicioLectura = new Date(Date.now() - 1000).toISOString();
    // Lo que hace pg_cron cada hora (lanzar_metricas_hora): llamar a la función con su clave.
    const f = await fetch(`${URL_CENTRAL}/functions/v1/metricas-hora`, { method: "POST", headers: { Authorization: `Bearer ${CLAVE_METRICAS}`, "Content-Type": "application/json" }, body: "{}", signal: AbortSignal.timeout(240_000) });
    const cuerpo = (await f.json()) as { leidas: number; errores: { persona_id: string; codigo: string }[] };
    expect(f.status, JSON.stringify(cuerpo)).toBe(200);
    expect(cuerpo.leidas).toBeGreaterThanOrEqual(5);
    expect(cuerpo.errores.filter((e) => e.persona_id === MATEO.id)).toEqual([]);
    const { data } = await sb.from("metrica").select("publicacion_id, leida_en, vistas, likes, comentarios, compartidos").in("publicacion_id", publicadas.map((p) => p.id));
    expect(data).toHaveLength(5);
    const { data: estados } = await sb.from("publicacion").select("estado").in("id", publicadas.map((p) => p.id));
    expect(estados!.map((x) => x.estado)).toEqual(Array(5).fill("publicada"));
    for (const m of data!) {
      expect(m).toMatchObject(METRICAS_ZERNIO);
      expect(Date.parse(m.leida_en as string)).toBeGreaterThanOrEqual(Date.parse(inicioLectura));
    }
  });

  it("8 · fernando (superadmin), en su equipo, ve en su panel y en /publicado las 5 publicaciones de mateo con las métricas de la última hora (V2-SC-001)", async () => {
    const fernando = await entrarYElegir(eqFernando, FERNANDO);
    expect(fernando.rol).toBe("superadmin");
    const pub = await en(eqFernando, async () => json(await publicadoRuta.GET(peticion("GET", "/api/central/publicado", { cookie: fernando.cookie }))));
    const filas = pub.publicaciones as { clave: string; red: string | null; tipo: string | null; vistas: number; likes: number; comentarios: number; compartidos: number }[];
    for (const p of publicadas) {
      expect(filas.find((x) => x.clave === p.id), p.id).toMatchObject({ red: "instagram", tipo: "trial", ...METRICAS_ZERNIO });
    }
    // Inicio del superadmin, «Hoy» y «Solo Trial Reels»: mateo en «por clipper» y sus 2 cuentas en «por cuenta».
    const panel = await en(eqFernando, async () => json(await panelRuta.GET(peticion("GET", "/api/central/panel?periodo=hoy&trial=1", { cookie: fernando.cookie }))));
    expect(panel.rol).toBe("superadmin");
    const porClipper = panel.por_clipper as { clave: string; nombre: string; publicados: number; vistas: number; likes: number; comentarios: number }[];
    const deMateo = porClipper.find((x) => x.clave === MATEO.id);
    expect(deMateo, JSON.stringify(porClipper)).toBeTruthy();
    expect(deMateo!.vistas).toBeGreaterThanOrEqual(5 * METRICAS_ZERNIO.vistas);
    expect(deMateo!.likes).toBeGreaterThanOrEqual(5 * METRICAS_ZERNIO.likes);
    expect(deMateo!.comentarios).toBeGreaterThanOrEqual(5 * METRICAS_ZERNIO.comentarios);
    // Con «Solo Trial Reels» el panel agrupa las cuentas por su @usuario (lo que pinta la tabla «Por cuenta»).
    const porCuenta = panel.por_cuenta as { clave: string; nombre: string; vistas: number }[];
    const cuenta = (usuario: string) => porCuenta.find((x) => x.nombre === usuario);
    expect(cuenta("hugo.clips.mateo"), JSON.stringify(porCuenta)).toBeTruthy();
    expect(cuenta("hugo.clips.mateo")!.vistas).toBeGreaterThanOrEqual(3 * METRICAS_ZERNIO.vistas);
    expect(cuenta(`hugo.clips.mateo2_${marca}`)!.vistas).toBe(2 * METRICAS_ZERNIO.vistas);
    expect((panel.kpis as { vistas: number }).vistas).toBeGreaterThanOrEqual(5 * METRICAS_ZERNIO.vistas);
    // «Actualizadas hace …»: la última lectura es la de la pasada horaria de arriba.
    expect(Date.parse(String(panel.actualizado_en))).toBeGreaterThanOrEqual(Date.parse(inicioLectura));
  });

  it("9 · lo hecho queda en Logs (persona, rol y origen) y lo que falla, en Errores con su persona (1.3)", async () => {
    const { data: act } = await sb.from("actividad").select("persona_id, rol, tipo, donde, resultado").in("persona_id", [MATEO.id, HUGO_U.id]);
    const de = (persona: string, tipo: string) => (act ?? []).filter((a) => a.persona_id === persona && a.tipo === tipo);
    expect(de(HUGO_U.id, "bruto.compartir")).toEqual([expect.objectContaining({ rol: "usuario", resultado: "ok", donde: "POST /api/central/brutos-enlace" })]);
    for (const tipo of ["bruto.subir", "clip.versiones", "publicacion.publicar"]) {
      const filas = de(MATEO.id, tipo);
      expect(filas.length, `${tipo}: ${JSON.stringify(act)}`).toBeGreaterThanOrEqual(1);
      for (const a of filas) expect(a, tipo).toMatchObject({ rol: "clipper" });
      for (const a of filas) expect(String(a.donde), tipo).not.toBe("");
    }
    expect(de(MATEO.id, "publicacion.publicar").filter((a) => a.resultado === "ok")).toHaveLength(5);
    // lucía no ha conectado su Zernio: la lectura horaria lo deja en Errores a su nombre y sigue con los demás.
    const { data: err } = await sb.from("error_app").select("persona_id, sitio, codigo").eq("sitio", "metricas-hora").eq("persona_id", LUCIA.id);
    expect(err).toEqual(expect.arrayContaining([expect.objectContaining({ persona_id: LUCIA.id, codigo: "sin_clave" })]));
  });
});
