// L1 (auditoría 21-dic): en modo central, las rutas que cambian datos de la marca exigen poder editar (como U6-7 en
// PUT /api/marca). El rol «usuario» recibe 403 sin_permiso en ubicaciones, metas, música y documentos; el director no.
// Marcar como borrada, además, solo la publicación propia o con rol de dirección. Central de mentira (DobleCentral).
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import type Database from "better-sqlite3";
import { prepararApp, peticion, params } from "../ayuda";
import { DobleCentral, MATEO, ANA, ID_HUGO, activarModoCentral, desactivarModoCentral } from "../doble-central";
import { crearCuenta, crearVersion, entrarComo } from "../central-fixtura";
import { reiniciarLimites } from "@/lib/limite";
import * as ubicaciones from "@/app/api/ubicaciones/route";
import * as ubicacion from "@/app/api/ubicaciones/[id]/route";
import * as metas from "@/app/api/metas/route";
import * as musica from "@/app/api/marca/musica/route";
import * as pista from "@/app/api/marca/musica/[id]/route";
import * as archivos from "@/app/api/marca/archivos/route";
import * as borrada from "@/app/api/publicaciones/[id]/borrada/route";

let db: Database.Database;
let datos: string;
let doble: DobleCentral;
const LUCIA = { id: "6b1d2a3c-0000-4000-8000-00000000000e", email: "lucia@prueba.local", contrasena: "prueba-1234" };

beforeEach(() => {
  ({ db, datos } = prepararApp());
  reiniciarLimites();
  activarModoCentral();
  doble = new DobleCentral().instalar();
  doble.usuario(MATEO);
  doble.usuario(ANA);
  doble.usuario(LUCIA);
  doble.cliente(ID_HUGO, "Hugo · Digital Guidance");
  doble.membresia(MATEO.id, ID_HUGO, "director");
  doble.membresia(ANA.id, ID_HUGO, "usuario");
  doble.membresia(LUCIA.id, ID_HUGO, "clipper");
});

afterEach(() => {
  doble.quitar();
  desactivarModoCentral();
});

const llamadas = (c: string) =>
  [
    ["POST ubicaciones", () => ubicaciones.POST(peticion("POST", "/api/ubicaciones", { cookie: c, cuerpo: { nombre: "Madrid" } }))],
    ["DELETE ubicaciones/:id", () => ubicacion.DELETE(peticion("DELETE", "/api/ubicaciones/01NOEXISTE", { cookie: c }), params({ id: "01NOEXISTE" }))],
    ["PUT metas", () => metas.PUT(peticion("PUT", "/api/metas", { cookie: c, cuerpo: {} }))],
    ["POST marca/musica", () => musica.POST(peticion("POST", "/api/marca/musica", { cookie: c, cuerpo: {} }))],
    ["DELETE marca/musica/:id", () => pista.DELETE(peticion("DELETE", "/api/marca/musica/01NOEXISTE", { cookie: c }), params({ id: "01NOEXISTE" }))],
    ["POST marca/archivos", () => archivos.POST(peticion("POST", "/api/marca/archivos", { cookie: c, cuerpo: {} }))],
    ["POST publicaciones/:id/borrada", () => borrada.POST(peticion("POST", "/api/publicaciones/01NOEXISTE/borrada", { cookie: c }), params({ id: "01NOEXISTE" }))],
  ] as const;

/** Una publicación ya publicada de `persona_id` en Hugo. */
function publicada(persona_id: string): string {
  const { version } = crearVersion(db, datos, { marca_id: ID_HUGO, persona_id });
  const cuenta = crearCuenta(db, { marca_id: ID_HUGO, persona_id }, `cuenta_${persona_id.slice(-4)}_${version.slice(-4)}`);
  const id = `PUB${version}`;
  const t = new Date().toISOString();
  db.prepare("INSERT INTO publicacion (id, marca_id, persona_id, version_id, cuenta_social_id, tipo, estado, publicada_en, creado_en, actualizado_en) VALUES (?, ?, ?, ?, ?, 'normal', 'publicada', ?, ?, ?)").run(
    id, ID_HUGO, persona_id, version, cuenta, t, t, t,
  );
  return id;
}
const marcar = (c: string, id: string) => borrada.POST(peticion("POST", `/api/publicaciones/${id}/borrada`, { cookie: c }), params({ id }));

describe("L1: rol central en las rutas que cambian la marca", () => {
  it("el rol usuario recibe 403 sin_permiso en las siete", async () => {
    const ana = await entrarComo(ANA);
    for (const [nombre, llamar] of llamadas(ana.cookie)) {
      const r = await llamar();
      expect(r.status, nombre).toBe(403);
      expect((await r.json()).error.codigo, nombre).toBe("sin_permiso");
    }
  });

  it("el director pasa la barrera (sin 403)", async () => {
    const mateo = await entrarComo(MATEO);
    for (const [nombre, llamar] of llamadas(mateo.cookie)) expect((await llamar()).status, nombre).not.toBe(403);
  });

  it("borrada: un clipper marca la suya, no la de otra persona (403); el director, cualquiera", async () => {
    const mateo = await entrarComo(MATEO);
    const lucia = await entrarComo(LUCIA); // al entrar, cada persona existe en la base local
    const deMateo = publicada(MATEO.id);
    const deLucia = publicada(LUCIA.id);
    const ajena = await marcar(lucia.cookie, deMateo);
    expect(ajena.status).toBe(403);
    expect((await ajena.json()).error.codigo).toBe("sin_permiso");
    expect((db.prepare("SELECT retirada_en FROM publicacion WHERE id = ?").get(deMateo) as { retirada_en: string | null }).retirada_en).toBeNull();
    expect((await marcar(lucia.cookie, deLucia)).status).toBe(200);
    expect((await marcar(mateo.cookie, deMateo)).status).toBe(200);
  });
});
