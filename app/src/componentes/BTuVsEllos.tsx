"use client";
// «Tú vs Ellos» en Competencia (diseño 2026-12-14-tu-vs-ellos-y-progreso-marca), inspirado en el «Yo vs Ellos» de Arko:
// tus reels de 90 días frente a los vídeos ya leídos de la competencia (todas las cuentas o una). Dos barras por fila,
// escaladas al mayor; la diferencia solo en vistas medias y mejor reel. Sin dato: «—» y sin barra, nunca 0.
import { useMemo, useState } from "react";
import { FileText, Swords } from "lucide-react";
import { useIdioma } from "./Idioma";
import { useCarga } from "./useCarga";
import { AvisoFallo } from "./Estados";
import { sugerenciasGancho, type TipoGancho } from "@/lib/ganchos-calculos";
import type { DatosGanchos } from "./BGanchos";
import { compararLados, ladoSuyo, ladoTuyo, type FilaComparada } from "@/lib/tu-vs-ellos";
import { minutosSegundos } from "@/lib/pantallas-b";
import type { ClaveTexto } from "@/i18n/textos";
import { conteoCompacto, porcentaje } from "@/lib/formato-graficos";

interface ReelTuyo { vistas: number | null; publicada_en: string | null; duracion_s: number | null }
interface VideoSuyo { cuenta_competencia_id: string; vistas: number | null; duracion_s: number | null }
interface CuentaSuya { id: string; usuario: string }

const ROTULO: Record<FilaComparada["clave"], ClaveTexto> = { media: "tve.media", mejor: "tve.mejor", duracion: "tve.duracion", n: "tve.n" };

// Las 3 celdas de una barra van directas en la rejilla de su fila (FILA): las dos barras comparten columnas, así que
// sus pistas miden lo mismo y se comparan bien, y la columna del valor crece con el número más largo («1.382.967»)
// en vez de dejarlo salir 4 px de un ancho fijo (`w-16`), que hacía la fila, el <li> y el <ul> más anchos que su caja.
const FILA = "grid grid-cols-[3rem_minmax(0,1fr)_5rem] items-center gap-x-2 gap-y-1.5";

function Barra({ quien, ancho, texto, color }: { quien: string; ancho: number | null; texto: string; color: string }) {
  return (
    <>
      <span className="text-[11px] font-semibold text-[var(--texto-3)]">{quien}</span>
      <div className="h-5 overflow-hidden rounded-md bg-[var(--panel-2)]">
        {ancho !== null && <div className="h-full rounded-md" style={{ width: `${Math.max(ancho * 100, 3)}%`, background: color }} />}
      </div>
      <span className="whitespace-nowrap text-right text-[13px] font-semibold tabular-nums">{texto}</span>
    </>
  );
}

interface Sugerencia { tipo: TipoGancho; video_id: string }

