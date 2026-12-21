"use client";
// F4 (Versiones v2): la galería de clips (docs/maqueta-versiones-v2.html, vista 1). Clips agrupados por bruto; cada
// tarjeta con póster, duración, estado, estilo, primera frase, gancho y nº de ediciones (pila si hay más de una).
// Filtros, orden y búsqueda en el cliente (filtrarGaleria). Un solo vídeo vivo a la vez (siguienteVivo).
import { useMemo, useState } from "react";
import Link from "next/link";
import { Clapperboard, Film, Layers, Loader, Palette, Scissors, Search, Send } from "lucide-react";
import { useIdioma } from "./Idioma";
import { VMarco, VTarjetaVideo, useReducirMovimiento } from "./VTarjetaVideo";
import { BotonEnviarRevision } from "./RevEnvio";
import {
  FILTROS_GALERIA,
  ORDENES_GALERIA,
  chipEstado,
  duracion,
  fechaCorta,
  filtrarGaleria,
  nombreBruto,
  siguienteVivo,
  tramo,
  type BrutoGaleria,
  type ClipGaleria,
  type EstadoGaleria,
  type FiltroGaleria,
  type OrdenGaleria,
} from "@/lib/galeria-vista";
import type { ClaveTexto } from "@/i18n/textos";

const ICONO_ESTADO: Record<EstadoGaleria, typeof Film> = { sin_editar: Scissors, editando: Loader, editado: Clapperboard, versiones: Layers, publicado: Send };

/** Chip del estado de un clip (en la galería va oscuro, encima del vídeo). */
export function ChipEstado({ estado, oscuro = false }: { estado: EstadoGaleria; oscuro?: boolean }) {
  const { t } = useIdioma();
  const { clave, clase } = chipEstado(estado);
  const Icono = ICONO_ESTADO[estado];
  return (
    <span className={`chip ${oscuro ? "v2-osc" : clase}`}>
      <Icono aria-hidden="true" className="!h-3.5 !w-3.5" />
      {t(clave)}
    </span>
  );
}

/** Lo que se dice al principio del clip, entre comillas; sin frase, «Clip n · 0:25–1:20». */
export function tituloClip(c: ClipGaleria, indice: number, t: (k: ClaveTexto, v?: Record<string, string | number>) => string): string {
  return c.primera_frase ? `«${c.primera_frase}»` : t("v2.clip_sin_frase", { n: indice + 1, tramo: tramo(c.inicio_s, c.fin_s) });
}

