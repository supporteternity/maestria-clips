// F8 · contra el central LOCAL: mateo genera 1 fijado (motor sustituido por un doble), lo publica con Zernio simulado y,
// al vaciar la bandeja de la oleada 1, la publicación está en el central con tipo «fijado». Se salta sin
// MCLIPS_CENTRAL_URL. Se ejecuta dentro del candado, con el db reset en el mismo comando:
//   bash central/scripts/candado.sh bash -c 'cd central && supabase db reset && cd ../app && \
//     eval "$(cd ../central && supabase status -o env | sed -n "s/^API_URL=/export MCLIPS_CENTRAL_URL=/p; s/^ANON_KEY=/export MCLIPS_CENTRAL_ANON=/p")" && \
//     npx vitest run pruebas/central/fijados-integracion.test.ts'
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type Database from "better-sqlite3";
import { prepararApp, peticion } from "../ayuda";
import { entrarComo } from "../central-fixtura";
import { vaciarBandeja } from "@/lib/central/bandeja";
import { tokenCentralDe } from "@/lib/central/sesion-central";
import { reiniciarLimites } from "@/lib/limite";
import { ejecutarMotor, type PedidoMotor } from "@/lib/motores";
import * as clientesRuta from "@/app/api/central/clientes/route";
import * as fijadosRuta from "@/app/api/fijados/route";
import * as publicarRuta from "@/app/api/fijados/publicar/route";
import * as vistaPublicarRuta from "@/app/api/fijados/publicar/vista-previa/route";

vi.mock("@/lib/motores", async (importOriginal) => {
  const o = await importOriginal<typeof import("@/lib/motores")>();
  return { ...o, ejecutarMotor: vi.fn() };
});

const URL_CENTRAL = process.env.MCLIPS_CENTRAL_URL;
const ANON = process.env.MCLIPS_CENTRAL_ANON;
const CARPETA_CENTRAL = path.resolve(__dirname, "../../../central");
const HUGO = "01JCJ0HN000000000000000000";
const CUENTA_MATEO = "01JCUENTAHUGOMATEO0000000";
const CONTRASENA = "prueba-1234";
const MATEO = { id: "00000000-0000-4000-a000-000000000005", email: "mateo@prueba.local", contrasena: CONTRASENA };
const ZERNIO_CUENTA = "66b2e19d8c3f5a7e9d0b1c2d"; // el de las respuestas grabadas de Zernio

function servicio(): SupabaseClient {
  if (!/^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(URL_CENTRAL ?? "")) throw new Error(`Solo contra el local, no contra ${URL_CENTRAL}`);
  const salida = execFileSync("supabase", ["status", "-o", "env", "--workdir", CARPETA_CENTRAL], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  const clave = /^SERVICE_ROLE_KEY="?([^"\n]+)"?$/m.exec(salida)?.[1];
  if (!clave) throw new Error("supabase status no da SERVICE_ROLE_KEY: ¿está arrancado el local?");
  return createClient(URL_CENTRAL!, clave, { auth: { persistSession: false, autoRefreshToken: false } });
}

