// F9 · formación y onboarding (agente A12). Todo con el JWT de la persona: qué lecciones ve, quién crea y quién marca
// lo decide la RLS del central (central/supabase/migrations/20261216007200_formacion.sql). La app solo filtra al cliente
// activo, valida lo que se pega y nunca llama a Bunny: la lección guarda el enlace tal cual.
import { ErrorApiLocal } from "@/lib/api";
import { crearClienteCentral } from "@/lib/central/cliente";
import type { Rol } from "@/lib/central/tipos";
import { puede } from "@/lib/permisos";
import { nuevoId } from "@/lib/ulid";
import { clienteActivoDe } from "@/lib/central/clientes";
import type { SesionRuta } from "@/lib/central/ruta";
import { PASOS_ONBOARDING, type DatosFormacion, type Leccion, type PasoOnboarding, type Plataforma, type ProgresoOnboarding } from "./tipos";

/** Cliente activo de la sesión con su nombre (marca local) y el rol (o 409 sin_cliente, como el resto de rutas). */
export function clienteDeSesion(s: SesionRuta): { id: string; nombre: string; rol: Rol | null } {
  if (!s.cliente_activo) {
    throw new ErrorApiLocal("sin_cliente", "Aún no tienes clientes asignados.", 409, { mensaje_en: "You have not been assigned any clients yet." });
  }
  const nombre = (s.db.prepare("SELECT nombre FROM marca WHERE id = ?").get(s.cliente_activo) as { nombre: string } | undefined)?.nombre ?? s.cliente_activo;
  return { id: s.cliente_activo, nombre, rol: clienteActivoDe(s.db, s.tokenLocal)?.rol_activo ?? null };
}


export { PASOS_ONBOARDING };
export type { DatosFormacion, Leccion, PasoOnboarding, Plataforma, ProgresoOnboarding };

/** El onboarding de la v2 es para quien conecta sus cuentas y herramientas: todos menos el usuario. */
export function haceOnboarding(rol: Rol | null): boolean {
  return puede(rol, "conectar_cuentas_propias");
}

const HOSTS_BUNNY = ["mediadelivery.net", "b-cdn.net", "bunnycdn.com", "bunny.net"];

/** Un enlace de Bunny pegado: solo https y de un dominio de Bunny. El de iframe.mediadelivery.net sale como /embed/. */
export function enlaceBunny(texto: string): { url: string; embebido: string | null } | null {
  let u: URL;
  try {
    u = new URL(texto.trim());
  } catch {
    return null;
  }
  if (u.protocol !== "https:" || u.username || u.password) return null;
  const host = u.hostname.toLowerCase();
  if (!HOSTS_BUNNY.some((h) => host === h || host.endsWith(`.${h}`))) return null;
  const url = u.toString();
  if (host !== "iframe.mediadelivery.net") return { url, embebido: null };
  const m = /^\/(?:play|embed)\/([^/]+)\/([^/]+)\/?$/.exec(u.pathname);
  return { url, embebido: m ? `https://iframe.mediadelivery.net/embed/${m[1]}/${m[2]}` : null };
}

function sinConexion(error: { message?: string } | null): ErrorApiLocal {
  return new ErrorApiLocal("sin_conexion", `No puedo hablar con el servidor central${error?.message ? ` (${error.message})` : ""}.`, 503, {
    mensaje_en: "I can't reach the central server.",
  });
}

function sinPermiso(): ErrorApiLocal {
  return new ErrorApiLocal("sin_permiso", "Tu rol no tiene Formación.", 403, { mensaje_en: "Your role doesn't have Training." });
}

const textos = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").map((x) => x.trim()).filter(Boolean) : []);

interface FilaLeccion {
  id: string;
  cliente_id: string | null;
  titulo: string;
  duracion: string | null;
  video_url: string | null;
  resumen: string | null;
  pasos: unknown;
  mapa: unknown;
  orden: number | null;
  creado_en?: string;
  eliminado_en?: string | null;
}

