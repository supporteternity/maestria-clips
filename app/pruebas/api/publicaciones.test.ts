import { describe, it, expect, beforeEach } from "vitest";
import fs from "node:fs";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { prepararApp, peticion, cookieDe } from "../ayuda";
import * as sesion from "@/app/api/sesion/route";
import * as cuentas from "@/app/api/cuentas/route";
import * as previa from "@/app/api/publicaciones/vista-previa/route";
import * as publicar from "@/app/api/publicaciones/route";
import { nuevoId } from "@/lib/ulid";
import { olvidarTokens } from "@/lib/confirmacion";
import { reiniciarLimites } from "@/lib/limite";
import { guardarClave } from "@/lib/conexiones";
import { prepararPublicacion, publicar as publicarDirecto, huellasParecidas } from "@/lib/publicaciones";
import { recuperarTrasCierre } from "@/lib/cola";
import { fetchFalso } from "@/integraciones/comun/fetch-falso";
import type Database from "better-sqlite3";

let db: Database.Database;
let datos: string;
let cookie: string;
let ids: { marca_id: string; persona_id: string };
let cuenta: string;
let version: string;

const iso = (d: Date) => d.toISOString();
const hace = (min: number) => iso(new Date(Date.now() - min * 60_000));

function crearVersion(opciones: { limpio?: number; huella?: string; ruta?: string | null; descripcion?: string } = {}): string {
  const ahora = iso(new Date());
  const bruto = nuevoId();
  const clip = nuevoId();
  const v = nuevoId();
  db.prepare("INSERT INTO bruto (id, marca_id, persona_id, origen, creado_en, actualizado_en) VALUES (?, ?, ?, 'archivo', ?, ?)").run(bruto, ids.marca_id, ids.persona_id, ahora, ahora);
  db.prepare("INSERT INTO clip (id, marca_id, persona_id, bruto_id, inicio_s, fin_s, creado_en, actualizado_en) VALUES (?, ?, ?, ?, 0, 30, ?, ?)").run(clip, ids.marca_id, ids.persona_id, bruto, ahora, ahora);
  let ruta = opciones.ruta;
  if (ruta === undefined) {
    ruta = `versiones/${v}.mp4`;
    fs.mkdirSync(path.join(datos, "versiones"), { recursive: true });
    fs.writeFileSync(path.join(datos, ruta), "video de prueba");
  }
  db.prepare(
    "INSERT INTO version (id, marca_id, persona_id, clip_id, formato, descripcion, huella_dhash, ruta, limpio, creado_en, actualizado_en) VALUES (?, ?, ?, ?, 'vertical_completo', ?, ?, ?, ?, ?, ?)",
  ).run(v, ids.marca_id, ids.persona_id, clip, opciones.descripcion ?? "Gancho corto aquí #uno #dos", opciones.huella ?? `h-${v}`, ruta, opciones.limpio ?? 1, ahora, ahora);
  return v;
}

function publicacionPrevia(c: string, v: string, p: { creado_en: string; tipo?: string; estado?: string }) {
  db.prepare(
    "INSERT INTO publicacion (id, marca_id, persona_id, version_id, cuenta_social_id, tipo, estado, creado_en, actualizado_en) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
  ).run(nuevoId(), ids.marca_id, ids.persona_id, v, c, p.tipo ?? "trial", p.estado ?? "publicada", p.creado_en, p.creado_en);
}

beforeEach(async () => {
  ({ db, datos } = prepararApp());
  olvidarTokens();
  reiniciarLimites();
  cookie = cookieDe(await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: "ana@ejemplo.com", contrasena: "contrasena-larga" } })));
  ids = {
    marca_id: (db.prepare("SELECT id FROM marca").get() as { id: string }).id,
    persona_id: (db.prepare("SELECT id FROM persona").get() as { id: string }).id,
  };
  const r = await cuentas.POST(peticion("POST", "/api/cuentas", { cookie, cuerpo: { red: "instagram", usuario: "@Prueba_Maestria", zernio_cuenta_id: "66b2e19d8c3f5a7e9d0b1c2d" } }));
  expect(r.status).toBe(201);
  cuenta = (await r.json()).cuenta.id;
  version = crearVersion();
});

/** Una Preparada como si la clave estuviera (para ver el error de publicar sin ella). */
function prepararPublicacionSinClave() {
  const antes = process.env.MCLIPS_SIMULAR;
  process.env.MCLIPS_SIMULAR = "1";
  try {
    return prepararPublicacion(db, ids.marca_id, { version_id: version, cuenta_social_id: cuenta, tipo: "trial" });
  } finally {
    process.env.MCLIPS_SIMULAR = antes;
  }
}

const pedir = (v: string, extra: object = {}) => previa.POST(peticion("POST", "/api/publicaciones/vista-previa", { cookie, cuerpo: { version_id: v, cuenta_social_id: cuenta, tipo: "trial", ...extra } }));
const confirmar = (token: unknown) => publicar.POST(peticion("POST", "/api/publicaciones", { cookie, cuerpo: { confirmar: true, token_confirmacion: token } }));

describe("/api/cuentas", () => {
  it("crea la cuenta (usuario sin @ y en minúsculas), la lista y no admite repetidas ni otras redes", async () => {
    const l = await (await cuentas.GET(peticion("GET", "/api/cuentas", { cookie }))).json();
    expect(l.cuentas).toHaveLength(1);
    expect(l.cuentas[0]).toMatchObject({ red: "instagram", usuario: "prueba_maestria", estado: "activa" });
    const otra = await cuentas.POST(peticion("POST", "/api/cuentas", { cookie, cuerpo: { red: "instagram", usuario: "PRUEBA_maestria" } }));
    expect(otra.status).toBe(409);
    expect((await cuentas.POST(peticion("POST", "/api/cuentas", { cookie, cuerpo: { red: "tiktok", usuario: "x" } }))).status).toBe(400);
    expect((await cuentas.POST(peticion("POST", "/api/cuentas", { cookie, cuerpo: { red: "instagram", usuario: " " } }))).status).toBe(400);
  });
});

