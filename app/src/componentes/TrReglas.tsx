"use client";
// Reglas de publicación de la pantalla Trial Reels (maqueta V.trials): las de la v1 (FR-031) más el ganador (P80).
// Front fácil 2c: se abren con «Cómo funciona», dentro de una ventana (el título lo pone la ventana).
import { useIdioma } from "./Idioma";
import type { ClaveTexto } from "@/i18n/textos";

const REGLAS = ["video", "cuenta", "subidas", "ganador"] as const;

export function TrReglas() {
  const { t } = useIdioma();
  return (
    <>
      <span className="chip morado">{t("v2.f4b.reglas_chip")}</span>
      <div className="rejilla g2 mt-3">
        {REGLAS.map((r) => (
          <div key={r}>
            <div className="titulo-seccion">{t(`v2.f4b.regla_${r}` as ClaveTexto)}</div>
            <b className="my-1 block text-xl">{t(`v2.f4b.regla_${r}_valor` as ClaveTexto)}</b>
            <span className="sub">{t(`v2.f4b.regla_${r}_sub` as ClaveTexto)}</span>
          </div>
        ))}
      </div>
      <p className="sub mt-3">{t("v2.f4b.reglas_todos")}</p>
    </>
  );
}
