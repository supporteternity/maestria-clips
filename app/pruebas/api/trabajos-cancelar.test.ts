// M5-3 (auditoría 17-dic): tiempo máximo por tipo de motor y cancelar el trabajo en curso.
import { describe, it, expect, beforeEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { prepararApp, peticion, cookieDe, params } from "../ayuda";
import * as sesion from "@/app/api/sesion/route";
import * as cancelar from "@/app/api/trabajos/[id]/cancelar/route";
import { colaDeLaApp, leerTrabajo, tiempoMaximoDe } from "@/lib/trabajos";
import type Database from "better-sqlite3";

let db: Database.Database;
let cookie: string;
let ids: { marca_id: string; persona_id: string };

beforeEach(async () => {
  ({ db } = prepararApp());
  cookie = cookieDe(await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: "ana@ejemplo.com", contrasena: "contrasena-larga" } })));
  ids = {
    marca_id: (db.prepare("SELECT id FROM marca").get() as { id: string }).id,
    persona_id: (db.prepare("SELECT id FROM persona").get() as { id: string }).id,
  };
});

describe("tiempo máximo por tipo", () => {
  it("reelkit y versiones 45 min, limpiar 5; transcribir sin límite propio (las 2 h de siempre)", () => {
    const antes = process.env.MCLIPS_MOTOR_TIMEOUT_MS;
    delete process.env.MCLIPS_MOTOR_TIMEOUT_MS;
    try {
      expect(tiempoMaximoDe("reelkit")).toBe(45 * 60_000);
      expect(tiempoMaximoDe("versiones")).toBe(45 * 60_000);
      expect(tiempoMaximoDe("limpiar")).toBe(5 * 60_000);
      expect(tiempoMaximoDe("transcribir")).toBeUndefined();
      process.env.MCLIPS_MOTOR_TIMEOUT_MS = "1234";
      expect(tiempoMaximoDe("reelkit")).toBe(1234); // la variable sigue mandando (pruebas, equipos lentos)
    } finally {
      if (antes === undefined) delete process.env.MCLIPS_MOTOR_TIMEOUT_MS;
      else process.env.MCLIPS_MOTOR_TIMEOUT_MS = antes;
    }
  });
});

describe("POST /api/trabajos/:id/cancelar", () => {
  it("para el motor en curso y el trabajo queda fallido con «cancelado»; sin motor en curso, 409", async () => {
    const falso = fs.mkdtempSync(path.join(os.tmpdir(), "mclips-raiz-"));
    fs.mkdirSync(path.join(falso, "motores", "huella"), { recursive: true });
    fs.writeFileSync(path.join(falso, "motores", "huella", "ejecutar.py"), "import time\ntime.sleep(60)\n");
    process.env.MCLIPS_RAIZ = falso;
    try {
      const cola = colaDeLaApp(db);
      const t = cola.encolar({ ...ids, tipo: "huella", entrada: { entradas: {} } });
      let r: Response | null = null;
      for (let i = 0; i < 100; i++) {
        r = await cancelar.POST(peticion("POST", `/api/trabajos/${t.id}/cancelar`, { cookie }), params({ id: t.id }));
        if (r.status === 200) break;
        await new Promise((ok) => setTimeout(ok, 50));
      }
      expect(r?.status).toBe(200);
      await cola.esperarVacia();
      const visto = leerTrabajo(db, ids.marca_id, t.id);
      expect(visto?.estado).toBe("fallido");
      expect(JSON.stringify(visto?.resultado)).toContain("cancelado");
      const otra = await cancelar.POST(peticion("POST", `/api/trabajos/${t.id}/cancelar`, { cookie }), params({ id: t.id }));
      expect(otra.status).toBe(409);
      expect((await cancelar.POST(peticion("POST", "/api/trabajos/NOEXISTE/cancelar", { cookie }), params({ id: "NOEXISTE" }))).status).toBe(404);
      expect((await cancelar.POST(peticion("POST", `/api/trabajos/${t.id}/cancelar`), params({ id: t.id }))).status).toBe(401);
    } finally {
      delete process.env.MCLIPS_RAIZ;
    }
  });
});
