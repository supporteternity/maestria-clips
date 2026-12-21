"use client";
// F8 (Versiones v2): el estudio (?clip=<id>&estudio=1, docs/maqueta-versiones-v2.html vista 3). A la izquierda el vídeo con
// Antes / Después, la línea de tiempo con los trozos quitados, el control de calidad y el historial de ediciones; a la
// derecha el chat con Claude (VChat). Lógica pura en lib/estudio-vista.ts.
//
// Contrato (diseño 2026-12-13 §7–§9): GET /api/clips/:id/ediciones, GET /api/ediciones/:id, POST /api/ediciones/:id/chat
// y POST /api/ediciones/:id/cambios. Si la ruta de ediciones no existe (404), un aviso amable. Mientras se renderiza una
// edición nueva, la capa «Renderizando la edición N…» (SeguirTrabajo) deja ver la anterior; al terminar se pasa a la nueva.
// Front fácil 4b: el chat se pide en vivo (Accept: text/event-stream) y sus fases van a la terminal (VChat); si la
// respuesta llega en JSON (servidor viejo o pruebas), todo sigue como antes.
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, Clapperboard, Construction, Layers, Palette } from "lucide-react";
import { useIdioma } from "./Idioma";
import { AvisoFallo } from "./Estados";
import { SeguirTrabajo } from "./SeguirTrabajo";
import { VLineaTiempo } from "./VLineaTiempo";
import { VCalidad } from "./VCalidad";
import { VChat, type EnVivo, type Pendiente } from "./VChat";
import { llamar } from "@/lib/llamar";
import { idiomaGuardado, traducirError, type ErrorApi } from "@/lib/errores-ui";
import type { Resultado } from "@/lib/llamar";
import type { TrabajoVisto } from "@/lib/seguir-trabajo";
import type { Cambio } from "@/lib/edicion-cambios";
import { TOPE_DIA_POR_DEFECTO } from "@/lib/edicion-chat";
import { clipDeEdicion } from "@/lib/edicion-ui";
import { errorDeResultado } from "@/lib/pantallas-b";
import { duracion, fechaCorta, textoDeEdicion } from "@/lib/galeria-vista";
import {
  antesDespues,
  claveErrorChat,
  contarHoy,
  edicionDelEstudio,
  edicionEnMarcha,
  hiloDelChat,
  horaLocal,
  leerDetalleEdicion,
  leerEstudio,
  motivosDelError,
  recorteA40,
  textoArreglarCalidad,
  type DetalleEdicion,
  type EdicionEstudio,
  type Estudio,
} from "@/lib/estudio-vista";

type RespuestaChat = { edicion_id?: string; trabajo_id?: string };
type EventoChat = { fase: string; texto?: unknown; numero?: unknown; progreso?: unknown; status?: unknown; cuerpo?: unknown };

/** POST del chat en vivo: cada evento a `alEvento`; resuelve con el `fin` (como llamar) y sigue leyendo el render detrás. */
async function chatEnVivo(ruta: string, texto: string, alEvento: (e: EventoChat) => void): Promise<Resultado<RespuestaChat>> {
  const comoLlamar = (estado: number, json: { error?: ErrorApi } | null): Resultado<RespuestaChat> =>
    estado >= 200 && estado < 300
      ? { datos: json as RespuestaChat, estado }
      : { error: traducirError(json?.error ?? { codigo: "error_red", mensaje: `HTTP ${estado}` }, idiomaGuardado(), ruta), estado };
  try {
    const r = await fetch(ruta, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "text/event-stream" },
      body: JSON.stringify({ texto }),
      credentials: "same-origin",
      cache: "no-store",
    });
    if (!r.body || !r.headers.get("content-type")?.includes("text/event-stream")) return comoLlamar(r.status, await r.json().catch(() => null));
    const lector = r.body.getReader();
    const decodificador = new TextDecoder();
    return await new Promise((resolver) => {
      let resto = "";
      let resuelto = false;
      void (async () => {
        try {
          for (;;) {
            const { value, done } = await lector.read();
            if (done) break;
            const bloques = (resto + decodificador.decode(value, { stream: true })).split("\n\n");
            resto = bloques.pop() ?? "";
            for (const b of bloques) {
              const e = JSON.parse(b.replace(/^data: /, "")) as EventoChat;
              alEvento(e);
              if (e.fase === "fin" && !resuelto) {
                resuelto = true;
                resolver(comoLlamar(Number(e.status), e.cuerpo as { error?: ErrorApi }));
              }
            }
          }
        } catch {
          /* corte de red: abajo */
        }
        alEvento({ fase: "cerrado" });
        if (!resuelto) resolver({ error: { codigo: "error_red", mensaje: "" }, estado: 0 });
      })();
    });
  } catch {
    return { error: { codigo: "error_red", mensaje: "" }, estado: 0 };
  }
}