export function VGaleria({ galeria, alAbrir }: { galeria: BrutoGaleria[]; alAbrir: (id: string) => void }) {
  const { t, idioma } = useIdioma();
  const [filtro, setFiltro] = useState<FiltroGaleria>("todos");
  const [orden, setOrden] = useState<OrdenGaleria>("recientes");
  const [q, setQ] = useState("");
  const [vivo, setVivo] = useState<string | null>(null);
  const reducir = useReducirMovimiento();
  const vista = useMemo(() => filtrarGaleria(galeria, { filtro, orden, q }), [galeria, filtro, orden, q]);
  // Número de cada clip en su bruto (por su inicio), con la lista completa: filtrar no los renumera.
  const indices = useMemo(() => {
    const m = new Map<string, number>();
    for (const b of galeria) [...b.clips].sort((x, y) => x.inicio_s - y.inicio_s).forEach((c, i) => m.set(c.id, i));
    return m;
  }, [galeria]);

  function accion(id: string, a: Parameters<typeof siguienteVivo>[2]) {
    const r = siguienteVivo(vivo, id, a, reducir);
    setVivo(r.vivo);
    if (r.abrir) alAbrir(id);
  }

  return (
    <>
      <div className="vidrio tarjeta !pb-3.5 !pt-1">
        <div className="fila !items-end">
          <div className="subrayadas !border-b-0" role="group" aria-label={t("v2.filtros")}>
            {FILTROS_GALERIA.map((f) => (
              <button key={f} type="button" aria-pressed={f === filtro} className={f === filtro ? "on" : ""} onClick={() => setFiltro(f)}>
                {t(`v2.filtro.${f}` as ClaveTexto)}
              </button>
            ))}
          </div>
          <span className="sp" />
          <div className="periodos pb-1.5" role="group" aria-label={t("v2.ordenar")}>
            {ORDENES_GALERIA.map((o) => (
              <button key={o} type="button" aria-pressed={o === orden} onClick={() => setOrden(o)} title={o === "recientes" ? undefined : t(`v2.orden.${o}_ayuda` as ClaveTexto)}>
                {t(`v2.orden.${o}` as ClaveTexto)}
              </button>
            ))}
          </div>
        </div>
        {/* Mejoras 19-dic: qué quiere decir el orden elegido (la puntuación solo compara clips del mismo vídeo). */}
        {orden !== "recientes" && <p className="sub mt-1.5" role="status">{t(`v2.orden.${orden}_ayuda` as ClaveTexto)}</p>}
        <div className="fila mt-2.5 border-t border-[var(--borde)] pt-3">
          <div className="relative min-w-[220px] flex-1">
            <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("v2.buscar")} aria-label={t("v2.buscar_aria")} className="!pl-9" />
            <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 !h-3.5 !w-3.5 -translate-y-1/2 text-[var(--texto-3)]" />
          </div>
        </div>
      </div>

      <section className="vidrio tarjeta" aria-labelledby="v2-tus-clips">
        <div className="fila mb-3.5">
          <h2 id="v2-tus-clips" className="titulo-seccion">{t("v2.tus_clips")}</h2>
          <span className="sp" />
          {/* F4a: solo en modo central, para quien edita pero aún no publica directo (clipper en prueba). */}
          <BotonEnviarRevision galeria={galeria} />
          <span className="sub">{t("v2.pista")}</span>
        </div>
        {vista.length === 0 ? (
          <p className="vacio" role="status">{t("v2.sin_resultados")}</p>
        ) : (
          <div className="flex flex-col gap-[22px]">
            {vista.map((b) => {
              const nombre = nombreBruto(b, idioma, t("v2.bruto_sin_nombre"));
              // Lo que no se sabe (duración, fecha) no se pinta: nada de «Bruto de —».
              const fecha = fechaCorta(b.creado_en, idioma);
              const info = [
                ...(b.duracion_s !== null ? [t("v2.bruto_dur", { dur: duracion(b.duracion_s) })] : []),
                ...(fecha !== "—" ? [t("v2.subido", { fecha })] : []),
                b.clips.length === 1 ? t("v2.un_clip") : t("v2.n_clips", { n: b.clips.length }),
              ].join(" · ");
              return (
                <section key={b.id} aria-label={nombre}>
                  <div className="v2-grupo-bruto">
                    {/* La foto del vídeo (póster del bruto); si falla, su nombre sobre color. */}
                    <span className="ff-e2-mini" aria-hidden="true">
                      <VMarco poster={`/api/brutos/${encodeURIComponent(b.id)}/poster`} video={null} vivo={false} play={false} respaldo={nombre} />
                    </span>
                    <div className="min-w-0">
                      <h3 className="font-bold [overflow-wrap:anywhere]">{nombre}</h3>
                      <p className="sub">{info}</p>
                    </div>
                    <span className="sp" />
                    <Link className="btn btn-borde btn-peq" href={`/videos?bruto=${encodeURIComponent(b.id)}`}>
                      <Scissors aria-hidden="true" className="!h-3.5 !w-3.5" />
                      {t("v2.recortar_mas")}
                    </Link>
                  </div>
                  <ul className="v2-galeria">
                    {b.clips.map((c) => {
                      const titulo = tituloClip(c, indices.get(c.id) ?? 0, t);
                      const detalle = [
                        t("v2.tramo_bruto", { tramo: tramo(c.inicio_s, c.fin_s) }),
                        ...(c.gancho_pt !== null ? [t("v2.gancho", { n: c.gancho_pt })] : []),
                        ...(c.ediciones > 0 ? [c.ediciones === 1 ? t("v2.una_edicion") : t("v2.n_ediciones", { n: c.ediciones })] : []),
                      ].join(" · ");
                      return (
                        <li key={c.id} className={c.ediciones > 1 ? "v2-pila" : ""}>
                          <VTarjetaVideo
                            etiqueta={t("v2.abrir_clip", { texto: titulo })}
                            // La foto del gancho siempre (la de la API o la ruta de póster del clip); si falla, su frase.
                            poster={c.poster ?? `/api/clips/${encodeURIComponent(c.id)}/poster`}
                            respaldo={c.primera_frase ?? titulo}
                            video={c.video}
                            vivo={vivo === c.id}
                            alAccion={(a) => accion(c.id, a)}
                            sup={
                              <>
                                <ChipEstado estado={c.estado} oscuro />
                                <span className="v2-dur">{duracion(c.duracion_s)}</span>
                              </>
                            }
                            inf={
                              c.estilo ? (
                                <span className="chip v2-osc">
                                  <Palette aria-hidden="true" className="!h-3.5 !w-3.5" />
                                  {c.estilo.nombre}
                                </span>
                              ) : undefined
                            }
                          >
                            <span className="v2-pie">
                              <b>{titulo}</b>
                              <small>{detalle}</small>
                            </span>
                          </VTarjetaVideo>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              );
            })}
          </div>
        )}
      </section>
    </>
  );
}
