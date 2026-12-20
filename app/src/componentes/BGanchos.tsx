"use client";
// «Ganchos: tú vs ellos» en Competencia (diseño 2026-12-14-etiquetas-gancho), debajo de «Tú vs Ellos»: qué tipo de gancho
// usan ellos y cuál tú, con la parte de los vídeos etiquetados de cada lado y sus vistas medias. Claude pone las etiquetas
// (una llamada por vídeo con la sesión del usuario) solo al pulsar «Etiquetar ganchos» y confirmar.
import { useState, type ReactNode } from "react";
import { Tags } from "lucide-react";
import { useIdioma } from "./Idioma";
import { enfocarAlMontar } from "./useVentanaModal";
import { useCarga } from "./useCarga";
import { SeguirTrabajo } from "./SeguirTrabajo";
import { Vacio } from "./Estados";
import { llamar } from "@/lib/llamar";
import { errorDeResultado } from "@/lib/pantallas-b";
import { resumenGanchos, type LadoGancho } from "@/lib/ganchos-calculos";
import { numero, porcentaje } from "@/lib/formato-graficos";
import type { ClaveTexto } from "@/i18n/textos";

export interface DatosGanchos {
  tipos: string[];
  ellos: { id: string; cuenta_competencia_id: string; vistas: number | null; gancho_tipo: string | null }[];
  tuyos: { id: string; version_id: string; vistas: number | null; publicada_en: string; gancho_tipo: string | null }[];
  pendientes: { ellos: number; tuyos: number; total: number };
  tope: number;
}

interface PropsVista {
  datos: DatosGanchos;
  confirmando: boolean;
  enviando: boolean;
  alPedir: () => void;
  alConfirmar: () => void;
  alCancelar: () => void;
  /** El seguimiento del trabajo en marcha: sustituye al botón. */
  trabajo?: ReactNode;
  mensaje?: { tipo: "ok" | "mal"; texto: string } | null;
}

