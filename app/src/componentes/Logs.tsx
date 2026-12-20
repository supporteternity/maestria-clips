"use client";
// Pantalla Logs (FR-037, FR-038): actividad y errores con contador y «marcar arreglado».
// Modo central (T2, V2-FR-080): lo que dice el central, con Rol y Cliente, búsqueda y filtro por acción (V.logs de la maqueta v2).
// C6: Errores en modo central, con Quién, Rol y Cliente como Logs (V.errores de la maqueta v2).
import { acortarIds } from "@/lib/pantallas-b";
import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { CheckCheck, ClipboardCopy, Download, RotateCw, ScrollText, TriangleAlert } from "lucide-react";
import { useSearchParams } from "next/navigation";
import type { Actividad, ErrorRegistrado, Quien } from "@/contratos/tipos";
import type { ActividadCentralVista, ErrorCentralVista } from "@/lib/central/logs-central";
import type { ClaveTexto } from "@/i18n/textos";
import { llamar } from "@/lib/llamar";
import { textoActividad } from "@/lib/actividad-textos";
import { useCargaConPermiso } from "./useCarga";
import { useIdioma } from "./Idioma";
import { textoErrorRegistrado } from "@/lib/errores-ui";
import { EVENTO_ERRORES } from "./Cabecera";

type Pestana = "actividad" | "errores";
type TipoFallo = "sin_sesion" | "sin_permiso" | "red";
type Estado<T> = { cargando: true } | { cargando: false; error: TipoFallo; datos?: undefined } | { cargando: false; datos: T; error?: undefined };

/** Las acciones del filtro (las mismas que acepta GET /api/actividad?accion=; ACCIONES_LOGS de lib/central/logs-central). */
const ACCIONES = ["publicar", "editar", "aprobar", "cuentas", "claves", "login"] as const;

/** GET /api/actividad con la búsqueda y la acción (modo central; en local la ruta no las mira). */
export function rutaActividad(buscar: string, accion: string): string {
  const q = new URLSearchParams({ limite: "200" });
  if (buscar.trim()) q.set("buscar", buscar.trim());
  if (accion) q.set("accion", accion);
  return `/api/actividad?${q.toString()}`;
}

function fecha(iso: string, idioma: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString(idioma === "en" ? "en-GB" : "es-ES", { dateStyle: "short", timeStyle: "medium" });
}

/**
 * F5 · carga con la pieza `esqueleto` de la maqueta: barras que brillan y, para lectores de pantalla, el mismo «Cargando…».
 * La usan las pantallas de la zona F5 (Cuentas, Publicar, Métricas, Mi marca, Ajustes, Sistema y Logs).
 */
export function Esqueleto({ filas = 3, alto = "h-10" }: { filas?: number; alto?: string }) {
  const { t } = useIdioma();
  return (
    <div role="status" className="flex flex-col gap-2">
      <span className="sr-only">{t("app.cargando")}</span>
      {Array.from({ length: filas }, (_, i) => (
        <div key={i} aria-hidden="true" className={`esqueleto ${alto} !rounded-xl`} />
      ))}
    </div>
  );
}

function Fallo({ tipo, reintentar }: { tipo: TipoFallo; reintentar: () => void }) {
  const { t } = useIdioma();
  if (tipo === "sin_permiso") return <p role="alert" className="aviso-caja">{t("logs.sin_permiso")}</p>;
  return (
    <div role="alert" className="aviso-caja flex flex-wrap items-center gap-3">
      <span className="flex-1">{tipo === "sin_sesion" ? t("app.sin_sesion") : t("app.error_red")}</span>
      {tipo === "sin_sesion" ? (
        <Link href="/bienvenida" className="btn btn-borde">{t("app.ir_entrar")}</Link>
      ) : (
        <button className="btn btn-borde" onClick={reintentar}><RotateCw />{t("app.reintentar")}</button>
      )}
    </div>
  );
}

const falloDe = (estado: number): TipoFallo => (estado === 401 ? "sin_sesion" : estado === 403 ? "sin_permiso" : "red");

