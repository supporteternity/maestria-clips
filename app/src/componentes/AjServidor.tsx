"use client";
// Ajustes → Servidor central (F1b, V2-FR-090–095). Asistente: token limitado → comprobar → vista previa → preparar →
// primera cuenta; luego «Actualizar mi Supabase» si la app trae un esquema más nuevo. Solo lo ve el superadmin: en modo central
// ni se pregunta si el rol de la sesión no tiene puede(rol, "ajustes_globales") (C3: sin 403 en la consola); la API lo sigue
// negando con 403 (guardia.ts) y, si aun así llega, la sección no se pinta.
// El token nunca vuelve del servidor: aquí solo se escribe y se manda una vez.
import { useCallback, useEffect, useState } from "react";
import { ArrowUpFromLine, Database, ExternalLink, KeyRound, RefreshCw, Server, ShieldCheck, Trash2, UserPlus } from "lucide-react";
import { llamar } from "@/lib/llamar";
import { CampoContrasena } from "./CampoContrasena";
import { AvisoFallo, falloAvisable, type Fallo } from "./Estados";
import { puede } from "@/lib/permisos";
import { ROLES, type Rol } from "@/lib/central/tipos";
import type { ClaveTexto } from "@/i18n/textos";
import { useIdioma } from "./Idioma";
import { Esqueleto } from "./Logs";
import { BloqueUnirmeAjustes } from "./Unirme";

export interface EstadoServidor {
  modo: "local" | "central";
  origen: "entorno" | "ajustes" | null;
  ref: string | null;
  url: string | null;
  anon_guardada: boolean;
  token_guardado: boolean;
  activo: boolean;
  primera_cuenta_pendiente: boolean;
  /** V2-FR-095: versión del esquema del central frente a la del paquete (null o ausente: no se sabe). */
  esquema?: { actual: string | null; app: string | null; viejo: boolean } | null;
}

interface Previa {
  version_actual: string | null;
  version_app: string | null;
  migraciones_pendientes: string[];
  funciones_edge: string[];
  tablas: string[];
  politicas: string[];
  funciones_sql: string[];
  cron: string[];
  secretos: string[];
  lectura_horaria: { destino: string; secreto: string; pendiente: boolean; sin_comprobar: string[] } | null;
  al_dia: boolean;
}

export type PasoServidor = "entorno" | "token" | "preparar" | "primera_cuenta" | "actualizar" | "actualizar_sin_token" | "listo" | "listo_sin_token";

/** Qué enseña la sección según el estado guardado y (si se leyó) la vista previa. */
export function pasoServidor(e: EstadoServidor, previa: { al_dia: boolean } | null): PasoServidor {
  if (e.origen === "entorno") return "entorno";
  if (e.primera_cuenta_pendiente) return "primera_cuenta";
  if (e.activo) {
    if (!e.token_guardado) return e.esquema?.viejo ? "actualizar_sin_token" : "listo_sin_token";
    return previa && !previa.al_dia ? "actualizar" : "listo";
  }
  return e.token_guardado ? "preparar" : "token";
}

const ET = "text-[12px] font-semibold text-[var(--texto-2)]";
const PERMISOS: ClaveTexto[] = ["v2.f1b.permiso_database", "v2.f1b.permiso_migrations", "v2.f1b.permiso_edge_functions", "v2.f1b.permiso_secrets", "v2.f1b.permiso_api_keys"];

function Lista({ titulo, cosas }: { titulo: ClaveTexto; cosas: string[] }) {
  const { t } = useIdioma();
  return (
    <div className="flex flex-col gap-1">
      <span className={ET}>{t(titulo)} · {cosas.length}</span>
      <span className="sub [overflow-wrap:anywhere]">{cosas.length ? cosas.join(", ") : t("v2.f1b.previa_nada")}</span>
    </div>
  );
}

/**
 * Primera lectura de la sección (C3). En modo central mira antes el rol de la sesión (GET /api/sesion, como la cabecera) y,
 * sin permiso, no pide GET /api/central/servidor: así un admin no deja un 403 en la consola en cada carga. En modo local
 * (o si /api/sesion falla) pregunta como siempre: la guardia decide.
 */
