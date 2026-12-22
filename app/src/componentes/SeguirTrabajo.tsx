"use client";
// Muestra el estado de un trabajo de la cola, su progreso (SC-004) y avisa cuando termina. Úsalo tras un POST que devuelva { trabajo_id }.
import { useEffect, useState } from "react";
import { llamar } from "@/lib/llamar";
import { ErrorSeguimiento, seguirTrabajo, type TrabajoVisto } from "@/lib/seguir-trabajo";
import { useIdioma } from "./Idioma";
import type { IdiomaInterfaz } from "@/i18n/textos";

// FR-009: los motores y la tubería escriben el paso en español; con la interfaz en inglés se traduce aquí.
const PASOS_EN: Record<string, string> = {
  empezando: "starting",
  terminado: "finished",
  hecho: "done",
  "buscando páginas oficiales": "finding the official pages",
  "comparando lo dicho con las páginas": "comparing what was said with the pages",
  fallido: "failed",
  "calculando huella": "computing fingerprint",
  "calculando huella de audio": "computing audio fingerprint", // B1
  "creando el proyecto": "creating the project",
  "cortando silencios": "cutting silences",
  "renderizando el reel": "rendering the reel",
  "puntuando tramos": "scoring segments",
  descargando: "downloading",
  "quitando metadatos": "removing metadata",
  "extrayendo audio": "extracting audio",
  transcribiendo: "transcribing",
  "dibujando el título": "drawing the title",
  // Estilo desde un enlace (diseño 2026-12-13).
  "pidiendo el reel": "fetching the Reel",
  "sacando fotogramas": "taking frames",
  "analizando con Claude": "analysing with Claude",
  "modelando en Blender": "modelling in Blender",
  "preparando el vídeo": "preparing the video",
  "comprobando el estilo": "checking the style",
  // Réplica fiel (Fase 7): motor analisis_reel.
  "midiendo cortes y sonidos": "measuring cuts and sounds",
  "midiendo cortes y color": "measuring cuts and colour", // B2: estilo desde un vídeo mío
  "midiendo el color": "measuring the colour", // motor estilo_local
  "montando los slides con tu plantilla": "building the slides with your template", // motor carrusel, orden plantilla (B3)
  "midiendo los subtítulos": "measuring the subtitles",
  "comprobando que las versiones son distintas": "checking that the versions are different",
  "buscando cortes": "finding cuts",
  "escuchando el audio": "listening to the audio",
  "sacando ráfagas": "taking frame bursts",
  // Versiones v2: recortar con un tramo fijo (F10) y el control de calidad de reelkit (Q1).
  "buscando la cara del tramo": "finding the face in the segment",
  "cortando el tramo": "cutting the segment",
  "revisando la calidad": "checking the quality",
  "dibujando los ganchos": "drawing the hooks",
  // Carruseles (motor carrusel, 2026-12-14).
  "bajando el carrusel original": "downloading the original carousel",
  "escribiendo la descripción": "writing the caption",
  "escribiendo las variaciones": "writing the variations",
  "generando con Codex": "generating with Codex",
  "leyendo el carrusel": "reading the carousel",
  "limpiando los slides": "cleaning the slides",
  "redactando la ficha": "writing the card",
  // Fijados estilo YouTube (motor fijado_youtube).
  "preparando el fotograma": "preparing the frame",
  dibujando: "drawing",
  // Competencia (diseño 2026-12-18 §1.4 y §1.7).
  "ordenando por viralidad": "sorting by virality",
  "leyendo el vídeo": "reading the video",
  "sacando la estructura": "getting the structure",
  "escribiendo tu guion": "writing your script",
};
const PASOS_EN_CON_NUMERO: [RegExp, string][] = [
  [/^cortando clip (\d+) de (\d+)$/, "cutting clip $1 of $2"],
  [/^buscando la cara del (?:clip )?(\d+)$/, "finding the face in clip $1"],
  [/^versión (\d+) de (\d+)$/, "version $1 of $2"],
  [/^capturando página (\d+) de (\d+)$/, "capturing page $1 of $2"],
  [/^quitando metadatos de la versión (\d+)$/, "removing metadata from version $1"],
  [/^corrigiendo el slide (\d+) con Codex$/, "fixing slide $1 with Codex"],
  // Etiquetas de gancho (diseño 2026-12-14-etiquetas-gancho).
  [/^etiquetando gancho (\d+) de (\d+)$/, "labelling hook $1 of $2"],
  // Fijados estilo YouTube (motor fijado_youtube).
  [/^imagen (\d+) de (\d+)$/, "image $1 of $2"],
  // Competencia (diseño 2026-12-18 §1.4).
  [/^leyendo vídeos \((\d+) de (\d+)\)$/, "reading videos ($1 of $2)"],
  [/^sacando las fotos de los ganchos \((\d+) de (\d+)\)$/, "getting the hook pictures ($1 of $2)"],
];

