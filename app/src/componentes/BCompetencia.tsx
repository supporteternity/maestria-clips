"use client";
// Pantalla Competencia: cuentas vigiladas, alta, búsqueda de reels con vista previa del coste y lista de vídeos (FR-011…FR-013).
import { useState } from "react";
import type { VistaPrevia } from "@/contratos/tipos";
import { llamar } from "@/lib/llamar";
import { avisosIdioma } from "@/lib/publicar-ui";
import { numero as numeroComun } from "@/lib/formato-graficos";
import { AtSign, ExternalLink, Film, Plus, Radar, Search, TrendingUp } from "lucide-react";
import { usuarioValido, vecesSobreMedia, superaMedia, ordenarVideos, minutosSegundos, type OrdenVideos } from "@/lib/pantallas-b";
import { Pantalla } from "./Pantalla";
import { AvisoFallo } from "./Estados";
import { EsqueletoFilas } from "./PBiblioteca";
import { useCarga } from "./useCarga";
import { useIdioma } from "./Idioma";
import { enfocarAlMontar } from "./useVentanaModal";
import { BotonReintentar, useFalloRed } from "./Conexion";
import { TuVsEllos } from "./BTuVsEllos";
import { Ganchos } from "./BGanchos";
import { esTipoGancho } from "@/lib/ganchos-calculos";

interface Cuenta { id: string; usuario: string; media_vistas: number | null }
interface Video { id: string; cuenta_competencia_id: string; url: string; vistas: number | null; veces_sobre_media: number | null; duracion_s: number | null; gancho_tipo?: string | null }
type Previa = VistaPrevia & { requiere_confirmacion_extra: boolean; avisos_en?: string[] };
interface Busqueda { cuenta: Cuenta; previa: Previa }

