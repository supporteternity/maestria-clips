"use client";
// Trial Reels (v2, F4b, V2-FR-028; front fácil 2c, maqueta v3 V.trials): tres pestañas con tarjetas y la foto del gancho.
// «Por subir» (versiones limpias sin subir → «Subir como Trial» en Publicar), «Subidos» (activos con «Al feed», que solo lo
// anota una persona, y los programados con su chip) y «Ganadores» («Volver a subir» en Publicar como Reel normal).
// Solo pinta: los datos y las acciones llegan de la página (GET /api/trials, POST /api/trials/al-feed). No publica nada:
// subir sigue pasando por Publicar y su confirmación.
import Link from "next/link";
import { ArrowUpRight, CalendarClock, CircleHelp, FlaskConical, Repeat, Trophy, Upload } from "lucide-react";
import { useIdioma } from "./Idioma";
import { PubVideo } from "./PubVideo";
import { Vacio } from "./Estados";
import { formatoMetrica, formatoRetencion } from "@/lib/publicar-ui";
import type { FilaTrial, PorSubir } from "@/lib/trials";

export interface DatosTrials {
  activos: FilaTrial[];
  ganadores: FilaTrial[];
  pendientes: FilaTrial[];
  por_subir: PorSubir[];
  puede_pasar_feed: boolean;
  umbral_pegando: number;
}

export type PestanaTrials = "por_subir" | "subidos" | "ganadores";

/** «hace 5 h» o «hace 2 d» desde la fecha de publicación. */
export function haceCuanto(iso: string | null, ahora: number = Date.now()): { clave: "v2.f4b.hace_h" | "v2.f4b.hace_d"; n: number } | null {
  if (!iso) return null;
  const h = Math.max(0, Math.floor((ahora - Date.parse(iso)) / 3_600_000));
  return h < 24 ? { clave: "v2.f4b.hace_h", n: h } : { clave: "v2.f4b.hace_d", n: Math.floor(h / 24) };
}

const poster = (version_id: string | null) => (version_id ? `/api/versiones/${encodeURIComponent(version_id)}/poster` : null);

