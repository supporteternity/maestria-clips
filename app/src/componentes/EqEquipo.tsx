"use client";
// F2 · pantalla Equipo y roles (V.equipo de docs/maqueta-v2.html): pestañas Personas y Solicitudes, «Invitar» si el rol
// puede (permisos.ts) y «Editar» (cambiar el rol o quitar del cliente). El servidor (RLS y funciones) decide de verdad.
import { useCallback, useEffect, useState } from "react";
import { Check, Link2, UserCog, UserPlus, X } from "lucide-react";
import { llamar } from "@/lib/llamar";
import { puede, quienPuedeInvitar } from "@/lib/permisos";
import type { InvitacionVigente, PersonaEquipo, SolicitudPendiente } from "@/lib/central/equipo";
import type { MetaPersona } from "@/lib/central/pagos";
import type { ClienteMio } from "@/lib/central/clientes";
import type { Rol } from "@/lib/central/tipos";
import type { ClaveTexto } from "@/i18n/textos";
import { useIdioma } from "./Idioma";
import { Cargando, AvisoFallo, type Fallo } from "./Estados";
import { VentanaF2, VentanaInvitar, claveRol } from "./EqInvitar";

export type PestanaEquipo = "personas" | "solicitudes";

/**
 * DECISIONES 3.8: el enlace para pedir acceso a este cliente (GET /api/central/equipo/enlace-acceso). Se copia y, por si
 * el portapapeles no deja, se enseña para copiarlo a mano.
 */
export function BotonEnlaceAcceso() {
  const { t } = useIdioma();
  const [enlace, setEnlace] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      <button
        type="button"
        className="btn btn-borde"
        onClick={async () => {
          setError(null);
          const r = await llamar<{ enlace: string }>("/api/central/equipo/enlace-acceso");
          if (r.error) return setError(r.error.codigo === "error_red" ? t("app.error_red") : r.error.mensaje);
          setEnlace(r.datos.enlace);
          try {
            await navigator.clipboard.writeText(r.datos.enlace);
          } catch {
            // Sin permiso para el portapapeles: queda a la vista para copiarlo a mano.
          }
        }}
      >
        <Link2 aria-hidden="true" />
        {t("v2.f2.enlace_acceso")}
      </button>
      {(enlace || error) && (
        <div className="basis-full" data-enlace-acceso>
          {error ? (
            <p role="alert" className="aviso-caja">{error}</p>
          ) : (
            <>
              <p role="status" className="sub">{t("v2.f2.enlace_acceso_copiado")}</p>
              <input readOnly className="mt-1 w-full" value={enlace ?? ""} aria-label={t("v2.f2.enlace_acceso")} onFocus={(e) => e.currentTarget.select()} />
            </>
          )}
        </div>
      )}
    </>
  );
}

const MIN = 60_000;
const HORA = 60 * MIN;
const DIA = 24 * HORA;

/** «Último acceso» como la maqueta: ahora, hace 20 min, hace 2 h, ayer, hace 5 días; null = nunca; undefined = sin dato. */
export function haceCuanto(iso: string | null | undefined, ahora: Date): { clave: ClaveTexto; n: number } {
  if (iso === undefined) return { clave: "v2.c4.acceso_sin_dato", n: 0 };
  if (iso === null) return { clave: "v2.c4.nunca", n: 0 };
  const ms = ahora.getTime() - Date.parse(iso);
  if (!Number.isFinite(ms)) return { clave: "v2.c4.acceso_sin_dato", n: 0 };
  if (ms < MIN) return { clave: "v2.c4.ahora", n: 0 };
  if (ms < HORA) return { clave: "v2.c4.hace_min", n: Math.floor(ms / MIN) };
  if (ms < DIA) return { clave: "v2.c4.hace_h", n: Math.floor(ms / HORA) };
  if (ms < 2 * DIA) return { clave: "v2.c4.ayer", n: 1 };
  return { clave: "v2.c4.hace_dias", n: Math.floor(ms / DIA) };
}

function Acceso({ iso, ahora }: { iso: string | null | undefined; ahora: Date }) {
  const { t } = useIdioma();
  const h = haceCuanto(iso, ahora);
  const texto = t(h.clave, { n: h.n });
  return iso ? <time dateTime={iso} title={new Date(iso).toLocaleString()}>{texto}</time> : <>{texto}</>;
}

