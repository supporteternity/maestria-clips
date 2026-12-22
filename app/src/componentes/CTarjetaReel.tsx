"use client";
// Tarjeta 9:16 de un reel de la competencia (diseño 2026-12-18 §1.5): foto del gancho, etiqueta de viralidad arriba y
// veces y vistas abajo (front fácil §2b: lo demás, en la ficha). Reutiliza el marco de la galería de Versiones
// (.v2-clip/.v2-marco). Toda la tarjeta es un botón: tocarla abre la ficha. Si la foto falla, el color del marco con la
// primera frase del texto (añadido del dueño 20-dic: nunca un hueco).
import { useState } from "react";
import type { VideoCompetencia } from "@/lib/competencia";
import { etiquetaViralidad, vecesCorto } from "@/lib/pantallas-b";
import { conteoCompacto } from "@/lib/formato-graficos";
import { useIdioma } from "./Idioma";

export type VideoGaleria = Pick<
  VideoCompetencia,
  "id" | "cuenta_competencia_id" | "red" | "usuario" | "vistas" | "veces_sobre_media" | "duracion_s" | "fotograma_url" | "fotograma_origen" | "estilo_id"
> & Partial<Pick<VideoCompetencia, "texto" | "publicado_en">>;

/** La primera frase del texto del reel (hasta el primer punto, interrogación, exclamación o salto de línea). */
export function primeraFrase(texto: string | null | undefined): string | null {
  const f = texto?.trim().match(/^[^\n]*?[.!?…](?=\s|$)|^[^\n]+/)?.[0].trim();
  return f || null;
}

const CHIP = { viral: "morado", bueno: "ok", normal: "gris" } as const;

/** Marca de la red como la de Competencia (.red.ig / .red.tt). */
export function MarcaRed({ red, className = "" }: { red: VideoGaleria["red"]; className?: string }) {
  return <span className={`red ${red === "tiktok" ? "tt" : "ig"} ${className}`} aria-hidden="true">{red === "tiktok" ? "TT" : "IG"}</span>;
}

/** `outlier`: puntuación 0–100 (B4) que calcula la galería con los reels de la cuenta; sin ella, no se pinta. */
export function CTarjetaReel({ video: v, alAbrir, outlier = null }: { video: VideoGaleria; alAbrir: (id: string) => void; outlier?: number | null }) {
  const { t, idioma } = useIdioma();
  const etiqueta = etiquetaViralidad(v.veces_sobre_media);
  const [rota, setRota] = useState(false);
  const frase = primeraFrase(v.texto);
  return (
    <button type="button" className="v2-clip" data-reel={v.id} onClick={() => alAbrir(v.id)}>
      <span className="v2-marco">
        {v.fotograma_url && !rota ? (
          <img src={v.fotograma_url} loading="lazy" alt={t("b.comp2.alt_gancho", { usuario: v.usuario })} onError={() => setRota(true)} />
        ) : (
          <span data-sin-foto className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-3 text-center text-white">
            <MarcaRed red={v.red} className={frase ? "" : "!h-12 !w-12 !text-base"} />
            {frase && <span className="line-clamp-5 text-[13px] font-bold leading-tight [overflow-wrap:anywhere]">{frase}</span>}
            <span className={`max-w-full truncate font-semibold ${frase ? "text-[11px] opacity-85" : ""}`} title={`@${v.usuario}`}>@{v.usuario}</span>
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
          {outlier !== null && <span data-outlier className="whitespace-nowrap" title={t("v2.b4.outlier_ayuda", { n: outlier })}>{t("v2.b4.outlier", { n: outlier })}</span>}
          <span className="whitespace-nowrap">{t("b.comp2.vistas", { n: conteoCompacto(v.vistas, idioma) })}</span>
        </span>
      </span>
    </button>
  );
}
