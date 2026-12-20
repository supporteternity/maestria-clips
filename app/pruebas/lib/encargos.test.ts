// B5 · trabajador de encargos: la app de la persona que ejecuta atiende lo que le piden desde el central (V2-FR-052).
// Doble del central y Zernio simulado (MCLIPS_SIMULAR=1); el motor de versiones, sustituido por uno de mentira.
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import { createHash } from "node:crypto";
import os from "node:os";
import { execFileSync } from "node:child_process";
import path from "node:path";
import type Database from "better-sqlite3";
import { prepararApp } from "../ayuda";
import { DobleCentral, MATEO, ANA, ID_HUGO, activarModoCentral, desactivarModoCentral, jwtDePrueba } from "../doble-central";
import { crearCuenta, crearVersion, entrarComo, type Ids } from "../central-fixtura";
import { atenderEncargos, horaLibreParaEncargo } from "@/lib/central/encargos";
import { tokenCentralDe } from "@/lib/central/sesion-central";
import { colaDeLaApp } from "@/lib/trabajos";
import { nuevoId } from "@/lib/ulid";
import { ejecutarMotor } from "@/lib/motores";

let db: Database.Database;
let datos: string;
let doble: DobleCentral;
let ids: Ids;
let token: string;
let cuenta: string;

const NAVARRO = "6b1d2a3c-0000-4000-8000-00000000000d";

function encargo(tipo: "publicar" | "crear_versiones", d: Record<string, unknown>, ejecuta = MATEO.id): string {
  const id = nuevoId();
  doble.poner("encargo", { id, cliente_id: ID_HUGO, pedido_por: NAVARRO, ejecuta, tipo, datos: d, estado: "pendiente", resultado: null, actualizado_en: new Date().toISOString() });
  return id;
}
const enCentral = (id: string) => doble.tabla("encargo").get(id)!;

/**
 * Pone en «Drive» (el vídeo que copia el motor `descargar` simulado: datos/simulacion/version-simulada.mp4) un vídeo de
 * 9 s (con huella dHash, para la regla de los 4 días) y devuelve su huella y el SHA-256 de sus bytes, que es lo que fija
 * quien aprueba (arreglos tanda 1, S1-1). Cada vídeo se hace una vez.
 */
const videosEnDrive = new Map<string, { ruta: string; huella: string; sha256: string }>();
async function videoEnDrive(fuente: "testsrc2" | "smptehdbars" = "testsrc2"): Promise<{ huella: string; sha256: string }> {
  let v = videosEnDrive.get(fuente);
  if (!v) {
    const ruta = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "mclips-huella-")), "v.mp4");
    execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", `${fuente}=size=320x568:rate=15`, "-f", "lavfi", "-i", "sine=frequency=440", "-t", "9", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", ruta]);
    const h = await ejecutarMotor({ motor: "huella", trabajo_id: nuevoId(), subcarpeta: "huella", marca_id: ID_HUGO, entradas: { video: ruta } });
    v = { ruta, huella: JSON.stringify(h.datos.huella_dhash), sha256: createHash("sha256").update(fs.readFileSync(ruta)).digest("hex") };
    videosEnDrive.set(fuente, v);
  }
  fs.mkdirSync(path.join(datos, "simulacion"), { recursive: true });
  fs.copyFileSync(v.ruta, path.join(datos, "simulacion", "version-simulada.mp4"));
  return { huella: v.huella, sha256: v.sha256 };
}

/** Anota el nombre de cada `rpc` al central (el doble solo lleva la cuenta total). */
function contarRpcs(): string[] {
  const nombres: string[] = [];
  const original = doble.clienteCon.bind(doble);
  doble.clienteCon = (t) => {
    const c = original(t) as unknown as { rpc: (n: string, ...r: unknown[]) => Promise<unknown> };
    const rpc = c.rpc;
    c.rpc = (n, ...r) => {
      nombres.push(n);
      return rpc(n, ...r);
    };
    return c as unknown as ReturnType<typeof original>;
  };
  return nombres;
}

beforeEach(async () => {
  ({ db, datos } = prepararApp());
  activarModoCentral();
  doble = new DobleCentral().instalar();
  doble.usuario(MATEO);
  doble.cliente(ID_HUGO, "Hugo · Digital Guidance");
  doble.membresia(MATEO.id, ID_HUGO, "clipper");
  const { tokenLocal } = await entrarComo(MATEO);
  token = (await tokenCentralDe(tokenLocal))!;
  ids = { marca_id: ID_HUGO, persona_id: MATEO.id };
  cuenta = crearCuenta(db, ids);
});

afterEach(() => {
  doble.quitar();
  desactivarModoCentral();
});

