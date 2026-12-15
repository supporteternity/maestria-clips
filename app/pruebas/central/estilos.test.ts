// F7 (V2-FR-060) contra el central LOCAL: publicarEstilo sube la carpeta validada al Storage «estilos» y deja su ficha en
// estilo_publicado; sincronizarEstilos baja a cada equipo los que le tocan por cliente y rol. Se salta sin MCLIPS_CENTRAL_URL.
// Cómo se ejecuta (dentro del candado, con el db reset en el mismo comando):
//   bash central/scripts/candado.sh bash -c 'cd central && supabase db reset && cd ../app && eval "$(cd ../central && supabase status -o env | sed -n "s/^API_URL=/export MCLIPS_CENTRAL_URL=/p; s/^ANON_KEY=/export MCLIPS_CENTRAL_ANON=/p")" && npx vitest run pruebas/central/estilos.test.ts'
// Cada «equipo» es una base local en memoria con su carpeta de datos (navarro, mateo y ana).
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type Database from "better-sqlite3";
import { baseDePrueba } from "../ayuda";
import { asegurarMarcaLocal } from "@/lib/central/clientes";
import { publicarEstilo, sincronizarEstilos } from "@/lib/estilos-central";
import { estilosDelMenu } from "@/lib/estilos-menu";
import { ErrorApiLocal } from "@/lib/api";

const URL_CENTRAL = process.env.MCLIPS_CENTRAL_URL;
const ANON = process.env.MCLIPS_CENTRAL_ANON;
const CARPETA_CENTRAL = path.resolve(__dirname, "../../../central");
const HUGO = "01JCJ0HN000000000000000000";
const CRIS = "01JCCR1S000000000000000000";
const CONTRASENA = "prueba-1234";
const PERSONAS = {
  fernando: { id: "00000000-0000-4000-a000-000000000001", email: "fernando@prueba.local" },
  navarro: { id: "00000000-0000-4000-a000-000000000003", email: "navarro@prueba.local" },
  mateo: { id: "00000000-0000-4000-a000-000000000005", email: "mateo@prueba.local" },
  ana: { id: "00000000-0000-4000-a000-000000000007", email: "ana@prueba.local" },
};
const NOMBRES: Record<string, string> = { [HUGO]: "Hugo · Digital Guidance", [CRIS]: "Fernando Ortiz" };

function servicio(): SupabaseClient {
  if (!/^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(URL_CENTRAL ?? "")) throw new Error(`Solo contra el local, no contra ${URL_CENTRAL}`);
  const salida = execFileSync("supabase", ["status", "-o", "env", "--workdir", CARPETA_CENTRAL], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  const clave = /^SERVICE_ROLE_KEY="?([^"\n]+)"?$/m.exec(salida)?.[1];
  if (!clave) throw new Error("supabase status no da SERVICE_ROLE_KEY");
  return createClient(URL_CENTRAL!, clave, { auth: { persistSession: false, autoRefreshToken: false } });
}

async function tokenDe(email: string): Promise<string> {
  const c = createClient(URL_CENTRAL!, ANON!, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await c.auth.signInWithPassword({ email, password: CONTRASENA });
  if (error || !data.session) throw new Error(`No entra ${email}: ${error?.message}`);
  return data.session.access_token;
}

interface Equipo {
  db: Database.Database;
  datos: string;
  persona_id: string;
  cliente: string;
  token: string;
}

async function equipo(p: { id: string; email: string }, cliente: string): Promise<Equipo> {
  const db = baseDePrueba();
  const ahora = new Date().toISOString();
  db.prepare("INSERT INTO persona (id, email, hash_contrasena, hash_recuperacion, creado_en, actualizado_en) VALUES (?, ?, 'central', 'central', ?, ?)").run(p.id, p.email, ahora, ahora);
  asegurarMarcaLocal(db, { id: cliente, nombre: NOMBRES[cliente] });
  return { db, datos: fs.mkdtempSync(path.join(os.tmpdir(), "mclips-f7-")), persona_id: p.id, cliente, token: await tokenDe(p.email) };
}

/** Lo que hace la app con el equipo activo: su base y su carpeta de datos. */
function en<T>(e: Equipo, f: () => Promise<T>): Promise<T> {
  process.env.MCLIPS_DATOS = e.datos;
  return f();
}

/** Estilo local validado con su carpeta (spec, transcripción y una muestra que no se publica). */
function estiloLocal(e: Equipo, nombre: string, spec: string = JSON.stringify({ brand: { accent: "#2b59d1" } })): string {
  const id = `01JF7${Date.now()}${Math.floor(Math.random() * 1e6)}`.slice(0, 26).padEnd(26, "0");
  const dir = path.join(e.datos, "estilos", id);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "spec.json"), spec);
  fs.writeFileSync(path.join(dir, "transcripcion.json"), JSON.stringify({ palabras: [{ texto: "hola", inicio: 0, fin: 0.5 }] }));
  fs.writeFileSync(path.join(dir, "muestra.mp4"), Buffer.alloc(2048));
  const ahora = new Date().toISOString();
  e.db.prepare(
    "INSERT INTO estilo (id, marca_id, persona_id, nombre, carpeta, motor, estado, validado_en, creado_en, actualizado_en, carpeta_menu) VALUES (?, ?, ?, ?, ?, 'reelkit', 'validado', ?, ?, ?, 'Talking head')",
  ).run(id, e.cliente, e.persona_id, nombre, `estilos/${id}`, ahora, ahora, ahora);
  return id;
}