async function leerLecciones(access: string, cliente: string): Promise<FilaLeccion[]> {
  const r = await crearClienteCentral(access)
    .from("leccion")
    .select("id, cliente_id, titulo, duracion, video_url, resumen, pasos, mapa, orden, creado_en")
    .is("eliminado_en", null)
    .order("orden")
    .order("creado_en");
  if (r.error) throw sinConexion(r.error);
  // El superadmin lo ve todo: aquí solo las de todos y las del cliente elegido.
  return ((r.data ?? []) as FilaLeccion[])
    .filter((f) => !f.eliminado_en && (f.cliente_id === null || f.cliente_id === cliente))
    .sort((a, b) => (a.orden ?? 0) - (b.orden ?? 0) || String(a.creado_en ?? "").localeCompare(String(b.creado_en ?? "")) || a.id.localeCompare(b.id));
}

export async function datosFormacion(access: string, persona: string, cliente: { id: string; nombre: string; rol: Rol | null }): Promise<DatosFormacion> {
  if (!puede(cliente.rol, "ver_formacion")) throw sinPermiso();
  const filas = await leerLecciones(access, cliente.id);
  const v = await crearClienteCentral(access).from("leccion_vista").select("leccion_id").eq("persona_id", persona).is("eliminado_en", null);
  if (v.error) throw sinConexion(v.error);
  const vistas = new Set(((v.data ?? []) as { leccion_id: string }[]).map((x) => x.leccion_id));
  return {
    cliente: { id: cliente.id, nombre: cliente.nombre },
    rol: cliente.rol,
    puede_crear: puede(cliente.rol, "crear_lecciones"),
    lecciones: filas.map((f) => ({
      id: f.id,
      cliente_id: f.cliente_id,
      titulo: f.titulo,
      duracion: f.duracion ?? "",
      video_url: f.video_url,
      video_embebido: f.video_url ? (enlaceBunny(f.video_url)?.embebido ?? null) : null,
      resumen: f.resumen ?? "",
      pasos: textos(f.pasos),
      mapa: textos(f.mapa),
      orden: f.orden ?? 0,
      vista: vistas.has(f.id),
    })),
  };
}

const invalido = (campo: string, es: string, en: string) => new ErrorApiLocal("datos_invalidos", es, 400, { mensaje_en: en, campo });

/** «Nueva lección». Con `para_todos`, solo el superadmin la deja sin cliente; los demás, siempre para su cliente. */
export async function crearLeccion(access: string, cliente: { id: string; rol: Rol | null }, cuerpo: Record<string, unknown>): Promise<Leccion> {
  if (!puede(cliente.rol, "crear_lecciones")) throw new ErrorApiLocal("sin_permiso", "Tu rol no crea lecciones.", 403, { mensaje_en: "Your role can't create lessons." });
  const titulo = typeof cuerpo.titulo === "string" ? cuerpo.titulo.trim() : "";
  if (!titulo || titulo.length > 200) throw invalido("titulo", "Escribe un título (hasta 200 letras).", "Write a title (up to 200 characters).");
  const texto = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
  const pegado = texto(cuerpo.video_url, 2000);
  const video = pegado ? enlaceBunny(pegado) : null;
  if (pegado && !video) throw invalido("video_url", "Pega un enlace https de Bunny (iframe.mediadelivery.net o tu zona b-cdn.net).", "Paste an https Bunny link (iframe.mediadelivery.net or your b-cdn.net zone).");
  const pasos = textos(cuerpo.pasos).slice(0, 30);
  const mapa = textos(cuerpo.mapa).slice(0, 12);
  const existentes = await leerLecciones(access, cliente.id);
  const fila = {
    id: nuevoId(),
    cliente_id: cliente.rol === "superadmin" && cuerpo.para_todos === true ? null : cliente.id,
    titulo,
    duracion: texto(cuerpo.duracion, 40),
    video_url: video?.url ?? null,
    resumen: texto(cuerpo.resumen, 4000),
    pasos,
    mapa,
    orden: existentes.reduce((m, f) => Math.max(m, f.orden ?? 0), 0) + 1,
  };
  const r = await crearClienteCentral(access).from("leccion").insert(fila);
  if (r.error) {
    if ((r.error as { code?: string }).code === "42501") throw new ErrorApiLocal("sin_permiso", "El servidor central no te deja crear lecciones aquí.", 403, { mensaje_en: "The central server doesn't let you create lessons here." });
    throw sinConexion(r.error);
  }
  return { ...fila, video_embebido: video?.embebido ?? null, vista: false };
}