export async function leerEstadoServidor(): Promise<{ oculto: true } | { estado: EstadoServidor } | { fallo: { codigo: string; mensaje: string } }> {
  const s = await llamar<{ modo?: unknown; rol?: unknown }>("/api/sesion");
  if (!s.error && s.datos.modo === "central") {
    const rol = ROLES.includes(s.datos.rol as Rol) ? (s.datos.rol as Rol) : null;
    if (!puede(rol, "ajustes_globales")) return { oculto: true };
  }
  const r = await llamar<EstadoServidor>("/api/central/servidor");
  if (r.error) {
    // 403 (no es superadmin) o 401: la sección no es para esta persona.
    if (r.estado === 403 || r.estado === 401) return { oculto: true };
    return { fallo: r.error };
  }
  return { estado: r.datos };
}

interface PreviaV1 {
  de_v1: boolean;
  marca: { id: string; nombre: string } | null;
  cuentas: number;
  publicaciones: number;
  metricas: number;
  sin_cuenta: number;
}

/**
 * V2-FR-005: «Pasar mis datos de la v1» (solo modo central y superadmin: la API lo vuelve a comprobar). Vista previa
 * con GET /api/central/migrar y, solo tras marcar la confirmación, POST. Sin datos de la v1 en este equipo, no sale.
 */
export function PasarV1() {
  const { t } = useIdioma();
  const [previa, setPrevia] = useState<PreviaV1 | null>(null);
  const [confirmado, setConfirmado] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [fallo, setFallo] = useState<string | null>(null);
  const [hecho, setHecho] = useState<string | null>(null);
  // Sin central (404) o sin permiso (403) no sale; otro fallo se dice con Reintentar (antes se callaba).
  const [falloPrevia, setFalloPrevia] = useState<Fallo | null>(null);
  const [vuelta, setVuelta] = useState(0);
  useEffect(() => {
    let vivo = true;
    setFalloPrevia(null);
    void llamar<PreviaV1>("/api/central/migrar").then((r) => {
      if (!vivo) return;
      if (r.error) return setFalloPrevia(falloAvisable(r.estado));
      setPrevia(r.datos);
    });
    return () => {
      vivo = false;
    };
  }, [vuelta]);
  if (falloPrevia) return <AvisoFallo tipo={falloPrevia} reintentar={() => setVuelta((n) => n + 1)} />;
  if (!previa?.de_v1 || !previa.marca) return null;
  const cifras = { marca: previa.marca.nombre, c: previa.cuentas, p: previa.publicaciones, m: previa.metricas };
  async function pasar() {
    setFallo(null);
    setOcupado(true);
    const r = await llamar<{ cuentas: number; publicaciones: number; metricas: number }>("/api/central/migrar", { metodo: "POST", cuerpo: { marca_id: previa?.marca?.id } });
    setOcupado(false);
    setConfirmado(false);
    if (r.error) return setFallo(r.error.codigo === "error_red" && !r.error.mensaje ? t("app.error_red") : r.error.mensaje);
    setHecho(t("v2.f1b.v1_hecho", { c: r.datos.cuentas, p: r.datos.publicaciones, m: r.datos.metricas }));
  }
  return (
    <div className="flex flex-col gap-3 border-t border-[var(--borde)] pt-3" data-pasar-v1>
      <span className="titulo-seccion flex items-center gap-2"><ArrowUpFromLine className="i14" />{t("v2.f1b.v1_titulo")}</span>
      <span className="sub">{t("v2.f1b.v1_previa", cifras)}</span>
      {previa.sin_cuenta > 0 && <span className="sub">{t("v2.f1b.v1_sin_cuenta", { n: previa.sin_cuenta })}</span>}
      <span className="sub">{t("v2.f1b.v1_nota")}</span>
      <label className="flex items-start gap-2">
        <input type="checkbox" checked={confirmado} onChange={(e) => setConfirmado(e.target.checked)} />
        <span>{t("v2.f1b.v1_confirmar")}</span>
      </label>
      <div className="fila">
        <span className="sp" />
        <button className="btn btn-primario" onClick={() => void pasar()} disabled={!confirmado || ocupado}>
          <ArrowUpFromLine />{ocupado ? t("v2.f1b.v1_pasando") : t("v2.f1b.v1_boton")}
        </button>
      </div>
      {fallo && <p role="alert" className="aviso-caja [overflow-wrap:anywhere]">{fallo}</p>}
      {hecho && <p role="status" className="aviso-caja info">{hecho}</p>}
    </div>
  );
}

