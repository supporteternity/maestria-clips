"use client";
// F8 (Versiones v2) rehecho en front fácil 4b: el chat del estudio como una terminal de Claude Code (docs/maqueta-v3.html,
// `terminal()`): barra con punto verde, estilo, edición y uso del día; hilo en letra monoespaciada («›» lo tuyo, «✓» los
// cambios hechos, «deshacer» en cada respuesta = volver a la edición padre; nada se borra); las fases en vivo que manda la
// ruta del chat (leyendo, texto de Claude según llega, aplicando, renderizando N %); sugerencias en chips (las «gratis» van
// por /cambios, sin Claude) y la caja siempre abajo: Enter envía, Mayús + Enter salta de línea.
// El hilo es un role="log" (aria-live): lo nuevo se anuncia; y el foco va al mensaje nuevo de Claude.
import { useEffect, useRef, useState } from "react";
import { ArrowUp } from "lucide-react";
import { useIdioma } from "./Idioma";
import type { Cambio } from "@/lib/edicion-cambios";
import { claveTextoClaude, describirCambio, masRapida, muestraNoSePuede, TOPE_MENSAJE, validarMensaje, validarPalabra, type EdicionEstudio, type ElementoHilo, type PistaNombre } from "@/lib/estudio-vista";
import type { ClaveTexto } from "@/i18n/textos";

export interface Pendiente {
  tipo: "chat" | "cambios";
  texto?: string;
}

/** Lo que la ruta del chat va contando en vivo (el texto de Claude se queda mientras dura el mensaje). */
export type EnVivo = { fase: "leyendo" | "texto" | "aplicando"; texto?: string } | { fase: "render"; numero: number | null; progreso: number };

function ListaCambios({ edicion, pistas }: { edicion: EdicionEstudio; pistas: readonly PistaNombre[] }) {
  const { t, idioma } = useIdioma();
  if (!edicion.cambios?.length) return null;
  return (
    <ul className="cambios-t" aria-label={t("v2.est.cambios_aria", { n: edicion.numero })}>
      {edicion.cambios.map((c, i) => {
        const d = describirCambio(c, idioma, pistas);
        return (
          <li key={i} className="hecho">
            ✓ {t(d.clave)}
            {d.valor && `: ${d.valor}`}
          </li>
        );
      })}
    </ul>
  );
}

function EstadoEdicion({ edicion, padre, alDeshacer }: { edicion: EdicionEstudio; padre: EdicionEstudio | null; alDeshacer: (e: EdicionEstudio, padre: EdicionEstudio) => void }) {
  const { t } = useIdioma();
  const [clase, texto] =
    edicion.estado === "hecha"
      ? ["hecho", `✓ ${t("v2.est.edicion_lista", { n: edicion.numero })}`]
      : edicion.estado === "fallida"
        ? ["mal", `✗ ${t("v2.est.edicion_fallida", { n: edicion.numero })}`]
        : ["va", t("v2.est.edicion_montando", { n: edicion.numero })];
  return (
    <div className={clase}>
      {texto}
      {padre?.clip_id && (
        <>
          {" · "}
          <button type="button" className="deshacer" aria-label={t("v2.est.deshacer_aria", { n: edicion.numero, padre: padre.numero })} onClick={() => alDeshacer(edicion, padre)}>
            {t("v2.est.deshacer").toLowerCase()}
          </button>
        </>
      )}
    </div>
  );
}

const SUGERENCIAS_CHAT: ClaveTexto[] = ["v2.est.sug.gancho", "v2.est.sug.silencios", "v2.est.sug.resaltar"];

