"use client";
// Pantalla Competencia (diseño 2026-12-18 §1): cuentas vigiladas → lo más viral → ficha del reel, y debajo
// «Tú contra ellos» con los KPI, TuVsEllos y Ganchos sin cambios. Cada pieza hace su trabajo; aquí solo se montan.
import { useState } from "react";
import { AtSign, Film, TrendingUp } from "lucide-react";
import type { VideoCompetencia } from "@/lib/competencia";
import { superaMedia } from "@/lib/pantallas-b";
import { numero as numeroComun } from "@/lib/formato-graficos";
import { Pantalla } from "./Pantalla";
import { AvisoFallo } from "./Estados";
import { useCarga } from "./useCarga";
import { useIdioma } from "./Idioma";
import { TuVsEllos } from "./BTuVsEllos";
import { Ganchos } from "./BGanchos";
import { CCuentas } from "./CCuentas";
import { CGaleria } from "./CGaleria";
import { CFichaReel } from "./CFichaReel";

interface Cuenta { id: string; usuario: string }

export function BCompetencia() {
  const { t, idioma } = useIdioma();
  const cuentas = useCarga<{ competencia: Cuenta[] }>("/api/competencia");
  const videos = useCarga<{ videos: VideoCompetencia[] }>("/api/videos-competencia");
  const [abierto, setAbierto] = useState<string | null>(null);

  // Formato común (lib/formato-graficos): miles también en 4 cifras («9.477»).
  const numero = (n: number) => numeroComun(n, idioma);
  const listaCuentas = cuentas.carga.cargando || cuentas.carga.fallo ? null : cuentas.carga.datos.competencia;
  const listaVideos = videos.carga.cargando || videos.carga.fallo ? null : videos.carga.datos.videos;
  const ficha = listaVideos?.find((v) => v.id === abierto);
  // refrescar, no recargar: sin pasar por «cargando», la ficha abierta y «Tú contra ellos» no se desmontan (§1.4).
  const recargar = () => { cuentas.refrescar(); videos.refrescar(); };

  return (
    <Pantalla titulo="b.titulo_competencia">
      <p className="sub">{t("b.comp2.sub")}</p>
      <CCuentas alCambiar={recargar} />

      {!videos.carga.cargando && videos.carga.fallo ? (
        <div className="vidrio tarjeta"><AvisoFallo tipo={videos.carga.fallo} reintentar={videos.recargar} /></div>
      ) : (
        <CGaleria videos={listaVideos} alAbrir={setAbierto} />
      )}
      {/* Al cerrar se recarga: la ficha puede haber clonado la edición («Edición clonada» en la tarjeta). */}
      {ficha && <CFichaReel video={ficha} alCerrar={() => { setAbierto(null); videos.refrescar(); }} />}

      {listaCuentas && listaVideos && listaCuentas.length > 0 && (
        <section className="flex flex-col gap-4" aria-labelledby="comp-tu-vs-ellos">
          <h2 id="comp-tu-vs-ellos" className="titulo-seccion">{t("b.comp2.tu_vs_ellos")}</h2>
          {/* KPI como en la maqueta, contados de lo que ya se ha leído (nunca cifras inventadas). */}
          <div className="rejilla g3">
            <Kpi icono={<AtSign />} rotulo={t("f3.comp.kpi_cuentas")} valor={numero(listaCuentas.length)} />
            <Kpi icono={<Film />} rotulo={t("f3.comp.kpi_videos")} valor={numero(listaVideos.length)} />
            <Kpi icono={<TrendingUp />} rotulo={t("f3.comp.kpi_supera")} valor={numero(listaVideos.filter((v) => superaMedia(v.veces_sobre_media)).length)} />
          </div>
          <TuVsEllos videos={listaVideos} cuentas={listaCuentas} />
          <Ganchos alCambiar={videos.refrescar} />
        </section>
      )}
    </Pantalla>
  );
}

function Kpi({ icono, rotulo, valor }: { icono: React.ReactNode; rotulo: string; valor: string }) {
  return (
    <div className="vidrio tarjeta kpi">
      <div className="rotulo"><span className="ico">{icono}</span>{rotulo}</div>
      <b>{valor}</b>
    </div>
  );
}