describe("atenderEncargos · publicar", () => {
  it("una versión que no está en este equipo acaba fallido con «Esta versión no está en este equipo»", async () => {
    const id = encargo("publicar", { version_id: "01JNOEXISTE000000000000000", cuenta_social_id: cuenta, tipo: "trial" });
    expect(await atenderEncargos(db, token)).toBe(1);
    expect(enCentral(id).estado).toBe("fallido");
    expect((enCentral(id).resultado as { motivo: string }).motivo).toBe("Esta versión no está en este equipo.");
  });

  it("uno válido publica (Zernio simulado) y queda hecho con el zernio_post_id", async () => {
    const { version } = crearVersion(db, datos, ids);
    const id = encargo("publicar", { version_id: version, cuenta_social_id: cuenta, tipo: "trial" });
    expect(await atenderEncargos(db, token)).toBe(1);
    const e = enCentral(id);
    expect(e.estado).toBe("hecho");
    const r = e.resultado as { publicacion_id: string; zernio_post_id: string };
    expect(r.zernio_post_id).toBeTruthy();
    const local = db.prepare("SELECT persona_id, marca_id, zernio_post_id, version_id FROM publicacion WHERE id = ?").get(r.publicacion_id);
    expect(local).toEqual({ persona_id: MATEO.id, marca_id: ID_HUGO, zernio_post_id: r.zernio_post_id, version_id: version });
  });

  it("uno que rompe la regla de 4 días queda fallido con el texto de la regla", async () => {
    const { version } = crearVersion(db, datos, ids);
    const hace1dia = new Date(Date.now() - 24 * 3600_000).toISOString();
    db.prepare("INSERT INTO publicacion (id, marca_id, persona_id, version_id, cuenta_social_id, tipo, estado, creado_en, actualizado_en) VALUES (?, ?, ?, ?, ?, 'trial', 'publicada', ?, ?)").run(
      nuevoId(), ID_HUGO, MATEO.id, version, cuenta, hace1dia, hace1dia,
    );
    const id = encargo("publicar", { version_id: version, cuenta_social_id: cuenta, tipo: "trial" });
    await atenderEncargos(db, token);
    expect(enCentral(id).estado).toBe("fallido");
    const r = enCentral(id).resultado as { motivo: string; codigo: string };
    expect(r.codigo).toBe("regla_4_dias");
    expect(r.motivo).toMatch(/^Este vídeo ya se usó en @prueba_maestria/);
  });

  it("no atiende los encargos de otra persona", async () => {
    const { version } = crearVersion(db, datos, ids);
    const id = encargo("publicar", { version_id: version, cuenta_social_id: cuenta }, "otra-persona");
    expect(await atenderEncargos(db, token)).toBe(0);
    expect(enCentral(id).estado).toBe("pendiente");
  });

  it("nunca se atienden dos a la vez: la segunda llamada mientras corre la primera no toma nada", async () => {
    const { version } = crearVersion(db, datos, ids);
    encargo("publicar", { version_id: version, cuenta_social_id: cuenta, tipo: "trial" });
    // Solo cuentan las tomas: publicar() también llama a `publicaciones_de_cuenta` (A5) y eso no es tomar encargos.
    const rpcs = contarRpcs();
    const [a, b] = await Promise.all([atenderEncargos(db, token), atenderEncargos(db, token)]);
    expect([a, b].sort()).toEqual([0, 1]);
    expect(rpcs.filter((n) => n === "tomar_encargos")).toHaveLength(1);
    expect(rpcs).toContain("publicaciones_de_cuenta");
  });

  it("con el central caído no toma nada y no lanza", async () => {
    doble.caido = true;
    expect(await atenderEncargos(db, token)).toBe(0);
  });

  it("con la hora ya pasada (la app estaba cerrada) se reprograman a la primera hora libre, a ≥ 30 min entre sí", async () => {
    const hace = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
    const vs = [crearVersion(db, datos, ids).version, crearVersion(db, datos, ids).version, crearVersion(db, datos, ids).version];
    // Como deja «Aprobar y publicar»: el 1.º ya, los demás a +35 y +70 min; la app se abre 2 h después.
    const e1 = encargo("publicar", { version_id: vs[0], cuenta_social_id: cuenta, tipo: "trial" });
    const antes2 = hace(85);
    const e2 = encargo("publicar", { version_id: vs[1], cuenta_social_id: cuenta, tipo: "trial", programada_para: antes2 });
    const e3 = encargo("publicar", { version_id: vs[2], cuenta_social_id: cuenta, tipo: "trial", programada_para: hace(50) });
    expect(await atenderEncargos(db, token)).toBe(3);
    for (const id of [e1, e2, e3]) expect(enCentral(id).estado, JSON.stringify(enCentral(id).resultado)).toBe("hecho");
    const r2 = enCentral(e2).resultado as { reprogramada?: { antes: string; despues: string } };
    expect(r2.reprogramada?.antes).toBe(antes2);
    expect(Date.parse(r2.reprogramada!.despues)).toBeGreaterThan(Date.now());
    const horas = db
      .prepare("SELECT COALESCE(publicada_en, creado_en) AS t FROM publicacion WHERE cuenta_social_id = ? ORDER BY t")
      .all(cuenta)
      .map((f) => Date.parse((f as { t: string }).t));
    expect(horas).toHaveLength(3);
    expect(horas[1] - horas[0]).toBeGreaterThanOrEqual(31 * 60_000);
    expect(horas[2] - horas[1]).toBeGreaterThanOrEqual(31 * 60_000);
    expect(horas[2] - horas[1]).toBeLessThanOrEqual(46 * 60_000);
  });

  it("con la hora en el futuro, el encargo no se reprograma", async () => {
    const { version } = crearVersion(db, datos, ids);
    const dentro = new Date(Date.now() + 90 * 60_000);
    dentro.setSeconds(0, 0);
    const id = encargo("publicar", { version_id: version, cuenta_social_id: cuenta, tipo: "trial", programada_para: dentro.toISOString() });
    await atenderEncargos(db, token);
    expect(enCentral(id).estado).toBe("hecho");
    expect((enCentral(id).resultado as { reprogramada?: unknown }).reprogramada).toBeUndefined();
    const p = db.prepare("SELECT publicada_en FROM publicacion WHERE cuenta_social_id = ?").get(cuenta) as { publicada_en: string };
    expect(p.publicada_en).toBe(dentro.toISOString());
  });

  // P4-1 (auditoría 17-dic): una hora futura (o «ya») que choca con la regla de 30 min se reprograma en vez de fallar.
  it("la mezcla E1 sin hora, E2 futura que choca y E3 lejos: el lote va por hora y E2 se reprograma (P4-1)", async () => {
    const vs = [crearVersion(db, datos, ids).version, crearVersion(db, datos, ids).version, crearVersion(db, datos, ids).version];
    const dentro = (min: number) => new Date(Date.now() + min * 60_000).toISOString();
    const antes2 = dentro(15);
    const hora3 = dentro(180);
    // Llegan desordenados: el lote se ordena por programada_para (sin hora, primero).
    const e3 = encargo("publicar", { version_id: vs[2], cuenta_social_id: cuenta, tipo: "trial", programada_para: hora3 });
    const e2 = encargo("publicar", { version_id: vs[1], cuenta_social_id: cuenta, tipo: "trial", programada_para: antes2 });
    const e1 = encargo("publicar", { version_id: vs[0], cuenta_social_id: cuenta, tipo: "trial" });
    expect(await atenderEncargos(db, token)).toBe(3);
    for (const id of [e1, e2, e3]) expect(enCentral(id).estado, JSON.stringify(enCentral(id).resultado)).toBe("hecho");
    const r = (id: string) => enCentral(id).resultado as { publicacion_id: string; reprogramada?: { antes: string | null; despues: string } };
    expect(r(e1).reprogramada).toBeUndefined();
    expect(r(e3).reprogramada).toBeUndefined();
    expect(r(e2).reprogramada?.antes).toBe(antes2);
    const hora = (id: string) => {
      const f = db.prepare("SELECT COALESCE(publicada_en, creado_en) AS t FROM publicacion WHERE id = ?").get(r(id).publicacion_id) as { t: string };
      return Date.parse(f.t);
    };
    expect(hora(e2) - hora(e1)).toBeGreaterThanOrEqual(31 * 60_000);
    expect(hora(e3)).toBe(Date.parse(hora3));
  });

  it("una subida de otro equipo en el central (externa) hace reprogramar un encargo sin hora (P4-1)", async () => {
    const { version } = crearVersion(db, datos, ids);
    const hace5 = new Date(Date.now() - 5 * 60_000).toISOString();
    const original = doble.clienteCon.bind(doble);
    doble.clienteCon = (t) => {
      const c = original(t) as unknown as { rpc: (n: string, ...r: unknown[]) => Promise<unknown> };
      const rpc = c.rpc;
      c.rpc = (n, ...r) =>
        n === "publicaciones_de_cuenta_con_feed" ? Promise.resolve({ data: [{ id: "EXTERNA", huella_dhash: null, tipo: "trial", publicada_en: hace5, al_feed_en: null }], error: null }) : rpc(n, ...r);
      return c as unknown as ReturnType<typeof original>;
    };
    const id = encargo("publicar", { version_id: version, cuenta_social_id: cuenta, tipo: "trial" });
    await atenderEncargos(db, token);
    expect(enCentral(id).estado, JSON.stringify(enCentral(id).resultado)).toBe("hecho");
    const rp = (enCentral(id).resultado as { reprogramada?: { antes: string | null; despues: string } }).reprogramada;
    expect(rp?.antes).toBeNull();
    expect(Date.parse(rp!.despues) - Date.parse(hace5)).toBeGreaterThanOrEqual(31 * 60_000);
  });

  it("un token de otra persona no sirve para los de esta (el central decide por el JWT)", async () => {
    encargo("publicar", { version_id: "x", cuenta_social_id: cuenta });
    expect(await atenderEncargos(db, jwtDePrueba("otra", Math.floor(Date.now() / 1000) + 3600))).toBe(0);
  });
});

