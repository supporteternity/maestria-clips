"use client";
// Pantalla Vídeos y clips: brutos (subir, transcribir, recortar), clips con puntuación y, de la competencia, extraer estructura y escribir guion.
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Camera, ChevronDown, ChevronUp, Clapperboard, File, FileAudio, FileText, FileVideo, Film, Folder, Layers, Link2, Palette, PenLine, Radar, Scissors, Trash2, Upload, X } from "lucide-react";
import { llamar } from "@/lib/llamar";
import type { TrabajoVisto } from "@/lib/seguir-trabajo";
import { avisosIdioma } from "@/lib/publicar-ui";
import { cuerpoSubirBruto, cuerpoRecortar, resumenSubida, claveMotivoSaltado, type TipoSubida, type Saltado, minutosSegundos, errorDeResultado, brutoDeVideo, reelTranscrito, tituloBruto, conAyudaDescarga, transcribirVideoCompetencia, type VistaTexto, pideAceptarGrande, conAceptarGrande, gbDeMensaje, lugarDelFallo, type AccionCompetencia, conGuion, escucharSubirBruto, type GuionDeSubida, vecesCorto } from "@/lib/pantallas-b";
import { Pantalla } from "./Pantalla";
import { AvisoFallo, Vacio } from "./Estados";
import { SeguirTrabajo } from "./SeguirTrabajo";
import { PTeleprompter } from "./PTeleprompter";
import { PRehacerGuion, type GuionVisto } from "./PRehacerGuion";
import { PBiblioteca, EsqueletoFilas, PasosEstructura, TextoGuion, irASubirBruto } from "./PBiblioteca";
import { BotonReintentar, useFalloRed } from "./Conexion";
import { useCarga } from "./useCarga";
import { useIdioma } from "./Idioma";
import { CConfirmarGasto } from "./CConfirmarGasto";
import { MarcaRed } from "./CTarjetaReel";

/** F3 · Fila de una lista dentro de una tarjeta (separadas por una línea, como las filas de tabla de la maqueta). */
const FILA = "border-t border-[var(--borde)] py-3.5 first:border-t-0 first:pt-0 last:pb-0";

/** F3 · Pestaña de la pieza «pestanas» hecha con un radio (`.pestanas` solo da estilo a <button>): el radio sigue
 *  siendo el control (flechas del teclado, lector de pantalla) y el foco se ve en la pestaña. */
const PESTANA =
  "relative inline-flex cursor-pointer items-center gap-1.5 rounded-[9px] px-[13px] py-[7px] text-[13px] font-semibold text-[var(--texto-2)] transition-all has-[:checked]:bg-[var(--solido)] has-[:checked]:text-[var(--texto)] has-[:checked]:shadow-[0_1px_3px_rgb(15_26_51/.12)] has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-[var(--primario)]";
const ICONO_TIPO = { archivo: File, carpeta: Folder, enlace: Link2 } as const;

interface Bruto { id: string; origen: "archivo" | "youtube" | "url" | "grabacion"; url: string | null; nombre: string | null; creado_en: string; ruta?: string | null; duracion_s: number | null; transcripcion_ruta: string | null; guion_id?: string | null; guion_tema?: string | null }
interface Clip { id: string; inicio_s: number; fin_s: number; puntuacion: number | null }
interface VideoComp {
  id: string; url: string; red?: "instagram" | "tiktok"; vistas: number | null; duracion_s: number | null; transcripcion?: string | null;
  // Mejoras 19-dic: la tarjeta compacta (miniatura, @cuenta, × media) en vez de la URL en crudo.
  usuario?: string; veces_sobre_media?: number | null; fotograma_url?: string | null;
}
interface Estructura { id: string; nombre: string; pasos: { tipo: string; resumen: string }[] }
interface Seguido { id: string; etiqueta: "b.vid.descarga" | "b.vid.transcripcion" | "b.vid.recorte" | "b.vid.completo_trabajo"; bruto?: string; url?: string }

function useTextoError() {
  const { t } = useIdioma();
  return (e: { codigo: string; mensaje: string }) => (e.codigo === "error_red" ? t("app.error_red") : e.mensaje);
}

function Clips({ brutoId }: { brutoId: string }) {
  const { t } = useIdioma();
  const { carga, recargar } = useCarga<{ clips: Clip[] }>(`/api/brutos/${brutoId}/clips`);
  if (carga.cargando) return <EsqueletoFilas filas={2} />;
  if (carga.fallo) return <AvisoFallo tipo={carga.fallo} reintentar={recargar} />;
  if (carga.datos.clips.length === 0) return <p className="sub">{t("b.vid.vacio_clips")}</p>;
  return (
    <ul className="flex flex-col gap-2">
      {carga.datos.clips.map((c) => (
        <li key={c.id} className="flex flex-wrap items-center gap-2 rounded-2xl border border-[var(--borde)] bg-[var(--solido)] px-3 py-2">
          <Scissors className="i14 text-[var(--texto-3)]" />
          <span className="font-semibold tabular-nums">{minutosSegundos(c.inicio_s)}–{minutosSegundos(c.fin_s)}</span>
          <span className={`chip ${c.puntuacion === null ? "gris" : "ok"}`}>{c.puntuacion === null ? t("b.vid.sin_puntuacion") : t("b.vid.puntuacion", { n: Math.round(c.puntuacion * 100) / 100 })}</span>
          <Link className="btn btn-borde btn-peq ml-auto" href={`/versiones?clip=${encodeURIComponent(c.id)}`}><Clapperboard className="i14" />{t("b.vid.hacer_versiones")}</Link>
        </li>
      ))}
    </ul>
  );
}

/** Mejoras 19-dic: «Vídeo completo» sirve hasta esto (el modo tramo del motor recortar). */
const COMPLETO_MAX_S = 90;