describe("POST /api/publicaciones/vista-previa", () => {
  it("devuelve qué pasará y un token, y NO publica ni crea nada", async () => {
    const r = await pedir(version);
    expect(r.status).toBe(200);
    const v = await r.json();
    expect(v.token_confirmacion).toMatch(/^conf_/);
    expect(v.que_pasara).toContain("@prueba_maestria");
    expect(v.que_pasara).toMatch(/Trial Reel/);
    expect(new Date(v.caduca_en).getTime()).toBeGreaterThan(Date.now());
    expect(v.avisos).toEqual([]);
    expect((db.prepare("SELECT COUNT(*) n FROM publicacion").get() as { n: number }).n).toBe(0);
  });

  it("sin texto y sin descripción: avisa (en los dos idiomas) pero deja confirmar (hallazgo 1 del ensayo)", async () => {
    const v = await (await pedir(crearVersion({ descripcion: "" }))).json();
    expect(v.token_confirmacion).toMatch(/^conf_/);
    expect(v.avisos).toEqual(["Esta versión no tiene descripción: se publicará sin texto. Escríbela en Editar («Escribir descripciones») o pon un texto arriba."]);
    expect(v.avisos_en).toEqual(["This version has no description: it will be published without text. Write it in Edit (“Write descriptions”) or enter a text above."]);
    // Con un texto escrito ya no hay nada que avisar.
    expect((await (await pedir(crearVersion({ descripcion: "" }), { texto: "Hola" })).json()).avisos).toEqual([]);
  });

  it("rechaza versión sin limpiar, sin archivo, inexistente, carrusel y cuenta sin Zernio", async () => {
    const sucio = crearVersion({ limpio: 0 });
    expect((await (await pedir(sucio)).json()).error.codigo).toBe("version_sin_limpiar");
    const sinArchivo = crearVersion({ ruta: "versiones/no-existe.mp4" });
    const rf = await pedir(sinArchivo);
    expect(rf.status).toBe(404); // regla 18: archivo_falta es 404
    expect((await rf.json()).error.codigo).toBe("archivo_falta");
    const sinCuenta = await previa.POST(peticion("POST", "/api/publicaciones/vista-previa", { cookie, cuerpo: { version_id: version, cuenta_social_id: "NOEXISTE" } }));
    expect(sinCuenta.status).toBe(404);
    expect((await sinCuenta.json()).error.codigo).toBe("no_encontrado");
    const sinRuta = crearVersion({ ruta: null });
    expect((await (await pedir(sinRuta)).json()).error.codigo).toBe("archivo_falta");
    const noExiste = await pedir("NOEXISTE");
    expect(noExiste.status).toBe(404);
    expect((await noExiste.json()).error.codigo).toBe("no_encontrado");
    const c = await previa.POST(peticion("POST", "/api/publicaciones/vista-previa", { cookie, cuerpo: { carrusel_id: "X", cuenta_social_id: cuenta } }));
    expect((await c.json()).error.codigo).toBe("no_encontrado"); // C7: ya se publican carruseles; ese no existe
    const sinZernio = (await (await cuentas.POST(peticion("POST", "/api/cuentas", { cookie, cuerpo: { red: "instagram", usuario: "otra" } }))).json()).cuenta.id;
    const z = await previa.POST(peticion("POST", "/api/publicaciones/vista-previa", { cookie, cuerpo: { version_id: version, cuenta_social_id: sinZernio } }));
    expect((await z.json()).error.codigo).toBe("cuenta_sin_zernio");
  });

  it("H27: sin la clave de Zernio la vista previa ya lo dice (mismo código y mensaje que al confirmar) y no da token", async () => {
    const antes = process.env.MCLIPS_SIMULAR;
    process.env.MCLIPS_SIMULAR = "0";
    try {
      const r = await pedir(version);
      expect(r.status).toBe(400);
      const { error } = await r.json();
      const alConfirmar = await publicarDirecto(db, ids, prepararPublicacionSinClave(), { simular: false }).catch((x) => x);
      expect(error).toMatchObject({ codigo: "sin_clave", mensaje: alConfirmar.message, mensaje_en: alConfirmar.mensaje_en });
      guardarClave(db, ids, "zernio", "zk_clave_de_prueba_0000");
      expect((await pedir(version)).status).toBe(200);
    } finally {
      process.env.MCLIPS_SIMULAR = antes;
    }
  });

  it("no deja salir de datos/: una ruta con .. o absoluta fuera de datos se rechaza", async () => {
    for (const ruta of ["../../etc/hosts", "/etc/hosts"]) {
      const v = crearVersion({ ruta });
      expect((await (await pedir(v)).json()).error.codigo, ruta).toBe("archivo_falta");
    }
  });

  it("exige datos válidos: tipo, programada_para y cuenta", async () => {
    expect((await pedir(version, { tipo: "otro" })).status).toBe(400);
    expect((await pedir(version, { programada_para: "no es fecha" })).status).toBe(400);
    expect((await pedir(version, { programada_para: hace(5) })).status).toBe(400);
    expect((await pedir(version, { cuenta_social_id: "NOEXISTE" })).status).toBe(404);
    expect((await previa.POST(peticion("POST", "/api/publicaciones/vista-previa", { cookie, cuerpo: {} }))).status).toBe(400);
  });
});

describe("reglas FR-031", () => {
  it("4 días: el mismo vídeo (versión o huella) no se repite en la misma cuenta", async () => {
    publicacionPrevia(cuenta, version, { creado_en: hace(60 * 24 * 3) });
    const r = await pedir(version);
    expect(r.status).toBe(409);
    expect((await r.json()).error.codigo).toBe("regla_4_dias");
    const gemela = crearVersion({ huella: (db.prepare("SELECT huella_dhash h FROM version WHERE id = ?").get(version) as { h: string }).h });
    expect((await (await pedir(gemela)).json()).error.codigo).toBe("regla_4_dias");
    // a los 5 días ya se puede
    db.prepare("UPDATE publicacion SET creado_en = ?").run(hace(60 * 24 * 5));
    expect((await pedir(version)).status).toBe(200);
  });

  it("una publicación fallida no cuenta para las reglas", async () => {
    publicacionPrevia(cuenta, version, { creado_en: hace(5), estado: "fallida" });
    expect((await pedir(version)).status).toBe(200);
  });

  it("máximo 10 Trial Reels en 24 h por cuenta", async () => {
    for (let i = 0; i < 10; i++) publicacionPrevia(cuenta, crearVersion(), { creado_en: hace(60 + i * 60) });
    const r = await pedir(crearVersion());
    expect(r.status).toBe(409);
    expect((await r.json()).error.codigo).toBe("regla_10_al_dia");
    // cuando la más reciente sale de la ventana de 24 h ya cabe uno más
    db.prepare("UPDATE publicacion SET creado_en = datetime(creado_en, '-1 day')").run();
    expect((await pedir(crearVersion())).status).toBe(200);
  });

  it("30 minutos entre subidas: bloquea por debajo de 30 y avisa entre 30 y 45", async () => {
    publicacionPrevia(cuenta, crearVersion(), { creado_en: hace(10) });
    const r = await pedir(crearVersion());
    expect(r.status).toBe(409);
    expect((await r.json()).error.codigo).toBe("regla_30_minutos");
    db.prepare("UPDATE publicacion SET creado_en = ?").run(hace(35));
    const v = await (await pedir(crearVersion())).json();
    expect(v.token_confirmacion).toBeTruthy();
    expect(v.avisos.join(" ")).toMatch(/30 a 45 minutos/);
    db.prepare("UPDATE publicacion SET creado_en = ?").run(hace(50));
    expect((await (await pedir(crearVersion())).json()).avisos).toEqual([]);
  });

  it("otra cuenta no cuenta", async () => {
    const otra = (await (await cuentas.POST(peticion("POST", "/api/cuentas", { cookie, cuerpo: { red: "instagram", usuario: "segunda", zernio_cuenta_id: "ZZ" } }))).json()).cuenta.id;
    publicacionPrevia(otra, version, { creado_en: hace(2) });
    expect((await pedir(version)).status).toBe(200);
  });
});

describe("POST /api/publicaciones (confirmar)", () => {
  it("sin token, con token falso o sin confirmar:true no publica nada", async () => {
    for (const cuerpo of [{}, { confirmar: true }, { confirmar: true, token_confirmacion: "conf_falso" }, { confirmar: false, token_confirmacion: "x" }, { token_confirmacion: "x" }]) {
      const r = await publicar.POST(peticion("POST", "/api/publicaciones", { cookie, cuerpo }));
      expect(r.status, JSON.stringify(cuerpo)).toBe(400);
    }
    expect((db.prepare("SELECT COUNT(*) n FROM publicacion").get() as { n: number }).n).toBe(0);
  });

  it("con el token publica por Zernio (simulado), guarda la publicación y gasta el token", async () => {
    const { token_confirmacion: token } = await (await pedir(version)).json();
    const r = await confirmar(token);
    expect(r.status).toBe(201);
    const p = (await r.json()).publicacion;
    expect(p).toMatchObject({ estado: "publicada", tipo: "trial", version_id: version, cuenta_social_id: cuenta });
    expect(p.zernio_post_id).toBeTruthy();
    const fila = db.prepare("SELECT estado, zernio_post_id, publicada_en FROM publicacion").get() as { estado: string; zernio_post_id: string; publicada_en: string };
    expect(fila.estado).toBe("publicada");
    expect(fila.publicada_en).toMatch(/Z$/);
    expect((await confirmar(token)).status).toBe(400); // un solo uso: no se publica dos veces
    expect((db.prepare("SELECT COUNT(*) n FROM publicacion").get() as { n: number }).n).toBe(1);
  });

  it("vuelve a comprobar las reglas al confirmar (otra publicación entró entre la vista previa y la confirmación)", async () => {
    const { token_confirmacion: token } = await (await pedir(version)).json();
    publicacionPrevia(cuenta, crearVersion(), { creado_en: hace(1) });
    const r = await confirmar(token);
    expect(r.status).toBe(409);
    expect((await r.json()).error.codigo).toBe("regla_30_minutos");
    expect((db.prepare("SELECT COUNT(*) n FROM publicacion WHERE version_id = ?").get(version) as { n: number }).n).toBe(0);
  });

  it("FALLO-NOCHE (simulación): programada para mañana queda pendiente con su fecha, no publicada ahora", async () => {
    const manana = new Date(Date.now() + 24 * 3600_000).toISOString();
    const { token_confirmacion: token } = await (await pedir(version, { programada_para: manana })).json();
    const j = await (await confirmar(token)).json();
    expect(j.publicacion).toMatchObject({ estado: "pendiente", publicada_en: manana });
    expect(db.prepare("SELECT estado, publicada_en FROM publicacion").get()).toMatchObject({ estado: "pendiente", publicada_en: manana });
  });

  it("el rastro queda en actividad y nunca lleva el token", async () => {
    const { token_confirmacion: token } = await (await pedir(version)).json();
    await confirmar(token);
    const filas = JSON.stringify(db.prepare("SELECT * FROM actividad").all());
    expect(filas).toContain("publicacion.publicar");
    expect(filas).not.toContain(token);
  });
});