// 3.2 (DECISIONES-dueño-2026-12-16): cuenta compartida de otro clipper; el vídeo llega por el enlace de Drive del envío.
// La descarga es la del motor `descargar` en simulación (MCLIPS_SIMULAR=1 en vitest.config): nunca sale a la red.
describe("atenderEncargos · publicar una versión de otro equipo por Drive (3.2)", () => {
  const ARCHIVO = "https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUv/view?usp=sharing";
  const VERSION = "01JVERSIONDEOTROCLIPPER000";

  it("sin enlace_drive falla como antes (version_no_esta) y no encola descargas", async () => {
    const id = encargo("publicar", { version_id: VERSION, cuenta_social_id: cuenta, tipo: "trial" });
    await atenderEncargos(db, token);
    expect(enCentral(id).estado).toBe("fallido");
    expect((enCentral(id).resultado as { codigo: string }).codigo).toBe("version_no_esta");
    expect(db.prepare("SELECT COUNT(*) AS n FROM trabajo WHERE tipo = 'descargar'").get()).toEqual({ n: 0 });
  });

  it("con enlace de archivo de Drive: baja el vídeo (simulado), crea la versión con su id y la publica", async () => {
    const { sha256 } = await videoEnDrive();
    const id = encargo("publicar", { version_id: VERSION, cuenta_social_id: cuenta, tipo: "feed", enlace_drive: ARCHIVO, enviado_por: "otro-clipper", sha256 });
    expect(await atenderEncargos(db, token)).toBe(1);
    const e = enCentral(id);
    expect(e.estado, JSON.stringify(e.resultado)).toBe("hecho");
    const r = e.resultado as { publicacion_id: string; zernio_post_id: string; traida_de_drive: { bruto_id: string; url: string } };
    expect(r.zernio_post_id).toBeTruthy();
    expect(r.traida_de_drive.url).toBe(ARCHIVO);
    const v = db.prepare("SELECT v.marca_id, v.persona_id, v.limpio, v.ruta, b.url, b.origen FROM version v JOIN clip c ON c.id = v.clip_id JOIN bruto b ON b.id = c.bruto_id WHERE v.id = ?").get(VERSION) as Record<string, unknown>;
    expect(v).toMatchObject({ marca_id: ID_HUGO, persona_id: MATEO.id, limpio: 1, url: ARCHIVO, origen: "url" });
    expect(fs.existsSync(path.join(datos, String(v.ruta)))).toBe(true);
    const pub = db.prepare("SELECT version_id, persona_id, tipo FROM publicacion WHERE id = ?").get(r.publicacion_id);
    expect(pub).toEqual({ version_id: VERSION, persona_id: MATEO.id, tipo: "normal" });
    // El dueño (19-dic): un vídeo ya aprobado que llega del central solo se publica; no se transcribe (ocupa el Mac en balde).
    expect(db.prepare("SELECT COUNT(*) AS n FROM trabajo WHERE tipo = 'transcribir'").get()).toEqual({ n: 0 });
  }, 60_000);

  it("con el enlace de una carpeta de Drive falla con drive_carpeta (no sabe qué archivo es) sin descargar", async () => {
    const id = encargo("publicar", { version_id: VERSION, cuenta_social_id: cuenta, tipo: "trial", enlace_drive: "https://drive.google.com/drive/folders/1CarpetaDeMateo" });
    await atenderEncargos(db, token);
    expect(enCentral(id).estado).toBe("fallido");
    expect((enCentral(id).resultado as { codigo: string }).codigo).toBe("drive_carpeta");
    expect(db.prepare("SELECT COUNT(*) AS n FROM trabajo WHERE tipo = 'descargar'").get()).toEqual({ n: 0 });
  });

  it("si el mismo enlace ya trajo otra versión, la segunda falla con drive_mismo_enlace (no publica dos veces el mismo vídeo)", async () => {
    const { sha256 } = await videoEnDrive();
    const e1 = encargo("publicar", { version_id: VERSION, cuenta_social_id: cuenta, tipo: "feed", enlace_drive: ARCHIVO, sha256 });
    await atenderEncargos(db, token);
    expect(enCentral(e1).estado, JSON.stringify(enCentral(e1).resultado)).toBe("hecho");
    const e2 = encargo("publicar", { version_id: "01JVERSIONDEOTROCLIPPER001", cuenta_social_id: cuenta, tipo: "feed", enlace_drive: ARCHIVO, sha256 });
    await atenderEncargos(db, token);
    expect(enCentral(e2).estado).toBe("fallido");
    expect((enCentral(e2).resultado as { codigo: string }).codigo).toBe("drive_mismo_enlace");
  }, 60_000);

  it("enlace por versión: 2 versiones con su propio enlace de archivo (escalonadas como aprobar_envio) → se publican las 2", async () => {
    const otro = "https://drive.google.com/file/d/2ZyXwVuTsRqPoNmLkJiHgFe/view?usp=sharing";
    const segunda = "01JVERSIONDEOTROCLIPPER002";
    const luego = new Date(Date.now() + 40 * 60_000).toISOString();
    // Dos vídeos distintos (si no, la regla de los 4 días para el segundo): Drive simulado da uno y luego el otro.
    const e1 = encargo("publicar", { version_id: VERSION, cuenta_social_id: cuenta, tipo: "feed", enlace_drive: ARCHIVO, enviado_por: "otro-clipper", sha256: (await videoEnDrive("smptehdbars")).sha256 });
    await atenderEncargos(db, token);
    const e2 = encargo("publicar", { version_id: segunda, cuenta_social_id: cuenta, tipo: "feed", enlace_drive: otro, enviado_por: "otro-clipper", programada_para: luego, sha256: (await videoEnDrive()).sha256 });
    await atenderEncargos(db, token);
    for (const [id, version, url] of [[e1, VERSION, ARCHIVO], [e2, segunda, otro]] as const) {
      const e = enCentral(id);
      expect(e.estado, JSON.stringify(e.resultado)).toBe("hecho");
      const r = e.resultado as { publicacion_id: string; traida_de_drive: { url: string } };
      expect(r.traida_de_drive.url).toBe(url);
      expect(db.prepare("SELECT version_id FROM publicacion WHERE id = ?").get(r.publicacion_id)).toEqual({ version_id: version });
    }
    expect(db.prepare("SELECT COUNT(*) AS n FROM trabajo WHERE tipo = 'descargar'").get()).toEqual({ n: 2 });
  }, 60_000);
});

