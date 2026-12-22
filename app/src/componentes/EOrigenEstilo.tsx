"use client";
// En la tarjeta de un estilo copiado de un Reel (diseño 2026-12-13 §1 y §5): «Copiado de: <enlace>», qué se copió, qué se
// aproximó y qué no (de analisis.json, cada punto con su segundo) y, mientras no tenga muestra, elegir un vídeo propio.
import { useEffect, useState } from "react";
import { ExternalLink } from "lucide-react";
import { llamar } from "@/lib/llamar";
import { traducirError } from "@/lib/errores-ui";
import { opcionesMuestra, segundoLegible, type OrigenEstilo, type PuntoOrigen } from "@/lib/estilo-enlace-ui";
import { useIdioma } from "./Idioma";
import { SeguirTrabajo } from "./SeguirTrabajo";
import { errorDeResultado } from "@/lib/pantallas-b";
import type { TrabajoVisto } from "@/lib/seguir-trabajo";
import type { ClaveTexto } from "@/i18n/textos";

/** `estiloId` y `alCambiar` encienden «Volver a analizar (gratis)» si el reel original está guardado. */
export function EOrigenEstilo({ origen, estiloId, alCambiar }: { origen: OrigenEstilo; estiloId?: string; alCambiar?: () => void }) {
  const { t, idioma } = useIdioma();
  const [abierto, setAbierto] = useState(false);
  const lista = (titulo: Parameters<typeof t>[0], puntos: PuntoOrigen[], extra: (p: PuntoOrigen) => string | undefined) => (
    <div>
      <p className="font-semibold">{t(titulo)}</p>
      {puntos.length === 0 ? (
        <p className="sub">{t("enl.nada")}</p>
      ) : (
        <ul className="ml-4 list-disc">
          {puntos.map((p, i) => (
            <li key={i} className="[overflow-wrap:anywhere]">
              {p.tiempo_s !== null && <span className="tabular-nums text-[var(--texto-3)]">{segundoLegible(p.tiempo_s)} · </span>}
              {p.que}
              {extra(p) && <span className="text-[var(--texto-3)]"> — {extra(p)}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
  return (
    <div className="flex flex-col gap-1.5 text-[13px]" data-origen>
      {origen.url ? (
        <p className="sub [overflow-wrap:anywhere]">
          {t("enl.copiado_de")}{" "}
          <a href={origen.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 underline">
            {origen.url.replace(/^https?:\/\/(www\.)?/, "")}
            <ExternalLink className="i14" aria-hidden="true" />
          </a>
        </p>
      ) : (
        <p className="sub">{t("v2.b2.sacado_de_video")}</p>
      )}
      {origen.muestra_fallo && (
        <p role="status" className="aviso-caja">
          {t("enl.muestra_fallo", { motivo: idioma === "en" ? origen.muestra_fallo.mensaje_en : origen.muestra_fallo.mensaje })}
        </p>
      )}
      {estiloId && origen.reel_guardado && <EReanalizar estiloId={estiloId} alCambiar={alCambiar} />}
      <button type="button" className="btn btn-borde btn-peq self-start" aria-expanded={abierto} onClick={() => setAbierto((a) => !a)}>
        {abierto ? t("enl.ocultar_que") : t("enl.ver_que")}
      </button>
      {abierto && (
        <div className="flex flex-col gap-2">
          {lista("enl.copiado", origen.copiado, () => undefined)}
          {lista("enl.aproximado", origen.aproximado, (p) => p.como)}
          {lista("enl.no_copiado", origen.no_copiado, (p) => p.por_que)}
        </div>
      )}
    </div>
  );
}

/** POST /api/estilos/:id/reanalizar: otra vez desde el reel guardado, sin gastar créditos. */
function EReanalizar({ estiloId, alCambiar }: { estiloId: string; alCambiar?: () => void }) {
  const { t, idioma } = useIdioma();
  const [enviando, setEnviando] = useState(false);
  const [trabajo, setTrabajo] = useState<string | null>(null);
  const [fin, setFin] = useState<TrabajoVisto | null>(null);
  const [fallo, setFallo] = useState<string | null>(null);

  async function pedir() {
    setFallo(null);
    setFin(null);
    setEnviando(true);
    const r = await llamar<{ trabajo_id: string }>(`/api/estilos/${encodeURIComponent(estiloId)}/reanalizar`, { metodo: "POST" });
    setEnviando(false);
    if (r.error) return setFallo(r.error.codigo === "error_red" ? t("app.error_red") : traducirError(r.error, idioma).mensaje);
    setTrabajo(r.datos.trabajo_id);
  }

  const enMarcha = enviando || (!!trabajo && !fin);
  return (
    <div className="flex flex-col gap-1" data-reanalizar={estiloId}>
      <button type="button" className="btn btn-borde btn-peq self-start" disabled={enMarcha} onClick={() => void pedir()}>
        {enMarcha ? t("enl.reanalizando") : t("enl.reanalizar")}
      </button>
      <p className="sub">{t("enl.reanalizar_ayuda")}</p>
      {trabajo && !fin && <SeguirTrabajo id={trabajo} alTerminar={(f) => { setFin(f); alCambiar?.(); }} />}
      {fin?.estado === "hecho" && <p role="status" className="aviso-caja info">{t("enl.reanalizado")}</p>}
      {fin?.estado === "fallido" && <p role="alert" className="aviso-caja [overflow-wrap:anywhere]">{t("enl.reanalizar_fallido", { error: errorDeResultado(fin.resultado, idioma) ?? t("trabajo.fallido") })}</p>}
      {fallo && <p role="alert" className="aviso-caja [overflow-wrap:anywhere]">{fallo}</p>}
    </div>
  );
}

interface Bruto {
  id: string;
  nombre: string | null;
  transcripcion_ruta: string | null;
}
interface Clip {
  id: string;
  bruto_id: string;
  inicio_s: number;
  fin_s: number;
}

/** Elegir uno de tus clips o brutos transcritos como muestra (POST /api/estilos/:id/muestra). Front fácil (Fase 5): la
 *  prueba se lanza sola al elegirla (POST /api/estilos/:id/validar), como cuando viene de Competencia; `alPoner` se llama
 *  al ponerla y otra vez al terminar la prueba. */
export function EElegirMuestra({ estiloId, alPoner, etiqueta }: { estiloId: string; alPoner: () => void; etiqueta?: ClaveTexto }) {
  const { t, idioma } = useIdioma();
  const [trabajo, setTrabajo] = useState<string | null>(null);
  const [fin, setFin] = useState<TrabajoVisto | null>(null);
  const [opciones, setOpciones] = useState<{ valor: string; etiqueta: string }[] | null>(null);
  const [elegida, setElegida] = useState("");
  const [poniendo, setPoniendo] = useState(false);
  const [fallo, setFallo] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      const [c, b] = await Promise.all([llamar<{ clips: Clip[] }>("/api/clips"), llamar<{ brutos: Bruto[] }>("/api/brutos")]);
      if (c.error || b.error) return setFallo(t("app.error_red"));
      setOpciones(opcionesMuestra(c.datos.clips, b.datos.brutos));
    })();
  }, [t]);

  async function poner() {
    const [tipo, id] = elegida.split(":");
    if (!id) return;
    setFallo(null);
    setPoniendo(true);
    const r = await llamar(`/api/estilos/${encodeURIComponent(estiloId)}/muestra`, { metodo: "POST", cuerpo: tipo === "clip" ? { clip_id: id } : { bruto_id: id } });
    setPoniendo(false);
    if (r.error) return setFallo(r.error.codigo === "error_red" ? t("app.error_red") : traducirError(r.error, idioma).mensaje);
    alPoner();
    const v = await llamar<{ trabajo_id: string }>(`/api/estilos/${encodeURIComponent(estiloId)}/validar`, { metodo: "POST" });
    if (v.error) return setFallo(v.error.codigo === "error_red" ? t("app.error_red") : traducirError(v.error, idioma).mensaje);
    setFin(null);
    setTrabajo(v.datos.trabajo_id);
  }

  const campo = `muestra-${estiloId}`;
  return (
    <div className="flex flex-col gap-1.5" data-elegir-muestra={estiloId}>
      <label className="et !mt-0" htmlFor={campo}>{t(etiqueta ?? "enl.muestra")}</label>
      {opciones === null && !fallo ? (
        <div aria-hidden="true" className="esqueleto h-9" />
      ) : opciones && opciones.length === 0 ? (
        <p className="sub">{t("enl.muestra_vacia")}</p>
      ) : (
        <>
          <select id={campo} value={elegida} onChange={(e) => setElegida(e.target.value)} aria-describedby={`${campo}-ayuda`} disabled={poniendo}>
            <option value="">{t("enl.muestra_elegir")}</option>
            {(opciones ?? []).map((o) => <option key={o.valor} value={o.valor}>{o.etiqueta}</option>)}
          </select>
          <p id={`${campo}-ayuda`} className="sub">{t("enl.muestra_ayuda")}</p>
          <button type="button" className="btn btn-primario btn-peq self-start" disabled={!elegida || poniendo || (!!trabajo && !fin)} onClick={() => void poner()}>
            {poniendo ? t("enl.muestra_poniendo") : t("enl.muestra_usar")}
          </button>
        </>
      )}
      {trabajo && !fin && (
        <div className="flex flex-col gap-1.5">
          <span className="sub">{t("est3.validando")}</span>
          <SeguirTrabajo id={trabajo} alTerminar={(f) => { setFin(f); alPoner(); }} />
        </div>
      )}
      {fin?.estado === "fallido" && <p role="alert" className="aviso-caja [overflow-wrap:anywhere]">{t("est3.prueba_fallida", { error: errorDeResultado(fin.resultado, idioma) ?? t("trabajo.fallido") })}</p>}
      {fallo && <p role="alert" className="aviso-caja [overflow-wrap:anywhere]">{fallo}</p>}
    </div>
  );
}
