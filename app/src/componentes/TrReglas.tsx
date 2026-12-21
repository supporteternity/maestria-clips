"use client";
// Reglas de publicación de la pantalla Trial Reels (maqueta V.trials): las de la v1 (FR-031) más el ganador (P80).
// Front fácil 2c: se abren con «Cómo funciona» (aria-controls="reglas-trials").
import { useIdioma } from "./Idioma";
import type { ClaveTexto } from "@/i18n/textos";

const REGLAS = ["video", "cuenta", "subidas", "ganador"] as const;

export function TrReglas() {
  const { t } = useIdioma();
  return (
    <div id="reglas-trials" className="vidrio tarjeta" role="region" aria-labelledby="titulo-reglas-trials">
      <div className="fila mb-3">
        <h3 id="titulo-reglas-trials">{t("v2.f4b.reglas_titulo")}</h3>
        <span className="chip morado">{t("v2.f4b.reglas_chip")}</span>
      </div>
      <div className="rejilla g4">
        {REGLAS.map((r) => (
          <div key={r}>
            <div className="titulo-seccion">{t(`v2.f4b.regla_${r}` as ClaveTexto)}</div>
            <b className="my-1 block text-xl">{t(`v2.f4b.regla_${r}_valor` as ClaveTexto)}</b>
            <span className="sub">{t(`v2.f4b.regla_${r}_sub` as ClaveTexto)}</span>
          </div>
        ))}
      </div>
      <p className="sub mt-3">{t("v2.f4b.reglas_todos")}</p>
    </div>
  );
}
