"use client";
// «Lo más viral» (diseño 2026-12-18 §1.5): rejilla de reels 9:16 ordenada siempre por veces sobre la media, filtro por
// cuenta en chips y, por defecto, solo los que superan la media. Los datos y la ficha los pone quien la monta (T12).
import { useState } from "react";
import { Flame } from "lucide-react";
import { ordenarVideos, superaMedia } from "@/lib/pantallas-b";
import { puntuacionOutlier } from "@/lib/competencia-calculos";
import { useIdioma } from "./Idioma";
import { CTarjetaReel, MarcaRed, type VideoGaleria } from "./CTarjetaReel";
import { Vacio } from "./Estados";

export type { VideoGaleria };

// Front fácil (plan 2026-12-20 §2b): densa, 2 → 4 → 6 → 8 por fila (tarjetas de ~110 px, como la maqueta v3).
const REJILLA = "grid grid-cols-2 gap-2.5 @md:grid-cols-4 @2xl:grid-cols-6 @4xl:grid-cols-8";

/** Vacío: lleva al botón de buscar de la primera cuenta (o a «Añadir cuenta»). Solo lo enfoca: buscar gasta créditos y
 *  lo confirma la persona. Los botones son de CCuentas, en la misma pantalla. */
function irABuscar() {
  const b = document.querySelector<HTMLElement>("button[data-buscar]:not(:disabled)") ?? document.querySelector<HTMLElement>("button.vigilada.anadir");
  b?.scrollIntoView?.({ block: "center" });
  b?.focus();
}

export function CGaleria({ videos, alAbrir }: { videos: VideoGaleria[] | null; alAbrir: (id: string) => void }) {
  const { t } = useIdioma();
  const [cuenta, setCuenta] = useState<string | null>(null);
  const [todos, setTodos] = useState(false);

  const cuentas = [...new Map((videos ?? []).map((v) => [v.cuenta_competencia_id, v])).values()];
  const elegida = cuentas.some((c) => c.cuenta_competencia_id === cuenta) ? cuenta : null;
  const deCuenta = ordenarVideos((videos ?? []).filter((v) => !elegida || v.cuenta_competencia_id === elegida), "veces");
  const vistos = todos ? deCuenta : deCuenta.filter((v) => superaMedia(v.veces_sobre_media));
  // B4: la base son los reels anteriores de la misma cuenta, de toda la lista (no solo los que se ven).
  const ahora = new Date();
  const outlier = (v: VideoGaleria) =>
    puntuacionOutlier({ ...v, publicado_en: v.publicado_en ?? null }, (videos ?? []).filter((o) => o.cuenta_competencia_id === v.cuenta_competencia_id).map((o) => ({ ...o, publicado_en: o.publicado_en ?? null })), ahora);

  return (
    <div className="vidrio tarjeta">
      <div className="flex flex-wrap items-baseline gap-x-2">
        <h2 className="titulo-seccion">{t("b.comp2.galeria")}</h2>
        <span className="sub">· {t("com.toca")}</span>
      </div>
      {videos === null ? (
        <div role="status" className={`@container mt-3`}>
          <span className="sr-only">{t("app.cargando")}</span>
          <div className={REJILLA}>
            {Array.from({ length: 4 }, (_, i) => <div key={i} aria-hidden="true" className="esqueleto aspect-[9/16]" />)}
          </div>
        </div>
      ) : videos.length === 0 ? (
        <Vacio icono={<Flame aria-hidden="true" />} texto={t("b.comp2.galeria_vacia")} boton={t("com.ir_buscar")} onClick={irABuscar} />
      ) : (
        <>
          {cuentas.length > 1 && (
            <div className="periodos mt-3 !flex-nowrap overflow-x-auto" role="group" aria-label={t("b.comp2.filtro_cuenta")}>
              <button type="button" className="min-h-11" aria-pressed={elegida === null} onClick={() => setCuenta(null)}>{t("b.comp2.todas")}</button>
              {cuentas.map((c) => (
                <button key={c.cuenta_competencia_id} type="button" className="min-h-11 whitespace-nowrap" aria-pressed={elegida === c.cuenta_competencia_id} onClick={() => setCuenta(c.cuenta_competencia_id)}>
                  <MarcaRed red={c.red} />@{c.usuario}
                </button>
              ))}
            </div>
          )}
          <div className="@container mt-3">
            <div className={REJILLA}>
              {vistos.map((v) => <CTarjetaReel key={v.id} video={v} alAbrir={alAbrir} outlier={outlier(v)} />)}
            </div>
          </div>
          {deCuenta.length > 0 && (
            <div className="mt-3 flex justify-center">
              <button type="button" className="btn btn-borde btn-peq min-h-11" aria-pressed={todos} onClick={() => setTodos(!todos)}>
                {todos ? t("b.comp2.ver_superan") : t("b.comp2.ver_todos", { n: deCuenta.length })}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
