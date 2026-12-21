"use client";
// Inicio (F6, docs/PLAN-FRONTEND-maqueta-v1.md, P2). Diseño 2026-12-19-mejoras-plataforma (tanda 1), de arriba abajo: el trabajo
// en curso (de qué vídeo es, con enlace y refresco cada 5 s), avisos de contenido con enlace, «Toca publicar» y los objetivos de
// hoy por cuenta; Rendimiento y Metas del mes, plegados en «Más datos». Sin KPIs ni Competencia. Solo datos reales de GET que ya
// existen: si un dato no llega, no se enseña. Sin sesión, manda a la entrada (/bienvenida).
// H11 (regla 22, FR-045): si la API no responde, no se dice «Todo al día»: aviso con Reintentar. Solo se va a la entrada cuando
// la API responde que no hay sesión, nunca porque falle.
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CircleCheck, Send } from "lucide-react";
import { llamar } from "@/lib/llamar";
import type { ErrorApi } from "@/lib/errores-ui";
import { errorDeResultado } from "@/lib/pantallas-b";
import type { ClaveTexto } from "@/i18n/textos";
import type { LecturaGrafico } from "@/lib/metricas-graficos";
import type { ReelLista } from "@/lib/reels-calculos";
import type { PubPeriodo } from "@/lib/rendimiento";
import { diaLocal } from "@/lib/crecimiento";
import { localDe } from "@/lib/formato-graficos";
import { nombreBruto } from "@/lib/galeria-vista";
import {
  avisosContenido,
  destinoTrabajo,
  objetivosDeHoy,
  tocaPublicar,
  type AvisoContenido,
  type BrutoNombre,
  type CuentaConMetas,
  type ObjetivoCuenta,
  type TipoPub,
  type TocaPublicar,
} from "@/lib/inicio-hoy";
import { Rendimiento } from "./InicioRendimiento";
import { MetasDelMes } from "./InicioMetas";
import { actualMes, type ActualMes, type Metas } from "@/lib/metas-calculos";
import { useIdioma } from "./Idioma";
import { BotonReintentar, useFalloRed } from "./Conexion";

/** Las rutas que lee Inicio (todas GET, ninguna anota actividad). */
export const FUENTES_INICIO = [
  "/api/brutos",
  "/api/clips",
  "/api/publicaciones",
  "/api/metricas",
  "/api/trabajos",
  "/api/competencia",
  "/api/conexiones",
  "/api/reels",
  "/api/metas",
  "/api/cuentas",
  "/api/galeria",
] as const;

type Clip = { id: string; estado: "sin_versiones" | "con_versiones" | "publicado"; bruto_id?: string };
type Bruto = { id: string; nombre?: string | null; creado_en?: string };
type Publicacion = { id: string; estado: string; publicada_en: string | null; version_id?: string | null; tipo?: string; cuenta_social_id?: string; carrusel_id?: string | null };
/** Lo que da GET /api/metricas; Rendimiento y Metas lo usan si llega. */
type Metrica = { publicacion_id: string; leida_en: string; vistas: number | null } & Partial<Omit<LecturaGrafico, "publicacion_id" | "leida_en" | "vistas">>;
/** `dominio`: los ids del objeto del trabajo (clip_id, bruto_id, estilo_id, validar_estilo_id…), si la API los da. */
type Trabajo = { id: string; tipo: string; estado: string; progreso: number; actualizado_en?: string; resultado?: unknown; dominio?: Record<string, unknown> | null; estilo_nombre?: string | null };
/** Lo que Inicio usa de GET /api/galeria (los vídeos con sus clips originales). */
type BrutoGaleria = { id: string; nombre: string | null; creado_en: string; clips: { id: string; estado: string; ediciones: number }[] };

const activo = (t: Trabajo) => t.estado === "en_cola" || t.estado === "en_curso";

/** H38: «tipo + objeto» de un trabajo, para saber si un fallido se repitió después y salió bien; null si no se sabe el objeto. */
function mismoTrabajo(t: Trabajo): string | null {
  const d = t.dominio;
  if (!d || typeof d !== "object") return null;
  const claves = Object.keys(d).filter((k) => typeof d[k] === "string").sort();
  return claves.length ? `${t.tipo}|${claves.map((k) => `${k}=${d[k] as string}`).join("|")}` : null;
}