function TablaActividad() {
  const { t } = useIdioma();
  const [estado, setEstado] = useState<Estado<{ actividad: Actividad[]; central: boolean }>>({ cargando: true });
  const [buscar, setBuscar] = useState("");
  const [accion, setAccion] = useState("");
  const [central, setCentral] = useState(false);
  const turno = useRef(0);
  const cargar = useCallback(async (ruta: string) => {
    const mio = ++turno.current;
    setEstado({ cargando: true });
    const r = await llamar<{ actividad: Actividad[]; central?: boolean }>(ruta);
    if (mio !== turno.current) return; // una búsqueda vieja que llega tarde no pisa a la nueva
    if (r.error) return setEstado({ cargando: false, error: falloDe(r.estado) });
    setCentral(!!r.datos.central);
    setEstado({ cargando: false, datos: { actividad: r.datos.actividad, central: !!r.datos.central } });
  }, []);
  const ruta = rutaActividad(buscar, accion);
  useEffect(() => {
    // La búsqueda espera a que se deje de escribir; la primera carga, no.
    const espera = setTimeout(() => void cargar(ruta), turno.current === 0 ? 0 : 300);
    return () => clearTimeout(espera);
  }, [cargar, ruta]);

  let cuerpo: React.ReactNode;
  if (estado.cargando) cuerpo = <Esqueleto filas={5} />;
  else if (estado.error) cuerpo = <Fallo tipo={estado.error} reintentar={() => void cargar(ruta)} />;
  else if (estado.datos.actividad.length === 0) cuerpo = <p className="vacio">{buscar.trim() || accion ? t("logs.sin_resultados") : t("logs.vacio_actividad")}</p>;
  else cuerpo = <ListaActividad datos={estado.datos.actividad} central={estado.datos.central} />;
  return (
    <>
      {central && (
        <div className="fila mb-3">
          <input value={buscar} onChange={(e) => setBuscar(e.target.value)} placeholder={t("logs.buscar")} aria-label={t("logs.buscar_etiqueta")} className="max-w-[380px]" maxLength={100} />
          <select value={accion} onChange={(e) => setAccion(e.target.value)} aria-label={t("logs.accion")} className="!w-auto">
            <option value="">{t("logs.accion_todas")}</option>
            {ACCIONES.map((a) => (
              <option key={a} value={a}>{t(`logs.accion.${a}` as ClaveTexto)}</option>
            ))}
          </select>
        </div>
      )}
      {cuerpo}
    </>
  );
}

/** Color del chip de resultado: «ok» y «ok: …» (p. ej. «ok: 3 lecturas, …») son correctos; cualquier otro texto, fallo. */
function claseResultado(resultado: string | null): string {
  if (!resultado) return "gris";
  return resultado === "ok" || resultado.startsWith("ok:") ? "ok" : "mal";
}

/** Lo que Logs y Errores del central comparten para decir quién fue (C6: Errores lo enseña igual que Logs). */
type AutorCentral = { persona_nombre?: string | null; clave_nombre?: string | null; rol?: string | null };

/** Quién en modo central: la persona y, si actuó con una clave de CLI/MCP, su nombre (como la maqueta). */
function quienCentral(a: object, t: (k: ClaveTexto, v?: Record<string, string | number>) => string): string | null {
  const c = a as AutorCentral;
  const partes = [c.persona_nombre ?? null, c.clave_nombre ? t("logs.clave", { nombre: c.clave_nombre }) : null].filter(Boolean);
  return partes.length ? partes.join(" · ") : null;
}

/** El rol con el que actuó, en el idioma de la interfaz («—» si no se sabe, p. ej. el sistema). */
function rolDe(a: object, t: (k: ClaveTexto) => string): string {
  const rol = (a as AutorCentral).rol;
  return rol ? t(`v2.f2.rol.${rol}` as ClaveTexto) : "—";
}

/**
 * La lista de actividad ya cargada. «Qué» sale en el idioma de la interfaz; un tipo sin texto se enseña tal cual (A5).
 * `central`: las filas vienen del central y llevan persona, rol y cliente (columnas Rol y Cliente).
 */
