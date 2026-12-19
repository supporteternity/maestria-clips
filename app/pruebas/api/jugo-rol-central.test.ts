// JF7 (revisión tanda 3): en modo central, el usuario y el admin de clippers no sacan jugo: 403 sin_permiso en POST /api/jugo,
// /reintentar y /guiones/:n/guardar, sin gastar ninguna llamada a Claude ni encolar nada. Central de mentira (DobleCentral).
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import type Database from "better-sqlite3";
import { prepararApp, peticion, params } from "../ayuda";
import { DobleCentral, ANA, ID_HUGO, activarModoCentral, desactivarModoCentral } from "../doble-central";
import { crearVersion, entrarComo } from "../central-fixtura";
import { reiniciarLimites } from "@/lib/limite";
import { fijarEjecutorIA } from "@/lib/ia";
import * as jugoRuta from "@/app/api/jugo/route";
import * as reintentar from "@/app/api/jugo/[id]/reintentar/route";
import * as guardar from "@/app/api/jugo/[id]/guiones/[n]/guardar/route";

let db: Database.Database;
let datos: string;
let doble: DobleCentral;
let llamadas = 0;
const COORD = { id: "6b1d2a3c-0000-4000-8000-00000000000d", email: "coord@prueba.local", contrasena: "prueba-1234" };

beforeEach(() => {
  ({ db, datos } = prepararApp());
  reiniciarLimites();
  activarModoCentral();
  doble = new DobleCentral().instalar();
  doble.usuario(ANA);
  doble.usuario(COORD);
  doble.cliente(ID_HUGO, "Hugo · Digital Guidance");
  doble.membresia(ANA.id, ID_HUGO, "usuario");
  doble.membresia(COORD.id, ID_HUGO, "admin_clippers");
  llamadas = 0;
  fijarEjecutorIA(async () => {
    llamadas++;
    return { codigo: 0, salida: "{}" };
  });
});

afterEach(() => {
  fijarEjecutorIA(null);
  doble.quitar();
  desactivarModoCentral();
});

describe("modo central: rol en las rutas del jugo", () => {
  for (const [quien, u] of [["usuario", ANA], ["admin de clippers", COORD]] as const) {
    it(`el ${quien} recibe 403 sin_permiso al sacar, reintentar o guardar (sin llamar a Claude ni encolar)`, async () => {
      const { cookie } = await entrarComo(u);
      const { clip } = crearVersion(db, datos, { marca_id: ID_HUGO, persona_id: u.id });
      const pedidos = [
        ["sacar", () => jugoRuta.POST(peticion("POST", "/api/jugo", { cookie, cuerpo: { clip_id: clip } }))],
        ["confirmar", () => jugoRuta.POST(peticion("POST", "/api/jugo", { cookie, cuerpo: { clip_id: clip, confirmar: true, token_confirmacion: "x" } }))],
        ["reintentar", () => reintentar.POST(peticion("POST", "/api/jugo/01NOEXISTE/reintentar", { cookie, cuerpo: { parte: "textos" } }), params({ id: "01NOEXISTE" }))],
        ["guardar", () => guardar.POST(peticion("POST", "/api/jugo/01NOEXISTE/guiones/1/guardar", { cookie }), params({ id: "01NOEXISTE", n: "1" }))],
      ] as const;
      for (const [nombre, llamar] of pedidos) {
        const r = await llamar();
        expect(r.status, nombre).toBe(403);
        expect((await r.json()).error.codigo, nombre).toBe("sin_permiso");
      }
      expect(llamadas).toBe(0);
      expect(db.prepare("SELECT COUNT(*) AS n FROM trabajo").get()).toEqual({ n: 0 });
      expect(db.prepare("SELECT COUNT(*) AS n FROM credito_gasto").get()).toEqual({ n: 0 });
    });
  }
});
