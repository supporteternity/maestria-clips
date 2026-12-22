"use client";
// F4 (Versiones v2): las piezas de la vista de un clip (docs/maqueta-versiones-v2.html, vista 2): migas, el vídeo grande
// con sus chips y su historial de ediciones y las 5 versiones lado a lado (el estudio con Claude está en VEstudio).
// La lógica de editar y crear versiones sigue en BVersiones, que es quien las coloca en el orden del flujo (M5).
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { ArrowLeft, Palette, Send, ShieldCheck, Sparkles, Text, X } from "lucide-react";
import { useIdioma } from "./Idioma";
import { useVentanaModal } from "./useVentanaModal";
import type { ClaveTexto } from "@/i18n/textos";
import { VMarco } from "./VTarjetaVideo";
import { ChipEstado } from "./VGaleria";
import { enlacePublicar } from "@/lib/publicar-ui";
import { partirDescripcion } from "@/lib/contenido-ui";
import { fechaCorta, textoDeEdicion, type ClipGaleria, type EdicionVista } from "@/lib/galeria-vista";

/** Migas: «← Clips / bruto / tramo». Durante una edición no se puede salir del clip (M6). */
export function VMigas({ bruto, tramo, extra, bloqueado, alVolver, alClip }: { bruto: string; tramo: string; extra?: string; bloqueado: boolean; alVolver: () => void; alClip?: () => void }) {
  const { t } = useIdioma();
  return (
    <div className="flex flex-col gap-1.5">
      <nav className="v2-migas" aria-label={t("v2.migas")}>
        <button type="button" onClick={alVolver} disabled={bloqueado} aria-describedby={bloqueado ? "v2-bloqueado" : undefined}>
          <ArrowLeft aria-hidden="true" className="!h-3.5 !w-3.5" />
          {t("v2.volver")}
        </button>
        <span aria-hidden="true">/</span>
        <span className="[overflow-wrap:anywhere]">{bruto}</span>
        <span aria-hidden="true">/</span>
        {extra && alClip ? (
          <button type="button" onClick={alClip}>{tramo}</button>
        ) : (
          <span className="text-[var(--texto)]" aria-current="page">{tramo}</span>
        )}
        {extra && (
          <>
            <span aria-hidden="true">/</span>
            <span className="text-[var(--texto)]" aria-current="page">{extra}</span>
          </>
        )}
      </nav>
      {bloqueado && <p id="v2-bloqueado" className="sub">{t("v2.bloqueado")}</p>}
    </div>
  );
}