/** H38: el fallido no se enseña si el mismo trabajo acabó bien después. */
function arregladoDespues(f: Trabajo, todos: Trabajo[]): boolean {
  const clave = mismoTrabajo(f);
  const cuando = f.actualizado_en ? Date.parse(f.actualizado_en) : NaN;
  if (!clave || !Number.isFinite(cuando)) return false;
  return todos.some((o) => o.estado === "hecho" && mismoTrabajo(o) === clave && !!o.actualizado_en && Date.parse(o.actualizado_en) > cuando);
}

/** Lo leído de cada fuente; null = esa petición falló (y lo que depende de ella no se enseña). */
export interface DatosInicio {
  brutos: Bruto[] | null;
  clips: Clip[] | null;
  publicaciones: Publicacion[] | null;
  /** metricas, competencia y conexiones: ausentes en el Inicio del modo central (allí no se leen). */
  metricas?: Metrica[] | null;
  trabajos: Trabajo[] | null;
  competencia?: { id: string; usuario: string }[] | null;
  conexiones?: { servicio: string; configurada: boolean }[] | null;
  /** Para «Lo mejor del periodo» (miniatura y gancho); opcional: sin él, Rendimiento sale sin miniaturas. */
  reels?: ReelLista[] | null;
  /** Metas del mes (diseño 2026-12-14-metas); null o ausente = no se pudo leer y la tarjeta no sale. */
  metas?: Metas | null;
  /** Cuentas con sus metas diarias (0037) y las versiones listas de cada una (GET /api/cuentas en local). */
  cuentas?: CuentaConMetas[] | null;
  versiones_listas?: Record<string, number> | null;
  /** Los vídeos con sus clips (GET /api/galeria), para los avisos de contenido. */
  galeria?: BrutoGaleria[] | null;
  /** Modo central (GET /api/central/objetivos): si quien mira puede poner metas y si lo publicado hoy es lo último leído (sin red). */
  puede_editar_metas?: boolean;
  objetivos_sin_conexion?: boolean;
  /** El primer error de las lecturas que fallaron (H11); sin él, todo lo que es null es que no llegó el dato. */
  error?: ErrorApi | null;
}

async function leer<T>(ruta: string, campo: string, errores: ErrorApi[]): Promise<T | null> {
  const r = await llamar<Record<string, unknown>>(ruta);
  if (r.error) {
    errores.push(r.error);
    return null;
  }
  const v = campo ? r.datos[campo] : r.datos;
  return v === undefined ? null : (v as T);
}

export async function cargarInicio(): Promise<DatosInicio> {
  const errores: ErrorApi[] = [];
  const leerUna = <T,>(ruta: string, campo: string) => leer<T>(ruta, campo, errores);
  const [brutos, clips, publicaciones, metricas, trabajos, competencia, conexiones, reels, metas, cuentas, galeria] = await Promise.all([
    leerUna<DatosInicio["brutos"]>("/api/brutos", "brutos"),
    leerUna<DatosInicio["clips"]>("/api/clips", "clips"),
    leerUna<DatosInicio["publicaciones"]>("/api/publicaciones", "publicaciones"),
    leerUna<DatosInicio["metricas"]>("/api/metricas", "metricas"),
    leerUna<DatosInicio["trabajos"]>("/api/trabajos", "trabajos"),
    leerUna<DatosInicio["competencia"]>("/api/competencia", "competencia"),
    leerUna<DatosInicio["conexiones"]>("/api/conexiones", "conexiones"),
    leerUna<ReelLista[]>("/api/reels", "reels"),
    leerUna<Metas>("/api/metas", "metas"),
    leerUna<{ cuentas?: CuentaConMetas[]; versiones_listas?: Record<string, number> }>("/api/cuentas", ""),
    leerUna<BrutoGaleria[]>("/api/galeria", "brutos"),
  ]);
  return {
    brutos,
    clips,
    publicaciones,
    metricas,
    trabajos,
    competencia,
    conexiones,
    reels,
    metas,
    cuentas: cuentas?.cuentas ?? null,
    versiones_listas: cuentas?.versiones_listas ?? null,
    galeria,
    error: errores[0] ?? null,
  };
}