// S1-1 (auditoría 17-dic): por este camino solo enlaces de archivo de Drive (nunca yt-dlp ni la red local) y, si el envío
// trae la huella de la versión, lo bajado tiene que parecerse (si no, otra persona podría cambiar el vídeo tras aprobarlo).
describe("atenderEncargos · cuenta compartida: solo Drive y la huella aprobada (S1-1)", () => {
  const ARCHIVO = "https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUv/view?usp=sharing";
  const OTRO = "https://drive.google.com/file/d/2ZyXwVuTsRqPoNmLkJiHgFe/view?usp=sharing";
  const VERSION = "01JVERSIONDEOTROCLIPPER000";
  const descargas = () => (db.prepare("SELECT COUNT(*) AS n FROM trabajo WHERE tipo = 'descargar'").get() as { n: number }).n;

  it("un enlace que no es de un archivo de Drive (YouTube, una web, la red local) falla con drive_no_archivo sin descargar", async () => {
    for (const enlace of ["https://www.youtube.com/watch?v=abc", "http://192.168.1.1/video.mp4", "https://drive.google.com.evil.com/file/d/abc/view"]) {
      const id = encargo("publicar", { version_id: VERSION, cuenta_social_id: cuenta, tipo: "feed", enlace_drive: enlace });
      await atenderEncargos(db, token);
      expect(enCentral(id).estado, enlace).toBe("fallido");
      expect((enCentral(id).resultado as { codigo: string }).codigo, enlace).toBe("drive_no_archivo");
    }
    expect(descargas()).toBe(0);
  });

  // Arreglos tanda 1 (S1-1): lo que vale es el SHA-256 que fijó quien aprueba (datos.sha256), comparado EXACTO con los
  // bytes bajados; la huella dHash que declara el clipper (en el encargo o en envio_revision) ya no cuenta.
  it("sin datos.sha256 falla con sin_huella y no baja nada, aunque haya huella dHash en el encargo o en el envío", async () => {
    const { huella } = await videoEnDrive();
    doble.poner("envio_revision", { id: "ENVIO3", cliente_id: ID_HUGO, huellas_version: { [VERSION]: huella } });
    for (const d of [{ envio_id: "ENVIO3" }, { huella_dhash: huella }, {}]) {
      const id = encargo("publicar", { version_id: VERSION, cuenta_social_id: cuenta, tipo: "feed", enlace_drive: ARCHIVO, ...d });
      await atenderEncargos(db, token);
      expect(enCentral(id).estado, JSON.stringify(d)).toBe("fallido");
      expect((enCentral(id).resultado as { codigo: string }).codigo, JSON.stringify(d)).toBe("sin_huella");
    }
    expect(descargas()).toBe(0);
    expect(db.prepare("SELECT COUNT(*) AS n FROM publicacion").get()).toEqual({ n: 0 });
  });

  it("con el SHA-256 aprobado y el mismo archivo en Drive, lo publica", async () => {
    const { sha256 } = await videoEnDrive();
    const id = encargo("publicar", { version_id: VERSION, cuenta_social_id: cuenta, tipo: "feed", enlace_drive: ARCHIVO, envio_id: "ENVIO4", sha256 });
    await atenderEncargos(db, token);
    expect(enCentral(id).estado, JSON.stringify(enCentral(id).resultado)).toBe("hecho");
  }, 60_000);

  it("el ataque: el archivo de Drive cambia después de aprobar → huella_distinta, no crea la versión ni publica", async () => {
    const aprobado = (await videoEnDrive()).sha256; // lo que bajó y vio quien aprobó
    await videoEnDrive("smptehdbars"); // el clipper cambia el archivo de Drive (mismo enlace)
    const id = encargo("publicar", { version_id: VERSION, cuenta_social_id: cuenta, tipo: "feed", enlace_drive: ARCHIVO, enviado_por: "otro-clipper", sha256: aprobado });
    await atenderEncargos(db, token);
    expect(enCentral(id).estado, JSON.stringify(enCentral(id).resultado)).toBe("fallido");
    expect((enCentral(id).resultado as { codigo: string }).codigo).toBe("huella_distinta");
    expect(db.prepare("SELECT COUNT(*) AS n FROM version WHERE id = ?").get(VERSION)).toEqual({ n: 0 });
    expect(db.prepare("SELECT COUNT(*) AS n FROM publicacion").get()).toEqual({ n: 0 });
  }, 60_000);

  it("un sha256 que no es de 64 hex en minúscula tampoco vale (sin_huella, sin bajar)", async () => {
    const { sha256 } = await videoEnDrive();
    for (const malo of [sha256.toUpperCase(), sha256.slice(1), 42]) {
      const id = encargo("publicar", { version_id: VERSION, cuenta_social_id: cuenta, tipo: "feed", enlace_drive: ARCHIVO, sha256: malo });
      await atenderEncargos(db, token);
      expect((enCentral(id).resultado as { codigo: string }).codigo, String(malo)).toBe("sin_huella");
    }
    expect(descargas()).toBe(0);
  });
});