type PedidoBruto = "transcribir" | "recortar" | "completo";

function FilaBruto({ b, alPedir, alBorrado, claveClips, resaltado, pidiendo }: { b: Bruto; alPedir: (tipo: PedidoBruto, id: string, cuerpo?: { max_clips?: number }) => void; alBorrado: () => void; claveClips: number; resaltado?: boolean; pidiendo?: boolean }) {
  const { t, idioma } = useIdioma();
  const textoError = useTextoError();
  const titulo = tituloBruto(b, idioma);
  const [verClips, setVerClips] = useState(false);
  /** N4 · SC-003: «Cuántos clips» opcional (vacío = según la duración). */
  const [cuantos, setCuantos] = useState("");
  const cuerpoCuantos = cuerpoRecortar(cuantos);
  const transcrito = b.transcripcion_ruta !== null;
  /** Mejoras 19-dic: transcrito, «Transcribir» pasa a «Volver a transcribir» con confirmación; borrar el original, también. */
  const [confirmar, setConfirmar] = useState<"transcribir" | "borrar" | null>(null);
  const [borrando, setBorrando] = useState(false);
  const [falloBorrar, setFalloBorrar] = useState<string | null>(null);
  const largo = b.duracion_s !== null && b.duracion_s > COMPLETO_MAX_S;
  const fila = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (resaltado) {
      fila.current?.scrollIntoView?.({ block: "center" });
      fila.current?.focus();
    }
  }, [resaltado]);

  async function borrar() {
    setBorrando(true);
    setFalloBorrar(null);
    const r = await llamar(`/api/brutos/${encodeURIComponent(b.id)}`, { metodo: "DELETE" });
    setBorrando(false);
    // 404: ya no estaba (otra pestaña): la lista se pone al día igual.
    if (r.error && r.estado !== 404) return setFalloBorrar(textoError(r.error));
    setConfirmar(null);
    alBorrado();
  }

  return (
    <li ref={fila} id={`bruto-${b.id}`} tabIndex={resaltado ? -1 : undefined} className={`${FILA} ${resaltado ? "rounded-xl outline-2 outline-offset-4 outline-[var(--primario)]" : ""}`}>
      <div className="flex items-start gap-3">
        <span aria-hidden="true" className="grid size-[38px] flex-none place-items-center rounded-xl bg-[var(--primario-suave)] text-[var(--primario)] [.dark_&]:text-[#a9c1ff]"><FileVideo /></span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="chip gris">{t(`b.vid.origen_${b.origen}`)}</span>
            <span className={`chip ${transcrito ? "ok" : "aviso"}`}>{transcrito ? t("b.vid.transcrito") : t("b.vid.sin_transcribir")}</span>
            <span className="sub">{t("b.vid.duracion", { d: minutosSegundos(b.duracion_s) })}</span>
          </div>
          {b.guion_tema && <p className="sub mt-1 flex min-w-0 items-center gap-1.5 [overflow-wrap:anywhere]"><FileText className="i14 flex-none" aria-hidden="true" />{t("fr016.del_guion", { tema: b.guion_tema })}</p>}
          <p className="mt-1 font-medium [overflow-wrap:anywhere]">{"texto" in titulo ? titulo.texto : t("b.vid.subido_el", { fecha: titulo.subido })}</p>
        </div>
      </div>
      <div className="mt-2.5 flex flex-wrap gap-2">
        {!transcrito && <button className="btn btn-primario btn-peq" disabled={pidiendo} onClick={() => alPedir("transcribir", b.id)}><FileAudio className="i14" />{t("b.vid.transcribir")}</button>}
        {transcrito && (
          <>
            <button className="btn btn-primario btn-peq" disabled={largo || pidiendo} aria-describedby={`completo-ayuda-${b.id}`} onClick={() => alPedir("completo", b.id)}><Film className="i14" />{t("b.vid.completo")}</button>
            <button className="btn btn-borde btn-peq" disabled={!cuerpoCuantos || pidiendo} onClick={() => cuerpoCuantos && alPedir("recortar", b.id, cuerpoCuantos)}><Scissors className="i14" />{t("b.vid.recortar")}</button>
          </>
        )}
        <button className="btn btn-borde btn-peq" aria-expanded={verClips} onClick={() => setVerClips(!verClips)}>{verClips ? <ChevronUp className="i14" /> : <ChevronDown className="i14" />}{verClips ? t("b.vid.ocultar_clips") : t("b.vid.ver_clips")}</button>
        {transcrito && confirmar !== "transcribir" && <button className="btn btn-borde btn-peq" onClick={() => setConfirmar("transcribir")}><FileAudio className="i14" />{t("b.vid.retranscribir")}</button>}
        {confirmar !== "borrar" && <button className="btn btn-peligro btn-peq" onClick={() => { setFalloBorrar(null); setConfirmar("borrar"); }}><Trash2 className="i14" aria-hidden="true" />{t("b.vid.borrar")}</button>}
      </div>
      {!transcrito && <p className="sub mt-1">{t("b.vid.recortar_ayuda")}</p>}
      {transcrito && <p id={`completo-ayuda-${b.id}`} className={largo ? "aviso-caja mt-2" : "sub mt-1"}>{t(largo ? "b.vid.completo_largo" : "b.vid.completo_ayuda")}</p>}
      {confirmar === "transcribir" && (
        <div role="group" aria-label={t("b.vid.retranscribir")} className="aviso-caja info mt-2 flex flex-col gap-2">
          <span>{t("b.vid.retranscribir_pregunta")}</span>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn btn-primario btn-peq" disabled={pidiendo} onClick={() => { setConfirmar(null); alPedir("transcribir", b.id); }}>{t("b.vid.retranscribir_si")}</button>
            <button type="button" className="btn btn-borde btn-peq" onClick={() => setConfirmar(null)}>{t("b.vid.cancelar")}</button>
          </div>
        </div>
      )}
      {confirmar === "borrar" && (
        <div role="group" aria-label={t("b.vid.borrar")} className="aviso-caja mt-2 flex flex-col gap-2">
          <span>{t("b.vid.borrar_pregunta")}</span>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn btn-peligro btn-peq" disabled={borrando} onClick={() => void borrar()}>{borrando ? t("b.vid.borrando") : t("b.vid.borrar_si")}</button>
            <button type="button" className="btn btn-borde btn-peq" disabled={borrando} onClick={() => setConfirmar(null)}>{t("b.vid.cancelar")}</button>
          </div>
          {falloBorrar && <p role="alert">{falloBorrar}</p>}
        </div>
      )}
      {transcrito && (
        <div className="mt-2">
          <label className="et !mt-0" htmlFor={`cuantos-${b.id}`}>{t("n4.cuantos")}</label>
          <input id={`cuantos-${b.id}`} className="!w-28" inputMode="numeric" pattern="[0-9]*" maxLength={2} autoComplete="off" value={cuantos} onChange={(e) => setCuantos(e.target.value)} aria-invalid={!cuerpoCuantos} aria-describedby={`cuantos-ayuda-${b.id}`} />
          <p id={`cuantos-ayuda-${b.id}`} className="sub mt-1">{t("n4.cuantos_ayuda")}</p>
          {!cuerpoCuantos && <p role="alert" className="aviso-caja mt-2">{t("n4.cuantos_invalido")}</p>}
        </div>
      )}
      {verClips && (
        <div className="mt-3">
          <h3 className="titulo-seccion mb-2">{t("b.vid.clips")}</h3>
          <Clips key={claveClips} brutoId={b.id} />
        </div>
      )}
    </li>
  );
}