/**
 * Modo central (19-dic, opción A): lo mismo que «Lo que toca hoy», «Toca publicar» y «Objetivos de hoy» del local, con las
 * cuentas, sus metas y lo publicado hoy por el equipo de GET /api/central/objetivos (en la zona del navegador).
 */
export async function cargarInicioCentral(): Promise<DatosInicio> {
  const errores: ErrorApi[] = [];
  const leerUna = <T,>(ruta: string, campo: string) => leer<T>(ruta, campo, errores);
  const zona = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  type Objetivos = { cuentas: CuentaConMetas[]; publicaciones: Publicacion[] | null; versiones_listas: Record<string, number>; puede_editar_metas: boolean; sin_conexion: boolean };
  const [brutos, clips, trabajos, galeria, obj] = await Promise.all([
    leerUna<DatosInicio["brutos"]>("/api/brutos", "brutos"),
    leerUna<DatosInicio["clips"]>("/api/clips", "clips"),
    leerUna<DatosInicio["trabajos"]>("/api/trabajos", "trabajos"),
    leerUna<BrutoGaleria[]>("/api/galeria", "brutos"),
    leerUna<Objetivos>(`/api/central/objetivos?zona=${encodeURIComponent(zona)}`, ""),
  ]);
  return {
    brutos,
    clips,
    trabajos,
    galeria,
    // Sin red y sin nada leído antes, las metas salen con 0 hechas y el aviso de que no se pudo leer.
    publicaciones: obj ? (obj.publicaciones ?? []) : null,
    cuentas: obj?.cuentas ?? null,
    versiones_listas: obj?.versiones_listas ?? null,
    puede_editar_metas: obj?.puede_editar_metas,
    objetivos_sin_conexion: obj?.sin_conexion,
    error: errores[0] ?? null,
  };
}

export type PasoInicio = { clave: ClaveTexto; href: string; n?: number };
/** Un trabajo de «Lo que toca hoy» con el vídeo del que es y a dónde lleva (diseño 2026-12-19). */
export type TrabajoInicio = Trabajo & { bruto: BrutoNombre | null; href: string | null };

export interface ResumenInicio {
  trabajos: TrabajoInicio[];
  avisos: AvisoContenido[];
  pasos: PasoInicio[];
  /** Objetivos de hoy por cuenta; null si /api/cuentas o /api/publicaciones fallaron. */
  objetivos: ObjetivoCuenta[] | null;
  toca: TocaPublicar | null;
  /** Modo central: false = sin metas no se ofrece ponerlas (lo hace el admin); true = lo publicado hoy es lo último leído. */
  puedeEditarMetas: boolean;
  objetivosSinConexion: boolean;
  /** H11: el error de lectura, y si «Lo que toca hoy» quedó sin datos por él (allí no se dice «vacío»). */
  error: ErrorApi | null;
  incompleto: { hoy: boolean };
  /** Inicio · Rendimiento (diseño 2026-12-14-inicio-rendimiento): null sin lecturas o si /api/metricas falló. */
  rendimiento: { lecturas: LecturaGrafico[]; publicaciones: PubPeriodo[] | null; reels: ReelLista[] | null; hoy: string } | null;
  /** Metas del mes (diseño 2026-12-14-metas): sale aunque no haya lecturas (para ponerlas); null si /api/metas falló. */
  metas: { metas: Metas; actual: ActualMes; hoy: string } | null;
}

/** H12: un trabajo que falló sigue en «Lo que toca hoy» durante un día, con su mensaje. */
const DIA_MS = 24 * 60 * 60 * 1000;

