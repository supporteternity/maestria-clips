"use client";
// Trial Reels (v2, F4b, V2-FR-028; maqueta V.trials): pestañas «Trials activos» y «Ganadores», «Solo los que pegan»,
// la tabla y, por fila, «Al feed» (activos; lo marca una persona) o «Resubir» (ganadores; en Publicar, en otra cuenta).
// Solo pinta: los datos y las acciones llegan de la página (GET /api/trials, POST /api/trials/al-feed).
import Link from "next/link";
import { ArrowUp, Repeat } from "lucide-react";
import { useIdioma } from "./Idioma";
import { formatoMetrica, formatoRetencion } from "@/lib/publicar-ui";
import type { FilaTrial } from "@/lib/trials";

export interface DatosTrials {
  activos: FilaTrial[];
  ganadores: FilaTrial[];
  puede_pasar_feed: boolean;
  umbral_pegando: number;
}

export type PestanaTrials = "activos" | "ganadores";

const RED: Record<string, { clase: string; letras: string; nombre: string }> = {
  instagram: { clase: "ig", letras: "IG", nombre: "Instagram" },
  tiktok: { clase: "tt", letras: "TT", nombre: "TikTok" },
  youtube: { clase: "yt", letras: "YT", nombre: "YouTube" },
  facebook: { clase: "fb", letras: "FB", nombre: "Facebook" },
};

/** «hace 5 h» o «hace 2 d» desde la fecha de publicación. */
export function haceCuanto(iso: string | null, ahora: number = Date.now()): { clave: "v2.f4b.hace_h" | "v2.f4b.hace_d"; n: number } | null {
  if (!iso) return null;
  const h = Math.max(0, Math.floor((ahora - Date.parse(iso)) / 3_600_000));
  return h < 24 ? { clave: "v2.f4b.hace_h", n: h } : { clave: "v2.f4b.hace_d", n: Math.floor(h / 24) };
}

export function TrLista({
  datos,
  pestana,
  soloPegan,
  onPestana,
  onSoloPegan,
  onAlFeed,
  enviando = null,
}: {
  datos: DatosTrials;
  pestana: PestanaTrials;
  soloPegan: boolean;
  onPestana: (p: PestanaTrials) => void;
  onSoloPegan: (v: boolean) => void;
  onAlFeed: (f: FilaTrial) => void;
  /** §6.5: la publicación cuyo «Al feed» está en marcha (su botón se desactiva). */
  enviando?: string | null;
}) {
  const { t, idioma } = useIdioma();
  const todas = pestana === "activos" ? datos.activos : datos.ganadores;
  const filas = soloPegan ? todas.filter((f) => f.pegando) : todas;
  const vacio = soloPegan && todas.length ? t("v2.f4b.vacio_pegan", { n: formatoMetrica(datos.umbral_pegando, idioma) ?? "" }) : t(pestana === "activos" ? "v2.f4b.vacio_activos" : "v2.f4b.vacio_ganadores");
  const nd = t("v2.f4b.no_disponible");
  return (
    <>
      <div className="vidrio tarjeta !pb-3 !pt-1">
        <div className="fila !items-end">
          <div className="subrayadas !border-b-0" role="group" aria-label={t("v2.f4b.pestanas")}>
            {(["activos", "ganadores"] as const).map((p) => (
              <button key={p} type="button" aria-pressed={p === pestana} className={p === pestana ? "on" : ""} onClick={() => onPestana(p)}>
                {t(p === "activos" ? "v2.f4b.activos" : "v2.f4b.ganadores")}
              </button>
            ))}
          </div>
          <span className="sp" />
          <label className="interruptor pb-2">
            <input type="checkbox" checked={soloPegan} onChange={(e) => onSoloPegan(e.target.checked)} />
            <i />
            {t("v2.f4b.solo_pegan")}
          </label>
        </div>
      </div>
      <div className="vidrio tarjeta">
        {filas.length === 0 ? (
          <p className="sub">{vacio}</p>
        ) : (
          <div className="relative overflow-x-auto">
            <table>
              <thead>
                <tr>
                  <th scope="col">{t("v2.f4b.col_clip")}</th>
                  <th scope="col">{t("v2.f4b.col_cuenta")}</th>
                  <th scope="col">{t("v2.f4b.col_publicado")}</th>
                  <th scope="col">{t("v2.f4b.col_vistas")}</th>
                  <th scope="col">{t("v2.f4b.col_retencion")}</th>
                  <th scope="col">{t("v2.f4b.col_compartidos")}</th>
                  <th scope="col">{t("v2.f4b.col_comentarios")}</th>
                  <th scope="col"><span className="sr-only">{t("v2.f4b.col_accion")}</span></th>
                </tr>
              </thead>
              <tbody>
                {filas.map((f) => {
                  const red = RED[f.red] ?? RED.instagram;
                  const hace = haceCuanto(f.publicada_en);
                  return (
                    <tr key={f.publicacion_id}>
                      <td className="[overflow-wrap:anywhere]"><b>{f.titulo}</b></td>
                      <td className="whitespace-nowrap">
                        <span className={`red ${red.clase} mr-1.5 align-middle`} role="img" aria-label={red.nombre} title={red.nombre}>{red.letras}</span>@{f.usuario}
                      </td>
                      <td className="sub whitespace-nowrap">{hace ? t(hace.clave, { n: hace.n }) : nd}</td>
                      <td>{formatoMetrica(f.vistas, idioma) ?? nd}</td>
                      <td>{formatoRetencion(f.retencion, idioma) ?? nd}</td>
                      <td>{formatoMetrica(f.compartidos, idioma) ?? nd}</td>
                      <td>{formatoMetrica(f.comentarios, idioma) ?? nd}</td>
                      <td className="text-right">
                        {pestana === "activos" && datos.puede_pasar_feed && (
                          <button type="button" className="btn btn-primario btn-peq" disabled={enviando === f.publicacion_id} aria-label={t("v2.f4b.al_feed_aria", { titulo: f.titulo })} onClick={() => onAlFeed(f)}>
                            <ArrowUp className="i14" aria-hidden="true" />{t("v2.f4b.al_feed")}</button>
                        )}
                        {pestana === "ganadores" && f.version_id && (
                          <Link className="btn btn-borde btn-peq" href={`/publicar?version=${encodeURIComponent(f.version_id)}`} aria-label={t("v2.f4b.resubir_aria", { titulo: f.titulo })}>
                            <Repeat className="i14" aria-hidden="true" />{t("v2.f4b.resubir")}</Link>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <p className="sub mt-2.5">{t("v2.f4b.pie")}</p>
      </div>
    </>
  );
}