describe("horaLibreParaEncargo", () => {
  const ahora = new Date("2026-12-15T12:00:20.000Z");
  const subida = (iso: string, estado = "publicada") =>
    db.prepare("INSERT INTO publicacion (id, marca_id, persona_id, version_id, cuenta_social_id, tipo, estado, publicada_en, creado_en, actualizado_en) VALUES (?, ?, ?, ?, ?, 'trial', ?, ?, ?, ?)").run(
      nuevoId(), ID_HUGO, MATEO.id, crearVersion(db, datos, ids).version, cuenta, estado, iso, iso, iso,
    );

  it("sin subidas cerca: ahora + 2 min, al minuto siguiente", () => {
    expect(horaLibreParaEncargo(db, cuenta, ahora).toISOString()).toBe("2026-12-15T12:03:00.000Z");
  });

  it("con una subida hace 10 min: esa subida + 31 a 45 min (según el azar)", () => {
    subida("2026-12-15T11:50:00.000Z");
    expect(horaLibreParaEncargo(db, cuenta, ahora, () => 0).toISOString()).toBe("2026-12-15T12:21:00.000Z");
    expect(horaLibreParaEncargo(db, cuenta, ahora, () => 1).toISOString()).toBe("2026-12-15T12:35:00.000Z");
  });

  it("con `desde` en el futuro empieza ahí, y salta también las externas del central", () => {
    const desde = new Date("2026-12-15T13:00:00.000Z");
    expect(horaLibreParaEncargo(db, cuenta, ahora, () => 0, { desde }).toISOString()).toBe("2026-12-15T13:00:00.000Z");
    const externas = [{ id: "EXT", huella_dhash: null, tipo: "trial", publicada_en: "2026-12-15T12:50:00.000Z" }];
    expect(horaLibreParaEncargo(db, cuenta, ahora, () => 0, { desde, externas }).toISOString()).toBe("2026-12-15T13:21:00.000Z");
  });

  it("salta también las pendientes programadas detrás; las fallidas no cuentan", () => {
    subida("2026-12-15T11:50:00.000Z");
    subida("2026-12-15T12:30:00.000Z", "pendiente");
    subida("2026-12-15T13:05:00.000Z", "fallida");
    expect(horaLibreParaEncargo(db, cuenta, ahora, () => 0).toISOString()).toBe("2026-12-15T13:01:00.000Z");
  });
});

