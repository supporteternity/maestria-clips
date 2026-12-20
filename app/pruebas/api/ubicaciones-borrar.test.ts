// Prueba real 20-dic: una ubicación se puede quitar. Borrado suave; las cuentas que la usaban y la marca se quedan sin
// ella (la cuenta pasa a la de la marca) y deja de salir en la lista. Otro cliente no puede quitar la de este.
import { describe, it, expect, beforeEach } from "vitest";
import { prepararApp, peticion, cookieDe, params } from "../ayuda";
import * as sesion from "@/app/api/sesion/route";
import * as cuentas from "@/app/api/cuentas/route";
import * as cuenta from "@/app/api/cuentas/[id]/route";
import * as ubicaciones from "@/app/api/ubicaciones/route";
import * as ubicacion from "@/app/api/ubicaciones/[id]/route";
import * as marca from "@/app/api/marca/route";
import { olvidarTokens } from "@/lib/confirmacion";
import { reiniciarLimites } from "@/lib/limite";
import type Database from "better-sqlite3";

let db: Database.Database;
let cookie: string;
let cuentaId: string;

beforeEach(async () => {
  ({ db } = prepararApp());
  olvidarTokens();
  reiniciarLimites();
  cookie = cookieDe(await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: "ana@ejemplo.com", contrasena: "contrasena-larga" } })));
  const r = await cuentas.POST(peticion("POST", "/api/cuentas", { cookie, cuerpo: { red: "instagram", usuario: "prueba", zernio_cuenta_id: "Z1" } }));
  cuentaId = (await r.json()).cuenta.id;
});

const crearId = async (cuerpo: object) => (await (await ubicaciones.POST(peticion("POST", "/api/ubicaciones", { cookie, cuerpo }))).json()).ubicacion.id as string;
const quitar = (id: string) => ubicacion.DELETE(peticion("DELETE", `/api/ubicaciones/${id}`, { cookie }), params({ id }));
const lista = async () => (await (await ubicaciones.GET(peticion("GET", "/api/ubicaciones", { cookie }))).json()).ubicaciones as { id: string }[];

describe("DELETE /api/ubicaciones/:id", () => {
  it("la quita de la lista, de la cuenta y de la marca, sin borrar la fila", async () => {
    const madrid = await crearId({ ciudad: "Madrid", pais: "España" });
    const lima = await crearId({ ciudad: "Lima", pais: "Perú" });
    await cuenta.PUT(peticion("PUT", `/api/cuentas/${cuentaId}`, { cookie, cuerpo: { ubicacion_id: madrid } }), params({ id: cuentaId }));
    await marca.PUT(peticion("PUT", "/api/marca", { cookie, cuerpo: { ubicacion_defecto_id: madrid } }));

    const r = await quitar(madrid);
    expect(r.status).toBe(200);
    expect((await r.json()).ubicacion).toMatchObject({ id: madrid, ciudad: "Madrid" });
    expect((await lista()).map((u) => u.id)).toEqual([lima]);
    expect(db.prepare("SELECT ubicacion_id FROM cuenta_social WHERE id = ?").get(cuentaId)).toEqual({ ubicacion_id: null });
    expect(db.prepare("SELECT ubicacion_defecto_id FROM marca").get()).toEqual({ ubicacion_defecto_id: null });
    expect(db.prepare("SELECT eliminado_en IS NOT NULL AS borrada FROM ubicacion WHERE id = ?").get(madrid)).toEqual({ borrada: 1 });
    // Queda en Logs.
    expect(db.prepare("SELECT tipo, resultado FROM actividad WHERE tipo = 'ubicacion.borrar'").get()).toEqual({ tipo: "ubicacion.borrar", resultado: "ok" });
  });

  it("404 si no existe, ya está quitada o es de otro cliente", async () => {
    const madrid = await crearId({ ciudad: "Madrid", pais: "España" });
    expect((await quitar("NOEXISTE")).status).toBe(404);
    expect((await quitar(madrid)).status).toBe(200);
    expect((await quitar(madrid)).status).toBe(404);
    const otra = await crearId({ ciudad: "Lima", pais: "Perú" });
    db.prepare("INSERT INTO marca (id, nombre, creado_en, actualizado_en) VALUES ('OTRA', 'Otra', 'x', 'x')").run();
    db.prepare("UPDATE ubicacion SET marca_id = 'OTRA' WHERE id = ?").run(otra);
    expect((await quitar(otra)).status).toBe(404);
    expect(db.prepare("SELECT eliminado_en FROM ubicacion WHERE id = ?").get(otra)).toEqual({ eliminado_en: null });
  });

  it("sin sesión, 401", async () => {
    const madrid = await crearId({ ciudad: "Madrid", pais: "España" });
    expect((await ubicacion.DELETE(peticion("DELETE", `/api/ubicaciones/${madrid}`), params({ id: madrid }))).status).toBe(401);
  });
});
