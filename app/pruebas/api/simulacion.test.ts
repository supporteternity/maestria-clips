import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { prepararApp, peticion, cookieDe, params } from "../ayuda";
import * as sesion from "@/app/api/sesion/route";
import * as vistaPrevia from "@/app/api/publicaciones/vista-previa/route";
import * as publicaciones from "@/app/api/publicaciones/route";
import * as posterBruto from "@/app/api/brutos/[id]/poster/route";
import * as posterClip from "@/app/api/clips/[id]/poster/route";
import * as posterVersion from "@/app/api/versiones/[id]/poster/route";
import { IDS_SIMULACION } from "@/lib/simulacion";
import { olvidarTokens } from "@/lib/confirmacion";
import type Database from "better-sqlite3";

let db: Database.Database;
beforeEach(() => {
  ({ db } = prepararApp());
  olvidarTokens();
  process.env.MCLIPS_SEMILLA = "1";
});
afterEach(() => {
  process.env.MCLIPS_SIMULAR = "1";
  delete process.env.MCLIPS_SEMILLA;
});

const crear = () => sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: "ana@ejemplo.com", contrasena: "contrasena-larga" } }));

describe("semilla de simulación (MCLIPS_SIMULAR=1 y MCLIPS_SEMILLA=1; para las pruebas de contrato del CLI)", () => {
  it("con MCLIPS_SIMULAR=1, al crear la cuenta hay una cuenta social y una versión mínimas con ids fijos, y se puede hacer vista previa + publicar", async () => {
    const cookie = cookieDe(await crear());
    expect(IDS_SIMULACION).toEqual({ cuenta_social_id: "CUENTA_SIMULADA", bruto_id: "BRUTO_SIMULADO", clip_id: "CLIP_SIMULADO", version_id: "VERSION_SIMULADA" });
    expect(db.prepare("SELECT usuario, zernio_cuenta_id FROM cuenta_social WHERE id = 'CUENTA_SIMULADA'").get()).toEqual({ usuario: "cuenta_simulada", zernio_cuenta_id: "zr_simulada" });
    const v = await vistaPrevia.POST(peticion("POST", "/api/publicaciones/vista-previa", { cookie, cuerpo: { cuenta_social_id: "CUENTA_SIMULADA", version_id: "VERSION_SIMULADA" } }));
    expect(v.status).toBe(200);
    const { token_confirmacion } = await v.json();
    const p = await publicaciones.POST(peticion("POST", "/api/publicaciones", { cookie, cuerpo: { confirmar: true, token_confirmacion } }));
    expect(p.status).toBe(201);
  });

  // L18 (auditoría 21-dic): /videos, /versiones, /publicar y /trials piden estos pósteres; antes daban 404.
  it("los pósteres del bruto, el clip y la versión simulados se sirven (200, JPG)", async () => {
    const cookie = cookieDe(await crear());
    const pedir = [
      posterBruto.GET(peticion("GET", "/api/brutos/BRUTO_SIMULADO/poster", { cookie }), params({ id: "BRUTO_SIMULADO" })),
      posterClip.GET(peticion("GET", "/api/clips/CLIP_SIMULADO/poster", { cookie }), params({ id: "CLIP_SIMULADO" })),
      posterVersion.GET(peticion("GET", "/api/versiones/VERSION_SIMULADA/poster", { cookie }), params({ id: "VERSION_SIMULADA" })),
    ];
    for (const r of await Promise.all(pedir)) {
      expect(r.status, await r.clone().text()).toBe(200);
      expect(r.headers.get("content-type")).toBe("image/jpeg");
    }
  });

  it("sin MCLIPS_SIMULAR no siembra nada", async () => {
    delete process.env.MCLIPS_SIMULAR;
    await crear();
    expect(db.prepare("SELECT COUNT(*) n FROM cuenta_social").get()).toEqual({ n: 0 });
    expect(db.prepare("SELECT COUNT(*) n FROM version").get()).toEqual({ n: 0 });
  });

  it("con MCLIPS_SIMULAR pero sin MCLIPS_SEMILLA no siembra nada (las pruebas de la app parten de cero)", async () => {
    delete process.env.MCLIPS_SEMILLA;
    await crear();
    expect(db.prepare("SELECT COUNT(*) n FROM cuenta_social").get()).toEqual({ n: 0 });
  });
});