function FilaCompetencia({ v, bruto, alTranscribir }: { v: VideoComp; bruto: { id: string; transcrito: boolean } | null; alTranscribir: () => void }) {
  const { t, idioma } = useIdioma();
  const textoError = useTextoError();
  const [ocupado, setOcupado] = useState<AccionCompetencia | null>(null);
  const [fallo, setFallo] = useState<{ que: AccionCompetencia; texto: string } | null>(null);
  const falloRed = useFalloRed();
  const [reintento, setReintento] = useState<AccionCompetencia | null>(null);
  /** T16: la vista previa que espera el sí (CConfirmarGasto) y quién espera la respuesta. */
  const [gasto, setGasto] = useState<VistaTexto | null>(null);
  const responderGasto = useRef<((si: { confirmarTope: boolean } | null) => void) | null>(null);
  const [soloPie, setSoloPie] = useState(false);
  /** ui-3: tras «Sí» el botón queda desactivado; el foco va al estado de la fila. */
  const botonTranscribir = useRef<HTMLButtonElement>(null);
  const estadoFila = useRef<HTMLParagraphElement>(null);
  const trasSi = useRef(false);
  const [estructura, setEstructura] = useState<Estructura | null>(null);
  const [tema, setTema] = useState("");
  const [guion, setGuion] = useState<GuionVisto | null>(null);
  const [teleprompter, setTeleprompter] = useState(false);
  const transcrito = reelTranscrito(v, bruto);
  const transcribiendo = ocupado === "transcribir" && !gasto;
  /** FR-016: «Subir el bruto» lleva el guion que se está viendo. */
  const subirBruto = () => guion && irASubirBruto({ id: guion.id, tema: guion.tema ?? tema.trim() });
  // Va después de la limpieza de la caja (que devuelve el foco a quien la abrió) y la corrige si ese ya no sirve.
  useEffect(() => {
    if (transcribiendo && trasSi.current) estadoFila.current?.focus();
    trasSi.current = false;
  }, [transcribiendo]);
  useEffect(() => { if (estructura || guion) window.dispatchEvent(new Event("mclips:biblioteca")); }, [estructura, guion]); // N10: la Biblioteca se vuelve a leer

  async function extraer() {
    setFallo(null);
    setReintento(null);
    setOcupado("estructura");
    const r = await llamar<{ estructura: Estructura }>("/api/estructuras", { metodo: "POST", cuerpo: { video_competencia_id: v.id } });
    setOcupado(null);
    if (r.error) return fallar(r.error, "estructura");
    setEstructura(r.datos.estructura);
    setGuion(null);
  }
  /** T16 (diseño 2026-12-18 §7.5): pide su texto a ScrapeCreators (1 crédito con confirmación), sin bajar el reel. */
  async function transcribir() {
    setFallo(null);
    setReintento(null);
    setSoloPie(false);
    setOcupado("transcribir");
    const r = await transcribirVideoCompetencia(v.id, {
      llamar,
      confirmar: (vista) => new Promise((resolver) => { responderGasto.current = resolver; setGasto(vista); }),
    });
    setOcupado(null);
    if ("cancelado" in r) return;
    if (!r.ok) return fallar(r.error, "transcribir");
    if (r.de === "pie") setSoloPie(true);
    else alTranscribir();
  }
  function responder(si: { confirmarTope: boolean } | null) {
    trasSi.current = !!si;
    setGasto(null);
    responderGasto.current?.(si);
    responderGasto.current = null;
  }
  /** Regla 22: sin red, el fallo ofrece Reintentar (una vez, al pulsarlo). */
  function fallar(e: { codigo: string; mensaje: string }, que: AccionCompetencia) {
    const f = falloRed(e, textoError(e) || t("cont5.transcribir_fallo"));
    setFallo({ que, texto: f.texto });
    setReintento(f.sinRed ? que : null);
  }
  async function escribir(ev?: React.FormEvent) {
    ev?.preventDefault();
    if (!estructura) return;
    setFallo(null);
    setReintento(null);
    setOcupado("guion");
    const r = await llamar<{ guion: GuionVisto }>("/api/guiones", { metodo: "POST", cuerpo: { estructura_id: estructura.id, tema: tema.trim() } });
    setOcupado(null);
    if (r.error) return fallar(r.error, "guion");
    setGuion(r.datos.guion);
  }

  const cajaFallo = fallo && (
    <div role="alert" className="aviso-caja mt-2 flex flex-wrap items-center gap-3">
      <span className="flex-1">{fallo.texto}</span>
      {reintento && <BotonReintentar alPulsar={() => void (reintento === "estructura" ? extraer() : reintento === "transcribir" ? transcribir() : escribir())} desactivado={ocupado !== null} />}
    </div>
  );

  return (
    <li className={FILA}>
      <div className="flex items-center gap-2.5">
        {v.fotograma_url ? (
          <img src={v.fotograma_url} loading="lazy" alt={t("b.comp2.alt_gancho", { usuario: v.usuario ?? "" })} className="h-16 w-9 flex-none rounded-md object-cover" />
        ) : (
          <MarcaRed red={v.red ?? "instagram"} />
        )}
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="flex min-w-0 items-center gap-2 font-semibold">
            {v.fotograma_url && <MarcaRed red={v.red ?? "instagram"} />}
            <span className="truncate">{v.usuario ? `@${v.usuario}` : t(v.red === "tiktok" ? "b.comp2.ver_tiktok" : "b.comp2.ver_instagram")}</span>
            {v.veces_sobre_media != null && <span className="chip gris whitespace-nowrap" title={t("b.comp2.veces_ayuda")}>{vecesCorto(v.veces_sobre_media, idioma)}</span>}
          </span>
          <a className="inline-flex items-center gap-1 self-start text-[13px] font-medium text-[var(--primario)] underline underline-offset-2 [.dark_&]:text-[#a9c1ff]" href={v.url} target="_blank" rel="noopener noreferrer">
            {t(v.red === "tiktok" ? "b.comp2.ver_tiktok" : "b.comp2.ver_instagram")}
          </a>
        </div>
      </div>
      <div className="mt-2.5 flex flex-wrap items-center gap-2">
        <span className={`chip ${transcrito ? "ok" : "aviso"}`}>{transcrito ? t("b.vid.transcrito") : t("b.vid.sin_transcribir")}</span>
        {!transcrito && (
          <button ref={botonTranscribir} className="btn btn-borde btn-peq" disabled={ocupado !== null} onClick={() => void transcribir()}>
            <FileAudio className="i14" />
            {transcribiendo ? t("cont5.transcribiendo") : t("b.vid.transcribir")}
          </button>
        )}
        <button className="btn btn-borde btn-peq" disabled={ocupado !== null || !transcrito} aria-describedby={transcrito ? undefined : `ayuda-ext-${v.id}`} onClick={() => void extraer()}><Layers className="i14" />{ocupado === "estructura" ? t("b.vid.extrayendo") : t("b.vid.extraer")}</button>
      </div>
      {!transcrito && ocupado !== "transcribir" && !soloPie && <p id={`ayuda-ext-${v.id}`} className="sub mt-1">{t("b.vid.extraer_ayuda")}</p>}
      {gasto && (
        <div className="mt-2">
          <CConfirmarGasto
            titulo={t("b.comp2.v_titulo")}
            coste={gasto.coste_creditos}
            queHara={idioma === "en" ? gasto.que_pasara_en ?? gasto.que_pasara : gasto.que_pasara}
            avisos={avisosIdioma(gasto.avisos, gasto.avisos_en, idioma)}
            requiereExtra={gasto.requiere_confirmacion_extra}
            quedan={gasto.quedan}
            etiquetaConfirmar={t("b.comp2.v_si")}
            alConfirmar={(confirmarTope) => responder({ confirmarTope })}
            alCancelar={() => responder(null)}
            volverA={() => (botonTranscribir.current && !botonTranscribir.current.disabled ? botonTranscribir.current : estadoFila.current)}
          />
        </div>
      )}
      {transcribiendo && <p ref={estadoFila} tabIndex={-1} role="status" className="sub mt-1">{t("b.comp2.v_espera")}</p>}
      {soloPie && (
        <p role="status" className="aviso-caja mt-2">
          {t("b.comp2.v_pie")} <Link className="font-semibold underline underline-offset-2" href="/competencia">{t("b.comp2.v_ir_competencia")}</Link>
        </p>
      )}
      {fallo && lugarDelFallo(fallo.que) === "acciones" && cajaFallo}
      {estructura && (
        <div className="mt-3 rounded-2xl border border-[var(--borde)] bg-[var(--panel-2)] p-4">
          <div className="flex gap-4">
            {v.fotograma_url && <img src={v.fotograma_url} loading="lazy" alt={t("b.comp2.alt_gancho", { usuario: v.usuario ?? "" })} className="aspect-[9/16] w-24 flex-none self-start rounded-xl object-cover" />}
            <div className="min-w-0 flex-1">
              <p className="text-[15px] font-semibold [overflow-wrap:anywhere]">{t("b.vid.estructura", { nombre: estructura.nombre })}</p>
              <div className="mt-3"><PasosEstructura pasos={estructura.pasos} /></div>
            </div>
          </div>
          <form onSubmit={escribir} className="mt-4 flex flex-wrap items-end gap-3">
            <div className="min-w-0 flex-1 basis-56">
              <label className="et !mt-0" htmlFor={`tema-${v.id}`}>{t("b.vid.tema")}</label>
              <input id={`tema-${v.id}`} value={tema} onChange={(e) => setTema(e.target.value)} />
            </div>
            <button className="btn btn-primario" disabled={ocupado !== null || !tema.trim()}><PenLine />{ocupado === "guion" ? t("b.vid.escribiendo") : t("b.vid.escribir")}</button>
          </form>
          {fallo && lugarDelFallo(fallo.que) === "guion" && cajaFallo}
          {guion && (
            <div className="mt-4">
              <div className="mb-2 flex flex-wrap items-center gap-2">
                <h3 className="titulo-seccion">{t("b.vid.guion")}</h3>
                <span className="chip gris">{t("p.reh_version", { n: guion.version })}</span>
              </div>
              <TextoGuion texto={guion.texto} />
              <PRehacerGuion guion={guion} alRehacer={setGuion} />
              <div className="mt-3 flex flex-wrap gap-2">
                <button className="btn btn-primario" onClick={() => setTeleprompter(true)}><Camera />{t("p.tel_abrir")}</button>
                <button className="btn btn-borde" onClick={subirBruto} aria-describedby={`subir-ayuda-${v.id}`}><Upload />{t("p.tel_subir_bruto")}</button>
              </div>
              <p id={`subir-ayuda-${v.id}`} className="sub mt-1">{t("p.tel_subir_ayuda")}</p>
              {teleprompter && <PTeleprompter texto={guion.texto} alCerrar={() => setTeleprompter(false)} alSubirBruto={() => { setTeleprompter(false); setTimeout(subirBruto, 0); }} />}
            </div>
          )}
        </div>
      )}
    </li>
  );
}