export function resumenInicio(d: DatosInicio, ahora: Date): ResumenInicio {
  // Lecturas y publicaciones para Rendimiento y Metas (mismo cálculo).
  const lecturas: LecturaGrafico[] = (d.metricas ?? []).map((m, i) => ({
    id: m.id ?? String(i),
    publicacion_id: m.publicacion_id,
    leida_en: m.leida_en,
    vistas: m.vistas,
    likes: m.likes ?? null,
    comentarios: m.comentarios ?? null,
    compartidos: m.compartidos ?? null,
    guardados: m.guardados ?? null,
  }));
  // null si /api/publicaciones falló: «publicadas» sale «—», nunca 0.
  const pubs: PubPeriodo[] | null = d.publicaciones ? d.publicaciones.map((p) => ({ id: p.id, estado: p.estado, version_id: p.version_id ?? null, publicada_en: p.publicada_en })) : null;
  const hoy = diaLocal(ahora.toISOString());

  const objetivos = d.cuentas && d.publicaciones ? objetivosDeHoy(d.cuentas, d.publicaciones.map((p) => ({ ...p, tipo: p.tipo ?? "" })), hoy) : null;
  const toca = objetivos && d.versiones_listas ? tocaPublicar(objetivos, d.versiones_listas) : null;

  const pasos: PasoInicio[] = [];
  const claude = d.conexiones?.find((c) => c.servicio === "claude");
  if (claude && !claude.configurada) pasos.push({ clave: "f6.paso_claude", href: "/ajustes" });
  if (d.brutos && d.brutos.length === 0) pasos.push({ clave: "f6.paso_subir", href: "/videos" });
  // Prueba real 20-dic: se cuentan los clips de la galería (los recortados), no las salidas de ediciones, que también son
  // clips; uno con versiones en cualquiera de sus ediciones ya está hecho.
  const tarjetas = d.galeria?.flatMap((b) => b.clips) ?? null;
  const sinVersiones = tarjetas?.filter((c) => c.estado === "sin_editar" || c.estado === "editado").length ?? 0;
  if (sinVersiones) pasos.push({ clave: sinVersiones === 1 ? "f6.paso_versiones_1" : "f6.paso_versiones", href: "/versiones", n: sinVersiones });
  // Con metas diarias, lo dice «Toca publicar» (decisión 2 del dueño); sin ellas, el paso de siempre.
  const porPublicar = tarjetas?.filter((c) => c.estado === "versiones").length ?? 0;
  if (porPublicar && !objetivos?.length) pasos.push({ clave: porPublicar === 1 ? "f6.paso_publicar_1" : "f6.paso_publicar", href: "/publicar", n: porPublicar });
  if (d.competencia && d.competencia.length === 0) pasos.push({ clave: "f6.paso_competencia", href: "/competencia" });

  const brutos = (d.brutos ?? []).map((b) => ({ id: b.id, nombre: b.nombre ?? null, creado_en: b.creado_en ?? "" }));
  return {
    trabajos: (d.trabajos ?? [])
      .filter(
        (t, _i, todos) =>
          activo(t) || (t.estado === "fallido" && !!t.actualizado_en && Date.parse(t.actualizado_en) >= ahora.getTime() - DIA_MS && !arregladoDespues(t, todos)),
      )
      // El que está en marcha, primero; los demás, en el orden de la API (sort es estable).
      .sort((a, b) => Number(b.estado === "en_curso") - Number(a.estado === "en_curso"))
      .map((t) => {
        const { bruto, href } = destinoTrabajo(t, brutos, d.clips ?? []);
        return { ...t, bruto: bruto ? { nombre: bruto.nombre, creado_en: bruto.creado_en } : null, href };
      }),
    avisos: avisosContenido(d.galeria ?? []),
    pasos,
    objetivos,
    toca,
    puedeEditarMetas: d.puede_editar_metas ?? true,
    objetivosSinConexion: !!d.objetivos_sin_conexion,
    error: d.error ?? null,
    incompleto: { hoy: !!d.error && [d.trabajos, d.conexiones, d.brutos, d.clips, d.competencia, d.cuentas, d.publicaciones].some((x) => x === null) },
    rendimiento: lecturas.length ? { lecturas, publicaciones: pubs, reels: d.reels ?? null, hoy } : null,
    metas: d.metas ? { metas: d.metas, actual: actualMes({ lecturas, publicaciones: pubs, hoy }), hoy } : null,
  };
}

