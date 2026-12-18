// Almacén de la función mcp contra PostgREST del central, con la clave de servicio (sin supabase-js: nada que bajar).
// La clave de servicio salta la RLS: el alcance de cada lectura lo pone nucleo.ts con el rol de la persona de la clave.
import type { Actividad, Almacen, ClaveUsada, Cuenta, EncargoHecho, EncargoNuevo, EncargoVisto, FilaMetrica, FilaPublicacion } from "./nucleo.ts";

const POR_PAGINA = 1000;
const SELECT_ENCARGO = "id,cliente_id,pedido_por,ejecuta,tipo,estado,datos,resultado,creado_en,actualizado_en";

export interface OpcionesRest {
  url: string;
  servicio: string;
  fetch?: typeof fetch;
}

export function almacenRest(o: OpcionesRest): Almacen {
  const f = o.fetch ?? fetch;
  const base = o.url.replace(/\/+$/, "");
  const cabeceras = (extra: Record<string, string> = {}) => ({ apikey: o.servicio, Authorization: `Bearer ${o.servicio}`, "Content-Type": "application/json", ...extra });

  async function pedir<T>(ruta: string, consulta: Record<string, string> = {}, init: RequestInit = {}): Promise<T> {
    const u = new URL(`${base}/rest/v1/${ruta}`);
    for (const [k, v] of Object.entries(consulta)) u.searchParams.set(k, v);
    const r = await f(u.href, { ...init, headers: cabeceras((init.headers ?? {}) as Record<string, string>) });
    const texto = await r.text();
    if (!r.ok) throw new Error(`PostgREST ${r.status} en ${ruta}: ${texto.slice(0, 300)}`);
    return (texto ? JSON.parse(texto) : null) as T;
  }
  const leer = <T>(tabla: string, consulta: Record<string, string>) => pedir<T[]>(tabla, { eliminado_en: "is.null", ...consulta });

  return {
    usarClave: (clave) => pedir<ClaveUsada | null>("rpc/usar_clave_mcp", {}, { method: "POST", body: JSON.stringify({ clave }) }),
    async persona(id) {
      return (await leer<{ id: string; es_superadmin: boolean; estado: string }>("persona", { id: `eq.${id}`, select: "id,es_superadmin,estado" }))[0] ?? null;
    },
    membresias: (persona) => leer("membresia", { persona_id: `eq.${persona}`, select: "cliente_id,rol,en_prueba" }),
    clientes: () => leer("cliente", { select: "id,nombre", order: "nombre" }),
    // Hallazgo 12c: la misma función que la pantalla de Métricas (kpis y metricas_por la usan): lo ganado en [desde, hasta).
    // T8-4: PostgREST corta en 1000 filas también en las RPC: por páginas, en orden fijo, hasta vaciar.
    async metricas(cliente, desde, hasta) {
      const filas: FilaMetrica[] = [];
      for (let offset = 0; ; offset += POR_PAGINA) {
        const pagina = await pedir<FilaMetrica[]>("rpc/ganado_en", { order: "publicacion_id", limit: String(POR_PAGINA), offset: String(offset) }, { method: "POST", body: JSON.stringify({ cliente, desde, hasta }) });
        filas.push(...(pagina ?? []));
        if ((pagina ?? []).length < POR_PAGINA) break;
      }
      return filas.map((f) => ({
        publicacion_id: f.publicacion_id,
        tipo: f.tipo,
        persona_id: f.persona_id,
        cuenta_social_id: f.cuenta_social_id,
        publicada_en: f.publicada_en,
        vistas: Number(f.vistas ?? 0),
        likes: Number(f.likes ?? 0),
        comentarios: Number(f.comentarios ?? 0),
        compartidos: Number(f.compartidos ?? 0),
      }));
    },
    async publicaciones(cliente, desde, personas) {
      const filas = await leer<Omit<FilaPublicacion, "publicacion_id"> & { id: string }>("publicacion", {
        cliente_id: `eq.${cliente}`,
        creado_en: `gte.${desde}`,
        ...(personas ? { persona_id: `in.(${personas.join(",")})` } : {}),
        select: "id,version_id,cuenta_social_id,persona_id,tipo,estado,publicada_en,creado_en",
        order: "creado_en.desc",
        limit: "100",
      });
      return filas.map(({ id, ...p }) => ({ publicacion_id: id, ...p }));
    },
    async encargosVersiones(cliente, desde, soloPersona) {
      type Fila = Omit<EncargoHecho, "encargo_id" | "hecho_en"> & { id: string; actualizado_en: string };
      const filas = await leer<Fila>("encargo", {
        cliente_id: `eq.${cliente}`,
        tipo: "eq.crear_versiones",
        estado: "eq.hecho",
        actualizado_en: `gte.${desde}`,
        ...(soloPersona ? { or: `(pedido_por.eq.${soloPersona},ejecuta.eq.${soloPersona})` } : {}),
        select: "id,pedido_por,ejecuta,datos,resultado,actualizado_en",
        order: "actualizado_en.desc",
        limit: "50",
      });
      return filas.map(({ id, actualizado_en, ...e }) => ({ encargo_id: id, pedido_por: e.pedido_por, ejecuta: e.ejecuta, datos: e.datos, resultado: e.resultado, hecho_en: actualizado_en }));
    },
    // Hallazgo 11: sin email (como resumen_clippers) y, para un admin de clippers, solo los suyos (responsable_id).
    async clippers(cliente, responsable) {
      const filas = await leer<{ persona_id: string; en_prueba: boolean; persona: { nombre: string | null } | null }>("membresia", {
        cliente_id: `eq.${cliente}`,
        rol: "eq.clipper",
        ...(responsable ? { responsable_id: `eq.${responsable}` } : {}),
        select: "persona_id,en_prueba,persona:persona!membresia_persona_id_fkey(nombre)",
      });
      return filas.map((m) => ({ persona_id: m.persona_id, nombre: m.persona?.nombre ?? null, en_prueba: m.en_prueba }));
    },
    async encargo(id) {
      return (await leer<EncargoVisto>("encargo", { id: `eq.${id}`, select: SELECT_ENCARGO }))[0] ?? null;
    },
    encargos: (cliente, desde, persona) =>
      leer<EncargoVisto>("encargo", {
        cliente_id: `eq.${cliente}`,
        creado_en: `gte.${desde}`,
        ...(persona ? { or: `(pedido_por.eq.${persona},ejecuta.eq.${persona})` } : {}),
        select: SELECT_ENCARGO,
        order: "creado_en.desc",
        limit: "50",
      }),
    brutosEnlace: (cliente) => leer("bruto_enlace", { cliente_id: `eq.${cliente}`, select: "id,persona_id,url,titulo,creado_en", order: "creado_en.desc", limit: "100" }),
    cuentas: (cliente, soloClipper) =>
      leer<Cuenta>("cuenta_social", {
        cliente_id: `eq.${cliente}`,
        select: "id,cliente_id,red,usuario,clipper_id,compartida",
        order: "red,usuario",
        ...(soloClipper ? { or: `(clipper_id.eq.${soloClipper},compartida.is.true)` } : {}),
      }),
    async cuenta(id) {
      return (await leer<Cuenta>("cuenta_social", { id: `eq.${id}`, select: "id,cliente_id,red,usuario,clipper_id,compartida" }))[0] ?? null;
    },
    logs: (cliente) =>
      leer("actividad", { cliente_id: `eq.${cliente}`, select: "creado_en,quien,clave_nombre,rol,tipo,donde,resultado", order: "creado_en.desc", limit: "50" }),
    async crearEncargo(e: EncargoNuevo) {
      const filas = await pedir<{ id: string; estado: string }[]>("encargo", { select: "id,estado" }, {
        method: "POST",
        body: JSON.stringify({ ...e, estado: "pendiente" }),
        headers: { Prefer: "return=representation" },
      });
      return filas[0];
    },
    async anotar(a: Actividad) {
      await pedir("actividad", {}, { method: "POST", body: JSON.stringify(a), headers: { Prefer: "return=minimal" } });
    },
  };
}
