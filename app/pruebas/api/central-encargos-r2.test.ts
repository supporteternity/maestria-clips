// R2 · lista de encargos (V2-FR-052) y los dos enlaces de Revisión (V2-FR-030), con el doble del central (sin RLS: la
// RLS `encargo_leer` y `persona_leer` las prueba central/). Aquí: lo que la app lee, ordena y enseña.
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { prepararApp, peticion, cookieDe } from "../ayuda";
import { DobleCentral, MATEO, ANA, ID_HUGO, ID_CRIS, activarModoCentral, desactivarModoCentral } from "../doble-central";
import * as sesion from "@/app/api/sesion/route";
import * as encargos from "@/app/api/central/encargos/route";
import * as revision from "@/app/api/central/revision/route";

const NAVARRO = { id: "6b1d2a3c-0000-4000-8000-00000000000d", email: "navarro@prueba.local", contrasena: "prueba-1234" };
const CUENTA = "01JCUENTAHUGOMATEO0000000";

let doble: DobleCentral;

beforeEach(() => {
  prepararApp();
  activarModoCentral();
  doble = new DobleCentral().instalar();
  for (const u of [MATEO, ANA, NAVARRO]) doble.usuario(u);
  doble.cliente(ID_HUGO, "Hugo · Digital Guidance");
  doble.cliente(ID_CRIS, "Cris");
  doble.membresia(MATEO.id, ID_HUGO, "clipper");
  doble.membresia(ANA.id, ID_HUGO, "clipper");
  doble.membresia(NAVARRO.id, ID_HUGO, "director");
  doble.tabla("persona").get(MATEO.id)!.nombre = "Mateo R.";
  doble.tabla("persona").get(MATEO.id)!.carpeta_drive = "https://drive.google.com/drive/folders/mateo";
  doble.poner("cuenta_social", { id: CUENTA, cliente_id: ID_HUGO, red: "instagram", usuario: "hugo.ai.clips2", clipper_id: MATEO.id, compartida: false });
});

afterEach(() => {
  doble.quitar();
  desactivarModoCentral();
});

async function entrar(u: { email: string; contrasena: string }): Promise<string> {
  const r = await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: u.email, contrasena: u.contrasena } }));
  expect(r.status).toBe(200);
  return cookieDe(r);
}

function encargo(id: string, f: Record<string, unknown>) {
  doble.poner("encargo", { id, cliente_id: ID_HUGO, pedido_por: NAVARRO.id, ejecuta: MATEO.id, tipo: "publicar", datos: {}, estado: "pendiente", resultado: null, creado_en: "2026-12-16T10:00:00Z", actualizado_en: "2026-12-16T10:00:00Z", eliminado_en: null, ...f });
}

