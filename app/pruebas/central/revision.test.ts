// F4a · de punta a punta contra el central LOCAL (V2-FR-029–031): un clipper en prueba envía, el director pide cambios,
// luego aprueba (los encargos los hace la app del clipper, Zernio simulado) y da el check; con el check, el clipper
// publica sin revisión. Y un bruto compartido por el usuario lo baja el clipper con el motor descargar (simulado).
// Se salta sin MCLIPS_CENTRAL_URL. Cómo se ejecuta (desde la raíz del worktree, con el candado):
//   bash central/scripts/candado.sh bash -c 'cd central && supabase db reset && cd ../app && eval "$(cd ../central && supabase status -o env | sed -n "s/^API_URL=/export MCLIPS_CENTRAL_URL=/p; s/^ANON_KEY=/export MCLIPS_CENTRAL_ANON=/p")" && npx vitest run pruebas/central/revision.test.ts'
import { execFileSync } from "node:child_process";
import path from "node:path";
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type Database from "better-sqlite3";
import { prepararApp, peticion, params } from "../ayuda";
import { crearCuenta, crearVersion, entrarComo } from "../central-fixtura";
import { atenderEncargos } from "@/lib/central/encargos";
import { tokenCentralDe } from "@/lib/central/sesion-central";
import { olvidarTokens } from "@/lib/confirmacion";
import { reiniciarLimites } from "@/lib/limite";
import { colaDeLaApp } from "@/lib/trabajos";
import * as revision from "@/app/api/central/revision/route";
import * as revisar from "@/app/api/central/revision/[id]/route";
import * as brutosEnlace from "@/app/api/central/brutos-enlace/route";
import * as brutos from "@/app/api/brutos/route";
import * as clientesRuta from "@/app/api/central/clientes/route";

/** D3-3 (central 20261224000300): tomar_encargos da uno cada vez; atiende pasada tras pasada hasta vaciar. */
async function atenderTodos(db: Database.Database, token: string): Promise<number> {
  let total = 0;
  for (let n = await atenderEncargos(db, token); n > 0; n = await atenderEncargos(db, token)) total += n;
  return total;
}

const URL_CENTRAL = process.env.MCLIPS_CENTRAL_URL;
const ANON = process.env.MCLIPS_CENTRAL_ANON;
const CARPETA_CENTRAL = path.resolve(__dirname, "../../../central");
const HUGO = "01JCJ0HN000000000000000000";
const CUENTA_MATEO = "01JCUENTAHUGOMATEO0000000";
const CONTRASENA = "prueba-1234";
const MATEO = { id: "00000000-0000-4000-a000-000000000005", email: "mateo@prueba.local", contrasena: CONTRASENA };
const NAVARRO = { email: "navarro@prueba.local", contrasena: CONTRASENA };
const HUGO_ID = "00000000-0000-4000-a000-000000000008";
const HUGO_U = { email: "hugo@prueba.local", contrasena: CONTRASENA };
const DRIVE = "https://drive.google.com/drive/folders/mateo-revision";
const YOUTUBE = "https://www.youtube.com/watch?v=revisionF4a";

function servicio(): SupabaseClient {
  if (!/^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(URL_CENTRAL ?? "")) throw new Error(`Solo contra el local, no contra ${URL_CENTRAL}`);
  const salida = execFileSync("supabase", ["status", "-o", "env", "--workdir", CARPETA_CENTRAL], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  const clave = /^SERVICE_ROLE_KEY="?([^"\n]+)"?$/m.exec(salida)?.[1];
  if (!clave) throw new Error("supabase status no da SERVICE_ROLE_KEY: ¿está arrancado el local?");
  return createClient(URL_CENTRAL!, clave, { auth: { persistSession: false, autoRefreshToken: false } });
}

