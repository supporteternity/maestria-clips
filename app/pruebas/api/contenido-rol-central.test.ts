// Hallazgo 10 de la auditoría v2 (plan v2 §5): en modo central, la barrera de rol también en las rutas que crean o
// cambian contenido fuera de clips/ediciones: brutos (subir, recortar, transcribir), carruseles (generar gasta Codex),
// guiones, estructuras, ganchos, competencia y fijados con «editar» (usuario y admin de clippers, 403 sin_permiso), y
// los estilos con «crear_estilos» (solo superadmin, admin y director; el clipper tampoco). También con la clave de CLI.
// En modo local (v1) nada cambia. Mismo patrón que editar-rol-central.test.ts (central de mentira, DobleCentral).
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import type Database from "better-sqlite3";
import { prepararApp, peticion, params, cookieDe } from "../ayuda";
import { DobleCentral, MATEO, ANA, ID_HUGO, activarModoCentral, desactivarModoCentral } from "../doble-central";
import { entrarComo } from "../central-fixtura";
import { crearClaveCli } from "@/lib/claves-cli";
import { reiniciarLimites } from "@/lib/limite";
import * as sesion from "@/app/api/sesion/route";
import * as brutos from "@/app/api/brutos/route";
import * as recortar from "@/app/api/brutos/[id]/recortar/route";
import * as transcripciones from "@/app/api/transcripciones/route";
import * as carruseles from "@/app/api/carruseles/route";
import * as carruselesVp from "@/app/api/carruseles/vista-previa/route";
import * as carrusel from "@/app/api/carruseles/[id]/route";
import * as cerrar from "@/app/api/carruseles/[id]/cerrar/route";
import * as cerrarVp from "@/app/api/carruseles/[id]/cerrar/vista-previa/route";
import * as descripcion from "@/app/api/carruseles/[id]/descripcion/route";
import * as descripcionVp from "@/app/api/carruseles/[id]/descripcion/vista-previa/route";
import * as elegir from "@/app/api/carruseles/[id]/elegir/route";
import * as fichaIa from "@/app/api/carruseles/[id]/ficha-ia/route";
import * as fichaIaVp from "@/app/api/carruseles/[id]/ficha-ia/vista-previa/route";
import * as ficha from "@/app/api/carruseles/[id]/ficha/route";
import * as generar from "@/app/api/carruseles/[id]/generar/route";
import * as generarVp from "@/app/api/carruseles/[id]/generar/vista-previa/route";
import * as corregir from "@/app/api/carruseles/[id]/slides/[n]/corregir/route";
import * as corregirVp from "@/app/api/carruseles/[id]/slides/[n]/corregir/vista-previa/route";
import * as marcaCarrusel from "@/app/api/carruseles/marca/route";
import * as fotos from "@/app/api/carruseles/marca/fotos/route";
import * as foto from "@/app/api/carruseles/marca/fotos/[nombre]/route";
import * as guiones from "@/app/api/guiones/route";
import * as rehacer from "@/app/api/guiones/[id]/rehacer/route";
import * as estructuras from "@/app/api/estructuras/route";
import * as etiquetar from "@/app/api/ganchos/etiquetar/route";
import * as competencia from "@/app/api/competencia/route";
import * as buscar from "@/app/api/competencia/[id]/buscar/route";
import * as buscarVp from "@/app/api/competencia/[id]/buscar/vista-previa/route";
import * as fijados from "@/app/api/fijados/route";
import * as estilos from "@/app/api/estilos/route";
import * as estiloEnlace from "@/app/api/estilos/enlace/route";
import * as estiloEnlaceVp from "@/app/api/estilos/enlace/vista-previa/route";
import * as estilo from "@/app/api/estilos/[id]/route";
import * as muestra from "@/app/api/estilos/[id]/muestra/route";
import * as estiloTranscribir from "@/app/api/estilos/[id]/transcribir/route";
import * as estiloReanalizar from "@/app/api/estilos/[id]/reanalizar/route";
import * as validar from "@/app/api/estilos/[id]/validar/route";
import * as ajustes from "@/app/api/estilos/[id]/ajustes/route";
import * as carpeta from "@/app/api/estilos/[id]/carpeta/route";
import * as vistaPrevia from "@/app/api/estilos/[id]/vista-previa/route";

