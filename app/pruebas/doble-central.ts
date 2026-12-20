// Doble del central (Supabase) para las pruebas de lib/central. Guarda las tablas en memoria, imita las respuestas de
// supabase-js ({ data, error }) y puede «caerse» (errores de red) para probar la bandeja. No aplica RLS: la parte de
// permisos se prueba en central/ (agente A); aquí solo lo que la app decide con lo que el central le devuelve.
import type { SupabaseClient } from "@supabase/supabase-js";
import { fijarFabricaCentral } from "@/lib/central/cliente";

type Fila = Record<string, unknown>;

export interface UsuarioDoble {
  id: string;
  email: string;
  contrasena: string;
  es_superadmin?: boolean;
}

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");

/** JWT de mentira (sin firma válida) con `sub` y `exp`: la app solo lee `sub`. */
export function jwtDePrueba(sub: string, expS: number, n = 0): string {
  return `${b64({ alg: "none", typ: "JWT" })}.${b64({ sub, exp: expS, n })}.firma`;
}

function subDe(token: string | null): string | null {
  if (!token) return null;
  try {
    return (JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString("utf8")) as { sub?: string }).sub ?? null;
  } catch {
    return null;
  }
}

const ERROR_RED = { message: "TypeError: fetch failed", details: "", hint: "", code: "" };
const ERROR_RED_AUTH = { name: "AuthRetryableFetchError", message: "fetch failed", status: 0 };

export class DobleCentral {
  tablas = new Map<string, Map<string, Fila>>();
  usuarios: UsuarioDoble[] = [];
  caido = false;
  /** Duración del access token que entrega (segundos). */
  duracionS = 3600;
  llamadas = { entrar: 0, refrescar: 0, salir: 0, upsert: 0, rpc: 0 };
  /** Refresh tokens vigentes → persona. Un refresh gastado ya no vale (como Supabase). */
  private refrescos = new Map<string, string>();
  private contador = 0;
  /** Hace que el siguiente upsert a esta tabla falle con este error (una vez). */
  fallarUpsert = new Map<string, string>();
  /** Como la RLS del central: una fila con persona_id de otra persona que la del token se rechaza (42501). */
  rlsPersona = false;

  tabla(nombre: string): Map<string, Fila> {
    let t = this.tablas.get(nombre);
    if (!t) {
      t = new Map();
      this.tablas.set(nombre, t);
    }
    return t;
  }

  filas(nombre: string): Fila[] {
    return [...this.tabla(nombre).values()];
  }

  poner(nombre: string, fila: Fila): void {
    this.tabla(nombre).set(fila.id as string, { eliminado_en: null, ...fila });
  }

  /** Persona de Auth + su fila en `persona` (activa). */
  usuario(u: UsuarioDoble, estado: "pendiente" | "activa" | "bloqueada" = "activa"): void {
    this.usuarios.push(u);
    this.poner("persona", { id: u.id, email: u.email, nombre: u.email.split("@")[0], estado, es_superadmin: !!u.es_superadmin });
  }

  cliente(id: string, nombre: string): void {
    this.poner("cliente", { id, nombre, logo_url: null, datos_marca: {} });
  }

  membresia(persona_id: string, cliente_id: string, rol: string): void {
    this.poner("membresia", { id: `m-${persona_id}-${cliente_id}`, persona_id, cliente_id, rol, responsable_id: null, en_prueba: true });
  }

  private sesion(personaId: string): Fila {
    this.contador += 1;
    const exp = Math.floor(Date.now() / 1000) + this.duracionS;
    const refresh = `refresh-${personaId}-${this.contador}`;
    this.refrescos.set(refresh, personaId);
    const u = this.usuarios.find((x) => x.id === personaId)!;
    return { access_token: jwtDePrueba(personaId, exp, this.contador), refresh_token: refresh, expires_at: exp, user: { id: u.id, email: u.email } };
  }

  /** El refresh token deja de valer (como si se hubiera revocado en el central). */
  revocarRefrescos(): void {
    this.refrescos.clear();
  }

