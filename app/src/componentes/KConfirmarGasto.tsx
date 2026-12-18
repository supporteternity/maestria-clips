"use client";
// Carruseles (C5, regla 56): lo que gasta va en dos pasos, como «Estilo desde un enlace». `POST …/vista-previa` da
// { que_pasara, gasto, token_confirmacion, caduca_en }; esta caja lo enseña y, al confirmar, la ruta de verdad recibe
// { confirmar: true, token_confirmacion } y devuelve { trabajo_id }.
import { useState } from "react";
import { Sparkles, X } from "lucide-react";
import type { GastoCarrusel } from "@/contratos/tipos";
import { llamar } from "@/lib/llamar";
import type { ErrorApi } from "@/lib/errores-ui";
import { lineasGasto, mensajeErrorCarrusel } from "@/lib/carruseles-ui";
import { useIdioma } from "./Idioma";
import { enfocarAlMontar } from "./useVentanaModal";

export interface PreviaCarrusel {
  que_pasara: string;
  que_pasara_en?: string;
  gasto: GastoCarrusel;
  token_confirmacion: string;
  caduca_en?: string;
  /** Se llegaría al tope mensual de créditos de ScrapeCreators: hay que marcar la casilla (se envía confirmar_tope). */
  requiere_confirmacion_extra?: boolean;
}

export function CajaGasto({
  previa,
  enviando,
  alConfirmar,
  alCancelar,
  etiqueta,
}: {
  previa: PreviaCarrusel;
  enviando: boolean;
  alConfirmar: () => void;
  alCancelar: () => void;
  etiqueta?: string;
}) {
  const { t, idioma } = useIdioma();
  const lineas = lineasGasto(previa.gasto);
  const [extra, setExtra] = useState(false);
  const caduca = previa.caduca_en ? new Date(previa.caduca_en) : null;
  return (
    <div role="dialog" aria-label={t("car.previa_titulo")} className="aviso-caja info flex flex-col gap-2" data-car-previa>
      <p ref={enfocarAlMontar} tabIndex={-1} className="flex min-w-0 items-center gap-2 font-semibold outline-none"><Sparkles className="i14 flex-none" aria-hidden="true" />{t("car.previa_titulo")}</p>
      <p className="font-normal [overflow-wrap:anywhere]">{idioma === "en" && previa.que_pasara_en ? previa.que_pasara_en : previa.que_pasara}</p>
      {lineas.length === 0 ? (
        <p className="font-semibold">{t("car.gasto.nada")}</p>
      ) : (
        <ul className="flex flex-col gap-0.5">
          {lineas.map((l) => (
            <li key={l.clave} className={l.clave === "car.gasto.cupo" ? "font-normal" : "font-semibold"}>
              {t(l.clave, { n: l.n, tope: l.tope ?? "", quedan: l.quedan ?? "" })}
            </li>
          ))}
        </ul>
      )}
      {caduca && !Number.isNaN(caduca.getTime()) && <p className="font-normal">{t("car.caduca", { hora: caduca.toLocaleTimeString(idioma === "en" ? "en-GB" : "es-ES", { hour: "2-digit", minute: "2-digit" }) })}</p>}
      {previa.requiere_confirmacion_extra && (
        <label className="flex items-start gap-2 font-normal">
          <input type="checkbox" className="mt-1" checked={extra} onChange={(e) => setExtra(e.target.checked)} />
          <span>{t("b.comp.confirmar_tope")} <strong>{t("b.comp.confirmar_tope_marca")}</strong></span>
        </label>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn btn-primario" data-car-confirmar disabled={enviando || (previa.requiere_confirmacion_extra && !extra)} onClick={alConfirmar}>
          <Sparkles aria-hidden="true" />
          {enviando ? t("car.enviando") : (etiqueta ?? t("car.confirmar"))}
        </button>
        <button type="button" className="btn btn-borde" disabled={enviando} onClick={alCancelar}>
          <X aria-hidden="true" />
          {t("car.cancelar")}
        </button>
      </div>
    </div>
  );
}

/** Error de la API con los datos que trae de más (trabajo_id de `carrusel_ocupado`, falta de `marca_incompleta`…). */
export type ErrorCarrusel = ErrorApi & { trabajo_id?: string; falta?: string[]; avisos_ficha?: string[] };

/**
 * Los dos pasos contra una ruta: `pedir(cuerpo)` llama a `<ruta>/vista-previa`; `confirmar()` llama a `<ruta>` con el mismo
 * cuerpo más la confirmación (o con `otroCuerpo`, si se da, en lugar del de la vista previa). `alHecho` recibe lo que devuelva (normalmente { trabajo_id }); `alError`, el error tal cual.
 */
export function useDosPasos<R>(ruta: string, alHecho: (r: R) => void, alError: (e: ErrorCarrusel, texto: string) => void) {
  const { idioma } = useIdioma();
  const [previa, setPrevia] = useState<PreviaCarrusel | null>(null);
  const [cuerpo, setCuerpo] = useState<Record<string, unknown>>({});
  const [preparando, setPreparando] = useState(false);
  const [enviando, setEnviando] = useState(false);

  async function pedir(c: Record<string, unknown> = {}) {
    setPreparando(true);
    const r = await llamar<PreviaCarrusel>(`${ruta}/vista-previa`, { metodo: "POST", cuerpo: c });
    setPreparando(false);
    if (r.error) return alError(r.error as ErrorCarrusel, mensajeErrorCarrusel(r.error, idioma));
    setCuerpo(c);
    setPrevia(r.datos);
  }

  async function confirmar(otroCuerpo?: Record<string, unknown>) {
    if (!previa) return;
    setEnviando(true);
    // La caja no deja confirmar sin marcar la casilla del tope: si se llega aquí, está marcada.
    const tope = previa.requiere_confirmacion_extra ? { confirmar_tope: true } : {};
    const r = await llamar<R>(ruta, { metodo: "POST", cuerpo: { ...(otroCuerpo ?? cuerpo), confirmar: true, token_confirmacion: previa.token_confirmacion, ...tope } });
    setEnviando(false);
    setPrevia(null);
    if (r.error) return alError(r.error as ErrorCarrusel, mensajeErrorCarrusel(r.error, idioma));
    alHecho(r.datos);
  }

  return { previa, preparando, enviando, pedir, confirmar, cancelar: () => setPrevia(null) };
}
