"use client";
// Pantalla Reels (diseño 2026-12-14-pantalla-reels), inspirada en la pestaña Reels de Arko: KPI, dispersión vistas ×
// engagement, mapa de calor de cuándo publicas y rejilla de tarjetas con ×N vs tu media. Un null nunca se pinta como 0.
import { useMemo, useState } from "react";
import Link from "next/link";
import { Area, AreaChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Scatter, ScatterChart, Tooltip, XAxis, YAxis } from "recharts";
import { ChartColumn, Eye, Film, Heart, Medal, Send } from "lucide-react";
import { useIdioma } from "./Idioma";
import { useCarga } from "./useCarga";
import { AvisoFallo } from "./Estados";
import { PosterReel } from "./PosterReel";
import { Kpi } from "./CMetricas";
import { textoVsMedia } from "./CGraficosMetricas";
import { formatoMetrica } from "@/lib/publicar-ui";
import { conVsMedia, cuantosTriplican, filtrarOrdenar, mapaCalor, resumenReels, topReels, type FiltroTipo, type OrdenReels, type ReelCalculado, type ReelLista } from "@/lib/reels-calculos";
import type { ClaveTexto } from "@/i18n/textos";
import { miniSeries } from "@/lib/metricas-mas";
import type { LecturaGrafico } from "@/lib/metricas-graficos";
import { compacto, conteoCompacto, EJE, localDe, numero, porcentaje } from "@/lib/formato-graficos";

const FILTROS: FiltroTipo[] = ["todos", "trial", "normal"];
const ORDENES: OrdenReels[] = ["recientes", "vistas", "engagement", "vs_media", "tiron"];

/** Color de la insignia ×N: verde desde ×1,5, rojo hasta ×0,67, neutra en medio o sin dato. */
export function claseVsMedia(vs: number | null): "ok" | "mal" | "gris" {
  if (vs === null) return "gris";
  if (vs >= 1.5) return "ok";
  if (vs <= 0.67) return "mal";
  return "gris";
}