describe("publicar sin simulación (Zernio falso, sin salir a internet)", () => {
  const CLAVE = "zk_clave_secreta_de_prueba_1234";
  const grabada = (status: number, cuerpo: unknown) => ({ _origen: "prueba", status, cuerpo });

  function zernioFalso(crearPost: { status: number; cuerpo: unknown }) {
    return fetchFalso((metodo, url) => {
      if (url.pathname === "/api/v1/media/presign") return grabada(200, { uploadUrl: "https://almacen.invalid/sube?f=1", publicUrl: "https://media.zernio.com/temp/v.mp4", expiresIn: 3600 });
      if (metodo === "PUT") return grabada(200, null);
      if (url.pathname === "/api/v1/posts" && metodo === "POST") return grabada(crearPost.status, crearPost.cuerpo);
      return grabada(404, { error: "no previsto" });
    });
  }
  const preparar = () => prepararPublicacion(db, ids.marca_id, { version_id: version, cuenta_social_id: cuenta, tipo: "trial" });

  it("sin clave de Zernio no intenta nada y no deja publicación", async () => {
    const f = zernioFalso({ status: 201, cuerpo: {} });
    const e = await publicarDirecto(db, ids, preparar(), { fetch: f.fetch, simular: false }).catch((x) => x);
    expect(e.codigo).toBe("sin_clave");
    expect(f.llamadas).toHaveLength(0);
    expect((db.prepare("SELECT COUNT(*) n FROM publicacion").get() as { n: number }).n).toBe(0);
  });

  it("con clave: sube el vídeo, manda el Trial Reel con idempotencia y la clave solo va en la cabecera", async () => {
    guardarClave(db, ids, "zernio", CLAVE);
    const f = zernioFalso({ status: 201, cuerpo: { post: { _id: "P1", status: "published", platforms: [{ platform: "instagram", accountId: "66b2e19d8c3f5a7e9d0b1c2d", status: "published", platformPostUrl: "https://www.instagram.com/reel/X/" }] } } });
    const r = await publicarDirecto(db, ids, preparar(), { fetch: f.fetch, simular: false });
    expect(r).toMatchObject({ estado: "publicada", zernio_post_id: "P1", url: "https://www.instagram.com/reel/X/" });
    const post = f.llamadas.find((l) => l.metodo === "POST" && l.url.pathname.endsWith("/v1/posts"))!;
    expect(post.cabeceras.authorization).toBe(`Bearer ${CLAVE}`);
    expect(post.cabeceras["idempotency-key"]).toBe(r.id);
    expect((post.cuerpo as any).platforms[0].platformSpecificData.trialParams.graduationStrategy).toBe("MANUAL");
    expect((post.cuerpo as any).platforms[0].accountId).toBe("66b2e19d8c3f5a7e9d0b1c2d");
    const subida = f.llamadas.find((l) => l.metodo === "PUT")!;
    expect(subida.cabeceras.authorization).toBeUndefined(); // al almacén firmado nunca se le manda la clave
    expect(JSON.stringify(db.prepare("SELECT * FROM actividad").all()) + JSON.stringify(db.prepare("SELECT * FROM error_app").all())).not.toContain(CLAVE);
  });

  it("si Zernio rechaza (4xx) o dice que falló, la publicación queda fallida con su error en Logs y no se reintenta sola", async () => {
    guardarClave(db, ids, "zernio", CLAVE);
    const f = zernioFalso({ status: 400, cuerpo: { error: `petición mala con ${CLAVE}` } });
    const e = await publicarDirecto(db, ids, preparar(), { fetch: f.fetch, simular: false }).catch((x) => x);
    expect(e.codigo).toBe("publicacion_fallida");
    expect(e.message).toMatch(/no se reintenta sola/);
    expect(f.llamadas.filter((l) => l.url.pathname.endsWith("/v1/posts"))).toHaveLength(1);
    const fila = db.prepare("SELECT estado, error_id, zernio_post_id FROM publicacion").get() as { estado: string; error_id: string; zernio_post_id: string | null };
    expect(fila).toMatchObject({ estado: "fallida", zernio_post_id: null });
    expect(fila.error_id).toBeTruthy();
    expect(JSON.stringify(db.prepare("SELECT * FROM error_app").all())).not.toContain(CLAVE);
    // y una fallida no bloquea otra vez el mismo vídeo
    expect(() => preparar()).not.toThrow();
  });

  it("si se envió y no sabemos si llegó (500 de Zernio), queda DUDOSA: sigue pendiente, cuenta para las reglas y no se duplica", async () => {
    guardarClave(db, ids, "zernio", CLAVE);
    const f = zernioFalso({ status: 500, cuerpo: { error: "fallo interno" } });
    const e = await publicarDirecto(db, ids, preparar(), { fetch: f.fetch, simular: false }).catch((x) => x);
    expect(e.codigo).toBe("publicacion_incierta");
    expect(e.message).toMatch(/no sé si Zernio/i);
    const fila = db.prepare("SELECT estado, error_id, zernio_post_id FROM publicacion").get() as { estado: string; error_id: string | null; zernio_post_id: string | null };
    expect(fila).toMatchObject({ estado: "pendiente", zernio_post_id: null });
    expect(fila.error_id).toBeTruthy();
    // Ese vídeo no se puede volver a publicar «como nuevo»: la regla de 4 días lo frena
    expect(() => preparar()).toThrowError(expect.objectContaining({ codigo: "regla_4_dias" }));
  });

  it("un fallo antes de enviar (la subida del vídeo) queda fallida, no dudosa", async () => {
    guardarClave(db, ids, "zernio", CLAVE);
    const f = fetchFalso((metodo, url) => (url.pathname.endsWith("/media/presign") ? grabada(500, { error: "x" }) : grabada(200, null)));
    const e = await publicarDirecto(db, ids, preparar(), { fetch: f.fetch, simular: false }).catch((x) => x);
    expect(e.codigo).toBe("publicacion_fallida");
    expect(f.llamadas.some((l) => l.url.pathname.endsWith("/v1/posts"))).toBe(false);
  });

  describe("reintento manual (FR-028b)", () => {
    const POST_EXISTENTE = { _id: "PX", content: "Gancho corto aquí #uno #dos", status: "published", createdAt: new Date().toISOString(), platforms: [{ platform: "instagram", accountId: "66b2e19d8c3f5a7e9d0b1c2d", status: "published", platformPostUrl: "https://www.instagram.com/reel/YY/" }] };

    async function dudosa(): Promise<string> {
      guardarClave(db, ids, "zernio", CLAVE);
      const f = zernioFalso({ status: 500, cuerpo: {} });
      await publicarDirecto(db, ids, preparar(), { fetch: f.fetch, simular: false }).catch(() => null);
      return (db.prepare("SELECT id FROM publicacion WHERE estado = 'pendiente' AND zernio_post_id IS NULL").get() as { id: string }).id;
    }
    function zernioConLista(lista: { status: number; cuerpo: unknown }, crear: { status: number; cuerpo: unknown }) {
      return fetchFalso((metodo, url) => {
        if (url.pathname.endsWith("/media/presign")) return grabada(200, { uploadUrl: "https://almacen.invalid/s", publicUrl: "https://media.zernio.com/v.mp4", expiresIn: 3600 });
        if (metodo === "PUT") return grabada(200, null);
        if (url.pathname.endsWith("/v1/posts") && metodo === "GET") return grabada(lista.status, lista.cuerpo);
        if (url.pathname.endsWith("/v1/posts") && metodo === "POST") return grabada(crear.status, crear.cuerpo);
        return grabada(404, {});
      });
    }
    const preparaReintento = (id: string) => prepararPublicacion(db, ids.marca_id, { reintentar_id: id });

    it("si Zernio ya la tiene, la marca como publicada y NO la reenvía", async () => {
      const id = await dudosa();
      const f = zernioConLista({ status: 200, cuerpo: { posts: [POST_EXISTENTE], pagination: { page: 1, pages: 1 } } }, { status: 201, cuerpo: {} });
      const r = await publicarDirecto(db, ids, preparaReintento(id), { fetch: f.fetch, simular: false });
      expect(r).toMatchObject({ id, estado: "publicada", zernio_post_id: "PX" });
      expect(f.llamadas.some((l) => l.metodo === "POST" && l.url.pathname.endsWith("/v1/posts"))).toBe(false);
      expect(db.prepare("SELECT estado, error_id FROM publicacion WHERE id = ?").get(id)).toMatchObject({ estado: "publicada", error_id: null });
    });

    it("si no está, la envía con LA MISMA clave de idempotencia (no crea otra fila)", async () => {
      const id = await dudosa();
      const f = zernioConLista({ status: 200, cuerpo: { posts: [], pagination: { page: 1, pages: 1 } } }, { status: 201, cuerpo: { post: { _id: "P9", status: "published", platforms: [{ platform: "instagram", status: "published" }] } } });
      const r = await publicarDirecto(db, ids, preparaReintento(id), { fetch: f.fetch, simular: false });
      expect(r).toMatchObject({ id, estado: "publicada", zernio_post_id: "P9" });
      expect(f.llamadas.find((l) => l.metodo === "POST" && l.url.pathname.endsWith("/v1/posts"))!.cabeceras["idempotency-key"]).toBe(id);
      expect((db.prepare("SELECT COUNT(*) n FROM publicacion").get() as { n: number }).n).toBe(1);
    });

    it("H2 (FR-028b): un post con el mismo texto creado ANTES de la publicación es ajeno: no la marca publicada y la reenvía", async () => {
      const id = await dudosa();
      db.prepare("UPDATE publicacion SET creado_en = ? WHERE id = ?").run(hace(60), id);
      const ajeno = { ...POST_EXISTENTE, _id: "AJENO", createdAt: hace(60 * 24 * 3) };
      const f = zernioConLista({ status: 200, cuerpo: { posts: [ajeno], pagination: { page: 1, pages: 1 } } }, { status: 201, cuerpo: { post: { _id: "P9", status: "published", platforms: [{ platform: "instagram", status: "published" }] } } });
      const r = await publicarDirecto(db, ids, preparaReintento(id), { fetch: f.fetch, simular: false });
      expect(r).toMatchObject({ id, estado: "publicada", zernio_post_id: "P9" });
      expect(f.llamadas.some((l) => l.metodo === "POST" && l.url.pathname.endsWith("/v1/posts"))).toBe(true);
    });

    it("H2 cerrado: un candidato de la cuenta con el mismo texto pero SIN fecha legible → no_se_pudo_comprobar y NO reenvía", async () => {
      const id = await dudosa();
      const { createdAt: _sinFecha, ...sinFecha } = POST_EXISTENTE;
      void _sinFecha;
      const f = zernioConLista({ status: 200, cuerpo: { posts: [sinFecha], pagination: { page: 1, pages: 1 } } }, { status: 201, cuerpo: { post: { _id: "P9", status: "published", platforms: [] } } });
      const e = await publicarDirecto(db, ids, preparaReintento(id), { fetch: f.fetch, simular: false }).catch((x) => x);
      expect(e.codigo).toBe("no_se_pudo_comprobar");
      expect(e.mensaje_en).toBeTruthy();
      expect(f.llamadas.some((l) => l.metodo === "POST" && l.url.pathname.endsWith("/v1/posts"))).toBe(false);
      expect(db.prepare("SELECT estado, zernio_post_id FROM publicacion WHERE id = ?").get(id)).toMatchObject({ estado: "pendiente", zernio_post_id: null });
    });

    it("si no se puede comprobar en Zernio, NO reenvía y deja todo como estaba", async () => {
      const id = await dudosa();
      const f = zernioConLista({ status: 500, cuerpo: {} }, { status: 201, cuerpo: {} });
      const e = await publicarDirecto(db, ids, preparaReintento(id), { fetch: f.fetch, simular: false }).catch((x) => x);
      expect(e.codigo).toBe("no_se_pudo_comprobar");
      expect(f.llamadas.some((l) => l.metodo === "POST" && l.url.pathname.endsWith("/v1/posts"))).toBe(false);
      expect(db.prepare("SELECT estado, zernio_post_id FROM publicacion WHERE id = ?").get(id)).toMatchObject({ estado: "pendiente", zernio_post_id: null });
    });

    it("solo se reintentan las fallidas o dudosas, y por la vista previa con token", async () => {
      const ok = publicacionPrevia(cuenta, crearVersion(), { creado_en: hace(60 * 24 * 10) });
      const publicada = (db.prepare("SELECT id FROM publicacion").get() as { id: string }).id;
      expect(() => preparaReintento(publicada)).toThrowError(expect.objectContaining({ codigo: "no_reintentable" }));
      expect(() => preparaReintento("NOEXISTE")).toThrowError(expect.objectContaining({ codigo: "no_encontrado", estado: 404 }));
      const id = await dudosa();
      const r = await previa.POST(peticion("POST", "/api/publicaciones/vista-previa", { cookie, cuerpo: { reintentar_id: id } }));
      expect(r.status, JSON.stringify(await r.clone().json())).toBe(200);
      expect((await r.json()).que_pasara).toMatch(/Reintento: antes de enviar comprobaré/);
      void ok;
    });

    it("A2: un reintento y una subida nueva a la vez en la misma cuenta no se saltan la regla de 30 minutos", async () => {
      // El reintento espera a Zernio (buscar duplicado) antes de volver a «pendiente»; mientras, entra otra subida a la
      // misma cuenta. Las reglas se miraron antes de esa espera: hay que volver a mirarlas antes de escribir y enviar.
      guardarClave(db, ids, "zernio", CLAVE);
      const fallida = nuevoId();
      db.prepare("INSERT INTO publicacion (id, marca_id, persona_id, version_id, cuenta_social_id, tipo, estado, creado_en, actualizado_en) VALUES (?, ?, ?, ?, ?, 'trial', 'fallida', ?, ?)").run(fallida, ids.marca_id, ids.persona_id, version, cuenta, hace(60), hace(60));
      const creado = { status: 201, cuerpo: { post: { _id: "P9", status: "published", platforms: [{ platform: "instagram", status: "published" }] } } };
      const f = zernioConLista({ status: 200, cuerpo: { posts: [], pagination: { page: 1, pages: 1 } } }, creado);
      const reintento = publicarDirecto(db, ids, preparaReintento(fallida), { fetch: f.fetch, simular: false }).catch((x) => x);
      const otra = crearVersion();
      const nueva = publicarDirecto(db, ids, prepararPublicacion(db, ids.marca_id, { version_id: otra, cuenta_social_id: cuenta, tipo: "trial" }), { fetch: f.fetch, simular: false }).catch((x) => x);
      const [r1, r2] = await Promise.all([reintento, nueva]);
      const enviadas = f.llamadas.filter((l) => l.metodo === "POST" && l.url.pathname.endsWith("/v1/posts"));
      expect(enviadas, JSON.stringify([r1, r2])).toHaveLength(1);
      expect([r1.codigo, r2.codigo]).toContain("regla_30_minutos");
      expect(db.prepare("SELECT estado FROM publicacion WHERE id = ?").get(fallida)).toMatchObject({ estado: "fallida" });
    });

    it("GET /api/publicaciones marca cuáles se pueden reintentar", async () => {
      const id = await dudosa();
      const l = (await (await publicar.GET(peticion("GET", "/api/publicaciones", { cookie }))).json()).publicaciones;
      expect(l).toHaveLength(1);
      expect(l[0]).toMatchObject({ id, estado: "pendiente", reintentable: true });
      expect(l[0].error).toBeTruthy();
    });
  });

  describe("regla 37 (N6): un 409 de duplicado de Zernio", () => {
    const TEXTO = "Gancho corto aquí #uno #dos"; // la descripción de la versión: es el texto que se manda
    function zernio409(lista: { status: number; cuerpo: unknown }) {
      return fetchFalso((metodo, url) => {
        if (url.pathname.endsWith("/media/presign")) return grabada(200, { uploadUrl: "https://almacen.invalid/s", publicUrl: "https://media.zernio.com/v.mp4", expiresIn: 3600 });
        if (metodo === "PUT") return grabada(200, null);
        if (url.pathname.endsWith("/v1/posts") && metodo === "POST") return grabada(409, { error: "duplicate" });
        if (url.pathname.endsWith("/v1/posts") && metodo === "GET") return grabada(lista.status, lista.cuerpo);
        return grabada(404, {});
      });
    }

    it("busca el post con buscarDuplicado y, si lo encuentra, queda publicada con su zernio_post_id (sin duplicar)", async () => {
      guardarClave(db, ids, "zernio", CLAVE);
      const post = { _id: "PDUP", content: TEXTO, status: "published", createdAt: new Date().toISOString(), platforms: [{ platform: "instagram", accountId: "66b2e19d8c3f5a7e9d0b1c2d", status: "published", platformPostUrl: "https://www.instagram.com/reel/DUP/" }] };
      const f = zernio409({ status: 200, cuerpo: { posts: [post], pagination: { page: 1, pages: 1 } } });
      const r = await publicarDirecto(db, ids, preparar(), { fetch: f.fetch, simular: false });
      expect(r).toMatchObject({ estado: "publicada", zernio_post_id: "PDUP", url: "https://www.instagram.com/reel/DUP/", avisos: [], avisos_en: [] });
      expect(f.llamadas.filter((l) => l.metodo === "POST" && l.url.pathname.endsWith("/v1/posts"))).toHaveLength(1);
      expect(db.prepare("SELECT estado, zernio_post_id, error_id FROM publicacion").get()).toMatchObject({ estado: "publicada", zernio_post_id: "PDUP", error_id: null });
      expect((db.prepare("SELECT COUNT(*) n FROM publicacion").get() as { n: number }).n).toBe(1);
    });

    it("si no lo encuentra, queda pendiente SIN id (nunca publicada con zernio_post_id NULL), lo dice en avisos y no la reenvía al abrir la app", async () => {
      guardarClave(db, ids, "zernio", CLAVE);
      const f = zernio409({ status: 200, cuerpo: { posts: [], pagination: { page: 1, pages: 1 } } });
      const r = await publicarDirecto(db, ids, preparar(), { fetch: f.fetch, simular: false });
      expect(r).toMatchObject({ estado: "pendiente", zernio_post_id: null });
      expect(r.avisos.join(" ")).toMatch(/409|ya tenía/);
      expect(r.avisos_en.join(" ")).toMatch(/already/);
      expect(r.avisos_en).toHaveLength(r.avisos.length);
      const fila = db.prepare("SELECT estado, zernio_post_id, error_id FROM publicacion").get() as { estado: string; zernio_post_id: string | null; error_id: string | null };
      expect(fila).toMatchObject({ estado: "pendiente", zernio_post_id: null });
      expect(db.prepare("SELECT COUNT(*) n FROM publicacion WHERE estado = 'publicada' AND zernio_post_id IS NULL").get()).toMatchObject({ n: 0 });
      // Lleva su error anotado: queda dudosa (reintentable a mano, comprobando antes en Zernio) y lib/cola.ts no la toma por interrumpida.
      expect(fila.error_id).toBeTruthy();
      const antes = fila.error_id;
      recuperarTrasCierre(db);
      expect((db.prepare("SELECT error_id FROM publicacion").get() as { error_id: string }).error_id).toBe(antes);
      const l = (await (await publicar.GET(peticion("GET", "/api/publicaciones", { cookie }))).json()).publicaciones;
      expect(l[0]).toMatchObject({ estado: "pendiente", reintentable: true });
    });

    it("H2 (FR-028b): con texto vacío, un post vacío de hace días en la cuenta es ajeno: queda pendiente SIN id, no publicada con ese id", async () => {
      guardarClave(db, ids, "zernio", CLAVE);
      const vacia = crearVersion({ descripcion: "" });
      const ajeno = { _id: "AJENO", content: "", status: "published", createdAt: hace(60 * 24 * 2), platforms: [{ platform: "instagram", accountId: "66b2e19d8c3f5a7e9d0b1c2d", status: "published" }] };
      const f = zernio409({ status: 200, cuerpo: { posts: [ajeno], pagination: { page: 1, pages: 1 } } });
      const r = await publicarDirecto(db, ids, prepararPublicacion(db, ids.marca_id, { version_id: vacia, cuenta_social_id: cuenta, tipo: "trial" }), { fetch: f.fetch, simular: false });
      expect(r).toMatchObject({ estado: "pendiente", zernio_post_id: null });
      expect(db.prepare("SELECT COUNT(*) n FROM publicacion WHERE zernio_post_id = 'AJENO'").get()).toMatchObject({ n: 0 });
    });

    it("H2 cerrado: 409 y un candidato sin fecha legible → queda pendiente y dudosa, sin id", async () => {
      guardarClave(db, ids, "zernio", CLAVE);
      const sinFecha = { _id: "SINFECHA", content: TEXTO, status: "published", platforms: [{ platform: "instagram", accountId: "66b2e19d8c3f5a7e9d0b1c2d", status: "published" }] };
      const r = await publicarDirecto(db, ids, preparar(), { fetch: zernio409({ status: 200, cuerpo: { posts: [sinFecha], pagination: { page: 1, pages: 1 } } }).fetch, simular: false });
      expect(r).toMatchObject({ estado: "pendiente", zernio_post_id: null });
      expect((db.prepare("SELECT error_id FROM publicacion").get() as { error_id: string | null }).error_id).toBeTruthy();
    });

    it("si no se puede listar en Zernio, también queda pendiente sin id con aviso (no fallida, no publicada)", async () => {
      guardarClave(db, ids, "zernio", CLAVE);
      const f = zernio409({ status: 500, cuerpo: {} });
      const r = await publicarDirecto(db, ids, preparar(), { fetch: f.fetch, simular: false });
      expect(r).toMatchObject({ estado: "pendiente", zernio_post_id: null });
      expect(r.avisos.length).toBeGreaterThan(0);
      expect(db.prepare("SELECT estado, zernio_post_id FROM publicacion").get()).toMatchObject({ estado: "pendiente", zernio_post_id: null });
    });

    it("POST /api/publicaciones devuelve los avisos al lado de la publicación", async () => {
      // En simulación Zernio responde 201: avisos vacíos, pero la respuesta los lleva.
      const { token_confirmacion: token } = await (await pedir(version)).json();
      const j = await (await confirmar(token)).json();
      expect(j.avisos).toEqual([]);
      expect(j.avisos_en).toEqual([]);
      expect(j.publicacion.avisos).toBeUndefined();
    });
  });

  it("programada: queda pendiente con la fecha y cuenta para las reglas", async () => {
    guardarClave(db, ids, "zernio", CLAVE);
    const futura = iso(new Date(Date.now() + 3 * 3600_000));
    const f = zernioFalso({ status: 201, cuerpo: { post: { _id: "P2", status: "scheduled", platforms: [{ platform: "instagram", status: "pending" }] } } });
    const r = await publicarDirecto(db, ids, prepararPublicacion(db, ids.marca_id, { version_id: version, cuenta_social_id: cuenta, programada_para: futura }), { fetch: f.fetch, simular: false });
    expect(r.estado).toBe("pendiente");
    expect(r.publicada_en).toBe(futura);
    expect(((f.llamadas.find((l) => l.url.pathname.endsWith("/v1/posts"))!.cuerpo) as any).scheduledFor).toBe(futura);
    // otra versión a los 10 minutos de esa hora programada choca con la regla de 30 minutos
    const e = await Promise.resolve().then(() => prepararPublicacion(db, ids.marca_id, { version_id: crearVersion(), cuenta_social_id: cuenta, programada_para: iso(new Date(Date.now() + 3 * 3600_000 + 10 * 60_000)) })).catch((x) => x);
    expect(e.codigo).toBe("regla_30_minutos");
  });

  describe("H9 (regla 41, FR-009): todos los errores de Publicar traen mensaje_en", () => {
    const INGLES = (e: { mensaje_en?: unknown }) => {
      expect(typeof e.mensaje_en, JSON.stringify(e)).toBe("string");
      expect(e.mensaje_en as string).not.toMatch(/[áéíóúñ¿¡«»]/i);
      expect((e.mensaje_en as string).length).toBeGreaterThan(10);
    };
    const falla = (f: () => unknown) => {
      try {
        f();
      } catch (e) {
        return e as { codigo: string; mensaje_en?: string };
      }
      throw new Error("no falló");
    };

    it("los de la validación: no existe, cuenta inactiva o sin Zernio, sin limpiar, sin archivo, carrusel, no reintentable", () => {
      const casos: [string, () => unknown][] = [
        ["no_encontrado", () => prepararPublicacion(db, ids.marca_id, { reintentar_id: "NOEXISTE" })],
        ["no_encontrado", () => prepararPublicacion(db, ids.marca_id, { version_id: version, cuenta_social_id: "NOEXISTE" })],
        ["no_encontrado", () => prepararPublicacion(db, ids.marca_id, { version_id: "NOEXISTE", cuenta_social_id: cuenta })],
        ["version_sin_limpiar", () => prepararPublicacion(db, ids.marca_id, { version_id: crearVersion({ limpio: 0 }), cuenta_social_id: cuenta })],
        ["archivo_falta", () => prepararPublicacion(db, ids.marca_id, { version_id: crearVersion({ ruta: "versiones/no.mp4" }), cuenta_social_id: cuenta })],
        ["no_encontrado", () => prepararPublicacion(db, ids.marca_id, { carrusel_id: "X", cuenta_social_id: cuenta })],
      ];
      for (const [codigo, f] of casos) {
        const e = falla(f);
        expect(e.codigo).toBe(codigo);
        INGLES(e);
      }
      const publicada = nuevoId();
      db.prepare("INSERT INTO publicacion (id, marca_id, persona_id, version_id, cuenta_social_id, tipo, estado, creado_en, actualizado_en) VALUES (?, ?, ?, ?, ?, 'trial', 'publicada', ?, ?)").run(publicada, ids.marca_id, ids.persona_id, version, cuenta, hace(60 * 24 * 10), hace(60 * 24 * 10));
      const nr = falla(() => prepararPublicacion(db, ids.marca_id, { reintentar_id: publicada }));
      expect(nr.codigo).toBe("no_reintentable");
      INGLES(nr);
      db.prepare("UPDATE cuenta_social SET estado = 'pausada' WHERE id = ?").run(cuenta);
      const inactiva = falla(() => prepararPublicacion(db, ids.marca_id, { version_id: version, cuenta_social_id: cuenta }));
      expect(inactiva.codigo).toBe("cuenta_inactiva");
      expect(inactiva.mensaje_en).toContain("@prueba_maestria");
      INGLES(inactiva);
      const sinZ = falla(() => {
        db.prepare("UPDATE cuenta_social SET estado = 'activa', zernio_cuenta_id = NULL WHERE id = ?").run(cuenta);
        return prepararPublicacion(db, ids.marca_id, { version_id: version, cuenta_social_id: cuenta });
      });
      expect(sinZ.codigo).toBe("cuenta_sin_zernio");
      INGLES(sinZ);
    });

    it("los del envío: sin clave, publicación fallida, incierta y no se pudo comprobar", async () => {
      const sinClave = await publicarDirecto(db, ids, preparar(), { fetch: zernioFalso({ status: 201, cuerpo: {} }).fetch, simular: false }).catch((x) => x);
      expect(sinClave.codigo).toBe("sin_clave");
      INGLES(sinClave);
      guardarClave(db, ids, "zernio", CLAVE);
      const fallida = await publicarDirecto(db, ids, preparar(), { fetch: zernioFalso({ status: 400, cuerpo: {} }).fetch, simular: false }).catch((x) => x);
      expect(fallida.codigo).toBe("publicacion_fallida");
      INGLES(fallida);
      const incierta = await publicarDirecto(db, ids, preparar(), { fetch: zernioFalso({ status: 500, cuerpo: {} }).fetch, simular: false }).catch((x) => x);
      expect(incierta.codigo).toBe("publicacion_incierta");
      INGLES(incierta);
      const dudosa = (db.prepare("SELECT id FROM publicacion WHERE estado = 'pendiente'").get() as { id: string }).id;
      const listaRota = fetchFalso(() => ({ _origen: "prueba", status: 500, cuerpo: {} }));
      const nsc = await publicarDirecto(db, ids, prepararPublicacion(db, ids.marca_id, { reintentar_id: dudosa }), { fetch: listaRota.fetch, simular: false }).catch((x) => x);
      expect(nsc.codigo).toBe("no_se_pudo_comprobar");
      INGLES(nsc);
    });

    it("en_envio: el mismo reintento dos veces a la vez", async () => {
      guardarClave(db, ids, "zernio", CLAVE);
      const fallida = nuevoId();
      db.prepare("INSERT INTO publicacion (id, marca_id, persona_id, version_id, cuenta_social_id, tipo, estado, creado_en, actualizado_en) VALUES (?, ?, ?, ?, ?, 'trial', 'fallida', ?, ?)").run(fallida, ids.marca_id, ids.persona_id, version, cuenta, hace(60), hace(60));
      const f = fetchFalso(() => ({ _origen: "prueba", status: 200, cuerpo: { posts: [], pagination: { page: 1, pages: 1 } } }));
      const p1 = prepararPublicacion(db, ids.marca_id, { reintentar_id: fallida });
      const p2 = prepararPublicacion(db, ids.marca_id, { reintentar_id: fallida });
      const primero = publicarDirecto(db, ids, p1, { fetch: f.fetch, simular: false }).catch((x) => x);
      const segundo = await publicarDirecto(db, ids, p2, { fetch: f.fetch, simular: false }).catch((x) => x);
      expect(segundo.codigo).toBe("en_envio");
      INGLES(segundo);
      // y mientras se envía, la vista previa del mismo reintento también lo dice en inglés
      const previo = falla(() => prepararPublicacion(db, ids.marca_id, { reintentar_id: fallida }));
      expect(previo.codigo).toBe("en_envio");
      INGLES(previo);
      await primero;
    });
  });
});

