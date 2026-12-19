"use client";
// Competencia visual (diseño 2026-12-18 §1.3): la misma caja antes de gastar créditos, para buscar, texto del reel y
// clonar. Foco al abrir, Esc o «Cancelar» cierran; si se pasaría el tope, sale un segundo sí («aunque pase mi tope»).
import { Coins, X } from "lucide-react";
import { numero } from "@/lib/formato-graficos";
import { useIdioma } from "./Idioma";
import { enfocarAlMontar, useVentanaModal } from "./useVentanaModal";

export interface PropsConfirmarGasto {
  /** Frase grande: «Buscar los virales de @x». */
  titulo: string;
  /** Créditos seguros (o el número exacto si no hay extra). */
  coste: number;
  /** Tope de créditos de más (fotos de pago): «Hasta coste + costeExtraMax créditos». */
  costeExtraMax?: number;
  /** Línea ya traducida bajo el número: «Lo normal: 3» / «La última vez fueron 5». */
  estimacion?: string;
  /** Créditos que quedan este mes (de estadoTope); sin tope, no se dice. */
  quedan?: number | null;
  /** El `que_pasara` largo, plegado bajo «¿Qué hará?». */
  queHara?: string;
  /** Avisos de tope ya en el idioma de la interfaz. */
  avisos: string[];
  /** Se pasaría el tope: sale el segundo botón, que confirma con confirmar_tope. */
  requiereExtra: boolean;
  /** Texto del sí («Sí, buscar»); por defecto «Sí». */
  etiquetaConfirmar?: string;
  enviando?: boolean;
  alConfirmar: (confirmarTope: boolean) => void;
  alCancelar: () => void;
  /** El botón que abrió la caja: al cerrarla vuelve ahí el foco (el título que lo tenía ya no existe). */
  volverA?: () => HTMLElement | null | undefined;
}

export function CConfirmarGasto(p: PropsConfirmarGasto) {
  const { t, idioma } = useIdioma();
  const ref = useVentanaModal<HTMLDivElement>(p.alCancelar, true, p.volverA);
  const n = (x: number) => numero(x, idioma);
  const cifra =
    p.costeExtraMax !== undefined
      ? t("b.comp2.creditos_hasta", { n: n(p.coste), max: n(p.coste + p.costeExtraMax) })
      : p.coste === 1
        ? t("b.comp2.credito_uno")
        : t("b.comp2.creditos", { n: n(p.coste) });
  return (
    <div ref={ref} role="dialog" aria-label={p.titulo} className="aviso-caja info flex flex-col gap-2" data-confirmar-gasto>
      <p ref={enfocarAlMontar} tabIndex={-1} className="flex min-w-0 items-center gap-2 font-semibold [overflow-wrap:anywhere] outline-none">
        <Coins className="i14 flex-none" aria-hidden="true" />
        {p.titulo}
      </p>
      <p className="text-xl font-bold">{cifra}</p>
      {p.estimacion && <p className="font-normal">{p.estimacion}</p>}
      {p.quedan !== undefined && p.quedan !== null && <p className="font-normal">{t("b.comp2.quedan", { n: n(p.quedan) })}</p>}
      {p.avisos.map((a) => (
        <p key={a} className="font-normal">⚠ {a}</p>
      ))}
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn btn-primario" disabled={p.enviando} onClick={() => p.alConfirmar(false)}>
          {p.etiquetaConfirmar ?? t("b.comp2.si")}
        </button>
        {p.requiereExtra && (
          <button type="button" className="btn btn-borde" disabled={p.enviando} onClick={() => p.alConfirmar(true)}>
            {t("b.comp2.si_tope")}
          </button>
        )}
        <button type="button" className="btn btn-borde" disabled={p.enviando} onClick={p.alCancelar}>
          <X aria-hidden="true" />
          {t("b.comp2.cancelar")}
        </button>
      </div>
      {p.queHara && (
        <details>
          <summary>{t("b.comp2.que_hara")}</summary>
          <p className="font-normal [overflow-wrap:anywhere]">{p.queHara}</p>
        </details>
      )}
    </div>
  );
}