/** Una lección que se ve en este cliente y que este rol puede tocar: la RLS (crea_lecciones) deja las del cliente al
 *  admin y al admin de clippers, y las de todos (cliente null) solo al superadmin. Si no, 403; si no se ve, 404. */
async function leccionTocable(access: string, cliente: { id: string; rol: Rol | null }, leccion: string): Promise<FilaLeccion> {
  if (!puede(cliente.rol, "crear_lecciones")) throw new ErrorApiLocal("sin_permiso", "Tu rol no edita lecciones.", 403, { mensaje_en: "Your role can't edit lessons." });
  const f = (await leerLecciones(access, cliente.id)).find((x) => x.id === leccion);
  if (!f) throw new ErrorApiLocal("no_encontrado", "Esa lección no existe o no la puedes ver.", 404, { mensaje_en: "That lesson doesn't exist or you can't see it." });
  if (f.cliente_id === null && cliente.rol !== "superadmin") {
    throw new ErrorApiLocal("sin_permiso", "Las lecciones para todos los clientes solo las cambia el superadmin.", 403, { mensaje_en: "Only the superadmin changes lessons for all clients." });
  }
  return f;
}

/** update en el central con la RLS de leccion: 42501 o ninguna fila tocada → 403. */
async function cambiarLeccion(access: string, id: string, cambios: Record<string, unknown>): Promise<void> {
  const r = await crearClienteCentral(access).from("leccion").update(cambios).eq("id", id).is("eliminado_en", null).select("id");
  const noDeja = () => new ErrorApiLocal("sin_permiso", "El servidor central no te deja cambiar esta lección.", 403, { mensaje_en: "The central server doesn't let you change this lesson." });
  if (r.error) {
    if ((r.error as { code?: string }).code === "42501") throw noDeja();
    throw sinConexion(r.error);
  }
  if (Array.isArray(r.data) && r.data.length === 0) throw noDeja();
}

/** Editar una lección (V2-FR-070): solo cambia los campos que llegan, con las mismas reglas que «Nueva lección».
 *  El cliente de la lección y su orden no se tocan. */
export async function editarLeccion(access: string, cliente: { id: string; rol: Rol | null }, leccion: string, cuerpo: Record<string, unknown>): Promise<Leccion> {
  const antes = await leccionTocable(access, cliente, leccion);
  const texto = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
  const cambios: Record<string, unknown> = {};
  if (cuerpo.titulo !== undefined) {
    const titulo = typeof cuerpo.titulo === "string" ? cuerpo.titulo.trim() : "";
    if (!titulo || titulo.length > 200) throw invalido("titulo", "Escribe un título (hasta 200 letras).", "Write a title (up to 200 characters).");
    cambios.titulo = titulo;
  }
  if (cuerpo.video_url !== undefined) {
    const pegado = texto(cuerpo.video_url, 2000);
    const video = pegado ? enlaceBunny(pegado) : null;
    if (pegado && !video) throw invalido("video_url", "Pega un enlace https de Bunny (iframe.mediadelivery.net o tu zona b-cdn.net).", "Paste an https Bunny link (iframe.mediadelivery.net or your b-cdn.net zone).");
    cambios.video_url = video?.url ?? null;
  }
  if (cuerpo.duracion !== undefined) cambios.duracion = texto(cuerpo.duracion, 40);
  if (cuerpo.resumen !== undefined) cambios.resumen = texto(cuerpo.resumen, 4000);
  if (cuerpo.pasos !== undefined) cambios.pasos = textos(cuerpo.pasos).slice(0, 30);
  if (cuerpo.mapa !== undefined) cambios.mapa = textos(cuerpo.mapa).slice(0, 12);
  if (Object.keys(cambios).length) await cambiarLeccion(access, leccion, cambios);
  const f = { ...antes, ...cambios } as FilaLeccion;
  return {
    id: f.id,
    cliente_id: f.cliente_id,
    titulo: f.titulo,
    duracion: f.duracion ?? "",
    video_url: f.video_url,
    video_embebido: f.video_url ? (enlaceBunny(f.video_url)?.embebido ?? null) : null,
    resumen: f.resumen ?? "",
    pasos: textos(f.pasos),
    mapa: textos(f.mapa),
    orden: f.orden ?? 0,
    vista: false,
  };
}

