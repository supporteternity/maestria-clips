// GET /api/reels (diseño 2026-12-14-pantalla-reels): reels publicados con su versión y su última lectura.
import { describe, it, expect, beforeEach } from "vitest";
import { prepararApp, peticion, cookieDe } from "../ayuda";
import * as sesion from "@/app/api/sesion/route";
import * as reels from "@/app/api/reels/route";
import { nuevoId } from "@/lib/ulid";
import type Database from "better-sqlite3";

let db: Database.Database;
let cookie: string;
let ids: { marca_id: string; persona_id: string };
let cuenta: string;
const T = "2026-12-01T00:00:00Z";

beforeEach(async () => {
  ({ db } = prepararApp());
  cookie = cookieDe(await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: "ana@ejemplo.com", contrasena: "contrasena-larga" } })));
  ids = { marca_id: (db.prepare("SELECT id FROM marca").get() as { id: string }).id, persona_id: (db.prepare("SELECT id FROM persona").get() as { id: string }).id };
  cuenta = nuevoId();
  db.prepare("INSERT INTO cuenta_social (id, marca_id, persona_id, red, usuario, zernio_cuenta_id, creado_en, actualizado_en) VALUES (?, ?, ?, 'instagram', 'maestria', 'Z1', ?, ?)").run(cuenta, ids.marca_id, ids.persona_id, T, T);
});

function reel(o: { estado?: "publicada" | "pendiente"; tipo?: "trial" | "normal"; gancho?: string; estilo?: string; borrada?: boolean; retirada?: boolean } = {}): { pub: string; version: string } {
  const bruto = nuevoId(), clip = nuevoId(), v = nuevoId(), p = nuevoId();
  let estilo: string | null = null;
  if (o.estilo) {
    estilo = nuevoId();
    db.prepare("INSERT INTO estilo (id, marca_id, persona_id, nombre, carpeta, motor, creado_en, actualizado_en) VALUES (?, ?, ?, ?, 'c', 'reelkit', ?, ?)").run(estilo, ids.marca_id, ids.persona_id, o.estilo, T, T);
  }
  db.prepare("INSERT INTO bruto (id, marca_id, persona_id, origen, creado_en, actualizado_en) VALUES (?, ?, ?, 'archivo', ?, ?)").run(bruto, ids.marca_id, ids.persona_id, T, T);
  db.prepare("INSERT INTO clip (id, marca_id, persona_id, bruto_id, inicio_s, fin_s, creado_en, actualizado_en) VALUES (?, ?, ?, ?, 10, 42.5, ?, ?)").run(clip, ids.marca_id, ids.persona_id, bruto, T, T);
  db.prepare("INSERT INTO version (id, marca_id, persona_id, clip_id, estilo_id, formato, gancho, limpio, creado_en, actualizado_en) VALUES (?, ?, ?, ?, ?, 'franjas_titulo', ?, 1, ?, ?)").run(v, ids.marca_id, ids.persona_id, clip, estilo, o.gancho ?? null, T, T);
  db.prepare("INSERT INTO publicacion (id, marca_id, persona_id, version_id, cuenta_social_id, tipo, estado, zernio_post_id, publicada_en, retirada_en, creado_en, actualizado_en, eliminado_en) VALUES (?, ?, ?, ?, ?, ?, ?, 'Z', ?, ?, ?, ?, ?)").run(
    p, ids.marca_id, ids.persona_id, v, cuenta, o.tipo ?? "trial", o.estado ?? "publicada", o.estado === "pendiente" ? null : "2026-12-10T18:00:00Z", o.retirada ? "2026-12-12T00:00:00Z" : null, T, T, o.borrada ? T : null,
  );
  return { pub: p, version: v };
}

function lectura(pub: string, leida_en: string, vistas: number | null, likes: number | null = null, borrada = false) {
  db.prepare("INSERT INTO metrica (id, marca_id, persona_id, publicacion_id, leida_en, vistas, likes, creado_en, actualizado_en, eliminado_en) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)").run(nuevoId(), ids.marca_id, ids.persona_id, pub, leida_en, vistas, likes, T, T, borrada ? T : null);
}

const pedir = async (c = cookie) => reels.GET(peticion("GET", "/api/reels", { cookie: c }));