/** La tarjeta de la izquierda: el vídeo grande del clip elegido, sus chips, su historial y los botones de cambiarlo. */
export function VClipCabecera({
  clipId,
  titulo,
  tarjeta,
  gancho,
  ediciones,
  bloqueado,
  alIrAClip,
  alEstudio,
  alEditarOtro,
}: {
  clipId: string;
  titulo: string;
  tarjeta: ClipGaleria | null;
  gancho: number | null;
  ediciones: EdicionVista[] | null;
  bloqueado: boolean;
  alIrAClip: (id: string) => void;
  alEstudio: () => void;
  alEditarOtro: () => void;
}) {
  const { t, idioma } = useIdioma();
  const id = encodeURIComponent(clipId);
  const [posterRoto, setPosterRoto] = useState(false);
  return (
    <div className="vidrio tarjeta flex flex-col gap-3">
      <div className="v2-reproductor">
        {tarjeta && (
          <span className="v2-sup">
            <ChipEstado estado={tarjeta.estado} oscuro />
          </span>
        )}
        <video
          key={clipId}
          src={`/api/clips/${id}/video`}
          poster={posterRoto ? undefined : `/api/clips/${id}/poster`}
          controls
          playsInline
          preload="metadata"
          aria-label={t("v2.video_clip")}
          onError={() => setPosterRoto(true)}
        />
      </div>
      <b className="text-[15px] leading-snug [overflow-wrap:anywhere]">{titulo}</b>
      <div className="fila !gap-1.5">
        {tarjeta?.estilo && (
          <span className="chip">
            <Palette aria-hidden="true" className="!h-3.5 !w-3.5" />
            {tarjeta.estilo.nombre}
          </span>
        )}
        {gancho !== null && <span className="chip gris">{t("v2.gancho_chip", { n: gancho })}</span>}
      </div>

      {ediciones && ediciones.length > 0 && (
        <div>
          <h2 className="titulo-seccion mb-2 mt-1.5">{t("v2.historial")}</h2>
          <ul className="v2-historial">
            {ediciones.map((e) => {
              const actual = e.clip_id === clipId;
              const d = textoDeEdicion(e);
              const texto = "texto" in d ? d.texto : t(d.clave, d.vars);
              const nota = e.estado === "fallida" ? t("v2.historial_fallida") : e.estado === "en_curso" || e.estado === "pendiente" ? t("v2.historial_en_curso") : fechaCorta(e.creado_en, idioma);
              return (
                <li key={e.id}>
                  <button
                    type="button"
                    aria-current={actual ? "true" : undefined}
                    aria-label={`${t("v2.historial_n", { n: e.numero })}: ${texto}`}
                    disabled={!e.clip_id || (bloqueado && !actual)}
                    onClick={() => e.clip_id && !actual && alIrAClip(e.clip_id)}
                  >
                    <span className="v2-n" aria-hidden="true">{e.numero}</span>
                    <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{texto}</span>
                    <small className="text-[var(--texto-3)]">{nota}</small>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      <button type="button" className="btn btn-primario" onClick={alEstudio}>
        <Sparkles aria-hidden="true" />
        {t("v2.cambiar_claude")}
      </button>
      <button type="button" className="btn btn-borde" onClick={alEditarOtro}>
        <Palette aria-hidden="true" />
        {t("v2.editar_otro")}
      </button>
    </div>
  );
}

export interface VersionV2 {
  id: string;
  numero: number;
  formato: string;
  limpio: boolean;
  gancho?: string | null;
  descripcion?: string | null;
  /** Decisión 3.6: el gancho quemado en el vídeo y de dónde salió (null en las versiones de antes). */
  gancho_pantalla?: string | null;
  gancho_origen?: string | null;
}

/** D10: lo que midió el motor de versiones (signature de ffmpeg + dHash): cuántas son distintas y qué pares se parecen. */
export interface DistintasDeVerdad {
  distintas: number;
  total: number;
  pares_parecidos: [number, number][];
  /** B1 · CLIP-15: huella de audio de cada versión de la tanda (solo si el clip tiene audio). */
  audio?: { versiones: { numero: number; distinto: boolean; parecido: number }[]; umbral?: number; metodo?: string };
}

/** B1: el audio medido de la versión del motor `numero`, o null (sin dato o con forma rara: no rompe la pantalla). */
function audioDe(d: DistintasDeVerdad | null | undefined, numero: number) {
  const lista: unknown = d?.audio?.versiones;
  const a = Array.isArray(lista) ? (lista as { numero?: unknown; distinto?: unknown; parecido?: unknown }[]).find((x) => x?.numero === numero) : undefined;
  return a && typeof a.distinto === "boolean" && typeof a.parecido === "number" ? { distinto: a.distinto, parecido: a.parecido } : null;
}

/**
 * Las 5 versiones lado a lado. El chip del formato va DEBAJO del vídeo (M2: encima tapaba el título pintado), el gancho
 * de Instagram rotulado, Publicar (el enlace de siempre) y la descripción en una ventana. Cada ficha enseña un fotograma
 * real (segundo 1, preload="metadata") y se reproduce al pasar el ratón; el interruptor las reproduce todas a la vez.
 */
export function VVersiones({ clipId, versiones, etiquetaFormato, distintas }: { clipId: string; versiones: VersionV2[]; etiquetaFormato: (f: string) => string; distintas?: DistintasDeVerdad | null }) {
  const { t } = useIdioma();
  const [todas, setTodas] = useState(false);
  const [vivo, setVivo] = useState<string | null>(null);
  // D10: el motor numera su última tanda 1..total; las publicadas de antes siguen delante (pipeline.ts), así que se corre.
  // shortcut: si se borró alguna de la tanda los números no casan y no se pinta; afinar si se guarda el id de cada versión.
  const corrimiento = distintas ? versiones.length - distintas.total : -1;
  const [abierta, setAbierta] = useState<VersionV2 | null>(null);
  const botones = useRef(new Map<string, HTMLButtonElement>());

  function cerrar() {
    const id = abierta?.id;
    setAbierta(null);
    if (id) botones.current.get(id)?.focus();
  }

  return (
    <section className="vidrio tarjeta" aria-labelledby="v2-versiones-titulo">
      <div className="fila mb-1.5">
        <h2 id="v2-versiones-titulo" className="titulo-seccion">{t("v2.versiones5")}</h2>
        <span className="sp" />
        <label className="interruptor">
          <input type="checkbox" checked={todas} onChange={(e) => setTodas(e.target.checked)} />
          <i aria-hidden="true" />
          {t("v2.todas")}
        </label>
      </div>
      <p className="sub mb-3.5">{t("v2.versiones_sub")}</p>
      {distintas && corrimiento >= 0 && (
        <div className="mb-3.5 flex flex-col gap-1.5">
          <span className={`chip self-start ${distintas.pares_parecidos.length ? "aviso" : "gris"}`}>{t("v2.distintas", { n: distintas.distintas, total: distintas.total })}</span>
          {distintas.pares_parecidos.length > 0 && (
            <p role="status" data-distintas-aviso className="alerta">
              {t("v2.distintas_aviso", { pares: distintas.pares_parecidos.map(([a, b]) => `${a + corrimiento} ${t("v2.distintas_y")} ${b + corrimiento}`).join(", ") })}
            </p>
          )}
        </div>
      )}
      <ol className="v2-versiones5">
        {versiones.map((v) => {
          const vid = encodeURIComponent(v.id);
          const audio = corrimiento >= 0 ? audioDe(distintas, v.numero - corrimiento) : null; // B1
          return (
            <li key={v.id} className="v2-ver" onPointerEnter={(e) => e.pointerType === "mouse" && setVivo(v.id)} onPointerLeave={(e) => e.pointerType === "mouse" && setVivo((x) => (x === v.id ? null : x))}>
              <VMarco
                poster={`/api/versiones/${vid}/poster`}
                video={`/api/versiones/${vid}/video#t=1`}
                vivo={todas || vivo === v.id}
                preload="metadata"
                fotograma
                play={false}
                inf={<span className="chip v2-osc">{v.numero}</span>}
                respaldo={v.gancho ?? t("b.ver.version", { n: v.numero })}
              />
              <div className="v2-pie">
                <span className="titulo-seccion !text-[10px]">{etiquetaFormato(v.formato)}</span>
                <b className="text-[13px]">{t("b.ver.version", { n: v.numero })}</b>
                <span className="sub !text-[11.5px]">{t("v2.gancho_ig")}</span>
                <span className="v2-gancho-v">{v.gancho ?? <span className="font-normal text-[var(--texto-3)]">{t("v2.sin_gancho")}</span>}</span>
                {v.gancho_pantalla && (
                  <>
                    <span className="sub !text-[11.5px]">{t("v2.gan.en_video")}</span>
                    <span className="text-[12px] [overflow-wrap:anywhere]">{v.gancho_pantalla}</span>
                    {v.gancho_origen && <span className="chip gris self-start">{t(`v2.gan.origen_${v.gancho_origen}` as ClaveTexto)}</span>}
                  </>
                )}
                {audio && (
                  <span data-audio-distinto={audio.distinto ? "si" : "no"} title={t("b1.titulo")} className={`sub !text-[11.5px] ${audio.distinto ? "" : "!text-[var(--aviso)]"}`}>
                    {t("b1.audio_distinto", { valor: t(audio.distinto ? "b1.si" : "b1.no", { pct: Math.round(audio.parecido * 100) }) })}
                  </span>
                )}
                {v.limpio ? (
                  <span className="chip ok self-start">
                    <ShieldCheck aria-hidden="true" className="!h-3.5 !w-3.5" />
                    {t("v2.limpia")}
                  </span>
                ) : (
                  <span className="chip aviso self-start !whitespace-normal">{t("b.ver.no_limpia")}</span>
                )}
                <div className="mt-auto flex gap-1.5 pt-1">
                  {v.limpio && (
                    <Link className="btn btn-borde btn-peq min-w-0 flex-1" href={enlacePublicar(v.id, clipId)} aria-label={t("v2.publicar_aria", { n: v.numero })}>
                      <Send aria-hidden="true" className="!h-3.5 !w-3.5" />
                      {t("v2.publicar")}
                    </Link>
                  )}
                  <button
                    type="button"
                    ref={(b) => {
                      if (b) botones.current.set(v.id, b);
                      else botones.current.delete(v.id);
                    }}
                    className="btn btn-borde btn-peq !px-2.5"
                    aria-label={t("v2.ver_desc", { n: v.numero })}
                    onClick={() => setAbierta(v)}
                  >
                    <Text aria-hidden="true" className="!h-3.5 !w-3.5" />
                  </button>
                </div>
              </div>
            </li>
          );
        })}
      </ol>
      {abierta && <VentanaDescripcion version={abierta} formato={etiquetaFormato(abierta.formato)} alCerrar={cerrar} />}
    </section>
  );
}

function VentanaDescripcion({ version, formato, alCerrar }: { version: VersionV2; formato: string; alCerrar: () => void }) {
  const { t } = useIdioma();
  const modal = useVentanaModal<HTMLDivElement>(alCerrar);
  const cerrarRef = useRef<HTMLButtonElement>(null);
  useEffect(() => cerrarRef.current?.focus(), []);
  const d = version.descripcion ? partirDescripcion(version.descripcion) : null;
  // En un portal: el vidrio (backdrop-filter) de la tarjeta encerraba la capa «fixed» dentro de ella.
  return createPortal(
    <div className="capa" onClick={(e) => e.target === e.currentTarget && alCerrar()}>
      <div ref={modal} className="ventana" role="dialog" aria-modal="true" aria-labelledby="v2-desc-titulo">
        <h2 id="v2-desc-titulo">
          <Text aria-hidden="true" />
          {t("v2.desc_titulo", { n: version.numero, formato })}
          <button ref={cerrarRef} type="button" className="ml-auto grid h-[34px] w-[34px] place-items-center rounded-full border border-[var(--borde-fuerte)]" aria-label={t("v2.cerrar")} onClick={alCerrar}>
            <X aria-hidden="true" className="!h-3.5 !w-3.5" />
          </button>
        </h2>
        {version.gancho || d ? (
          <>
            <p className="sub mb-1.5 mt-2">{t("v2.desc_gancho")}</p>
            <b className="[overflow-wrap:anywhere]">{version.gancho ?? "—"}</b>
            <p className="sub mb-1.5 mt-3.5">{t("v2.desc_texto")}</p>
            <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{d?.texto ?? "—"}</p>
            {d?.hashtags && <p className="mt-2 font-medium text-[var(--primario)] [overflow-wrap:anywhere] [.dark_&]:text-[#a9c1ff]">{d.hashtags}</p>}
          </>
        ) : (
          <p className="aviso-caja info mt-3">{t("v2.sin_desc")}</p>
        )}
        <div className="fila mt-[18px]">
          <span className="sp" />
          <button type="button" className="btn btn-borde" onClick={alCerrar}>{t("v2.cerrar")}</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