describe("huellas y cierres inesperados", () => {
  const h = (a: string, b: string) => JSON.stringify([a, b]);
  it("huellasParecidas usa el umbral de 8 bits y descarta fotogramas lisos e ilegibles", () => {
    expect(huellasParecidas(h("00000000000000ff", "ffff0000ffff0000"), h("00000000000000fe", "ffff0000ffff0000"))).toBe(true);
    expect(huellasParecidas(h("0000000000000000", "ffff0000ffff0000"), h("000000000000ffff", "00ff00ff00ff00ff"))).toBe(false); // 16 bits de diferencia
    expect(huellasParecidas(h("0000000000000000", "0000000000000000"), h("0000000000000000", "0000000000000000"))).toBe(false); // lisos
    expect(huellasParecidas("no es json", "otra cosa")).toBe(false);
    expect(huellasParecidas("igual", "igual")).toBe(true);
    expect(huellasParecidas(null, h("1", "2"))).toBe(false);
  });

  it("la regla de 4 días reconoce un re-render casi idéntico (huella a pocos bits)", async () => {
    const a = crearVersion({ huella: h("1234567890abcdef", "fedcba0987654321") });
    const b = crearVersion({ huella: h("1234567890abcdee", "fedcba0987654320") }); // 2 bits de diferencia en total
    publicacionPrevia(cuenta, a, { creado_en: hace(60 * 24 * 2) });
    expect((await pedir(b)).status).toBe(409);
  });

  it("al abrir la app, una publicación que se estaba enviando queda dudosa y reintentable", () => {
    const v = crearVersion();
    db.prepare("INSERT INTO publicacion (id, marca_id, persona_id, version_id, cuenta_social_id, tipo, estado, creado_en, actualizado_en) VALUES ('P1', ?, ?, ?, ?, 'trial', 'pendiente', ?, ?)").run(ids.marca_id, ids.persona_id, v, cuenta, hace(3), hace(3));
    recuperarTrasCierre(db);
    const f = db.prepare("SELECT estado, error_id FROM publicacion WHERE id = 'P1'").get() as { estado: string; error_id: string | null };
    expect(f.estado).toBe("pendiente");
    expect(f.error_id).toBeTruthy();
    // y una programada (con id de Zernio) no se toca
    db.prepare("INSERT INTO publicacion (id, marca_id, persona_id, version_id, cuenta_social_id, tipo, estado, zernio_post_id, creado_en, actualizado_en) VALUES ('P2', ?, ?, ?, ?, 'trial', 'pendiente', 'Z', ?, ?)").run(ids.marca_id, ids.persona_id, v, cuenta, hace(3), hace(3));
    recuperarTrasCierre(db);
    expect((db.prepare("SELECT error_id FROM publicacion WHERE id = 'P2'").get() as { error_id: string | null }).error_id).toBeNull();
  });
});

