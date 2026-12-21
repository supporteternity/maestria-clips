"use client";
// Regla 50 (elegido por el dueño el 2026-12-11, «Dibujo del estilo»): la ficha de un estilo dibujada con su `apariencia`: un
// móvil con la escena (si tiene), los subtítulos y el cierre con su palabra, y al lado sus escenas y si lleva música. Así dos
// estilos parecidos se distinguen siempre, aunque no tengan vídeo de prueba.
import { Music, UserRound } from "lucide-react";
import type { Apariencia } from "@/lib/apariencia";
import { useIdioma } from "./Idioma";

const VACIA: Apariencia = { acento: null, escenas: [], musica: false, subtitulos: { palabras: null, resaltadas: [] }, cierre: null };
const ETIQUETA = "rounded-full bg-white/90 px-2 py-0.5 text-[11px] font-semibold leading-tight text-[#0f1a33] [overflow-wrap:anywhere]";

/** `className`: para encajarla en otro marco (la foto de la tarjeta de la galería la usa de fondo si no hay póster). */
/** `soloMovil`: solo el móvil dibujado, centrado (la foto 9:12 de la galería no tiene sitio para las etiquetas de al lado). */
export function EFichaEstilo({ apariencia, className = "", soloMovil = false }: { apariencia?: Apariencia; className?: string; soloMovil?: boolean }) {
  const { t } = useIdioma();
  const a = apariencia ?? VACIA;
  const acento = a.acento ?? "#2b59d1";
  const escenas = [...new Set(a.escenas)].map((e) => t(`e.fic_escena_${e}`));
  const palabra = a.cierre ? (a.cierre.palabra ?? t("e.fic_palabra_al_editar")) : null;
  const resumen = t("e.fic_resumen", {
    escenas: escenas.length ? escenas.join(", ") : t("e.fic_sin_escenas"),
    musica: a.musica ? t("e.fic_con_musica") : t("e.fic_sin_musica"),
    cierre: a.cierre ? `${a.cierre.texto} ${palabra}`.trim() : "—",
  });
  return (
    <div data-ficha role="img" aria-label={resumen} className={`mb-1 flex aspect-[16/10] max-h-40 w-full items-center gap-3 overflow-hidden rounded-[18px] border border-[var(--borde)] bg-[linear-gradient(170deg,#c9d7fb,#7d9ff0_55%,#2b59d1)] p-3 ${soloMovil ? "justify-center" : ""} ${className}`}>
      {/* El móvil: la persona a pantalla completa, la escena arriba, los subtítulos y el cierre abajo. */}
      <div className="relative aspect-[9/16] h-full shrink-0 overflow-hidden rounded-[10px] bg-[#16203a] shadow-[0_6px_16px_rgb(0_0_0/.25)] ring-1 ring-white/40">
        <UserRound className="absolute left-1/2 top-[38%] !h-[46%] !w-[80%] -translate-x-1/2 -translate-y-1/2 text-white/25" strokeWidth={1.4} />
        {escenas.length > 0 && (
          <div className="absolute inset-x-[10%] top-[7%] rounded-[4px] bg-white px-1 py-[3px] text-center text-[7px] font-bold leading-tight" style={{ color: acento }}>
            {escenas[0]}
          </div>
        )}
        <p className="absolute inset-x-[6%] bottom-[30%] text-center text-[7px] font-extrabold leading-tight text-white [text-shadow:0_1px_2px_rgb(0_0_0/.8)]">
          {t("e.fic_subtitulo")}
          {a.subtitulos.resaltadas[0] && (
            <>
              {" "}
              <span className="rounded-[2px] px-[2px]" style={{ background: acento }}>{a.subtitulos.resaltadas[0]}</span>
            </>
          )}
        </p>
        {a.cierre && (
          <div className="absolute inset-x-[8%] bottom-[6%] rounded-[4px] bg-white px-1 py-[3px] text-center text-[7px] leading-tight text-[#0f1a33]">
            {a.cierre.texto}{" "}
            <b className={a.cierre.palabra ? "" : "italic"} style={{ color: acento }}>{palabra}</b>
          </div>
        )}
      </div>
      {/* Lo que lleva, en palabras. */}
      <div className={`flex min-w-0 flex-col items-start gap-1.5 ${soloMovil ? "hidden" : ""}`}>
        {escenas.length ? escenas.map((e) => <span key={e} className={ETIQUETA}>{e}</span>) : <span className={ETIQUETA}>{t("e.fic_sin_escenas")}</span>}
        {a.musica && (
          <span className={`${ETIQUETA} inline-flex items-center gap-1`}>
            <Music className="i14" aria-hidden="true" />
            {t("e.fic_musica")}
          </span>
        )}
      </div>
    </div>
  );
}