/** El paso en el idioma de la interfaz. Uno que no se conoce se enseña tal cual. */
export function pasoEnIdioma(paso: string | null | undefined, idioma: IdiomaInterfaz): string | null {
  if (!paso || idioma === "es") return paso ?? null;
  if (PASOS_EN[paso]) return PASOS_EN[paso];
  for (const [patron, en] of PASOS_EN_CON_NUMERO) if (patron.test(paso)) return paso.replace(patron, en);
  return paso;
}

/** Barra de progreso accesible (0–1 → %); el relleno no se anima con «reducir movimiento». Un paso largo se parte en líneas (no ensancha la página). */
export function BarraProgreso({ progreso, paso, etiqueta }: { progreso?: number; paso?: string | null; etiqueta: string }) {
  const p = Math.round(Math.min(Math.max(Number.isFinite(progreso) ? (progreso as number) : 0, 0), 1) * 100);
  const texto = paso ? `${p} % · ${paso}` : `${p} %`;
  return (
    <span className="flex w-full min-w-0 items-center gap-2">
      <span
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={p}
        aria-valuetext={texto}
        aria-label={etiqueta}
        className="relative h-1.5 min-w-16 flex-1 overflow-hidden rounded-full"
        style={{ background: "var(--borde-fuerte)" }}
      >
        <span
          className="absolute inset-y-0 left-0 rounded-full transition-[width] duration-300 motion-reduce:transition-none"
          style={{ width: `${p}%`, background: "var(--primario)" }}
        />
      </span>
      <span className="sub min-w-0 tabular-nums [overflow-wrap:anywhere]" aria-hidden="true">{texto}</span>
    </span>
  );
}

export function SeguirTrabajo({ id, alTerminar }: { id: string; alTerminar?: (t: TrabajoVisto) => void }) {
  const { t } = useIdioma();
  const [visto, setVisto] = useState<TrabajoVisto | null>(null);
  // Si una lectura falla (sin red, la app reiniciada…), se dice y se ofrece seguir: antes el error se tragaba y se quedaba «En cola».
  const [fallo, setFallo] = useState<string | null>(null);
  const [vuelta, setVuelta] = useState(0);

  useEffect(() => {
    setVisto(null);
  }, [id]);

  useEffect(() => {
    const control = new AbortController();
    setFallo(null);
    seguirTrabajo(id, {
      leer: (i) => llamar<TrabajoVisto>(`/api/trabajos/${encodeURIComponent(i)}`),
      alCambiar: setVisto,
      senal: control.signal,
    })
      .then((fin) => alTerminar?.(fin))
      .catch((e: unknown) => {
        if (control.signal.aborted) return;
        setFallo(e instanceof ErrorSeguimiento && e.codigo !== "error_red" && e.message ? e.message : t("app.error_red"));
      });
    return () => control.abort();
    // alTerminar y t se leen al terminar o fallar; no deben reiniciar el seguimiento.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, vuelta]);

  // M5-3: parar el motor en curso; el seguimiento ve el trabajo «fallido» con «cancelado» y lo dice como cualquier fallo.
  // Si cancelar falla (sin red, ya terminado…), se dice junto al botón: antes no pasaba nada y no se sabía por qué.
  const [noCancelado, setNoCancelado] = useState(false);
  const cancelar = async () => {
    setNoCancelado(false);
    const r = await llamar(`/api/trabajos/${encodeURIComponent(id)}/cancelar`, { metodo: "POST" });
    if (r.error) setNoCancelado(true);
  };
  return <SeguirTrabajoVista visto={visto} fallo={fallo} alReintentar={() => setVuelta((n) => n + 1)} alCancelar={() => void cancelar()} noCancelado={noCancelado} />;
}

/** Lo que se pinta del seguimiento: el estado y la barra o, si la lectura falló, el aviso con «Reintentar». */
export function SeguirTrabajoVista({ visto, fallo, alReintentar, alCancelar, noCancelado = false }: { visto: TrabajoVisto | null; fallo: string | null; alReintentar: () => void; alCancelar?: () => void; noCancelado?: boolean }) {
  const { t, idioma } = useIdioma();
  if (fallo)
    return (
      <div role="alert" className="aviso-caja flex flex-wrap items-center gap-3">
        <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{fallo}</span>
        <button type="button" className="btn btn-borde" onClick={alReintentar}>{t("app.reintentar")}</button>
      </div>
    );
  const estado = visto?.estado ?? "en_cola";
  const vivo = estado === "en_cola" || estado === "en_curso";
  return (
    <p role="status" className="flex flex-wrap items-center gap-2">
      <span className={`chip ${estado === "hecho" ? "ok" : estado === "fallido" ? "mal" : "gris"}`}>{t(`trabajo.${estado}`)}</span>
      {vivo && <BarraProgreso progreso={visto?.progreso} paso={pasoEnIdioma(visto?.paso, idioma)} etiqueta={t("n5.progreso")} />}
      {estado === "en_curso" && alCancelar && (
        <button type="button" className="btn btn-borde" onClick={alCancelar}>{t("trabajo.cancelar")}</button>
      )}
      {estado === "en_curso" && noCancelado && <span role="alert" className="aviso-caja">{t("trabajo.no_cancelado")}</span>}
    </p>
  );
}