type CargaEstudio = { estado: "cargando" } | { estado: "sin_api" } | { estado: "fallo"; sin_sesion: boolean } | { estado: "ok"; datos: Estudio };
type ErrorConExtras = ErrorApi & { trabajo_id?: unknown; motivos?: unknown; tope?: unknown; reinicia_en?: unknown };

export function VEstudio({ clipId, alIrA, alClipNuevo, alVolverClip, acciones }: { clipId: string; alIrA: (clip: string, estudio: boolean) => void; alClipNuevo: (clip: string) => void; alVolverClip: () => void; /** Front fácil 4a: lo que se hace con el vídeo (Publicar, 5 versiones, Sacar el jugo), justo debajo de él. */ acciones?: React.ReactNode }) {
  const { t, idioma } = useIdioma();
  const [carga, setCarga] = useState<CargaEstudio>({ estado: "cargando" });
  const [vuelta, setVuelta] = useState(0);
  const [detalle, setDetalle] = useState<{ id: string; datos: DetalleEdicion | null } | null>(null);
  const [ab, setAb] = useState<"antes" | "despues">("despues");
  const [pendiente, setPendiente] = useState<Pendiente | null>(null);
  const [vivo, setVivo] = useState<EnVivo | null>(null);
  const [render, setRender] = useState<{ trabajo: string; edicion: string | null } | null>(null);
  const [error, setError] = useState<{ mensaje: string; motivos: string[] } | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [tope, setTope] = useState(TOPE_DIA_POR_DEFECTO);
  const [enfocar, setEnfocar] = useState(0);
  const focoPedido = useRef(false);
  // Trabajos ya terminados: la lista de ediciones puede tardar en decir «hecha» y no hay que volver a seguirlos.
  const terminados = useRef(new Set<string>());

  // Las ediciones del clip y su chat. Al volver a leer no se pasa por «cargando» (no se desmonta el seguimiento).
  useEffect(() => {
    let vivo = true;
    void llamar<unknown>(`/api/clips/${encodeURIComponent(clipId)}/ediciones`).then((r) => {
      if (!vivo) return;
      setPendiente(null);
      if (r.error) {
        if (r.estado === 404) return setCarga({ estado: "sin_api" });
        return setCarga((c) => (c.estado === "ok" ? c : { estado: "fallo", sin_sesion: r.estado === 401 }));
      }
      const datos = leerEstudio(r.datos);
      setCarga(datos ? { estado: "ok", datos } : { estado: "sin_api" });
      if (focoPedido.current) {
        focoPedido.current = false;
        setEnfocar((n) => n + 1);
      }
    });
    return () => {
      vivo = false;
    };
  }, [clipId, vuelta]);

  const estudio = carga.estado === "ok" ? carga.datos : null;
  const elegida = estudio ? edicionDelEstudio(estudio.ediciones, clipId) : null;
  const elegidaId = elegida?.id ?? null;

  // Lo editable de la edición elegida: cortes, calidad, velocidad y palabra del cierre.
  useEffect(() => {
    setAb("despues");
    if (!elegidaId) return;
    let vivo = true;
    void llamar<unknown>(`/api/ediciones/${encodeURIComponent(elegidaId)}`).then((r) => {
      if (vivo) setDetalle({ id: elegidaId, datos: r.error ? null : leerDetalleEdicion(r.datos) });
    });
    return () => {
      vivo = false;
    };
  }, [elegidaId]);
  const det = detalle && detalle.id === elegidaId ? detalle.datos : null;

  if (carga.estado === "cargando")
    return (
      <div role="status" className="v2-estudio">
        <span className="sr-only">{t("app.cargando")}</span>
        <div aria-hidden="true" className="esqueleto h-[520px]" />
        <div aria-hidden="true" className="esqueleto h-[520px]" />
      </div>
    );
  if (carga.estado === "fallo") return <AvisoFallo tipo={carga.sin_sesion ? "sin_sesion" : "red"} reintentar={() => setVuelta((v) => v + 1)} />;
  if (carga.estado === "sin_api" || !estudio || !elegida)
    return (
      <div className="vidrio tarjeta vacio flex flex-col items-center gap-3">
        {carga.estado === "sin_api" ? <Construction aria-hidden="true" /> : <Palette aria-hidden="true" />}
        <h2 className="titulo-seccion">{t("v2.cambiar_claude")}</h2>
        <p role="status">{carga.estado === "sin_api" ? t("v2.est.sin_api") : t("v2.est.sin_edicion")}</p>
        <button type="button" className="btn btn-borde" onClick={alVolverClip}>
          <ArrowLeft aria-hidden="true" />
          {t("v2.volver_clip")}
        </button>
        {acciones}
      </div>
    );

  const marcha = edicionEnMarcha(estudio.ediciones);
  const enMarcha = render && !terminados.current.has(render.trabajo) ? render : marcha?.trabajo_id && !terminados.current.has(marcha.trabajo_id) ? { trabajo: marcha.trabajo_id, edicion: marcha.id } : null;
  const numeroRender = enMarcha
    ? (estudio.ediciones.find((e) => e.id === enMarcha.edicion) ?? estudio.ediciones.find((e) => e.trabajo_id === enMarcha.trabajo))?.numero ?? Math.max(0, ...estudio.ediciones.map((e) => e.numero)) + 1
    : null;
  const ocupado = pendiente !== null || enMarcha !== null;
  const { antes, antesNumero, despues } = antesDespues(estudio, elegida);
  const verClip = ab === "antes" && antes ? antes : despues ?? clipId;
  const id = encodeURIComponent(verClip);

  function tratarError(e: ErrorConExtras) {
    if (e.codigo === "edicion_en_curso" && typeof e.trabajo_id === "string" && e.trabajo_id) setRender({ trabajo: e.trabajo_id, edicion: null });
    let mensaje: string;
    if (e.codigo === "tope_chat") {
      const n = typeof e.tope === "number" ? e.tope : tope;
      setTope(n);
      const hora = horaLocal(e.reinicia_en);
      mensaje = hora ? t("v2.err.tope_chat", { tope: n, hora }) : t("v2.err.tope_chat_sin_hora", { tope: n });
    } else {
      const clave = claveErrorChat(e.codigo);
      mensaje = clave ? t(clave) : e.mensaje;
    }
    const motivos = motivosDelError(e.motivos, idioma);
    setError({ mensaje, motivos });
  }

  async function alChat(texto: string): Promise<boolean> {
    if (!elegidaId || ocupado) return false;
    setError(null);
    setAviso(null);
    setPendiente({ tipo: "chat", texto });
    const r = await chatEnVivo(`/api/ediciones/${encodeURIComponent(elegidaId)}/chat`, texto, (e) => {
      if (e.fase === "leyendo" || e.fase === "aplicando") setVivo((v) => ({ fase: e.fase as "leyendo" | "aplicando", texto: v && v.fase !== "render" ? v.texto : undefined }));
      else if (e.fase === "texto" && typeof e.texto === "string") setVivo({ fase: "texto", texto: e.texto });
      else if (e.fase === "render") setVivo({ fase: "render", numero: typeof e.numero === "number" ? e.numero : null, progreso: typeof e.progreso === "number" ? e.progreso : 0 });
      else setVivo(null); // fin, lista, render_fallido o cerrado: el hilo (y SeguirTrabajo) ya lo cuentan
    });
    if (r.error) {
      setPendiente(null);
      tratarError(r.error);
      return false;
    }
    if (r.datos.trabajo_id) setRender({ trabajo: r.datos.trabajo_id, edicion: r.datos.edicion_id ?? null });
    focoPedido.current = true;
    setVuelta((v) => v + 1);
    return true;
  }

  async function alCambios(cambios: Cambio[]): Promise<boolean> {
    if (!elegidaId || ocupado) return false;
    setError(null);
    setAviso(null);
    setPendiente({ tipo: "cambios" });
    const r = await llamar<{ edicion_id?: string; trabajo_id?: string; sin_cambios?: boolean }>(`/api/ediciones/${encodeURIComponent(elegidaId)}/cambios`, { metodo: "POST", cuerpo: { cambios } });
    setPendiente(null);
    if (r.error) {
      tratarError(r.error);
      return false;
    }
    if (r.datos.sin_cambios) {
      setAviso(t("v2.est.sin_cambios"));
      return true;
    }
    if (r.datos.trabajo_id) setRender({ trabajo: r.datos.trabajo_id, edicion: r.datos.edicion_id ?? null });
    setVuelta((v) => v + 1);
    return true;
  }

  function renderTerminado(f: TrabajoVisto) {
    if (terminados.current.has(f.id)) return;
    terminados.current.add(f.id);
    setRender(null);
    setVuelta((v) => v + 1);
    if (f.estado === "hecho") {
      if (numeroRender !== null) setAviso(t("v2.est.lista_nueva", { n: numeroRender }));
      const nuevo = clipDeEdicion(f.resultado);
      if (nuevo) alClipNuevo(nuevo);
    } else setError({ mensaje: errorDeResultado(f.resultado, idioma) ?? t("trabajo.fallido"), motivos: [] });
  }

  function deshacer(e: EdicionEstudio, padre: EdicionEstudio) {
    if (!padre.clip_id) return;
    setError(null);
    setAviso(t("v2.est.vuelves", { n: padre.numero, m: e.numero }));
    alIrA(padre.clip_id, true);
  }

  const historial = [...estudio.ediciones].reverse();

  return (
    <div className="v2-estudio estudio3">
      <div className="vidrio tarjeta flex min-w-0 flex-col gap-3">
        <div className="fila">
          <div className="v2-ab" role="group" aria-label={t("v2.est.ab_aria")}>
            <button type="button" aria-pressed={ab === "antes"} disabled={!antes} onClick={() => setAb("antes")}>
              {antesNumero !== null ? t("v2.est.antes", { n: antesNumero }) : t("v2.est.antes_original")}
            </button>
            <button type="button" aria-pressed={ab === "despues"} onClick={() => setAb("despues")}>
              {t("v2.est.despues", { n: elegida.numero })}
            </button>
          </div>
          <span className="sp" />
          {det?.duracion_reel_s != null && <span className="v2-dur !bg-[var(--marino)]">{duracion(det.duracion_reel_s)}</span>}
        </div>

        <div className="v2-reproductor">
          <span className="v2-etq chip v2-osc">{ab === "antes" ? t("v2.est.etq_antes") : t("v2.est.etq_despues")}</span>
          <video key={verClip} src={`/api/clips/${id}/video`} poster={`/api/clips/${id}/poster`} controls playsInline preload="metadata" aria-label={ab === "antes" ? t("v2.est.video_antes") : t("v2.est.video_despues", { n: elegida.numero })} />
          {enMarcha && (
            <div className="v2-estado-render">
              <Clapperboard aria-hidden="true" className="mx-auto mb-2" />
              <b className="block text-[15px]">{t("v2.est.renderizando", { n: numeroRender ?? "" })}</b>
              <div className="mt-2 flex justify-center">
                <SeguirTrabajo key={enMarcha.trabajo} id={enMarcha.trabajo} alTerminar={renderTerminado} />
              </div>
              <p className="sub mt-2 !text-[12px]">{t("v2.est.mientras", { n: elegida.numero })}</p>
            </div>
          )}
        </div>
        {acciones}

        {det && det.duracion_reel_s !== null && (
          <VLineaTiempo
            cortes={det.cortes}
            duracionReel={det.duracion_reel_s}
            duracionClip={det.recorte ? det.recorte.fin_s - det.recorte.inicio_s : det.duracion_reel_s}
            desactivado={ocupado}
            alRecuperar={(c) => void alCambios([{ op: "recuperar_tramo", id: c }])}
          />
        )}

        {detalle?.id === elegidaId && <VCalidad calidad={det?.calidad ?? null} clipId={det?.clip_id ?? null} desactivado={ocupado} alArreglar={() => det?.calidad && void alChat(textoArreglarCalidad(det.calidad, idioma))} />}

        <div>
          <h2 className="titulo-seccion mb-2 mt-1.5">{t("v2.historial")}</h2>
          <ul className="v2-historial">
            {historial.map((e) => {
              const actual = e.id === elegida.id;
              const d = textoDeEdicion(e);
              const texto = "texto" in d ? d.texto : t(d.clave, d.vars);
              const nota = e.estado === "fallida" ? t("v2.historial_fallida") : e.estado === "en_curso" || e.estado === "en_cola" ? t("v2.historial_en_curso") : fechaCorta(e.creado_en, idioma);
              return (
                <li key={e.id}>
                  <button type="button" aria-current={actual ? "true" : undefined} aria-label={`${t("v2.historial_n", { n: e.numero })}: ${texto}`} disabled={!e.clip_id} onClick={() => e.clip_id && !actual && alIrA(e.clip_id, true)}>
                    <span className="v2-n" aria-hidden="true">{e.numero}</span>
                    <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{texto}</span>
                    <small className="text-[var(--texto-3)]">{nota}</small>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      </div>

      <section className="v2-panel-chat" aria-label={t("v2.cambiar_claude")}>
        <VChat
          pistas={det?.pistas ?? []}
          hilo={hiloDelChat(estudio)}
          pendiente={pendiente}
          vivo={vivo}
          numero={elegida.numero}
          estilo={elegida.estilo?.nombre ?? null}
          clip={det?.duracion_reel_s != null ? duracion(det.duracion_reel_s) : null}
          ocupado={ocupado}
          hoy={estudio.hoy?.usados ?? contarHoy(estudio.chat)}
          tope={estudio.hoy?.tope ?? tope}
          velocidad={det ? det.velocidad : null}
          palabra={det && typeof det.editable["cta.keyword"] === "string" ? det.editable["cta.keyword"] : ""}
          a40={recorteA40(det)}
          musica={det ? (typeof det.editable["musica.pista"] === "string" ? det.editable["musica.pista"] : null) : undefined}
          enfocar={enfocar}
          error={error}
          aviso={aviso}
          alDeshacer={deshacer}
          alChat={alChat}
          alCambios={alCambios}
        />
        <div className="fila mt-2">
          <span className="sp" />
          {elegida.clip_id && (
            <button type="button" className="btn btn-borde btn-peq" onClick={() => alIrA(elegida.clip_id!, false)}>
              <Layers aria-hidden="true" className="!h-3.5 !w-3.5" />
              {t("v2.est.crear_versiones", { n: elegida.numero })}
            </button>
          )}
        </div>
      </section>
    </div>
  );
}