describe("GET /api/central/encargos", () => {
  it("del más nuevo al más antiguo, con tipo, para quién, quién lo pidió, estado y el motivo solo si falló", async () => {
    encargo("E1", { estado: "hecho", resultado: { motivo: "no se enseña" }, creado_en: "2026-12-16T09:00:00Z", actualizado_en: "2026-12-16T09:05:00Z" });
    encargo("E2", { estado: "fallido", resultado: { motivo: "Esta versión no está en este equipo.", codigo: "version_no_esta" }, creado_en: "2026-12-16T11:00:00Z" });
    encargo("E3", { tipo: "crear_versiones", estado: "en_curso", creado_en: "2026-12-16T12:00:00Z" });
    const r = await encargos.GET(peticion("GET", "/api/central/encargos", { cookie: await entrar(NAVARRO) }));
    expect(r.status).toBe(200);
    const { encargos: lista } = await r.json();
    expect(lista.map((e: { id: string }) => e.id)).toEqual(["E3", "E2", "E1"]);
    expect(lista[1]).toMatchObject({
      tipo: "publicar",
      estado: "fallido",
      motivo: "Esta versión no está en este equipo.",
      para: { id: MATEO.id, nombre: "Mateo R.", soy_yo: false },
      pedido_por: { id: NAVARRO.id, nombre: "navarro", soy_yo: true },
      creado_en: "2026-12-16T11:00:00Z",
    });
    expect(lista[2]).toMatchObject({ estado: "hecho", motivo: null, actualizado_en: "2026-12-16T09:05:00Z" });
    expect(lista[0]).toMatchObject({ tipo: "crear_versiones", estado: "en_curso", motivo: null });
  });

  it("solo los del cliente elegido y no los borrados; si un nombre no se puede leer, null", async () => {
    encargo("E1", {});
    encargo("E2", { eliminado_en: "2026-12-16T10:30:00Z" });
    encargo("E3", { cliente_id: ID_CRIS });
    encargo("E4", { pedido_por: "persona-que-no-veo" });
    const { encargos: lista } = await (await encargos.GET(peticion("GET", "/api/central/encargos", { cookie: await entrar(MATEO) }))).json();
    expect(lista.map((e: { id: string }) => e.id).sort()).toEqual(["E1", "E4"]);
    const e4 = lista.find((e: { id: string }) => e.id === "E4");
    expect(e4.pedido_por).toEqual({ id: "persona-que-no-veo", nombre: null, soy_yo: false });
    expect(e4.para.soy_yo).toBe(true);
  });

  it("sin encargos, lista vacía; con el central caído, 503", async () => {
    const cookie = await entrar(MATEO);
    expect((await (await encargos.GET(peticion("GET", "/api/central/encargos", { cookie }))).json()).encargos).toEqual([]);
    doble.caido = true;
    expect((await encargos.GET(peticion("GET", "/api/central/encargos", { cookie }))).status).toBe(503);
  });

  it("en modo local (v1) la ruta no existe (404 sin_central)", async () => {
    desactivarModoCentral();
    const v1 = await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: "dueno@ejemplo.com", contrasena: "contrasena-larga" } }));
    expect(v1.status).toBe(201);
    const r = await encargos.GET(peticion("GET", "/api/central/encargos", { cookie: cookieDe(v1) }));
    expect(r.status).toBe(404);
    expect((await r.json()).error.codigo).toBe("sin_central");
  });
});

describe("GET /api/central/revision: los dos enlaces (V2-FR-030)", () => {
  it("cada envío lleva el enlace del envío y el de la carpeta del perfil del clipper", async () => {
    doble.poner("envio_revision", { id: "R1", cliente_id: ID_HUGO, clipper_id: MATEO.id, cuenta_social_id: CUENTA, version_ids: ["v1"], enlace_drive: "https://drive.google.com/drive/folders/envio-1", tipo: "trial", estado: "pendiente", comentario: null, creado_en: "2026-12-16T10:00:00Z", eliminado_en: null });
    const d = await (await revision.GET(peticion("GET", "/api/central/revision", { cookie: await entrar(NAVARRO) }))).json();
    expect(d.cola[0]).toMatchObject({ enlace_drive: "https://drive.google.com/drive/folders/envio-1", carpeta_perfil: "https://drive.google.com/drive/folders/mateo" });
  });

  it("si el clipper no tiene carpeta en el perfil (o no se puede leer), carpeta_perfil es null", async () => {
    doble.tabla("persona").get(MATEO.id)!.carpeta_drive = null;
    doble.poner("envio_revision", { id: "R1", cliente_id: ID_HUGO, clipper_id: MATEO.id, cuenta_social_id: CUENTA, version_ids: ["v1"], enlace_drive: "https://drive.google.com/drive/folders/envio-1", tipo: "trial", estado: "pendiente", comentario: null, creado_en: "2026-12-16T10:00:00Z", eliminado_en: null });
    const d = await (await revision.GET(peticion("GET", "/api/central/revision", { cookie: await entrar(NAVARRO) }))).json();
    expect(d.cola[0].carpeta_perfil).toBeNull();
  });
});