describe("pasada de fondo (cada 30 s con sesión abierta)", () => {
  it("atiende los encargos de la persona de la sesión abierta", async () => {
    const { pasadaEncargos } = await import("@/lib/central/fondo");
    const id = encargo("publicar", { version_id: "01JNOEXISTE000000000000000", cuenta_social_id: cuenta });
    expect(await pasadaEncargos(db)).toBe(1);
    expect(enCentral(id).estado).toBe("fallido");
  });

  it("con dos personas en este Mac, atiende los encargos de las dos (no solo los de la sesión más reciente)", async () => {
    const { pasadaEncargos } = await import("@/lib/central/fondo");
    doble.usuario(ANA);
    doble.membresia(ANA.id, ID_HUGO, "clipper");
    await entrarComo(ANA); // Ana entra después: su sesión es la más reciente
    const deMateo = encargo("publicar", { version_id: "01JNOEXISTE000000000000000", cuenta_social_id: cuenta });
    const deAna = encargo("publicar", { version_id: "01JNOEXISTE000000000000001", cuenta_social_id: cuenta }, ANA.id);
    expect(await pasadaEncargos(db)).toBe(2);
    expect(enCentral(deMateo).estado).toBe("fallido");
    expect(enCentral(deAna).estado).toBe("fallido");
  });

  it("en modo local no hace nada", async () => {
    desactivarModoCentral();
    const { pasadaEncargos } = await import("@/lib/central/fondo");
    encargo("publicar", { version_id: "x", cuenta_social_id: cuenta });
    expect(await pasadaEncargos(db)).toBeNull();
    expect(doble.llamadas.rpc).toBe(0);
  });

  it("los tipos de actividad de los encargos tienen texto en español e inglés", async () => {
    const { textoActividad } = await import("@/lib/actividad-textos");
    for (const t of ["encargo.publicar", "encargo.crear_versiones"]) {
      expect(textoActividad(t, "es")).not.toBe(t);
      expect(textoActividad(t, "en")).not.toBe(textoActividad(t, "es"));
    }
  });
});