const TIPO_TRABAJO: Record<string, ClaveTexto> = {
  descargar: "f6.trabajo_descargar",
  transcribir: "f6.trabajo_transcribir",
  recortar: "f6.trabajo_recortar",
  versiones: "f6.trabajo_versiones",
  reelkit: "f6.trabajo_reelkit",
  paginas: "pag.trabajo",
};

/** H38: el nombre del trabajo según lo que hace; validar un estilo y transcribir su muestra no son «Editando»/«Transcribiendo» un vídeo. */
export function rotuloTrabajo(tr: Pick<Trabajo, "tipo" | "dominio">): ClaveTexto {
  const d = tr.dominio ?? {};
  if (tr.tipo === "reelkit" && typeof d.validar_estilo_id === "string") return "a5.act.estilo_validar";
  if (tr.tipo === "transcribir" && typeof d.estilo_id === "string") return "a5.act.estilo_transcribir";
  return TIPO_TRABAJO[tr.tipo] ?? "f6.trabajo_otro";
}

/** H11: no se pudo leer (la app no responde o no hay red). Con Reintentar, que vuelve a leer una sola vez al pulsarlo. */
function AvisoLectura({ error, reintentar }: { error: ErrorApi | null; reintentar?: () => void }) {
  const { t } = useIdioma();
  const falloRed = useFalloRed();
  const { texto } = falloRed(error, t("app.error_red"));
  return (
    <div role="alert" className="aviso-caja mt-3 flex flex-wrap items-center gap-3">
      <span className="flex-1">{texto}</span>
      {reintentar && <BotonReintentar alPulsar={reintentar} />}
    </div>
  );
}

const ENLACE = "hover:text-[var(--primario)] hover:underline";

/** «2 Trial Reels», «1 Reel normal». */
function useCuantos() {
  const { t } = useIdioma();
  return (n: number, tipo: TipoPub) => `${n} ${t(n === 1 ? (`ini.hoy_${tipo}_1` as const) : (`ini.hoy_${tipo}` as const))}`;
}

