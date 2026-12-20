// B9 · integración de la oleada 2: Historias 2 a 6 de specs/002-maestria-clips-v2/spec.md contra el central LOCAL, con
// las rutas de la app y varios equipos (cada uno, su SQLite y su carpeta), como trabajaría el equipo de verdad:
// coord asigna una cuenta de TikTok a mateo → mateo la ve → mateo en prueba envía a revisión → navarro pide cambios y
// aprueba → la app de mateo hace los encargos → navarro le da el check → mateo publica (Zernio simulado) → la métrica
// entra por `metricas-hora` → el pago del mes cuadra → hugo lo ve en /publicado sin poder editar → Claude por MCP con
// claves → estilos, fijados y formación. Un `it` por escenario de aceptación (y alguno más donde el escenario cruza).
// SQL directo solo para preparar datos (service_role). Lo que aún no esté hecho iría con `it.fails` y la causa (hoy, nada).
//
// Cómo se ejecuta (candado, db reset, funciones mcp y metricas-hora servidas y paradas al acabar):
//   bash app/pruebas/central/oleada2-historias.sh
// Sin funciones servidas (MCLIPS_FUNCIONES distinto de 1), la Historia 5 y la lectura horaria se saltan.
// Zernio simulado (MCLIPS_SIMULAR=1 en vitest.config.mts): nada sale de este equipo salvo hacia 127.0.0.1.
import fs from "node:fs";
import path from "node:path";
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { prepararApp, peticion, params } from "../ayuda";
import { crearVersion, entrarComo } from "../central-fixtura";
import { correosPara, enlaceDelBuzon, URL_CENTRAL, ANON, HUGO, CRIS, CUENTA_MATEO, CUENTA_LUCIA, CUENTA_OFICIAL, PUB_MATEO, PUB_LUCIA, PUB_ANA, CONTRASENA, SEMILLA, servicio, como, nuevoEquipo, en, type Equipo, type Persona, atenderTodos, confirmarEnZernio } from "./ayuda-central";
import { vaciarBandeja } from "@/lib/central/bandeja";
import { atenderEncargos } from "@/lib/central/encargos";
import { tokenCentralDe } from "@/lib/central/sesion-central";
import { sincronizarCuentas } from "@/lib/central/cuentas-central";
import { olvidarTokens } from "@/lib/confirmacion";
import { reiniciarLimites } from "@/lib/limite";
import { ejecutarMotor, type PedidoMotor } from "@/lib/motores";
import { menuDe } from "@/componentes/navegacion-v2";
import type { Rol } from "@/lib/central/tipos";
import * as sesionRuta from "@/app/api/sesion/route";
import * as clientesRuta from "@/app/api/central/clientes/route";
import * as invitarRuta from "@/app/api/central/equipo/invitar/route";
import * as enlaceAccesoRuta from "@/app/api/central/equipo/enlace-acceso/route";
import * as contrasenaNuevaRuta from "@/app/api/central/contrasena-nueva/route";
import * as solicitudesRuta from "@/app/api/central/solicitudes/route";
import * as aprobarRuta from "@/app/api/central/solicitudes/[id]/aprobar/route";
import * as clientesAdminRuta from "@/app/api/central/clientes-admin/route";
import * as clippersRuta from "@/app/api/central/clippers/route";
import * as cuentasRuta from "@/app/api/cuentas/route";
import * as previaRuta from "@/app/api/publicaciones/vista-previa/route";
import * as publicarRuta from "@/app/api/publicaciones/route";
import * as revisionRuta from "@/app/api/central/revision/route";
import * as revisarRuta from "@/app/api/central/revision/[id]/route";
import * as conexionRuta from "@/app/api/conexiones/[servicio]/route";
import * as metasRuta from "@/app/api/central/metas/route";
import * as pagosRuta from "@/app/api/central/pagos/route";
import * as publicadoRuta from "@/app/api/central/publicado/route";
import * as clavesRuta from "@/app/api/claves-cli/route";
import * as estiloPublicarRuta from "@/app/api/estilos/[id]/publicar/route";
import * as estilosSincronizarRuta from "@/app/api/estilos/sincronizar/route";
import * as estilosCarpetasRuta from "@/app/api/estilos/carpetas/route";
import * as fijadosRuta from "@/app/api/fijados/route";
import * as fijadosPublicarRuta from "@/app/api/fijados/publicar/route";
import * as formacionRuta from "@/app/api/central/formacion/route";
import * as leccionVistaRuta from "@/app/api/central/formacion/[id]/vista/route";
import * as versionesRuta from "@/app/api/clips/[id]/versiones/route";
import * as editarRuta from "@/app/api/clips/[id]/editar/route";
import * as cambiosRuta from "@/app/api/ediciones/[id]/cambios/route";

// El motor fijado_youtube (HyperFrames) lo cubre su pytest; aquí se sustituye por un doble que deja 1 JPG por frase.
// Los demás motores pasan tal cual.
vi.mock("@/lib/motores", async (importOriginal) => {
  const o = await importOriginal<typeof import("@/lib/motores")>();
  return { ...o, ejecutarMotor: vi.fn(o.ejecutarMotor) };
});

const FUNCIONES = process.env.MCLIPS_FUNCIONES === "1";
const CLAVE_METRICAS = process.env.MCLIPS_METRICAS_CLAVE ?? "";
const { fernando: FERNANDO, luis: LUIS, navarro: NAVARRO, coord: COORD, mateo: MATEO, lucia: LUCIA, hugo: HUGO_U } = SEMILLA;
const marca = String(Date.now()).slice(-7);
const correo = (n: string) => `b9-${n}-${marca}@prueba.local`;
const DRIVE = "https://drive.google.com/drive/folders/b9-mateo";
/** Huella dHash (16 hex) del mismo vídeo en dos equipos (Historia 3.4). */
const HUELLA_REPETIDA = "3c3c3c3c3c3c3c3c";
/**
 * Id de Zernio propio de cada cuenta: las reglas FR-031 tratan como la misma cuenta las que comparten id de Zernio
 * (publicaciones_de_cuenta), así que cada una lleva el suyo. 24 hex, como los de Zernio.
 */
let zernios = 0;
const zernioNuevo = () => `b9${marca}${String(++zernios).padStart(15, "0")}`.slice(0, 24);

type Json = Record<string, unknown>;
const json = async (r: Response): Promise<Json> => (await r.json()) as Json;
const hace = (dias: number) => new Date(Date.now() - dias * 86_400_000).toISOString();

interface Sesion {
  cookie: string;
  tokenLocal: string;
}

/** Entra en la app de un equipo y elige el cliente (el selector de la barra lateral). Devuelve la cookie y el rol. */
async function entrarYElegir(e: Equipo, u: Persona, cliente = HUGO): Promise<Sesion & { rol: Rol }> {
  return en(e, async () => {
    const s = await entrarComo(u);
    const r = await clientesRuta.PUT(peticion("PUT", "/api/central/clientes", { cookie: s.cookie, cuerpo: { cliente_id: cliente } }));
    expect(r.status, `${u.email} elige ${cliente}`).toBe(200);
    return { ...s, rol: (await json(r)).rol as Rol };
  });
}

const tokenDe = (e: Equipo, s: Sesion) => en(e, async () => (await tokenCentralDe(s.tokenLocal))!);

/** vista previa + publicar (las dos rutas de la app). Devuelve la respuesta de la vista previa si no da 200. */
async function publicar(e: Equipo, s: Sesion, cuerpo: Json): Promise<{ previa: Response; publicada?: Json }> {
  return en(e, async () => {
    const previa = await previaRuta.POST(peticion("POST", "/api/publicaciones/vista-previa", { cookie: s.cookie, cuerpo }));
    if (previa.status !== 200) return { previa };
    const v = await json(previa.clone());
    const r = await publicarRuta.POST(peticion("POST", "/api/publicaciones", { cookie: s.cookie, cuerpo: { confirmar: true, token_confirmacion: v.token_confirmacion } }));
    expect(r.status, JSON.stringify(await r.clone().json())).toBe(201);
    return { previa, publicada: (await json(r)).publicacion as Json };
  });
}

/** Fallos de la bandeja (lo que el central rechazó). */
const fallidas = (e: Equipo) => e.db.prepare("SELECT tabla, ultimo_error FROM bandeja_central WHERE intentos > 0").all();

