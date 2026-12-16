// R4 · V2-FR-070 contra el central LOCAL: editar y borrar (borrado lógico) una lección con la RLS de verdad
// (política leccion_editar). supabase-js real, sin el doble; se salta sin MCLIPS_CENTRAL_URL. Se ejecuta como
// formacion-integracion.test.ts, dentro de bash central/scripts/candado.sh.
import { execFileSync } from "node:child_process";
import path from "node:path";
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { prepararApp, peticion, params } from "../ayuda";
import { entrarComo } from "../central-fixtura";
import * as formacion from "@/app/api/central/formacion/route";
import * as una from "@/app/api/central/formacion/[id]/route";

const URL_CENTRAL = process.env.MCLIPS_CENTRAL_URL;
const ANON = process.env.MCLIPS_CENTRAL_ANON;
const CARPETA_CENTRAL = path.resolve(__dirname, "../../../central");
const CONTRASENA = "prueba-1234";
const COORD = { email: "coord@prueba.local", contrasena: CONTRASENA };
const MATEO = { email: "mateo@prueba.local", contrasena: CONTRASENA };

function servicio(): SupabaseClient {
  if (!/^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(URL_CENTRAL ?? "")) throw new Error(`Solo contra el local, no contra ${URL_CENTRAL}`);
  const salida = execFileSync("supabase", ["status", "-o", "env", "--workdir", CARPETA_CENTRAL], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  const clave = /^SERVICE_ROLE_KEY="?([^"\n]+)"?$/m.exec(salida)?.[1];
  if (!clave) throw new Error("supabase status no da SERVICE_ROLE_KEY: ¿está arrancado el local?");
  return createClient(URL_CENTRAL!, clave, { auth: { persistSession: false, autoRefreshToken: false } });
}

describe.skipIf(!URL_CENTRAL || !ANON)("Formación: editar y borrar contra el central local (V2-FR-070)", () => {
  let sb: SupabaseClient;
  const lecciones: string[] = [];

  beforeAll(() => {
    sb = servicio();
    prepararApp();
  });

  afterAll(async () => {
    if (!sb) return;
    await sb.from("leccion").delete().in("id", lecciones);
  });

  it("el admin de clippers edita y borra (lógico) su lección; el clipper no puede", async () => {
    const coord = await entrarComo(COORD);
    const creada = await formacion.POST(peticion("POST", "/api/central/formacion", { cookie: coord.cookie, cuerpo: { titulo: "R4 · Para editar", duracion: "3 min" } }));
    expect(creada.status).toBe(201);
    const { leccion } = await creada.json();
    lecciones.push(leccion.id);

    const mateo = await entrarComo(MATEO);
    const ajena = await una.PATCH(peticion("PATCH", `/api/central/formacion/${leccion.id}`, { cookie: mateo.cookie, cuerpo: { titulo: "Del clipper" } }), params({ id: leccion.id }));
    expect(ajena.status).toBe(403);

    const editada = await una.PATCH(
      peticion("PATCH", `/api/central/formacion/${leccion.id}`, { cookie: coord.cookie, cuerpo: { titulo: "R4 · Editada", video_url: "https://iframe.mediadelivery.net/play/1/abc", pasos: ["Uno"] } }),
      params({ id: leccion.id }),
    );
    expect(editada.status).toBe(200);
    const { data: f1 } = await sb.from("leccion").select("titulo, video_url, pasos, duracion, eliminado_en").eq("id", leccion.id).single();
    expect(f1).toEqual({ titulo: "R4 · Editada", video_url: "https://iframe.mediadelivery.net/play/1/abc", pasos: ["Uno"], duracion: "3 min", eliminado_en: null });

    expect((await una.DELETE(peticion("DELETE", `/api/central/formacion/${leccion.id}`, { cookie: mateo.cookie }), params({ id: leccion.id }))).status).toBe(403);
    const borrada = await una.DELETE(peticion("DELETE", `/api/central/formacion/${leccion.id}`, { cookie: coord.cookie }), params({ id: leccion.id }));
    expect(borrada.status).toBe(200);
    const { data: f2 } = await sb.from("leccion").select("eliminado_en").eq("id", leccion.id).single();
    expect(typeof f2?.eliminado_en).toBe("string");
    const lista = await (await formacion.GET(peticion("GET", "/api/central/formacion", { cookie: coord.cookie }))).json();
    expect(lista.lecciones.some((l: { id: string }) => l.id === leccion.id)).toBe(false);
  });
});
