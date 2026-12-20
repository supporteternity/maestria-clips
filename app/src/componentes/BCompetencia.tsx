"use client";
// Pantalla Competencia (diseño 2026-12-18 §1): cuentas vigiladas → lo más viral → ficha del reel, y justo debajo
// «Tú contra ellos» con los KPI, TuVsEllos (con sugerencias de gancho, mejoras 19-dic) y Ganchos. Cada pieza hace su trabajo; aquí solo se montan.
import { useState } from "react";
import { AtSign, Film, TrendingUp } from "lucide-react";
import type { VideoCompetencia } from "@/lib/competencia";
import { PAGINAS_POR_BUSQUEDA, superaMedia } from "@/lib/pantallas-b";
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
  // Abierta desde una sugerencia de «Tú contra ellos»: la ficha empieza el guion sola.
  const [conGuion, setConGuion] = useState(false);
  const abrir = (id: string, guion = false) => { setConGuion(guion); setAbierto(id); };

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
        <CGaleria videos={listaVideos} alAbrir={(id) => abrir(id)} />
      )}
      {/* Mejoras 19-dic: «Tú contra ellos» justo después de la galería (antes iba al final). */}
      {listaCuentas && listaVideos && listaCuentas.length > 0 && (
        <section className="flex flex-col gap-4" aria-labelledby="comp-tu-vs-ellos">
          <h2 id="comp-tu-vs-ellos" className="titulo-seccion">{t("b.comp2.tu_vs_ellos")}</h2>
          {/* KPI como en la maqueta, contados de lo que ya se ha leído (nunca cifras inventadas). */}
          <div className="rejilla g3">
            <Kpi icono={<AtSign />} rotulo={t("f3.comp.kpi_cuentas")} valor={numero(listaCuentas.length)} />
            <Kpi icono={<Film />} rotulo={t("f3.comp.kpi_videos")} valor={numero(listaVideos.length)} ayuda={t("b.comp2.busqueda_ayuda", { paginas: PAGINAS_POR_BUSQUEDA })} />
            <Kpi icono={<TrendingUp />} rotulo={t("f3.comp.kpi_supera")} valor={numero(listaVideos.filter((v) => superaMedia(v.veces_sobre_media)).length)} />
          </div>
          <TuVsEllos videos={listaVideos} cuentas={listaCuentas} alHacerGuion={(id) => { if (listaVideos.some((v) => v.id === id)) abrir(id, true); }} />
          <Ganchos alCambiar={videos.refrescar} />
        </section>
      )}
      {/* Al cerrar se recarga: la ficha puede haber clonado la edición («Edición clonada» en la tarjeta). */}
      {ficha && <CFichaReel key={ficha.id} video={ficha} empezarGuion={conGuion} alCerrar={() => { setConGuion(false); setAbierto(null); videos.refrescar(); }} />}
    </Pantalla>
  );
}

function Kpi({ icono, rotulo, valor, ayuda }: { icono: React.ReactNode; rotulo: string; valor: string; ayuda?: string }) {
  return (
    <div className="vidrio tarjeta kpi">
      <div className="rotulo"><span className="ico">{icono}</span>{rotulo}</div>
      <b>{valor}</b>
      {ayuda && <p className="sub mt-1 text-[12px]">{ayuda}</p>}
    </div>
  );
}