describe("regla 32: que_pasara_en (vista previa de publicar en inglés)", () => {
  it("va al lado de que_pasara, en inglés y con los mismos datos (cuenta, tipo, texto, sin ubicación)", async () => {
    const v = await (await pedir(version, { texto: "Mi texto de prueba" })).json();
    expect(v.que_pasara_en).toEqual(expect.any(String));
    expect(v.que_pasara_en).toContain("@prueba_maestria");
    expect(v.que_pasara_en).toMatch(/Trial Reel/);
    expect(v.que_pasara_en).toMatch(/right now/);
    expect(v.que_pasara_en).toContain("Text: “Mi texto de prueba”.");
    expect(v.que_pasara_en).toMatch(/No location set: the video will go without a location\./);
    expect(v.que_pasara_en).not.toMatch(/Se publicará|ahora mismo|Ubicación/);
    expect(v.avisos).toEqual([]); // los avisos no cambian
  });

  it("programada y con la ubicación de la marca: la misma fecha, ciudad y país que en español", async () => {
    db.prepare("INSERT INTO ubicacion (id, marca_id, ciudad, pais, latitud, longitud, creado_en, actualizado_en) VALUES ('U1', (SELECT id FROM marca), 'Valencia', 'España', 39.47, -0.38, 'a', 'a')").run(); // S1-4: de esta marca
    db.prepare("UPDATE marca SET ubicacion_defecto_id = 'U1'").run();
    // Dentro de los 60 días que se pueden programar; a las 18:30 UTC son las 11:30 en Mazatlán (UTC-7, sin horario de verano).
    const dia = new Date(Date.now() + 10 * 86_400_000).toISOString().slice(0, 10);
    const futura = `${dia}T18:30:00.000Z`;
    const v = await (await pedir(version, { programada_para: futura, tipo: "normal" })).json();
    expect(v.que_pasara).toContain(`${dia} 11:30 (hora de Mazatlán)`);
    expect(v.que_pasara_en).toContain(`${dia} 11:30 (Mazatlán time)`);
    expect(v.que_pasara_en).toMatch(/scheduled for/);
    expect(v.que_pasara_en).toMatch(/a regular Reel/);
    expect(v.que_pasara).toContain("Ubicación: Valencia, España.");
    expect(v.que_pasara_en).toContain("Location: Valencia, España.");
  });

  it("en un reintento dice en inglés que antes lo comprobará", async () => {
    const id = nuevoId();
    db.prepare("INSERT INTO publicacion (id, marca_id, persona_id, version_id, cuenta_social_id, tipo, estado, creado_en, actualizado_en) VALUES (?, ?, ?, ?, ?, 'trial', 'fallida', ?, ?)").run(id, ids.marca_id, ids.persona_id, version, cuenta, hace(60), hace(60));
    const v = await (await previa.POST(peticion("POST", "/api/publicaciones/vista-previa", { cookie, cuerpo: { reintentar_id: id } }))).json();
    expect(v.que_pasara).toMatch(/^Reintento: /);
    expect(v.que_pasara_en).toMatch(/^Retry: before sending I will check in Zernio that it is not already published\./);
    expect(v.que_pasara_en).toContain("@prueba_maestria");
  });
});