describe("GET /api/reels", () => {
  it("sin sesión, 401", async () => {
    expect((await pedir("")).status).toBe(401);
  });

  it("cada reel publicado con su versión, estilo, duración y la ÚLTIMA lectura no borrada", async () => {
    const a = reel({ gancho: "El error que nadie ve", estilo: "SALVAJE", tipo: "normal" });
    lectura(a.pub, "2026-12-11T10:00:00Z", 100, 5);
    lectura(a.pub, "2026-12-12T10:00:00Z", 900, 40);
    lectura(a.pub, "2026-12-13T10:00:00Z", 99999, 1, true); // borrada: no cuenta
    const j = await (await pedir()).json();
    expect(j.reels).toEqual([
      {
        id: a.pub,
        version_id: a.version,
        tipo: "normal",
        publicada_en: "2026-12-10T18:00:00Z",
        retirada_en: null,
        gancho: "El error que nadie ve",
        formato: "franjas_titulo",
        estilo: "SALVAJE",
        duracion_s: 32.5,
        cuenta: "maestria",
        cuenta_social_id: cuenta,
        leida_en: "2026-12-12T10:00:00Z",
        vistas: 900,
        likes: 40,
        comentarios: null,
        compartidos: null,
        guardados: null,
        vistas_hace_24h: 100, // la del 11 a las 10:00, justo 24 h antes
      },
    ]);
  });

  it("auditoría: la tarjeta usa la última lectura CON vistas (una lectura reciente sin vistas no la deja en blanco)", async () => {
    const a = reel();
    lectura(a.pub, "2026-12-12T10:00:00Z", 900, 40);
    lectura(a.pub, "2026-12-13T10:00:00Z", null, 41);
    const [r] = (await (await pedir()).json()).reels;
    expect(r.leida_en).toBe("2026-12-12T10:00:00Z");
    expect(r.vistas).toBe(900);
  });

  it("auditoría: sin lecturas con vistas, la última que haya", async () => {
    const a = reel();
    lectura(a.pub, "2026-12-13T10:00:00Z", null, 7);
    const [r] = (await (await pedir()).json()).reels;
    expect([r.leida_en, r.vistas, r.likes]).toEqual(["2026-12-13T10:00:00Z", null, 7]);
  });

  it("auditoría: vistas_hace_24h solo mira hasta 48 h atrás (una lectura de hace días no es «24 h»)", async () => {
    const a = reel();
    lectura(a.pub, "2026-12-01T10:00:00Z", 100);
    lectura(a.pub, "2026-12-12T10:00:00Z", 900);
    expect((await (await pedir()).json()).reels[0].vistas_hace_24h).toBeNull();
    lectura(a.pub, "2026-12-10T10:00:01Z", 300); // 47 h 59 min 59 s antes: dentro
    expect((await (await pedir()).json()).reels[0].vistas_hace_24h).toBe(300);
  });

  it("vistas_hace_24h: la lectura más reciente de al menos 24 h antes de la última (no borrada); si no hay, null", async () => {
    const a = reel();
    lectura(a.pub, "2026-12-11T09:00:00Z", 100);
    lectura(a.pub, "2026-12-11T10:00:00Z", 200); // justo 24 h antes: vale
    lectura(a.pub, "2026-12-11T10:00:01Z", 250, null, true); // borrada: no cuenta
    lectura(a.pub, "2026-12-11T12:00:00Z", 300); // menos de 24 h antes: no vale
    lectura(a.pub, "2026-12-12T10:00:00Z", 900);
    const b = reel();
    lectura(b.pub, "2026-12-12T10:00:00Z", 50);
    const j = (await (await pedir()).json()).reels as { id: string; vistas: number; vistas_hace_24h: number | null }[];
    expect(j.find((x) => x.id === a.pub)).toMatchObject({ vistas: 900, vistas_hace_24h: 200 });
    expect(j.find((x) => x.id === b.pub)).toMatchObject({ vistas: 50, vistas_hace_24h: null });
  });

  it("sin lecturas, las métricas van a null; las retiradas salen con su fecha", async () => {
    const a = reel({ retirada: true });
    const [x] = (await (await pedir()).json()).reels;
    expect(x).toMatchObject({ id: a.pub, retirada_en: "2026-12-12T00:00:00Z", leida_en: null, vistas: null, estilo: null, gancho: null });
  });

  it("no salen las pendientes, las borradas ni las de otra marca", async () => {
    reel({ estado: "pendiente" });
    reel({ borrada: true });
    const otra = nuevoId();
    db.prepare("INSERT INTO marca (id, nombre, creado_en, actualizado_en) VALUES (?, 'Otra', ?, ?)").run(otra, T, T);
    const a = reel();
    db.prepare("UPDATE publicacion SET marca_id = ? WHERE id = ?").run(otra, a.pub);
    expect((await (await pedir()).json()).reels).toEqual([]);
  });
});
