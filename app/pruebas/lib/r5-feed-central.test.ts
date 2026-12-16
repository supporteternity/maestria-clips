// R5 · 2a (T6, 20261218001100_pasar_al_feed.sql): la app lee `publicaciones_de_cuenta_con_feed` (con `al_feed_en`) y,
// si el central aún no la tiene (PGRST202/42883), la vieja `publicaciones_de_cuenta`. En el aviso 6:1, un trial del
// central con `al_feed_en` cuenta como reel de feed. Doble del central: nunca el de verdad.
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import type Database from "better-sqlite3";
import type { SupabaseClient } from "@supabase/supabase-js";
import { prepararApp } from "../ayuda";
import { crearCuenta, crearVersion, type Ids } from "../central-fixtura";
import { fijarFabricaCentral } from "@/lib/central/cliente";
import { prepararPublicacion, publicacionesDeCuenta, type PublicacionDeCuenta } from "@/lib/publicaciones";

let db: Database.Database;
let datos: string;
let ids: Ids;
let cuenta: string;
let llamadas: string[];
let conFeed: boolean;

const hace = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
const FILA = { id: "P1", huella_dhash: "a", tipo: "trial", publicada_en: hace(60 * 48), al_feed_en: hace(60 * 24) };

beforeEach(() => {
  ({ db, datos } = prepararApp());
  ids = { marca_id: "01JCJ0HN000000000000000000", persona_id: "6b1d2a3c-0000-4000-8000-000000000001" };
  const ahora = new Date().toISOString();
  db.prepare("INSERT INTO persona (id, email, hash_contrasena, hash_recuperacion, creado_en, actualizado_en) VALUES (?, 'r5@ejemplo.com', 'x', 'y', ?, ?)").run(ids.persona_id, ahora, ahora);
  db.prepare("INSERT INTO marca (id, nombre, creado_en, actualizado_en) VALUES (?, 'Hugo', ?, ?)").run(ids.marca_id, ahora, ahora);
  cuenta = crearCuenta(db, ids, "hugoestudiooficial");
  llamadas = [];
  conFeed = true;
  fijarFabricaCentral(
    () =>
      ({
        rpc: async (nombre: string) => {
          llamadas.push(nombre);
          if (nombre === "publicaciones_de_cuenta_con_feed") {
            if (!conFeed) return { data: null, error: { message: "Could not find the function", code: "PGRST202" } };
            return { data: [FILA], error: null };
          }
          if (nombre === "publicaciones_de_cuenta") {
            const { al_feed_en: _fuera, ...vieja } = FILA;
            void _fuera;
            return { data: [vieja], error: null };
          }
          return { data: null, error: { message: `función desconocida ${nombre}`, code: "42883" } };
        },
      }) as unknown as SupabaseClient,
  );
});

afterEach(() => fijarFabricaCentral(null));

describe("publicacionesDeCuenta con al_feed_en (T6)", () => {
  it("pide publicaciones_de_cuenta_con_feed y devuelve al_feed_en", async () => {
    const r = await publicacionesDeCuenta("tok", cuenta, new Date(Date.now() - 30 * 86_400_000));
    expect(llamadas).toEqual(["publicaciones_de_cuenta_con_feed"]);
    expect(r).toEqual([FILA]);
  });

  it("si el central no la tiene (PGRST202), usa la vieja (sin al_feed_en)", async () => {
    conFeed = false;
    const r = await publicacionesDeCuenta("tok", cuenta, new Date(Date.now() - 30 * 86_400_000));
    expect(llamadas).toEqual(["publicaciones_de_cuenta_con_feed", "publicaciones_de_cuenta"]);
    const { al_feed_en: _sin, ...vieja } = FILA;
    void _sin;
    expect(r).toStrictEqual([vieja]);
  });
});

describe("aviso 6:1 con trials pasados al feed en el central", () => {
  it("un trial del central con al_feed_en cuenta como feed", () => {
    const { version } = crearVersion(db, datos, ids);
    const otros: PublicacionDeCuenta[] = [];
    for (let i = 0; i < 6; i++) otros.push({ id: `T${i}`, huella_dhash: `h${i}`, tipo: "trial", publicada_en: hace(60 * 24 * (i + 1)), al_feed_en: null });
    const con = prepararPublicacion(db, ids.marca_id, { version_id: version, cuenta_social_id: cuenta, tipo: "trial" }, new Date(), {
      externas: [...otros.slice(0, 5), { id: "T9", huella_dhash: "h9", tipo: "trial", publicada_en: hace(60 * 24 * 9), al_feed_en: hace(60 * 24 * 8) }],
    });
    expect(con.avisos.join(" ")).not.toMatch(/Trial Reels por/);
    // El mismo sin pasar al feed: 7 trials por 0 de feed → avisa.
    const sinFeed = prepararPublicacion(db, ids.marca_id, { version_id: version, cuenta_social_id: cuenta, tipo: "trial" }, new Date(), {
      externas: [...otros.slice(0, 5), { id: "T9", huella_dhash: "h9", tipo: "trial", publicada_en: hace(60 * 24 * 9), al_feed_en: null }],
    });
    expect(sinFeed.avisos.join(" ")).toMatch(/7 Trial Reels por 0 reeles de feed/);
  });
});