describe("atenderEncargos · crear_versiones", () => {
  it("encola el motor de versiones del clip y marca hecho al terminar", async () => {
    const { clip } = crearVersion(db, datos, ids);
    fs.mkdirSync(path.join(datos, "clips"), { recursive: true });
    fs.writeFileSync(path.join(datos, "clips", "c.mp4"), "video");
    db.prepare("UPDATE clip SET ruta = 'clips/c.mp4' WHERE id = ?").run(clip);
    const cola = colaDeLaApp(db);
    const vistos: unknown[] = [];
    cola.registrar("versiones", { pesado: true }, async (entrada) => {
      vistos.push(entrada);
      return { datos: { ok: true } };
    });
    const id = encargo("crear_versiones", { clip_id: clip });
    expect(await atenderEncargos(db, token)).toBe(1);
    expect(vistos).toHaveLength(1);
    expect((vistos[0] as { dominio: { clip_id: string } }).dominio.clip_id).toBe(clip);
    expect(enCentral(id).estado).toBe("hecho");
    const t = db.prepare("SELECT persona_id, marca_id, estado FROM trabajo WHERE id = ?").get((enCentral(id).resultado as { trabajo_id: string }).trabajo_id);
    expect(t).toEqual({ persona_id: MATEO.id, marca_id: ID_HUGO, estado: "hecho" });
  });

  it("si el motor falla, el encargo queda fallido con el motivo", async () => {
    const { clip } = crearVersion(db, datos, ids);
    fs.mkdirSync(path.join(datos, "clips"), { recursive: true });
    fs.writeFileSync(path.join(datos, "clips", "c.mp4"), "video");
    db.prepare("UPDATE clip SET ruta = 'clips/c.mp4' WHERE id = ?").run(clip);
    colaDeLaApp(db).registrar("versiones", { pesado: true }, async () => {
      throw new Error("el motor se rompió");
    });
    const id = encargo("crear_versiones", { clip_id: clip });
    await atenderEncargos(db, token);
    expect(enCentral(id).estado).toBe("fallido");
    expect((enCentral(id).resultado as { motivo: string }).motivo).toMatch(/el motor se rompió/);
  });

  it("un clip que no está en este equipo acaba fallido", async () => {
    const id = encargo("crear_versiones", { clip_id: "01JNOEXISTE000000000000000" });
    await atenderEncargos(db, token);
    expect(enCentral(id).estado).toBe("fallido");
    expect((enCentral(id).resultado as { motivo: string }).motivo).toBe("Este clip no está en este equipo.");
  });
});