export function VChat({
  pistas = [],
  hilo,
  pendiente,
  vivo = null,
  ocupado,
  hoy,
  tope,
  numero,
  estilo,
  clip,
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
  /** Fase en vivo del chat (null si no hay nada en marcha o la ruta respondió sin eventos). */
  vivo?: EnVivo | null;
  ocupado: boolean;
  hoy: number;
  tope: number;
  /** Barra de arriba: número de la edición que se ve, nombre del estilo y duración del clip («0:49»). */
  numero: number;
  estilo?: string | null;
  clip?: string | null;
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
  }, [hilo.length, pendiente, vivo]);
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

  // La línea «en marcha» del final: la fase en vivo o, si la ruta respondió sin eventos, la de siempre.
  const enMarcha = vivo
    ? vivo.fase === "render"
      ? t("chat3.renderizando", { n: vivo.numero ?? "", p: Math.round(vivo.progreso * 100) })
      : vivo.fase === "aplicando"
        ? t("chat3.aplicando")
        : vivo.fase === "leyendo"
          ? t("chat3.leyendo")
          : null
    : pendiente
      ? pendiente.tipo === "chat"
        ? t("v2.est.preparando")
        : t("v2.est.aplicando")
      : null;
  const textoVivo = vivo && vivo.fase !== "render" ? vivo.texto : undefined;

  return (
    <div className="terminal">
      <div className="barra-t">
        <span className="punto" aria-hidden="true" />
        <span className="min-w-0 truncate">
          {estilo ? t("chat3.barra", { estilo }) : t("chat3.barra_sin_estilo")}
          {clip && ` · ${clip}`}
        </span>
        <span className="sp" />
        <span className="tabular-nums">{t("chat3.edicion_hoy", { n: numero, h: hoy, m: tope })}</span>
      </div>

      <div ref={hiloRef} className="hilo" role="log" aria-live="polite" aria-label={t("v2.est.hilo_aria")}>
        <div className="claude">
          {t("edi3.chat_intro1")}
          <br />
          {t("edi3.chat_intro2")}
        </div>
        {hilo.map((el) => {
          if (el.tipo === "persona")
            return (
              <div key={el.mensaje.id} className="tu v2-msg-u" tabIndex={-1}>
                <span className="sr-only">{t("v2.est.tu")}: </span>
                {el.mensaje.texto}
              </div>
            );
          if (el.tipo === "directo")
            return (
              <div key={`d-${el.edicion.id}`} className="claude v2-msg-c" tabIndex={-1}>
                <div className="nota">{t("v2.est.directo")}</div>
                <ListaCambios edicion={el.edicion} pistas={pistas} />
                <EstadoEdicion edicion={el.edicion} padre={el.padre} alDeshacer={alDeshacer} />
              </div>
            );
          const no = muestraNoSePuede(el.mensaje);
          const claveTexto = claveTextoClaude(el.mensaje, idioma);
          return (
            <div key={el.mensaje.id} className="claude v2-msg-c" tabIndex={-1}>
              <span className="sr-only">{t("v2.est.claude")}: </span>
              {no && <div className="va-no">! {t("v2.est.no_se_puede")}</div>}
              <p className="whitespace-pre-wrap">{claveTexto ? t(claveTexto) : el.mensaje.texto}</p>
              {el.mensaje.no_se_puede.length > 0 && (
                <ul className="cambios-t">
                  {el.mensaje.no_se_puede.map((n, i) => (
                    <li key={i} className="mal">
                      ✗ {n.que}
                      <span className="nota block">{n.por_que}</span>
                      {n.alternativa && <span className="block">→ {t("v2.est.alternativa", { texto: n.alternativa })}</span>}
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
        {pendiente?.texto && <div className="tu">{pendiente.texto}</div>}
        {textoVivo && <div className="claude whitespace-pre-wrap">{textoVivo}</div>}
        {enMarcha && <div className="va">{enMarcha}</div>}
      </div>

      <div className="sugerencias" role="group" aria-label={t("v2.est.sugerencias")}>
        {SUGERENCIAS_CHAT.map((clave) => (
          <button key={clave} type="button" disabled={ocupado} onClick={() => void alChat(t(clave))}>
            {t(clave)}
          </button>
        ))}
        <button ref={botonPalabra} type="button" disabled={ocupado || velocidad === null} aria-expanded={pidePalabra} aria-controls="v2-est-palabra-f" onClick={() => (pidePalabra ? cerrarPalabra() : abrirPalabra())}>
          {t("v2.est.sug.palabra")}
          <span className="v2-gratis">{t("v2.est.gratis")}</span>
        </button>
        <button type="button" disabled={ocupado || rapida === null} title={velocidad !== null && rapida === null ? t("v2.est.al_maximo") : undefined} onClick={() => rapida !== null && void alCambios([{ op: "poner", clave: "velocidad", valor: rapida }])}>
          {t("v2.est.sug.rapido")}
          <span className="v2-gratis">{t("v2.est.gratis")}</span>
        </button>
        {a40 && (
          <button type="button" disabled={ocupado} onClick={() => void alCambios([a40])}>
            {t("v2.est.sug.40")}
            <span className="v2-gratis">{t("v2.est.gratis")}</span>
          </button>
        )}
      </div>

      <div className="extra-t">
        {/* Mejoras 19-dic (música): elegir la pista sin Claude; es el mismo cambio que pone el chat (musica.pista), al historial. */}
        <div className="flex flex-wrap items-center gap-2" data-musica-edicion>
          <label htmlFor="v2-est-musica">{t("v2.est.musica_et")}</label>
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
        <p className="nota">{t("v2.est.gratis_nota")}</p>

        {pidePalabra && (
          <form id="v2-est-palabra-f" className="flex flex-wrap items-end gap-2" onSubmit={ponerPalabra} onKeyDown={(e) => e.key === "Escape" && cerrarPalabra()}>
            <div className="min-w-[180px] flex-1">
              <label htmlFor="v2-est-palabra">{t("v2.est.palabra_et")}</label>
              <input id="v2-est-palabra" value={nuevaPalabra} maxLength={30} autoComplete="off" aria-describedby="v2-est-palabra-ayuda" aria-invalid={nuevaPalabra !== "" && !palabraValida} onChange={(e) => setNuevaPalabra(e.target.value)} ref={campoPalabra} />
              <p id="v2-est-palabra-ayuda" className="nota mt-1">{t("v2.est.palabra_ayuda")}</p>
            </div>
            <button className="btn btn-primario btn-peq mb-6" disabled={!palabraValida || ocupado}>{t("v2.est.palabra_poner")}</button>
          </form>
        )}

        {error && (
          <div role="alert" className="aviso-caja [overflow-wrap:anywhere]">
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
          <p role="status" className="aviso-caja info">
            {aviso}
          </p>
        )}
      </div>

      <form onSubmit={enviar}>
        <textarea
          rows={1}
          value={texto}
          placeholder={t("chat3.caja_ph")}
          aria-label={t("v2.est.caja_aria")}
          aria-describedby="v2-est-contador v2-est-nota"
          aria-invalid={valido.n > TOPE_MENSAJE}
          onChange={(e) => setTexto(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void enviar();
            }
          }}
        />
        <button className="btn btn-primario" disabled={!valido.ok || ocupado}>
          <ArrowUp aria-hidden="true" />
          <span className="sr-only">{pendiente?.tipo === "chat" ? t("v2.est.enviando") : t("v2.est.enviar")}</span>
        </button>
      </form>
      <div className="pie-t">
        <span id="v2-est-nota">{t("v2.est.suscripcion")} · {t("chat3.enter")}</span>
        <span className="sp" />
        <span id="v2-est-contador" className={`tabular-nums ${valido.n > TOPE_MENSAJE ? "!text-[var(--mal)]" : ""}`}>
          {t("v2.est.contador", { n: valido.n })}
        </span>
      </div>
    </div>
  );
}
