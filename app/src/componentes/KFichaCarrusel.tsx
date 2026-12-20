"use client";
// Ficha del carrusel por casillas (C5; como Carrusel.tsx de Carrusel Creator Pro): cabecera (cta, fondo…) y, por slide,
// titular, color, texto secundario, personaje… con los avisos de la comprobación. «Guardar» manda PUT
// /api/carruseles/:id/ficha { ficha } y recibe el carrusel con los `avisos_ficha` nuevos. Al lado de cada slide, el original
// de Instagram si lo hay.
import { useEffect, useRef, useState } from "react";
import { CircleCheck, Lock, Minus, Plus, Save, TriangleAlert } from "lucide-react";
import type { CarruselPublico, FichaCarrusel } from "@/contratos/tipos";
import { llamar } from "@/lib/llamar";
import {
  MAX_LAMINAS,
  anadirSlide,
  cambiarCabecera,
  cambiarSlide,
  camposCabecera,
  casillasVisibles,
  CASILLAS_SLIDE,
  etiquetaCasilla,
  mensajeErrorCarrusel,
  quitarSlide,
} from "@/lib/carruseles-ui";
import { useIdioma } from "./Idioma";

export function KFichaCarrusel({
  carrusel,
  editable,
  alGuardar,
  alSucia,
  alAmpliar,
}: {
  carrusel: CarruselPublico;
  editable: boolean;
  alGuardar: (c: CarruselPublico) => void;
  alSucia: (sucia: boolean) => void;
  alAmpliar: (src: string, titulo: string) => void;
}) {
  const { t, idioma } = useIdioma();
  const [ficha, setFicha] = useState<FichaCarrusel>(carrusel.ficha);
  const [sucia, setSucia] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [aviso, setAviso] = useState<{ ok: boolean; texto: string } | null>(null);
  const suciaRef = useRef(false);

  // Si el carrusel se vuelve a leer (al terminar un trabajo), la ficha se pone al día salvo que haya cambios sin guardar.
  useEffect(() => {
    if (!suciaRef.current) setFicha(carrusel.ficha);
  }, [carrusel.ficha]);

  function cambiar(f: FichaCarrusel) {
    setFicha(f);
    setAviso(null);
    if (!suciaRef.current) {
      suciaRef.current = true;
      setSucia(true);
      alSucia(true);
    }
  }

  async function guardar(ev: React.FormEvent) {
    ev.preventDefault();
    setAviso(null);
    setGuardando(true);
    const r = await llamar<{ carrusel: CarruselPublico }>(`/api/carruseles/${encodeURIComponent(carrusel.id)}/ficha`, { metodo: "PUT", cuerpo: { ficha } });
    setGuardando(false);
    if (r.error) return setAviso({ ok: false, texto: mensajeErrorCarrusel(r.error, idioma) });
    suciaRef.current = false;
    setSucia(false);
    alSucia(false);
    setFicha(r.datos.carrusel.ficha);
    setAviso({ ok: true, texto: t("car.guardada") });
    alGuardar(r.datos.carrusel);
  }

  const fondo = ficha.cabecera.fondo ?? carrusel.fondo;
  const original = (n: number) => carrusel.originales.find((o) => o.n === n);

  const casilla = (i: number, k: string, s: Record<string, string>) => {
    const def = CASILLAS_SLIDE.find((c) => c.k === k);
    const id = `car-s${i}-${k}`;
    const valor = s[k] ?? "";
    return (
      <div key={k} className="min-w-0">
        <label className="et !mt-2.5" htmlFor={id}>{etiquetaCasilla(k, idioma)}</label>
        {k === "personaje" ? (
          <select id={id} value={valor.trim().toLowerCase() === "no" ? "no" : "si"} onChange={(e) => cambiar(cambiarSlide(ficha, i, k, e.target.value))}>
            <option value="si">{t("car.si")}</option>
            <option value="no">{t("car.no")}</option>
          </select>
        ) : def?.larga ? (
          <textarea id={id} rows={2} value={valor} onChange={(e) => cambiar(cambiarSlide(ficha, i, k, e.target.value))} aria-describedby={def?.ayuda ? `${id}-ayuda` : undefined} />
        ) : (
          <input id={id} value={valor} onChange={(e) => cambiar(cambiarSlide(ficha, i, k, e.target.value))} aria-describedby={def?.ayuda ? `${id}-ayuda` : undefined} />
        )}
        {def?.ayuda && <p id={`${id}-ayuda`} className="sub mt-1 text-[12px]">{t(def.ayuda)}</p>}
      </div>
    );
  };

  return (
    <section className="vidrio tarjeta flex min-w-0 flex-col gap-3" aria-labelledby="car-ficha-titulo" data-car-ficha>
      <div className="fila">
        <h2 id="car-ficha-titulo" className="text-lg font-semibold">{t("car.ficha")}</h2>
        <span className="sp" />
        {sucia && <span className="chip aviso">{t("car.sin_guardar")}</span>}
      </div>
      <p className="sub">{t("car.ficha_sub")}</p>
      <p className="sub">{t("car.reglas_laminas")}</p>

      {carrusel.avisos_ficha.length > 0 ? (
        <div role="status" className="aviso-caja flex flex-col gap-1" data-car-avisos>
          <p className="flex items-center gap-2 font-semibold"><TriangleAlert className="i14 flex-none" aria-hidden="true" />{t("car.avisos")}</p>
          <ul className="list-disc pl-5 font-normal">
            {carrusel.avisos_ficha.map((a) => (
              <li key={a} className="[overflow-wrap:anywhere]">{a}</li>
            ))}
          </ul>
        </div>
      ) : (
        <p className="aviso-ro"><CircleCheck className="i14" aria-hidden="true" />{t("car.sin_avisos")}</p>
      )}
      {!editable && <p className="aviso-ro"><Lock className="i14" aria-hidden="true" />{t("car.ficha_solo_lectura")}</p>}

      <form onSubmit={guardar} noValidate className="flex flex-col gap-3">
        <fieldset disabled={!editable || guardando} className="flex min-w-0 flex-col gap-3">
          <fieldset className="rounded-[14px] border border-[var(--borde)] p-3">
            <legend className="px-1 text-[13px] font-semibold">{t("car.cabecera")}</legend>
            <div className="grid gap-x-3 sm:grid-cols-2">
              {camposCabecera(ficha.cabecera).map((k) => (
                <div key={k} className="min-w-0">
                  <label className="et !mt-1.5" htmlFor={`car-cab-${k}`}>{etiquetaCasilla(k, idioma)}</label>
                  {k === "fondo" ? (
                    <select id="car-cab-fondo" value={fondo === "claro" ? "claro" : "oscuro"} onChange={(e) => cambiar(cambiarCabecera(ficha, "fondo", e.target.value))}>
                      <option value="oscuro">{t("car.fondo_oscuro")}</option>
                      <option value="claro">{t("car.fondo_claro")}</option>
                    </select>
                  ) : (
                    <input id={`car-cab-${k}`} value={ficha.cabecera[k] ?? ""} onChange={(e) => cambiar(cambiarCabecera(ficha, k, e.target.value))} />
                  )}
                </div>
              ))}
            </div>
          </fieldset>

          {ficha.slides.map((s, i) => {
            const o = original(i + 1);
            const { principales, mas } = casillasVisibles(s);
            return (
              <fieldset key={i} className="rounded-[14px] border border-[var(--borde)] p-3" data-car-slide-ficha={i + 1}>
                <legend className="px-1 text-[13px] font-semibold">{t("car.slide_n", { n: i + 1 })}</legend>
                <div className={`grid gap-3 ${o ? "sm:grid-cols-[minmax(0,1fr)_104px]" : ""}`}>
                  <div className="min-w-0">
                    {principales.map((k) => casilla(i, k, s))}
                    {mas.length > 0 && (
                      <details className="mt-2.5">
                        <summary className="cursor-pointer text-[12.5px] font-semibold text-[var(--texto-2)]">{t("car.mas_casillas", { n: mas.length })}</summary>
                        {mas.map((k) => casilla(i, k, s))}
                      </details>
                    )}
                  </div>
                  {o && (
                    <button
                      type="button"
                      className="self-start overflow-hidden rounded-[10px] border border-[var(--borde)] sm:order-none"
                      onClick={() => alAmpliar(o.url, t("car.original_n", { n: o.n }))}
                      aria-label={t("car.original_n", { n: o.n })}
                      title={t("car.original_n", { n: o.n })}
                    >
                      <img src={o.url} alt="" loading="lazy" className="aspect-[4/5] w-full object-cover" />
                    </button>
                  )}
                </div>
                {ficha.slides.length > 1 && (
                  <div className="fila mt-2">
                    <span className="sp" />
                    <button type="button" className="btn btn-borde btn-peq" onClick={() => cambiar(quitarSlide(ficha, i))}>
                      <Minus className="i14" aria-hidden="true" />
                      {t("car.quitar_slide", { n: i + 1 })}
                    </button>
                  </div>
                )}
              </fieldset>
            );
          })}
        </fieldset>

        {editable && (
          <div className="fila">
            <button type="button" className="btn btn-borde" disabled={guardando || ficha.slides.length >= MAX_LAMINAS} onClick={() => cambiar(anadirSlide(ficha))}>
              <Plus aria-hidden="true" />
              {t("car.anadir_slide")}
            </button>
            <span className="sp" />
            <button className="btn btn-primario" data-car-guardar disabled={guardando || !sucia}>
              <Save aria-hidden="true" />
              {guardando ? t("car.guardando") : t("car.guardar")}
            </button>
          </div>
        )}
        {aviso && <p role={aviso.ok ? "status" : "alert"} className={`aviso-caja [overflow-wrap:anywhere] ${aviso.ok ? "info" : ""}`}>{aviso.texto}</p>}
      </form>
    </section>
  );
}