describe.skipIf(!URL_CENTRAL || !ANON)("F8 · fijado publicado llega al central local", () => {
  let sb: SupabaseClient;
  let db: Database.Database;
  let datos: string;
  const publicadas: string[] = [];

  beforeAll(async () => {
    sb = servicio();
    // Preparar datos (service_role; se devuelven al acabar): mateo, en prueba en la semilla, ya ha pasado la prueba (en
    // prueba no publica fijados directo, B7), y su cuenta lleva el id de Zernio de las respuestas grabadas.
    await sb.from("membresia").update({ en_prueba: false }).eq("persona_id", MATEO.id).eq("cliente_id", HUGO);
    await sb.from("cuenta_social").update({ zernio_cuenta_id: ZERNIO_CUENTA }).eq("id", CUENTA_MATEO);
    ({ db, datos } = prepararApp());
    reiniciarLimites();
    vi.mocked(ejecutarMotor).mockImplementation(async (p: PedidoMotor) => {
      const carpeta = path.join(datos, "trabajos", p.trabajo_id);
      fs.mkdirSync(path.join(carpeta, "salida"), { recursive: true });
      const frases = p.opciones!.frases as string[];
      const fijados = frases.map((frase, i) => {
        const ruta = `salida/fijado-${String(i + 1).padStart(2, "0")}.jpg`;
        fs.writeFileSync(path.join(carpeta, ruta), Buffer.from([0xff, 0xd8, 0xff, 0xe0, i]));
        return { n: i + 1, frase, ruta };
      });
      return { estado: "ok", archivos: [], datos: { fijados }, avisos: [], tiempos_s: {}, carpeta };
    });
  });

  afterAll(async () => {
    if (!sb) return;
    await sb.from("membresia").update({ en_prueba: true }).eq("persona_id", MATEO.id).eq("cliente_id", HUGO);
    await sb.from("cuenta_social").update({ zernio_cuenta_id: null }).eq("id", CUENTA_MATEO);
    if (!publicadas.length) return;
    const { error } = await sb.from("publicacion").delete().in("id", publicadas);
    expect(error).toBeNull();
  });

  it("mateo genera y publica 1 fijado en Hugo; tras vaciar la bandeja el central lo tiene con tipo «fijado»", async () => {
    const { cookie, tokenLocal } = await entrarComo(MATEO);
    expect((await clientesRuta.PUT(peticion("PUT", "/api/central/clientes", { cookie, cuerpo: { cliente_id: HUGO } }))).status).toBe(200);
    // La cuenta ya está en este equipo: elegir cliente la bajó del central (B1), con su id de Zernio.
    expect(db.prepare("SELECT zernio_cuenta_id FROM cuenta_social WHERE id = ? AND eliminado_en IS NULL").get(CUENTA_MATEO)).toEqual({ zernio_cuenta_id: ZERNIO_CUENTA });
    const form = new FormData();
    form.append("frases", "Dejé mi trabajo por esto");
    form.append("archivo", new File([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2])], "frame.jpg", { type: "image/jpeg" }));
    const g = await fijadosRuta.POST(new Request("http://127.0.0.1:3000/api/fijados", { method: "POST", headers: { cookie }, body: form }));
    expect(g.status).toBe(201);
    const id = (await g.json()).tanda.fijados[0].id as string;
    // M4: vista previa con su token de un solo uso y luego publicar con él.
    const vp = await vistaPublicarRuta.POST(peticion("POST", "/api/fijados/publicar/vista-previa", { cookie, cuerpo: { ids: [id], cuenta_social_id: CUENTA_MATEO } }));
    expect(vp.status, await vp.clone().text()).toBe(200);
    const { token_confirmacion } = await vp.json();
    const p = await publicarRuta.POST(peticion("POST", "/api/fijados/publicar", { cookie, cuerpo: { confirmar: true, token_confirmacion } }));
    expect(p.status, await p.clone().text()).toBe(200);
    const pub = (await p.json()).fijados[0];
    // P4-3: la semilla tiene una publicación de esta cuenta con hora now(); por la regla de 30 min el fijado sale programado.
    expect(pub.estado).toBe("en_zernio");
    expect(Date.parse(pub.publicada_en) - Date.now()).toBeGreaterThan(30 * 60_000);
    publicadas.push(id);
    const v = await vaciarBandeja(db, (await tokenCentralDe(tokenLocal))!);
    expect(db.prepare("SELECT tabla, ultimo_error FROM bandeja_central").all()).toEqual([]);
    expect(v.fallidas).toBe(0);
    const { data } = await sb.from("publicacion").select("id, cliente_id, persona_id, cuenta_social_id, version_id, tipo, estado, zernio_post_id").eq("id", id);
    expect(data).toEqual([{ id, cliente_id: HUGO, persona_id: MATEO.id, cuenta_social_id: CUENTA_MATEO, version_id: id, tipo: "fijado", estado: "pendiente", zernio_post_id: pub.zernio_post_id }]); // S2-2: «publicada» la pone metricas-hora al verla en Zernio
  });
});
