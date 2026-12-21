// C2 · GET /api/central/hoy: la vista «Hoy» del clipper (hoyClipper() de la maqueta) con el doble del central.
// El doble no aplica RLS (eso se prueba en central/): aquí, lo que junta y decide la app.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type Database from "better-sqlite3";
import type { SupabaseClient } from "@supabase/supabase-js";
import { prepararApp, peticion, cookieDe } from "../ayuda";
import { DobleCentral, MATEO, ANA, ID_HUGO, activarModoCentral, desactivarModoCentral } from "../doble-central";
import { fijarFabricaCentral } from "@/lib/central/cliente";
import { mesesRecientes } from "@/lib/pagos-ui";
import * as sesion from "@/app/api/sesion/route";
import * as hoy from "@/app/api/central/hoy/route";

let doble: DobleCentral;
let db: Database.Database;
let rpcs: { nombre: string; args: Record<string, unknown> }[];
let publicaciones: Record<string, unknown>[];
const [MES, ANTERIOR] = mesesRecientes(new Date(), 2);

beforeEach(() => {
  db = prepararApp().db;
  activarModoCentral();
  doble = new DobleCentral();
  fijarFabricaCentral((t) => {
    const c = doble.clienteCon(t) as unknown as { rpc: (n: string, a?: Record<string, unknown>) => Promise<unknown> };
    const original = c.rpc;
    c.rpc = async (nombre: string, args: Record<string, unknown> = {}) => {
      if (!["calcular_pagos", "metas_hoy", "metricas_por"].includes(nombre)) return original(nombre, args);
      rpcs.push({ nombre, args });
      if (nombre === "metas_hoy") return { data: [{ clips: 3, trials: 4, meta_clips: 5, meta_trials: 10 }], error: null };
      if (nombre === "metricas_por") return { data: args.por === "publicacion" ? publicaciones : [], error: null };
      return { data: null, error: null };
    };
    return c as unknown as SupabaseClient;
  });
  rpcs = [];
  publicaciones = [];
  for (const u of [MATEO, ANA]) doble.usuario(u);
  doble.cliente(ID_HUGO, "Hugo · Digital Guidance");
  doble.membresia(MATEO.id, ID_HUGO, "clipper");
  doble.membresia(ANA.id, ID_HUGO, "usuario");
  doble.poner("ajuste_global", { id: "global", tarifa_por_mil: 1, umbral_pegando: 10000, meta_clips_dia: 5, meta_trials_dia: 10, ubicacion_modo: "por_cuenta", trials_cuentan_pago: true });
  doble.poner("pago_mes", { id: "P1", cliente_id: ID_HUGO, clipper_id: MATEO.id, mes: MES, vistas: 98500, publicaciones: 9, tarifa_por_mil: 1, importe: 98.5, estado: "abierto" });
  doble.poner("pago_mes", { id: "P0", cliente_id: ID_HUGO, clipper_id: MATEO.id, mes: ANTERIOR, vistas: 73500, publicaciones: 7, tarifa_por_mil: 1, importe: 73.5, estado: "pagado" });
  for (const [id, red, usuario] of [["C1", "instagram", "mateo.ig"], ["C2", "tiktok", "mateo.tt"]])
    doble.poner("cuenta_social", { id, cliente_id: ID_HUGO, clipper_id: MATEO.id, red, usuario, compartida: false });
  doble.poner("onboarding_progreso", { id: MATEO.id, persona_id: MATEO.id, plataforma: "mac", hechos: ["ffmpeg", "claude", "codex", "zernio", "drive", "cuentas"], pospuesto: false });
  const envio = (id: string, estado: string, creado_en: string) =>
    doble.poner("envio_revision", { id, cliente_id: ID_HUGO, clipper_id: MATEO.id, cuenta_social_id: "C1", version_ids: ["V-" + id], enlace_drive: "https://drive.google.com/x", tipo: "trial", estado, comentario: null, creado_en });
  envio("E1", "pendiente", "2026-12-15T09:00:00Z");
  envio("E2", "cambios", "2026-12-14T09:00:00Z");
  envio("E3", "aprobado", "2026-12-13T09:00:00Z");
  envio("E4", "aprobado", "2026-12-12T09:00:00Z");
});

afterEach(() => {
  fijarFabricaCentral(null);
  desactivarModoCentral();
});

async function entrar(u: { email: string; contrasena: string }): Promise<string> {
  const r = await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: u.email, contrasena: u.contrasena } }));
  expect([200, 201]).toContain(r.status);
  return cookieDe(r);
}

const pub = (clave: string, tipo: string, publicada_en: string, vistas: number, red = "instagram") => ({
  clave, nombre: "mateo.ig", red, tipo, publicada_en, publicados: 1, vistas, likes: 0, comentarios: 0, compartidos: 0,
});

