"use client";
// Pantalla Guiones (/guiones; front fácil, Fase 3 y maqueta v3 `V.guiones`): recorrido en 3 pasos visibles
// 1) elige un vídeo de la competencia (rejilla con la foto del gancho, o pega un enlace) → 2) «Sacar el guion» (un botón:
// transcribir → estructura → guion) → 3) tu guion, editable, con el vídeo original al lado, «Rehacer», teleprompter y
// «Grabar y editar». Debajo, «Mis guiones» en tarjetas con la foto del vídeo de origen.
// `?guion=<id>` abre ese guion (paso 3); `?video=<id>` empieza en el paso 2 con ese vídeo.
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronRight, Link2, MonitorPlay, Radar, Video } from "lucide-react";
import type { VideoCompetencia } from "@/lib/competencia";
import { segundosDeGuion, urlGrabar, videoDeEnlace } from "@/lib/guiones-ui";
import { CTarjetaReel } from "./CTarjetaReel";
import { AvisoFallo, Vacio } from "./Estados";
import { GSacarGuion } from "./GSacarGuion";
import { useIdioma } from "./Idioma";
import { Pantalla } from "./Pantalla";
import { EVENTO_BIBLIOTECA, EsqueletoFilas, FotoGancho, PBiblioteca, type GuionAbierto } from "./PBiblioteca";
import { PRehacerGuion } from "./PRehacerGuion";
import { PTeleprompter } from "./PTeleprompter";
import { useCarga } from "./useCarga";

type Paso = 1 | 2 | 3;
const PASOS = [1, 2, 3] as const;

/** Paso 3: el guion editable a la izquierda y el vídeo original a la derecha. */
function TuGuion({ abierto, video, alRehacer }: { abierto: GuionAbierto; video: VideoCompetencia | null; alRehacer: (a: GuionAbierto) => void }) {
  const { t } = useIdioma();
  const router = useRouter();
  const { guion } = abierto;
  // Los retoques a mano son de esta vista (el teleprompter los lee); «Rehacer» guarda una versión nueva y la pone aquí.
  const [texto, setTexto] = useState(guion.texto);
  // G1: sin `key` (remontar perdía el aviso de PRehacerGuion); al cambiar de guion se carga su texto.
  useEffect(() => setTexto(guion.texto), [guion.id, guion.texto]);
  const [teleprompter, setTeleprompter] = useState(false);
  const grabar = urlGrabar({ id: guion.id, tema: guion.tema });
  return (
    <div className="gui3-estudio guion">
      <div className="vidrio tarjeta min-w-0">
        <div className="fila mb-3">
          <h2 className="titulo-seccion [overflow-wrap:anywhere]">{guion.tema}</h2>
          <span className="chip ok">{t("gui3.duracion", { n: segundosDeGuion(texto) })}</span>
          <span className="chip gris">{t("p.reh_version", { n: guion.version })}</span>
          {/* Como la maqueta v3: rehacer en la fila del título, tras un espaciador; en móvil baja de línea. */}
          <span className="sp" />
          <PRehacerGuion enLinea guion={guion} alRehacer={(g) => alRehacer({ ...abierto, guion: { ...g, tema: g.tema ?? guion.tema } })} />
        </div>
        <label className="sr-only" htmlFor="gui3-texto">{t("gui3.texto")}</label>
        <textarea id="gui3-texto" className="gui3-texto mt-3" value={texto} onChange={(e) => setTexto(e.target.value)} aria-describedby="gui3-texto-ayuda" />
        <p id="gui3-texto-ayuda" className="sub mt-1">{t("gui3.texto_ayuda")}</p>
        <div className="fila mt-4">
          <Link className="btn btn-primario btn-grande" href={grabar}><Video />{t("gui3.grabar")}</Link>
          <button type="button" className="btn btn-borde btn-grande" onClick={() => setTeleprompter(true)}><MonitorPlay />{t("p.tel_abrir")}</button>
        </div>
        {teleprompter && <PTeleprompter texto={texto} alCerrar={() => setTeleprompter(false)} alSubirBruto={() => { setTeleprompter(false); router.push(grabar); }} />}
      </div>
      <div className="mx-auto w-full max-w-[220px]">
        <p className="sub mb-1.5">{t("gui3.original")}</p>
        <FotoGancho src={video?.fotograma_url} alt={video ? t("b.comp2.alt_gancho", { usuario: video.usuario }) : ""} texto={video ? `@${video.usuario}` : guion.tema} />
        {video ? (
          <a className="mt-2 inline-flex text-[13px] font-semibold text-[var(--primario)] underline underline-offset-2 [.dark_&]:text-[#a9c1ff]" href={video.url} target="_blank" rel="noopener noreferrer">
            {t(video.red === "tiktok" ? "b.comp2.ver_tiktok" : "b.comp2.ver_instagram")}
          </a>
        ) : (
          <p className="sub mt-2">{t("gui3.sin_original")}</p>
        )}
      </div>
    </div>
  );
}

