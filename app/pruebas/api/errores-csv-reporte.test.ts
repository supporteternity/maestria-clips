// Mejoras 19-dic: GET /api/errores?formato=csv (descarga) y ?formato=reporte ({ texto } para copiar), en modo local.
import { describe, it, expect, beforeEach } from "vitest";
import { prepararApp, peticion, cookieDe } from "../ayuda";
import * as sesion from "@/app/api/sesion/route";
import * as errores from "@/app/api/errores/route";
import { registrarActividad, registrarError } from "@/lib/registro";
import { reiniciarLimites } from "@/lib/limite";
import type Database from "better-sqlite3";

let db: Database.Database;
let cookie: string;
beforeEach(async () => {
  ({ db } = prepararApp());
  reiniciarLimites();
  const r = await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: "ana@ejemplo.com", contrasena: "contrasena-larga" } }));
  cookie = cookieDe(r);
  const { persona } = await r.json();
  const ids = { persona_id: persona.id, marca_id: (db.prepare("SELECT id FROM marca").get() as { id: string }).id };
  registrarError(db, { ...ids, sitio: "motor.render", texto: "no abre /Users/ana/brutos/a.mp4, \"roto\"" });
  registrarActividad(db, { ...ids, quien: "persona", tipo: "clip.crear", resultado: "ok" });
});

describe("GET /api/errores con formato", () => {
  it("csv: adjunto, text/csv, BOM y la ruta saneada", async () => {
    const r = await errores.GET(peticion("GET", "/api/errores?estado=todos&formato=csv", { cookie }));
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toContain("text/csv");
    expect(r.headers.get("content-disposition")).toMatch(/^attachment; filename="errores-\d{4}-\d{2}-\d{2}\.csv"$/);
    const bytes = new Uint8Array(await r.arrayBuffer());
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    const texto = new TextDecoder().decode(bytes);
    expect(texto).toContain("fecha,origen,mensaje,veces,estado");
    expect(texto).toContain('motor.render,"no abre /Users/[usuario]/brutos/a.mp4, ""roto""",1,pendiente');
  });
  it("reporte: { texto } con versión, sistema, el pendiente y el log, sin el nombre de la persona", async () => {
    const r = await errores.GET(peticion("GET", "/api/errores?formato=reporte", { cookie }));
    expect(r.status).toBe(200);
    const { texto } = await r.json();
    expect(texto).toMatch(/Versión: \S+/);
    expect(texto).toContain(`Sistema: ${process.platform}`);
    expect(texto).toContain("motor.render");
    expect(texto).toContain("clip.crear");
    expect(texto).not.toContain("/Users/ana");
  });
  it("sin sesión, 401", async () => {
    const r = await errores.GET(peticion("GET", "/api/errores?formato=csv"));
    expect(r.status).toBe(401);
  });
});
