"use client";
// Tarjeta 9:16 de un reel de la competencia (diseño 2026-12-18 §1.5): foto del gancho, etiqueta de viralidad arriba y
// veces, vistas y duración abajo. Reutiliza el marco de la galería de Versiones (.v2-clip/.v2-marco). Toda la tarjeta es
// un botón: tocarla abre la ficha.
import type { VideoCompetencia } from "@/lib/competencia";
import { etiquetaViralidad, minutosSegundos, vecesCorto } from "@/lib/pantallas-b";
import { conteoCompacto } from "@/lib/formato-graficos";
import { useIdioma } from "./Idioma";

export type VideoGaleria = Pick<
  VideoCompetencia,
  "id" | "cuenta_competencia_id" | "red" | "usuario" | "vistas" | "veces_sobre_media" | "duracion_s" | "fotograma_url" | "fotograma_origen" | "estilo_id"
>;

const CHIP = { viral: "morado", bueno: "ok", normal: "gris" } as const;

/** Marca de la red como la de Competencia (.red.ig / .red.tt). */
export function MarcaRed({ red, className = "" }: { red: VideoGaleria["red"]; className?: string }) {
  return <span className={`red ${red === "tiktok" ? "tt" : "ig"} ${className}`} aria-hidden="true">{red === "tiktok" ? "TT" : "IG"}</span>;
}

export function CTarjetaReel({ video: v, alAbrir }: { video: VideoGaleria; alAbrir: (id: string) => void }) {
  const { t, idioma } = useIdioma();
  const etiqueta = etiquetaViralidad(v.veces_sobre_media);
  return (
    <button type="button" className="v2-clip" data-reel={v.id} onClick={() => alAbrir(v.id)}>
      <span className="v2-marco">
        {v.fotograma_url ? (
          <img src={v.fotograma_url} loading="lazy" alt={t("b.comp2.alt_gancho", { usuario: v.usuario })} />
        ) : (
          <span className="vidrio absolute inset-0 flex flex-col items-center justify-center gap-2 p-3 text-center">
            <MarcaRed red={v.red} className="!h-12 !w-12 !text-base" />
            <span className="max-w-full truncate font-semibold" title={`@${v.usuario}`}>@{v.usuario}</span>
          </span>
        )}
        <span className="v2-sup">
          {etiqueta && <span className={`chip ${CHIP[etiqueta]}`}>{t(`b.comp2.${etiqueta}`)}</span>}
          <span className="flex flex-col items-end gap-1">
            {v.fotograma_origen === "imagen" && <span className="chip v2-osc">{t("b.comp2.portada")}</span>}
            {v.estilo_id && <span className="chip v2-osc">{t("b.comp2.clonada")}</span>}
          </span>
        </span>
        <span className="v2-inf flex-wrap text-[11.5px] font-semibold text-white">
          <span className="whitespace-nowrap" title={v.veces_sobre_media !== null ? t("b.comp2.veces_ayuda") : undefined}>{vecesCorto(v.veces_sobre_media, idioma)}</span>
          <span className="whitespace-nowrap">{t("b.comp2.vistas", { n: conteoCompacto(v.vistas, idioma) })}</span>
          {v.duracion_s != null && <span className="v2-dur ml-auto">{minutosSegundos(v.duracion_s)}</span>}
          <MarcaRed red={v.red} className={v.duracion_s == null ? "ml-auto" : ""} />
        </span>
      </span>
    </button>
  );
}