describe.skipIf(!URL_CENTRAL || !ANON)("oleada 2 · Historias 2 a 6 contra el central local (B9)", () => {
  let sb: SupabaseClient;
  // Equipos: cada persona que trabaja con la app, en su Mac.
  let oficina: Equipo; // fernando, luis y quien entra solo a mirar
  let eqMateo: Equipo;
  let eqLucia: Equipo;
  let eqNavarro: Equipo;
  let eqCoord: Equipo;
  let eqHugo: Equipo;
  let eqNuevo: Equipo;
  let mateo: Sesion;
  let navarro: Sesion;
  let coord: Sesion;
  // Lo que se va creando y usan las historias siguientes.
  let tiktok = "";
  let cuentaProporcion = "";
  let cuentaFijado = "";
  let envioCambios = "";
  let envioAprobado = "";
  let pubEncargo = "";
  const nuevoClipper = { id: "", email: correo("clipper"), contrasena: CONTRASENA };
  const semillaPublicadaEn = new Map<string, string>();
  const limpiar = { usuarios: [] as string[], cuentas: [] as string[], publicaciones: [] as string[], claves: [] as string[], lecciones: [] as string[], estilos: [] as string[] };

  beforeAll(async () => {
    sb = servicio();
    oficina = { nombre: "oficina", ...prepararApp() };
    eqMateo = nuevoEquipo("mateo");
    eqLucia = nuevoEquipo("lucia");
    eqNavarro = nuevoEquipo("navarro");
    eqCoord = nuevoEquipo("coord");
    eqHugo = nuevoEquipo("hugo");
    eqNuevo = nuevoEquipo("nuevo");
    // Preparar datos (service_role): las publicaciones de la semilla tienen publicada_en = now() del db reset y la regla de
    // 30 minutos pararía cualquier publicación en esas cuentas; se pasan a hace 5 días (y se devuelven al acabar).
    const { data: semilla, error } = await sb.from("publicacion").select("id, publicada_en").in("id", [PUB_MATEO, PUB_LUCIA, PUB_ANA]);
    if (error) throw new Error(error.message);
    for (const f of semilla ?? []) semillaPublicadaEn.set(f.id as string, f.publicada_en as string);
    await sb.from("publicacion").update({ publicada_en: hace(5) }).in("id", [PUB_MATEO, PUB_LUCIA, PUB_ANA]);
    // Las cuentas de la semilla no traen id de Zernio (lo pone quien las conecta): el de las respuestas grabadas.
    for (const id of [CUENTA_MATEO, CUENTA_LUCIA, CUENTA_OFICIAL]) await sb.from("cuenta_social").update({ zernio_cuenta_id: zernioNuevo() }).eq("id", id);
    // La semilla deja a mateo en prueba; por si una pasada anterior lo cambió.
    await sb.from("membresia").update({ en_prueba: true }).eq("persona_id", MATEO.id).eq("cliente_id", HUGO);
  });

  beforeEach(() => {
    olvidarTokens();
    reiniciarLimites();
  });

  afterAll(async () => {
    if (!sb) return;
    const errores: string[] = [];
    const quitar = async (tabla: string, col: string, valores: string[]) => {
      if (!valores.length) return;
      const { error } = await sb.from(tabla).delete().in(col, valores);
      if (error) errores.push(`${tabla}: ${error.message}`);
    };
    for (const [id, cuando] of semillaPublicadaEn) await sb.from("publicacion").update({ publicada_en: cuando }).eq("id", id);
    await sb.from("membresia").update({ en_prueba: true }).eq("persona_id", MATEO.id).eq("cliente_id", HUGO);
    await sb.from("cuenta_social").update({ zernio_cuenta_id: null }).in("id", [CUENTA_MATEO, CUENTA_LUCIA, CUENTA_OFICIAL]);
    await sb.from("encargo").delete().in("datos->>envio_id", [envioCambios, envioAprobado].filter(Boolean));
    await quitar("envio_revision", "id", [envioCambios, envioAprobado].filter(Boolean));
    const pubs = (await sb.from("publicacion").select("id").in("cuenta_social_id", [...limpiar.cuentas, CUENTA_MATEO, CUENTA_OFICIAL])).data?.map((x) => x.id as string) ?? [];
    const nuevas = [...new Set([...limpiar.publicaciones, ...pubs])].filter((id) => !semillaPublicadaEn.has(id));
    await quitar("metrica", "publicacion_id", nuevas);
    await quitar("evento_clip", "id", nuevas);
    await quitar("publicacion", "id", nuevas);
    await quitar("cuenta_social", "id", limpiar.cuentas);
    await quitar("clave_mcp", "id", limpiar.claves);
    await sb.from("actividad").delete().like("clave_nombre", `B9 % ${marca}`);
    await sb.from("pago_mes").delete().eq("cliente_id", HUGO).eq("estado", "abierto");
    await quitar("leccion_vista", "leccion_id", limpiar.lecciones);
    await quitar("leccion", "id", limpiar.lecciones);
    for (const id of limpiar.estilos) {
      const { data } = await sb.from("estilo_publicado").select("ruta_storage").eq("id", id).maybeSingle();
      if (data) {
        const ruta = data.ruta_storage as string;
        const { data: lista } = await sb.storage.from("estilos").list(ruta);
        const rutas = (lista ?? []).filter((x) => x.id).map((x) => `${ruta}/${x.name}`);
        if (rutas.length) await sb.storage.from("estilos").remove(rutas);
      }
    }
    await quitar("estilo_publicado", "id", limpiar.estilos);
    await sb.from("solicitud_acceso").delete().like("email", `b9-%-${marca}@prueba.local`);
    for (const id of limpiar.usuarios) {
      const { error } = await sb.auth.admin.deleteUser(id);
      if (error) errores.push(`usuario ${id}: ${error.message}`);
    }
    expect(errores).toEqual([]);
  });

  // ───────────────────────────── Historia 2 · Roles, equipo y clientes ─────────────────────────────
  describe("Historia 2 · roles, equipo y clientes", () => {
    const MENUS: Record<Rol, string[]> = {
      superadmin: ["/", "/clientes", "/equipo", "/clippers", "/cuentas", "/competencia", "/videos#guiones", "/versiones", "/estilos", "/carruseles", "/jugo", "/fijados", "/publicar", "/revision", "/trials", "/metricas", "/reels", "/pagos", "/formacion", "/logs", "/logs?pestana=errores", "/sistema", "/ajustes", "/marca"],
      admin: ["/", "/clientes", "/equipo", "/clippers", "/cuentas", "/competencia", "/videos#guiones", "/versiones", "/estilos", "/carruseles", "/jugo", "/fijados", "/publicar", "/revision", "/trials", "/metricas", "/reels", "/pagos", "/formacion", "/logs", "/logs?pestana=errores", "/ajustes", "/marca"],
      director: ["/", "/equipo", "/clippers", "/cuentas", "/competencia", "/videos#guiones", "/versiones", "/estilos", "/carruseles", "/jugo", "/fijados", "/publicar", "/revision", "/trials", "/metricas", "/reels", "/pagos", "/ajustes", "/marca"],
      admin_clippers: ["/", "/equipo", "/clippers", "/cuentas", "/pagos", "/formacion", "/ajustes"],
      clipper: ["/", "/competencia", "/videos#guiones", "/versiones", "/carruseles", "/jugo", "/fijados", "/publicar", "/revision", "/cuentas", "/pagos", "/formacion", "/ajustes"],
      usuario: ["/", "/publicado", "/brutos", "/cuentas", "/ajustes"],
    };

    it("2.1 · cada uno de los 6 roles entra, elige Hugo y ve el menú de su rol y nada más", async () => {
      const quien: [Persona, Rol][] = [
        [FERNANDO, "superadmin"],
        [LUIS, "admin"],
        [NAVARRO, "director"],
        [COORD, "admin_clippers"],
        [MATEO, "clipper"],
        [HUGO_U, "usuario"],
      ];
      for (const [u, rol] of quien) {
        const s = await entrarYElegir(oficina, u);
        expect(s.rol, u.email).toBe(rol);
        const g = await en(oficina, async () => json(await sesionRuta.GET(peticion("GET", "/api/sesion", { cookie: s.cookie }))));
        expect(g.rol, u.email).toBe(rol);
        const hrefs = menuDe(g.rol as Rol).flatMap((x) => ("href" in x ? [x.href] : []));
        expect(hrefs, u.email).toEqual(MENUS[rol]);
        // «Y nada más», también en el servidor: lo que no está en su menú, la ruta lo niega.
        await en(oficina, async () => {
          const claves = await json(await clavesRuta.GET(peticion("GET", "/api/claves-cli", { cookie: s.cookie })));
          expect(claves.puede_crear, `${u.email} · claves`).toBe(rol === "superadmin");
          const nuevo = await clientesAdminRuta.POST(peticion("POST", "/api/central/clientes-admin", { cookie: s.cookie, cuerpo: { nombre: `B9 no ${marca}` } }));
          if (rol !== "superadmin") expect(nuevo.status, `${u.email} · nuevo cliente`).toBe(403);
          else await sb.from("cliente").delete().eq("id", (await json(nuevo)).id as string); // fernando sí: se quita
          if (rol === "usuario") expect((await pagosRuta.GET(peticion("GET", "/api/central/pagos", { cookie: s.cookie }))).status).toBe(403);
        });
      }
    });

    it("2.2 · un clipper no recibe datos de otro cliente ni de otro clipper, ni por la app ni llamando al servidor (RLS)", async () => {
      const yo = await como(MATEO.email);
      for (const [tabla, id] of [
        ["publicacion", PUB_LUCIA],
        ["publicacion", PUB_ANA],
        ["cuenta_social", CUENTA_LUCIA],
        ["cliente", CRIS],
      ] as const) {
        const { data, error } = await yo.from(tabla).select("id").eq("id", id);
        expect(error, `${tabla} ${id}`).toBeNull();
        expect(data, `${tabla} ${id}`).toEqual([]);
      }
      const { data: mias } = await yo.from("publicacion").select("persona_id");
      expect(new Set((mias ?? []).map((x) => x.persona_id))).toEqual(new Set([MATEO.id]));
      // Por la app: el cliente de Fernando no se puede elegir y la pantalla Clippers solo le da su fila.
      const s = await entrarYElegir(oficina, MATEO);
      await en(oficina, async () => {
        const otro = await clientesRuta.PUT(peticion("PUT", "/api/central/clientes", { cookie: s.cookie, cuerpo: { cliente_id: CRIS } }));
        expect(otro.status).toBe(403);
        const c = await json(await clippersRuta.GET(peticion("GET", "/api/central/clippers", { cookie: s.cookie })));
        expect((c.clippers as { persona_id: string }[]).map((x) => x.persona_id)).toEqual([MATEO.id]);
      });
    });

    it("2.3 · «Pide acceso» con el enlace del cliente: no entra hasta que un admin lo aprueba con un rol; después entra con ese rol", async () => {
      const email = correo("pide");
      // DECISIONES 3.8: luis saca el enlace para pedir acceso a Hugo; sin él no se pide a ciegas.
      const luisEnlace = await entrarYElegir(oficina, LUIS);
      const { enlace } = await en(oficina, async () => json(await enlaceAccesoRuta.GET(peticion("GET", "/api/central/equipo/enlace-acceso", { cookie: luisEnlace.cookie }))));
      const codigo = new URL(enlace as string).searchParams.get("acceso");
      expect(codigo).toBeTruthy();
      await en(oficina, async () => {
        const ciega = await solicitudesRuta.POST(peticion("POST", "/api/central/solicitudes", { cuerpo: { nombre: "Pide B9", email, contrasena: CONTRASENA } }));
        expect(ciega.status).toBe(400);
        expect(((await json(ciega)).error as { codigo: string }).codigo).toBe("sin_enlace");
        const r = await solicitudesRuta.POST(peticion("POST", "/api/central/solicitudes", { cuerpo: { nombre: "Pide B9", email, contrasena: CONTRASENA, codigo } }));
        expect(r.status).toBe(201);
        const antes = await sesionRuta.POST(peticion("POST", "/api/sesion", { cuerpo: { email, contrasena: CONTRASENA } }));
        expect(antes.status).toBe(403);
      });
      const { data: s } = await sb.from("solicitud_acceso").select("id, estado, cliente_id").eq("email", email).single();
      expect(s!.estado).toBe("pendiente");
      expect(s!.cliente_id).toBe(HUGO);
      const { data: u } = await sb.from("persona").select("id").eq("email", email).single();
      limpiar.usuarios.push(u!.id as string);
      const luis = await entrarYElegir(oficina, LUIS);
      await en(oficina, async () => {
        const a = await aprobarRuta.POST(peticion("POST", `/api/central/solicitudes/${s!.id}/aprobar`, { cookie: luis.cookie, cuerpo: { rol: "clipper", cliente_id: HUGO } }), params({ id: s!.id as string }));
        expect(a.status).toBe(200);
      });
      const dentro = await entrarYElegir(oficina, { id: "", email, contrasena: CONTRASENA });
      expect(dentro.rol).toBe("clipper");
    });

    it("2.4 · un admin invita hasta director; un director o un admin de clippers, solo clipper (app y servidor)", async () => {
      const luis = await entrarYElegir(oficina, LUIS);
      coord = await entrarYElegir(eqCoord, COORD);
      navarro = await entrarYElegir(eqNavarro, NAVARRO);
      const invitar = (e: Equipo, s: Sesion, email: string, rol: string) =>
        en(e, async () => (await invitarRuta.POST(peticion("POST", "/api/central/equipo/invitar", { cookie: s.cookie, cuerpo: { email, rol, cliente_id: HUGO } }))).status);
      expect(await invitar(oficina, luis, correo("director"), "director")).toBe(200);
      expect(await invitar(oficina, luis, correo("admin"), "admin")).toBe(403);
      expect(await invitar(eqNavarro, navarro, correo("dir2"), "director")).toBe(403);
      expect(await invitar(eqCoord, coord, correo("dir3"), "director")).toBe(403);
      const antesDelEmail = await correosPara(nuevoClipper.email);
      // Si la función `invitar` está servida lo dice la respuesta, no MCLIPS_FUNCIONES: `supabase start` con edge_runtime
      // la sirve sola en cuanto el contenedor está listo (con el Mac cargado, a veces aún no), y así la prueba no depende de eso.
      const invitado = await en(eqCoord, async () => {
        const r = await invitarRuta.POST(peticion("POST", "/api/central/equipo/invitar", { cookie: coord.cookie, cuerpo: { email: nuevoClipper.email, rol: "clipper", cliente_id: HUGO } }));
        return { status: r.status, email: (await json(r)).email };
      });
      expect(invitado.status).toBe(200);
      const emailEnviado = invitado.email === "enviado";
      // Saltándose la app, el central dice lo mismo.
      expect((await (await como(LUIS.email)).rpc("invitar", { email: correo("admin"), cliente: HUGO, rol: "admin" })).error?.code).toBe("42501");
      expect((await (await como(COORD.email)).rpc("invitar", { email: correo("dir3"), cliente: HUGO, rol: "director" })).error?.code).toBe("42501");
      if (!emailEnviado) {
        // Sin la función `invitar` servida no sale el email: la invitación queda guardada y «Pide acceso» con ese email y el
        // enlace del cliente entra al momento (S2-4: sin código, «sin_enlace», como cualquier email).
        const codigo = (await (await como(COORD.email)).rpc("enlace_pedir_acceso", { cliente: HUGO })).data as string;
        await en(eqNuevo, async () => {
          const r = await solicitudesRuta.POST(peticion("POST", "/api/central/solicitudes", { cuerpo: { nombre: "Clipper B9", email: nuevoClipper.email, contrasena: CONTRASENA, codigo } }));
          expect(await json(r)).toEqual({ estado: "activa" });
        });
      } else {
        // R3 + DECISIONES 2.3 (c). La invitación llega por email (Mailpit) y crea ya la cuenta en Auth, sin contraseña.
        // (b) «Pide acceso» con ese email no crea nada ni abre sesión.
        await en(eqNuevo, async () => {
          const r = await solicitudesRuta.POST(peticion("POST", "/api/central/solicitudes", { cuerpo: { nombre: "Clipper B9", email: nuevoClipper.email, contrasena: CONTRASENA } }));
          // Auditoría 18-dic: la misma respuesta neutra que cualquier email sin enlace (sin oráculo).
          expect(r.status).toBe(400);
          const e = (await json(r)).error as { codigo: string; mensaje: string };
          expect(e.codigo).toBe("sin_enlace");
          const entrar = await sesionRuta.POST(peticion("POST", "/api/sesion", { cuerpo: { email: nuevoClipper.email, contrasena: CONTRASENA } }));
          expect(entrar.status).toBe(401);
        });
        // (a) El invitado entra por el enlace del email: vuelve a /bienvenida de la app con el servidor (URL + anon, nunca
        // la de servicio) y los tokens de la invitación; elige su contraseña y entra con el rol de la invitación.
        const { enlace } = await enlaceDelBuzon(nuevoClipper.email, antesDelEmail);
        const ir = await fetch(enlace, { redirect: "manual" });
        const destino = new URL(ir.headers.get("location") ?? "");
        expect(`${destino.origin}${destino.pathname}`).toBe("http://127.0.0.1:3000/bienvenida");
        expect(JSON.parse(Buffer.from(destino.searchParams.get("unirme")!, "base64url").toString("utf8"))).toEqual({ url: URL_CENTRAL!.replace(/\/+$/, ""), anon: ANON });
        const hash = new URLSearchParams(destino.hash.slice(1));
        expect(hash.get("type")).toBe("invite");
        await en(eqNuevo, async () => {
          const r = await contrasenaNuevaRuta.POST(peticion("POST", "/api/central/contrasena-nueva", { cuerpo: { access_token: hash.get("access_token"), refresh_token: hash.get("refresh_token"), contrasena: CONTRASENA } }));
          expect(await json(r)).toEqual({ cambiada: true });
          // Ya con su contraseña, «Pide acceso» con ese email ya no dice «invitación pendiente».
          const otra = await solicitudesRuta.POST(peticion("POST", "/api/central/solicitudes", { cuerpo: { nombre: "Clipper B9", email: nuevoClipper.email, contrasena: CONTRASENA } }));
          expect(((await json(otra)).error as { codigo: string }).codigo).not.toBe("invitacion_pendiente");
        });
        expect((await entrarYElegir(eqNuevo, nuevoClipper)).rol).toBe("clipper");
      }
      const { data: per } = await sb.from("persona").select("id").eq("email", nuevoClipper.email).single();
      nuevoClipper.id = per!.id as string;
      limpiar.usuarios.push(nuevoClipper.id);
      const { data: m } = await sb.from("membresia").select("rol, responsable_id, en_prueba").eq("persona_id", nuevoClipper.id).eq("cliente_id", HUGO).single();
      expect(m).toEqual({ rol: "clipper", responsable_id: COORD.id, en_prueba: true });
      const { data: invitados } = await sb.from("persona").select("id").like("email", `b9-%-${marca}@prueba.local`);
      for (const x of invitados ?? []) if (!limpiar.usuarios.includes(x.id as string)) limpiar.usuarios.push(x.id as string);
    });
  });

  // ───────────────────────────── Historia 3 · Clippers, multicuentas y revisión ─────────────────────────────
  describe("Historia 3 · clippers, multicuentas y revisión", () => {
    let versiones: string[] = [];

    it("coord asigna una cuenta de TikTok a mateo desde la pantalla Cuentas; mateo la ve en la suya", async () => {
      const r = await en(eqCoord, () =>
        cuentasRuta.POST(peticion("POST", "/api/cuentas", { cookie: coord.cookie, cuerpo: { red: "tiktok", usuario: `mateo_b9_${marca}`, clipper_id: MATEO.id, zernio_cuenta_id: zernioNuevo() } })),
      );
      expect(r.status).toBe(201);
      tiktok = ((await json(r)).cuenta as { id: string }).id;
      limpiar.cuentas.push(tiktok);
      mateo = await entrarYElegir(eqMateo, MATEO);
      const lista = await en(eqMateo, async () => json(await cuentasRuta.GET(peticion("GET", "/api/cuentas", { cookie: mateo.cookie }))));
      const ids = (lista.cuentas as { id: string; red: string }[]).map((c) => `${c.red}:${c.id}`);
      expect(ids).toEqual(expect.arrayContaining([`tiktok:${tiktok}`, `instagram:${CUENTA_MATEO}`, `instagram:${CUENTA_OFICIAL}`]));
      expect(ids).not.toContain(`instagram:${CUENTA_LUCIA}`);
    });

    // B1 (enganches al elegir cliente): al elegir cliente, la app baja las cuentas sin esperar a abrir la pantalla Cuentas
    // (PUT /api/central/clientes llama a sincronizarCuentas).
    it("mateo la tiene en su equipo nada más elegir cliente [B1: enganches al elegir cliente]", async () => {
      const otro = nuevoEquipo("mateo-2");
      await entrarYElegir(otro, MATEO);
      expect(otro.db.prepare("SELECT red FROM cuenta_social WHERE id = ? AND eliminado_en IS NULL").get(tiktok)).toEqual({ red: "tiktok" });
    });

    it("3.1 · mateo en prueba no publica directo; envía 5 versiones con su Drive y salen en la Revisión de navarro con sus acciones", async () => {
      const ids = { marca_id: HUGO, persona_id: MATEO.id };
      versiones = en(eqMateo, () => Array.from({ length: 5 }, () => crearVersion(eqMateo.db, eqMateo.datos, ids).version));
      const directo = await publicar(eqMateo, mateo, { version_id: versiones[0], cuenta_social_id: CUENTA_MATEO, tipo: "trial" });
      expect(directo.previa.status).toBe(403);
      expect(((await json(directo.previa)).error as { codigo: string }).codigo).toBe("en_prueba");
      const r = await en(eqMateo, () => revisionRuta.POST(peticion("POST", "/api/central/revision", { cookie: mateo.cookie, cuerpo: { cuenta_social_id: CUENTA_MATEO, version_ids: versiones, enlace_drive: DRIVE } })));
      expect(r.status).toBe(201);
      envioCambios = ((await json(r)).envio as { id: string }).id;
      const p = await en(eqNavarro, async () => json(await revisionRuta.GET(peticion("GET", "/api/central/revision", { cookie: navarro.cookie }))));
      // «Ver en Drive» (enlace_drive), «Pedir cambios», «Aprobar y publicar» y «Dar el check» (puede_revisar).
      expect(p.puede_revisar).toBe(true);
      const visto = (p.cola as { id: string }[]).find((e) => e.id === envioCambios);
      expect(visto).toMatchObject({ clipper: { id: MATEO.id, en_prueba: true }, enlace_drive: DRIVE, estado: "pendiente", version_ids: versiones });
    });

    // B7 (en_prueba en fijados): un clipper en prueba tampoco publica fijados directo (publicarFijados pasa por
    // comprobarPublicarDirectoDePersona, que lee en_prueba del central).
    it("3.1 · tampoco publica un fijado directo mientras está en prueba (403 en_prueba) [B7: en_prueba en fijados]", async () => {
      const c = await en(eqCoord, () =>
        cuentasRuta.POST(peticion("POST", "/api/cuentas", { cookie: coord.cookie, cuerpo: { red: "instagram", usuario: `mateo_fij_${marca}`, clipper_id: MATEO.id, zernio_cuenta_id: zernioNuevo() } })),
      );
      cuentaFijado = ((await json(c)).cuenta as { id: string }).id;
      limpiar.cuentas.push(cuentaFijado);
      await sincronizarCuentas(eqMateo.db, await tokenDe(eqMateo, mateo), HUGO);
      const id = await generarFijados(["Frase de prueba en prueba"]).then((f) => f[0]);
      const r = await en(eqMateo, () => fijadosPublicarRuta.POST(peticion("POST", "/api/fijados/publicar", { cookie: mateo.cookie, cuerpo: { ids: [id], cuenta_social_id: cuentaFijado, confirmar: true } })));
      if (r.status === 200) {
        // Sin B7 se publica: se quita del central para que no cuente en las metas, las métricas ni los pagos de abajo.
        await en(eqMateo, async () => vaciarBandeja(eqMateo.db, await tokenDe(eqMateo, mateo)));
        await sb.from("metrica").delete().eq("publicacion_id", id);
        await sb.from("evento_clip").delete().eq("id", id);
        await sb.from("publicacion").delete().eq("id", id);
      }
      expect(r.status).toBe(403);
      expect(((await json(r)).error as { codigo: string }).codigo).toBe("en_prueba");
    });

    it("3.2 · navarro pide cambios con un comentario y mateo lo ve", async () => {
      const r = await en(eqNavarro, () => revisarRuta.POST(peticion("POST", `/api/central/revision/${envioCambios}`, { cookie: navarro.cookie, cuerpo: { accion: "cambios", comentario: "Más corto el gancho de la v3" } }), params({ id: envioCambios })));
      expect(r.status).toBe(200);
      const m = await en(eqMateo, async () => json(await revisionRuta.GET(peticion("GET", "/api/central/revision", { cookie: mateo.cookie }))));
      expect((m.mios as { id: string }[]).find((e) => e.id === envioCambios)).toMatchObject({ estado: "cambios", comentario: "Más corto el gancho de la v3" });
    });

    it("«Aprobar y publicar»: 5 encargos para mateo; su app los atiende y lo publicado llega al central", async () => {
      await sincronizarCuentas(eqMateo.db, await tokenDe(eqMateo, mateo), HUGO); // la cuenta de la semilla, con su id de Zernio
      const e = await en(eqMateo, () => revisionRuta.POST(peticion("POST", "/api/central/revision", { cookie: mateo.cookie, cuerpo: { cuenta_social_id: CUENTA_MATEO, version_ids: versiones, enlace_drive: DRIVE } })));
      envioAprobado = ((await json(e)).envio as { id: string }).id;
      const a = await en(eqNavarro, () => revisarRuta.POST(peticion("POST", `/api/central/revision/${envioAprobado}`, { cookie: navarro.cookie, cuerpo: { accion: "aprobar" } }), params({ id: envioAprobado })));
      expect(a.status).toBe(200);
      expect((await json(a)).encargos).toBe(5);
      const token = await tokenDe(eqMateo, mateo);
      expect(await en(eqMateo, () => atenderTodos(eqMateo.db, token))).toBe(5);
      await en(eqMateo, () => vaciarBandeja(eqMateo.db, token));
      expect(fallidas(eqMateo)).toEqual([]);
      const { data } = await sb.from("encargo").select("estado, resultado").eq("datos->>envio_id", envioAprobado);
      expect(data!.every((x) => x.estado === "hecho" || x.estado === "fallido")).toBe(true);
      const hechos = data!.filter((x) => x.estado === "hecho");
      expect(hechos.length).toBeGreaterThanOrEqual(1);
      // B3: uno sale ya («publicada») y el resto queda programado en Zernio («pendiente»): solo el publicado sube al central
      // por ahora (alQuedarPublicada); los programados suben cuando Zernio los publica.
      const yaPublicados = hechos.filter((x) => (x.resultado as { estado: string }).estado === "publicada");
      expect(yaPublicados, JSON.stringify(data)).toHaveLength(1);
      pubEncargo = (yaPublicados[0].resultado as { publicacion_id: string }).publicacion_id;
      await confirmarEnZernio([pubEncargo]);
      const { data: pub } = await (await como(NAVARRO.email)).from("publicacion").select("persona_id, cliente_id, cuenta_social_id, tipo, estado").eq("id", pubEncargo).single();
      expect(pub).toEqual({ persona_id: MATEO.id, cliente_id: HUGO, cuenta_social_id: CUENTA_MATEO, tipo: "trial", estado: "publicada" });
    });

    // B3 (escalonado de encargos): las 5 versiones aprobadas salen separadas 31–45 min y ninguna falla por la regla de 30
    // minutos: la primera se publica ya y las otras 4 quedan programadas en Zernio (estado «pendiente» en el resultado).
    it("los 5 encargos aprobados salen escalonados y ninguno falla [B3: escalonado de encargos]", async () => {
      const { data } = await sb.from("encargo").select("estado, resultado").eq("datos->>envio_id", envioAprobado);
      expect(data!.map((x) => x.estado)).toEqual(Array(5).fill("hecho"));
    });

    it("3.3 · navarro da el check y mateo publica después sin revisión (TikTok, Zernio simulado)", async () => {
      const id = await en(eqMateo, async () => {
        const r = await revisionRuta.POST(peticion("POST", "/api/central/revision", { cookie: mateo.cookie, cuerpo: { cuenta_social_id: tiktok, version_ids: [versiones[0]], enlace_drive: DRIVE, tipo: "feed" } }));
        return ((await json(r)).envio as { id: string }).id;
      });
      const c = await en(eqNavarro, () => revisarRuta.POST(peticion("POST", `/api/central/revision/${id}`, { cookie: navarro.cookie, cuerpo: { accion: "check" } }), params({ id })));
      expect(c.status).toBe(200);
      await sb.from("envio_revision").delete().eq("id", id);
      const { version } = en(eqMateo, () => crearVersion(eqMateo.db, eqMateo.datos, { marca_id: HUGO, persona_id: MATEO.id }));
      const { previa, publicada } = await publicar(eqMateo, mateo, { version_id: version, cuenta_social_id: tiktok, tipo: "normal" });
      expect(previa.status, await previa.clone().text()).toBe(200);
      limpiar.publicaciones.push(publicada!.id as string);
      await en(eqMateo, async () => vaciarBandeja(eqMateo.db, await tokenDe(eqMateo, mateo)));
      expect(fallidas(eqMateo)).toEqual([]);
      const { data } = await sb.from("publicacion").select("persona_id, cuenta_social_id, estado").eq("id", publicada!.id as string).single();
      expect(data).toEqual({ persona_id: MATEO.id, cuenta_social_id: tiktok, estado: "pendiente" });
      await confirmarEnZernio([publicada!.id as string]);
    });

    it("3.4 · el mismo vídeo en una cuenta compartida antes de 4 días se impide, aunque lo subiera otro equipo", async () => {
      const lucia = await entrarYElegir(eqLucia, LUCIA);
      await sincronizarCuentas(eqLucia.db, await tokenDe(eqLucia, lucia), HUGO);
      const vL = en(eqLucia, () => crearVersion(eqLucia.db, eqLucia.datos, { marca_id: HUGO, persona_id: LUCIA.id }).version);
      eqLucia.db.prepare("UPDATE version SET huella_dhash = ? WHERE id = ?").run(HUELLA_REPETIDA, vL);
      const deLucia = await publicar(eqLucia, lucia, { version_id: vL, cuenta_social_id: CUENTA_OFICIAL, tipo: "trial" });
      expect(deLucia.previa.status, await deLucia.previa.clone().text()).toBe(200);
      limpiar.publicaciones.push(deLucia.publicada!.id as string);
      await en(eqLucia, async () => vaciarBandeja(eqLucia.db, await tokenDe(eqLucia, lucia)));
      expect(fallidas(eqLucia)).toEqual([]);
      await confirmarEnZernio([deLucia.publicada!.id as string]);
      // En el Mac de mateo no hay nada de lucía: solo el central sabe que ese vídeo ya está en la cuenta.
      expect(eqMateo.db.prepare("SELECT COUNT(*) AS n FROM publicacion WHERE cuenta_social_id = ?").get(CUENTA_OFICIAL)).toEqual({ n: 0 });
      await sincronizarCuentas(eqMateo.db, await tokenDe(eqMateo, mateo), HUGO);
      const vM = en(eqMateo, () => crearVersion(eqMateo.db, eqMateo.datos, { marca_id: HUGO, persona_id: MATEO.id }).version);
      eqMateo.db.prepare("UPDATE version SET huella_dhash = ? WHERE id = ?").run(HUELLA_REPETIDA, vM);
      const r = await publicar(eqMateo, mateo, { version_id: vM, cuenta_social_id: CUENTA_OFICIAL, tipo: "trial" });
      expect(r.previa.status).toBe(409);
      expect(((await json(r.previa)).error as { codigo: string }).codigo).toBe("regla_4_dias");
    });

    it("3.5 · con más de 6 Trial Reels por reel de feed en la cuenta sale un aviso y se publica igual", async () => {
      const c = await en(eqCoord, () =>
        cuentasRuta.POST(peticion("POST", "/api/cuentas", { cookie: coord.cookie, cuerpo: { red: "instagram", usuario: `mateo_prop_${marca}`, clipper_id: MATEO.id, zernio_cuenta_id: zernioNuevo() } })),
      );
      cuentaProporcion = ((await json(c)).cuenta as { id: string }).id;
      limpiar.cuentas.push(cuentaProporcion);
      // Preparar datos: 7 Trial Reels de mateo en esa cuenta en los últimos días (de otro equipo: solo en el central).
      const previas = [2, 3, 4, 5, 6, 8, 9].map((d, i) => ({
        id: `01JB9PROP${marca}${i}`.padEnd(26, "0").slice(0, 26),
        cliente_id: HUGO,
        cuenta_social_id: cuentaProporcion,
        persona_id: MATEO.id,
        version_id: `B9PROP${i}`,
        huella_dhash: `${i}`.repeat(16),
        tipo: "trial",
        estado: "publicada",
        publicada_en: hace(d),
      }));
      const ins = await sb.from("publicacion").insert(previas);
      expect(ins.error).toBeNull();
      limpiar.publicaciones.push(...previas.map((x) => x.id));
      await sincronizarCuentas(eqMateo.db, await tokenDe(eqMateo, mateo), HUGO);
      const { version } = en(eqMateo, () => crearVersion(eqMateo.db, eqMateo.datos, { marca_id: HUGO, persona_id: MATEO.id }));
      const { previa, publicada } = await publicar(eqMateo, mateo, { version_id: version, cuenta_social_id: cuentaProporcion, tipo: "trial" });
      expect(previa.status, await previa.clone().text()).toBe(200);
      expect(((await json(previa)).avisos as string[]).some((a) => /8 Trial Reels por 0 reeles de feed/.test(a))).toBe(true);
      expect(publicada!.estado).toBe("publicada");
      limpiar.publicaciones.push(publicada!.id as string);
      await en(eqMateo, async () => vaciarBandeja(eqMateo.db, await tokenDe(eqMateo, mateo)));
      expect(fallidas(eqMateo)).toEqual([]);
      await confirmarEnZernio([publicada!.id as string]);
    });
  });

  // ───────────────────────────── Historia 4 · Metas, pagos y panel ─────────────────────────────
  describe("Historia 4 · metas, pagos y panel", () => {
    it("4.1 · mateo, bajo la meta diaria, recibe el aviso con lo que le falta", async () => {
      const desde = `${new Date().toISOString().slice(0, 10)}T00:00:00Z`;
      // R5 (20261218001800): metas_hoy solo cuenta lo publicado (no lo programado ni lo fallido), igual que aquí.
      const { count: trials } = await sb.from("publicacion").select("id", { count: "exact", head: true }).eq("persona_id", MATEO.id).eq("tipo", "trial").eq("estado", "publicada").gte("publicada_en", desde).is("eliminado_en", null);
      const { count: clips } = await sb.from("evento_clip").select("id", { count: "exact", head: true }).eq("persona_id", MATEO.id).eq("tipo", "editado").gte("ocurrido_en", desde).is("eliminado_en", null);
      expect(trials).toBeGreaterThanOrEqual(2); // el del encargo y el de la 3.5
      const m = await en(eqMateo, async () => json(await metasRuta.GET(peticion("GET", "/api/central/metas?zona=UTC", { cookie: mateo.cookie }))));
      expect(m).toMatchObject({ mostrar: true, trials, clips, meta_clips: 5, meta_trials: 10, faltan_trials: 10 - trials!, faltan_clips: Math.max(0, 5 - clips!) });
    });

    it.skipIf(!FUNCIONES)("la lectura horaria (metricas-hora, sin ninguna app abierta) mete la métrica de lo que publicó mateo", async () => {
      // mateo conecta su Zernio en Ajustes → Conexiones: la clave va al Vault del central.
      const r = await en(eqMateo, () => conexionRuta.PUT(peticion("PUT", "/api/conexiones/zernio", { cookie: mateo.cookie, cuerpo: { secreto: `sk_b9_${marca}` } }), params({ servicio: "zernio" })));
      expect(r.status).toBe(200);
      // Lo que hace pg_cron cada hora: llamar a la función con su clave. Ninguna app interviene.
      const f = await fetch(`${URL_CENTRAL}/functions/v1/metricas-hora`, { method: "POST", headers: { Authorization: `Bearer ${CLAVE_METRICAS}`, "Content-Type": "application/json" }, body: "{}" });
      const cuerpo = (await f.json()) as { leidas: number; errores: { persona_id: string; codigo: string }[] };
      expect(f.status, JSON.stringify(cuerpo)).toBe(200);
      expect(cuerpo.leidas).toBeGreaterThanOrEqual(1);
      // lucía no tiene clave: queda su error y se sigue con los demás (Review Focus 3).
      expect(cuerpo.errores).toEqual(expect.arrayContaining([{ persona_id: LUCIA.id, codigo: "sin_clave" }]));
      const { data } = await sb.from("metrica").select("vistas, likes").eq("publicacion_id", pubEncargo);
      expect(data).toEqual([{ vistas: 14800, likes: 342 }]);
    });

    /** Vistas ganadas en el mes por clipper según las métricas guardadas (V2-FR-043: feed + Trial Reels). */
    async function esperado(mes: string): Promise<Map<string, number>> {
      const inicio = new Date(`${mes}-01T00:00:00Z`);
      const fin = new Date(Date.UTC(inicio.getUTCFullYear(), inicio.getUTCMonth() + 1, 1));
      const { data: pubs } = await sb.from("publicacion").select("id, persona_id, tipo, publicada_en").eq("cliente_id", HUGO).is("eliminado_en", null).in("tipo", ["feed", "trial"]);
      const ids = (pubs ?? []).map((p) => p.id as string);
      const { data: mets } = await sb.from("metrica").select("publicacion_id, leida_en, vistas").in("publicacion_id", ids).is("eliminado_en", null);
      const porPersona = new Map<string, number>();
      for (const p of pubs ?? []) {
        if (p.publicada_en && new Date(p.publicada_en as string) >= fin) continue;
        const suyas = (mets ?? []).filter((m) => m.publicacion_id === p.id).sort((a, b) => String(b.leida_en).localeCompare(String(a.leida_en)));
        const dentro = suyas.find((m) => new Date(m.leida_en as string) >= inicio && new Date(m.leida_en as string) < fin);
        const antes = suyas.find((m) => new Date(m.leida_en as string) < inicio);
        const ganadas = dentro ? Math.max(0, (dentro.vistas as number) - ((antes?.vistas as number) ?? 0)) : 0;
        porPersona.set(p.persona_id as string, (porPersona.get(p.persona_id as string) ?? 0) + ganadas);
      }
      return porPersona;
    }
    const MES = new Date().toISOString().slice(0, 7);

    it("4.2 · en Pagos cada clipper ve sus vistas del mes × la tarifa y el total cuadra con las métricas guardadas", async () => {
      const luis = await entrarYElegir(oficina, LUIS);
      const d = await en(oficina, async () => json(await pagosRuta.GET(peticion("GET", `/api/central/pagos?mes=${MES}`, { cookie: luis.cookie }))));
      const filas = d.filas as { clipper_id: string; vistas: number; importe: number; tarifa_por_mil: number }[];
      const cuentas = await esperado(MES);
      const tarifa = d.tarifa as number;
      for (const f of filas) {
        expect(f.vistas, f.clipper_id).toBe(cuentas.get(f.clipper_id) ?? 0);
        expect(f.importe, f.clipper_id).toBe(Math.round(((f.vistas * tarifa) / 1000) * 100) / 100);
      }
      expect(d.total_vistas).toBe([...cuentas.values()].reduce((a, b) => a + b, 0));
      if (FUNCIONES) expect(filas.find((f) => f.clipper_id === MATEO.id)!.vistas).toBeGreaterThanOrEqual(14800);
      // mateo ve solo su fila, con lo mismo.
      const m = await en(eqMateo, async () => json(await pagosRuta.GET(peticion("GET", `/api/central/pagos?mes=${MES}`, { cookie: mateo.cookie }))));
      expect((m.filas as { clipper_id: string; vistas: number }[]).map((f) => [f.clipper_id, f.vistas])).toEqual([[MATEO.id, cuentas.get(MATEO.id) ?? 0]]);
    });

    // B2 (pagos solo feed + trial): V2-FR-043 paga «feed + Trial Reels»; calcular_pagos ya no cuenta carruseles ni fijados.
    it("4.2 · un fijado con vistas no entra en el pago del mes [B2: pagos solo feed+trial]", async () => {
      const id = `01JB9FIJPAGO${marca}`.padEnd(26, "0").slice(0, 26);
      limpiar.publicaciones.push(id);
      expect((await sb.from("publicacion").insert({ id, cliente_id: HUGO, cuenta_social_id: CUENTA_MATEO, persona_id: MATEO.id, version_id: id, huella_dhash: "f".repeat(16), tipo: "fijado", estado: "publicada", publicada_en: new Date().toISOString() })).error).toBeNull();
      expect((await sb.from("metrica").insert({ id: `${id.slice(0, 24)}M1`, publicacion_id: id, leida_en: new Date().toISOString(), vistas: 5000 })).error).toBeNull();
      try {
        const m = await en(eqMateo, async () => json(await pagosRuta.GET(peticion("GET", `/api/central/pagos?mes=${MES}`, { cookie: mateo.cookie }))));
        expect((m.filas as { vistas: number }[])[0].vistas).toBe((await esperado(MES)).get(MATEO.id) ?? 0);
      } finally {
        await sb.from("metrica").delete().eq("publicacion_id", id);
        await sb.from("publicacion").delete().eq("id", id);
      }
    });

    it("4.3 · hugo (usuario) ve todo lo publicado de su marca y no puede publicar ni editar", async () => {
      const hugo = await entrarYElegir(eqHugo, HUGO_U);
      const d = await en(eqHugo, async () => json(await publicadoRuta.GET(peticion("GET", "/api/central/publicado", { cookie: hugo.cookie }))));
      expect(d.rol).toBe("usuario");
      const claves = (d.publicaciones as { clave: string; vistas: number }[]).map((p) => p.clave);
      const { data: todas } = await sb.from("publicacion").select("id").eq("cliente_id", HUGO).is("eliminado_en", null).lte("publicada_en", new Date().toISOString());
      expect(new Set(claves)).toEqual(new Set((todas ?? []).map((x) => x.id as string)));
      if (FUNCIONES) expect((d.publicaciones as { clave: string; vistas: number }[]).find((p) => p.clave === pubEncargo)!.vistas).toBe(14800);
      // No publica (la app) …
      const v = en(eqHugo, () => crearVersion(eqHugo.db, eqHugo.datos, { marca_id: HUGO, persona_id: HUGO_U.id }).version);
      const r = await publicar(eqHugo, hugo, { version_id: v, cuenta_social_id: CUENTA_OFICIAL, tipo: "trial" });
      expect(r.previa.status).toBe(403);
      // … ni saltándose la app (RLS).
      const yo = await como(HUGO_U.email);
      const ins = await yo.from("publicacion").insert({ id: `01JB9HUGO${marca}`.padEnd(26, "0").slice(0, 26), cliente_id: HUGO, cuenta_social_id: CUENTA_OFICIAL, persona_id: HUGO_U.id, version_id: v, huella_dhash: "0".repeat(16), tipo: "feed", estado: "publicada" });
      expect(ins.error?.code).toBe("42501");
      const cambio = await yo.from("publicacion").update({ estado: "borrada" }).eq("id", pubEncargo).select("id");
      expect(cambio.data ?? []).toEqual([]);
      const cuenta = await yo.from("cuenta_social").update({ usuario: "hackeada" }).eq("id", CUENTA_OFICIAL).select("id");
      expect(cuenta.data ?? []).toEqual([]);
    });

    // T2 (plan §5 «Editar / crear versiones»): las rutas de edición miran el rol del cliente activo.
    it("4.3b · hugo (usuario) recibe 403 al crear versiones o editar [T2: rol en las rutas de edición]", async () => {
      const hugo = await entrarYElegir(eqHugo, HUGO_U);
      const { clip } = en(eqHugo, () => crearVersion(eqHugo.db, eqHugo.datos, { marca_id: HUGO, persona_id: HUGO_U.id }));
      const rutas: [string, () => Promise<Response>][] = [
        ["versiones", () => versionesRuta.POST(peticion("POST", `/api/clips/${clip}/versiones`, { cookie: hugo.cookie, cuerpo: {} }), params({ id: clip }))],
        ["editar", () => editarRuta.POST(peticion("POST", `/api/clips/${clip}/editar`, { cookie: hugo.cookie, cuerpo: { estilo_id: "01NOEXISTE" } }), params({ id: clip }))],
        ["cambios", () => cambiosRuta.POST(peticion("POST", "/api/ediciones/01NOEXISTE/cambios", { cookie: hugo.cookie, cuerpo: { cambios: [] } }), params({ id: "01NOEXISTE" }))],
      ];
      for (const [nombre, llamar] of rutas) {
        const r = await en(eqHugo, llamar);
        expect(r.status, nombre).toBe(403);
        expect(((await json(r)).error as Json).codigo, nombre).toBe("sin_permiso");
      }
    });
  });

  // ───────────────────────────── Historia 5 · Claude por CLI y MCP con claves ─────────────────────────────
  describe.skipIf(!FUNCIONES)("Historia 5 · Claude por MCP remoto con claves (función mcp servida)", () => {
    let fernando: Sesion;
    const nombre = (n: string) => `B9 ${n} ${marca}`;

    async function crearClave(n: string, permisos: string[], persona = NAVARRO.id): Promise<{ clave: string; id: string }> {
      const r = await en(oficina, () => clavesRuta.POST(peticion("POST", "/api/claves-cli", { cookie: fernando.cookie, cuerpo: { nombre: nombre(n), persona_id: persona, permisos, dias: 30 } })));
      expect(r.status).toBe(201);
      const { clave } = await json(r);
      const lista = await en(oficina, async () => json(await clavesRuta.GET(peticion("GET", "/api/claves-cli", { cookie: fernando.cookie }))));
      const fila = (lista.claves as { id: string; nombre: string; mascara: string }[]).find((c) => c.nombre === nombre(n))!;
      expect(fila.mascara).toBe(`mc_live_••••${(clave as string).slice(-4)}`);
      limpiar.claves.push(fila.id);
      return { clave: clave as string, id: fila.id };
    }

    let rpcId = 0;
    async function mcp(clave: string, metodo: string, p: Json = {}): Promise<{ status: number; cuerpo: Json }> {
      const r = await fetch(`${URL_CENTRAL}/functions/v1/mcp`, {
        method: "POST",
        headers: { Authorization: `Bearer ${clave}`, "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
        body: JSON.stringify({ jsonrpc: "2.0", id: ++rpcId, method: metodo, params: p }),
      });
      const texto = await r.text();
      return { status: r.status, cuerpo: texto ? (JSON.parse(texto) as Json) : {} };
    }
    const herramienta = async (clave: string, name: string, args: Json) => (await mcp(clave, "tools/call", { name, arguments: args })).cuerpo.result as { isError?: boolean; content: { text: string }[]; structuredContent: Json };

    const actividad = async (n: string) =>
      ((await (await como(FERNANDO.email)).from("actividad").select("quien, tipo, resultado, rol, clave_nombre").eq("clave_nombre", nombre(n))).data ?? []) as { quien: string; tipo: string; resultado: string; rol: string | null }[];

    beforeAll(async () => {
      fernando = await entrarYElegir(oficina, FERNANDO);
    });

    it("5.1 · clave de solo lectura (creada en la pantalla de claves): ve las métricas de Hugo; publicar → «no tienes permiso»", async () => {
      const { clave } = await crearClave("solo lectura", ["leer_metricas"]);
      const m = await herramienta(clave, "metricas", { cliente: "hugo", dias: 7 });
      expect(m.isError).toBeFalsy();
      // Lo mismo que hay guardado: la última lectura de cada publicación de Hugo de los últimos 7 días.
      const desde = hace(7);
      const { data: pubs } = await sb.from("publicacion").select("id, metrica(vistas, leida_en)").eq("cliente_id", HUGO).gte("publicada_en", desde).is("eliminado_en", null);
      const vistas = (pubs ?? []).reduce((a, p) => {
        const ms = ((p.metrica ?? []) as { vistas: number; leida_en: string }[]).sort((x, y) => y.leida_en.localeCompare(x.leida_en));
        return a + (ms[0]?.vistas ?? 0);
      }, 0);
      expect(m.structuredContent).toMatchObject({ cliente_id: HUGO, vistas });
      expect(vistas).toBeGreaterThanOrEqual(14800);
      const p = await herramienta(clave, "publicar", { cliente: "hugo", cuenta: CUENTA_MATEO, version: pubEncargo, confirmar: true });
      expect(p.isError).toBe(true);
      expect(p.content.map((c) => c.text).join("\n")).toContain("No tienes permiso");
      const { data: encargos } = await sb.from("encargo").select("id").eq("datos->>clave", nombre("solo lectura"));
      expect(encargos).toEqual([]);
    });

    it("5.2 · una clave revocada (desde la pantalla) o caducada no entra", async () => {
      const revocada = await crearClave("revocada", ["leer_metricas"]);
      const d = await en(oficina, () => clavesRuta.DELETE(peticion("DELETE", `/api/claves-cli?id=${revocada.id}`, { cookie: fernando.cookie })));
      expect(d.status).toBe(200);
      expect((await mcp(revocada.clave, "tools/list")).status).toBe(401);
      const caducada = await crearClave("caducada", ["leer_metricas"]);
      expect((await mcp(caducada.clave, "ping")).status).toBe(200);
      // Preparar datos: que pasen los 30 días (service_role).
      expect((await sb.from("clave_mcp").update({ caduca_en: hace(1) }).eq("id", caducada.id)).error).toBeNull();
      expect((await mcp(caducada.clave, "tools/list")).status).toBe(401);
    });

    it("5.3 · cada uso de una clave queda en Logs con su nombre", async () => {
      expect(await actividad("solo lectura")).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ quien: "claude_mcp", tipo: "mcp.metricas", resultado: "ok", rol: "director" }),
          expect.objectContaining({ quien: "claude_mcp", tipo: "mcp.publicar", resultado: "sin_permiso" }),
        ]),
      );
      expect((await actividad("revocada")).map((a) => a.resultado)).toContain("revocada");
      expect((await actividad("caducada")).map((a) => a.resultado)).toContain("caducada");
    });
  });

  // ───────────────────────────── Historia 6 · Motores, estilos, fijados y formación ─────────────────────────────
  /** Genera fijados en el equipo de mateo por la ruta de la app (motor sustituido): devuelve sus ids. */
  async function generarFijados(frases: string[]): Promise<string[]> {
    vi.mocked(ejecutarMotor).mockImplementationOnce(async (p: PedidoMotor) => {
      const carpeta = path.join(eqMateo.datos, "trabajos", p.trabajo_id);
      fs.mkdirSync(path.join(carpeta, "salida"), { recursive: true });
      const fijados = (p.opciones!.frases as string[]).map((frase, i) => {
        const ruta = `salida/fijado-${String(i + 1).padStart(2, "0")}.jpg`;
        fs.writeFileSync(path.join(carpeta, ruta), Buffer.from([0xff, 0xd8, 0xff, 0xe0, i, 0xff, 0xd9]));
        return { n: i + 1, frase, ruta };
      });
      return { estado: "ok", archivos: [], datos: { fijados }, avisos: [], tiempos_s: {}, carpeta };
    });
    const form = new FormData();
    form.append("frases", frases.join("\n"));
    form.append("archivo", new File([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2])], "frame.jpg", { type: "image/jpeg" }));
    const r = await en(eqMateo, () => fijadosRuta.POST(new Request("http://127.0.0.1:3000/api/fijados", { method: "POST", headers: { cookie: mateo.cookie }, body: form })));
    expect(r.status).toBe(201);
    return ((await json(r)).tanda as { fijados: { id: string }[] }).fijados.map((f) => f.id);
  }

  // ───────────── Tanda 2 §13 · lo que ve el MCP (clave de servicio) frente a lo que deja la RLS, rol a rol ─────────────
  describe.skipIf(!FUNCIONES)("tanda 2 §13 · el MCP no enseña filas que la persona no ve con la RLS", () => {
    const PERMISOS = ["leer_metricas", "leer_clippers", "crear_versiones", "publicar", "gestionar_cuentas", "ver_logs"];
    type Resultado = { isError?: boolean; structuredContent?: Json };

    async function llamar(clave: string, name: string, args: Json = {}): Promise<Resultado | null> {
      const r = await fetch(`${URL_CENTRAL}/functions/v1/mcp`, {
        method: "POST",
        headers: { Authorization: `Bearer ${clave}`, "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
      });
      if (r.status !== 200) return null; // sin acceso: no enseña nada
      const res = ((await r.json()) as { result?: Resultado }).result ?? null;
      return res && !res.isError ? res : null;
    }
    const ids = (filas: unknown, campo: string) => ((filas ?? []) as Json[]).map((f) => String(f[campo]));
    const sobran = (delMcp: string[], conRls: string[]) => delMcp.filter((x) => !new Set(conRls).has(x));

    for (const [nombre, u] of Object.entries(SEMILLA)) {
      it(`${nombre}: cada herramienta de lectura, en cada cliente al que llega, es un subconjunto de lo que ve con su sesión`, async () => {
        const nombreClave = `B9 RLS ${nombre} ${marca}`;
        const { data: clave, error } = await (await como(FERNANDO.email)).rpc("crear_clave_mcp", { persona: u.id, nombre: nombreClave, permisos: PERMISOS, dias: 1 });
        expect(error).toBeNull();
        const { data: fila } = await sb.from("clave_mcp").select("id").eq("nombre", nombreClave).single();
        limpiar.claves.push(fila!.id as string);
        const yo = await como(u.email);
        const rls = async (tabla: string, campo: string, cliente?: string) => {
          let q = yo.from(tabla).select(campo);
          if (cliente) q = q.eq("cliente_id", cliente);
          const { data, error: e } = await q;
          expect(e, `${nombre} lee ${tabla}`).toBeNull();
          return ids(data, campo);
        };

        const clientes = await llamar(clave as string, "clientes");
        const visibles = ids(clientes?.structuredContent?.clientes, "id");
        expect(sobran(visibles, await rls("cliente", "id")), `${nombre}: clientes`).toEqual([]);

        for (const cliente of visibles) {
          const donde = `${nombre} en ${cliente}`;
          const pubs = await rls("publicacion", "id", cliente);
          const encargos = await rls("encargo", "id", cliente);
          const m = await llamar(clave as string, "metricas", { cliente, dias: 365 });
          expect(sobran(ids(m?.structuredContent?.detalle, "publicacion_id"), pubs), `${donde}: metricas`).toEqual([]);
          const v = await llamar(clave as string, "versiones", { cliente, dias: 365 });
          expect(sobran(ids(v?.structuredContent?.publicaciones, "publicacion_id"), pubs), `${donde}: versiones (publicaciones)`).toEqual([]);
          expect(sobran(ids(v?.structuredContent?.encargos_versiones, "encargo_id"), encargos), `${donde}: versiones (encargos)`).toEqual([]);
          const cl = await llamar(clave as string, "clippers", { cliente });
          const { data: mems } = await yo.from("membresia").select("persona_id").eq("cliente_id", cliente).eq("rol", "clipper");
          expect(sobran(ids(cl?.structuredContent?.clippers, "persona_id"), ids(mems, "persona_id")), `${donde}: clippers`).toEqual([]);
          const cu = await llamar(clave as string, "cuentas", { cliente });
          expect(sobran(ids(cu?.structuredContent?.cuentas, "id"), await rls("cuenta_social", "id", cliente)), `${donde}: cuentas`).toEqual([]);
          const en_ = await llamar(clave as string, "encargo", { cliente });
          expect(sobran(ids(en_?.structuredContent?.encargos, "id"), encargos), `${donde}: encargo`).toEqual([]);
          const b = await llamar(clave as string, "brutos", { cliente, dias: 365 });
          expect(sobran(ids(b?.structuredContent?.enlaces, "id"), await rls("bruto_enlace", "id", cliente)), `${donde}: brutos (enlaces)`).toEqual([]);
          expect(sobran(ids(b?.structuredContent?.encargos, "encargo_id"), encargos), `${donde}: brutos (encargos)`).toEqual([]);
          const l = await llamar(clave as string, "logs", { cliente });
          // actividad no trae id: se compara la fila entera (las mismas columnas que lee el MCP).
          const cols = "creado_en,quien,clave_nombre,rol,tipo,donde,resultado";
          const { data: act } = await yo.from("actividad").select(cols).eq("cliente_id", cliente);
          const firma = (f: Json) => cols.split(",").map((k) => String(f[k])).join("|");
          expect(sobran(((l?.structuredContent?.actividad ?? []) as Json[]).map(firma), ((act ?? []) as Json[]).map(firma)), `${donde}: logs`).toEqual([]);
        }
      });
    }
  });

  describe("Historia 6 · motores, estilos, fijados y formación", () => {
    /** Estilo validado en el Mac de navarro (su carpeta con spec y transcripción). Preparar datos locales. */
    function estiloLocal(nombre: string, spec: string): string {
      const id = `01JB9E${marca}${Math.floor(Math.random() * 1e9)}`.slice(0, 26).padEnd(26, "0");
      const dir = path.join(eqNavarro.datos, "estilos", id);
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, "spec.json"), spec);
      fs.writeFileSync(path.join(dir, "transcripcion.json"), JSON.stringify({ palabras: [{ texto: "hola", inicio: 0, fin: 0.5 }] }));
      const ahora = new Date().toISOString();
      eqNavarro.db
        .prepare("INSERT INTO estilo (id, marca_id, persona_id, nombre, carpeta, motor, estado, validado_en, creado_en, actualizado_en, carpeta_menu) VALUES (?, ?, ?, ?, ?, 'reelkit', 'validado', ?, ?, ?, 'Viral')")
        .run(id, HUGO, NAVARRO.id, nombre, `estilos/${id}`, ahora, ahora, ahora);
      return id;
    }

    it("6.1 · navarro publica 5 estilos para Hugo y llegan al menú de mateo; uno roto a propósito no aparece", async () => {
      const nombres = ["Viral", "Motion", "Talking head", "Minimal", "Explosivo"].map((n) => `B9 ${n} ${marca}`);
      const publicarEstilo = (id: string) =>
        en(eqNavarro, () => estiloPublicarRuta.POST(peticion("POST", `/api/estilos/${id}/publicar`, { cookie: navarro.cookie, cuerpo: { ambito: "cliente" } }), params({ id })));
      for (const [i, n] of nombres.entries()) {
        const r = await publicarEstilo(estiloLocal(n, JSON.stringify({ brand: { accent: `#2b59d${i}` } })));
        expect(r.status, n).toBe(200);
        limpiar.estilos.push(((await json(r)).publicado as { id: string }).id);
      }
      const roto = `B9 Roto ${marca}`;
      const r = await publicarEstilo(estiloLocal(roto, "{ esto no es json"));
      expect(((await json(r)).error as { codigo: string }).codigo).toBe("estilo_roto");
      const carpetasNavarro = await en(eqNavarro, async () => json(await estilosCarpetasRuta.GET(peticion("GET", "/api/estilos/carpetas", { cookie: navarro.cookie }))));
      expect(JSON.stringify(carpetasNavarro.carpetas)).not.toContain(roto);
      const s = await en(eqMateo, async () => json(await estilosSincronizarRuta.POST(peticion("POST", "/api/estilos/sincronizar", { cookie: mateo.cookie }))));
      expect(s.bajados).toEqual(expect.arrayContaining(nombres));
      const menu = JSON.stringify((await en(eqMateo, async () => json(await estilosCarpetasRuta.GET(peticion("GET", "/api/estilos/carpetas", { cookie: mateo.cookie }))))).carpetas);
      for (const n of nombres) expect(menu, n).toContain(n);
      expect(menu).not.toContain(roto);
    });

    // V2-SC-005 «5 estilos × 5 versiones» con los 5 estilos medidos que vienen con la app: no necesita el central y va en
    // la suite normal, pruebas/api/estilos-medidos.test.ts (mismo bruto → editar con cada estilo → 5 versiones de cada
    // edición, 25; un estilo roto a propósito no sale en el menú). El motor versiones de verdad: test_cinco_estilos.py.

    it("6.2 · de un frame y un bloc de 3 frases salen 3 fijados (frame + título), cada uno con su imagen", async () => {
      const frases = ["Dejé mi trabajo por esto", "Nadie te cuenta esto", "El error que me costó 10.000 €"];
      const ids = await generarFijados(frases);
      expect(ids).toHaveLength(3);
      const lista = await en(eqMateo, async () => json(await fijadosRuta.GET(peticion("GET", "/api/fijados", { cookie: mateo.cookie }))));
      const mios = (lista.fijados as { id: string; frase: string; ruta?: string }[]).filter((f) => ids.includes(f.id));
      expect(mios.map((f) => f.frase).sort()).toEqual([...frases].sort());
      const rutas = eqMateo.db.prepare(`SELECT ruta FROM fijado WHERE id IN (${ids.map(() => "?").join(",")})`).all(...ids) as { ruta: string }[];
      expect(new Set(rutas.map((x) => x.ruta)).size).toBe(3);
      for (const { ruta } of rutas) expect(fs.existsSync(path.join(eqMateo.datos, ruta)), ruta).toBe(true);
    });

    it("6.3 · el clipper nuevo abre Formación: ve la lección de coord con vídeo, resumen, pasos y mapa, y la marca como vista", async () => {
      const c = await en(eqCoord, () =>
        formacionRuta.POST(
          peticion("POST", "/api/central/formacion", {
            cookie: coord.cookie,
            cuerpo: { titulo: `B9 · Primeros pasos ${marca}`, duracion: "8 min", video_url: "https://iframe.mediadelivery.net/play/9/b9", resumen: "Cómo trabaja el equipo.", pasos: ["Entra", "Elige cliente"], mapa: ["Revisión", "Publicar"] },
          }),
        ),
      );
      expect(c.status).toBe(201);
      const leccion = (await json(c)).leccion as { id: string };
      limpiar.lecciones.push(leccion.id);
      const nuevo = await entrarYElegir(eqNuevo, nuevoClipper);
      expect(nuevo.rol).toBe("clipper");
      const ver = async () => json(await formacionRuta.GET(peticion("GET", "/api/central/formacion", { cookie: nuevo.cookie })));
      const antes = await en(eqNuevo, ver);
      expect((antes.lecciones as { id: string }[]).find((l) => l.id === leccion.id)).toMatchObject({
        video_embebido: "https://iframe.mediadelivery.net/embed/9/b9",
        resumen: "Cómo trabaja el equipo.",
        pasos: ["Entra", "Elige cliente"],
        mapa: ["Revisión", "Publicar"],
        vista: false,
      });
      const v = await en(eqNuevo, () => leccionVistaRuta.POST(peticion("POST", `/api/central/formacion/${leccion.id}/vista`, { cookie: nuevo.cookie }), params({ id: leccion.id })));
      expect(v.status).toBe(200);
      expect(((await en(eqNuevo, ver)).lecciones as { id: string; vista: boolean }[]).find((l) => l.id === leccion.id)!.vista).toBe(true);
    });
  });
});