export function BCompetencia() {
  const { t, idioma } = useIdioma();
  const cuentas = useCarga<{ competencia: Cuenta[] }>("/api/competencia");
  const videos = useCarga<{ videos: Video[] }>("/api/videos-competencia");
  const [usuario, setUsuario] = useState("");
  const [anadiendo, setAnadiendo] = useState(false);
  const [mensaje, setMensaje] = useState<{ tipo: "ok" | "mal"; texto: string } | null>(null);
  const [preparando, setPreparando] = useState<string | null>(null);
  const [busqueda, setBusqueda] = useState<Busqueda | null>(null);
  const [extra, setExtra] = useState(false);
  const [buscando, setBuscando] = useState(false);
  const falloRed = useFalloRed();
  const [reintento, setReintento] = useState<Cuenta | null>(null);
  const [orden, setOrden] = useState<OrdenVideos>("veces");

  const textoError = (e: { codigo: string; mensaje: string }) => (e.codigo === "error_red" ? t("app.error_red") : e.mensaje);

  async function anadir(ev: React.FormEvent) {
    ev.preventDefault();
    setMensaje(null);
    setAnadiendo(true);
    const r = await llamar("/api/competencia", { metodo: "POST", cuerpo: { red: "instagram", usuario } });
    setAnadiendo(false);
    if (r.error) return setMensaje({ tipo: "mal", texto: textoError(r.error) });
    setUsuario("");
    cuentas.recargar();
  }

  /** Regla 22: sin red, el fallo ofrece Reintentar, que vuelve a pedir la vista previa (nunca gasta sin confirmar). */
  function fallarBusqueda(e: { codigo: string; mensaje: string }, cuenta: Cuenta) {
    const f = falloRed(e, textoError(e));
    setMensaje({ tipo: "mal", texto: f.texto });
    setReintento(f.sinRed ? cuenta : null);
  }

  async function vistaPrevia(cuenta: Cuenta) {
    setMensaje(null);
    setReintento(null);
    setPreparando(cuenta.id);
    const r = await llamar<Previa>(`/api/competencia/${cuenta.id}/buscar/vista-previa`, { metodo: "POST", cuerpo: {} });
    setPreparando(null);
    if (r.error) return fallarBusqueda(r.error, cuenta);
    setExtra(false);
    setBusqueda({ cuenta, previa: r.datos });
  }

  async function confirmar() {
    if (!busqueda) return;
    setBuscando(true);
    const { cuenta, previa } = busqueda;
    const r = await llamar<{ superan_media: number; creditos: number }>(`/api/competencia/${cuenta.id}/buscar`, {
      metodo: "POST",
      cuerpo: { confirmar: true, token_confirmacion: previa.token_confirmacion, ...(previa.requiere_confirmacion_extra ? { confirmar_tope: extra } : {}) },
    });
    setBuscando(false);
    setBusqueda(null);
    if (r.error) return fallarBusqueda(r.error, cuenta);
    setMensaje({ tipo: "ok", texto: t("b.comp.hecho", { n: numero(r.datos.superan_media), usuario: cuenta.usuario, c: numero(r.datos.creditos) }) });
    cuentas.recargar();
    videos.recargar();
  }

  const nombre = (id: string) => (cuentas.carga.cargando ? undefined : cuentas.carga.datos?.competencia.find((c) => c.id === id)?.usuario) ?? "";

  // Formato común (lib/formato-graficos): miles también en 4 cifras («9.477») y null → «—».
  const numero = (n: number | null) => numeroComun(n, idioma);
  const listaCuentas = cuentas.carga.cargando || cuentas.carga.fallo ? null : cuentas.carga.datos.competencia;
  const listaVideos = videos.carga.cargando || videos.carga.fallo ? null : videos.carga.datos.videos;
  // Un solo orden para la tabla y la lista de móvil.
  const ordenados = videos.carga.cargando || videos.carga.fallo ? [] : ordenarVideos(videos.carga.datos.videos, orden);
  // Nombre accesible del enlace: el texto visible más la cuenta (WCAG 2.5.3); sin cuenta conocida, solo el texto visible.
  const verDe = (v: Video) => (nombre(v.cuenta_competencia_id) ? t("b.comp.ver_de", { usuario: nombre(v.cuenta_competencia_id) }) : undefined);
  const chipRendimiento = (v: Video) => (
    <span className={`chip ${superaMedia(v.veces_sobre_media) ? "ok" : "gris"}`}>{vecesSobreMedia(v.veces_sobre_media, idioma)} {t("b.comp.sobre_media")}</span>
  );
  const chipsVideo = (v: Video, margen = "") => (
    <>
      {superaMedia(v.veces_sobre_media) && <span className={`chip ${margen}`}>{t("b.comp.supera")}</span>}
      {esTipoGancho(v.gancho_tipo) && (
        <span className={`chip morado ${margen}`} title={t("gch.chip", { tipo: t(`gch.tipo.${v.gancho_tipo}`) })}>{t(`gch.tipo.${v.gancho_tipo}`)}</span>
      )}
    </>
  );

  return (
    <Pantalla titulo="b.titulo_competencia">
      <p className="sub">{t("b.comp.sub")}</p>
      {mensaje && (
        <div role={mensaje.tipo === "mal" ? "alert" : "status"} className={`${mensaje.tipo === "mal" ? "aviso-caja" : "aviso-caja info"} flex flex-wrap items-center gap-3`}>
          <span className="flex-1">{mensaje.texto}</span>
          {mensaje.tipo === "mal" && reintento && <BotonReintentar alPulsar={() => void vistaPrevia(reintento)} desactivado={preparando !== null} />}
        </div>
      )}

      <div className="vidrio tarjeta">
        <h2 className="titulo-seccion">{t("b.comp.cuentas")}</h2>
        <form onSubmit={anadir} className="mt-3 flex flex-wrap items-end gap-3">
          <div className="min-w-0 flex-1 basis-56">
            <label className="et !mt-0" htmlFor="comp-usuario">{t("b.comp.usuario")}</label>
            <div className="relative">
              <AtSign className="i14 pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--texto-3)]" />
              <input id="comp-usuario" className="!pl-9" value={usuario} onChange={(e) => setUsuario(e.target.value)} autoCapitalize="none" autoComplete="off" aria-describedby="comp-ayuda" />
            </div>
          </div>
          <button className="btn btn-primario" disabled={anadiendo || !usuarioValido(usuario)}><Plus />{anadiendo ? t("b.comp.anadiendo") : t("b.comp.anadir")}</button>
          <p id="comp-ayuda" className="sub w-full">{t("b.comp.usuario_ayuda")}</p>
        </form>

        <div className="mt-4">
          {cuentas.carga.cargando ? (
            <EsqueletoFilas filas={2} />
          ) : cuentas.carga.fallo ? (
            <AvisoFallo tipo={cuentas.carga.fallo} reintentar={cuentas.recargar} />
          ) : cuentas.carga.datos.competencia.length === 0 ? (
            <div className="vacio"><Radar className="mx-auto mb-2" /><p>{t("b.comp.vacio_cuentas")}</p></div>
          ) : (
            <ul className="flex flex-col">
              {cuentas.carga.datos.competencia.map((c) => (
                <li key={c.id} className="flex flex-wrap items-center gap-3 border-t border-[var(--borde)] py-3 first:border-t-0 first:pt-1">
                  <span className="red ig" aria-hidden="true">IG</span>
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold [overflow-wrap:anywhere]">@{c.usuario}</p>
                    <p className="sub">{c.media_vistas === null ? t("b.comp.sin_media") : t("b.comp.media", { n: numero(c.media_vistas) })}</p>
                  </div>
                  <button className="btn btn-borde btn-peq" disabled={preparando !== null || buscando} onClick={() => void vistaPrevia(c)}>
                    <Search className="i14" />{preparando === c.id ? t("b.comp.preparando") : t("b.comp.buscar")}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {busqueda && (
          <div role="dialog" aria-label={t("b.comp.confirmar_titulo", { usuario: busqueda.cuenta.usuario })} className="aviso-caja info mt-4 flex flex-col gap-2">
            <p ref={enfocarAlMontar} tabIndex={-1} className="flex min-w-0 items-center gap-2 font-semibold [overflow-wrap:anywhere] outline-none"><Radar className="i14 flex-none" />{t("b.comp.confirmar_titulo", { usuario: busqueda.cuenta.usuario })}</p>
            <p className="font-normal">{idioma === "en" && busqueda.previa.que_pasara_en ? busqueda.previa.que_pasara_en : busqueda.previa.que_pasara}</p>
            <p className="font-semibold">{t("b.comp.coste", { n: numero(busqueda.previa.coste_creditos) })}</p>
            {avisosIdioma(busqueda.previa.avisos, busqueda.previa.avisos_en, idioma).map((a) => (
              <p key={a} className="font-normal">⚠ {a}</p>
            ))}
            {busqueda.previa.requiere_confirmacion_extra && (
              <label className="flex items-start gap-2 font-normal">
                <input type="checkbox" className="mt-1" checked={extra} onChange={(e) => setExtra(e.target.checked)} />
                <span>{t("b.comp.confirmar_tope")} <strong>{t("b.comp.confirmar_tope_marca")}</strong></span>
              </label>
            )}
            <div className="flex flex-wrap gap-2">
              <button className="btn btn-primario" disabled={buscando || (busqueda.previa.requiere_confirmacion_extra && !extra)} onClick={() => void confirmar()}>
                <Search />{buscando ? t("b.comp.buscando") : t("b.comp.confirmar")}
              </button>
              <button className="btn btn-borde" disabled={buscando} onClick={() => setBusqueda(null)}>{t("b.comp.cancelar")}</button>
            </div>
          </div>
        )}
      </div>

      {/* KPI como en la maqueta, contados de lo que ya se ha leído (nunca cifras inventadas). */}
      {listaCuentas && listaVideos && (
        <div className="rejilla g3">
          <Kpi icono={<AtSign />} rotulo={t("f3.comp.kpi_cuentas")} valor={numero(listaCuentas.length)} />
          <Kpi icono={<Film />} rotulo={t("f3.comp.kpi_videos")} valor={numero(listaVideos.length)} />
          <Kpi icono={<TrendingUp />} rotulo={t("f3.comp.kpi_supera")} valor={numero(listaVideos.filter((v) => superaMedia(v.veces_sobre_media)).length)} />
        </div>
      )}

      {listaCuentas && listaVideos && <TuVsEllos videos={listaVideos} cuentas={listaCuentas} />}
      {listaCuentas && listaVideos && <Ganchos alCambiar={videos.recargar} />}

      <div className="vidrio tarjeta">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="titulo-seccion">{t("b.comp.videos")}</h2>
          <div className="periodos" role="group" aria-labelledby="comp-orden">
            <span id="comp-orden" className="sub mr-1">{t("cont5.orden")}</span>
            {(["veces", "vistas"] as const).map((o) => (
              <button key={o} type="button" aria-pressed={orden === o} onClick={() => setOrden(o)}>{t(o === "veces" ? "cont5.orden_veces" : "cont5.orden_vistas")}</button>
            ))}
          </div>
        </div>
        <div className="mt-3">
          {videos.carga.cargando ? (
            <EsqueletoFilas filas={3} />
          ) : videos.carga.fallo ? (
            <AvisoFallo tipo={videos.carga.fallo} reintentar={videos.recargar} />
          ) : videos.carga.datos.videos.length === 0 ? (
            <div className="vacio"><Film className="mx-auto mb-2" /><p>{t("b.comp.vacio_videos")}</p></div>
          ) : (
            /* La tabla pide ~650 px: con la barra lateral (900–989 px) o en móvil su caja es más estrecha y rendimiento y
               duración quedaban fuera. Por eso se decide por el ancho de la caja (@container), no de la ventana: desde 672 px
               (@2xl) la tabla; por debajo, una lista con todo a la vista. Se alternan con display:none (el lector oye solo una). */
            <div className="@container">
            <div className="overflow-x-auto">
              <table className="hidden @2xl:table">
                <thead>
                  <tr>
                    <th scope="col">{t("f3.comp.col_video")}</th>
                    <th scope="col">{t("f3.comp.col_cuenta")}</th>
                    <th scope="col">{t("f3.comp.col_vistas")}</th>
                    <th scope="col">{t("f3.comp.col_media")}</th>
                    <th scope="col">{t("f3.comp.col_duracion")}</th>
                  </tr>
                </thead>
                <tbody>
                  {ordenados.map((v) => (
                    <tr key={v.id}>
                      <td>
                        <a className="inline-flex items-center gap-1.5 font-semibold text-[var(--primario)] underline underline-offset-2 [.dark_&]:text-[#a9c1ff]" href={v.url} target="_blank" rel="noopener noreferrer" aria-label={verDe(v)}>
                          <ExternalLink className="i14" />{t("b.comp.ver")}
                        </a>
                        {chipsVideo(v, "ml-2")}
                      </td>
                      <td>{nombre(v.cuenta_competencia_id) ? <span className="inline-flex items-center gap-2 whitespace-nowrap"><span className="red ig" aria-hidden="true">IG</span>@{nombre(v.cuenta_competencia_id)}</span> : <span className="sub">—</span>}</td>
                      <td>{numero(v.vistas)}</td>
                      <td>{chipRendimiento(v)}</td>
                      <td className="sub">{minutosSegundos(v.duracion_s)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <ul className="videos-lista @2xl:hidden">
              {ordenados.map((v) => (
                <li key={v.id} className="flex flex-col gap-2 border-b border-[var(--borde)] py-3 first:pt-1 last:border-b-0">
                  <div className="flex flex-wrap items-center gap-2">
                    {nombre(v.cuenta_competencia_id) ? (
                      <span className="flex min-w-0 flex-1 items-center gap-2 font-semibold">
                        <span className="red ig flex-none" aria-hidden="true">IG</span>
                        <span className="truncate">@{nombre(v.cuenta_competencia_id)}</span>
                      </span>
                    ) : (
                      <span className="sub flex-1">—</span>
                    )}
                    {chipRendimiento(v)}
                  </div>
                  {(superaMedia(v.veces_sobre_media) || esTipoGancho(v.gancho_tipo)) && <div className="flex flex-wrap gap-2">{chipsVideo(v)}</div>}
                  <div className="flex items-center gap-3">
                    <span className="sub flex min-w-0 flex-1 flex-wrap gap-x-3 tabular-nums">
                      {v.vistas !== null && <span>{v.vistas === 1 ? t("b.comp.vistas_1") : t("b.comp.vistas", { n: numero(v.vistas) })}</span>}
                      {v.duracion_s !== null && <span>{t("b.comp.duracion", { d: minutosSegundos(v.duracion_s) })}</span>}
                    </span>
                    {/* Con «!»: .btn-peq de globals.css va fuera de capa y ganaría a la utilidad. */}
                    <a className="btn btn-borde btn-peq !min-h-10 flex-none" href={v.url} target="_blank" rel="noopener noreferrer" aria-label={verDe(v)}>
                      <ExternalLink className="i14" />{t("b.comp.ver")}
                    </a>
                  </div>
                </li>
              ))}
            </ul>
            </div>
          )}
        </div>
      </div>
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