export function TrLista({
  datos,
  pestana,
  soloPegan,
  onPestana,
  onSoloPegan,
  onAlFeed,
  enviando = null,
  onReglas,
}: {
  datos: DatosTrials;
  pestana: PestanaTrials;
  soloPegan: boolean;
  onPestana: (p: PestanaTrials) => void;
  onSoloPegan: (v: boolean) => void;
  onAlFeed: (f: FilaTrial) => void;
  /** §6.5: la publicación cuyo «Al feed» está en marcha (su botón se desactiva). */
  enviando?: string | null;
  /** Abre «Cómo funciona» (una ventana, como la maqueta). */
  onReglas: () => void;
}) {
  const { t, idioma } = useIdioma();
  const pegan = (l: FilaTrial[]) => (soloPegan ? l.filter((f) => f.pegando) : l);
  const subidos = [...pegan(datos.pendientes), ...pegan(datos.activos)];
  const ganadores = pegan(datos.ganadores);
  const cuantos: Record<PestanaTrials, number> = { por_subir: datos.por_subir.length, subidos: datos.pendientes.length + datos.activos.length, ganadores: datos.ganadores.length };
  const pendiente = new Set(datos.pendientes.map((f) => f.publicacion_id));
  const fechaCorta = (iso: string) => new Date(iso).toLocaleString(idioma === "en" ? "en-GB" : "es-ES", { day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit" });
  const vacioPegan = t("v2.f4b.vacio_pegan", { n: formatoMetrica(datos.umbral_pegando, idioma) ?? "" });

  /** El pie de una tarjeta publicada: título, cuenta y cuándo, y sus métricas en una línea (si las hay). */
  function pie(f: FilaTrial) {
    const hace = haceCuanto(f.publicada_en);
    const ret = formatoRetencion(f.retencion, idioma);
    const metricas = [
      ret && `${t("v2.f4b.col_retencion")} ${ret}`,
      f.compartidos != null && `${formatoMetrica(f.compartidos, idioma)} ${t("v2.f4b.col_compartidos").toLowerCase()}`,
      f.comentarios != null && `${formatoMetrica(f.comentarios, idioma)} ${t("v2.f4b.col_comentarios").toLowerCase()}`,
    ].filter(Boolean);
    return (
      <>
        <b>{f.titulo}</b>
        <span>{`@${f.usuario}${hace && !pendiente.has(f.publicacion_id) ? ` · ${t(hace.clave, { n: hace.n })}` : ""}`}</span>
        {metricas.length > 0 && <span className="sub">{metricas.join(" · ")}</span>}
      </>
    );
  }

  const vistas = (f: FilaTrial) => formatoMetrica(f.vistas, idioma) ?? undefined;

  return (
    <>
      <div className="fila flex-wrap">
        <div className="pestanas" role="group" aria-label={t("tri3.pestanas")}>
          {([["por_subir", Upload], ["subidos", FlaskConical], ["ganadores", Trophy]] as const).map(([p, Icono]) => (
            <button key={p} type="button" aria-pressed={p === pestana} className={`whitespace-nowrap ${p === pestana ? "on" : ""}`} onClick={() => onPestana(p)}>
              {/* En 375 px las tres pestañas con icono no caben y el número bajaba de línea: sin icono por debajo de 420 px. */}
              <Icono className="i14 max-[419px]:hidden" aria-hidden="true" />
              {`${t(`tri3.${p}`)} · ${cuantos[p]}`}
            </button>
          ))}
        </div>
        <span className="sp" />
        {pestana !== "por_subir" && (
          <label className="interruptor">
            <input type="checkbox" checked={soloPegan} onChange={(e) => onSoloPegan(e.target.checked)} />
            <i />
            {t("v2.f4b.solo_pegan")}
          </label>
        )}
        <button type="button" className="btn btn-borde btn-peq" aria-haspopup="dialog" onClick={onReglas}>
          <CircleHelp className="i14" aria-hidden="true" />
          {t("tri3.como_funciona")}
        </button>
      </div>

      <div className="vidrio tarjeta">
        {pestana === "por_subir" &&
          (datos.por_subir.length === 0 ? (
            <Vacio texto={t("tri3.vacio_por_subir")} boton={t("tri3.ir_editar")} href="/versiones" />
          ) : (
            <ul className="pub3-galeria">
              {datos.por_subir.map((v) => (
                <li key={v.version_id}>
                  <PubVideo id={v.version_id} poster={poster(v.version_id)} frase={v.titulo} pie={<b>{v.titulo}</b>} />
                  <Link className="btn btn-primario btn-peq w-full" href={`/publicar?version=${encodeURIComponent(v.version_id)}&tipo=trial`} aria-label={t("tri3.subir_trial_aria", { titulo: v.titulo })}>
                    <Upload className="i14" aria-hidden="true" />
                    {t("tri3.subir_trial")}
                  </Link>
                </li>
              ))}
            </ul>
          ))}

        {pestana === "subidos" &&
          (subidos.length === 0 ? (
            soloPegan && cuantos.subidos ? <p className="sub">{vacioPegan}</p> : <Vacio texto={t("tri3.vacio_subidos")} boton={t("tri3.ir_publicar")} href="/publicar" />
          ) : (
            <ul className="pub3-galeria">
              {subidos.map((f) => {
                const prog = pendiente.has(f.publicacion_id);
                return (
                  <li key={f.publicacion_id}>
                    <PubVideo
                      id={f.publicacion_id}
                      poster={poster(f.version_id)}
                      frase={f.titulo}
                      insignia={vistas(f)}
                      esquina={prog ? <span className="chip prog">{f.publicada_en ? <><CalendarClock className="i14" aria-label={t("tri3.programado")} />{fechaCorta(f.publicada_en)}</> : t("tri3.pendiente")}</span> : f.pegando ? <span className="chip ok">{t("tri3.pegando")}</span> : undefined}
                      pie={pie(f)}
                    />
                    {!prog && datos.puede_pasar_feed && (
                      <button type="button" className="btn btn-borde btn-peq w-full" disabled={enviando === f.publicacion_id} aria-label={t("v2.f4b.al_feed_aria", { titulo: f.titulo })} onClick={() => onAlFeed(f)}>
                        <ArrowUpRight className="i14" aria-hidden="true" />
                        {t("v2.f4b.al_feed")}
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          ))}

        {pestana === "ganadores" &&
          (ganadores.length === 0 ? (
            soloPegan && cuantos.ganadores ? <p className="sub">{vacioPegan}</p> : <Vacio texto={t("v2.f4b.vacio_ganadores")} boton={t("tri3.ver_subidos")} onClick={() => onPestana("subidos")} />
          ) : (
            <ul className="pub3-galeria">
              {ganadores.map((f) => (
                <li key={f.publicacion_id}>
                  <PubVideo id={f.publicacion_id} poster={poster(f.version_id)} frase={f.titulo} insignia={vistas(f)} esquina={<span className="chip ok"><Trophy className="i14" aria-hidden="true" />{t("tri3.top")}</span>} pie={pie(f)} />
                  {f.version_id && (
                    <Link className="btn btn-primario btn-peq w-full" href={`/publicar?version=${encodeURIComponent(f.version_id)}&tipo=normal`} aria-label={t("tri3.volver_subir_aria", { titulo: f.titulo })}>
                      <Repeat className="i14" aria-hidden="true" />
                      {t("tri3.volver_subir")}
                    </Link>
                  )}
                </li>
              ))}
            </ul>
          ))}

        {pestana === "subidos" && <p className="sub mt-3">{t("v2.f4b.pie")}</p>}
      </div>
    </>
  );
}