export function GGuiones() {
  const { t } = useIdioma();
  const competencia = useCarga<{ videos: VideoCompetencia[] }>("/api/videos-competencia");
  const brutos = useCarga<{ brutos: { guion_id?: string | null }[] }>("/api/brutos");
  const listaVideos = "datos" in competencia.carga ? competencia.carga.datos?.videos : undefined;
  const videos = useMemo(() => listaVideos ?? [], [listaVideos]);
  // «Grabado»: algún bruto subido con ese guion (FR-016). Si /api/brutos falla, todos salen «Sin grabar».
  const listaBrutos = "datos" in brutos.carga ? brutos.carga.datos?.brutos : undefined;
  const grabados = useMemo(() => new Set((listaBrutos ?? []).flatMap((b) => (b.guion_id ? [b.guion_id] : []))), [listaBrutos]);
  const [paso, setPaso] = useState<Paso>(1);
  const [elegido, setElegido] = useState<string | null>(null);
  const [abierto, setAbierto] = useState<GuionAbierto | null>(null);
  const [enlace, setEnlace] = useState("");
  const [enlaceNo, setEnlaceNo] = useState(false);

  const subir = () => document.getElementById("gui3-pasos")?.scrollIntoView?.({ block: "start" });
  const elegir = (id: string) => {
    setElegido(id);
    setPaso(2);
  };
  // `?video=<id>`: «Hacer guion con este vídeo» desde otra pantalla empieza en el paso 2.
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("video");
    if (!id) return;
    setElegido(id);
    setPaso(2);
  }, []);
  const abrir = useCallback((a: GuionAbierto) => {
    setAbierto(a);
    setPaso(3);
    subir();
  }, []);
  /** Un guion nuevo (escrito o rehecho): se abre y «Mis guiones» se vuelve a leer. */
  const nuevo = (a: GuionAbierto) => {
    abrir(a);
    window.dispatchEvent(new Event(EVENTO_BIBLIOTECA));
  };

  function usarEnlace(ev: React.FormEvent) {
    ev.preventDefault();
    const v = videoDeEnlace(videos, enlace);
    setEnlaceNo(!v);
    if (v) elegir(v.id);
  }

  const video = videos.find((v) => v.id === elegido) ?? null;
  const videoAbierto = abierto?.videoId ? (videos.find((v) => v.id === abierto.videoId) ?? null) : null;
  const disponible: Record<Paso, boolean> = { 1: true, 2: !!video, 3: !!abierto };

  return (
    <Pantalla titulo="f1.guiones">
      <p className="sub">{t("gui3.sub")}</p>
      <nav id="gui3-pasos" aria-label={t("gui3.pasos")} className="scroll-mt-4">
        <ol className="gui3-recorrido">
          {PASOS.map((n) => (
            <li key={n} className="contents">
              {n > 1 && <ChevronRight className="flecha i14" aria-hidden="true" />}
              <button type="button" className={paso > n ? "hecho" : ""} aria-current={paso === n ? "step" : undefined} disabled={!disponible[n]} onClick={() => setPaso(n)}>
                <i aria-hidden="true">{n}</i>
                {t(`gui3.paso${n}`)}
              </button>
            </li>
          ))}
        </ol>
      </nav>

      {paso === 1 && (
        <div className="vidrio tarjeta">
          <div className="fila">
            <h2 className="titulo-seccion">{t("gui3.elige_titulo")}</h2>
            <span className="sp" />
            <form onSubmit={usarEnlace} className="fila w-full sm:w-auto">
              <label className="sr-only" htmlFor="gui3-enlace">{t("gui3.enlace")}</label>
              <input id="gui3-enlace" type="url" className="min-w-0 flex-1 basis-full sm:basis-auto sm:w-[300px]" placeholder={t("gui3.enlace")} value={enlace} onChange={(e) => { setEnlace(e.target.value); setEnlaceNo(false); }} autoComplete="off" />
              <button className="btn btn-borde" disabled={!enlace.trim() || competencia.carga.cargando}><Link2 />{t("gui3.usar_enlace")}</button>
            </form>
          </div>
          {enlaceNo && (
            <p role="alert" className="aviso-caja mt-3">
              {t("gui3.enlace_no")} <Link className="font-semibold underline underline-offset-2" href="/competencia">{t("vacio.ir_competencia")}</Link>
            </p>
          )}
          <p className="sub mb-3.5 mt-1">{t("gui3.elige_sub")}</p>
          {competencia.carga.cargando ? (
            <EsqueletoFilas filas={2} />
          ) : competencia.carga.fallo ? (
            <AvisoFallo tipo={competencia.carga.fallo} reintentar={competencia.recargar} />
          ) : videos.length === 0 ? (
            <Vacio icono={<Radar aria-hidden="true" />} texto={t("b.vid.vacio_comp")} boton={t("vacio.ir_competencia")} href="/competencia" />
          ) : (
            <ul className="gui3-galeria">
              {videos.map((v) => (
                <li key={v.id} className={elegido === v.id ? "elegido" : ""}>
                  <CTarjetaReel video={v} alAbrir={elegir} />
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {paso === 2 && video && (
        <GSacarGuion key={video.id} v={video} alTranscrito={competencia.refrescar} alListo={(guion) => nuevo({ guion, videoId: video.id })} />
      )}

      {paso === 3 && abierto && <TuGuion abierto={abierto} video={videoAbierto} alRehacer={nuevo} />}

      <PBiblioteca videos={videos} grabados={grabados} abierto={abierto?.guion.id ?? null} alAbrir={abrir} alElegir={() => { setPaso(1); subir(); }} />
    </Pantalla>
  );
}
