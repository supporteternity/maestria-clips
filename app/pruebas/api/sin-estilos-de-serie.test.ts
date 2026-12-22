// Decisión del dueño (22-dic): una instalación nueva no trae estilos; el cliente copia los suyos (enlace o vídeo propio).
// Los 6 de motores/reelkit/estilos siguen en el repo: el de serie es la base de cada copia (estilo-enlace.ts).
import { describe, it, expect, beforeEach } from "vitest";
import { prepararApp, peticion, cookieDe } from "../ayuda";
import * as sesion from "@/app/api/sesion/route";
import * as estilos from "@/app/api/estilos/route";
import * as carpetas from "@/app/api/estilos/carpetas/route";
import type Database from "better-sqlite3";
import { sembrarSimulacion } from "@/lib/simulacion";
import { ESTILOS_DE_SERIE } from "@/lib/estilos";

let db: Database.Database;
let cookie: string;

beforeEach(async () => {
  ({ db } = prepararApp());
  cookie = cookieDe(await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: "ana@ejemplo.com", contrasena: "contrasena-larga" } })));
});

describe("instalación nueva sin estilos de serie", () => {
  it("GET /api/estilos y GET /api/estilos/carpetas no crean ningún estilo", async () => {
    expect((await (await estilos.GET(peticion("GET", "/api/estilos", { cookie }))).json()).estilos).toEqual([]);
    expect((await carpetas.GET(peticion("GET", "/api/estilos/carpetas", { cookie }))).status).toBe(200);
    expect((db.prepare("SELECT COUNT(*) n FROM estilo").get() as { n: number }).n).toBe(0);
  });

  it("la semilla de simulación (MCLIPS_SEMILLA=1, solo pruebas) sí los trae, validados", () => {
    const ids = db.prepare("SELECT m.id AS marca_id, p.id AS persona_id FROM marca m, persona p LIMIT 1").get() as { marca_id: string; persona_id: string };
    sembrarSimulacion(db, ids);
    expect((db.prepare("SELECT COUNT(*) n FROM estilo WHERE estado = 'validado'").get() as { n: number }).n).toBe(ESTILOS_DE_SERIE.length);
  });
});
