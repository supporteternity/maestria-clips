// R5 · 2b (T6, 20261218001100_pasar_al_feed.sql): /trials en modo central. «Al feed» llama a `pasar_al_feed` del
// central (solo superadmin, admin y director) y la lista lee los Trial del cliente en el central (con la RLS), para
// que el director vea también los de sus clippers. Doble del central: nunca el de verdad.
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import type Database from "better-sqlite3";
import type { SupabaseClient } from "@supabase/supabase-js";
import { prepararApp, peticion } from "../ayuda";
import { DobleCentral, MATEO, FERNANDO, ID_HUGO, activarModoCentral, desactivarModoCentral } from "../doble-central";
import { crearCuenta, crearVersion, entrarComo, type Ids } from "../central-fixtura";
import { fijarFabricaCentral } from "@/lib/central/cliente";
import { olvidarTokens } from "@/lib/confirmacion";
import { reiniciarLimites } from "@/lib/limite";
import * as rutaTrials from "@/app/api/trials/route";
import * as rutaAlFeed from "@/app/api/trials/al-feed/route";

let db: Database.Database;
let datos: string;
let doble: DobleCentral;
let rpcs: { nombre: string; args: Record<string, unknown> }[];
let respuestaFeed: { data: unknown; error: { message: string; code: string } | null };

const NAVARRO = { id: "6b1d2a3c-0000-4000-8000-00000000000d", email: "navarro@prueba.local", contrasena: "prueba-1234" };
const hace = (h: number) => new Date(Date.now() - h * 3600_000).toISOString();
const CUENTA_MATEO = "01JCUENTAHUGOMATEO0000000";
const TRIAL_MATEO = "01JPUBTRIALMATEO000000000";

beforeEach(() => {
  ({ db, datos } = prepararApp());
  process.env.MCLIPS_SIMULAR = "1";
  olvidarTokens();
  reiniciarLimites();
  activarModoCentral();
  rpcs = [];
  respuestaFeed = { data: "2026-12-16T10:00:00+00:00", error: null };
  doble = new DobleCentral();
  fijarFabricaCentral((t) => {
    const c = doble.clienteCon(t);
    const rpc = c.rpc.bind(c);
    return {
      ...c,
      from: c.from,
      auth: c.auth,
      rpc: async (nombre: string, args?: Record<string, unknown>) => {
        if (nombre !== "pasar_al_feed") return rpc(nombre as never, args as never);
        rpcs.push({ nombre, args: args ?? {} });
        return respuestaFeed;
      },
    } as unknown as SupabaseClient;
  });
  doble.cliente(ID_HUGO, "Hugo · Digital Guidance");
  for (const [u, rol] of [[NAVARRO, "director"], [MATEO, "clipper"], [FERNANDO, "superadmin"]] as const) {
    doble.usuario(u);
    doble.membresia(u.id, ID_HUGO, rol);
  }
  // Un Trial de Mateo publicado desde OTRO equipo: solo está en el central, con su última lectura y su cuenta.
  doble.poner("publicacion", {
    id: TRIAL_MATEO, cliente_id: ID_HUGO, cuenta_social_id: CUENTA_MATEO, persona_id: MATEO.id, version_id: "01JVERSIONDEOTROEQUIPO0000",
    huella_dhash: "h", tipo: "trial", estado: "publicada", publicada_en: hace(30), al_feed_en: null,
    cuenta_social: { usuario: "hugo.clips.mateo", red: "instagram" },
    metrica: [{ leida_en: hace(2), vistas: 5300, retencion: 0.5, compartidos: 9, comentarios: 4 }],
  });
  // Una programada y un feed del central no son «Trials activos».
  doble.poner("publicacion", { id: "01JPUBPROGRAMADA0000000000", cliente_id: ID_HUGO, cuenta_social_id: CUENTA_MATEO, persona_id: MATEO.id, version_id: "v", huella_dhash: "h", tipo: "trial", estado: "pendiente", publicada_en: hace(-2), al_feed_en: null, cuenta_social: { usuario: "hugo.clips.mateo", red: "instagram" }, metrica: [] });
});

afterEach(() => {
  fijarFabricaCentral(null);
  desactivarModoCentral();
});

async function como(u: { id: string; email: string; contrasena: string }): Promise<{ cookie: string; ids: Ids }> {
  const s = await entrarComo(u);
  return { cookie: s.cookie, ids: { marca_id: ID_HUGO, persona_id: u.id } };
}