export function ListaActividad({ datos, central = false }: { datos: Actividad[]; central?: boolean }) {
  const { t, idioma } = useIdioma();
  const cliente = (a: Actividad) => (a as Partial<ActividadCentralVista>).cliente_nombre ?? "—";
  return (
    <>
      {/* Móvil (375 px): tarjetas apiladas en lugar de tabla. */}
      <ul className="flex flex-col gap-2 sm:hidden">
        {datos.map((a) => (
          <li key={a.id} className="border-b border-[var(--borde)] py-3 last:border-b-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className={`chip ${a.quien === "persona" ? "gris" : ""}`}>{t(`quien.${a.quien as Quien}`)}</span>
              {central && <span className="chip gris">{rolDe(a, t)}</span>}
              <span className={`chip ${claseResultado(a.resultado)} !whitespace-normal [overflow-wrap:anywhere]`}>{a.resultado ?? "—"}</span>
              <span className="sub ml-auto">{fecha(a.creado_en, idioma)}</span>
            </div>
            {central && <p className="mt-1 [overflow-wrap:anywhere]"><b>{quienCentral(a, t) ?? "—"}</b> · <span className="sub">{cliente(a)}</span></p>}
            <p className="mt-1 font-medium [overflow-wrap:anywhere]" title={a.tipo}>{textoActividad(a.tipo, idioma)}</p>
            {a.donde && <p className="sub [overflow-wrap:anywhere]">{acortarIds(a.donde)}</p>}
          </li>
        ))}
      </ul>
      <div className="hidden overflow-x-auto sm:block">
      <table>
        <thead>
          <tr>
            <th scope="col">{t("logs.cuando")}</th>
            <th scope="col">{t("logs.quien")}</th>
            {central && <th scope="col">{t("logs.rol")}</th>}
            {central && <th scope="col">{t("logs.cliente")}</th>}
            <th scope="col">{t("logs.que")}</th>
            <th scope="col">{t("logs.donde")}</th>
            <th scope="col">{t("logs.resultado")}</th>
          </tr>
        </thead>
        <tbody>
          {datos.map((a) => (
            <tr key={a.id}>
              <td className="sub">{fecha(a.creado_en, idioma)}</td>
              <td>
                {central && quienCentral(a, t) && <b className="mr-2 [overflow-wrap:anywhere]">{quienCentral(a, t)}</b>}
                <span className={`chip ${a.quien === "persona" ? "gris" : ""}`}>{t(`quien.${a.quien as Quien}`)}</span>
              </td>
              {central && <td><span className="chip gris">{rolDe(a, t)}</span></td>}
              {central && <td className="[overflow-wrap:anywhere]">{cliente(a)}</td>}
              <td className="min-w-[7rem] [overflow-wrap:anywhere]" title={a.tipo}>{textoActividad(a.tipo, idioma)}</td>
              <td className="sub [overflow-wrap:anywhere]" title={a.donde ?? undefined}>{a.donde ? acortarIds(a.donde) : "—"}</td>
              <td className="min-w-[8rem]">
                {/* Un resultado largo («ok: 0 lecturas, …») se parte: sin esto la tabla medía 720 px en cajas de 574–702 px. */}
                <span className={`chip ${claseResultado(a.resultado)} !whitespace-normal !rounded-lg [overflow-wrap:anywhere]`}>{a.resultado ?? "—"}</span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
    </>
  );
}

function TablaErrores() {
  const { t, idioma } = useIdioma();
  const [soloPendientes, setSoloPendientes] = useState(false);
  // useCarga (A3): al marcar y desmarcar deprisa, la respuesta de la lista anterior ya no pisa a la de la nueva.
  // Con permiso (R4): en modo central, el 403 de quien no tiene «ver_logs» enseña el aviso de permiso, no el de red.
  const { carga, recargar: cargar } = useCargaConPermiso<{ errores: ErrorRegistrado[]; central?: boolean }>(`/api/errores?estado=${soloPendientes ? "pendientes" : "todos"}`);
  const estado: Estado<ErrorRegistrado[]> = carga.cargando ? carga : carga.fallo ? { cargando: false, error: carga.fallo } : { cargando: false, datos: carga.datos.errores };
  const [marcando, setMarcando] = useState<string | null>(null);
  const [fallo, setFallo] = useState<string | null>(null);

  async function marcar(id: string) {
    setMarcando(id);
    setFallo(null);
    const r = await llamar<ErrorRegistrado>(`/api/errores/${id}/arreglado`, { metodo: "POST" });
    setMarcando(null);
    if (r.error) return setFallo(r.error.codigo === "error_red" ? t("app.error_red") : r.error.mensaje);
    void cargar();
    window.dispatchEvent(new Event(EVENTO_ERRORES)); // H21: el contador de la barra lateral baja
  }

  // Mejoras 19-dic: el reporte lo arma el servidor ya saneado; aquí solo se copia. «Copiado» solo si se copió.
  const [reporte, setReporte] = useState<"copiando" | "copiado" | "fallo" | null>(null);
  async function copiarReporte() {
    setReporte("copiando");
    const r = await llamar<{ texto: string }>("/api/errores?formato=reporte");
    try {
      if (r.error || !navigator.clipboard) throw new Error("sin reporte o sin portapapeles");
      await navigator.clipboard.writeText(r.datos.texto);
      setReporte("copiado");
    } catch {
      setReporte("fallo");
    }
  }

  return (
    <div>
      <div className="fila mb-3">
        <label className="interruptor">
          <input type="checkbox" checked={soloPendientes} onChange={(e) => setSoloPendientes(e.target.checked)} />
          <i aria-hidden="true" />
          <span>{t("logs.solo_pendientes")}</span>
        </label>
        <span className="sp" />
        <a className="btn btn-borde btn-peq" href={`/api/errores?estado=${soloPendientes ? "pendientes" : "todos"}&formato=csv`} download>
          <Download className="i14" aria-hidden="true" />
          {t("logs.descargar_csv")}
        </a>
        <button type="button" className="btn btn-borde btn-peq" disabled={reporte === "copiando"} onClick={() => void copiarReporte()}>
          <ClipboardCopy className="i14" aria-hidden="true" />
          {t("logs.copiar_reporte")}
        </button>
      </div>
      {reporte === "copiado" && <p role="status" className="sub mb-3">{t("logs.reporte_copiado")}</p>}
      {reporte === "fallo" && <p role="alert" className="aviso-caja mb-3">{t("logs.reporte_fallo")}</p>}
      {fallo && <p role="alert" className="aviso-caja mb-3">{fallo}</p>}
      {estado.cargando ? (
        <Esqueleto filas={3} alto="h-14" />
      ) : estado.error ? (
        <Fallo tipo={estado.error} reintentar={cargar} />
      ) : estado.datos.length === 0 ? (
        <p className="vacio">{t("logs.vacio_errores")}</p>
      ) : (
        <ListaErrores datos={estado.datos} central={!carga.cargando && !carga.fallo && carga.datos.central === true} marcando={marcando} onMarcar={(id) => void marcar(id)} />
      )}
    </div>
  );
}

/** El sitio («conexion.probar.scrapecreators») puede bajar de línea tras cada punto, como un chip de varias líneas. */
function sitioPartible(sitio: string) {
  return sitio.split(".").map((trozo, i) => (
    <Fragment key={i}>
      {i > 0 && (
        <>
          .<wbr />
        </>
      )}
      {trozo}
    </Fragment>
  ));
}

/**
 * Los errores ya cargados. `central` (C6): vienen del central y llevan quién (persona, canal y clave), rol y cliente,
 * en columnas Quién, Rol y Cliente como Logs (V.errores de la maqueta v2). La tabla solo se enseña cuando su caja mide 768 px o más (consulta de contenedor @3xl: la barra
 * lateral estrecha la caja desde 900 px de ventana, así que un punto de la ventana no sirve); por debajo, la lista con todo
 * visible. Se alternan con display:none para que el lector de pantalla solo oiga una (patrón de Inicio).
 */
export function ListaErrores({
  datos,
  marcando,
  onMarcar,
  central = false,
}: {
  datos: ErrorRegistrado[];
  marcando: string | null;
  onMarcar: (id: string) => void;
  central?: boolean;
}) {
  const { t, idioma } = useIdioma();
  const marcarBoton = (e: ErrorRegistrado, clase = "") => (
    <button
      className={`btn btn-borde btn-peq ${clase}`.trim()}
      disabled={marcando === e.id}
      onClick={() => onMarcar(e.id)}
      aria-label={t("logs.marcar_de", { sitio: e.sitio, cuando: fecha(e.ultimo_en, idioma) })}
    >
      <CheckCheck className="i14" />
      {t("logs.marcar")}
    </button>
  );
  const chipEstado = (e: ErrorRegistrado) => <span className={`chip ${e.arreglado_en ? "ok" : "mal"}`}>{e.arreglado_en ? t("logs.arreglado") : t("logs.pendiente")}</span>;
  // Modo central (C6): quién lo tuvo (persona y clave), por qué canal, con qué rol y en qué cliente, como Logs.
  const canal = (e: ErrorRegistrado) => (e as Partial<ErrorCentralVista>).quien ?? "persona";
  const chipCanal = (e: ErrorRegistrado) => <span className={`chip ${canal(e) === "persona" ? "gris" : ""}`}>{t(`quien.${canal(e)}`)}</span>;
  const cliente = (e: ErrorRegistrado) => (e as Partial<ErrorCentralVista>).cliente_nombre ?? "—";
  const fechas = (e: ErrorRegistrado) => (
    <>
      {t("logs.primero")}: {fecha(e.primero_en, idioma)} · {t("logs.ultimo")}: {fecha(e.ultimo_en, idioma)}
      {e.arreglado_en && e.arreglado_por ? ` · ${t("logs.arreglado")}: ${fecha(e.arreglado_en, idioma)} (${t(`quien.${e.arreglado_por}`)})` : ""}
    </>
  );
  const sitio = (e: ErrorRegistrado) => <code className="chip mal !whitespace-normal">{sitioPartible(e.sitio)}</code>;

  return (
    <div className="@container">
      {/* Caja estrecha (móvil, 640 px, o 900–1100 px con la barra lateral): lista con todo visible. */}
      <ul className="flex flex-col @3xl:hidden">
        {datos.map((e) => (
          <li key={e.id} className="border-b border-[var(--borde)] py-3 last:border-b-0">
            <div className="flex flex-wrap items-center gap-2">
              {chipEstado(e)}
              <span className="chip aviso">{t("logs.veces", { n: e.veces })}</span>
              {sitio(e)}
              {central && <span className="chip gris">{rolDe(e, t)}</span>}
            </div>
            {central && (
              <p className="mt-2 [overflow-wrap:anywhere]">
                <b>{quienCentral(e, t) ?? "—"}</b> · {chipCanal(e)} · <span className="sub">{cliente(e)}</span>
              </p>
            )}
            <p className="mt-2 font-medium [overflow-wrap:anywhere]">{textoErrorRegistrado(e, idioma)}</p>
            <p className="sub mt-1">{fechas(e)}</p>
            {!e.arreglado_en && <div className="mt-2">{marcarBoton(e, "!min-h-10")}</div>}
          </li>
        ))}
      </ul>
      <div className="relative hidden overflow-x-auto @3xl:block">
        <table>
          <thead>
            <tr>
              <th scope="col">{t("f5.log_col_estado")}</th>
              <th scope="col">{t("logs.cuando")}</th>
              <th scope="col">{t("logs.donde")}</th>
              <th scope="col">{t("f5.log_col_error")}</th>
              {central && <th scope="col">{t("logs.quien")}</th>}
              {central && <th scope="col">{t("logs.rol")}</th>}
              {central && <th scope="col">{t("logs.cliente")}</th>}
              <th scope="col"><span className="sr-only">{t("f5.log_col_accion")}</span></th>
            </tr>
          </thead>
          <tbody>
            {datos.map((e) => (
              <tr key={e.id}>
                <td>{chipEstado(e)}</td>
                <td className="sub">{fecha(e.ultimo_en, idioma)}</td>
                <td>{sitio(e)}</td>
                <td className="min-w-[200px]">
                  <p className="font-medium [overflow-wrap:anywhere]">{textoErrorRegistrado(e, idioma)}</p>
                  <p className="sub mt-1">
                    <span className="chip aviso mr-2">{t("logs.veces", { n: e.veces })}</span>
                    {fechas(e)}
                  </p>
                </td>
                {central && (
                  <td>
                    {quienCentral(e, t) && <b className="mr-2 [overflow-wrap:anywhere]">{quienCentral(e, t)}</b>}
                    {chipCanal(e)}
                  </td>
                )}
                {central && <td><span className="chip gris">{rolDe(e, t)}</span></td>}
                {central && <td className="[overflow-wrap:anywhere]">{cliente(e)}</td>}
                <td className="!text-right">{!e.arreglado_en && marcarBoton(e)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/**
 * Patrón ARIA de pestañas (A5): ← y → pasan a la anterior o la siguiente (dando la vuelta), Inicio y Fin a la primera y la última.
 * Devuelve la pestaña nueva o null si la tecla no es de navegación.
 */
export function pestanaPorTecla<T extends string>(lista: readonly T[], actual: T, tecla: string): T | null {
  const i = lista.indexOf(actual);
  if (i < 0 || lista.length === 0) return null;
  if (tecla === "ArrowRight") return lista[(i + 1) % lista.length];
  if (tecla === "ArrowLeft") return lista[(i - 1 + lista.length) % lista.length];
  if (tecla === "Home") return lista[0];
  if (tecla === "End") return lista[lista.length - 1];
  return null;
}

const PESTANAS: readonly Pestana[] = ["actividad", "errores"];

export function Logs() {
  const { t } = useIdioma();
  // P4 (F1): «Errores» de la barra lateral llega como ?pestana=errores; al cambiar de pestaña se reescribe la URL
  // (sin navegar) para que la barra marque «Logs» o «Errores».
  const deUrl: Pestana = useSearchParams()?.get("pestana") === "errores" ? "errores" : "actividad";
  const [pestana, setPestana] = useState<Pestana>(deUrl);
  const botones = useRef<Partial<Record<Pestana, HTMLButtonElement | null>>>({});
  useEffect(() => setPestana(deUrl), [deUrl]);

  function elegir(p: Pestana) {
    setPestana(p);
    window.history.replaceState(null, "", p === "errores" ? "/logs?pestana=errores" : "/logs");
  }

  function alPulsarTecla(e: React.KeyboardEvent<HTMLButtonElement>) {
    const nueva = pestanaPorTecla(PESTANAS, pestana, e.key);
    if (!nueva) return;
    e.preventDefault();
    elegir(nueva);
    botones.current[nueva]?.focus();
  }

  return (
    <section className="entra flex flex-col gap-4">
      <div>
        {/* El título se ve en la cabecera azul: aquí solo para lectores de pantalla. */}
        <h1 className="sr-only">{t("logs.titulo")}</h1>
        <p className="sub">{t("logs.sub")}</p>
      </div>
      <div className="fila">
      <div className="pestanas" role="tablist" aria-label={t("logs.titulo")}>
        {PESTANAS.map((p) => (
          <button
            key={p}
            ref={(b) => {
              botones.current[p] = b;
            }}
            type="button"
            role="tab"
            id={`pestana-${p}`}
            aria-selected={pestana === p}
            aria-controls={pestana === p ? `panel-${p}` : undefined}
            tabIndex={pestana === p ? 0 : -1}
            onClick={() => elegir(p)}
            onKeyDown={alPulsarTecla}
          >
            {p === "actividad" ? <ScrollText className="i14" /> : <TriangleAlert className="i14" />}
            {t(`logs.${p}`)}
          </button>
        ))}
      </div>
      </div>
      <div className="vidrio tarjeta" role="tabpanel" id={`panel-${pestana}`} aria-labelledby={`pestana-${pestana}`} tabIndex={0}>
        {pestana === "actividad" ? <TablaActividad /> : <TablaErrores />}
      </div>
    </section>
  );
}
