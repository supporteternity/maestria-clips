"use client";
// F8 (Versiones v2): el chat del estudio. Historial (persona / Claude) con la lista de cambios de cada edición, «Edición N
// lista», «No se puede todavía» con su alternativa y «Deshacer» (= volver a la edición padre; nada se borra);
// sugerencias en botones (las gratis van por /cambios, sin Claude); caja de texto (1–500) y contador del día.
// El hilo es un role="log" (aria-live): lo nuevo se anuncia; y el foco va al mensaje nuevo de Claude.
import { useEffect, useRef, useState } from "react";
import { ArrowRight, Check, CircleAlert, Gauge, Info, Loader, MessageCircle, Scissors, Send, Sparkles, Timer, Type, Undo2, Zap } from "lucide-react";
import { useIdioma } from "./Idioma";
import type { Cambio } from "@/lib/edicion-cambios";
import { claveTextoClaude, describirCambio, masRapida, muestraNoSePuede, TOPE_MENSAJE, validarMensaje, validarPalabra, type EdicionEstudio, type ElementoHilo, type PistaNombre } from "@/lib/estudio-vista";
import type { ClaveTexto } from "@/i18n/textos";

export interface Pendiente {
  tipo: "chat" | "cambios";
  texto?: string;
}

function ListaCambios({ edicion, pistas }: { edicion: EdicionEstudio; pistas: readonly PistaNombre[] }) {
  const { t, idioma } = useIdioma();
  if (!edicion.cambios?.length) return null;
  return (
    <ul className="v2-cambio" aria-label={t("v2.est.cambios_aria", { n: edicion.numero })}>
      {edicion.cambios.map((c, i) => {
        const d = describirCambio(c, idioma, pistas);
        return (
          <li key={i}>
            <span className="q">{t(d.clave)}</span>
            {d.valor && (
              <>
                <ArrowRight aria-hidden="true" className="!h-3.5 !w-3.5 self-center" />
                <ins>{d.valor}</ins>
              </>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function EstadoEdicion({ edicion, padre, alDeshacer }: { edicion: EdicionEstudio; padre: EdicionEstudio | null; alDeshacer: (e: EdicionEstudio, padre: EdicionEstudio) => void }) {
  const { t } = useIdioma();
  const chip =
    edicion.estado === "hecha" ? (
      <span className="chip ok">
        <Check aria-hidden="true" className="!h-3.5 !w-3.5" />
        {t("v2.est.edicion_lista", { n: edicion.numero })}
      </span>
    ) : edicion.estado === "fallida" ? (
      <span className="chip mal">{t("v2.est.edicion_fallida", { n: edicion.numero })}</span>
    ) : (
      <span className="chip aviso">
        <Loader aria-hidden="true" className="!h-3.5 !w-3.5" />
        {t("v2.est.edicion_montando", { n: edicion.numero })}
      </span>
    );
  return (
    <div className="fila">
      {chip}
      <span className="sp" />
      {padre?.clip_id && (
        <button type="button" className="btn btn-borde btn-peq" aria-label={t("v2.est.deshacer_aria", { n: edicion.numero, padre: padre.numero })} onClick={() => alDeshacer(edicion, padre)}>
          <Undo2 aria-hidden="true" className="!h-3.5 !w-3.5" />
          {t("v2.est.deshacer")}
        </button>
      )}
    </div>
  );
}

const SUGERENCIAS_CHAT: { clave: ClaveTexto; icono: typeof Zap }[] = [
  { clave: "v2.est.sug.gancho", icono: Zap },
  { clave: "v2.est.sug.silencios", icono: Scissors },
  { clave: "v2.est.sug.resaltar", icono: Type },
];

export function VChat({
  pistas = [],
  hilo,
  pendiente,
  ocupado,
  hoy,
  tope,
  velocidad,
  palabra,
  a40,
  musica,
  enfocar,
  error,
  aviso,
  alDeshacer,
  alChat,
  alCambios,
}: {
  /** Pistas de la marca: el cambio de música enseña su nombre. */
  pistas?: readonly PistaNombre[];
  hilo: ElementoHilo[];
  pendiente: Pendiente | null;
  ocupado: boolean;
  hoy: number;
  tope: number;
  /** null mientras no se sabe lo editable de la edición (sin él, los cambios gratis no se ofrecen). */
  velocidad: number | null;
  palabra: string;
  /** «Déjalo en 40 s» sin Claude (recorteA40); null = no se enseña (ya dura ~40 s o no cabe en el recorte). */
  a40: Cambio | null;
  /** Mejoras 19-dic: la pista puesta (editable["musica.pista"]); undefined mientras no se sabe lo editable. */
  musica?: string | null;
  enfocar: number;
  error: { mensaje: string; motivos: string[] } | null;
  aviso: string | null;
  alDeshacer: (e: EdicionEstudio, padre: EdicionEstudio) => void;
  alChat: (texto: string) => Promise<boolean>;
  alCambios: (cambios: Cambio[]) => Promise<boolean>;
}) {
  const { t, idioma } = useIdioma();
  const [texto, setTexto] = useState("");
  const [pidePalabra, setPidePalabra] = useState(false);
  const [nuevaPalabra, setNuevaPalabra] = useState("");
  const hiloRef = useRef<HTMLDivElement>(null);
  const campoPalabra = useRef<HTMLInputElement>(null);
  const botonPalabra = useRef<HTMLButtonElement>(null);
  const valido = validarMensaje(texto);
  const rapida = velocidad === null ? null : masRapida(velocidad);
  const palabraValida = validarPalabra(nuevaPalabra);

  // Lo nuevo, a la vista; y el foco al mensaje nuevo de Claude cuando la pantalla lo pide.
  useEffect(() => {
    const h = hiloRef.current;
    if (h) h.scrollTop = h.scrollHeight;
  }, [hilo.length, pendiente]);
  useEffect(() => {
    if (!enfocar) return;
    const ultimo = [...(hiloRef.current?.querySelectorAll<HTMLElement>(".v2-msg-c") ?? [])].pop();
    ultimo?.focus();
  }, [enfocar]);
  useEffect(() => {
    if (pidePalabra) campoPalabra.current?.focus();
  }, [pidePalabra]);

  async function enviar(ev?: React.FormEvent) {
    ev?.preventDefault();
    if (!valido.ok || ocupado) return;
    if (await alChat(texto.trim())) setTexto("");
  }

  function abrirPalabra() {
    setNuevaPalabra(palabra);
    setPidePalabra(true);
  }
  function cerrarPalabra() {
    setPidePalabra(false);
    botonPalabra.current?.focus();
  }
  async function ponerPalabra(ev: React.FormEvent) {
    ev.preventDefault();
    if (!palabraValida || ocupado) return;
    if (await alCambios([{ op: "poner", clave: "cta.keyword", valor: palabraValida }])) setPidePalabra(false);
  }

  return (
    <>
      <div className="fila mb-1.5">
        <h2 className="titulo-seccion">{t("v2.cambiar_claude")}</h2>
        <span className="sp" />
        <span className="v2-uso">
          <Gauge aria-hidden="true" className="!h-3.5 !w-3.5" />
          {t("v2.est.hoy", { n: hoy, m: tope })}
        </span>
      </div>
      <p className="sub mb-2">{t("v2.est.intro")}</p>

      <div ref={hiloRef} className="v2-hilo" role="log" aria-live="polite" aria-label={t("v2.est.hilo_aria")}>
        {hilo.length === 0 && !pendiente && <p className="v2-msg v2-msg-sis">{t("v2.est.vacio")}</p>}
        {hilo.map((el) => {
          if (el.tipo === "persona")
            return (
              <div key={el.mensaje.id} className="v2-msg v2-msg-u" tabIndex={-1}>
                <span className="sr-only">{t("v2.est.tu")}: </span>
                {el.mensaje.texto}
              </div>
            );
          if (el.tipo === "directo")
            return (
              <div key={`d-${el.edicion.id}`} className="v2-msg v2-msg-c" tabIndex={-1}>
                <span className="v2-uso">
                  <Info aria-hidden="true" className="!h-3.5 !w-3.5" />
                  {t("v2.est.directo")}
                </span>
                <ListaCambios edicion={el.edicion} pistas={pistas} />
                <EstadoEdicion edicion={el.edicion} padre={el.padre} alDeshacer={alDeshacer} />
              </div>
            );
          const no = muestraNoSePuede(el.mensaje);
          const claveTexto = claveTextoClaude(el.mensaje, idioma);
          return (
            <div key={el.mensaje.id} className={`v2-msg v2-msg-c${no ? " v2-msg-no" : ""}`} tabIndex={-1}>
              <span className="sr-only">{t("v2.est.claude")}: </span>
              {no && (
                <span className="chip aviso mb-1.5">
                  <CircleAlert aria-hidden="true" className="!h-3.5 !w-3.5" />
                  {t("v2.est.no_se_puede")}
                </span>
              )}
              <p className="whitespace-pre-wrap">{claveTexto ? t(claveTexto) : el.mensaje.texto}</p>
              {el.mensaje.no_se_puede.length > 0 && (
                <ul className="v2-cambio">
                  {el.mensaje.no_se_puede.map((n, i) => (
                    <li key={i} className="!flex-col !gap-0.5">
                      <b>{n.que}</b>
                      <span className="sub !text-[12px]">{n.por_que}</span>
                      {n.alternativa && <span>{t("v2.est.alternativa", { texto: n.alternativa })}</span>}
                    </li>
                  ))}
                </ul>
              )}
              {el.edicion && (
                <>
                  <ListaCambios edicion={el.edicion} pistas={pistas} />
                  <EstadoEdicion edicion={el.edicion} padre={el.padre} alDeshacer={alDeshacer} />
                </>
              )}
            </div>
          );
        })}
        {pendiente?.texto && <div className="v2-msg v2-msg-u">{pendiente.texto}</div>}
        {pendiente && (
          <p className="v2-msg v2-msg-sis">
            <Sparkles aria-hidden="true" className="!h-3.5 !w-3.5" />
            {pendiente.tipo === "chat" ? t("v2.est.preparando") : t("v2.est.aplicando")}
          </p>
        )}
      </div>

      <div className="v2-sugerencias" role="group" aria-label={t("v2.est.sugerencias")}>
        {SUGERENCIAS_CHAT.map(({ clave, icono: Icono }) => (
          <button key={clave} type="button" disabled={ocupado} onClick={() => void alChat(t(clave))}>
            <Icono aria-hidden="true" className="!h-3.5 !w-3.5" />
            {t(clave)}
          </button>
        ))}
        <button ref={botonPalabra} type="button" disabled={ocupado || velocidad === null} aria-expanded={pidePalabra} aria-controls="v2-est-palabra-f" onClick={() => (pidePalabra ? cerrarPalabra() : abrirPalabra())}>
          <MessageCircle aria-hidden="true" className="!h-3.5 !w-3.5" />
          {t("v2.est.sug.palabra")}
          <span className="v2-gratis">{t("v2.est.gratis")}</span>
        </button>
        <button type="button" disabled={ocupado || rapida === null} title={velocidad !== null && rapida === null ? t("v2.est.al_maximo") : undefined} onClick={() => rapida !== null && void alCambios([{ op: "poner", clave: "velocidad", valor: rapida }])}>
          <Gauge aria-hidden="true" className="!h-3.5 !w-3.5" />
          {t("v2.est.sug.rapido")}
          <span className="v2-gratis">{t("v2.est.gratis")}</span>
        </button>
        {a40 && (
          <button type="button" disabled={ocupado} onClick={() => void alCambios([a40])}>
            <Timer aria-hidden="true" className="!h-3.5 !w-3.5" />
            {t("v2.est.sug.40")}
            <span className="v2-gratis">{t("v2.est.gratis")}</span>
          </button>
        )}
      </div>
      {/* Mejoras 19-dic (música): elegir la pista sin Claude; es el mismo cambio que pone el chat (musica.pista), al historial. */}
      <div className="mb-2 flex flex-wrap items-center gap-2 text-[13px]" data-musica-edicion>
        <label htmlFor="v2-est-musica" className="et !m-0">{t("v2.est.musica_et")}</label>
        <select
          id="v2-est-musica"
          value={musica ?? ""}
          disabled={ocupado || musica === undefined}
          onChange={(e) => void alCambios([{ op: "poner", clave: "musica.pista", valor: e.target.value || null }])}
          className="min-w-0 max-w-full flex-1"
        >
          <option value="">{t("v2.est.musica_sin")}</option>
          {pistas.map((p) => (
            <option key={p.id} value={p.id}>{p.nombre}</option>
          ))}
        </select>
        <span className="v2-gratis">{t("v2.est.gratis")}</span>
      </div>
      <p className="sub !text-[11.5px] mb-2">{t("v2.est.gratis_nota")}</p>

      {pidePalabra && (
        <form id="v2-est-palabra-f" className="mb-2 flex flex-wrap items-end gap-2" onSubmit={ponerPalabra} onKeyDown={(e) => e.key === "Escape" && cerrarPalabra()}>
          <div className="min-w-[180px] flex-1">
            <label className="et !mt-0" htmlFor="v2-est-palabra">{t("v2.est.palabra_et")}</label>
            <input id="v2-est-palabra" value={nuevaPalabra} maxLength={30} autoComplete="off" aria-describedby="v2-est-palabra-ayuda" aria-invalid={nuevaPalabra !== "" && !palabraValida} onChange={(e) => setNuevaPalabra(e.target.value)} ref={campoPalabra} />
            <p id="v2-est-palabra-ayuda" className="sub mt-1 !text-[12px]">{t("v2.est.palabra_ayuda")}</p>
          </div>
          <button className="btn btn-primario btn-peq mb-6" disabled={!palabraValida || ocupado}>{t("v2.est.palabra_poner")}</button>
        </form>
      )}

      {error && (
        <div role="alert" className="aviso-caja mb-2 [overflow-wrap:anywhere]">
          <p>{error.mensaje}</p>
          {error.motivos.length > 0 && (
            <ul className="mt-1 list-disc pl-5 font-normal">
              {error.motivos.map((m, i) => (
                <li key={i}>{m}</li>
              ))}
            </ul>
          )}
        </div>
      )}
      {aviso && (
        <p role="status" className="aviso-caja info mb-2">
          {aviso}
        </p>
      )}

      <form className="v2-caja-chat" onSubmit={enviar}>
        <textarea
          rows={2}
          value={texto}
          placeholder={t("v2.est.caja_ph")}
          aria-label={t("v2.est.caja_aria")}
          aria-describedby="v2-est-contador v2-est-nota"
          aria-invalid={valido.n > TOPE_MENSAJE}
          onChange={(e) => setTexto(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void enviar();
          }}
        />
        <button className="btn btn-primario" disabled={!valido.ok || ocupado}>
          <Send aria-hidden="true" />
          {pendiente?.tipo === "chat" ? t("v2.est.enviando") : t("v2.est.enviar")}
        </button>
      </form>
      <p id="v2-est-contador" className={`sub mt-1 text-right !text-[11.5px] tabular-nums ${valido.n > TOPE_MENSAJE ? "!text-[var(--mal)]" : ""}`}>
        {t("v2.est.contador", { n: valido.n })}
      </p>
      <p id="v2-est-nota" className="v2-uso">
        <Info aria-hidden="true" className="!h-3.5 !w-3.5" />
        {t("v2.est.suscripcion")}
      </p>
    </>
  );
}
