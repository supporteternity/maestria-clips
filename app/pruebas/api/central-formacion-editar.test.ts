// R4 · V2-FR-070: editar y borrar (borrado lógico) una lección. PATCH y DELETE /api/central/formacion/:id.
// Quien crea lecciones (superadmin, admin, admin de clippers) las edita y borra; la RLS del central (política
// leccion_editar de 20261216007200_formacion.sql) ya deja el update con crea_lecciones(cliente_id): las de «para
// todos» (cliente null) solo el superadmin. Doble del central, nunca Supabase real ni Bunny.
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { prepararApp, peticion, cookieDe, params } from "../ayuda";
import { DobleCentral, MATEO, FERNANDO, ID_HUGO, ID_CRIS, activarModoCentral, desactivarModoCentral } from "../doble-central";
import * as sesion from "@/app/api/sesion/route";
import * as formacion from "@/app/api/central/formacion/route";
import * as una from "@/app/api/central/formacion/[id]/route";

let doble: DobleCentral;

function leccion(id: string, cliente_id: string | null, titulo: string, orden = 1) {
  return { id, cliente_id, titulo, duracion: "9 min", video_url: null, resumen: "r", pasos: ["a"], mapa: ["x"], orden, creado_en: `2026-12-1${orden}T00:00:00Z` };
}