describe("límites de Instagram como aviso en la vista previa (300 MB, de 3 s a 15 min, 9:16)", () => {
  /** Versión cuyo archivo lo crea ffmpeg (o la función dada) en datos/versiones/. */
  function versionConArchivo(crear: (ruta: string) => void): string {
    const v = crearVersion();
    const ruta = (db.prepare("SELECT ruta FROM version WHERE id = ?").get(v) as { ruta: string }).ruta;
    crear(path.join(datos, ruta));
    return v;
  }
  const ffmpeg = (tam: string, segundos: number, fps = 30) => (ruta: string) =>
    execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", `color=c=gray:s=${tam}:r=${fps}`, "-t", String(segundos), "-pix_fmt", "yuv420p", "-c:v", "libx264", "-preset", "ultrafast", "-f", "mp4", ruta]);
  const avisosDe = async (v: string) => {
    const r = await pedir(v);
    expect(r.status).toBe(200);
    return (await r.json()).avisos as string[];
  };

  it("un 9:16 de 4 s no lleva avisos", async () => {
    expect(await avisosDe(versionConArchivo(ffmpeg("108x192", 4)))).toEqual([]);
  });

  it("cuadrado y de 2 s: avisa de las dos cosas, pero deja confirmar (hay token)", async () => {
    const r = await (await pedir(versionConArchivo(ffmpeg("200x200", 2)))).json();
    expect(r.token_confirmacion).toMatch(/^conf_/);
    expect(r.avisos.join(" ")).toMatch(/9:16/);
    expect(r.avisos.join(" ")).toMatch(/200×200/);
    expect(r.avisos.join(" ")).toMatch(/menos de 3 segundos/);
    expect(r.avisos).toHaveLength(2);
  });

  it("más de 15 minutos: avisa", async () => {
    const avisos = await avisosDe(versionConArchivo(ffmpeg("18x32", 15 * 60 + 2, 1)));
    expect(avisos).toHaveLength(1);
    expect(avisos[0]).toMatch(/más de 15 minutos/);
  });

  it("más de 300 MB: avisa aunque ffprobe no pueda leerlo (y sin más avisos)", async () => {
    const avisos = await avisosDe(versionConArchivo((ruta) => { fs.writeFileSync(ruta, ""); fs.truncateSync(ruta, 301 * 1024 * 1024); }));
    expect(avisos).toHaveLength(1);
    expect(avisos[0]).toMatch(/300 MB/);
  });
});