const nombresDelMenu = (e: Equipo) => {
  process.env.MCLIPS_DATOS = e.datos; // el menú se mira en el equipo de esa persona
  return estilosDelMenu(e.db, e.cliente).map((x) => x.nombre);
};

describe.skipIf(!URL_CENTRAL || !ANON)("estilos compartidos con el central local (F7)", () => {
  let sb: SupabaseClient;
  let navarro: Equipo;
  let mateo: Equipo;
  let ana: Equipo;
  let fernando: Equipo;
  const sufijo = String(Date.now()).slice(-6);

  beforeAll(async () => {
    sb = servicio();
    navarro = await equipo(PERSONAS.navarro, HUGO);
    mateo = await equipo(PERSONAS.mateo, HUGO);
    ana = await equipo(PERSONAS.ana, CRIS);
    fernando = await equipo(PERSONAS.fernando, CRIS);
  });

  afterAll(async () => {
    if (!sb) return;
    const { data } = await sb.from("estilo_publicado").select("id, ruta_storage").like("nombre", `%${sufijo}%`);
    for (const f of data ?? []) {
      const { data: lista } = await sb.storage.from("estilos").list(f.ruta_storage);
      const { data: capturas } = await sb.storage.from("estilos").list(`${f.ruta_storage}/capturas`);
      const rutas = [...(lista ?? []).filter((x) => x.id).map((x) => `${f.ruta_storage}/${x.name}`), ...(capturas ?? []).map((x) => `${f.ruta_storage}/capturas/${x.name}`)];
      if (rutas.length) await sb.storage.from("estilos").remove(rutas);
      await sb.from("estilo_publicado").delete().eq("id", f.id);
    }
  });

  it("un estilo publicado por navarro para Hugo llega al equipo de mateo y no al de ana", async () => {
    const id = estiloLocal(navarro, `Explosivo ${sufijo}`);
    const r = await en(navarro, () => publicarEstilo(id, { token: navarro.token, ambito: "cliente", db: navarro.db }));
    expect(r.version).toBe(1);
    expect(r.omitidos).toContain("muestra.mp4");
    const { data: fila } = await sb.from("estilo_publicado").select("cliente_id, ambito, carpeta, publicado_por").eq("id", r.id).single();
    expect(fila).toEqual({ cliente_id: HUGO, ambito: "cliente", carpeta: "Clientes/Hugo · Digital Guidance", publicado_por: PERSONAS.navarro.id });
    const { data: subidos } = await sb.storage.from("estilos").list(`${HUGO}/${r.id}/v1`);
    expect((subidos ?? []).map((x) => x.name).sort()).toEqual(["spec.json", "transcripcion.json"]);

    const sm = await en(mateo, () => sincronizarEstilos(mateo.token, HUGO, { db: mateo.db }));
    expect(sm.bajados).toContain(`Explosivo ${sufijo}`);
    expect(nombresDelMenu(mateo)).toContain(`Explosivo ${sufijo}`);
    const local = mateo.db.prepare("SELECT carpeta, carpeta_menu, origen, publicado_version FROM estilo WHERE publicado_id = ?").get(r.id) as Record<string, unknown>;
    expect(local).toMatchObject({ carpeta_menu: "Clientes/Hugo · Digital Guidance", origen: "central", publicado_version: 1 });
    expect(JSON.parse(fs.readFileSync(path.join(mateo.datos, String(local.carpeta), "spec.json"), "utf8"))).toEqual({ brand: { accent: "#2b59d1" } });

    const sa = await en(ana, () => sincronizarEstilos(ana.token, CRIS, { db: ana.db }));
    expect(sa.bajados).not.toContain(`Explosivo ${sufijo}`);
    expect(nombresDelMenu(ana)).not.toContain(`Explosivo ${sufijo}`);
    // ni pidiendo el cliente de Hugo: la RLS no le da nada
    const sa2 = await en(ana, () => sincronizarEstilos(ana.token, HUGO, { db: ana.db }));
    expect(sa2.bajados).toEqual([]);

    // volver a sincronizar sin cambios no baja nada; volver a publicar sube la versión y mateo la baja
    expect((await en(mateo, () => sincronizarEstilos(mateo.token, HUGO, { db: mateo.db }))).bajados).toEqual([]);
    fs.writeFileSync(path.join(navarro.datos, "estilos", id, "spec.json"), JSON.stringify({ brand: { accent: "#000000" } }));
    const r2 = await en(navarro, () => publicarEstilo(id, { token: navarro.token, ambito: "cliente", db: navarro.db }));
    expect(r2).toMatchObject({ id: r.id, version: 2 });
    expect((await en(mateo, () => sincronizarEstilos(mateo.token, HUGO, { db: mateo.db }))).bajados).toEqual([`Explosivo ${sufijo}`]);
    const local2 = mateo.db.prepare("SELECT carpeta, publicado_version FROM estilo WHERE publicado_id = ? AND eliminado_en IS NULL").all(r.id) as { carpeta: string; publicado_version: number }[];
    expect(local2).toHaveLength(1);
    expect(local2[0].publicado_version).toBe(2);
    expect(JSON.parse(fs.readFileSync(path.join(mateo.datos, local2[0].carpeta, "spec.json"), "utf8"))).toEqual({ brand: { accent: "#000000" } });
  });

  it("un estilo roto a propósito no pasa el validador: ni se publica ni sale en el menú", async () => {
    const id = estiloLocal(navarro, `Roto ${sufijo}`, "{ esto no es json");
    expect(nombresDelMenu(navarro)).not.toContain(`Roto ${sufijo}`);
    const e = await en(navarro, () => publicarEstilo(id, { token: navarro.token, ambito: "cliente", db: navarro.db })).catch((x) => x);
    expect(e).toBeInstanceOf(ErrorApiLocal);
    expect((e as ErrorApiLocal).codigo).toBe("estilo_roto");
    const { data } = await sb.from("estilo_publicado").select("id").eq("nombre", `Roto ${sufijo}`);
    expect(data).toEqual([]);
  });

  it("un estilo que llega roto del central no se baja ni sale en el menú", async () => {
    const pubId = `01JF7ROTO${sufijo}`.padEnd(26, "0");
    const ruta = `${HUGO}/${pubId}/v1`;
    await sb.storage.from("estilos").upload(`${ruta}/spec.json`, new Blob(["[1, 2]"], { type: "application/json" }), { contentType: "application/json" });
    const ins = await sb.from("estilo_publicado").insert({ id: pubId, cliente_id: HUGO, ambito: "cliente", nombre: `Llega roto ${sufijo}`, carpeta: "Viral", ruta_storage: ruta, version: 1, publicado_por: PERSONAS.navarro.id });
    expect(ins.error).toBeNull();
    const s = await en(mateo, () => sincronizarEstilos(mateo.token, HUGO, { db: mateo.db }));
    expect(s.rotos.map((x) => x.nombre)).toContain(`Llega roto ${sufijo}`);
    expect(nombresDelMenu(mateo)).not.toContain(`Llega roto ${sufijo}`);
    expect(mateo.db.prepare("SELECT 1 FROM estilo WHERE publicado_id = ?").get(pubId)).toBeUndefined();
  });

  it("global: solo el superadmin publica y llega a los dos clientes; el director no puede", async () => {
    const idP = estiloLocal(navarro, `Global de navarro ${sufijo}`);
    const e = await en(navarro, () => publicarEstilo(idP, { token: navarro.token, ambito: "global", db: navarro.db })).catch((x) => x);
    expect((e as ErrorApiLocal).codigo).toBe("sin_permiso");
    const id = estiloLocal(fernando, `Global ${sufijo}`);
    const r = await en(fernando, () => publicarEstilo(id, { token: fernando.token, ambito: "global", db: fernando.db }));
    const { data: fila } = await sb.from("estilo_publicado").select("cliente_id, ambito, carpeta").eq("id", r.id).single();
    expect(fila).toEqual({ cliente_id: null, ambito: "global", carpeta: "Talking head" });
    await en(mateo, () => sincronizarEstilos(mateo.token, HUGO, { db: mateo.db }));
    await en(ana, () => sincronizarEstilos(ana.token, CRIS, { db: ana.db }));
    expect(nombresDelMenu(mateo)).toContain(`Global ${sufijo}`);
    expect(nombresDelMenu(ana)).toContain(`Global ${sufijo}`);
  });

  it("si el central lo da de baja, desaparece del menú al sincronizar", async () => {
    const id = estiloLocal(navarro, `Temporal ${sufijo}`);
    const r = await en(navarro, () => publicarEstilo(id, { token: navarro.token, ambito: "cliente", db: navarro.db }));
    await en(mateo, () => sincronizarEstilos(mateo.token, HUGO, { db: mateo.db }));
    expect(nombresDelMenu(mateo)).toContain(`Temporal ${sufijo}`);
    await sb.from("estilo_publicado").update({ eliminado_en: new Date().toISOString() }).eq("id", r.id);
    const s = await en(mateo, () => sincronizarEstilos(mateo.token, HUGO, { db: mateo.db }));
    expect(s.quitados).toBe(1);
    expect(nombresDelMenu(mateo)).not.toContain(`Temporal ${sufijo}`);
  });
});
