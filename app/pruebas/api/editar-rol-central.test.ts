// T2 (plan v2 §5, «Editar / crear versiones»; V2-SC-007): en modo central, el usuario y el admin de clippers no editan ni
// crean versiones: 403 sin_permiso en las rutas que cambian algo de clips/[id]/{versiones,editar,descripciones,paginas} y
// de ediciones/[id]/{cambios,chat}, también con su clave de CLI. Leer sí pueden. Director y clipper, como siempre.
// Central de mentira (DobleCentral). En modo local, nada cambia (lo cubren las pruebas de cada ruta).
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import type Database from "better-sqlite3";
import { prepararApp, peticion, params } from "../ayuda";
import { DobleCentral, MATEO, ANA, ID_HUGO, activarModoCentral, desactivarModoCentral } from "../doble-central";
import { crearVersion, entrarComo } from "../central-fixtura";
import { crearClaveCli } from "@/lib/claves-cli";
import { reiniciarLimites } from "@/lib/limite";
import * as versiones from "@/app/api/clips/[id]/versiones/route";
import * as editar from "@/app/api/clips/[id]/editar/route";
import * as descripciones from "@/app/api/clips/[id]/descripciones/route";
import * as paginas from "@/app/api/clips/[id]/paginas/route";
import * as cambios from "@/app/api/ediciones/[id]/cambios/route";
import * as chat from "@/app/api/ediciones/[id]/chat/route";

let db: Database.Database;
let datos: string;
let doble: DobleCentral;
const COORD = { id: "6b1d2a3c-0000-4000-8000-00000000000d", email: "coord@prueba.local", contrasena: "prueba-1234" };

beforeEach(() => {
  ({ db, datos } = prepararApp());
  reiniciarLimites();
  activarModoCentral();
  doble = new DobleCentral().instalar();
  doble.usuario(MATEO);
  doble.usuario(ANA);
  doble.usuario(COORD);
  doble.cliente(ID_HUGO, "Hugo · Digital Guidance");
  doble.membresia(MATEO.id, ID_HUGO, "director");
  doble.membresia(ANA.id, ID_HUGO, "usuario");
  doble.membresia(COORD.id, ID_HUGO, "admin_clippers");
});

afterEach(() => {
  doble.quitar();
  desactivarModoCentral();
});

/** Un clip de Hugo con su vídeo (de mentira) en la carpeta de datos. */
function clipDe(persona_id: string): string {
  const { version, clip } = crearVersion(db, datos, { marca_id: ID_HUGO, persona_id });
  db.prepare("UPDATE clip SET ruta = ? WHERE id = ?").run(`versiones/${version}.mp4`, clip);
  return clip;
}

/** Las llamadas que cambian algo, con la cookie (o la petición) dada. */
function llamadas(clip: string, hacer: (ruta: string, cuerpo: unknown) => Request) {
  return [
    ["versiones", () => versiones.POST(hacer(`/api/clips/${clip}/versiones`, {}), params({ id: clip }))],
    ["editar", () => editar.POST(hacer(`/api/clips/${clip}/editar`, { estilo_id: "01NOEXISTE" }), params({ id: clip }))],
    ["descripciones", () => descripciones.POST(hacer(`/api/clips/${clip}/descripciones`, {}), params({ id: clip }))],
    ["paginas", () => paginas.POST(hacer(`/api/clips/${clip}/paginas`, {}), params({ id: clip }))],
    ["cambios", () => cambios.POST(hacer(`/api/ediciones/01NOEXISTE/cambios`, { cambios: [] }), params({ id: "01NOEXISTE" }))],
    ["chat", () => chat.POST(hacer(`/api/ediciones/01NOEXISTE/chat`, { texto: "más rápido" }), params({ id: "01NOEXISTE" }))],
  ] as const;
}

const conCookie = (cookie: string) => (ruta: string, cuerpo: unknown) => peticion("POST", ruta, { cookie, cuerpo });

describe("modo central: rol en las rutas de edición", () => {
  for (const [quien, u] of [["usuario", ANA], ["admin de clippers", COORD]] as const) {
    it(`el ${quien} recibe 403 sin_permiso al crear versiones o editar (y no se encola nada)`, async () => {
      const { cookie } = await entrarComo(u);
      const clip = clipDe(u.id);
      for (const [nombre, llamar] of llamadas(clip, conCookie(cookie))) {
        const r = await llamar();
        expect(r.status, nombre).toBe(403);
        expect((await r.json()).error.codigo, nombre).toBe("sin_permiso");
      }
      expect(db.prepare("SELECT COUNT(*) AS n FROM trabajo").get()).toEqual({ n: 0 });
    });
  }

  it("el usuario sí lee las versiones y las páginas de un clip", async () => {
    const { cookie } = await entrarComo(ANA);
    const clip = clipDe(ANA.id);
    expect((await versiones.GET(peticion("GET", `/api/clips/${clip}/versiones`, { cookie }), params({ id: clip }))).status).toBe(200);
    expect((await paginas.GET(peticion("GET", `/api/clips/${clip}/paginas`, { cookie }), params({ id: clip }))).status).toBe(200);
  });

  it("el director pasa la barrera (crea las versiones)", async () => {
    const { cookie } = await entrarComo(MATEO);
    const clip = clipDe(MATEO.id);
    const r = await versiones.POST(peticion("POST", `/api/clips/${clip}/versiones`, { cookie, cuerpo: {} }), params({ id: clip }));
    expect(r.status).toBe(202);
    // Las demás no dan 403 (fallan después, por lo que les falta a los datos de prueba).
    for (const [nombre, llamar] of llamadas(clip, conCookie(cookie))) {
      if (nombre === "versiones") continue;
      expect((await llamar()).status, nombre).not.toBe(403);
    }
  });

  it("la clave de CLI de un usuario tampoco edita: en modo central las claves mclips_ no valen (S1-3, 401)", async () => {
    await entrarComo(ANA); // deja en este equipo la sesión de ANA con su rol (usuario) en Hugo
    const clip = clipDe(ANA.id);
    const { clave } = crearClaveCli(db, { persona_id: ANA.id, marca_id: ID_HUGO }, "cli de ana");
    const conClave = (ruta: string, cuerpo: unknown) =>
      new Request(`http://127.0.0.1:4317${ruta}`, {
        method: "POST",
        headers: { authorization: `Bearer ${clave}`, "x-mclips-quien": "claude_cli", "content-type": "application/json" },
        body: JSON.stringify(cuerpo),
      });
    for (const [nombre, llamar] of llamadas(clip, conClave)) expect((await llamar()).status, nombre).toBe(401);
  });
});