describe.skipIf(!URL_CENTRAL || !ANON)("Revisión y brutos compartidos contra el central local (F4a)", () => {
  let sb: SupabaseClient;
  let db: Database.Database;
  let datos: string;
  let mateo: { cookie: string; tokenLocal: string };
  let navarro: { cookie: string };
  let versiones: string[];
  const envios: string[] = [];
  let clienteBrutos: string | null = null;

  const get = async (cookie: string) => (await revision.GET(peticion("GET", "/api/central/revision", { cookie }))).json();
  const enviar = async () => {
    const r = await revision.POST(peticion("POST", "/api/central/revision", { cookie: mateo.cookie, cuerpo: { cuenta_social_id: CUENTA_MATEO, version_ids: versiones, enlace_drive: DRIVE } }));
    expect(r.status).toBe(201);
    const id = (await r.json()).envio.id as string;
    envios.push(id);
    return id;
  };
  const accion = (cookie: string, id: string, cuerpo: Record<string, unknown>) =>
    revisar.POST(peticion("POST", `/api/central/revision/${id}`, { cookie, cuerpo }), params({ id }));

  beforeAll(async () => {
    sb = servicio();
    await sb.from("membresia").update({ en_prueba: true }).eq("persona_id", MATEO.id).eq("cliente_id", HUGO);
    ({ db, datos } = prepararApp());
    olvidarTokens();
    reiniciarLimites();
    mateo = await entrarComo(MATEO);
    navarro = await entrarComo(NAVARRO);
    const ids = { marca_id: HUGO, persona_id: MATEO.id };
    crearCuenta(db, ids, "mateo_hugo", CUENTA_MATEO);
    versiones = Array.from({ length: 5 }, () => crearVersion(db, datos, ids).version);
  });

  afterAll(async () => {
    if (!sb) return;
    if (db) await colaDeLaApp(db).esperarVacia();
    if (envios.length) {
      await sb.from("encargo").delete().in("datos->>envio_id", envios);
      await sb.from("envio_revision").delete().in("id", envios);
    }
    await sb.from("bruto_enlace").delete().eq("url", YOUTUBE);
    if (clienteBrutos) await sb.from("cliente").delete().eq("id", clienteBrutos);
    await sb.from("membresia").update({ en_prueba: true }).eq("persona_id", MATEO.id).eq("cliente_id", HUGO);
  });

  it("mateo (en prueba) no publica directo: envía 5 versiones y aparece en la Revisión de navarro con «Ver en Drive»", async () => {
    const antes = await get(mateo.cookie);
    expect(antes).toMatchObject({ rol: "clipper", en_prueba: true, puede_publicar: false, puede_enviar: true, puede_revisar: false });
    const id = await enviar();
    const p = await get(navarro.cookie);
    expect(p.puede_revisar).toBe(true);
    const visto = p.cola.find((e: { id: string }) => e.id === id);
    expect(visto).toMatchObject({ clipper: { id: MATEO.id, en_prueba: true }, enlace_drive: DRIVE, estado: "pendiente", version_ids: versiones });
    expect(visto.cuenta).toMatchObject({ id: CUENTA_MATEO });
  });

  it("«Pedir cambios» con comentario: mateo lo ve y sale de la cola", async () => {
    const id = envios[0];
    expect((await accion(navarro.cookie, id, { accion: "cambios", comentario: "Sube el volumen de la v2" })).status).toBe(200);
    const m = await get(mateo.cookie);
    expect(m.mios.find((e: { id: string }) => e.id === id)).toMatchObject({ estado: "cambios", comentario: "Sube el volumen de la v2" });
    expect((await get(navarro.cookie)).cola.some((e: { id: string }) => e.id === id)).toBe(false);
  });

  it("mateo no puede aprobar su propio envío (403 del central)", async () => {
    const id = await enviar();
    const r = await accion(mateo.cookie, id, { accion: "aprobar" });
    expect(r.status).toBe(403);
    expect((await r.json()).error.codigo).toBe("sin_permiso");
  });

  it("«Aprobar y publicar» crea 5 encargos para mateo, y su app los hace (Zernio simulado)", async () => {
    const id = envios[1];
    // La semilla deja una publicación de mateo en esta cuenta a la hora del db reset: se mueve a hace 2 h para que el
    // 1.º encargo salga ya (con una subida reciente, el central también lo programa: central/pruebas/revision.test.ts).
    const semilla = await sb.from("publicacion").update({ publicada_en: new Date(Date.now() - 2 * 3_600_000).toISOString() }).eq("id", "01JPUBHUGOMATEO000000000");
    expect(semilla.error).toBeNull();
    const r = await accion(navarro.cookie, id, { accion: "aprobar" });
    expect(r.status).toBe(200);
    expect((await r.json()).encargos).toBe(5);
    const { data: creados } = await sb.from("encargo").select("ejecuta, tipo, datos").eq("datos->>envio_id", id);
    expect(creados).toHaveLength(5);
    expect(creados!.every((e) => e.ejecuta === MATEO.id && e.tipo === "publicar")).toBe(true);
    const token = (await tokenCentralDe(mateo.tokenLocal))!;
    expect(await atenderTodos(db, token)).toBe(5);
    const { data } = await sb.from("encargo").select("estado, resultado, datos").eq("datos->>envio_id", id);
    // B3: el central los escalona (el 1.º ya, cada siguiente 30–45 min después del anterior) y la regla FR-031 mira la
    // hora de publicación: los 5 se publican, el 1.º ya y los demás programados en Zernio. Ninguno fallido.
    const orden = data!.slice().sort((a, b) => String(a.datos.programada_para ?? "").localeCompare(String(b.datos.programada_para ?? "")));
    expect(orden[0].datos.programada_para).toBeUndefined();
    const horas = orden.slice(1).map((e) => new Date(String(e.datos.programada_para)).getTime());
    for (let i = 1; i < horas.length; i++) {
      expect((horas[i] - horas[i - 1]) / 60_000).toBeGreaterThanOrEqual(30);
      expect((horas[i] - horas[i - 1]) / 60_000).toBeLessThanOrEqual(45);
    }
    expect(data!.map((e) => e.estado), JSON.stringify(orden.map((e) => [e.datos.programada_para, e.resultado]))).toEqual(Array(5).fill("hecho"));
    for (const e of data!) expect((e.resultado as { zernio_post_id?: string }).zernio_post_id).toBeTruthy();
    expect(orden.map((e) => (e.resultado as { estado: string }).estado)).toEqual(["publicada", "pendiente", "pendiente", "pendiente", "pendiente"]);
  });

  it("«Dar el check»: mateo deja de estar en prueba y ya publica sin revisión", async () => {
    const id = await enviar();
    expect((await accion(navarro.cookie, id, { accion: "check" })).status).toBe(200);
    const m = await get(mateo.cookie);
    expect(m).toMatchObject({ en_prueba: false, puede_publicar: true, puede_enviar: false });
  });

  it("hugo (usuario) pega un enlace de YouTube; mateo lo ve en «Brutos del cliente» y lo baja con el motor descargar (simulado)", async () => {
    // Cliente con id ULID de 26 (los de la semilla tienen 27 y el contrato de los motores los rechaza): mateo clipper, hugo usuario.
    const { data: cli, error } = await sb.from("cliente").insert({ nombre: "F4a brutos" }).select("id").single();
    expect(error).toBeNull();
    clienteBrutos = cli!.id as string;
    const m = await sb.from("membresia").insert([
      { persona_id: MATEO.id, cliente_id: clienteBrutos, rol: "clipper" },
      { persona_id: HUGO_ID, cliente_id: clienteBrutos, rol: "usuario" },
    ]);
    expect(m.error).toBeNull();
    const hugo = await entrarComo(HUGO_U);
    for (const cookie of [hugo.cookie, mateo.cookie]) {
      expect((await clientesRuta.PUT(peticion("PUT", "/api/central/clientes", { cookie, cuerpo: { cliente_id: clienteBrutos } }))).status).toBe(200);
    }
    const r = await brutosEnlace.POST(peticion("POST", "/api/central/brutos-enlace", { cookie: hugo.cookie, cuerpo: { url: YOUTUBE, titulo: "Directo del martes" } }));
    expect(r.status).toBe(201);
    const lista = await (await brutosEnlace.GET(peticion("GET", "/api/central/brutos-enlace", { cookie: mateo.cookie }))).json();
    // El clipper no lee la ficha de otras personas (RLS de persona): «de» queda vacío y la pantalla no lo pinta.
    expect(lista.brutos).toEqual([expect.objectContaining({ url: YOUTUBE, titulo: "Directo del martes", de: "" })]);
    const d = await brutos.POST(peticion("POST", "/api/brutos", { cookie: mateo.cookie, cuerpo: { url: lista.brutos[0].url } }));
    expect(d.status).toBe(202);
    const { trabajo_id } = await d.json();
    await colaDeLaApp(db).esperarVacia();
    const t = db.prepare("SELECT tipo, estado FROM trabajo WHERE id = ?").get(trabajo_id);
    expect(t, JSON.stringify(db.prepare("SELECT resultado_json FROM trabajo WHERE id = ?").get(trabajo_id))).toEqual({ tipo: "descargar", estado: "hecho" });
    expect(db.prepare("SELECT url FROM bruto WHERE marca_id = ? AND url = ?").get(clienteBrutos, YOUTUBE)).toEqual({ url: YOUTUBE });
  }, 120_000);
});