function Dispersion({ reels }: { reels: ReelCalculado[] }) {
  const { t, idioma } = useIdioma();
  const puntos = reels.filter((x): x is ReelCalculado & { vistas: number; engagement: number } => x.vistas !== null && x.engagement !== null);
  const mediaV = puntos.length ? puntos.reduce((s, x) => s + x.vistas, 0) / puntos.length : 0;
  const mediaE = puntos.length ? puntos.reduce((s, x) => s + x.engagement, 0) / puntos.length : 0;
  return (
    <div className="vidrio tarjeta" role="region" aria-labelledby="titulo-rl-disp">
      <h2 id="titulo-rl-disp" className="text-base font-bold">{t("rl.disp_titulo")}</h2>
      <p className="sub mt-1">{t("rl.disp_sub")}</p>
      {puntos.length < 2 ? (
        <p className="vacio !py-8">{t("rl.disp_pocos")}</p>
      ) : (
        <div className="mt-4 h-[260px]" role="img" aria-label={t("rl.disp_aria", { n: puntos.length, media: numero(Math.round(mediaV), idioma) ?? "—" })}>
          <ResponsiveContainer width="100%" height="100%">
            <ScatterChart margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--borde)" />
              <XAxis type="number" dataKey="vistas" name={t("c.met_col_vistas")} tickFormatter={(n: number) => compacto(n, idioma)} axisLine={false} tickLine={false} tick={EJE} />
              <YAxis type="number" dataKey="engagement" tickFormatter={(n: number) => porcentaje(n, idioma)} axisLine={false} tickLine={false} tick={EJE} width={48} />
              <ReferenceLine x={mediaV} stroke="var(--borde-fuerte)" strokeDasharray="4 4" />
              <ReferenceLine y={mediaE} stroke="var(--borde-fuerte)" strokeDasharray="4 4" />
              <Tooltip
                cursor={{ strokeDasharray: "3 3", stroke: "var(--borde-fuerte)" }}
                content={({ active, payload }) => {
                  const x = active ? (payload?.[0]?.payload as ReelCalculado | undefined) : undefined;
                  if (!x) return null;
                  return (
                    <div className="vidrio max-w-[240px] rounded-xl border border-[var(--borde)] px-3 py-2 text-[12px]">
                      <p className="font-semibold [overflow-wrap:anywhere]">{x.gancho ?? t("rl.sin_gancho")}</p>
                      <p>{numero(x.vistas, idioma)} {t("rl.vistas")}{x.vsMedia !== null && ` · ${textoVsMedia(x.vsMedia, idioma)}`}</p>
                      {x.engagement !== null && <p>{t("f5.graf_engagement")}: {porcentaje(x.engagement, idioma)}</p>}
                    </div>
                  );
                }}
              />
              <Scatter data={puntos} fill="var(--primario)" fillOpacity={0.75} />
            </ScatterChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}

function MapaCalor({ reels }: { reels: ReelCalculado[] }) {
  const { t, idioma } = useIdioma();
  const mapa = mapaCalor(reels);
  const max = Math.max(0, ...mapa.flat().map((c) => c.vistas_media ?? 0));
  return (
    <div className="vidrio tarjeta" role="region" aria-labelledby="titulo-rl-calor">
      <h2 id="titulo-rl-calor" className="text-base font-bold">{t("rl.calor_titulo")}</h2>
      <p className="sub mt-1">{t("rl.calor_sub")}</p>
      <div className="relative mt-4 overflow-x-auto">
        <table className="calor w-full">
          <thead>
            <tr>
              <th scope="col" className="sr-only">{t("rl.calor_dia")}</th>
              {[0, 1, 2, 3].map((f) => <th key={f} scope="col" className="text-[11px] font-semibold text-[var(--texto-3)]">{t(`rl.franja_${f}` as ClaveTexto)}</th>)}
            </tr>
          </thead>
          <tbody>
            {mapa.map((fila, d) => (
              <tr key={d}>
                <th scope="row" className="pr-1 text-left text-[11px] font-semibold text-[var(--texto-3)]">{t(`rl.dia_${d}` as ClaveTexto)}</th>
                {fila.map((c, f) => {
                  const texto = c.reels === 0 ? t("rl.calor_vacia") : c.vistas_media === null ? t("rl.calor_casilla_sin", { n: c.reels }) : t("rl.calor_casilla", { n: c.reels, vistas: numero(Math.round(c.vistas_media), idioma) ?? "—" });
                  // Del 12 % al 70 % de --primario: con --texto encima el contraste queda ≥ 5:1 en claro y en oscuro.
                  const fuerza = c.vistas_media !== null && max > 0 ? 0.12 + 0.58 * (c.vistas_media / max) : 0;
                  return (
                    <td key={f} title={texto} className="h-8 rounded-lg p-0 text-center text-[11px] font-semibold tabular-nums" style={{ background: c.reels === 0 ? "var(--panel-2)" : `color-mix(in srgb, var(--primario) ${Math.round(fuerza * 100)}%, var(--panel-2))`, color: c.reels === 0 ? "var(--texto-2)" : "var(--texto)" }}>
                      <span className="sr-only">{texto}</span>
                      <span aria-hidden="true">{c.vistas_media !== null ? conteoCompacto(c.vistas_media, idioma) : c.reels > 0 ? "·" : ""}</span>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

const TOP = 5;

/**
 * Top 5 por vistas (capa visual tipo Arko, diseño 2026-12-14-capa-visual-arko): lista ordenada con portada, barra
 * proporcional al primero y ×media; en la cabecera, cuántos reels triplican tu media. Es una lista, no un dibujo.
 */
function TopReels({ reels }: { reels: ReelCalculado[] }) {
  const { t, idioma } = useIdioma();
  const top = topReels(reels, TOP);
  if (!top.length) return null;
  const triplican = cuantosTriplican(reels);
  return (
    <div className="vidrio tarjeta" role="region" aria-labelledby="titulo-rl-top">
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-[min(100%,16rem)] flex-1">
          <h2 id="titulo-rl-top" className="flex items-center gap-2 text-base font-bold"><Medal className="i14" />{t("rl.top_titulo")}</h2>
          <p className="sub mt-1">{t("rl.top_sub")}</p>
        </div>
        {triplican !== null && (
          <span className={`chip ${triplican > 0 ? "ok" : "gris"}`}>
            {triplican === 0 ? t("rl.top_triplican_0") : triplican === 1 ? t("rl.top_triplican_1") : t("rl.top_triplican", { n: triplican })}
          </span>
        )}
      </div>
      <ol className="mt-4 flex flex-col gap-3">
        {top.map((x, i) => (
          <li key={x.id} className="flex items-center gap-3">
            <span className={`w-5 flex-none text-center text-[13px] font-bold tabular-nums ${i === 0 ? "text-[var(--primario)]" : "text-[var(--texto-3)]"}`}>{i + 1}</span>
            <PosterReel versionId={x.version_id} className="h-[48px] w-[27px] rounded-md" />
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline gap-2">
                <p className="min-w-0 flex-1 truncate text-[13px] font-semibold">{x.gancho ?? <span className="sub">{t("rl.sin_gancho")}</span>}</p>
                <b className="tabular-nums text-[13px]">{numero(x.vistas, idioma)}</b>
                {x.vsMedia !== null && <span className={`chip ${claseVsMedia(x.vsMedia)}`} aria-label={t("rl.vs_media_aria", { n: textoVsMedia(x.vsMedia, idioma) })}>{textoVsMedia(x.vsMedia, idioma)}</span>}
              </div>
              <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-[var(--panel-2)]" aria-hidden="true">
                <div className="h-full rounded-full" style={{ width: `${Math.max(2, Math.round(x.fraccion * 100))}%`, background: "linear-gradient(90deg, var(--primario), var(--primario-2))" }} />
              </div>
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}

/** Mini gráfica de la tarjeta (como las de Arko): vistas acumuladas por día. Decorativa: las cifras ya están al lado. */
function MiniGrafica({ serie }: { serie: { dia: string; valor: number }[] }) {
  if (serie.length < 2) return null;
  return (
    <div className="h-7 w-full" aria-hidden="true" data-mini-grafica>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={serie} margin={{ top: 2, right: 0, left: 0, bottom: 2 }}>
          <Area type="monotone" dataKey="valor" stroke="var(--primario)" strokeWidth={1.5} fill="var(--primario)" fillOpacity={0.12} dot={false} isAnimationActive={false} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

function Tarjeta({ x, serie }: { x: ReelCalculado; serie?: { dia: string; valor: number }[] }) {
  const { t, idioma } = useIdioma();
  const fecha = x.publicada_en ? new Date(x.publicada_en).toLocaleString(localDe(idioma), { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "—";
  const dur = x.duracion_s !== null ? `${Math.round(x.duracion_s)} s` : null;
  return (
    <li className="vidrio tarjeta flex gap-3 !p-3">
      <PosterReel versionId={x.version_id} className="h-[112px] w-[63px] rounded-lg" />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <p className="line-clamp-2 font-semibold [overflow-wrap:anywhere]">{x.gancho ?? <span className="sub">{t("rl.sin_gancho")}</span>}</p>
        <div className="flex flex-wrap gap-1">
          <span className={`chip ${x.tipo === "trial" ? "morado" : ""}`}>{t(x.tipo === "trial" ? "rl.chip_trial" : "rl.chip_normal")}</span>
          {x.estilo && <span className="chip gris">{x.estilo}</span>}
          {x.retirada_en && <span className="chip aviso">{t("rl.chip_retirada")}</span>}
        </div>
        {x.vistas === null ? (
          <p className="sub mt-auto">{t("rl.sin_lecturas")}</p>
        ) : (
          <p className="mt-auto flex flex-wrap items-center gap-x-2 gap-y-1">
            <b className="tabular-nums">{numero(x.vistas, idioma)}</b><span className="sub">{t("rl.vistas")}</span>
            {x.vsMedia !== null && <span className={`chip ${claseVsMedia(x.vsMedia)}`} aria-label={t("rl.vs_media_aria", { n: textoVsMedia(x.vsMedia, idioma) })}>{textoVsMedia(x.vsMedia, idioma)}</span>}
            {x.outlier !== null && <span data-outlier className="chip gris" title={t("v2.b4.outlier_ayuda", { n: x.outlier })}>{t("v2.b4.outlier", { n: x.outlier })}</span>}
            {x.engagement !== null && <span className="sub">{porcentaje(x.engagement, idioma)} {t("rl.eng_corto")}</span>}
            {x.tiron !== null && x.tiron > 0 && <span className="chip">{t("rl.tiron", { n: numero(x.tiron, idioma) })}</span>}
          </p>
        )}
        {serie && <MiniGrafica serie={serie} />}
        <p className="sub text-[12px]">{fecha}{dur && ` · ${dur}`}{x.cuenta && ` · @${x.cuenta}`}</p>
      </div>
    </li>
  );
}

/** La pantalla con los datos ya cargados (separada para probarla sin red). */
/** `lecturas` (opcional): todas las lecturas, para la mini gráfica de cada tarjeta; sin ellas no sale. */
export function ReelsVista({ reels, ahora, lecturas }: { reels: ReelLista[]; ahora: Date; lecturas?: LecturaGrafico[] }) {
  const { t, idioma } = useIdioma();
  const [tipo, setTipo] = useState<FiltroTipo>("todos");
  const [orden, setOrden] = useState<OrdenReels>("recientes");
  const calculados = useMemo(() => conVsMedia(reels, ahora), [reels, ahora]);
  const series = useMemo(() => (lecturas ? miniSeries(lecturas) : undefined), [lecturas]);
  if (!reels.length) {
    return (
      <div className="vidrio tarjeta">
        <p className="vacio">{t("rl.vacio")}</p>
        <p className="text-center"><Link className="btn btn-primario" href="/publicar"><Send />{t("rl.ir_publicar")}</Link></p>
      </div>
    );
  }
  const res = resumenReels(calculados);
  const num = (n: number | null) => numero(n, idioma);
  const lista = filtrarOrdenar(calculados, tipo, orden);
  return (
    <>
      <div className="rejilla g4" role="group" aria-label={t("rl.resumen")}>
        <Kpi icono={Film} rotulo={t("rl.kpi_reels")} valor={num(res.reels)} nota={t("rl.kpi_reels_nota")} />
        <Kpi icono={Eye} rotulo={t("rl.kpi_vistas")} valor={num(res.vistas_total)} nota={t("rl.kpi_vistas_nota")} />
        <Kpi icono={ChartColumn} rotulo={t("rl.kpi_media")} valor={num(res.vistas_media)} nota={t("rl.kpi_media_nota")} />
        <Kpi icono={Heart} rotulo={t("rl.kpi_eng")} valor={res.engagement_medio === null ? "—" : porcentaje(res.engagement_medio, idioma)} nota={t("rl.kpi_eng_nota")} />
      </div>
      <div className="rejilla g2">
        <Dispersion reels={calculados} />
        <MapaCalor reels={calculados} />
      </div>
      <TopReels reels={calculados} />
      <div className="vidrio tarjeta" role="region" aria-labelledby="titulo-rl-lista">
        <div className="flex flex-wrap items-end gap-3">
          <h2 id="titulo-rl-lista" className="text-base font-bold">{t("rl.lista_titulo")}</h2>
          <span className="sp flex-1" />
          <div className="pestanas" role="group" aria-label={t("rl.filtro")}>
            {FILTROS.map((f) => (
              <button key={f} type="button" aria-pressed={f === tipo} className={f === tipo ? "on" : undefined} onClick={() => setTipo(f)}>{t(`rl.filtro_${f}` as ClaveTexto)}</button>
            ))}
          </div>
          <label className="flex flex-col gap-1">
            <span className="text-[12px] font-semibold text-[var(--texto-2)]">{t("rl.orden")}</span>
            <select value={orden} onChange={(e) => setOrden(e.target.value as OrdenReels)}>
              {ORDENES.map((o) => <option key={o} value={o}>{t(`rl.orden_${o}` as ClaveTexto)}</option>)}
            </select>
          </label>
        </div>
        {lista.length === 0 ? (
          <p className="vacio !py-8">{t("rl.ninguno_filtro")}</p>
        ) : (
          <ul className="rejilla g3 mt-4">{lista.map((x) => <Tarjeta key={x.id} x={x} serie={series ? (series.get(x.id) ?? []) : undefined} />)}</ul>
        )}
      </div>
    </>
  );
}

export function CReels() {
  const { t } = useIdioma();
  const reels = useCarga<{ reels: ReelLista[] }>("/api/reels");
  // Las lecturas son solo para las mini gráficas: si fallan, la pantalla sale igual, sin ellas.
  const metricas = useCarga<{ metricas: LecturaGrafico[] }>("/api/metricas");
  const [ahora] = useState(() => new Date());
  return (
    <section className="entra flex flex-col gap-4" aria-labelledby="titulo-pantalla">
      <div>
        {/* El título se ve en la cabecera azul: aquí solo para lectores de pantalla. */}
        <h1 id="titulo-pantalla" className="sr-only">{t("rl.titulo")}</h1>
        <p className="sub">{t("rl.sub")}</p>
      </div>
      {reels.carga.cargando ? (
        <>
          <span className="sr-only" role="status">{t("app.cargando")}</span>
          <div className="rejilla g4" aria-hidden="true">{[0, 1, 2, 3].map((i) => <div key={i} className="esqueleto h-[110px]" />)}</div>
          <div className="rejilla g2" aria-hidden="true"><div className="esqueleto h-[320px]" /><div className="esqueleto h-[320px]" /></div>
        </>
      ) : reels.carga.fallo ? (
        <AvisoFallo tipo={reels.carga.fallo} reintentar={reels.recargar} />
      ) : (
        <ReelsVista reels={reels.carga.datos.reels} ahora={ahora} lecturas={metricas.carga.cargando || metricas.carga.fallo ? undefined : metricas.carga.datos.metricas} />
      )}
    </section>
  );
}