describe("GET /api/central/hoy", () => {
  it("junta metas de hoy, mes, estado y últimos clips del clipper", async () => {
    publicaciones = [pub("PUB-1", "trial", "2026-12-14T12:00:00Z", 4120), pub("PUB-2", "normal", "2026-12-13T12:00:00Z", 11300, "tiktok")];
    const cookie = await entrar(MATEO);
    const r = await hoy.GET(peticion("GET", "/api/central/hoy?zona=Europe/Madrid", { cookie }));
    expect(r.status).toBe(200);
    const d = await r.json();
    expect(d.metas).toEqual({ clips: 3, trials: 4, meta_clips: 5, meta_trials: 10 });
    expect(rpcs.find((x) => x.nombre === "metas_hoy")?.args).toEqual({ persona: MATEO.id, zona: "Europe/Madrid" });
    expect(d.mes).toEqual({ mes: MES, vistas: 98500, importe: 98.5, tarifa: 1, vistas_anterior: 73500 });
    expect(d.estado).toEqual({ en_prueba: true, onboarding_hecho: true, cuentas: 2, aprobados: 2 });
    // Publicados y envíos aún sin aprobar, del más nuevo al más viejo; los aprobados ya son (o serán) publicaciones.
    expect(d.clips.map((c: { id: string; estado: string }) => [c.id, c.estado])).toEqual([
      ["E1", "revision"],
      ["PUB-1", "trial"],
      ["E2", "cambios"],
      ["PUB-2", "publicado"],
    ]);
    expect(d.clips[1]).toMatchObject({ cuenta: "mateo.ig", red: "instagram", vistas: 4120 });
    expect(d.clips[0]).toMatchObject({ cuenta: "mateo.ig", red: "instagram", vistas: null });
  });

  it("como mucho 5 clips", async () => {
    publicaciones = Array.from({ length: 8 }, (_, i) => pub(`PUB-${i}`, "trial", `2026-12-0${i + 1}T12:00:00Z`, i));
    const cookie = await entrar(MATEO);
    expect((await (await hoy.GET(peticion("GET", "/api/central/hoy", { cookie }))).json()).clips).toHaveLength(5);
  });

  it("con el check, en_prueba es false; sin pago del mes pasado, vistas_anterior es 0", async () => {
    doble.tabla("membresia").get(`m-${MATEO.id}-${ID_HUGO}`)!.en_prueba = false;
    doble.tabla("pago_mes").delete("P0");
    const cookie = await entrar(MATEO);
    const d = await (await hoy.GET(peticion("GET", "/api/central/hoy", { cookie }))).json();
    expect(d.estado.en_prueba).toBe(false);
    expect(d.mes.vistas_anterior).toBe(0);
  });

  it("una zona rara se cambia por UTC", async () => {
    const cookie = await entrar(MATEO);
    await hoy.GET(peticion("GET", "/api/central/hoy?zona=%3Bdrop", { cookie }));
    expect(rpcs.find((x) => x.nombre === "metas_hoy")?.args.zona).toBe("UTC");
  });

  it("el título y la versión (foto del gancho) salen de la versión de este equipo si la tiene", async () => {
    const cookie = await entrar(MATEO);
    const marca = (db.prepare("SELECT id FROM marca WHERE id = ?").get(ID_HUGO) as { id: string } | undefined)?.id;
    const persona = (db.prepare("SELECT id FROM persona LIMIT 1").get() as { id: string } | undefined)?.id;
    expect(marca && persona).toBeTruthy();
    const T = new Date().toISOString();
    db.prepare("INSERT INTO bruto (id, marca_id, persona_id, origen, creado_en, actualizado_en) VALUES ('B1', ?, ?, 'archivo', ?, ?)").run(marca, persona, T, T);
    db.prepare("INSERT INTO clip (id, marca_id, persona_id, bruto_id, inicio_s, fin_s, creado_en, actualizado_en) VALUES ('K1', ?, ?, 'B1', 0, 30, ?, ?)").run(marca, persona, T, T);
    db.prepare("INSERT INTO version (id, marca_id, persona_id, clip_id, formato, gancho, limpio, creado_en, actualizado_en) VALUES ('V-E1', ?, ?, 'K1', 'base', 'El error que te frena', 1, ?, ?)").run(marca, persona, T, T);
    db.prepare("INSERT INTO cuenta_social (id, marca_id, persona_id, red, usuario, creado_en, actualizado_en) VALUES ('CS1', ?, ?, 'instagram', 'mateo.ig', ?, ?)").run(marca, persona, T, T);
    db.prepare("INSERT INTO publicacion (id, marca_id, persona_id, version_id, cuenta_social_id, tipo, estado, publicada_en, creado_en, actualizado_en) VALUES ('PUB-1', ?, ?, 'V-E1', 'CS1', 'trial', 'publicada', ?, ?, ?)").run(marca, persona, T, T, T);
    publicaciones = [pub("PUB-1", "trial", "2026-12-14T12:00:00Z", 4120), pub("PUB-2", "normal", "2026-12-13T12:00:00Z", 11300)];
    const d = await (await hoy.GET(peticion("GET", "/api/central/hoy", { cookie }))).json();
    const clip = (id: string) => d.clips.find((c: { id: string }) => c.id === id);
    expect(clip("E1").titulo).toBe("El error que te frena");
    expect(clip("E2").titulo).toBeNull();
    // La foto del gancho: la versión, solo si está en este equipo (si no, sin foto y sin 404).
    expect(clip("E1").version_id).toBe("V-E1");
    expect(clip("E2").version_id).toBeNull();
    expect(clip("PUB-1")).toMatchObject({ version_id: "V-E1", titulo: "El error que te frena" });
    expect(clip("PUB-2").version_id).toBeNull();
  });

  it("otro rol: 403 y no pregunta al central", async () => {
    const cookie = await entrar(ANA);
    expect((await hoy.GET(peticion("GET", "/api/central/hoy", { cookie }))).status).toBe(403);
    expect(rpcs).toEqual([]);
  });

  it("sin sesión: 401", async () => {
    expect((await hoy.GET(peticion("GET", "/api/central/hoy"))).status).toBe(401);
  });
});
