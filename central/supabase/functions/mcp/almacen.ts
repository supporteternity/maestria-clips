// Almacén de la función mcp contra PostgREST del central, con la clave de servicio (sin supabase-js: nada que bajar).
// La clave de servicio salta la RLS: el alcance de cada lectura lo pone nucleo.ts con el rol de la persona de la clave.
import type { Actividad, Almacen, ClaveUsada, Cuenta, EncargoNuevo, FilaMetrica } from "./nucleo.ts";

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
    async metricas(cliente, desde, soloPersona) {
      type Fila = Omit<FilaMetrica, "publicacion_id" | "leida_en" | "vistas" | "likes" | "comentarios" | "compartidos"> & {
        id: string;
        metrica: { leida_en: string; vistas: number; likes: number; comentarios: number; compartidos: number }[];
      };
      const filas = await leer<Fila>("publicacion", {
        cliente_id: `eq.${cliente}`,
        publicada_en: `gte.${desde}`,
        // Lo borrado (publicación o lectura) no cuenta; en la lectura, el filtro va sobre las filas incrustadas.
        eliminado_en: "is.null",
        "metrica.eliminado_en": "is.null",
        ...(soloPersona ? { persona_id: `eq.${soloPersona}` } : {}),
        select: "id,tipo,persona_id,cuenta_social_id,publicada_en,metrica(leida_en,vistas,likes,comentarios,compartidos)",
        "metrica.order": "leida_en.desc",
        "metrica.limit": "1",
        order: "publicada_en.desc",
      });
      return filas.map((p) => {
        const m = p.metrica?.[0];
        return {
          publicacion_id: p.id,
          tipo: p.tipo,
          persona_id: p.persona_id,
          cuenta_social_id: p.cuenta_social_id,
          publicada_en: p.publicada_en,
          leida_en: m?.leida_en ?? null,
          vistas: m?.vistas ?? 0,
          likes: m?.likes ?? 0,
          comentarios: m?.comentarios ?? 0,
          compartidos: m?.compartidos ?? 0,
        };
      });
    },
    clippers: (cliente) =>
      leer("membresia", {
        cliente_id: `eq.${cliente}`,
        rol: "eq.clipper",
        select: "persona_id,en_prueba,responsable_id,persona:persona!membresia_persona_id_fkey(nombre,email)",
      }),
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
