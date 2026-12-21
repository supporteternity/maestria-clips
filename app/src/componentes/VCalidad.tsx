"use client";
// F8 (Versiones v2): el control de calidad de una edición (semáforo y sus medidas, Q1 del motor) en el idioma de la
// interfaz, con «Pedir a Claude que lo arregle» (manda al chat un texto fijo con los arreglos de lo que no está en verde).
import { WandSparkles } from "lucide-react";
import { useIdioma } from "./Idioma";
import { claseInsignia, resumenCalidad, type Calidad } from "@/lib/estudio-vista";

export function VCalidad({ calidad, clipId, desactivado, alArreglar }: { calidad: Calidad | null; clipId: string | null; desactivado: boolean; alArreglar: () => void }) {
  const { t, idioma } = useIdioma();
  const r = calidad ? resumenCalidad(calidad) : null;
  const informativas = calidad?.informativas ?? [];
  return (
    <section className="tarjeta !bg-[var(--panel-2)] !px-4 !py-3.5" aria-labelledby="v2-calidad-t">
      <div className="fila mb-2">
        <h2 id="v2-calidad-t" className="titulo-seccion">{t("v2.est.calidad")}</h2>
        <span className="sp" />
        {calidad && r && <span className={`chip ${claseInsignia(r)}`}>{t("v2.est.verdes", { n: r.verdes, m: r.total })}</span>}
      </div>
      {calidad ? (
        <>
          <ul className="v2-semaforo">
            {calidad.medidas.map((m) => (
              <li key={m.id}>
                <span className={`v2-pt ${m.estado}`} aria-hidden="true" />
                <span className="sr-only">{m.estado === "sin_medir" ? t("v2.est.sin_medir") : t(`v2.est.estado_${m.estado}`)}: </span>
                <span className="min-w-0 [overflow-wrap:anywhere]">{idioma === "en" ? m.texto_en : m.texto_es}</span>
              </li>
            ))}
          </ul>
          {informativas.length > 0 && (
            <>
              {/* D7: solo informan (umbrales por calibrar): punto ámbar o neutro, nunca rojo, y fuera de «verdes de N». */}
              <h3 className="sub mb-1.5 mt-3 !text-[12px] font-semibold">{t("v2.est.revisar")}</h3>
              <ul className="v2-semaforo">
                {informativas.map((m) => (
                  <li key={m.id}>
                    <span className={`v2-pt ${m.estado === "ambar" ? "ambar" : "sin_medir"}`} aria-hidden="true" />
                    {m.estado === "ambar" && <span className="sr-only">{t("v2.est.estado_ambar")}: </span>}
                    <span className="min-w-0 [overflow-wrap:anywhere]">{idioma === "en" ? m.texto_en : m.texto_es}</span>
                  </li>
                ))}
              </ul>
              {clipId && informativas.some((m) => m.id === "primer_vistazo" && m.estado !== "sin_medir") && (
                <img src={`/api/clips/${clipId}/vistazo`} alt={t("v2.est.vistazo_alt")} className="mt-2 w-full rounded-md" loading="lazy" onError={(e) => { e.currentTarget.hidden = true; }} />
              )}
            </>
          )}
          {r && r.arreglables > 0 && (
            <button type="button" className="btn btn-borde btn-peq mt-2.5" onClick={alArreglar} disabled={desactivado}>
              <WandSparkles aria-hidden="true" className="!h-3.5 !w-3.5" />
              {t("v2.est.arreglar")}
            </button>
          )}
        </>
      ) : (
        <p className="sub">{t("v2.est.sin_calidad")}</p>
      )}
    </section>
  );
}