let db: Database.Database;
const NO = "01NOEXISTE";
const COORD = { id: "6b1d2a3c-0000-4000-8000-00000000000d", email: "coord@prueba.local", contrasena: "prueba-1234" };
const LUCIA = { id: "6b1d2a3c-0000-4000-8000-00000000000e", email: "lucia@prueba.local", contrasena: "prueba-1234" };

/** Hace la petición: (método, ruta, cuerpo). Un FormData va como multipart; lo demás, como JSON. */
type Hacer = (metodo: string, ruta: string, cuerpo?: unknown) => Request;
type Llamada = readonly [string, () => Promise<Response>];

function formulario(): FormData {
  const f = new FormData();
  f.set("frases", "Uno");
  return f;
}

/** Las rutas que crean o cambian contenido con la acción «editar». */
function llamadasEditar(h: Hacer): Llamada[] {
  const id = { id: NO };
  const slide = { id: NO, n: "1" };
  return [
    ["brutos (subir/descargar)", () => brutos.POST(h("POST", "/api/brutos", { url: "https://www.youtube.com/watch?v=abc" }))],
    ["brutos/recortar", () => recortar.POST(h("POST", `/api/brutos/${NO}/recortar`, {}), params(id))],
    ["transcripciones", () => transcripciones.POST(h("POST", "/api/transcripciones", { video: NO }))],
    ["carruseles (crear)", () => carruseles.POST(h("POST", "/api/carruseles", { modo: "nada" }))],
    ["carruseles/vista-previa", () => carruselesVp.POST(h("POST", "/api/carruseles/vista-previa", { modo: "instagram", enlace: "no-es-un-enlace" }))],
    ["carruseles/:id (borrar)", () => carrusel.DELETE(h("DELETE", `/api/carruseles/${NO}`), params(id))],
    ["carruseles/cerrar", () => cerrar.POST(h("POST", `/api/carruseles/${NO}/cerrar`, {}), params(id))],
    ["carruseles/cerrar/vista-previa", () => cerrarVp.POST(h("POST", `/api/carruseles/${NO}/cerrar/vista-previa`, {}), params(id))],
    ["carruseles/descripcion", () => descripcion.POST(h("POST", `/api/carruseles/${NO}/descripcion`, {}), params(id))],
    ["carruseles/descripcion/vista-previa", () => descripcionVp.POST(h("POST", `/api/carruseles/${NO}/descripcion/vista-previa`, {}), params(id))],
    ["carruseles/elegir", () => elegir.POST(h("POST", `/api/carruseles/${NO}/elegir`, { orden: [1] }), params(id))],
    ["carruseles/ficha-ia", () => fichaIa.POST(h("POST", `/api/carruseles/${NO}/ficha-ia`, {}), params(id))],
    ["carruseles/ficha-ia/vista-previa", () => fichaIaVp.POST(h("POST", `/api/carruseles/${NO}/ficha-ia/vista-previa`, {}), params(id))],
    ["carruseles/ficha", () => ficha.PUT(h("PUT", `/api/carruseles/${NO}/ficha`, { ficha: {} }), params(id))],
    ["carruseles/generar", () => generar.POST(h("POST", `/api/carruseles/${NO}/generar`, {}), params(id))],
    ["carruseles/generar/vista-previa", () => generarVp.POST(h("POST", `/api/carruseles/${NO}/generar/vista-previa`, {}), params(id))],
    ["carruseles/corregir", () => corregir.POST(h("POST", `/api/carruseles/${NO}/slides/1/corregir`, {}), params(slide))],
    ["carruseles/corregir/vista-previa", () => corregirVp.POST(h("POST", `/api/carruseles/${NO}/slides/1/corregir/vista-previa`, { cambio: "x" }), params(slide))],
    ["carruseles/marca", () => marcaCarrusel.PUT(h("PUT", "/api/carruseles/marca", { tope: "no" }))],
    ["carruseles/marca/fotos", () => fotos.POST(h("POST", "/api/carruseles/marca/fotos", {}))],
    ["carruseles/marca/fotos/:nombre (borrar)", () => foto.DELETE(h("DELETE", "/api/carruseles/marca/fotos/x.jpg"), params({ nombre: "x.jpg" }))],
    ["guiones", () => guiones.POST(h("POST", "/api/guiones", {}))],
    ["guiones/rehacer", () => rehacer.POST(h("POST", `/api/guiones/${NO}/rehacer`, {}), params(id))],
    ["estructuras", () => estructuras.POST(h("POST", "/api/estructuras", { video_competencia_id: NO }))],
    ["ganchos/etiquetar", () => etiquetar.POST(h("POST", "/api/ganchos/etiquetar", {}))],
    ["competencia", () => competencia.POST(h("POST", "/api/competencia", {}))],
    ["competencia/buscar", () => buscar.POST(h("POST", `/api/competencia/${NO}/buscar`, {}), params(id))],
    ["competencia/buscar/vista-previa", () => buscarVp.POST(h("POST", `/api/competencia/${NO}/buscar/vista-previa`, {}), params(id))],
    ["fijados", () => fijados.POST(h("POST", "/api/fijados", formulario()))],
  ];
}