beforeEach(() => {
  prepararApp();
  activarModoCentral();
  doble = new DobleCentral().instalar();
  doble.usuario(MATEO);
  doble.usuario(FERNANDO);
  doble.cliente(ID_HUGO, "Hugo · Digital Guidance");
  doble.cliente(ID_CRIS, "Fernando Ortiz");
  doble.poner("leccion", leccion("L1", null, "Para todos", 1));
  doble.poner("leccion", leccion("L2", ID_HUGO, "De Hugo", 2));
  doble.poner("leccion", leccion("L3", ID_CRIS, "De Fernando", 3));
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

const fila = (id: string) => doble.filas("leccion").find((f) => f.id === id)!;
const patch = (id: string, cookie: string | undefined, cuerpo: Record<string, unknown>) =>
  una.PATCH(peticion("PATCH", `/api/central/formacion/${id}`, { cookie, cuerpo }), params({ id }));
const borrar = (id: string, cookie?: string) => una.DELETE(peticion("DELETE", `/api/central/formacion/${id}`, { cookie }), params({ id }));

describe("PATCH /api/central/formacion/:id (editar lección)", () => {
  it("el admin de clippers edita una de su cliente: cambia solo lo que manda, limpio, sin llamar a Bunny", async () => {
    doble.membresia(MATEO.id, ID_HUGO, "admin_clippers");
    const red = vi.spyOn(globalThis, "fetch");
    const cookie = await entrar(MATEO);
    const r = await patch("L2", cookie, { titulo: "  Nuevo título ", video_url: "https://iframe.mediadelivery.net/play/9/xyz", pasos: ["Uno", " ", "Dos"] });
    expect(r.status).toBe(200);
    const { leccion: l } = await r.json();
    expect(l).toMatchObject({ id: "L2", titulo: "Nuevo título", video_url: "https://iframe.mediadelivery.net/play/9/xyz", video_embebido: "https://iframe.mediadelivery.net/embed/9/xyz", pasos: ["Uno", "Dos"], resumen: "r", mapa: ["x"] });
    expect(fila("L2")).toMatchObject({ cliente_id: ID_HUGO, titulo: "Nuevo título", duracion: "9 min", pasos: ["Uno", "Dos"], orden: 2 });
    expect(red).not.toHaveBeenCalled();
    red.mockRestore();
  });

  it("el vídeo se puede quitar con un texto vacío; un enlace que no es de Bunny o un título vacío, 400 con el campo", async () => {
    doble.membresia(MATEO.id, ID_HUGO, "admin");
    doble.poner("leccion", { ...leccion("L5", ID_HUGO, "Con vídeo", 5), video_url: "https://iframe.mediadelivery.net/embed/1/a" });
    const cookie = await entrar(MATEO);
    expect((await patch("L5", cookie, { video_url: "" })).status).toBe(200);
    expect(fila("L5").video_url).toBeNull();
    const r1 = await patch("L2", cookie, { video_url: "https://youtube.com/watch?v=1" });
    expect(r1.status).toBe(400);
    expect((await r1.json()).error.campo).toBe("video_url");
    const r2 = await patch("L2", cookie, { titulo: "   " });
    expect(r2.status).toBe(400);
    expect((await r2.json()).error.campo).toBe("titulo");
    expect(fila("L2").titulo).toBe("De Hugo");
  });

  it("el clipper no edita: 403 y nada cambia", async () => {
    doble.membresia(MATEO.id, ID_HUGO, "clipper");
    const cookie = await entrar(MATEO);
    const r = await patch("L2", cookie, { titulo: "Otro" });
    expect(r.status).toBe(403);
    expect(fila("L2").titulo).toBe("De Hugo");
  });

  it("una de «para todos» solo la edita el superadmin: el admin recibe 403", async () => {
    doble.membresia(MATEO.id, ID_HUGO, "admin");
    const c1 = await entrar(MATEO);
    expect((await patch("L1", c1, { titulo: "Del admin" })).status).toBe(403);
    expect(fila("L1").titulo).toBe("Para todos");
    const c2 = await entrar(FERNANDO);
    expect((await patch("L1", c2, { titulo: "Del superadmin" })).status).toBe(200);
    expect(fila("L1").titulo).toBe("Del superadmin");
  });

  it("una de otro cliente, borrada o inexistente: 404", async () => {
    doble.membresia(MATEO.id, ID_HUGO, "admin");
    doble.poner("leccion", { ...leccion("L4", ID_HUGO, "Borrada", 4), eliminado_en: "2026-12-01T00:00:00Z" });
    const cookie = await entrar(MATEO);
    for (const id of ["L3", "L4", "NO-ESTA"]) expect((await patch(id, cookie, { titulo: "X" })).status).toBe(404);
    expect(fila("L3").titulo).toBe("De Fernando");
  });

  it("si el central dice que no (RLS, 42501): 403", async () => {
    doble.membresia(MATEO.id, ID_HUGO, "admin");
    const cookie = await entrar(MATEO);
    const original = doble.clienteCon.bind(doble);
    vi.spyOn(doble, "clienteCon").mockImplementation((t) => {
      const c = original(t) as unknown as { from: (n: string) => unknown };
      return {
        ...c,
        from: (n: string) => {
          const q = c.from(n) as Record<string, unknown>;
          q.update = () => ({ eq: () => ({ is: () => ({ select: async () => ({ data: null, error: { message: "denegado", code: "42501" } }) }) }) });
          return q;
        },
      } as never;
    });
    expect((await patch("L2", cookie, { titulo: "X" })).status).toBe(403);
  });

  it("sin sesión, 401", async () => {
    expect((await patch("L2", undefined, { titulo: "X" })).status).toBe(401);
  });
});

describe("DELETE /api/central/formacion/:id (borrado lógico)", () => {
  it("el admin la borra de forma lógica: queda la fila con eliminado_en y ya no sale en la lista", async () => {
    doble.membresia(MATEO.id, ID_HUGO, "admin");
    const cookie = await entrar(MATEO);
    const r = await borrar("L2", cookie);
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ borrada: true });
    expect(typeof fila("L2").eliminado_en).toBe("string");
    const d = await (await formacion.GET(peticion("GET", "/api/central/formacion", { cookie }))).json();
    expect(d.lecciones.map((l: { id: string }) => l.id)).toEqual(["L1"]);
  });

  it("el clipper no borra (403); la de «para todos», el admin tampoco (403); otra de otro cliente, 404", async () => {
    doble.membresia(MATEO.id, ID_HUGO, "clipper");
    let cookie = await entrar(MATEO);
    expect((await borrar("L2", cookie)).status).toBe(403);
    doble.membresia(MATEO.id, ID_HUGO, "admin");
    cookie = await entrar(MATEO);
    expect((await borrar("L1", cookie)).status).toBe(403);
    expect((await borrar("L3", cookie)).status).toBe(404);
    expect(doble.filas("leccion").every((f) => !f.eliminado_en)).toBe(true);
  });

  it("sin sesión, 401", async () => {
    expect((await borrar("L2")).status).toBe(401);
  });
});