export function AjServidor() {
  const { t } = useIdioma();
  const [estado, setEstado] = useState<EstadoServidor | null>(null);
  const [oculto, setOculto] = useState(false);
  const [previa, setPrevia] = useState<Previa | null>(null);
  const [token, setToken] = useState("");
  const [ref, setRef] = useState("");
  const [confirmado, setConfirmado] = useState(false);
  const [cuenta, setCuenta] = useState({ email: "", nombre: "", contrasena: "" });
  const [ocupado, setOcupado] = useState<null | "token" | "previa" | "preparar" | "cuenta">(null);
  const [fallo, setFallo] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  const mensaje = useCallback((e: { codigo: string; mensaje: string }) => (e.codigo === "error_red" && !e.mensaje ? t("app.error_red") : e.mensaje), [t]);

  const leerPrevia = useCallback(async () => {
    setOcupado("previa");
    const r = await llamar<Previa>("/api/central/servidor/vista-previa");
    setOcupado(null);
    if (r.error) return setFallo(mensaje(r.error));
    setPrevia(r.datos);
  }, [mensaje]);

  const cargar = useCallback(async () => {
    const r = await leerEstadoServidor();
    if ("oculto" in r) return setOculto(true);
    if ("fallo" in r) return setFallo(mensaje(r.fallo));
    setEstado(r.estado);
    if (r.estado.ref) setRef(r.estado.ref);
    // Ya en uso y con token: se mira solo si hay que actualizar (V2-FR-095).
    if (r.estado.activo && r.estado.token_guardado && r.estado.origen !== "entorno") void leerPrevia();
  }, [leerPrevia, mensaje]);

  useEffect(() => {
    // Primera lectura al montar (como useCarga): el estado llega por la red.
    void cargar();
  }, [cargar]);

  if (oculto) return null;

  async function guardarToken(e: React.FormEvent) {
    e.preventDefault();
    setFallo(null);
    setAviso(null);
    setOcupado("token");
    const r = await llamar<EstadoServidor & { sobran: string[]; escritura_sin_comprobar?: string[] }>("/api/central/servidor", { metodo: "PUT", cuerpo: { token, ref } });
    setOcupado(null);
    setToken(""); // el token no se queda en la pantalla
    if (r.error) return setFallo(mensaje(r.error));
    setEstado(r.datos);
    const sobran = r.datos.sobran.map((s) => t(`v2.f1b.sobra_${s}` as ClaveTexto)).join(", ");
    // V2-FR-091: la lectura sí se comprobó; la escritura no se puede probar sin cambiar el proyecto.
    const escritura = (r.datos.escritura_sin_comprobar ?? []).map((p) => t(`v2.f1b.permiso_${p}` as ClaveTexto)).join(", ");
    setAviso(
      [
        t("v2.f1b.token_guardado", { ref: r.datos.ref ?? "" }),
        sobran ? t("v2.f1b.sobra", { que: sobran }) : "",
        escritura ? t("v2.f1b.escritura_al_preparar", { que: escritura }) : "",
      ]
        .filter(Boolean)
        .join(" "),
    );
    setPrevia(null);
    // Ya en uso (se pegó el token para actualizar, V2-FR-095): se mira enseguida qué falta.
    if (r.datos.activo && r.datos.origen !== "entorno") void leerPrevia();
  }

  async function borrarToken() {
    setFallo(null);
    const r = await llamar<EstadoServidor>("/api/central/servidor", { metodo: "DELETE" });
    if (r.error) return setFallo(mensaje(r.error));
    setEstado(r.datos);
    setPrevia(null);
    setAviso(t("v2.f1b.token_borrado"));
  }

  async function prepararlo() {
    setFallo(null);
    setAviso(null);
    setOcupado("preparar");
    const r = await llamar<{ migraciones: string[]; funciones: string[]; lectura_horaria?: string }>("/api/central/servidor/preparar", { metodo: "POST", cuerpo: { confirmar: true } });
    setOcupado(null);
    setConfirmado(false);
    if (r.error) return setFallo(mensaje(r.error));
    setAviso(
      r.datos.lectura_horaria === "fijada"
        ? `${t("v2.f1b.preparado", { m: r.datos.migraciones.length, f: r.datos.funciones.length })} ${t("v2.f1b.metricas_fijada")}`
        : t("v2.f1b.preparado", { m: r.datos.migraciones.length, f: r.datos.funciones.length }),
    );
    setPrevia(null);
    await cargar();
  }

  async function crearCuenta(e: React.FormEvent) {
    e.preventDefault();
    setFallo(null);
    setOcupado("cuenta");
    const r = await llamar<{ activo: boolean; simulado: boolean }>("/api/central/servidor/primera-cuenta", { metodo: "POST", cuerpo: cuenta });
    setOcupado(null);
    setCuenta((c) => ({ ...c, contrasena: "" }));
    if (r.error) return setFallo(mensaje(r.error));
    setAviso(r.datos.activo ? t("v2.f1b.cuenta_creada") : t("v2.f1b.cuenta_simulada"));
    if (r.datos.activo) setEstado((s) => (s ? { ...s, activo: true, primera_cuenta_pendiente: false } : s));
  }

  const paso = estado ? pasoServidor(estado, previa) : null;

  return (
    <div className="vidrio tarjeta" data-aj-servidor>
      <h2 className="flex items-center gap-2 text-base font-bold"><Server />{t("v2.f1b.titulo")}</h2>
      <p className="sub mt-1">{t("v2.f1b.sub")}</p>
      {!estado ? (
        fallo ? <p role="alert" className="aviso-caja mt-3 [overflow-wrap:anywhere]">{fallo}</p> : <div className="mt-3"><Esqueleto filas={3} /></div>
      ) : (
        <div className="mt-3 flex flex-col gap-4">
          <p className="[overflow-wrap:anywhere]" data-estado-servidor>
            {estado.origen === "entorno"
              ? t("v2.f1b.estado_entorno", { url: estado.url ?? "" })
              : estado.activo
                ? t("v2.f1b.estado_ajustes", { url: estado.url ?? "" })
                : t("v2.f1b.estado_local")}
          </p>

          {paso === "actualizar_sin_token" && estado.esquema && (
            <div className="flex flex-col gap-1.5" data-actualizar-sin-token>
              <p role="status" className="aviso-caja">{t("v2.f1b.actualizar_aviso")}</p>
              <span className="sub">{t("v2.f1b.version", { actual: estado.esquema.actual ?? t("v2.f1b.version_ninguna"), app: estado.esquema.app ?? t("v2.f1b.version_ninguna") })}</span>
              <span className="sub">{t("v2.f1b.actualizar_pide_token")}</span>
            </div>
          )}

          {(paso === "token" || paso === "listo_sin_token" || paso === "actualizar_sin_token") && (
            <>
              <div className="flex flex-col gap-1.5">
                <span className="titulo-seccion flex items-center gap-2"><ShieldCheck className="i14" />{t("v2.f1b.paso1")}</span>
                <span className="sub">{t("v2.f1b.paso1_ayuda")}</span>
                <ul className="sub list-disc pl-5">
                  {PERMISOS.map((p) => <li key={p}>{t(p)}</li>)}
                </ul>
                <a className="btn btn-borde self-start" href="https://supabase.com/dashboard/account/tokens" target="_blank" rel="noreferrer noopener">
                  <ExternalLink />{t("v2.f1b.paso1_enlace")}
                </a>
              </div>
              <form className="flex flex-col gap-3" onSubmit={(e) => void guardarToken(e)}>
                <span className="titulo-seccion flex items-center gap-2"><KeyRound className="i14" />{t("v2.f1b.paso2")}</span>
                <div className="rejilla g2 !gap-3">
                  <label className="flex flex-col gap-1.5">
                    <span className={ET}>{t("v2.f1b.token")}</span>
                    <CampoContrasena value={token} onChange={(e) => setToken(e.target.value)} autoComplete="off" spellCheck={false} aria-describedby="ayuda-token-sb" />
                    <span id="ayuda-token-sb" className="sub">{t("v2.f1b.token_ayuda")}</span>
                  </label>
                  <label className="flex flex-col gap-1.5">
                    <span className={ET}>{t("v2.f1b.ref")}</span>
                    <input value={ref} onChange={(e) => setRef(e.target.value)} autoComplete="off" spellCheck={false} maxLength={20} aria-describedby="ayuda-ref-sb" />
                    <span id="ayuda-ref-sb" className="sub">{t("v2.f1b.ref_ayuda")}</span>
                  </label>
                </div>
                <div className="fila">
                  <span className="sp" />
                  <button type="submit" className="btn btn-primario" disabled={ocupado !== null || !token.trim() || !ref.trim()}>
                    <ShieldCheck />{ocupado === "token" ? t("v2.f1b.comprobando") : t("v2.f1b.comprobar")}
                  </button>
                </div>
              </form>
            </>
          )}

          {(paso === "preparar" || paso === "actualizar") && (
            <div className="flex flex-col gap-3">
              <span className="titulo-seccion flex items-center gap-2"><Database className="i14" />{t("v2.f1b.paso3")}</span>
              {paso === "actualizar" && <p role="status" className="aviso-caja">{t("v2.f1b.actualizar_aviso")}</p>}
              {!previa ? (
                <button className="btn btn-borde self-start" onClick={() => void leerPrevia()} disabled={ocupado !== null}>
                  {ocupado === "previa" ? t("v2.f1b.cargando_previa") : t("v2.f1b.ver_previa")}
                </button>
              ) : (
                <div className="flex flex-col gap-3" data-previa>
                  <span className="sub">{t("v2.f1b.version", { actual: previa.version_actual ?? t("v2.f1b.version_ninguna"), app: previa.version_app ?? t("v2.f1b.version_ninguna") })}</span>
                  <span className={ET}>{t("v2.f1b.previa_migraciones", { n: previa.migraciones_pendientes.length })}</span>
                  <div className="rejilla g2 !gap-3">
                    <Lista titulo="v2.f1b.previa_tablas" cosas={previa.tablas} />
                    <Lista titulo="v2.f1b.previa_politicas" cosas={previa.politicas} />
                    <Lista titulo="v2.f1b.previa_funciones" cosas={previa.funciones_sql} />
                    <Lista titulo="v2.f1b.previa_cron" cosas={previa.cron} />
                    <Lista titulo="v2.f1b.previa_edge" cosas={previa.funciones_edge} />
                    <Lista titulo="v2.f1b.previa_secretos" cosas={previa.secretos} />
                  </div>
                  {previa.lectura_horaria && (
                    <div className="flex flex-col gap-1" data-previa-metricas>
                      <span className={ET}>{t("v2.f1b.metricas_titulo")}</span>
                      <span className="sub [overflow-wrap:anywhere]">
                        {previa.lectura_horaria.pendiente
                          ? t("v2.f1b.metricas_pendiente", { secreto: previa.lectura_horaria.secreto, destino: previa.lectura_horaria.destino })
                          : t("v2.f1b.metricas_lista")}
                      </span>
                      {previa.lectura_horaria.pendiente && previa.lectura_horaria.sin_comprobar.length > 0 && (
                        <span className="sub">
                          {t("v2.f1b.metricas_sin_comprobar")}{" "}
                          {previa.lectura_horaria.sin_comprobar.map((c) => t(`v2.f1b.metricas_sc_${c}` as ClaveTexto)).join(" ")}
                        </span>
                      )}
                    </div>
                  )}
                  {previa.al_dia ? (
                    <p role="status" className="aviso-caja info">{t("v2.f1b.al_dia")}</p>
                  ) : (
                    <>
                      <label className="flex items-start gap-2">
                        <input type="checkbox" checked={confirmado} onChange={(e) => setConfirmado(e.target.checked)} />
                        <span>{t("v2.f1b.confirmar")}</span>
                      </label>
                      <div className="fila">
                        <span className="sp" />
                        <button className="btn btn-primario" onClick={() => void prepararlo()} disabled={!confirmado || ocupado !== null}>
                          <RefreshCw />
                          {ocupado === "preparar" ? t("v2.f1b.preparando") : paso === "actualizar" ? t("v2.f1b.actualizar") : t("v2.f1b.preparar")}
                        </button>
                      </div>
                    </>
                  )}
                </div>
              )}
            </div>
          )}

          {paso === "primera_cuenta" && (
            <form className="flex flex-col gap-3" onSubmit={(e) => void crearCuenta(e)}>
              <span className="titulo-seccion flex items-center gap-2"><UserPlus className="i14" />{t("v2.f1b.paso4")}</span>
              <span className="sub">{t("v2.f1b.paso4_ayuda")}</span>
              <div className="rejilla g2 !gap-3">
                <label className="flex flex-col gap-1.5">
                  <span className={ET}>{t("v2.f1b.email")}</span>
                  <input type="email" value={cuenta.email} onChange={(e) => setCuenta({ ...cuenta, email: e.target.value })} autoComplete="email" />
                </label>
                <label className="flex flex-col gap-1.5">
                  <span className={ET}>{t("v2.f1b.nombre")}</span>
                  <input value={cuenta.nombre} onChange={(e) => setCuenta({ ...cuenta, nombre: e.target.value })} autoComplete="name" />
                </label>
                <label className="flex flex-col gap-1.5">
                  <span className={ET}>{t("v2.f1b.contrasena")}</span>
                  <CampoContrasena value={cuenta.contrasena} onChange={(e) => setCuenta({ ...cuenta, contrasena: e.target.value })} autoComplete="new-password" minLength={10} />
                </label>
              </div>
              <div className="fila">
                <span className="sp" />
                <button type="submit" className="btn btn-primario" disabled={ocupado !== null}>
                  <UserPlus />{ocupado === "cuenta" ? t("v2.f1b.creando_cuenta") : t("v2.f1b.crear_cuenta")}
                </button>
              </div>
            </form>
          )}

          {paso === "listo" && <p role="status" className="aviso-caja info">{t("v2.f1b.al_dia")}</p>}

          {estado.token_guardado && estado.origen !== "entorno" && (
            <div className="fila">
              <span className="sub">{t("v2.f1b.token_guardado", { ref: estado.ref ?? "" })}</span>
              <span className="sp" />
              <button className="btn btn-borde" onClick={() => void borrarToken()} disabled={ocupado !== null}><Trash2 />{t("v2.f1b.borrar_token")}</button>
            </div>
          )}

          {fallo && <p role="alert" className="aviso-caja [overflow-wrap:anywhere]">{fallo}</p>}
          {aviso && <p role="status" className="aviso-caja info [overflow-wrap:anywhere]">{aviso}</p>}
          {estado.modo === "central" && <PasarV1 />}
          {/* R3 (V2-FR-094): en modo local sin servidor, unirse al de otro equipo con el enlace de invitación. */}
          {paso === "token" && estado.modo === "local" && <BloqueUnirmeAjustes />}
          {aviso === t("v2.f1b.cuenta_creada") && (
            <a className="btn btn-primario self-start" href="/bienvenida">{t("v2.f1b.ir_entrar")}</a>
          )}
        </div>
      )}
    </div>
  );
}