/** Borrar una lección (V2-FR-070): borrado lógico, la fila queda con eliminado_en (el central no deja delete). */
export async function borrarLeccion(access: string, cliente: { id: string; rol: Rol | null }, leccion: string): Promise<void> {
  await leccionTocable(access, cliente, leccion);
  await cambiarLeccion(access, leccion, { eliminado_en: new Date().toISOString() });
}

/** «Marcar como vista»: id persona:lección y upsert sin pisar (repetirlo no duplica). */
export async function marcarVista(access: string, persona: string, cliente: { id: string; rol: Rol | null }, leccion: string): Promise<void> {
  if (!puede(cliente.rol, "ver_formacion")) throw sinPermiso();
  if (!(await leerLecciones(access, cliente.id)).some((f) => f.id === leccion)) {
    throw new ErrorApiLocal("no_encontrado", "Esa lección no existe o no la puedes ver.", 404, { mensaje_en: "That lesson doesn't exist or you can't see it." });
  }
  const r = await crearClienteCentral(access)
    .from("leccion_vista")
    .upsert({ id: `${persona}:${leccion}`, persona_id: persona, leccion_id: leccion }, { ignoreDuplicates: true });
  if (r.error) throw sinConexion(r.error);
}

const VACIO: ProgresoOnboarding = { plataforma: "mac", hechos: [], pospuesto: false };

const enOrden = (hechos: readonly string[]): PasoOnboarding[] => PASOS_ONBOARDING.filter((p) => hechos.includes(p));

export async function leerOnboarding(access: string, persona: string, rol: Rol | null): Promise<{ progreso: ProgresoOnboarding; pasos: PasoOnboarding[]; mostrar: boolean }> {
  const r = await crearClienteCentral(access).from("onboarding_progreso").select("plataforma, hechos, pospuesto").eq("id", persona).maybeSingle();
  if (r.error) throw sinConexion(r.error);
  const f = r.data as { plataforma?: string; hechos?: unknown; pospuesto?: boolean } | null;
  const progreso: ProgresoOnboarding = f
    ? { plataforma: f.plataforma === "windows" ? "windows" : "mac", hechos: enOrden(textos(f.hechos)), pospuesto: !!f.pospuesto }
    : { ...VACIO };
  const completo = progreso.hechos.length === PASOS_ONBOARDING.length;
  return { progreso, pasos: [...PASOS_ONBOARDING], mostrar: haceOnboarding(rol) && !completo && !progreso.pospuesto };
}

export async function guardarOnboarding(access: string, persona: string, rol: Rol | null, cuerpo: Record<string, unknown>): Promise<ProgresoOnboarding> {
  if (cuerpo.plataforma !== undefined && cuerpo.plataforma !== "mac" && cuerpo.plataforma !== "windows") {
    throw invalido("plataforma", "La plataforma es Mac o Windows.", "The platform is Mac or Windows.");
  }
  if (cuerpo.hechos !== undefined && (!Array.isArray(cuerpo.hechos) || cuerpo.hechos.some((p) => !PASOS_ONBOARDING.includes(p as PasoOnboarding)))) {
    throw invalido("hechos", "Ese paso no existe.", "That step doesn't exist.");
  }
  if (cuerpo.pospuesto !== undefined && typeof cuerpo.pospuesto !== "boolean") throw invalido("pospuesto", "Dato no válido.", "Invalid value.");
  const { progreso: antes } = await leerOnboarding(access, persona, rol);
  const nuevo: ProgresoOnboarding = {
    plataforma: (cuerpo.plataforma as Plataforma | undefined) ?? antes.plataforma,
    hechos: cuerpo.hechos !== undefined ? enOrden(cuerpo.hechos as string[]) : antes.hechos,
    pospuesto: (cuerpo.pospuesto as boolean | undefined) ?? antes.pospuesto,
  };
  const r = await crearClienteCentral(access)
    .from("onboarding_progreso")
    .upsert({ id: persona, persona_id: persona, ...nuevo, actualizado_en: new Date().toISOString() });
  if (r.error) throw sinConexion(r.error);
  return nuevo;
}
