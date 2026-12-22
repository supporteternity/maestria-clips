"use client";
// Pantalla Métricas (zona C): lecturas por publicación, «Leer ahora» y aviso claro cuando aún no hay datos.
// Lo que Zernio no entrega llega como null y se muestra «no disponible» (nunca como 0).
// Ganadores (FR-032) y «pegando» (FR-030) salen de GET /api/ganadores; marcar a mano es POST /api/ganadores { publicacion_id }.
// «Tus ganchos» (decisión 3.6) sale de GET /api/ganchos/aprenden (TarjetaTusGanchos, el mismo bloque que Ajustes).
import { Fragment, useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from "react";
import Link from "next/link";
import { llamar } from "@/lib/llamar";
import { formatoMetrica, formatoRetencion, marcasPublicacion, filasConBotonGanador, textoIdioma, leerUmbral, type DatosGanadores } from "@/lib/publicar-ui";
import { ChartColumn, ChevronDown, ChevronUp, Flame, RefreshCw, Repeat, Send, TrendingDown, TrendingUp, Trophy, type LucideIcon } from "lucide-react";
import { MiniLinea } from "./MiniLinea";
import { AvisoFallo, Vacio } from "./Estados";
import { Esqueleto } from "./Logs";
import { useCarga } from "./useCarga";
import { AnaliticaZernio, GraficosMetricas, VistasPorDia } from "./CGraficosMetricas";
import { GraficosMas } from "./CGraficosMas";
import { diaLocal, fechasDe, type FechasPublicacion } from "@/lib/crecimiento";
import type { AnaliticaZernio as AnaliticaZernioDatos } from "@/lib/metricas";
import { agruparLecturas, trozo, PASO_HISTORIAL, TOPE_PUBLICACIONES, type GrupoLecturas } from "@/lib/metricas-tabla";
import { useIdioma } from "./Idioma";
import { TarjetaTusGanchos } from "./TusGanchos";
import { BotonReintentar, useFalloRed } from "./Conexion";

interface Metrica { id: string; publicacion_id: string; leida_en: string; vistas: number | null; likes: number | null; comentarios: number | null; compartidos: number | null; guardados: number | null; retencion: number | null }
interface Pub { id: string; estado: string; version_id: string | null; cuenta_social_id: string; publicada_en: string | null; creado_en: string }
interface ResultadoLectura { lecturas: number; sin_datos: string[]; actualizadas: number }
type Traducir = (clave: string, vars?: Record<string, string | number>) => string;

/** FR-034: las publicadas, cada una con su enlace para resubirla en Publicar (null si no tiene versión, p. ej. un carrusel). */
export function publicadasParaResubir(pubs: Pub[]): { id: string; enlace: string | null }[] {
  return pubs.filter((p) => p.estado === "publicada").map((p) => ({ id: p.id, enlace: p.version_id ? `/publicar?version=${encodeURIComponent(p.version_id)}` : null }));
}

/** Resultado de «Leer ahora»; si alguna pendiente cambió de estado en Zernio (regla 37), lo dice. */
export function textoResultadoLectura(r: ResultadoLectura, t: Traducir): string {
  let texto = t("c.met_resultado", { n: r.lecturas });
  if (r.sin_datos.length > 0) texto += ` ${t("c.met_sin_datos_pubs", { n: r.sin_datos.length })}`;
  if (r.actualizadas > 0) texto += ` ${t("n2.actualizadas", { n: r.actualizadas })}`;
  return texto;
}

/** B5 §7: «Próxima lectura: en …» (la lectura automática); null sin el dato (ninguna viva o modo central). */
export function textoProximaLectura(iso: string | null | undefined, ahora: Date, t: Traducir): string | null {
  if (!iso) return null;
  const min = (Date.parse(iso) - ahora.getTime()) / 60_000;
  if (min <= 0) return t("c.proxima_lectura_ya");
  const cuando =
    min < 60 ? t("c.proxima_min", { n: Math.max(1, Math.round(min)) }) : min < 48 * 60 ? t("c.proxima_h", { n: Math.round(min / 60) }) : t("c.proxima_dias", { n: Math.round(min / 1440) });
  return t("c.proxima_lectura", { cuando });
}

/** FR-034: «Resubir» y cómo pasarla al feed (siempre a mano: la app nunca lo hace sola). */
export function PublicadasVista({ pubs, nombre }: { pubs: Pub[]; nombre: (id: string) => string }) {
  const { t } = useIdioma();
  const lista = publicadasParaResubir(pubs);
  if (!lista.length) return null;
  return (
    <div className="vidrio tarjeta" role="region" aria-labelledby="titulo-publicadas">
      <h2 id="titulo-publicadas" className="text-base font-bold">{t("n2.publicadas_titulo")}</h2>
      <ul className="mt-2 flex flex-col">
        {lista.map((p) => (
          <li key={p.id} className="flex flex-wrap items-center gap-2 border-b border-[var(--borde)] py-3 last:border-b-0">
            <span className="red ig flex-none" aria-hidden="true">IG</span>
            <span className="min-w-0 flex-1 font-semibold [overflow-wrap:anywhere]">{nombre(p.id)}</span>
            {p.enlace && <Link className="btn btn-borde btn-peq" href={p.enlace} aria-label={t("n2.resubir_aria", { nombre: nombre(p.id) })}><Repeat className="i14" />{t("n2.resubir")}</Link>}
            <p className="sub basis-full [overflow-wrap:anywhere]">{t("n2.feed")}</p>
          </li>
        ))}
      </ul>
    </div>
  );
}
interface Cuenta { id: string; usuario: string }

/** Tarjeta KPI de la maqueta (`.kpi .rotulo .ico`). `valor` null mientras carga (esqueleto) y «—» si la lectura falló. */
/**
 * `tono`: la nota en verde (ok) o rojo (mal) con su flecha, p. ej. el cambio frente al periodo anterior en Inicio.
 * `tendencia`: valores por día para la mini gráfica (como en Arko; decorativa, null = día sin dato).
 */
export function Kpi({ icono: Icono, rotulo, valor, nota, tono, tendencia }: { icono: LucideIcon; rotulo: string; valor: string | null; nota: string; tono?: "ok" | "mal"; tendencia?: readonly (number | null)[] }) {
  const Flecha = tono === "ok" ? TrendingUp : tono === "mal" ? TrendingDown : null;
  return (
    <div className="vidrio tarjeta kpi">
      <div className="rotulo"><span className="ico"><Icono /></span>{rotulo}</div>
      {valor === null ? <span aria-hidden="true" className="esqueleto my-[10px] block h-[30px] w-20 !rounded-lg" /> : <b>{valor}</b>}
      <small className={tono}>{Flecha && <Flecha className="mr-1 inline h-3.5 w-3.5 align-[-2px]" aria-hidden="true" />}{nota}</small>
      {tendencia && valor !== null && <MiniLinea valores={tendencia} />}
    </div>
  );
}

function fecha(iso: string, idioma: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString(idioma === "en" ? "en-GB" : "es-ES", { dateStyle: "short", timeStyle: "short" });
}

/**
 * Tabla de lecturas (diseño 2026-12-14-tabla-lecturas): una fila por publicación con su última lectura; «Historial (n)»
 * abre las anteriores de PASO_HISTORIAL en PASO_HISTORIAL y se ven TOPE_PUBLICACIONES publicaciones de cada vez.
 * Escritorio (tabla) y móvil (tarjetas) comparten estado; tras un «Ver más» el foco va a la primera fila nueva.
 */
export function TablaLecturas({ lecturas, fechas, nombre, marcas }: { lecturas: Metrica[]; fechas?: FechasPublicacion; nombre: (id: string) => string; marcas: (m: Metrica) => ReactNode }) {
  const { t, idioma } = useIdioma();
  const grupos = useMemo(() => agruparLecturas(lecturas, fechas), [lecturas, fechas]);
  const [tope, setTope] = useState(TOPE_PUBLICACIONES);
  // Publicación abierta → cuántas lecturas anteriores se ven.
  const [abiertos, setAbiertos] = useState<ReadonlyMap<string, number>>(() => new Map());
  // Fila que recibe el foco tras el próximo pintado (dentro de la vista, tabla o tarjetas, donde se pulsó).
  const foco = useRef<{ vista: Element | null; clave: string } | null>(null);
  useEffect(() => {
    const f = foco.current;
    if (!f) return;
    foco.current = null;
    [...(f.vista?.querySelectorAll<HTMLElement>("[data-foco]") ?? [])].find((x) => x.dataset.foco === f.clave)?.focus();
  });

  const nd = <span className="sub">{t("c.met_no_disponible")}</span>;
  const num = (n: number | null) => formatoMetrica(n, idioma) ?? nd;
  const pubs = trozo(grupos, tope);

  const alternar = (id: string) =>
    setAbiertos((a) => {
      const b = new Map(a);
      if (b.has(id)) b.delete(id);
      else b.set(id, PASO_HISTORIAL);
      return b;
    });
  const masPubs = (e: MouseEvent<HTMLButtonElement>) => {
    const primera = grupos[tope];
    if (primera) foco.current = { vista: e.currentTarget.closest("[data-vista]"), clave: `pub:${primera.publicacion_id}` };
    setTope(tope + TOPE_PUBLICACIONES);
  };
  const masHistorial = (e: MouseEvent<HTMLButtonElement>, g: GrupoLecturas<Metrica>, vistas: number) => {
    const primera = g.anteriores[vistas];
    if (primera) foco.current = { vista: e.currentTarget.closest("[data-vista]"), clave: `lec:${primera.id}` };
    setAbiertos((a) => new Map(a).set(g.publicacion_id, vistas + PASO_HISTORIAL));
  };

  const botonHistorial = (g: GrupoLecturas<Metrica>) => {
    if (!g.anteriores.length) return null;
    const abierto = abiertos.has(g.publicacion_id);
    const Flecha = abierto ? ChevronUp : ChevronDown;
    return (
      <button
        type="button"
        className="btn btn-borde btn-peq"
        aria-expanded={abierto}
        aria-label={t("c.met_historial_aria", { nombre: nombre(g.publicacion_id), n: g.anteriores.length })}
        onClick={() => alternar(g.publicacion_id)}
      >
        <Flecha className="i14" />
        {t("c.met_historial_ver", { n: g.anteriores.length })}
      </button>
    );
  };
  /** Marcas y «Historial» en una sola línea flexible (se parte si no caben). */
  const fila = (a: ReactNode, b: ReactNode = null) => (a || b ? <div className="mt-1.5 flex flex-wrap items-center gap-2">{a}{b}</div> : null);
  const botonMas = (texto: string, alPulsar: (e: MouseEvent<HTMLButtonElement>) => void) => (
    <button type="button" className="btn btn-borde btn-peq" onClick={alPulsar}>
      <ChevronDown className="i14" />
      {texto}
    </button>
  );
  const foca = "outline-offset-[-2px]";

  return (
    <>
      <p className="sub mb-1">
        {t("c.met_tabla_sub")}
        {grupos.length > TOPE_PUBLICACIONES && <> · {t("c.met_pubs_cuenta", { n: pubs.visibles.length, total: grupos.length })}</>}
      </p>

      {/* Móvil (390 px): una tarjeta por publicación; su historial se abre dentro. */}
      <div data-vista="tarjetas" className="sm:hidden">
        <ul className="flex flex-col">
          {pubs.visibles.map((g) => {
            const m = g.ultima;
            const hist = abiertos.has(g.publicacion_id) ? trozo(g.anteriores, abiertos.get(g.publicacion_id) ?? 0) : null;
            return (
              <li key={g.publicacion_id} data-foco={`pub:${g.publicacion_id}`} tabIndex={-1} className={`border-b border-[var(--borde)] py-3 last:border-b-0 ${foca}`}>
                <p className="font-semibold [overflow-wrap:anywhere]">{nombre(g.publicacion_id)}</p>
                {fila(marcas(m))}
                <p className="sub">{t("c.met_col_leida")}: {fecha(m.leida_en, idioma)}</p>
                <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1">
                  <dt className="sub">{t("c.met_col_vistas")}</dt><dd>{num(m.vistas)}</dd>
                  <dt className="sub">{t("c.met_col_likes")}</dt><dd>{num(m.likes)}</dd>
                  <dt className="sub">{t("c.met_col_comentarios")}</dt><dd>{num(m.comentarios)}</dd>
                  <dt className="sub">{t("c.met_col_compartidos")}</dt><dd>{num(m.compartidos)}</dd>
                  <dt className="sub">{t("c.met_col_guardados")}</dt><dd>{num(m.guardados)}</dd>
                  <dt className="sub">{t("c.met_col_retencion")}</dt><dd>{formatoRetencion(m.retencion, idioma) ?? nd}</dd>
                </dl>
                {g.anteriores.length > 0 && <div className="mt-2">{botonHistorial(g)}</div>}
                {hist && (
                  <>
                    <ol className="mt-2 flex flex-col gap-2">
                      {hist.visibles.map((h) => (
                        <li key={h.id} data-historial="" data-foco={`lec:${h.id}`} tabIndex={-1} className={`rounded-xl border border-[var(--borde)] bg-[var(--panel-2)] p-2 text-[13px] ${foca}`}>
                          <p className="sub">{t("c.met_col_leida")}: {fecha(h.leida_en, idioma)}</p>
                          <dl className="mt-1 grid grid-cols-3 gap-x-2 gap-y-1 [overflow-wrap:anywhere]">
                            <div><dt className="sub text-[11.5px]">{t("c.met_col_vistas")}</dt><dd>{num(h.vistas)}</dd></div>
                            <div><dt className="sub text-[11.5px]">{t("c.met_col_likes")}</dt><dd>{num(h.likes)}</dd></div>
                            <div><dt className="sub text-[11.5px]">{t("c.met_col_comentarios")}</dt><dd>{num(h.comentarios)}</dd></div>
                            <div><dt className="sub text-[11.5px]">{t("c.met_col_compartidos")}</dt><dd>{num(h.compartidos)}</dd></div>
                            <div><dt className="sub text-[11.5px]">{t("c.met_col_guardados")}</dt><dd>{num(h.guardados)}</dd></div>
                            <div><dt className="sub text-[11.5px]">{t("c.met_col_retencion")}</dt><dd>{formatoRetencion(h.retencion, idioma) ?? nd}</dd></div>
                          </dl>
                        </li>
                      ))}
                    </ol>
                    {hist.quedan > 0 && <div className="mt-2">{botonMas(t("c.met_historial_mas", { n: hist.quedan }), (e) => masHistorial(e, g, hist.visibles.length))}</div>}
                  </>
                )}
              </li>
            );
          })}
        </ul>
        {pubs.quedan > 0 && <div className="mt-2">{botonMas(t("c.met_pubs_mas", { n: pubs.quedan }), masPubs)}</div>}
      </div>

      <div data-vista="tabla" className="hidden sm:block">
        <div className="relative overflow-x-auto">
          <table>
            <thead>
              <tr>
                <th scope="col">{t("c.met_col_publicacion")}</th>
                <th scope="col">{t("c.met_col_leida")}</th>
                <th scope="col">{t("c.met_col_vistas")}</th>
                <th scope="col">{t("c.met_col_likes")}</th>
                <th scope="col">{t("c.met_col_comentarios")}</th>
                <th scope="col">{t("c.met_col_compartidos")}</th>
                <th scope="col">{t("c.met_col_guardados")}</th>
                <th scope="col">{t("c.met_col_retencion")}</th>
              </tr>
            </thead>
            <tbody>
              {pubs.visibles.map((g) => {
                const m = g.ultima;
                const hist = abiertos.has(g.publicacion_id) ? trozo(g.anteriores, abiertos.get(g.publicacion_id) ?? 0) : null;
                const celda = "bg-[var(--panel-2)] py-2 text-[13px] whitespace-nowrap";
                return (
                  <Fragment key={g.publicacion_id}>
                    <tr data-foco={`pub:${g.publicacion_id}`} tabIndex={-1} className={foca}>
                      <td className="min-w-[240px] [overflow-wrap:anywhere]"><b>{nombre(g.publicacion_id)}</b>{fila(marcas(m), botonHistorial(g))}</td>
                      <td className="sub whitespace-nowrap">{fecha(m.leida_en, idioma)}</td>
                      <td className="whitespace-nowrap">{num(m.vistas)}</td>
                      <td className="whitespace-nowrap">{num(m.likes)}</td>
                      <td className="whitespace-nowrap">{num(m.comentarios)}</td>
                      <td className="whitespace-nowrap">{num(m.compartidos)}</td>
                      <td className="whitespace-nowrap">{num(m.guardados)}</td>
                      <td className="whitespace-nowrap">{formatoRetencion(m.retencion, idioma) ?? nd}</td>
                    </tr>
                    {hist?.visibles.map((h) => (
                      <tr key={h.id} data-historial="" data-foco={`lec:${h.id}`} tabIndex={-1} className={foca}>
                        {/* La publicación solo para lectores de pantalla: a la vista ya está en su fila de arriba. */}
                        <td className={`${celda} pl-6`}><span className="sr-only">{nombre(g.publicacion_id)}</span></td>
                        <td className={`${celda} sub whitespace-nowrap`}>{fecha(h.leida_en, idioma)}</td>
                        <td className={celda}>{num(h.vistas)}</td>
                        <td className={celda}>{num(h.likes)}</td>
                        <td className={celda}>{num(h.comentarios)}</td>
                        <td className={celda}>{num(h.compartidos)}</td>
                        <td className={celda}>{num(h.guardados)}</td>
                        <td className={celda}>{formatoRetencion(h.retencion, idioma) ?? nd}</td>
                      </tr>
                    ))}
                    {hist && hist.quedan > 0 && (
                      <tr>
                        <td colSpan={8} className={`${celda} pl-6`}>{botonMas(t("c.met_historial_mas", { n: hist.quedan }), (e) => masHistorial(e, g, hist.visibles.length))}</td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
        {pubs.quedan > 0 && <div className="mt-3">{botonMas(t("c.met_pubs_mas", { n: pubs.quedan }), masPubs)}</div>}
      </div>
    </>
  );
}

export function CMetricas() {
  const { t, idioma } = useIdioma();
  const metricas = useCarga<{ metricas: Metrica[]; proxima_lectura_en?: string | null }>("/api/metricas");
  const pubs = useCarga<{ publicaciones: Pub[] }>("/api/publicaciones");
  const cuentas = useCarga<{ cuentas: Cuenta[] }>("/api/cuentas");
  // A5: si Zernio no da la analítica (sin contratar o falla), llega null o falla la carga y no sale nada.
  const zernio = useCarga<{ analitica: AnaliticaZernioDatos }>("/api/metricas/zernio");
  const [leyendo, setLeyendo] = useState(false);
  // Día local de hoy para las series por día; se recalcula tras «Leer ahora» (la visita puede cruzar la medianoche).
  const [hoy, setHoy] = useState(() => diaLocal(new Date().toISOString()));
  const [fallo, setFallo] = useState<string | null>(null);
  const [resultado, setResultado] = useState<ResultadoLectura | null>(null);
  const ganadores = useCarga<DatosGanadores>("/api/ganadores");
  const [marcando, setMarcando] = useState<string | null>(null);
  const [marcada, setMarcada] = useState(false);
  // Las marcadas en esta visita se recuerdan aquí para enseñar el chip sin esperar a que GET /api/ganadores vuelva.
  const [marcadasAhora, setMarcadasAhora] = useState<string[]>([]);
  const falloRed = useFalloRed();
  const [reintentarLectura, setReintentarLectura] = useState(false);
  // FR-030 (regla 31): umbral de «pegando» de la marca; se edita aquí y se guarda con PUT /api/marca { umbral_pegando }.
  const umbralActual = ganadores.carga.cargando ? undefined : ganadores.carga.datos?.umbral_pegando;
  const [umbralTexto, setUmbralTexto] = useState("");
  const [guardandoUmbral, setGuardandoUmbral] = useState(false);
  const [umbralMensaje, setUmbralMensaje] = useState<{ ok: boolean; texto: string } | null>(null);
  useEffect(() => {
    if (umbralActual !== undefined) setUmbralTexto(String(umbralActual));
  }, [umbralActual]);

  async function guardarUmbral() {
    const n = leerUmbral(umbralTexto);
    if (n === null) return setUmbralMensaje({ ok: false, texto: t("pub3.umbral_invalido") });
    setGuardandoUmbral(true);
    setUmbralMensaje(null);
    const r = await llamar<{ umbral_pegando: number }>("/api/marca", { metodo: "PUT", cuerpo: { umbral_pegando: n } });
    setGuardandoUmbral(false);
    if (r.error) return setUmbralMensaje({ ok: false, texto: r.error.codigo === "error_red" ? t("app.error_red") : r.error.codigo === "datos_invalidos" ? t("pub3.umbral_invalido") : r.error.mensaje });
    setUmbralMensaje({ ok: true, texto: t("pub3.umbral_guardado", { n: formatoMetrica(r.datos.umbral_pegando, idioma) ?? String(n) }) });
    ganadores.recargar();
  }

  async function leerAhora() {
    setLeyendo(true);
    setFallo(null);
    setReintentarLectura(false);
    setResultado(null);
    const r = await llamar<ResultadoLectura>("/api/metricas/leer-ahora", { metodo: "POST" });
    setLeyendo(false);
    if (r.error) {
      const f = falloRed(r.error, r.error.codigo === "error_red" ? t("app.error_red") : r.error.mensaje);
      setReintentarLectura(f.sinRed);
      return setFallo(f.texto);
    }
    setResultado(r.datos);
    setHoy(diaLocal(new Date().toISOString()));
    metricas.recargar();
    if (r.datos.actualizadas > 0) pubs.recargar();
    ganadores.recargar();
  }

  async function marcarGanador(publicacion_id: string) {
    setMarcando(publicacion_id);
    setFallo(null);
    setMarcada(false);
    const r = await llamar("/api/ganadores", { metodo: "POST", cuerpo: { publicacion_id } });
    setMarcando(null);
    if (r.error) return setFallo(r.error.codigo === "error_red" ? t("app.error_red") : r.error.mensaje);
    setMarcada(true);
    setMarcadasAhora((a) => [...a, publicacion_id]);
    ganadores.recargar();
  }

  // Búsquedas por id en Map (no un find por fila): la tabla y las gráficas las llaman una vez por lectura.
  const listaPubs = pubs.carga.cargando ? undefined : pubs.carga.datos?.publicaciones;
  const listaCuentas = cuentas.carga.cargando ? undefined : cuentas.carga.datos?.cuentas;
  const pubPorId = useMemo(() => new Map((listaPubs ?? []).map((p) => [p.id, p])), [listaPubs]);
  const cuentaPorId = useMemo(() => new Map((listaCuentas ?? []).map((c) => [c.id, c])), [listaCuentas]);
  // Fechas de publicación: con ellas, un reel antiguo leído por primera vez no infla las series por día.
  const fechas = useMemo(() => (listaPubs ? fechasDe(listaPubs) : undefined), [listaPubs]);
  const publicadas = useMemo(() => (listaPubs ?? []).filter((p) => p.estado === "publicada"), [listaPubs]);

  const nombrePub = (id: string): string => {
    const p = pubPorId.get(id);
    if (!p) return id;
    const c = cuentaPorId.get(p.cuenta_social_id);
    return `${c ? `@${c.usuario}` : "—"} · ${fecha(p.publicada_en ?? p.creado_en, idioma)}`;
  };

  /** Etiqueta corta para el eje de barras: solo la fecha de publicación (la cuenta suele ser la misma en todas). */
  const fechaPub = (id: string): string => {
    const p = pubPorId.get(id);
    if (!p) return id;
    const d = new Date(p.publicada_en ?? p.creado_en);
    return Number.isNaN(d.getTime()) ? id : d.toLocaleString(idioma === "en" ? "en-GB" : "es-ES", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  };

  const fallido = metricas.carga.cargando ? undefined : metricas.carga.fallo;
  const lista: Metrica[] = metricas.carga.cargando ? [] : (metricas.carga.datos?.metricas ?? []);
  // B5: se calcula al pintar; la línea se pone al día al recargar Métricas (p. ej. tras «Leer ahora»).
  const proximaLectura = metricas.carga.cargando ? null : textoProximaLectura(metricas.carga.datos?.proxima_lectura_en, new Date(), t as Traducir);
  const datosGan: DatosGanadores | null = ganadores.carga.cargando ? null : (ganadores.carga.datos ?? null);
  const conBoton = filasConBotonGanador(lista, datosGan);

  const cuenta = (n: number) => formatoMetrica(n, idioma) ?? String(n);
  const kpiPublicadas = pubs.carga.cargando ? null : pubs.carga.fallo ? "—" : cuenta(publicadasParaResubir(pubs.carga.datos.publicaciones).length);
  const kpiLecturas = metricas.carga.cargando ? null : metricas.carga.fallo ? "—" : cuenta(lista.length);
  const kpiGanadores = ganadores.carga.cargando ? null : ganadores.carga.fallo ? "—" : cuenta(ganadores.carga.datos.ganadores.length);
  const kpiPegando = ganadores.carga.cargando ? null : ganadores.carga.fallo ? "—" : cuenta(ganadores.carga.datos.pegando.length);

  /** Chips de ganador y «pegando» de una publicación y, en su lectura más reciente, el botón para marcarla a mano (sin caja: la pone la tabla). */
  const marcas = (m: Metrica) => {
    const propias = marcasPublicacion(m.publicacion_id, datosGan);
    const ganador = propias.ganador ?? (marcadasAhora.includes(m.publicacion_id) ? "manual" : null);
    const pegando = propias.pegando;
    const boton = conBoton.has(m.id) && !ganador;
    if (!ganador && !pegando && !boton) return null;
    return (
      <>
        {ganador && <span className="chip ok">{t(ganador === "p80" ? "p.gan_chip_p80" : "p.gan_chip_manual")}</span>}
        {pegando && <span className="chip aviso">{t("p.gan_chip_pegando")}</span>}
        {boton && (
          <button className="btn btn-borde btn-peq" disabled={marcando !== null} onClick={() => void marcarGanador(m.publicacion_id)}>
            <Trophy className="i14" />
            {marcando === m.publicacion_id ? t("p.gan_marcando") : t("p.gan_marcar")}
          </button>
        )}
      </>
    );
  };

  return (
    <section className="entra flex flex-col gap-4" aria-labelledby="titulo-pantalla">
      <div>
        {/* El título se ve en la cabecera azul: aquí solo para lectores de pantalla. */}
        <h1 id="titulo-pantalla" className="sr-only">{t("c.titulo_metricas")}</h1>
        <p className="sub">{t("c.met_sub")}</p>
      </div>

      <div className="fila">
        {resultado && (
          <p role="status" className="sub min-w-0 flex-1">{textoResultadoLectura(resultado, t as Traducir)}</p>
        )}
        <span className="sp" />
        {proximaLectura && <span className="sub">{proximaLectura}</span>}
        <button className="btn btn-primario" disabled={leyendo} onClick={() => void leerAhora()}><RefreshCw />{leyendo ? t("c.met_leyendo") : t("c.met_leer")}</button>
      </div>

      {/* KPIs con los datos que ya trae la pantalla (nada inventado): «—» si su lectura falló. */}
      <div className="rejilla g4" role="group" aria-label={t("f5.met_resumen")}>
        <Kpi icono={Send} rotulo={t("f5.met_kpi_publicadas")} valor={kpiPublicadas} nota={t("f5.met_kpi_publicadas_nota")} />
        <Kpi icono={ChartColumn} rotulo={t("f5.met_kpi_lecturas")} valor={kpiLecturas} nota={t("f5.met_kpi_lecturas_nota")} />
        <Kpi icono={Trophy} rotulo={t("f5.met_kpi_ganadores")} valor={kpiGanadores} nota={t("f5.met_kpi_ganadores_nota")} />
        <Kpi icono={Flame} rotulo={t("f5.met_kpi_pegando")} valor={kpiPegando} nota={t("f5.met_kpi_pegando_nota", { n: formatoMetrica(umbralActual ?? 10_000, idioma) ?? "10.000" })} />
      </div>
      {fallo && (
        <div role="alert" className="aviso-caja flex flex-wrap items-center gap-3 [overflow-wrap:anywhere]">
          <span className="min-w-0 flex-1">{fallo}</span>
          {reintentarLectura && <BotonReintentar alPulsar={() => void leerAhora()} desactivado={leyendo} />}
        </div>
      )}
      {marcada && <p role="status" className="aviso-caja info">{t("p.gan_marcado")}</p>}

      {/* Gráficos (diseño 2026-12-14-graficos-metricas): sin lecturas no salen; si la lectura falló, lo dice la tabla. */}
      {metricas.carga.cargando ? (
        <>
          <div className="esqueleto h-[290px]" aria-hidden="true" />
          <div className="rejilla g2" aria-hidden="true"><div className="esqueleto h-[300px]" /><div className="esqueleto h-[300px]" /></div>
        </>
      ) : !fallido && (
        <>
          <VistasPorDia lecturas={lista} hoy={hoy} fechas={fechas} />
          <AnaliticaZernio datos={zernio.carga.cargando ? null : (zernio.carga.datos?.analitica ?? null)} />
          <GraficosMetricas lecturas={lista} nombre={nombrePub} corto={fechaPub} />
          {/* Las gráficas de Arko que faltaban (diseño 2026-12-14-metricas-todas-las-graficas). */}
          <GraficosMas
            lecturas={lista}
            pubs={publicadas}
            hoy={hoy}
            fechas={fechas}
            nombre={nombrePub}
            corto={fechaPub}
          />
        </>
      )}

      <div className="vidrio tarjeta" role="region" aria-labelledby="titulo-ganadores">
        <h2 id="titulo-ganadores" className="flex items-center gap-2 text-base font-bold"><Trophy />{t("p.gan_titulo")}</h2>
        <p className="sub mt-1">{t("pub3.gan_sub", { n: formatoMetrica(umbralActual ?? 10_000, idioma) ?? "10.000" })}</p>
        <form className="mt-3 flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); if (!guardandoUmbral) void guardarUmbral(); }}>
          <label className="flex min-w-0 flex-col gap-1">
            <span className="text-[12px] font-semibold text-[var(--texto-2)]">{t("pub3.umbral_titulo")}</span>
            <input type="text" inputMode="numeric" className="w-40" value={umbralTexto} onChange={(e) => { setUmbralTexto(e.target.value); setUmbralMensaje(null); }} aria-describedby="ayuda-umbral" disabled={umbralActual === undefined} />
          </label>
          <button type="submit" className="btn btn-borde" disabled={guardandoUmbral || umbralActual === undefined}>{guardandoUmbral ? t("pub3.umbral_guardando") : t("pub3.umbral_guardar")}</button>
          <span id="ayuda-umbral" className="sub basis-full">{t("pub3.umbral_ayuda")}</span>
          {umbralMensaje && <span role={umbralMensaje.ok ? "status" : "alert"} className={`basis-full ${umbralMensaje.ok ? "sub" : "aviso-caja"}`}>{umbralMensaje.texto}</span>}
        </form>
        <div className="mt-3">
          {ganadores.carga.cargando ? (
            <Esqueleto filas={2} />
          ) : ganadores.carga.fallo ? (
            <AvisoFallo tipo={ganadores.carga.fallo} reintentar={ganadores.recargar} />
          ) : (
            <>
              {Object.keys(ganadores.carga.datos.p80).length > 0 && <p className="sub mb-2">{t("p.gan_umbral", { n: Object.entries(ganadores.carga.datos.p80).map(([red, v]) => `${formatoMetrica(v, idioma) ?? "—"} (${red})`).join(" · ") })}</p>}
              {ganadores.carga.datos.aviso && <p className="aviso-caja info mb-2 [overflow-wrap:anywhere]" role="note">{textoIdioma(ganadores.carga.datos.aviso, ganadores.carga.datos.aviso_en, idioma)}</p>}
              {ganadores.carga.datos.ganadores.length === 0 ? (
                <p className="vacio !py-5">{t("p.gan_vacio")}</p>
              ) : (
                <ul className="flex flex-col">
                  {ganadores.carga.datos.ganadores.map((g) => (
                    <li key={`${g.huella_dhash}-${g.motivo}`} className="flex flex-wrap items-center gap-2 border-b border-[var(--borde)] py-3 last:border-b-0">
                      <span className="chip ok">{t(g.motivo === "p80" ? "p.gan_chip_p80" : "p.gan_chip_manual")}</span>
                      {g.pegando && <span className="chip aviso">{t("p.gan_chip_pegando")}</span>}
                      <span className="font-semibold [overflow-wrap:anywhere]">{g.publicacion_id ? nombrePub(g.publicacion_id) : t("pub3.gan_sin_pub")}</span>
                      {g.vistas !== null && <span className="sub sm:ml-auto">{t("p.gan_vistas", { n: formatoMetrica(g.vistas, idioma) ?? "—" })}</span>}
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </div>
      </div>

      {/* Decisión 3.6 (diseño 2026-12-16-ganchos-que-aprenden §6): «Tus ganchos», el mismo bloque que Ajustes. Solo lee. */}
      <TarjetaTusGanchos />

      {!pubs.carga.cargando && pubs.carga.datos && <PublicadasVista pubs={pubs.carga.datos.publicaciones} nombre={nombrePub} />}

      <div className="vidrio tarjeta" role="region" aria-labelledby="titulo-lecturas">
        <h2 id="titulo-lecturas" className="flex items-center gap-2 text-base font-bold"><ChartColumn />{t("c.met_tabla_titulo")}</h2>
        <div className="mt-2">
          {metricas.carga.cargando ? (
            <Esqueleto filas={4} />
          ) : fallido ? (
            <AvisoFallo tipo={fallido} reintentar={metricas.recargar} />
          ) : lista.length === 0 ? (
            <Vacio texto={t("c.met_vacio")} boton={t("vacio.ir_publicar")} href="/publicar" />
          ) : (
            <TablaLecturas lecturas={lista} fechas={fechas} nombre={nombrePub} marcas={marcas} />
          )}
        </div>
      </div>
    </section>
  );
}