describe("regla 36 (N6): avisos_en, los avisos de Publicar en inglés", () => {
  const ffmpeg = (ruta: string, tam: string, segundos: number, fps = 30) =>
    execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", `color=c=gray:s=${tam}:r=${fps}`, "-t", String(segundos), "-pix_fmt", "yuv420p", "-c:v", "libx264", "-preset", "ultrafast", "-f", "mp4", ruta]);
  function versionCon(crear: (ruta: string) => void): string {
    const v = crearVersion();
    crear(path.join(datos, (db.prepare("SELECT ruta FROM version WHERE id = ?").get(v) as { ruta: string }).ruta));
    return v;
  }

  it("sin avisos, avisos_en va vacía", async () => {
    const v = await (await pedir(version)).json();
    expect(v.avisos).toEqual([]);
    expect(v.avisos_en).toEqual([]);
  });

  it("30–45 min: el mismo aviso en inglés, con la misma cuenta y los mismos minutos", async () => {
    publicacionPrevia(cuenta, crearVersion(), { creado_en: hace(35) });
    const v = await (await pedir(crearVersion())).json();
    expect(v.avisos).toHaveLength(1);
    expect(v.avisos_en).toHaveLength(1);
    expect(v.avisos_en[0]).toContain("@prueba_maestria");
    expect(v.avisos_en[0]).toMatch(/less than 45 minutes/);
    expect(v.avisos_en[0]).toMatch(/30 to 45 minutes/);
    expect(v.avisos_en[0]).not.toMatch(/subida|minutos/);
  });

  it("límites de Instagram (cuadrado y de 2 s): mismos avisos, mismo orden y mismos datos", async () => {
    publicacionPrevia(cuenta, crearVersion(), { creado_en: hace(40) });
    const v = await (await pedir(versionCon((r) => ffmpeg(r, "200x200", 2)))).json();
    expect(v.avisos).toHaveLength(3);
    expect(v.avisos_en).toHaveLength(3);
    expect(v.avisos[0]).toMatch(/45 minutos/);
    expect(v.avisos_en[0]).toMatch(/45 minutes/);
    expect(v.avisos[1]).toMatch(/menos de 3 segundos/);
    expect(v.avisos_en[1]).toMatch(/less than 3 seconds/);
    expect(v.avisos_en[1]).toContain(v.avisos[1].match(/dura (\S+) s/)![1].replace(",", "."));
    expect(v.avisos[2]).toMatch(/200×200/);
    expect(v.avisos_en[2]).toMatch(/200×200/);
    expect(v.avisos_en[2]).toMatch(/not vertical 9:16/);
  });

  it("más de 15 minutos y más de 300 MB, en inglés", async () => {
    const largo = await (await pedir(versionCon((r) => ffmpeg(r, "18x32", 15 * 60 + 2, 1)))).json();
    expect(largo.avisos_en).toHaveLength(1);
    expect(largo.avisos_en[0]).toMatch(/longer than 15 minutes \(15 min 2 s\)/);
    const pesado = await (await pedir(versionCon((r) => { fs.writeFileSync(r, ""); fs.truncateSync(r, 301 * 1024 * 1024); }))).json();
    expect(pesado.avisos_en).toHaveLength(1);
    expect(pesado.avisos_en[0]).toMatch(/301 MB/);
    expect(pesado.avisos_en[0]).toMatch(/at most 300 MB/);
  });
});