/** Las rutas que crean o cambian estilos de edición, con la acción «crear_estilos». */
function llamadasEstilos(h: Hacer): Llamada[] {
  const id = { id: NO };
  return [
    ["estilos (crear)", () => estilos.POST(h("POST", "/api/estilos", {}))],
    ["estilos/enlace", () => estiloEnlace.POST(h("POST", "/api/estilos/enlace", {}))],
    ["estilos/enlace/vista-previa", () => estiloEnlaceVp.POST(h("POST", "/api/estilos/enlace/vista-previa", { url: "https://example.com", nombre: "x" }))],
    ["estilos/:id (borrar)", () => estilo.DELETE(h("DELETE", `/api/estilos/${NO}`), params(id))],
    ["estilos/muestra", () => muestra.POST(h("POST", `/api/estilos/${NO}/muestra`, {}), params(id))],
    ["estilos/transcribir", () => estiloTranscribir.POST(h("POST", `/api/estilos/${NO}/transcribir`, {}), params(id))],
    ["estilos/reanalizar", () => estiloReanalizar.POST(h("POST", `/api/estilos/${NO}/reanalizar`, {}), params(id))],
    ["estilos/validar", () => validar.POST(h("POST", `/api/estilos/${NO}/validar`, {}), params(id))],
    ["estilos/ajustes", () => ajustes.PUT(h("PUT", `/api/estilos/${NO}/ajustes`, {}), params(id))],
    ["estilos/carpeta", () => carpeta.PUT(h("PUT", `/api/estilos/${NO}/carpeta`, { carpeta: "Viral" }), params(id))],
    ["estilos/vista-previa", () => vistaPrevia.POST(h("POST", `/api/estilos/${NO}/vista-previa`, {}), params(id))],
  ];
}

function cuerpoDe(cuerpo: unknown): { body?: BodyInit; headers: Record<string, string> } {
  if (cuerpo === undefined) return { headers: {} };
  if (cuerpo instanceof FormData) return { body: cuerpo, headers: {} };
  return { body: JSON.stringify(cuerpo), headers: { "content-type": "application/json" } };
}

const conCookie =
  (cookie: string): Hacer =>
  (metodo, ruta, cuerpo) => {
    const { body, headers } = cuerpoDe(cuerpo);
    return new Request(`http://127.0.0.1:3000${ruta}`, { method: metodo, headers: { ...headers, cookie }, body });
  };

const conClave =
  (clave: string): Hacer =>
  (metodo, ruta, cuerpo) => {
    const { body, headers } = cuerpoDe(cuerpo);
    return new Request(`http://127.0.0.1:4317${ruta}`, {
      method: metodo,
      headers: { ...headers, authorization: `Bearer ${clave}`, "x-mclips-quien": "claude_cli" },
      body,
    });
  };