function TocaPublicarVista({ toca }: { toca: TocaPublicar }) {
  const { t } = useIdioma();
  const cuantos = useCuantos();
  return (
    <section className="tarjeta vidrio" aria-labelledby="inicio-toca">
      <h2 id="inicio-toca" className="titulo-seccion">{t("ini.hoy_toca")}</h2>
      {toca.estado === "cumplidas" ? (
        <p className="mt-2 flex items-center gap-2"><CircleCheck className="text-[var(--ok)]" aria-hidden="true" />{t("ini.hoy_cumplidas")}</p>
      ) : toca.estado === "sin_versiones" ? (
        <div className="fila mt-2">
          <span className="sub flex-1">{t("ini.hoy_sin_versiones")}</span>
          <Link href="/versiones" className="btn btn-borde btn-peq">{t("ini.hoy_crear_versiones")}</Link>
        </div>
      ) : (
        <ul className="mt-2 flex flex-col gap-2">
          {toca.filas.map((f) => (
            <li key={`${f.cuenta_id}-${f.tipo}`} className="fila">
              <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                {t(f.faltan === 1 ? "ini.hoy_toca_fila_1" : "ini.hoy_toca_fila", {
                  usuario: f.usuario,
                  cuantas: cuantos(f.faltan, f.tipo),
                  versiones: f.versiones === 1 ? t("ini.hoy_versiones_listas_1") : t("ini.hoy_versiones_listas", { n: f.versiones }),
                })}
              </span>
              <Link href={f.href} className="btn btn-primario btn-peq" aria-label={t("ini.hoy_publicar_en", { tipo: t(`ini.hoy_${f.tipo}`), usuario: f.usuario })}>
                <Send aria-hidden="true" />
                {t("ini.hoy_publicar")}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function ObjetivosVista({ objetivos, puedeEditar, sinConexion }: { objetivos: ObjetivoCuenta[]; puedeEditar: boolean; sinConexion: boolean }) {
  const { t, idioma } = useIdioma();
  const cuantos = useCuantos();
  const hora = (iso: string) => new Date(iso).toLocaleTimeString(localDe(idioma), { hour: "2-digit", minute: "2-digit" });
  return (
    <section className="tarjeta vidrio" aria-labelledby="inicio-objetivos">
      <h2 id="inicio-objetivos" className="titulo-seccion">{t("ini.hoy_objetivos")}</h2>
      {sinConexion && objetivos.length > 0 && (
        <p role="status" className="aviso-caja mt-2">{t("ini.hoy_obj_sin_red")}</p>
      )}
      {objetivos.length === 0 ? (
        puedeEditar ? (
          <div className="fila mt-2">
            <p className="vacio flex-1">{t("ini.hoy_obj_vacio")}</p>
            <Link href="/cuentas" className="btn btn-borde btn-peq">{t("ini.hoy_obj_poner")}</Link>
          </div>
        ) : (
          <p className="vacio mt-2">{t("ini.hoy_obj_sin_permiso")}</p>
        )
      ) : (
        <ul className="mt-2 flex flex-col">
          {objetivos.map((o) => {
            const falta = o.metas.filter((m) => m.hechas < m.meta).map((m) => cuantos(m.meta - m.hechas, m.tipo));
            return (
              <li key={o.cuenta_id} className="border-b border-[var(--borde)] py-2 last:border-b-0" data-objetivo={o.cumplida ? "cumplido" : "pendiente"}>
                <details>
                  <summary className="cursor-pointer">
                    <span className={o.cumplida ? "line-through opacity-70" : "font-semibold"}>
                      @{o.usuario} · {o.metas.map((m) => t("ini.hoy_obj_meta", { hechas: m.hechas, meta: m.meta, tipo: t(`ini.hoy_${m.tipo}`) })).join(" · ")}
                    </span>
                    {o.cumplida && <span className="chip ok ml-2">{t("ini.hoy_obj_cumplida")}</span>}
                  </summary>
                  <div className="sub mt-2 flex flex-col gap-1 pl-4">
                    <b>{t("ini.hoy_obj_publicado")}</b>
                    {o.publicadas.length === 0 ? (
                      <span>{t("ini.hoy_obj_nada")}</span>
                    ) : (
                      <ul>
                        {o.publicadas.map((p) => (
                          <li key={p.id}>{`${hora(p.publicada_en!)} · ${t(p.tipo === "trial" ? "ini.hoy_trial_1" : "ini.hoy_normal_1")}`}</li>
                        ))}
                      </ul>
                    )}
                    <span>{falta.length ? t("ini.hoy_obj_falta", { lista: falta.join(", ") }) : t("ini.hoy_obj_nada_falta")}</span>
                  </div>
                </details>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

export function InicioVista({ resumen, reintentar }: { resumen: ResumenInicio; reintentar?: () => void }) {
  const { t } = useIdioma();
  return (
    <>
      <h1 className="sr-only">{t("nav.bienvenida")}</h1>
      <BloquesHoy resumen={resumen} reintentar={reintentar} />
      {(resumen.rendimiento || resumen.metas) && (
        <details className="mas-datos flex flex-col gap-4">
          <summary className="tarjeta vidrio cursor-pointer font-semibold">{t("ini.hoy_mas_datos")}</summary>
          <div className="mt-4 flex flex-col gap-4">
            {resumen.rendimiento && <Rendimiento {...resumen.rendimiento} />}
            {/* La key rehace el estado local si las metas guardadas cambian (otra pestaña, recarga). */}
            {resumen.metas && <MetasDelMes key={JSON.stringify(resumen.metas.metas)} {...resumen.metas} />}
          </div>
        </details>
      )}
    </>
  );
}

/** «Lo que toca hoy», «Toca publicar» y «Objetivos de hoy»: el Inicio local y, arriba, el del modo central. */
export function BloquesHoy({ resumen, reintentar }: { resumen: ResumenInicio; reintentar?: () => void }) {
  const { t, idioma } = useIdioma();
  const { trabajos, avisos, pasos, error, incompleto } = resumen;
  const video = (b: BrutoNombre) => nombreBruto(b, idioma, t("v2.bruto_sin_nombre"));
  const nombreTrabajo = (tr: TrabajoInicio) => {
    const base = tr.bruto ? t("ini.hoy_trabajo_de", { trabajo: t(rotuloTrabajo(tr)), video: video(tr.bruto) }) : t(rotuloTrabajo(tr));
    // Prueba real 20-dic: varias ediciones del mismo vídeo solo se distinguen por su estilo.
    return tr.tipo === "reelkit" && tr.estilo_nombre ? `${base} · ${tr.estilo_nombre}` : base;
  };
  const conEnlace = (href: string | null, texto: string, clase = "font-semibold") =>
    href ? <Link href={href} className={`${clase} ${ENLACE}`}>{texto}</Link> : <span className={clase}>{texto}</span>;

  return (
    <>
      <section className="tarjeta vidrio" aria-labelledby="inicio-hoy">
        <h2 id="inicio-hoy" className="titulo-seccion">{t("f6.hoy")}</h2>
        {trabajos.length > 0 && (
          <ul className="mt-3 flex flex-col gap-3">
            {trabajos.map((tr) => {
              // La API da el progreso entre 0 y 1 (lib/cola.ts); aquí se pinta en %.
              const pct = Math.round(Math.min(Math.max(Number.isFinite(tr.progreso) ? tr.progreso : 0, 0), 1) * 100);
              const nombre = nombreTrabajo(tr);
              if (tr.estado === "fallido") {
                const mensaje = errorDeResultado(tr.resultado, idioma);
                return (
                  <li key={tr.id}>
                    <div className="fila">
                      {conEnlace(tr.href, nombre)}
                      <span className="chip mal">{t("trabajo.fallido")}</span>
                    </div>
                    {mensaje && <p className="sub mt-1">{mensaje}</p>}
                  </li>
                );
              }
              return (
                <li key={tr.id}>
                  <div className="fila">
                    {conEnlace(tr.href, nombre)}
                    <span className={`chip ${tr.estado === "en_curso" ? "" : "gris"}`}>{t(tr.estado === "en_curso" ? "f6.en_curso" : "f6.en_cola")}</span>
                    <span className="sp" />
                    <span className="sub">{pct} %</span>
                  </div>
                  <div className="prog" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={nombre}>
                    <i style={{ width: `${pct}%` }} />
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        {avisos.length > 0 && (
          <ul className="mt-3 flex flex-col gap-2">
            {avisos.map((a) => {
              const clave = a.tipo === "ediciones" ? (a.n === 1 ? "ini.hoy_aviso_ediciones_1" : "ini.hoy_aviso_ediciones") : a.n === 1 ? "ini.hoy_aviso_versiones_1" : "ini.hoy_aviso_versiones";
              return <li key={`${a.tipo}-${a.href}`}>{conEnlace(a.href, t(clave, { video: video(a.bruto), n: a.n }), "")}</li>;
            })}
          </ul>
        )}
        {pasos.length > 0 ? (
          <ol className="pasos mt-3">
            {pasos.map((p, i) => (
              <li key={p.clave} className={`paso${i === 0 ? " va" : ""}`}>
                <i aria-hidden="true">{i + 1}</i>
                <Link href={p.href} className={ENLACE}>
                  {t(p.clave, { n: p.n ?? 0 })}
                </Link>
              </li>
            ))}
          </ol>
        ) : (
          trabajos.length === 0 && avisos.length === 0 && !incompleto.hoy && <p className="sub mt-2">{t("f6.al_dia")}</p>
        )}
        {incompleto.hoy && <AvisoLectura error={error} reintentar={reintentar} />}
      </section>
      {resumen.toca && resumen.toca.estado !== "sin_metas" && <TocaPublicarVista toca={resumen.toca} />}
      {resumen.objetivos && <ObjetivosVista objetivos={resumen.objetivos} puedeEditar={resumen.puedeEditarMetas} sinConexion={resumen.objetivosSinConexion} />}
    </>
  );
}

/**
 * Comprueba la sesión y lee con `cargar` (si la API dice que no hay sesión, a la entrada); mientras haya trabajos activos,
 * relee la cola cada 5 s. Lo usan Inicio (local) e InicioHoyCentral.
 */
function useDatosInicio(cargar: () => Promise<DatosInicio>) {
  const router = useRouter();
  const [datos, setDatos] = useState<DatosInicio | null>(null);
  const [falloSesion, setFalloSesion] = useState<ErrorApi | null>(null);
  const [vuelta, setVuelta] = useState(0);
  const reintentar = useCallback(() => {
    setFalloSesion(null);
    setDatos(null);
    setVuelta((n) => n + 1);
  }, []);

  useEffect(() => {
    let vivo = true;
    void (async () => {
      const s = await llamar<{ sesion_abierta: boolean }>("/api/sesion");
      if (!vivo) return;
      // H11: que la API no responda no es «no hay sesión»: se avisa y se puede reintentar.
      if (s.error) return setFalloSesion(s.error);
      if (!s.datos.sesion_abierta) return router.replace("/bienvenida");
      const d = await cargar();
      if (vivo) setDatos(d);
    })();
    return () => {
      vivo = false;
    };
  }, [router, vuelta, cargar]);

  // Diseño 2026-12-19: mientras haya trabajos activos, se relee la cola cada 5 s; al acabar el último, todo Inicio una vez
  // (las ediciones y versiones nuevas cambian los avisos y «Toca publicar»).
  const hayActivos = !!datos?.trabajos?.some(activo);
  useEffect(() => {
    if (!hayActivos) return;
    let vivo = true;
    const reloj = setInterval(() => {
      void (async () => {
        const r = await llamar<{ trabajos: Trabajo[] }>("/api/trabajos");
        if (!vivo || r.error) return;
        if (r.datos.trabajos.some(activo)) return setDatos((d) => (d ? { ...d, trabajos: r.datos.trabajos } : d));
        const todo = await cargar();
        if (vivo) setDatos(todo);
      })();
    }, 5000);
    return () => {
      vivo = false;
      clearInterval(reloj);
    };
  }, [hayActivos, cargar]);
  return { datos, falloSesion, reintentar };
}

function Esqueleto() {
  const { t } = useIdioma();
  return (
    <div aria-busy="true" aria-label={t("app.cargando")} className="contents">
      <div className="esqueleto h-[118px]" />
      <div className="esqueleto h-[118px]" />
      <div className="esqueleto h-[260px]" />
    </div>
  );
}

/** Pantalla Inicio: comprueba la sesión, lee los datos y los pinta; si la API dice que no hay sesión, a la entrada. */
export function Inicio() {
  const { t } = useIdioma();
  const { datos, falloSesion, reintentar } = useDatosInicio(cargarInicio);

  if (falloSesion)
    return (
      <>
        <h1 className="sr-only">{t("nav.bienvenida")}</h1>
        <AvisoLectura error={falloSesion} reintentar={reintentar} />
      </>
    );
  if (!datos)
    return (
      <>
        <h1 className="sr-only">{t("nav.bienvenida")}</h1>
        <Esqueleto />
      </>
    );
  return <InicioVista resumen={resumenInicio(datos, new Date())} reintentar={reintentar} />;
}

/** Modo central: los bloques de hoy, arriba en HoyClipper e InicioEquipo (el clipper, solo sus cuentas asignadas). */
export function InicioHoyCentral() {
  const { t } = useIdioma();
  const { datos, falloSesion, reintentar } = useDatosInicio(cargarInicioCentral);
  return (
    <>
      {/* QA: el <h1> de la pantalla, como en el Inicio local (el título se ve en la cabecera). */}
      <h1 className="sr-only">{t("nav.bienvenida")}</h1>
      {falloSesion ? (
        <AvisoLectura error={falloSesion} reintentar={reintentar} />
      ) : !datos ? (
        <Esqueleto />
      ) : (
        <BloquesHoy resumen={resumenInicio(datos, new Date())} reintentar={reintentar} />
      )}
    </>
  );
}