/** F4a · V2-FR-029: un bruto compartido por enlace (GET /api/central/brutos-enlace). */
export interface BrutoCompartidoVisto { id: string; url: string; titulo: string | null; de: string; creado_en: string }

/** F4a · lista de «Brutos del cliente»: título (o el enlace), quién lo compartió y «Descargar» a este equipo. */
export function ListaBrutosCliente({ brutos, bajando, alDescargar }: { brutos: BrutoCompartidoVisto[]; bajando: Record<string, "va" | "ok" | string>; alDescargar?: (b: BrutoCompartidoVisto) => void }) {
  const { t } = useIdioma();
  if (!brutos.length) return <div className="vacio"><Link2 className="mx-auto mb-2" /><p>{t("v2.f4a.brutos_vacio")}</p></div>;
  return (
    <ul className="flex flex-col">
      {brutos.map((b) => {
        const estado = bajando[b.id];
        const seguro = /^https?:\/\//i.test(b.url) ? b.url : null;
        return (
          <li key={b.id} className={FILA}>
            <div className="flex flex-wrap items-center gap-3">
              <span aria-hidden="true" className="grid size-[38px] flex-none place-items-center rounded-xl bg-[var(--primario-suave)] text-[var(--primario)] [.dark_&]:text-[#a9c1ff]"><Link2 /></span>
              <div className="min-w-0 flex-1">
                <p className="font-medium [overflow-wrap:anywhere]">{b.titulo ?? b.url}</p>
                <p className="sub [overflow-wrap:anywhere]">
                  {seguro ? <a href={seguro} target="_blank" rel="noopener noreferrer" className="underline-offset-2 hover:underline">{b.url}</a> : b.url}
                  {b.de && <> · {t("v2.f4a.de", { quien: b.de })}</>}
                </p>
              </div>
              {alDescargar && (
                <button type="button" className="btn btn-borde btn-peq" disabled={estado === "va" || estado === "ok"} onClick={() => alDescargar(b)}>
                  <Upload className="i14 rotate-180" aria-hidden="true" />{estado === "va" ? t("v2.f4a.descargando") : t("v2.f4a.descargar")}
                </button>
              )}
            </div>
            {estado === "ok" && <p role="status" className="sub mt-1.5">{t("v2.f4a.bajado")}</p>}
            {estado && estado !== "va" && estado !== "ok" && <p role="alert" className="aviso-caja mt-1.5">{estado}</p>}
          </li>
        );
      })}
    </ul>
  );
}