// T5 · los `datos` tal como los crea el MCP remoto (central/supabase/functions/mcp/nucleo.ts) y el CLI con login de
// central, que usa el mismo MCP. Si nucleo.ts cambia, nucleo_test.ts lo dice («los datos del encargo…»).
describe("atenderEncargos · encargos del MCP remoto", () => {
  /** Un clip con su vídeo en datos/clips y el bruto con nombre de archivo. */
  function clipConVideo(nombre = "charla.mp4"): { clip: string; bruto: string } {
    const { clip } = crearVersion(db, datos, ids);
    const bruto = (db.prepare("SELECT bruto_id FROM clip WHERE id = ?").get(clip) as { bruto_id: string }).bruto_id;
    db.prepare("UPDATE bruto SET nombre = ? WHERE id = ?").run(nombre, bruto);
    fs.mkdirSync(path.join(datos, "clips"), { recursive: true });
    fs.writeFileSync(path.join(datos, "clips", `${clip}.mp4`), "video");
    db.prepare("UPDATE clip SET ruta = ? WHERE id = ?").run(`clips/${clip}.mp4`, clip);
    return { clip, bruto };
  }
  function motorDeMentira(): unknown[] {
    const vistos: unknown[] = [];
    colaDeLaApp(db).registrar("versiones", { pesado: true }, async (entrada) => {
      vistos.push(entrada);
      return { datos: { ok: true } };
    });
    return vistos;
  }
  const delMcp = (bruto: string, estilo: string | null = null, cuantas = 3) => ({ bruto, estilo, cuantas, origen: "mcp", clave: "Claude de Navarro" });

  it("crear_versiones con `bruto` = nombre de archivo del bruto: encola las versiones de su clip y queda hecho", async () => {
    const { clip } = clipConVideo("charla.mp4");
    const vistos = motorDeMentira();
    const id = encargo("crear_versiones", delMcp("charla.mp4", null, 3));
    expect(await atenderEncargos(db, token)).toBe(1);
    expect(enCentral(id).estado, JSON.stringify(enCentral(id).resultado)).toBe("hecho");
    expect(vistos).toHaveLength(1);
    expect((vistos[0] as { dominio: { clip_id: string } }).dominio.clip_id).toBe(clip);
  });

  it("crear_versiones con `bruto` = id del bruto o id del clip también vale", async () => {
    const a = clipConVideo("a.mp4");
    const b = clipConVideo("b.mp4");
    const vistos = motorDeMentira();
    const e1 = encargo("crear_versiones", delMcp(a.bruto));
    const e2 = encargo("crear_versiones", delMcp(b.clip));
    expect(await atenderEncargos(db, token)).toBe(2);
    expect(enCentral(e1).estado).toBe("hecho");
    expect(enCentral(e2).estado).toBe("hecho");
    expect(vistos.map((v) => (v as { dominio: { clip_id: string } }).dominio.clip_id)).toEqual([a.clip, b.clip]);
  });

  it("el resultado ya no trae aviso: estilo y cuantas se aplican (encargos-estilo.test.ts) y trae los ids", async () => {
    clipConVideo("charla.mp4");
    motorDeMentira();
    const id = encargo("crear_versiones", delMcp("charla.mp4", null, 2));
    await atenderEncargos(db, token);
    const r = enCentral(id).resultado as { aviso?: string; trabajo_id: string; version_ids: string[] };
    expect(r.trabajo_id).toBeTruthy();
    expect(r.aviso).toBeUndefined();
    expect(r.version_ids).toEqual([]); // el motor de mentira no crea ninguna, y la de antes (crearVersion) no se devuelve
  });

  it("un bruto que no está en este equipo falla con un error claro", async () => {
    const id = encargo("crear_versiones", delMcp("no-existe.mp4"));
    await atenderEncargos(db, token);
    expect(enCentral(id).estado).toBe("fallido");
    const r = enCentral(id).resultado as { motivo: string; codigo: string };
    expect(r.codigo).toBe("bruto_no_esta");
    expect(r.motivo).toBe("El bruto «no-existe.mp4» no está en este equipo.");
  });

  it("un bruto sin clips o con varios falla y dice qué hacer", async () => {
    const ahora = new Date().toISOString();
    db.prepare("INSERT INTO bruto (id, marca_id, persona_id, origen, nombre, creado_en, actualizado_en) VALUES (?, ?, ?, 'archivo', 'vacio.mp4', ?, ?)").run(nuevoId(), ID_HUGO, MATEO.id, ahora, ahora);
    const { clip, bruto } = clipConVideo("dos.mp4");
    const otro = nuevoId();
    db.prepare("INSERT INTO clip (id, marca_id, persona_id, bruto_id, inicio_s, fin_s, creado_en, actualizado_en) VALUES (?, ?, ?, ?, 30, 60, ?, ?)").run(otro, ID_HUGO, MATEO.id, bruto, ahora, ahora);
    const e1 = encargo("crear_versiones", delMcp("vacio.mp4"));
    const e2 = encargo("crear_versiones", delMcp("dos.mp4"));
    await atenderEncargos(db, token);
    const r1 = enCentral(e1).resultado as { motivo: string; codigo: string };
    const r2 = enCentral(e2).resultado as { motivo: string; codigo: string };
    expect([enCentral(e1).estado, r1.codigo]).toEqual(["fallido", "bruto_sin_clips"]);
    expect([enCentral(e2).estado, r2.codigo]).toEqual(["fallido", "clip_ambiguo"]);
    expect(r2.motivo).toContain(clip);
    expect(r2.motivo).toContain(otro);
  });

  it("publicar con `descripcion` (MCP): ese es el texto que se publica", async () => {
    const { version } = crearVersion(db, datos, ids);
    const id = encargo("publicar", { cuenta_social_id: cuenta, version_id: version, tipo: "trial", descripcion: "Texto del MCP #clips", origen: "mcp", clave: "Claude de Navarro" });
    await atenderEncargos(db, token);
    expect(enCentral(id).estado, JSON.stringify(enCentral(id).resultado)).toBe("hecho");
    const p = db.prepare("SELECT texto FROM publicacion WHERE id = ?").get((enCentral(id).resultado as { publicacion_id: string }).publicacion_id) as { texto: string };
    expect(p.texto).toBe("Texto del MCP #clips");
  });

  it("publicar con `texto` (la app) sigue mandando, y con `descripcion: null` se usa la de la versión", async () => {
    const v1 = crearVersion(db, datos, ids).version;
    const e1 = encargo("publicar", { cuenta_social_id: cuenta, version_id: v1, tipo: "trial", texto: "Texto de la app" });
    await atenderEncargos(db, token);
    const t1 = db.prepare("SELECT texto FROM publicacion WHERE id = ?").get((enCentral(e1).resultado as { publicacion_id: string }).publicacion_id) as { texto: string };
    expect(t1.texto).toBe("Texto de la app");
    const otra = crearCuenta(db, ids, "otra");
    const v2 = crearVersion(db, datos, ids).version;
    const e2 = encargo("publicar", { cuenta_social_id: otra, version_id: v2, tipo: "trial", descripcion: null, origen: "mcp", clave: "k" });
    await atenderEncargos(db, token);
    expect(enCentral(e2).estado, JSON.stringify(enCentral(e2).resultado)).toBe("hecho");
    const t2 = db.prepare("SELECT texto FROM publicacion WHERE id = ?").get((enCentral(e2).resultado as { publicacion_id: string }).publicacion_id) as { texto: string };
    expect(t2.texto).toBe("Gancho #uno");
  });

  it("publicar con tipo «feed» (MCP y aprobar_envio) sale como Reel normal", async () => {
    const { version } = crearVersion(db, datos, ids);
    const id = encargo("publicar", { cuenta_social_id: cuenta, version_id: version, tipo: "feed", descripcion: null, origen: "mcp", clave: "k" });
    await atenderEncargos(db, token);
    expect(enCentral(id).estado, JSON.stringify(enCentral(id).resultado)).toBe("hecho");
    const p = db.prepare("SELECT tipo FROM publicacion WHERE id = ?").get((enCentral(id).resultado as { publicacion_id: string }).publicacion_id) as { tipo: string };
    expect(p.tipo).toBe("normal");
  });
});