export function GanchosVista({ datos, confirmando, enviando, alPedir, alConfirmar, alCancelar, trabajo, mensaje }: PropsVista) {
  const { t, idioma } = useIdioma();
  const { filas } = resumenGanchos(datos.ellos, datos.tuyos);
  const pendientes = datos.pendientes.total;
  const llamadas = Math.min(pendientes, datos.tope);
  const nada = datos.ellos.length === 0 && datos.tuyos.length === 0;

  const detalle = (l: LadoGancho) =>
    `${t(l.n === 1 ? "gch.videos_uno" : "gch.videos", { n: numero(l.n, idioma) })} · ${l.media === null ? "—" : t("gch.media", { v: numero(l.media, idioma) })}`;
  const barra = (quien: string, l: LadoGancho, color: string) => (
    <div className="flex items-center gap-2">
      <span className="w-12 shrink-0 text-[11px] font-semibold text-[var(--texto-3)]">{quien}</span>
      <div className="h-5 flex-1 overflow-hidden rounded-md bg-[var(--panel-2)]">
        {l.n > 0 && <div className="h-full rounded-md" style={{ width: `${Math.max(l.cuota * 100, 3)}%`, background: color }} />}
      </div>
      <span className="w-12 shrink-0 text-right text-[13px] font-semibold tabular-nums">{l.n > 0 ? porcentaje(l.cuota, idioma, 0) : "—"}</span>
    </div>
  );

  return (
    <section className="vidrio tarjeta flex flex-col gap-4" aria-labelledby="ganchos-tve">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 basis-64">
          <h2 id="ganchos-tve" className="flex items-center gap-2 text-base font-bold"><Tags aria-hidden="true" />{t("gch.titulo")}</h2>
          <p className="sub">{t("gch.sub")}</p>
        </div>
        {!trabajo && pendientes > 0 && !confirmando && (
          <div className="flex flex-col items-end gap-1">
            <button type="button" className="btn btn-primario btn-peq" onClick={alPedir}><Tags className="i14" />{t("gch.etiquetar")}</button>
            <span className="sub text-right">{t("gch.pendientes", { n: pendientes, l: llamadas })}</span>
          </div>
        )}
      </div>

      {confirmando && !trabajo && (
        <div role="dialog" aria-label={t("gch.etiquetar")} className="aviso-caja info flex flex-col gap-2">
          <p ref={enfocarAlMontar} tabIndex={-1} className="font-normal outline-none">{t("gch.confirmar_texto", { n: llamadas })}</p>
          {pendientes > datos.tope && <p className="font-normal">{t("gch.tope", { total: pendientes, n: llamadas })}</p>}
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn btn-primario" disabled={enviando} onClick={alConfirmar}>
              <Tags />{enviando ? t("gch.enviando") : t("gch.seguir", { n: llamadas })}
            </button>
            <button type="button" className="btn btn-borde" disabled={enviando} onClick={alCancelar}>{t("b.comp.cancelar")}</button>
          </div>
        </div>
      )}
      {trabajo}
      {mensaje && <p role={mensaje.tipo === "mal" ? "alert" : "status"} className={mensaje.tipo === "mal" ? "aviso-caja" : "aviso-caja info"}>{mensaje.texto}</p>}

      {nada ? (
        <Vacio className="!py-6" texto={t("gch.nada")} boton={t("vacio.ir_competencia")} href="/competencia" />
      ) : filas.length === 0 ? (
        <p className="vacio !py-6">{t("gch.vacio")}</p>
      ) : (
        <ul className="rejilla g2">
          {filas.map((f) => (
            <li key={f.tipo} className="flex flex-col gap-1.5">
              <span className="text-[12px] font-semibold uppercase tracking-wide text-[var(--texto-2)]">{t(`gch.tipo.${f.tipo}` as ClaveTexto)}</span>
              {barra(t("tve.tu"), f.tu, "var(--primario)")}
              {barra(t("tve.ellos"), f.ellos, "var(--morado)")}
              <p className="sub text-[12px]">
                {t("tve.tu")}: {detalle(f.tu)} · {t("tve.ellos")}: {detalle(f.ellos)}
              </p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Carga GET /api/ganchos; al confirmar, POST /api/ganchos/etiquetar y sigue el trabajo. `alCambiar`: recarga la tabla de vídeos. */
export function Ganchos({ alCambiar }: { alCambiar?: () => void }) {
  const { t, idioma } = useIdioma();
  const datos = useCarga<DatosGanchos>("/api/ganchos");
  const [confirmando, setConfirmando] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [trabajo, setTrabajo] = useState<string | null>(null);
  const [mensaje, setMensaje] = useState<{ tipo: "ok" | "mal"; texto: string } | null>(null);
  if (datos.carga.cargando || datos.carga.fallo) return null;

  async function confirmar() {
    setEnviando(true);
    setMensaje(null);
    const r = await llamar<{ trabajo_id: string }>("/api/ganchos/etiquetar", { metodo: "POST", cuerpo: {} });
    setEnviando(false);
    setConfirmando(false);
    if (r.error) return setMensaje({ tipo: "mal", texto: r.error.codigo === "error_red" ? t("app.error_red") : r.error.mensaje });
    setTrabajo(r.datos.trabajo_id);
  }

  return (
    <GanchosVista
      datos={datos.carga.datos}
      confirmando={confirmando}
      enviando={enviando}
      mensaje={mensaje}
      alPedir={() => { setMensaje(null); setConfirmando(true); }}
      alConfirmar={() => void confirmar()}
      alCancelar={() => setConfirmando(false)}
      trabajo={
        trabajo ? (
          <SeguirTrabajo
            id={trabajo}
            alTerminar={(fin) => {
              setTrabajo(null);
              const n = (fin.resultado as { datos?: { etiquetados?: number } } | null)?.datos?.etiquetados;
              setMensaje(fin.estado === "hecho" ? { tipo: "ok", texto: t("gch.hecho", { n: n ?? 0 }) } : { tipo: "mal", texto: errorDeResultado(fin.resultado, idioma) ?? t("trabajo.fallido") });
              datos.recargar();
              alCambiar?.();
            }}
          />
        ) : undefined
      }
    />
  );
}
