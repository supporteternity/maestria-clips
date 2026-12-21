// A2 · «Antes de publicar»: POST /v1/tools/validate/post antes de crear el post y errores de Zernio por código → mensaje +
// acción. Respuestas de ejemplo con la forma de https://zernio.com/openapi.json (consultada el 21-dic-2026); nada sale a red.
import { describe, it, expect, beforeEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { prepararApp } from "../ayuda";
import { crearCuenta } from "@/lib/sesion";
import { nuevoId } from "@/lib/ulid";
import { guardarClave } from "@/lib/conexiones";
import { prepararPublicacion, publicar } from "@/lib/publicaciones";
import { ErrorApiLocal } from "@/lib/api";
import { fetchFalso } from "@/integraciones/comun/fetch-falso";
import { crearClienteZernio } from "@/integraciones/zernio/cliente";
import { explicarErrorZernio, problemasDeValidacion } from "@/lib/errores-zernio";
import { destinoAccionZernio } from "@/lib/publicar-ui";
import type Database from "better-sqlite3";

const g = (status: number, cuerpo: unknown) => ({ _origen: "prueba A2", status, cuerpo });

describe("explicarErrorZernio: código de Zernio → mensaje y acción", () => {
  it("409 duplicate_content: duplicado de 24 h, cambiar el contenido", () => {
    const x = explicarErrorZernio(409, { error: "Duplicate content", code: "duplicate_content" });
    expect(x).toMatchObject({ codigo: "duplicado", accion: "cambiar_contenido" });
    expect(x?.es).toMatch(/24 h/);
    expect(x?.en).toMatch(/24 h/);
  });

  it("403 ACCOUNT_DISCONNECTED: reconectar la cuenta", () => {
    const x = explicarErrorZernio(403, { error: "Account disconnected", code: "ACCOUNT_DISCONNECTED" });
    expect(x).toMatchObject({ codigo: "cuenta_desconectada", accion: "reconectar_cuenta" });
    expect(x?.es).toMatch(/reconéctala/i);
  });

  it("401: revisar la clave de Zernio", () => {
    expect(explicarErrorZernio(401, { error: "Invalid API key", code: "invalid_api_key" })).toMatchObject({ codigo: "clave_invalida", accion: "revisar_clave" });
  });

  it("429: esperar, sin reintento automático", () => {
    const x = explicarErrorZernio(429, { error: "Rate limit exceeded" });
    expect(x).toMatchObject({ codigo: "demasiadas_peticiones", accion: "esperar" });
    expect(x?.es).toMatch(/no se reintenta sola/i);
  });

  it("un código que no conocemos → null (quien llama decide)", () => {
    expect(explicarErrorZernio(418, { code: "teapot" })).toBeNull();
    expect(explicarErrorZernio(500, null)).toBeNull();
  });
});

describe("problemasDeValidacion: la respuesta 200 de validate/post", () => {
  it("valid: true → ningún problema", () => {
    expect(problemasDeValidacion({ valid: true, message: "No validation issues found." })).toEqual([]);
  });

  it("valid: false → un problema por error, con acción cambiar el contenido", () => {
    const p = problemasDeValidacion({ valid: false, errors: [{ platform: "instagram", error: "Instagram requires media" }, { platform: "instagram", error: "Too many hashtags", code: "X" }] });
    expect(p).toHaveLength(2);
    expect(p[0]).toMatchObject({ codigo: "validacion", accion: "cambiar_contenido" });
    expect(p[0].es).toContain("Instagram requires media");
  });
});

describe("destinoAccionZernio: adónde lleva el botón de la acción", () => {
  it("reconectar → Cuentas; revisar clave → Ajustes; esperar y cambiar contenido → sin enlace", () => {
    expect(destinoAccionZernio("reconectar_cuenta")).toBe("/cuentas");
    expect(destinoAccionZernio("revisar_clave")).toBe("/ajustes");
    expect(destinoAccionZernio("esperar")).toBeNull();
    expect(destinoAccionZernio("cambiar_contenido")).toBeNull();
  });
});

describe("cliente: validarPublicacion", () => {
  const cliente = (r: (m: string, u: URL) => ReturnType<typeof g>) => {
    const f = fetchFalso(r);
    return { c: crearClienteZernio({ fetch: f.fetch, simular: false, clave: () => "clave-de-prueba-a2" }), llamadas: f.llamadas };
  };
  const pedido = { cuentaId: "ZC", texto: "Hola", videoUrl: "https://media.zernio.com/v.mp4", trial: null, claveIdempotencia: "id-1" };

  it("manda POST /v1/tools/validate/post con el mismo cuerpo que el post, sin Idempotency-Key", async () => {
    const { c, llamadas } = cliente(() => g(200, { valid: true }));
    expect(await c.validarPublicacion(pedido)).toEqual([]);
    expect(llamadas).toHaveLength(1);
    expect(llamadas[0].url.pathname).toBe("/api/v1/tools/validate/post");
    expect(llamadas[0].cuerpo).toMatchObject({ content: "Hola", mediaItems: [{ type: "video", url: pedido.videoUrl }], platforms: [{ platform: "instagram", accountId: "ZC" }] });
    expect(llamadas[0].cabeceras["idempotency-key"]).toBeUndefined();
  });

  it("un 403 ACCOUNT_DISCONNECTED lanza con el código y el mensaje traducidos", async () => {
    const { c } = cliente(() => g(403, { error: "Account disconnected", code: "ACCOUNT_DISCONNECTED" }));
    await expect(c.validarPublicacion(pedido)).rejects.toMatchObject({ codigo: "cuenta_desconectada", status: 403 });
  });

  it("en modo simulado responde válido sin salir a red", async () => {
    const c = crearClienteZernio({ simular: true });
    expect(await c.validarPublicacion(pedido)).toEqual([]);
  });
});

describe("publicar(): la validación va antes de crear el post", () => {
  let db: Database.Database;
  let ids: { marca_id: string; persona_id: string };
  let cuenta: string;
  let version: string;
  const ZC = "66b2e19d8c3f5a7e9d0b1c2d";

  beforeEach(() => {
    const app = prepararApp();
    db = app.db;
    const c = crearCuenta(db, "ana@ejemplo.com", "contrasena-larga");
    ids = { marca_id: c.marca.id, persona_id: c.persona.id };
    const t = new Date().toISOString();
    cuenta = nuevoId();
    db.prepare("INSERT INTO cuenta_social (id, marca_id, persona_id, red, usuario, zernio_cuenta_id, creado_en, actualizado_en) VALUES (?, ?, ?, 'instagram', 'estudio', ?, ?, ?)").run(cuenta, ids.marca_id, ids.persona_id, ZC, t, t);
    const bruto = nuevoId();
    const clip = nuevoId();
    version = nuevoId();
    db.prepare("INSERT INTO bruto (id, marca_id, persona_id, origen, creado_en, actualizado_en) VALUES (?, ?, ?, 'archivo', ?, ?)").run(bruto, ids.marca_id, ids.persona_id, t, t);
    db.prepare("INSERT INTO clip (id, marca_id, persona_id, bruto_id, inicio_s, fin_s, creado_en, actualizado_en) VALUES (?, ?, ?, ?, 0, 30, ?, ?)").run(clip, ids.marca_id, ids.persona_id, bruto, t, t);
    fs.mkdirSync(path.join(app.datos, "versiones"), { recursive: true });
    fs.writeFileSync(path.join(app.datos, "versiones", `${version}.mp4`), "video de prueba");
    db.prepare("INSERT INTO version (id, marca_id, persona_id, clip_id, formato, descripcion, huella_dhash, ruta, limpio, creado_en, actualizado_en) VALUES (?, ?, ?, ?, 'vertical_completo', 'La descripción', ?, ?, 1, ?, ?)").run(
      version, ids.marca_id, ids.persona_id, clip, `h-${version}`, `versiones/${version}.mp4`, t, t,
    );
    guardarClave(db, ids, "zernio", "zk_clave_de_prueba_a2");
  });

  /** Zernio falso: validate/post responde `validar`; POST /v1/posts, `crear`. */
  function zernio(validar: ReturnType<typeof g> | "sin_red", crear: ReturnType<typeof g>) {
    return fetchFalso((metodo, url) => {
      if (url.pathname.endsWith("/media/presign")) return g(200, { uploadUrl: "https://almacen.invalid/s", publicUrl: "https://media.zernio.com/v.mp4", expiresIn: 3600 });
      if (metodo === "PUT") return g(200, null);
      if (url.pathname.endsWith("/tools/validate/post")) {
        if (validar === "sin_red") throw new TypeError("fetch failed");
        return validar;
      }
      if (url.pathname.endsWith("/v1/posts") && metodo === "POST") return crear;
      return g(404, {});
    });
  }
  const creada = g(201, { post: { _id: "P1", status: "published", platforms: [{ platform: "instagram", status: "published" }] } });
  const pedir = () => prepararPublicacion(db, ids.marca_id, { version_id: version, cuenta_social_id: cuenta, tipo: "normal" });
  const crea = (f: ReturnType<typeof fetchFalso>) => f.llamadas.some((l) => l.metodo === "POST" && l.url.pathname.endsWith("/v1/posts"));

  it("válida → publica, y la validación va antes que el post", async () => {
    const f = zernio(g(200, { valid: true }), creada);
    const r = await publicar(db, ids, pedir(), { fetch: f.fetch, simular: false });
    expect(r.estado).toBe("publicada");
    const orden = f.llamadas.map((l) => l.url.pathname);
    expect(orden.indexOf("/api/v1/tools/validate/post")).toBeLessThan(orden.indexOf("/api/v1/posts"));
  });

  it("valid: false → no crea el post, queda fallida y el error dice qué cambiar", async () => {
    const f = zernio(g(200, { valid: false, errors: [{ platform: "instagram", error: "Caption too long" }] }), creada);
    const e = await publicar(db, ids, pedir(), { fetch: f.fetch, simular: false }).catch((x) => x);
    expect(e).toBeInstanceOf(ErrorApiLocal);
    expect(e.message).toContain("Caption too long");
    expect(e.accion).toBe("cambiar_contenido");
    expect(crea(f)).toBe(false);
  });

  it("403 ACCOUNT_DISCONNECTED al validar → no crea el post y la acción es reconectar", async () => {
    const f = zernio(g(403, { error: "Account disconnected", code: "ACCOUNT_DISCONNECTED" }), creada);
    const e = await publicar(db, ids, pedir(), { fetch: f.fetch, simular: false }).catch((x) => x);
    expect(e.accion).toBe("reconectar_cuenta");
    expect(crea(f)).toBe(false);
  });

  it("403 ACCOUNT_DISCONNECTED al crear el post → la acción también llega", async () => {
    const f = zernio(g(200, { valid: true }), g(403, { error: "Account disconnected", code: "ACCOUNT_DISCONNECTED" }));
    const e = await publicar(db, ids, pedir(), { fetch: f.fetch, simular: false }).catch((x) => x);
    expect(e.accion).toBe("reconectar_cuenta");
    expect(e.message).toMatch(/reconéctala/i);
  });

  it("sin red al validar → no bloquea: publica y avisa", async () => {
    const f = zernio("sin_red", creada);
    const r = await publicar(db, ids, pedir(), { fetch: f.fetch, simular: false });
    expect(r.estado).toBe("publicada");
    expect(r.avisos.join(" ")).toMatch(/no pude revisar/i);
    expect(r.avisos_en.join(" ")).toMatch(/could not check/i);
  });

  // Auditoría 21-dic: que validate/post sea gratis y del plan no está verificado. Un 402/403/401/429 del PROPIO endpoint de
  // validación no dice nada del post: se avisa y se publica (si POST /v1/posts falla de verdad, da su propio error).
  it.each([
    [402, {}],
    [403, { error: "Forbidden" }],
    [401, {}],
    [429, {}],
  ])("%i al validar → no bloquea: publica y avisa", async (status, cuerpo) => {
    const f = zernio(g(status, cuerpo), creada);
    const r = await publicar(db, ids, pedir(), { fetch: f.fetch, simular: false });
    expect(r.estado).toBe("publicada");
    expect(crea(f)).toBe(true);
    expect(r.avisos.join(" ")).toMatch(/no pude revisar/i);
  });

  it("409 duplicate_content al validar → bloquea: no crea el post y la acción es cambiar el contenido", async () => {
    const f = zernio(g(409, { error: "Duplicate content", code: "DUPLICATE_CONTENT" }), creada);
    const e = await publicar(db, ids, pedir(), { fetch: f.fetch, simular: false }).catch((x) => x);
    expect(e.accion).toBe("cambiar_contenido");
    expect(crea(f)).toBe(false);
  });

  it("código desconocido al validar (500) → no bloquea: publica y avisa", async () => {
    const f = zernio(g(500, {}), creada);
    const r = await publicar(db, ids, pedir(), { fetch: f.fetch, simular: false });
    expect(r.estado).toBe("publicada");
    expect(r.avisos).toHaveLength(1);
  });
});