/** F4a · sección «Brutos del cliente» (solo en modo central: en local la ruta da 404 y la sección no sale). Cualquiera
 *  con acceso al cliente comparte un enlace; «Descargar» lo baja con POST /api/brutos { url } (motor descargar).
 *  Sin `alBajar` («Mis brutos» del usuario, auditoría 18-dic) solo se comparte y se ve: sin «Descargar». */
export function BrutosCliente({ alBajar, pantallaPropia }: { alBajar?: (trabajo: string, url: string) => void; pantallaPropia?: boolean }) {
  const { t } = useIdioma();
  const textoError = useTextoError();
  const [lista, setLista] = useState<BrutoCompartidoVisto[] | null | "fallo">(null);
  const [visible, setVisible] = useState(false);
  /** Por qué no sale la sección (404: sin central; 409: sin cliente elegido): en «Mis brutos» se explica en vez de quedar en blanco. */
  const [oculta, setOculta] = useState<404 | 409 | null>(null);
  const [url, setUrl] = useState("");
  const [titulo, setTitulo] = useState("");
  const [compartiendo, setCompartiendo] = useState(false);
  const [aviso, setAviso] = useState<{ ok: boolean; texto: string } | null>(null);
  const [bajando, setBajando] = useState<Record<string, string>>({});

  async function cargar() {
    const r = await llamar<{ brutos: BrutoCompartidoVisto[] }>("/api/central/brutos-enlace");
    if (r.error && (r.estado === 404 || r.estado === 409)) {
      setOculta(r.estado);
      return setVisible(false);
    }
    setOculta(null);
    setVisible(true);
    setLista(r.error ? "fallo" : r.datos.brutos);
  }
  useEffect(() => {
    void cargar();
  }, []);

  async function compartir(ev: React.FormEvent) {
    ev.preventDefault();
    setCompartiendo(true);
    setAviso(null);
    const r = await llamar("/api/central/brutos-enlace", { metodo: "POST", cuerpo: { url: url.trim(), ...(titulo.trim() ? { titulo: titulo.trim() } : {}) } });
    setCompartiendo(false);
    if (r.error) return setAviso({ ok: false, texto: textoError(r.error) });
    setUrl("");
    setTitulo("");
    setAviso({ ok: true, texto: t("v2.f4a.compartido") });
    await cargar();
  }

  async function descargar(b: BrutoCompartidoVisto) {
    setBajando((x) => ({ ...x, [b.id]: "va" }));
    const r = await llamar<{ trabajo_id: string }>("/api/brutos", { metodo: "POST", cuerpo: { url: b.url } });
    if (r.error) return setBajando((x) => ({ ...x, [b.id]: textoError(r.error) }));
    setBajando((x) => ({ ...x, [b.id]: "ok" }));
    alBajar?.(r.datos.trabajo_id, b.url);
  }

  if (!visible) return pantallaPropia && oculta ? <p className="sub">{t(oculta === 409 ? "v2.f4a.brutos_sin_cliente" : "v2.f4a.brutos_solo_central")}</p> : null;
  return (
    <section className="vidrio tarjeta" aria-labelledby="brutos-cliente">
      <h2 id="brutos-cliente" className="titulo-seccion">{t("v2.f4a.brutos")}</h2>
      <p className="sub mt-1">{t("v2.f4a.brutos_sub")}</p>
      <form onSubmit={compartir} className="mt-3 flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1 basis-56">
          <label className="et !mt-0" htmlFor="bc-url">{t("v2.f4a.compartir_url")}</label>
          <input id="bc-url" type="url" value={url} onChange={(e) => setUrl(e.target.value)} autoComplete="off" />
        </div>
        <div className="min-w-0 flex-1 basis-40">
          <label className="et !mt-0" htmlFor="bc-titulo">{t("v2.f4a.compartir_titulo")}</label>
          <input id="bc-titulo" value={titulo} onChange={(e) => setTitulo(e.target.value)} maxLength={200} autoComplete="off" />
        </div>
        <button className="btn btn-primario" disabled={compartiendo || !/^https?:\/\/\S+$/i.test(url.trim())}><Link2 />{compartiendo ? t("v2.f4a.compartiendo") : t("v2.f4a.compartir")}</button>
      </form>
      {aviso && <p role={aviso.ok ? "status" : "alert"} className={`aviso-caja mt-3 ${aviso.ok ? "info" : ""}`}>{aviso.texto}</p>}
      <div className="mt-3">
        {lista === null ? <EsqueletoFilas filas={2} /> : lista === "fallo" ? <AvisoFallo tipo="red" reintentar={() => void cargar()} /> : <ListaBrutosCliente brutos={lista} bajando={bajando} alDescargar={alBajar ? (b) => void descargar(b) : undefined} />}
      </div>
    </section>
  );
}