export function TuVsEllosVista({ reels, videos, cuentas, ahora, sugerencias = [], alHacerGuion }: {
  reels: ReelTuyo[];
  videos: VideoSuyo[];
  cuentas: CuentaSuya[];
  ahora: Date;
  /** Mejoras 19-dic: tipos de gancho de ellos que tú no usas; cada botón abre «Hacer guion con este gancho». */
  sugerencias?: Sugerencia[];
  alHacerGuion?: (video_id: string) => void;
}) {
  const { t, idioma } = useIdioma();
  const [cuenta, setCuenta] = useState<string | null>(null);
  const num = (n: number) => conteoCompacto(n, idioma);
  const pct = (f: number) => porcentaje(f, idioma, 0);
  const conVideos = cuentas.filter((c) => videos.some((v) => v.cuenta_competencia_id === c.id && (v.vistas ?? 0) > 0));
  const tuyo = useMemo(() => ladoTuyo(reels, ahora), [reels, ahora]);
  const filas = compararLados(tuyo, ladoSuyo(videos, cuenta ?? undefined));
  const valor = (f: FilaComparada, v: number | null) => (v === null ? "—" : f.clave === "duracion" ? minutosSegundos(v) : num(v));

  return (
    <section className="vidrio tarjeta flex flex-col gap-4" aria-labelledby="tu-vs-ellos">
      <div>
        <h2 id="tu-vs-ellos" className="flex items-center gap-2 text-base font-bold"><Swords aria-hidden="true" />{t("tve.titulo")}</h2>
        <p className="sub">{t("tve.sub")}</p>
      </div>
      {conVideos.length === 0 ? (
        <p className="vacio !py-6">{t("tve.vacio")}</p>
      ) : (
        <>
          <div className="pestanas max-w-full flex-wrap self-start" role="group" aria-label={t("tve.cuentas")}>
            <button type="button" aria-pressed={cuenta === null} className={cuenta === null ? "on" : undefined} onClick={() => setCuenta(null)}>{t("tve.todas")}</button>
            {conVideos.map((c) => (
              <button key={c.id} type="button" aria-pressed={cuenta === c.id} className={cuenta === c.id ? "on" : undefined} onClick={() => setCuenta(c.id)}>@{c.usuario}</button>
            ))}
          </div>
          {tuyo.n === 0 && <p className="sub">{t("tve.sin_tuyos")}</p>}
          <ul className="rejilla g2">
            {filas.map((f) => (
              <li key={f.clave} className={FILA}>
                <div className="col-span-3 flex items-center justify-between gap-2">
                  <span className="text-[12px] font-semibold uppercase tracking-wide text-[var(--texto-2)]">{t(ROTULO[f.clave])}</span>
                  {f.diferencia !== null && Math.abs(f.diferencia) >= 0.005 && (
                    <span className={`chip ${f.diferencia > 0 ? "ok" : "mal"}`} aria-label={t("tve.dif_aria", { pct: `${f.diferencia > 0 ? "+" : "−"}${pct(Math.abs(f.diferencia))}` })}>
                      {f.diferencia > 0 ? "+" : "−"}{pct(Math.abs(f.diferencia))}
                    </span>
                  )}
                </div>
                <Barra quien={t("tve.tu")} ancho={f.anchoTu} texto={valor(f, f.tu)} color="var(--primario)" />
                <Barra quien={t("tve.ellos")} ancho={f.anchoEllos} texto={valor(f, f.ellos)} color="var(--morado)" />
              </li>
            ))}
          </ul>
          {alHacerGuion && sugerencias.length > 0 && (
            <div className="flex flex-col gap-2">
              <p className="text-[12px] font-semibold text-[var(--texto-2)]">{t("tve.tu")} · {t("tve.sugerencias")}</p>
              <div className="flex flex-wrap gap-2">
                {sugerencias.map((s) => {
                  const tipo = t(`gch.tipo.${s.tipo}` as ClaveTexto);
                  return (
                    <button key={s.tipo} type="button" className="btn btn-borde btn-peq min-h-11" aria-label={t("tve.sugerencia_aria", { tipo })} onClick={() => alHacerGuion(s.video_id)}>
                      <FileText className="i14" aria-hidden="true" />
                      {tipo}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}

/**
 * Carga tus reels (GET /api/reels) y los ganchos etiquetados (GET /api/ganchos, para las sugerencias); las cuentas y los
 * vídeos ya los lee la pantalla Competencia. Si tus reels no se pueden leer, se dice con Reintentar (antes salía «—» sin aviso).
 */
export function TuVsEllos({ videos, cuentas, alHacerGuion }: { videos: VideoSuyo[]; cuentas: CuentaSuya[]; alHacerGuion?: (video_id: string) => void }) {
  const reels = useCarga<{ reels: ReelTuyo[] }>("/api/reels");
  const ganchos = useCarga<DatosGanchos>("/api/ganchos");
  const [ahora] = useState(() => new Date());
  if (reels.carga.cargando) return null;
  if (reels.carga.fallo) return <div className="vidrio tarjeta"><AvisoFallo tipo={reels.carga.fallo} reintentar={reels.recargar} /></div>;
  // Sin ganchos (cargando o fallo), solo faltan las sugerencias: la comparación de vistas sigue valiendo.
  const sugerencias = ganchos.carga.cargando || ganchos.carga.fallo ? [] : sugerenciasGancho(ganchos.carga.datos.ellos, ganchos.carga.datos.tuyos);
  return <TuVsEllosVista reels={reels.carga.datos.reels} videos={videos} cuentas={cuentas} ahora={ahora} sugerencias={sugerencias} alHacerGuion={alHacerGuion} />;
}
