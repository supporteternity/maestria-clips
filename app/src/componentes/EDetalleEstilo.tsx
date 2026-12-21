"use client";
// Front fácil, Fase 5 (maqueta v3, verEstilo()): la ficha de un estilo en una ventana. Arriba lo sencillo —su vídeo (o la
// comparación si se copió de un reel), el interruptor «Idéntico al reel / Con mi marca», los ajustes y la música— y el botón
// «Usarlo en un vídeo». En «Avanzado»: de dónde se copió, probar de nuevo (validar), transcribir la muestra, cambiar el vídeo
// de prueba, motor y borrar. Validar, transcribir y borrar son los de antes (P8, regla 29, H34).
import { useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { Clapperboard, Trash2, X } from "lucide-react";
import { llamar } from "@/lib/llamar";
import type { TrabajoVisto } from "@/lib/seguir-trabajo";
import { errorDeResultado } from "@/lib/pantallas-b";
import { faltanDeIncompleto, lineaValidacion, type EstiloLista } from "@/lib/edicion-ui";
import { palabraEstado } from "@/lib/estilos-pantalla";
import { SeguirTrabajo } from "./SeguirTrabajo";
import { EComparar, EModoEstilo } from "./EComparar";
import { EElegirMuestra, EOrigenEstilo } from "./EOrigenEstilo";
import { EAjustesEstilo } from "./EAjustesEstilo";
import { EMusicaEstilo } from "./EMusicaEstilo";
import { EFichaEstilo } from "./EFichaEstilo";
import { useIdioma } from "./Idioma";
import { useVentanaModal } from "./useVentanaModal";

/** H34 (FR-020): sin muestra.mp4 validarlo de nuevo falla siempre, así que no se ofrece. Lo dice GET /api/estilos
 *  (`tiene_muestra`); si no lo dice (API antigua), el botón sigue como antes. */
export function sinMuestra(e: object): boolean {
  return (e as { tiene_muestra?: unknown }).tiene_muestra === false;
}

/** «Usarlo en un vídeo»: Editar con este estilo elegido. Si se llegó desde el paso 2 de Editar (?clip=), vuelve a ese clip. */
export function enlaceUsar(id: string): string {
  const clip = typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("clip");
  return `/versiones?estilo=${encodeURIComponent(id)}${clip ? `&clip=${encodeURIComponent(clip)}` : ""}`;
}

interface Trabajo {
  enviando?: boolean;
  trabajo?: string;
  fin?: TrabajoVisto;
  fallo?: string;
}

export function EDetalleEstilo({ estilo: e, pistas, alCerrar, alCambiar, alBorrar }: {
  estilo: EstiloLista;
  pistas: { id: string; nombre: string; bpm?: number | null }[];
  alCerrar: () => void;
  alCambiar: () => void;
  alBorrar: (nombre: string) => void;
}) {
  const { t, idioma } = useIdioma();
  const modal = useVentanaModal<HTMLDivElement>(alCerrar);
  const [prueba, setPrueba] = useState<Trabajo>({});
  const [transcribe, setTranscribe] = useState<Trabajo>({});
  const [confirmar, setConfirmar] = useState(false);
  const [modoN, setModoN] = useState(0); // D9: cambiar el modo pide otra vista previa
  const [borrando, setBorrando] = useState(false);
  const [falloBorrar, setFalloBorrar] = useState<string | null>(null);
  // Validado antes de la regla 49 (sin prueba.mp4): el vídeo da 404 y se enseña el dibujo del estilo.
  const [sinVideo, setSinVideo] = useState(false);
  const textoFallo = (r: { codigo: string; mensaje: string }) => (r.codigo === "error_red" ? t("app.error_red") : r.mensaje);

  const probando = !!prueba.enviando || (!!prueba.trabajo && !prueba.fin);
  const transcribiendo = !!transcribe.enviando || (!!transcribe.trabajo && !transcribe.fin);
  const ocupado = probando || transcribiendo || borrando;
  const estado = palabraEstado(e.estado, probando);
  const linea = lineaValidacion(e.estado, e.validado_en, idioma);

  async function validar() {
    setPrueba({ enviando: true });
    const r = await llamar<{ trabajo_id: string }>(`/api/estilos/${encodeURIComponent(e.id)}/validar`, { metodo: "POST" });
    if (!r.error) return setPrueba({ trabajo: r.datos.trabajo_id });
    if (r.error.codigo === "estilo_incompleto") {
      const faltan = faltanDeIncompleto(r.error.mensaje);
      return setPrueba({ fallo: faltan.length ? t("e.est_faltan", { nombre: e.nombre, faltan: faltan.join(", ") }) : r.error.mensaje });
    }
    setPrueba({ fallo: textoFallo(r.error) });
  }

  async function transcribir() {
    setTranscribe({ enviando: true });
    const r = await llamar<{ trabajo_id: string }>(`/api/estilos/${encodeURIComponent(e.id)}/transcribir`, { metodo: "POST" });
    if (!r.error) return setTranscribe({ trabajo: r.datos.trabajo_id });
    if (r.error.codigo === "estilo_completo") return setTranscribe({ fallo: t("est8.ya_transcrita") });
    if (r.error.codigo === "estilo_incompleto") return setTranscribe({ fallo: t("est8.sin_muestra") });
    setTranscribe({ fallo: textoFallo(r.error) });
  }

  async function borrar() {
    setBorrando(true);
    setFalloBorrar(null);
    const r = await llamar<{ estilo: EstiloLista }>(`/api/estilos/${encodeURIComponent(e.id)}`, { metodo: "DELETE" });
    setBorrando(false);
    // 404: ya no estaba (borrado en otra pestaña o por Claude): la lista se pone al día igual.
    if (r.error && r.estado !== 404) return setFalloBorrar(textoFallo(r.error));
    alBorrar(e.nombre);
  }

  const usar = e.estado === "validado" && !probando && (
    <Link className="btn btn-primario self-start" href={enlaceUsar(e.id)} data-usar={e.id}>
      <Clapperboard aria-hidden="true" />
      {t("est3.usar")}
    </Link>
  );

  // En un portal: el vidrio (backdrop-filter) de la página encerraría la capa «fixed» dentro de ella.
  return createPortal(
    <div className="capa" onClick={(ev) => ev.target === ev.currentTarget && alCerrar()}>
      <div ref={modal} className="ventana !w-[min(920px,100%)]" role="dialog" aria-modal="true" aria-labelledby="est3-ficha-titulo" data-detalle-estilo={e.id}>
        <div className="flex items-start gap-3">
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <h2 id="est3-ficha-titulo" className="text-lg font-semibold [overflow-wrap:anywhere]">{e.nombre}</h2>
            <div className="fila !gap-1.5">
              <span className={`chip ${estado.clase}`}>{t(estado.clave)}</span>
              <span className="sub">{t(linea.clave, { fecha: linea.fecha })}</span>
            </div>
          </div>
          <button type="button" autoFocus className="grid h-[34px] w-[34px] flex-none place-items-center rounded-full border border-[var(--borde-fuerte)]" aria-label={t("est3.cerrar")} onClick={alCerrar}>
            <X aria-hidden="true" className="!h-3.5 !w-3.5" />
          </button>
        </div>

        <div className="mt-4 flex flex-col gap-4">
          {e.origen ? (
            <EComparar estilo={e} probando={probando} alCambiar={alCambiar} acciones={usar} alCambiarModo={() => setModoN((n) => n + 1)} />
          ) : (
            <div className="grid gap-4 sm:grid-cols-[200px_minmax(0,1fr)]">
              {e.estado === "validado" && !sinMuestra(e) && !sinVideo ? (
                <video src={`/api/estilos/${encodeURIComponent(e.id)}/video`} poster={`/api/estilos/${encodeURIComponent(e.id)}/poster`} controls playsInline preload="metadata" aria-label={t("est3.tu_video")} onError={() => setSinVideo(true)} className="aspect-[9/16] w-full rounded-2xl bg-black" />
              ) : (
                <EFichaEstilo apariencia={e.apariencia} />
              )}
              <div className="flex min-w-0 flex-col gap-3">
                <EModoEstilo estiloId={e.id} alCambiar={() => setModoN((n) => n + 1)} />
                {usar}
              </div>
            </div>
          )}
          {e.estado === "roto" && !prueba.trabajo && <p className="sub">{t("e.est_roto_ayuda")}</p>}
          <EAjustesEstilo estiloId={e.id} fijo refresco={modoN} sinMuestra={sinMuestra(e)} />
          <EMusicaEstilo key={`${e.id}:${e.pista_id ?? ""}`} estiloId={e.id} pistaId={e.pista_id ?? null} cancion={e.cancion_original ?? null} pistas={pistas} bpmOriginal={e.bpm_original ?? null} energiaOriginal={e.energia_original ?? null} />

          {prueba.trabajo && !prueba.fin && <SeguirTrabajo id={prueba.trabajo} alTerminar={(fin) => { setPrueba({ trabajo: prueba.trabajo, fin }); alCambiar(); }} />}
          {prueba.fin?.estado === "hecho" && <p role="status" className="aviso-caja info">{t("e.est_hecho", { nombre: e.nombre })}</p>}
          {prueba.fin?.estado === "fallido" && (
            <p role="alert" className="aviso-caja [overflow-wrap:anywhere]">{t("e.est_fallido", { nombre: e.nombre, error: errorDeResultado(prueba.fin.resultado, idioma) ?? t("trabajo.fallido") })}</p>
          )}
          {prueba.fallo && <p role="alert" className="aviso-caja [overflow-wrap:anywhere]">{prueba.fallo}</p>}

          <details className="rounded-2xl border border-[var(--borde)] p-3" data-avanzado>
            <summary className="cursor-pointer font-semibold">{t("est3.avanzado")}</summary>
            <div className="mt-3 flex flex-col gap-3">
              {e.origen && <EOrigenEstilo origen={e.origen} estiloId={e.id} alCambiar={alCambiar} />}
              {e.estado !== "validado" && !e.origen && <EElegirMuestra estiloId={e.id} alPoner={alCambiar} etiqueta="est3.cambiar_muestra" />}
              <div className="fila !gap-2">
                <span className="chip gris">{t("e.est_motor", { motor: e.motor })}</span>
                {e.estado === "borrador" && !e.origen && transcribe.fin?.estado !== "hecho" && (
                  <button type="button" data-transcribir={e.id} className="btn btn-borde btn-peq" disabled={ocupado} onClick={() => void transcribir()}>
                    {transcribe.enviando ? t("est8.transcribiendo") : t("est8.transcribir")}
                  </button>
                )}
                {!sinMuestra(e) && (
                  <button type="button" data-validar={e.id} className={`btn btn-peq ${e.estado === "validado" ? "btn-borde" : "btn-primario"}`} disabled={ocupado} onClick={() => void validar()}>
                    {prueba.enviando ? t("e.est_enviando") : e.estado === "validado" ? t("e.est_revalidar") : t("e.est_validar")}
                  </button>
                )}
                {!confirmar && (
                  <button type="button" data-borrar={e.id} className="btn btn-borde btn-peq" disabled={ocupado} onClick={() => setConfirmar(true)}>
                    <Trash2 className="i14" aria-hidden="true" />
                    {t("est8.borrar")}
                  </button>
                )}
              </div>
              {transcribe.trabajo && !transcribe.fin && <SeguirTrabajo id={transcribe.trabajo} alTerminar={(fin) => { setTranscribe({ trabajo: transcribe.trabajo, fin }); alCambiar(); }} />}
              {transcribe.fin?.estado === "hecho" && <p role="status" className="aviso-caja info [overflow-wrap:anywhere]">{t("est8.transcrita", { nombre: e.nombre })}</p>}
              {transcribe.fin?.estado === "fallido" && (
                <p role="alert" className="aviso-caja [overflow-wrap:anywhere]">{t("est8.transcribir_fallida", { nombre: e.nombre, error: errorDeResultado(transcribe.fin.resultado, idioma) ?? t("trabajo.fallido") })}</p>
              )}
              {transcribe.fallo && <p role="alert" className="aviso-caja [overflow-wrap:anywhere]">{transcribe.fallo}</p>}
              {confirmar && (
                <div role="group" aria-label={t("est8.borrar")} className="aviso-caja flex flex-col gap-2">
                  <span className="[overflow-wrap:anywhere]">{t("est8.borrar_pregunta", { nombre: e.nombre })}</span>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" data-borrar-si={e.id} className="btn btn-peligro" disabled={borrando} onClick={() => void borrar()}>
                      {borrando ? t("est8.borrando") : t("est8.borrar_si")}
                    </button>
                    <button type="button" className="btn btn-borde text-[var(--texto)] enabled:hover:text-[var(--primario)]" disabled={borrando} onClick={() => setConfirmar(false)}>
                      {t("est8.borrar_no")}
                    </button>
                  </div>
                </div>
              )}
              {falloBorrar && <p role="alert" className="aviso-caja [overflow-wrap:anywhere]">{falloBorrar}</p>}
            </div>
          </details>
        </div>
      </div>
    </div>,
    document.body,
  );
}