  clienteCon(token: string | null): SupabaseClient {
    const doble = this;
    const uid = subDe(token);
    const auth = {
      async signInWithPassword({ email, password }: { email: string; password: string }) {
        doble.llamadas.entrar += 1;
        if (doble.caido) return { data: { session: null, user: null }, error: ERROR_RED_AUTH };
        const u = doble.usuarios.find((x) => x.email === email.trim().toLowerCase() && x.contrasena === password);
        if (!u) return { data: { session: null, user: null }, error: { name: "AuthApiError", message: "Invalid login credentials", status: 400 } };
        const s = doble.sesion(u.id);
        return { data: { session: s, user: s.user }, error: null };
      },
      async refreshSession({ refresh_token }: { refresh_token: string }) {
        doble.llamadas.refrescar += 1;
        await new Promise((r) => setTimeout(r, 5));
        if (doble.caido) return { data: { session: null, user: null }, error: ERROR_RED_AUTH };
        const p = doble.refrescos.get(refresh_token);
        if (!p) return { data: { session: null, user: null }, error: { name: "AuthApiError", message: "Invalid Refresh Token: Already Used", status: 400 } };
        doble.refrescos.delete(refresh_token);
        const s = doble.sesion(p);
        return { data: { session: s, user: s.user }, error: null };
      },
      admin: {
        async signOut() {
          doble.llamadas.salir += 1;
          return { data: null, error: doble.caido ? ERROR_RED_AUTH : null };
        },
      },
    };
    const from = (nombre: string) => new Consulta(doble, nombre, uid);
    const rpc = async (nombre: string) => {
      doble.llamadas.rpc += 1;
      if (doble.caido) return { data: null, error: ERROR_RED };
      if (nombre === "tomar_encargos") {
        const tomados = doble.filas("encargo").filter((e) => e.ejecuta === uid && e.estado === "pendiente" && !e.eliminado_en);
        for (const e of tomados) e.estado = "en_curso";
        return { data: tomados.map((e) => ({ ...e })), error: null };
      }
      return { data: null, error: { message: `función desconocida ${nombre}`, code: "42883" } };
    };
    return { auth, from, rpc } as unknown as SupabaseClient;
  }

  /** Instala este doble como fábrica del central (y lo quita con `quitar`). */
  instalar(): this {
    fijarFabricaCentral((t) => this.clienteCon(t));
    return this;
  }

  quitar(): void {
    fijarFabricaCentral(null);
  }
}

type Filtro = (f: Fila) => boolean;

/** select/upsert/update/insert con eq/in/is/order/limit/maybeSingle/single; se resuelve con await. */
class Consulta implements PromiseLike<{ data: unknown; error: unknown }> {
  private filtros: Filtro[] = [];
  private op: "select" | "upsert" | "update" | "insert" = "select";
  private valores: Fila | Fila[] | null = null;
  private ignorarDuplicados = false;
  private uno: "no" | "quizas" | "si" = "no";

  constructor(
    private doble: DobleCentral,
    private nombre: string,
    private uid: string | null = null,
  ) {}

  private conSelect = false;
  select(): this {
    this.conSelect = true;
    return this;
  }
  eq(col: string, v: unknown): this {
    this.filtros.push((f) => f[col] === v);
    return this;
  }
  in(col: string, vs: unknown[]): this {
    this.filtros.push((f) => vs.includes(f[col]));
    return this;
  }
  is(col: string, v: unknown): this {
    this.filtros.push((f) => (f[col] ?? null) === v);
    return this;
  }
  gt(col: string, v: string): this {
    this.filtros.push((f) => typeof f[col] === "string" && (f[col] as string) > v);
    return this;
  }
  order(): this {
    return this;
  }
  limit(): this {
    return this;
  }
  maybeSingle(): this {
    this.uno = "quizas";
    return this;
  }
  single(): this {
    this.uno = "si";
    return this;
  }
  upsert(v: Fila | Fila[], o: { onConflict?: string; ignoreDuplicates?: boolean } = {}): this {
    this.ignorarDuplicados = !!o.ignoreDuplicates;
    this.op = "upsert";
    this.valores = v;
    return this;
  }
  insert(v: Fila | Fila[]): this {
    this.op = "insert";
    this.valores = v;
    return this;
  }
  update(v: Fila): this {
    this.op = "update";
    this.valores = v;
    return this;
  }