export function EquipoVista({
  rol,
  personas,
  solicitudes,
  yo,
  pestana,
  alPestana,
  alInvitar,
  alEditar,
  alAprobar,
  alRechazar,
  invitaciones = [],
  alAnular,
  ahora,
}: {
  rol: Rol;
  personas: PersonaEquipo[];
  solicitudes: SolicitudPendiente[];
  yo: string;
  pestana: PestanaEquipo;
  alPestana: (p: PestanaEquipo) => void;
  alInvitar: () => void;
  alEditar: (p: PersonaEquipo) => void;
  alAprobar: (id: string, rol: Rol) => void;
  alRechazar: (id: string) => void;
  /** Invitaciones vigentes (auditoría 18-dic); las de quien ya está en el equipo no salen. */
  invitaciones?: InvitacionVigente[];
  alAnular?: (id: string) => void;
  /** Para «Último acceso» (las pruebas lo fijan); por defecto, la hora de ahora. */
  ahora?: Date;
}) {
  const { t } = useIdioma();
  const roles = quienPuedeInvitar(rol);
  const [reloj] = useState(() => ahora ?? new Date());
  return (
    <>
      <div className="fila">
        <div className="pestanas" role="tablist">
          <button type="button" role="tab" aria-selected={pestana === "personas"} onClick={() => alPestana("personas")}>{t("v2.f2.personas")}</button>
          <button type="button" role="tab" aria-selected={pestana === "solicitudes"} onClick={() => alPestana("solicitudes")}>{t("v2.f2.solicitudes", { n: solicitudes.length })}</button>
        </div>
        <span className="sp" />
        {puede(rol, "invitar") && <BotonEnlaceAcceso />}
        {puede(rol, "invitar") && (
          <button type="button" className="btn btn-primario" onClick={alInvitar}>
            <UserPlus aria-hidden="true" />
            {t("v2.f2.invitar")}
          </button>
        )}
      </div>
      <div className="tarjeta vidrio relative overflow-x-auto">
        {pestana === "personas" ? (
          personas.length === 0 ? (
            <p className="sub">{t("v2.f2.sin_personas")}</p>
          ) : (
            <table className="min-w-[760px]">
              <thead>
                <tr>
                  <th scope="col">{t("v2.f2.col_persona")}</th>
                  <th scope="col">{t("v2.f2.col_rol")}</th>
                  <th scope="col">{t("v2.c4.col_clientes")}</th>
                  <th scope="col">{t("v2.f2.col_estado")}</th>
                  <th scope="col">{t("v2.c4.col_acceso")}</th>
                  <th scope="col"><span className="sr-only">{t("v2.f2.editar")}</span></th>
                </tr>
              </thead>
              <tbody>
                {personas.map((p) => (
                  <tr key={`${p.persona_id}-${p.cliente_id ?? "todos"}`}>
                    <td>
                      <div className="fila !flex-nowrap !gap-2">
                        <div className="ava !h-7 !w-7 text-xs" aria-hidden="true">{(p.nombre || p.email).charAt(0).toUpperCase()}</div>
                        <div className="min-w-0">
                          <b className="block [overflow-wrap:anywhere]">{p.nombre}{p.persona_id === yo ? ` · ${t("v2.f2.tu")}` : ""}</b>
                          <small className="sub [overflow-wrap:anywhere]">{p.email}</small>
                        </div>
                      </div>
                    </td>
                    <td><span className={`chip ${p.rol === "superadmin" ? "" : "gris"}`}>{t(claveRol(p.rol))}</span></td>
                    <td className="max-w-[220px] [overflow-wrap:anywhere]">{p.rol === "superadmin" ? t("v2.c4.todos") : p.clientes?.length ? p.clientes.join(", ") : <span className="sub">—</span>}</td>
                    <td>{p.rol === "clipper" ? <span className={`chip ${p.en_prueba ? "aviso" : "ok"}`}>{p.en_prueba ? t("v2.f2.en_prueba") : t("v2.f2.con_check")}</span> : <span className="sub">—</span>}</td>
                    <td className="sub whitespace-nowrap"><Acceso iso={p.ultimo_acceso} ahora={reloj} /></td>
                    <td className="text-right">
                      {p.persona_id !== yo && p.rol !== "superadmin" && roles.includes(p.rol) && (
                        <button type="button" className="btn btn-borde btn-peq" onClick={() => alEditar(p)}>{t("v2.f2.editar")}</button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )
        ) : (
          <>
            {solicitudes.length === 0 ? (
              <p className="sub">{t("v2.f2.sin_solicitudes")}</p>
            ) : (
              <ul className="flex flex-col gap-3">
                {solicitudes.map((s) => (
                  <FilaSolicitud key={s.id} s={s} roles={roles} alAprobar={alAprobar} alRechazar={alRechazar} />
                ))}
              </ul>
            )}
            <ListaInvitaciones invitaciones={invitaciones.filter((i) => !personas.some((p) => p.email.toLowerCase() === i.email.toLowerCase()))} alAnular={alAnular} />
          </>
        )}
      </div>
    </>
  );
}

function ListaInvitaciones({ invitaciones, alAnular }: { invitaciones: InvitacionVigente[]; alAnular?: (id: string) => void }) {
  const { t } = useIdioma();
  if (!invitaciones.length) return null;
  return (
    <>
      <h3 className="titulo-seccion mt-5">{t("v2.f2.invitaciones")}</h3>
      <ul className="mt-2 flex flex-col gap-3">
        {invitaciones.map((i) => (
          <li key={i.id} className="fila border-b border-[var(--borde)] pb-3 last:border-0 last:pb-0">
            <div className="min-w-0 flex-1">
              <b className="block [overflow-wrap:anywhere]">{i.email}</b>
              <small className="sub">{t(claveRol(i.rol))}</small>
            </div>
            {alAnular && (
              <button type="button" className="btn btn-borde btn-peq" onClick={() => alAnular(i.id)}>
                <X aria-hidden="true" className="i14" />
                {t("v2.f2.anular_invitacion")}
              </button>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}

function FilaSolicitud({ s, roles, alAprobar, alRechazar }: { s: SolicitudPendiente; roles: Rol[]; alAprobar: (id: string, rol: Rol) => void; alRechazar: (id: string) => void }) {
  const { t } = useIdioma();
  const [rol, setRol] = useState<Rol>(roles.includes("clipper") ? "clipper" : (roles[0] ?? "clipper"));
  return (
    <li className="fila border-b border-[var(--borde)] pb-3 last:border-0 last:pb-0">
      <div className="min-w-0 flex-1">
        <b className="block [overflow-wrap:anywhere]">{s.nombre}</b>
        <small className="sub [overflow-wrap:anywhere]">{s.email}</small>
      </div>
      <label className="sr-only" htmlFor={`f2-sol-${s.id}`}>{t("v2.f2.aprobar_como")}</label>
      <select id={`f2-sol-${s.id}`} className="!w-auto" value={rol} onChange={(e) => setRol(e.target.value as Rol)}>
        {roles.map((r) => (
          <option key={r} value={r}>{t(claveRol(r))}</option>
        ))}
      </select>
      <button type="button" className="btn btn-primario btn-peq" onClick={() => alAprobar(s.id, rol)}>
        <Check aria-hidden="true" className="i14" />
        {t("v2.f2.aprobar")}
      </button>
      <button type="button" className="btn btn-borde btn-peq" onClick={() => alRechazar(s.id)}>
        <X aria-hidden="true" className="i14" />
        {t("v2.f2.rechazar")}
      </button>
    </li>
  );
}

/** Meta por persona (diseño 2026-12-19): quién ve «Meta diaria» en Editar. El central lo vuelve a comprobar. */
export function puedeFijarMeta(rol: Rol, yo: string, p: PersonaEquipo): boolean {
  if (p.rol !== "clipper" || p.persona_id === yo) return false;
  if (rol === "admin_clippers") return p.responsable_id === yo;
  return rol === "superadmin" || rol === "admin" || rol === "director";
}

const aCasilla = (n: number | null) => (n === null ? "" : String(n));
const deCasilla = (t: string) => (t.trim() === "" ? null : Number(t));

/** «Meta diaria» de un clipper: dos casillas (vacía = la global, que sale de pista) y «Guardar meta». */
export function BloqueMeta({ persona, inicial }: { persona: string; inicial?: MetaPersona }) {
  const { t } = useIdioma();
  const [meta, setMeta] = useState<MetaPersona | null>(inicial ?? null);
  const [clips, setClips] = useState(aCasilla(inicial?.meta_clips_dia ?? null));
  const [trials, setTrials] = useState(aCasilla(inicial?.meta_trials_dia ?? null));
  const [estado, setEstado] = useState<{ ok: boolean; texto: string } | null>(null);
  const [enviando, setEnviando] = useState(false);
  useEffect(() => {
    if (inicial) return;
    void llamar<MetaPersona>(`/api/central/metas/persona?persona_id=${encodeURIComponent(persona)}`).then((r) => {
      if (r.error) return setEstado({ ok: false, texto: r.error.codigo === "error_red" ? t("app.error_red") : r.error.mensaje });
      setMeta(r.datos);
      setClips(aCasilla(r.datos.meta_clips_dia));
      setTrials(aCasilla(r.datos.meta_trials_dia));
    });
  }, [persona, inicial, t]);
  async function guardar() {
    setEnviando(true);
    setEstado(null);
    const r = await llamar("/api/central/metas/persona", { metodo: "POST", cuerpo: { persona_id: persona, meta_clips_dia: deCasilla(clips), meta_trials_dia: deCasilla(trials) } });
    setEnviando(false);
    setEstado(r.error ? { ok: false, texto: r.error.codigo === "error_red" ? t("app.error_red") : r.error.mensaje } : { ok: true, texto: t("v2.f2.meta_guardada") });
  }
  return (
    <fieldset className="mt-[18px]">
      <legend className="et">{t("v2.f2.meta_titulo")}</legend>
      <div className="fila">
        <label className="sub" htmlFor="f2-meta-clips">{t("v2.f2.meta_clips")}</label>
        <input id="f2-meta-clips" type="number" min={0} max={1000} step={1} className="!w-24" value={clips} placeholder={meta ? t("v2.f2.meta_global", { n: meta.global_clips }) : ""} onChange={(e) => setClips(e.target.value)} />
        <label className="sub" htmlFor="f2-meta-trials">{t("v2.f2.meta_trials")}</label>
        <input id="f2-meta-trials" type="number" min={0} max={1000} step={1} className="!w-24" value={trials} placeholder={meta ? t("v2.f2.meta_global", { n: meta.global_trials }) : ""} onChange={(e) => setTrials(e.target.value)} />
        <button type="button" className="btn btn-borde btn-peq" disabled={enviando || !meta} onClick={() => void guardar()}>{t("v2.f2.meta_guardar")}</button>
      </div>
      <small className="sub">{t("v2.f2.meta_ayuda")}</small>
      {estado && <p role={estado.ok ? "status" : "alert"} className={estado.ok ? "sub mt-2" : "aviso-caja mt-2"}>{estado.texto}</p>}
    </fieldset>
  );
}

function VentanaEditar({ p, rol, yo, alHecho, alCerrar }: { p: PersonaEquipo; rol: Rol; yo: string; alHecho: () => void; alCerrar: () => void }) {
  const { t } = useIdioma();
  const roles = quienPuedeInvitar(rol);
  const [nuevo, setNuevo] = useState<Rol>(p.rol);
  const [seguro, setSeguro] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function hacer(ruta: string, cuerpo: Record<string, unknown>) {
    setEnviando(true);
    setError(null);
    const r = await llamar(ruta, { metodo: "POST", cuerpo });
    setEnviando(false);
    if (r.error) return setError(r.error.codigo === "error_red" ? t("app.error_red") : r.error.mensaje);
    alHecho();
  }
  return (
    <VentanaF2 titulo={t("v2.f2.editar_titulo", { nombre: p.nombre })} icono={UserCog} alCerrar={alCerrar}>
      <label className="et" htmlFor="f2-editar-rol">{t("v2.f2.cambiar_rol")}</label>
      <select id="f2-editar-rol" value={nuevo} onChange={(e) => setNuevo(e.target.value as Rol)}>
        {roles.map((r) => (
          <option key={r} value={r}>{t(claveRol(r))}</option>
        ))}
      </select>
      {puedeFijarMeta(rol, yo, p) && <BloqueMeta persona={p.persona_id} />}
      {error && <p role="alert" className="aviso-caja mt-3">{error}</p>}
      {seguro && <p role="alert" className="aviso-caja mt-3">{t("v2.f2.quitar_seguro", { nombre: p.nombre })}</p>}
      <div className="fila mt-[18px]">
        <button type="button" className="btn btn-borde" disabled={enviando} onClick={() => (seguro ? void hacer("/api/central/equipo/quitar", { persona_id: p.persona_id, cliente_id: p.cliente_id }) : setSeguro(true))}>
          {seguro ? t("v2.f2.quitar_si") : t("v2.f2.quitar")}
        </button>
        <span className="sp" />
        <button type="button" className="btn btn-borde" onClick={alCerrar}>{t("v2.f2.cancelar")}</button>
        <button type="button" className="btn btn-primario" disabled={enviando || nuevo === p.rol} onClick={() => void hacer("/api/central/equipo/invitar", { email: p.email, rol: nuevo, cliente_id: p.cliente_id })}>
          {t("v2.f2.guardar")}
        </button>
      </div>
    </VentanaF2>
  );
}

interface DatosEquipo {
  rol: Rol;
  yo: string;
  cliente_id: string | null;
  personas: PersonaEquipo[];
}

export function PantallaEquipo() {
  const [datos, setDatos] = useState<DatosEquipo | null>(null);
  const [solicitudes, setSolicitudes] = useState<SolicitudPendiente[]>([]);
  const [invitaciones, setInvitaciones] = useState<InvitacionVigente[]>([]);
  const [clientes, setClientes] = useState<ClienteMio[]>([]);
  const [pestana, setPestana] = useState<PestanaEquipo>("personas");
  const [fallo, setFallo] = useState<Fallo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [invitando, setInvitando] = useState(false);
  const [editando, setEditando] = useState<PersonaEquipo | null>(null);
  const cargar = useCallback(async () => {
    setFallo(null);
    setError(null);
    const [e, s, c] = await Promise.all([
      llamar<DatosEquipo>("/api/central/equipo"),
      llamar<{ solicitudes: SolicitudPendiente[]; invitaciones?: InvitacionVigente[] }>("/api/central/solicitudes"),
      llamar<{ clientes: ClienteMio[] }>("/api/central/clientes"),
    ]);
    if (e.error) {
      if (e.estado === 401 || e.estado === 0) return setFallo(e.estado === 401 ? "sin_sesion" : "red");
      return setError(e.error.mensaje);
    }
    setDatos(e.datos);
    setSolicitudes(s.error ? [] : s.datos.solicitudes);
    setInvitaciones(s.error ? [] : (s.datos.invitaciones ?? []));
    setClientes(c.error ? [] : c.datos.clientes);
  }, []);
  useEffect(() => {
    void cargar();
  }, [cargar]);
  async function accion(ruta: string, cuerpo?: Record<string, unknown>) {
    const r = await llamar(ruta, { metodo: "POST", cuerpo });
    if (r.error) return setError(r.error.mensaje);
    void cargar();
  }
  if (fallo) return <AvisoFallo tipo={fallo} reintentar={() => void cargar()} />;
  if (!datos) return error ? <p role="alert" className="aviso-caja">{error}</p> : <Cargando />;
  return (
    <>
      {error && <p role="alert" className="aviso-caja">{error}</p>}
      <EquipoVista
        rol={datos.rol}
        personas={datos.personas}
        solicitudes={solicitudes}
        yo={datos.yo}
        pestana={pestana}
        alPestana={setPestana}
        alInvitar={() => setInvitando(true)}
        alEditar={setEditando}
        alAprobar={(id, rol) => void accion(`/api/central/solicitudes/${encodeURIComponent(id)}/aprobar`, { rol, cliente_id: datos.cliente_id })}
        alRechazar={(id) => void accion(`/api/central/solicitudes/${encodeURIComponent(id)}/rechazar`)}
        invitaciones={invitaciones}
        alAnular={(id) => void accion(`/api/central/solicitudes/${encodeURIComponent(id)}/anular`)}
      />
      {invitando && <VentanaInvitar rol={datos.rol} clientes={clientes} activo={datos.cliente_id} alHecho={() => void cargar()} alCerrar={() => setInvitando(false)} />}
      {editando && (
        <VentanaEditar
          p={editando}
          rol={datos.rol}
          yo={datos.yo}
          alCerrar={() => setEditando(null)}
          alHecho={() => {
            setEditando(null);
            void cargar();
          }}
        />
      )}
    </>
  );
}
