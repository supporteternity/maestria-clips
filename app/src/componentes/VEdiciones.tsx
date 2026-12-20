"use client";
// Mejoras 19-dic (decisiones 3 y 4 del dueño): las ediciones de un clip, cada una con su estilo, para elegir la favorita
// («Elegir esta» crea sus 5 versiones) o guardarla como estilo nuevo (POST /api/ediciones/:id/guardar-estilo).
import { useState } from "react";
import Link from "next/link";
import { Check, Palette, Save } from "lucide-react";
import { llamar } from "@/lib/llamar";
import type { EdicionVista } from "@/lib/galeria-vista";
import { useIdioma } from "./Idioma";

function GuardarEstilo({ e }: { e: EdicionVista }) {
  const { t } = useIdioma();
  const [abierto, setAbierto] = useState(false);
  const porDefecto = t("v2.copia_de_edicion", { estilo: e.estilo?.nombre ?? t("v2.historial_sin_pedido") });
  const [nombre, setNombre] = useState(porDefecto);
  const [enviando, setEnviando] = useState(false);
  const [aviso, setAviso] = useState<{ ok: boolean; texto: string } | null>(null);

  async function guardar(ev: React.FormEvent) {
    ev.preventDefault();
    setEnviando(true);
    setAviso(null);
    const r = await llamar<{ estilo: { nombre: string } }>(`/api/ediciones/${encodeURIComponent(e.id)}/guardar-estilo`, { metodo: "POST", cuerpo: { nombre: nombre.trim() || porDefecto } });
    setEnviando(false);
    if (r.error) return setAviso({ ok: false, texto: r.error.codigo === "error_red" ? t("app.error_red") : r.error.mensaje });
    setAbierto(false);
    setAviso({ ok: true, texto: t("v2.guardar_estilo_ok", { nombre: r.datos.estilo.nombre }) });
  }

  return (
    <>
      {!abierto && (
        <button type="button" className="btn btn-borde btn-peq" onClick={() => { setAviso(null); setAbierto(true); }}>
          <Save className="i14" aria-hidden="true" />
          {t("v2.guardar_estilo")}
        </button>
      )}
      {abierto && (
        <form onSubmit={guardar} className="flex w-full flex-col gap-2">
          <label className="et !mt-0" htmlFor={`gest-${e.id}`}>{t("v2.guardar_estilo_nombre")}</label>
          <input id={`gest-${e.id}`} value={nombre} onChange={(x) => setNombre(x.target.value)} maxLength={60} autoComplete="off" disabled={enviando} />
          <div className="flex flex-wrap gap-2">
            <button className="btn btn-primario btn-peq" disabled={enviando}>{t("v2.guardar_estilo_si")}</button>
            <button type="button" className="btn btn-borde btn-peq" disabled={enviando} onClick={() => setAbierto(false)}>{t("b.vid.cancelar")}</button>
          </div>
        </form>
      )}
      {aviso && (
        <p role={aviso.ok ? "status" : "alert"} className={`aviso-caja w-full ${aviso.ok ? "info" : ""}`}>
          {aviso.texto} {aviso.ok && <Link className="font-semibold underline underline-offset-2" href="/estilos">{t("e.edi_ir_estilos")}</Link>}
        </p>
      )}
    </>
  );
}

/** Las ediciones hechas (o en marcha) del clip. `alElegir` recibe el clip editado de la elegida. */
export function VEdiciones({ ediciones, bloqueado, alElegir }: { ediciones: EdicionVista[]; bloqueado: boolean; alElegir: (clip_id: string) => void }) {
  const { t } = useIdioma();
  if (!ediciones.length) return null;
  return (
    <section className="vidrio tarjeta" aria-labelledby="v2-elegir-edicion">
      <h2 id="v2-elegir-edicion" className="titulo-seccion">{t("v2.ediciones_elegir")}</h2>
      <p className="sub mb-3 mt-1">{t("v2.ediciones_elegir_sub")}</p>
      <ul className="grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(180px,1fr))]">
        {ediciones.map((e) => {
          const hecha = e.estado === "hecha" && e.clip_id;
          const id = e.clip_id ? encodeURIComponent(e.clip_id) : "";
          return (
            <li key={e.id} className="flex flex-col gap-2 rounded-2xl border border-[var(--borde)] bg-[var(--solido)] p-2.5">
              {hecha ? (
                <video src={`/api/clips/${id}/video`} poster={`/api/clips/${id}/poster`} controls playsInline preload="metadata" className="aspect-[9/16] w-full rounded-xl bg-black object-cover" aria-label={t("v2.historial_n", { n: e.numero })} />
              ) : (
                <div className="esqueleto aspect-[9/16] w-full !rounded-xl" aria-hidden="true" />
              )}
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="chip gris">{t("v2.historial_n", { n: e.numero })}</span>
                {e.estilo && (
                  <span className="chip min-w-0 [overflow-wrap:anywhere]">
                    <Palette aria-hidden="true" className="!h-3.5 !w-3.5" />
                    {e.estilo.nombre}
                  </span>
                )}
              </div>
              {hecha ? (
                <div className="flex flex-wrap gap-2">
                  <button type="button" className="btn btn-primario btn-peq" disabled={bloqueado} onClick={() => alElegir(e.clip_id!)}>
                    <Check className="i14" aria-hidden="true" />
                    {t("v2.elegir_esta")}
                  </button>
                  <GuardarEstilo e={e} />
                </div>
              ) : (
                <p className="sub">{e.estado === "fallida" ? t("v2.historial_fallida") : t("v2.historial_en_curso")}</p>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