describe("N6 · sin red al publicar (regla 22, FR-045)", () => {
  const CLAVE = "zk_clave_secreta_de_prueba_1234";
  /** fetch que no llega a ninguna parte (como sin red): lanza igual que el fetch de Node. */
  const sinRed = async (): Promise<Response> => {
    throw new TypeError("fetch failed");
  };
  const preparar = () => prepararPublicacion(db, ids.marca_id, { version_id: version, cuenta_social_id: cuenta, tipo: "trial" });

  it("sin conexión antes de subir nada: 503 sin_conexion, sin publicación fallida, y el error queda en Logs", async () => {
    guardarClave(db, ids, "zernio", CLAVE);
    const e = await publicarDirecto(db, ids, preparar(), { fetch: sinRed, simular: false }).catch((x) => x);
    expect(e.codigo).toBe("sin_conexion");
    expect(e.estado).toBe(503);
    expect(e.message).toMatch(/Sin conexión a internet: no se pudo conectar con Zernio/);
    expect((db.prepare("SELECT COUNT(*) n FROM publicacion").get() as { n: number }).n).toBe(0);
    expect((db.prepare("SELECT texto FROM error_app WHERE sitio = 'publicar.zernio'").get() as { texto: string }).texto).toMatch(/sin_conexion/);
    // nada cuenta para las reglas: se puede volver a pedir la vista previa del mismo vídeo
    expect(() => preparar()).not.toThrow();
  });

  it("en un reintento, sin conexión al comprobar en Zernio: 503 sin_conexion y la publicación queda como estaba", async () => {
    guardarClave(db, ids, "zernio", CLAVE);
    const id = nuevoId();
    db.prepare("INSERT INTO publicacion (id, marca_id, persona_id, version_id, cuenta_social_id, tipo, estado, creado_en, actualizado_en) VALUES (?, ?, ?, ?, ?, 'trial', 'fallida', ?, ?)").run(id, ids.marca_id, ids.persona_id, version, cuenta, hace(60), hace(60));
    const e = await publicarDirecto(db, ids, prepararPublicacion(db, ids.marca_id, { reintentar_id: id }), { fetch: sinRed, simular: false }).catch((x) => x);
    expect(e.codigo).toBe("sin_conexion");
    expect(e.estado).toBe(503);
    expect(db.prepare("SELECT estado, zernio_post_id FROM publicacion WHERE id = ?").get(id)).toMatchObject({ estado: "fallida", zernio_post_id: null });
  });
});

describe("N6 · 429 de Zernio y texto vacío", () => {
  const CLAVE = "zk_clave_secreta_de_prueba_1234";
  const grabada = (status: number, cuerpo: unknown) => ({ _origen: "prueba", status, cuerpo });
  const preparar = (extra: object = {}) => prepararPublicacion(db, ids.marca_id, { version_id: version, cuenta_social_id: cuenta, tipo: "trial", ...extra });

  async function compruebaFallida429() {
    const fila = db.prepare("SELECT p.id, p.estado, p.zernio_post_id, e.texto FROM publicacion p JOIN error_app e ON e.id = p.error_id").get() as { id: string; estado: string; zernio_post_id: string | null; texto: string };
    expect(fila).toMatchObject({ estado: "fallida", zernio_post_id: null });
    expect(fila.texto).toContain("(429)");
    const l = (await (await publicar.GET(peticion("GET", "/api/publicaciones", { cookie }))).json()).publicaciones;
    expect(l[0]).toMatchObject({ id: fila.id, estado: "fallida", reintentable: true });
    expect(l[0].error).toContain("(429)");
    expect(() => prepararPublicacion(db, ids.marca_id, { reintentar_id: fila.id })).not.toThrow();
  }

  it("429 en la subida: fallida, «(429)» en Errores, reintentable, y no se llega a enviar", async () => {
    guardarClave(db, ids, "zernio", CLAVE);
    const f = fetchFalso((_m, url) => (url.pathname.endsWith("/media/presign") ? grabada(429, { error: "rate limit" }) : grabada(200, null)));
    const e = await publicarDirecto(db, ids, preparar(), { fetch: f.fetch, simular: false }).catch((x) => x);
    expect(e.codigo).toBe("publicacion_fallida");
    expect(e.message).toMatch(/Zernio pide esperar/); // A2: mensaje por código (errores-zernio.ts)
    expect(f.llamadas.some((l) => l.url.pathname.endsWith("/v1/posts"))).toBe(false);
    await compruebaFallida429();
  });

  it("429 en el envío: fallida (no dudosa: Zernio la rechazó), «(429)» en Errores y reintentable", async () => {
    guardarClave(db, ids, "zernio", CLAVE);
    const f = fetchFalso((metodo, url) => {
      if (url.pathname.endsWith("/media/presign")) return grabada(200, { uploadUrl: "https://almacen.invalid/s", publicUrl: "https://media.zernio.com/v.mp4", expiresIn: 3600 });
      if (metodo === "PUT") return grabada(200, null);
      return grabada(429, { error: "rate limit" });
    });
    const e = await publicarDirecto(db, ids, preparar(), { fetch: f.fetch, simular: false }).catch((x) => x);
    expect(e.codigo).toBe("publicacion_fallida");
    expect(f.llamadas.filter((l) => l.metodo === "POST" && l.url.pathname.endsWith("/v1/posts"))).toHaveLength(1); // una sola vez: no reintenta sola
    await compruebaFallida429();
  });

  it("texto vacío usa version.descripcion (en la vista previa y en lo que se manda a Zernio)", async () => {
    const v = await (await pedir(version, { texto: "   " })).json();
    expect(v.que_pasara).toContain("Texto: «Gancho corto aquí #uno #dos»");
    expect(v.que_pasara_en).toContain("Text: “Gancho corto aquí #uno #dos”");
    guardarClave(db, ids, "zernio", CLAVE);
    const f = fetchFalso((metodo, url) => {
      if (url.pathname.endsWith("/media/presign")) return grabada(200, { uploadUrl: "https://almacen.invalid/s", publicUrl: "https://media.zernio.com/v.mp4", expiresIn: 3600 });
      if (metodo === "PUT") return grabada(200, null);
      return grabada(201, { post: { _id: "PT", status: "published", platforms: [{ platform: "instagram", status: "published" }] } });
    });
    await publicarDirecto(db, ids, preparar({ texto: "" }), { fetch: f.fetch, simular: false });
    const post = f.llamadas.find((l) => l.metodo === "POST" && l.url.pathname.endsWith("/v1/posts"))!;
    expect((post.cuerpo as { content: string }).content).toBe("Gancho corto aquí #uno #dos");
    // y un texto escrito manda sobre la descripción
    expect(prepararPublicacion(db, ids.marca_id, { version_id: crearVersion(), cuenta_social_id: cuenta, texto: "Mío", programada_para: iso(new Date(Date.now() + 86_400_000)) }).pedido.texto).toBe("Mío");
  });
});