export function BVideos() {
  const { t, idioma } = useIdioma();
  const textoError = useTextoError();
  const brutos = useCarga<{ brutos: Bruto[] }>("/api/brutos");
  const competencia = useCarga<{ videos: VideoComp[] }>("/api/videos-competencia");
  const [ruta, setRuta] = useState("");
  /** N4 · FR-018: archivo, carpeta o enlace. */
  const [tipoSubida, setTipoSubida] = useState<TipoSubida>("archivo");
  const [resumen, setResumen] = useState<{ subidos: number; saltados: Saltado[] } | null>(null);
  const [subiendo, setSubiendo] = useState(false);
  const [fallo, setFallo] = useState<string | null>(null);
  const [seguidos, setSeguidos] = useState<Seguido[]>([]);
  /** §6.5: brutos con un POST en marcha; sus botones de pedir se desactivan (un doble clic no manda dos). */
  const [pidiendo, setPidiendo] = useState<string[]>([]);
  const [fallidos, setFallidos] = useState<Record<string, string>>({});
  const [claveClips, setClaveClips] = useState(0);
  /** Mejoras 19-dic: el clip que dejó «Vídeo completo» (por trabajo), para ir a editarlo con estilos. */
  const [completos, setCompletos] = useState<Record<string, string>>({});
  /** «Más clips de este vídeo» (galería) llega con ?bruto=<id>: esa fila se señala. */
  const [brutoPedido, setBrutoPedido] = useState<string | null>(null);
  useEffect(() => setBrutoPedido(new URLSearchParams(window.location.search).get("bruto")), []);
  /** FR-046: archivo o enlace de más de 5 GB pendiente de confirmar (se reenvía con aceptar_grande; H36 para enlaces). */
  const [grande, setGrande] = useState<{ cuerpo: { archivo: string } | { url: string }; gb: string | null } | null>(null);
  /** FR-016: el guion del que sale lo que se va a subir (lo pone «Subir el bruto» del guion o del teleprompter). */
  const [guionSubida, setGuionSubida] = useState<GuionDeSubida | null>(null);
  useEffect(() => escucharSubirBruto(window, setGuionSubida), []);

  const alTerminar = (s: Seguido) => (fin: TrabajoVisto) => {
    if (fin.estado === "fallido") {
      const texto = errorDeResultado(fin.resultado, idioma) ?? "";
      setFallidos((f) => ({ ...f, [s.id]: s.etiqueta === "b.vid.descarga" ? conAyudaDescarga(texto, t("n4.descarga_ayuda")) : texto }));
      // H36 (FR-046, regla 45): el enlace de más de 5 GB falla en su trabajo, no al pedirlo: misma confirmación que un archivo.
      const r = fin.resultado as { error?: unknown; codigo?: unknown } | null;
      if (s.url && r?.codigo === "archivo_grande") setGrande({ cuerpo: { url: s.url }, gb: typeof r.error === "string" ? gbDeMensaje(r.error) : null });
    }
    const clip = (fin.resultado as { datos?: { clip_id?: unknown } } | null)?.datos?.clip_id;
    if (s.etiqueta === "b.vid.completo_trabajo" && fin.estado === "hecho" && typeof clip === "string") setCompletos((c) => ({ ...c, [s.id]: clip }));
    brutos.recargar();
    setClaveClips((n) => n + 1);
  };

  /** `aceptado`: el archivo o enlace de más de 5 GB que se confirmó; se reenvía tal cual con aceptar_grande. */
  async function subir(ev?: React.FormEvent, aceptado?: { archivo: string } | { url: string }) {
    ev?.preventDefault();
    const aceptarGrande = !!aceptado;
    const base = aceptado ?? cuerpoSubirBruto(ruta, tipoSubida);
    if (!base) return;
    const cuerpo = conGuion(aceptado ? conAceptarGrande(aceptado) : base, guionSubida);
    setFallo(null);
    setGrande(null);
    setResumen(null);
    setSubiendo(true);
    const r = await llamar<{ trabajo_id?: string; bruto?: unknown; brutos?: unknown[]; saltados?: Saltado[] }>("/api/brutos", { metodo: "POST", cuerpo });
    setSubiendo(false);
    if (r.error && !aceptarGrande && "archivo" in base && pideAceptarGrande(r.error, r.estado)) return setGrande({ cuerpo: base, gb: gbDeMensaje(r.error.mensaje) });
    if (r.error) return setFallo(textoError(r.error));
    setRuta("");
    setGuionSubida(null);
    if ("carpeta" in base) setResumen(resumenSubida(r.datos));
    if (r.datos.trabajo_id) setSeguidos((s) => [{ id: r.datos.trabajo_id!, etiqueta: "b.vid.descarga", ...("url" in base && !aceptarGrande ? { url: base.url } : {}) }, ...s]);
    brutos.recargar();
  }

  async function pedir(tipo: PedidoBruto, id: string, cuerpoRecorte: { max_clips?: number } = {}) {
    setFallo(null);
    setPidiendo((p) => [...p, id]);
    const r =
      tipo === "transcribir"
        ? await llamar<{ trabajo_id: string }>("/api/transcripciones", { metodo: "POST", cuerpo: { video: id } })
        : await llamar<{ trabajo_id: string }>(`/api/brutos/${id}/recortar`, { metodo: "POST", cuerpo: tipo === "completo" ? { completo: true } : cuerpoRecorte });
    setPidiendo((p) => p.filter((x) => x !== id));
    if (r.error) return setFallo(textoError(r.error));
    const etiqueta = tipo === "transcribir" ? "b.vid.transcripcion" : tipo === "completo" ? "b.vid.completo_trabajo" : "b.vid.recorte";
    setSeguidos((s) => [{ id: r.datos.trabajo_id, etiqueta, bruto: id }, ...s]);
  }

  const hayTrabajo = seguidos.length > 0;
  return (
    <Pantalla titulo="b.titulo_videos">
      <p className="sub">{t("b.vid.sub")}</p>
      {fallo && <p role="alert" className="aviso-caja">{fallo}</p>}

      <div className="vidrio tarjeta">
        <h2 className="titulo-seccion">{t("b.vid.subir")}</h2>
        <form onSubmit={subir} className="mt-3 flex flex-wrap items-end gap-3">
          <fieldset className="w-full min-w-0">
            <legend className="mb-1.5 text-[12px] font-semibold text-[var(--texto-2)]">{t("n4.tipo")}</legend>
            <div className="pestanas flex-wrap">
              {(["archivo", "carpeta", "enlace"] as const).map((tipo) => {
                const Icono = ICONO_TIPO[tipo];
                return (
                  <label key={tipo} className={PESTANA}>
                    <input type="radio" name="vid-tipo" className="sr-only" value={tipo} checked={tipoSubida === tipo} onChange={() => { setTipoSubida(tipo); setGrande(null); setResumen(null); }} />
                    <Icono className="i14" />
                    {t(`n4.tipo_${tipo}`)}
                  </label>
                );
              })}
            </div>
          </fieldset>
          <div className="min-w-0 flex-1 basis-56">
            <label className="et !mt-0" htmlFor="vid-ruta">{t(tipoSubida === "carpeta" ? "n4.ruta_carpeta" : tipoSubida === "enlace" ? "n4.ruta_enlace" : "b.vid.ruta")}</label>
            <input id="vid-ruta" value={ruta} onChange={(e) => { setRuta(e.target.value); setGrande(null); }} autoComplete="off" aria-describedby="vid-ayuda" />
          </div>
          <button className="btn btn-primario" disabled={subiendo || !cuerpoSubirBruto(ruta, tipoSubida)}><Upload />{subiendo ? t("b.vid.subiendo") : t("b.vid.subir_boton")}</button>
          {guionSubida && (
            <div className="flex w-full min-w-0 flex-wrap items-center gap-2">
              <span id="vid-guion" className="chip min-w-0 !whitespace-normal [overflow-wrap:anywhere]"><FileText className="i14 flex-none" aria-hidden="true" />{t("fr016.grabacion_guion", { tema: guionSubida.tema })}</span>
              <button type="button" className="btn btn-borde btn-peq" aria-describedby="vid-guion" onClick={() => { setGuionSubida(null); document.getElementById("vid-ruta")?.focus(); }}><X className="i14" />{t("fr016.quitar_guion")}</button>
            </div>
          )}
          <p id="vid-ayuda" className="sub w-full">{t(tipoSubida === "carpeta" ? "n4.ayuda_carpeta" : tipoSubida === "enlace" ? "n4.ayuda_enlace" : "b.vid.ruta_ayuda")}</p>
        </form>
        {resumen && (
          <div role="status" className="aviso-caja info mt-4 flex flex-col gap-1">
            <p className="font-semibold">{resumen.subidos === 1 ? t("n4.subidos_uno") : t("n4.subidos", { n: resumen.subidos })}</p>
            {resumen.saltados.length > 0 && (
              <>
                <p className="font-normal">{t("n4.saltados", { n: resumen.saltados.length })}</p>
                <ul className="list-disc pl-5 font-normal">
                  {resumen.saltados.map((s) => {
                    const clave = claveMotivoSaltado(s.motivo);
                    return <li key={s.nombre} className="[overflow-wrap:anywhere]">{s.nombre}: {clave ? t(clave) : s.motivo}</li>;
                  })}
                </ul>
              </>
            )}
          </div>
        )}
        {grande && (
          <div role="alertdialog" aria-labelledby="grande-titulo" aria-describedby="grande-texto" className="aviso-caja info mt-4 flex flex-col gap-2">
            <p id="grande-titulo" className="font-semibold">{grande.gb ? t("cont5.grande_titulo", { gb: grande.gb }) : t("cont5.grande_titulo_sin")}</p>
            <p id="grande-texto" className="font-normal [overflow-wrap:anywhere]">{t("cont5.grande_texto", { archivo: "url" in grande.cuerpo ? grande.cuerpo.url : (grande.cuerpo.archivo.split("/").pop() ?? "") })}</p>
            <div className="flex flex-wrap gap-2">
              <button className="btn btn-primario" disabled={subiendo} onClick={() => void subir(undefined, grande.cuerpo)}>{subiendo ? t("b.vid.subiendo") : t("cont5.grande_subir")}</button>
              <button className="btn btn-borde" disabled={subiendo} onClick={() => setGrande(null)}>{t("cont5.grande_cancelar")}</button>
            </div>
          </div>
        )}
      </div>

      {hayTrabajo && (
        <div className="vidrio tarjeta">
          <h2 className="titulo-seccion">{t("b.vid.trabajos")}</h2>
          <ul className="mt-3 flex flex-col gap-2">
            {seguidos.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{t(s.etiqueta)}</span>
                <SeguirTrabajo id={s.id} alTerminar={alTerminar(s)} />
                {fallidos[s.id] && <span role="alert" className="aviso-caja w-full">{fallidos[s.id]}</span>}
                {completos[s.id] && <Link className="btn btn-primario btn-peq" href={`/versiones?clip=${encodeURIComponent(completos[s.id])}`}><Palette className="i14" />{t("b.vid.elegir_estilos")}</Link>}
              </li>
            ))}
          </ul>
        </div>
      )}

      <BrutosCliente alBajar={(id, url) => setSeguidos((s) => [{ id, etiqueta: "b.vid.descarga", url }, ...s])} />

      <div className="vidrio tarjeta">
        <h2 className="titulo-seccion">{t("b.vid.brutos")}</h2>
        <div className="mt-3">
          {brutos.carga.cargando ? (
            <EsqueletoFilas filas={2} />
          ) : brutos.carga.fallo ? (
            <AvisoFallo tipo={brutos.carga.fallo} reintentar={brutos.recargar} />
          ) : brutos.carga.datos.brutos.length === 0 ? (
            <Vacio icono={<FileVideo aria-hidden="true" />} texto={t("b.vid.vacio_brutos")} boton={t("vacio.subir_video")} onClick={() => document.getElementById("vid-ruta")?.focus()} />
          ) : (
            <ul className="flex flex-col">
              {brutos.carga.datos.brutos.map((b) => (
                <FilaBruto key={b.id} b={b} alPedir={(tipo, id, cuerpo) => void pedir(tipo, id, cuerpo)} alBorrado={brutos.recargar} claveClips={claveClips} resaltado={brutoPedido === b.id} pidiendo={pidiendo.includes(b.id)} />
              ))}
            </ul>
          )}
        </div>
      </div>

      <div className="vidrio tarjeta">
        <h2 className="titulo-seccion">{t("b.vid.comp")}</h2>
        <p className="sub mt-1">{t("b.vid.comp_sub")}</p>
        <div className="mt-3">
          {competencia.carga.cargando ? (
            <EsqueletoFilas filas={2} />
          ) : competencia.carga.fallo ? (
            <AvisoFallo tipo={competencia.carga.fallo} reintentar={competencia.recargar} />
          ) : competencia.carga.datos.videos.length === 0 ? (
            <Vacio icono={<Radar aria-hidden="true" />} texto={t("b.vid.vacio_comp")} boton={t("vacio.ir_competencia")} href="/competencia" />
          ) : (
            // Mejoras 19-dic: plegable; con más de 5 reels empieza cerrado para no tapar el resto de la pantalla.
            <details open={competencia.carga.datos.videos.length <= 5}>
              <summary className="cursor-pointer py-1 font-semibold">{t("b.vid.comp_ver", { n: competencia.carga.datos.videos.length })}</summary>
              <ul className="mt-2 flex flex-col">
                {competencia.carga.datos.videos.map((v) => (
                  <FilaCompetencia key={v.id} v={v} bruto={brutos.carga.cargando || brutos.carga.fallo ? null : brutoDeVideo(brutos.carga.datos.brutos, v.url)} alTranscribir={() => { brutos.refrescar(); competencia.refrescar(); }} />
                ))}
              </ul>
            </details>
          )}
        </div>
      </div>
      <PBiblioteca />
    </Pantalla>
  );
}