describe("GET /api/trials en modo central", () => {
  it("el director ve los Trial del central (también los de otros equipos) con su última lectura; las programadas no", async () => {
    const { cookie } = await como(NAVARRO);
    const r = await rutaTrials.GET(peticion("GET", "/api/trials", { cookie }));
    expect(r.status).toBe(200);
    const j = await r.json();
    const ids = (j.datos ?? j).activos.map((f: { publicacion_id: string }) => f.publicacion_id);
    expect(ids).toContain(TRIAL_MATEO);
    expect(ids).not.toContain("01JPUBPROGRAMADA0000000000");
    const fila = (j.datos ?? j).activos.find((f: { publicacion_id: string }) => f.publicacion_id === TRIAL_MATEO);
    expect(fila).toMatchObject({ usuario: "hugo.clips.mateo", red: "instagram", vistas: 5300, compartidos: 9, comentarios: 4, al_feed_en: null });
    expect((j.datos ?? j).puede_pasar_feed).toBe(true);
  });

  it("front fácil 2c: las programadas del central salen en «pendientes» y «por subir» son las versiones locales sin subir", async () => {
    const { cookie, ids } = await como(NAVARRO);
    const libre = crearVersion(db, datos, ids).version;
    // Una versión local que el central ya tiene publicada (desde otro ordenador) no está «por subir».
    const enCentral = crearVersion(db, datos, ids).version;
    doble.tabla("publicacion").get(TRIAL_MATEO)!.version_id = enCentral;
    const j = await (await rutaTrials.GET(peticion("GET", "/api/trials", { cookie }))).json();
    const d = j.datos ?? j;
    expect(d.pendientes.map((f: { publicacion_id: string }) => f.publicacion_id)).toEqual(["01JPUBPROGRAMADA0000000000"]);
    expect(d.pendientes[0]).toMatchObject({ usuario: "hugo.clips.mateo", red: "instagram" });
    const porSubir = d.por_subir.map((v: { version_id: string }) => v.version_id);
    expect(porSubir).toContain(libre);
    expect(porSubir).not.toContain(enCentral);
  });

  it("un Trial pasado al feed en el central deja «Trials activos» aunque en local siga sin marcar", async () => {
    const { cookie, ids } = await como(NAVARRO);
    const cuenta = crearCuenta(db, ids, "hugo.clips.mateo", CUENTA_MATEO);
    const { version } = crearVersion(db, datos, ids);
    const t = hace(30);
    db.prepare(
      "INSERT INTO publicacion (id, marca_id, persona_id, version_id, cuenta_social_id, tipo, estado, zernio_post_id, publicada_en, creado_en, actualizado_en) VALUES (?, ?, ?, ?, ?, 'trial', 'publicada', 'zp', ?, ?, ?)",
    ).run(TRIAL_MATEO, ids.marca_id, ids.persona_id, version, cuenta, t, t, t);
    doble.tabla("publicacion").get(TRIAL_MATEO)!.al_feed_en = hace(1);
    const j = await (await rutaTrials.GET(peticion("GET", "/api/trials", { cookie }))).json();
    expect((j.datos ?? j).activos.map((f: { publicacion_id: string }) => f.publicacion_id)).not.toContain(TRIAL_MATEO);
  });
});

describe("POST /api/trials/al-feed en modo central", () => {
  it("el director lo pasa con pasar_al_feed del central y la app guarda la hora que da el central", async () => {
    const { cookie, ids } = await como(NAVARRO);
    const cuenta = crearCuenta(db, ids, "hugo.clips.mateo", CUENTA_MATEO);
    const { version } = crearVersion(db, datos, ids);
    const t = hace(30);
    db.prepare(
      "INSERT INTO publicacion (id, marca_id, persona_id, version_id, cuenta_social_id, tipo, estado, zernio_post_id, publicada_en, creado_en, actualizado_en) VALUES (?, ?, ?, ?, ?, 'trial', 'publicada', 'zp', ?, ?, ?)",
    ).run(TRIAL_MATEO, ids.marca_id, ids.persona_id, version, cuenta, t, t, t);
    const r = await rutaAlFeed.POST(peticion("POST", "/api/trials/al-feed", { cookie, cuerpo: { publicacion_id: TRIAL_MATEO } }));
    expect(r.status).toBe(200);
    expect(rpcs).toEqual([{ nombre: "pasar_al_feed", args: { publicacion: TRIAL_MATEO } }]);
    const j = await r.json();
    expect(new Date((j.datos ?? j).al_feed_en).toISOString()).toBe("2026-12-16T10:00:00.000Z");
    const local = db.prepare("SELECT al_feed_en FROM publicacion WHERE id = ?").get(TRIAL_MATEO) as { al_feed_en: string | null };
    expect(local.al_feed_en).not.toBeNull();
  });

  it("vale aunque la publicación solo esté en el central (de otro equipo)", async () => {
    const { cookie } = await como(FERNANDO);
    const r = await rutaAlFeed.POST(peticion("POST", "/api/trials/al-feed", { cookie, cuerpo: { publicacion_id: TRIAL_MATEO } }));
    expect(r.status).toBe(200);
    expect(rpcs).toHaveLength(1);
  });

  it("un clipper no puede (403, sin llamar al central)", async () => {
    const { cookie } = await como(MATEO);
    const r = await rutaAlFeed.POST(peticion("POST", "/api/trials/al-feed", { cookie, cuerpo: { publicacion_id: TRIAL_MATEO } }));
    expect(r.status).toBe(403);
    expect(rpcs).toHaveLength(0);
  });

  it("traduce los errores del central: 42501 → 403, 22023 → 409 no_es_trial, P0002 → 404", async () => {
    const { cookie } = await como(NAVARRO);
    const pedir = () => rutaAlFeed.POST(peticion("POST", "/api/trials/al-feed", { cookie, cuerpo: { publicacion_id: TRIAL_MATEO } }));
    respuestaFeed = { data: null, error: { message: "Solo superadmin, admin o director", code: "42501" } };
    expect((await pedir()).status).toBe(403);
    respuestaFeed = { data: null, error: { message: "Solo un trial publicado", code: "22023" } };
    const r = await pedir();
    expect(r.status).toBe(409);
    expect((await r.json()).error.codigo).toBe("no_es_trial");
    respuestaFeed = { data: null, error: { message: "No existe esa publicación", code: "P0002" } };
    expect((await pedir()).status).toBe(404);
  });
});