  private resolver(): { data: unknown; error: unknown } {
    const d = this.doble;
    if (d.caido) return { data: null, error: ERROR_RED };
    const t = d.tabla(this.nombre);
    if (this.op === "upsert" || this.op === "insert") {
      d.llamadas.upsert += 1;
      const forzado = d.fallarUpsert.get(this.nombre);
      if (forzado) {
        d.fallarUpsert.delete(this.nombre);
        return { data: null, error: { message: forzado, code: "23503" } };
      }
      const filas = Array.isArray(this.valores) ? this.valores : [this.valores!];
      if (d.rlsPersona && filas.some((f) => typeof f.persona_id === "string" && f.persona_id !== this.uid)) {
        return { data: null, error: { message: "new row violates row-level security policy", code: "42501" } };
      }
      for (const f of filas) {
        if (this.op === "insert" && t.has(f.id as string)) return { data: null, error: { message: "duplicate key", code: "23505" } };
        // ignoreDuplicates (ON CONFLICT DO NOTHING): si ya está, se deja como estaba.
        if (this.ignorarDuplicados && t.has(f.id as string)) continue;
        t.set(f.id as string, { ...(t.get(f.id as string) ?? {}), ...f });
      }
      return { data: null, error: null };
    }
    const elegidas = [...t.values()].filter((f) => this.filtros.every((g) => g(f)));
    if (this.op === "update") {
      for (const f of elegidas) Object.assign(f, this.valores);
      // Como supabase-js: con .select() tras el update devuelve las filas cambiadas; sin él, null.
      return { data: this.conSelect ? elegidas.map((f) => ({ ...f })) : null, error: null };
    }
    const copia = elegidas.map((f) => ({ ...f }));
    if (this.uno === "no") return { data: copia, error: null };
    if (copia.length > 1 || (this.uno === "si" && copia.length === 0)) return { data: null, error: { message: "no es una sola fila", code: "PGRST116" } };
    return { data: copia[0] ?? null, error: null };
  }

  then<A = { data: unknown; error: unknown }, B = never>(
    ok?: ((v: { data: unknown; error: unknown }) => A | PromiseLike<A>) | null,
    ko?: ((e: unknown) => B | PromiseLike<B>) | null,
  ): PromiseLike<A | B> {
    return Promise.resolve().then(() => this.resolver()).then(ok, ko);
  }
}

export const ID_HUGO = "01JCJ0HN000000000000000000";
export const ID_CRIS = "01JCCR1S000000000000000000";
export const MATEO = { id: "6b1d2a3c-0000-4000-8000-00000000000a", email: "mateo@prueba.local", contrasena: "prueba-1234" };
export const FERNANDO = { id: "6b1d2a3c-0000-4000-8000-00000000000c", email: "fernando@prueba.local", contrasena: "prueba-1234", es_superadmin: true };
export const ANA = { id: "6b1d2a3c-0000-4000-8000-00000000000b", email: "ana@prueba.local", contrasena: "prueba-1234" };

/** Activa el modo central en este proceso de pruebas (cada archivo de pruebas corre en su propio proceso). */
export function activarModoCentral(): void {
  process.env.MCLIPS_CENTRAL_URL = "http://127.0.0.1:54321";
  process.env.MCLIPS_CENTRAL_ANON = "anon-de-prueba";
}

export function desactivarModoCentral(): void {
  delete process.env.MCLIPS_CENTRAL_URL;
  delete process.env.MCLIPS_CENTRAL_ANON;
}