async function esperar403(llamadas: Llamada[]): Promise<void> {
  for (const [nombre, llamar] of llamadas) {
    const r = await llamar();
    expect(r.status, nombre).toBe(403);
    expect((await r.json()).error.codigo, nombre).toBe("sin_permiso");
  }
}

async function esperarNo403(llamadas: Llamada[]): Promise<void> {
  for (const [nombre, llamar] of llamadas) expect((await llamar()).status, nombre).not.toBe(403);
}

describe("modo central: rol en las rutas que crean o cambian contenido", () => {
  let doble: DobleCentral;

  beforeEach(() => {
    ({ db } = prepararApp());
    reiniciarLimites();
    activarModoCentral();
    doble = new DobleCentral().instalar();
    for (const u of [MATEO, ANA, COORD, LUCIA]) doble.usuario(u);
    doble.cliente(ID_HUGO, "Hugo · Digital Guidance");
    doble.membresia(MATEO.id, ID_HUGO, "director");
    doble.membresia(ANA.id, ID_HUGO, "usuario");
    doble.membresia(COORD.id, ID_HUGO, "admin_clippers");
    doble.membresia(LUCIA.id, ID_HUGO, "clipper");
  });

  afterEach(() => {
    doble.quitar();
    desactivarModoCentral();
  });

  for (const [quien, u] of [["usuario", ANA], ["admin de clippers", COORD]] as const) {
    it(`el ${quien} recibe 403 sin_permiso al crear o cambiar contenido y estilos (y no se encola nada)`, async () => {
      const { cookie } = await entrarComo(u);
      await esperar403(llamadasEditar(conCookie(cookie)));
      await esperar403(llamadasEstilos(conCookie(cookie)));
      expect(db.prepare("SELECT COUNT(*) AS n FROM trabajo").get()).toEqual({ n: 0 });
    });
  }

  it("el usuario sí lee los carruseles y los estilos", async () => {
    const { cookie } = await entrarComo(ANA);
    expect((await carruseles.GET(peticion("GET", "/api/carruseles", { cookie }))).status).toBe(200);
    expect((await estilos.GET(peticion("GET", "/api/estilos", { cookie }))).status).toBe(200);
  });

  it("el director pasa las dos barreras", async () => {
    const { cookie } = await entrarComo(MATEO);
    await esperarNo403(llamadasEditar(conCookie(cookie)));
    await esperarNo403(llamadasEstilos(conCookie(cookie)));
  });

  it("el clipper edita (pasa «editar») pero no crea ni cambia estilos (403 sin_permiso)", async () => {
    const { cookie } = await entrarComo(LUCIA);
    await esperarNo403(llamadasEditar(conCookie(cookie)));
    await esperar403(llamadasEstilos(conCookie(cookie)));
  });

  it("la clave de CLI de un usuario tampoco: en modo central las claves mclips_ no valen (S1-3, 401)", async () => {
    await entrarComo(ANA); // deja en este equipo la sesión de ANA con su rol (usuario) en Hugo
    const { clave } = crearClaveCli(db, { persona_id: ANA.id, marca_id: ID_HUGO }, "cli de ana");
    for (const [nombre, llamar] of [...llamadasEditar(conClave(clave)), ...llamadasEstilos(conClave(clave))]) {
      expect((await llamar()).status, nombre).toBe(401);
    }
    expect(db.prepare("SELECT COUNT(*) AS n FROM trabajo").get()).toEqual({ n: 0 });
  });
});

describe("modo local (v1): la barrera no hace nada", () => {
  it("ninguna de esas rutas da 403", async () => {
    ({ db } = prepararApp());
    reiniciarLimites();
    const r = await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: "dueno@ejemplo.com", contrasena: "contrasena-larga" } }));
    expect(r.status).toBe(201);
    const cookie = cookieDe(r);
    await esperarNo403(llamadasEditar(conCookie(cookie)));
    await esperarNo403(llamadasEstilos(conCookie(cookie)));
  });
});
