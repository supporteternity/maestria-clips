"use client";
// Rejilla de slides del carrusel (C5): cada imagen con «Corregir» (texto del cambio, casilla «rediseñar» y vista previa de
// 1 imagen de Codex: POST …/slides/:n/corregir/vista-previa y …/corregir) y, en la fase `elegir`, la selección de las
// imágenes buenas en orden (POST …/elegir { orden }, no gasta). Como Visor.tsx y ElegirImagenes.tsx de la referencia.
import { useState } from "react";
import { Check, ImageOff, RotateCcw, Search, WandSparkles, X } from "lucide-react";
import type { CarruselPublico } from "@/contratos/tipos";
import { llamar } from "@/lib/llamar";
import { alternarEleccion, mensajeErrorCarrusel, urlConVersion, type Acciones } from "@/lib/carruseles-ui";
import { CajaGasto, useDosPasos, type ErrorCarrusel } from "./KConfirmarGasto";
import { useIdioma } from "./Idioma";

export interface PropsSlides {
  carrusel: CarruselPublico;
  acciones: Acciones;
  /** false: al kit de marca le falta algo y no se deja corregir (la API daría 409 marca_incompleta). */
  marcaLista: boolean;
  alTrabajo: (id: string) => void;
  alError: (e: ErrorCarrusel, texto: string) => void;
  alAmpliar: (src: string, titulo: string) => void;
}

export function KSlidesCarrusel({ carrusel, acciones, marcaLista, alTrabajo, alError, alAmpliar }: PropsSlides) {
  const { t } = useIdioma();
  const [corrigiendo, setCorrigiendo] = useState<number | null>(null);
  const imagenes = [...carrusel.imagenes].sort((a, b) => a.n - b.n);

  if (carrusel.fase === "elegir" && carrusel.para_elegir.length > 0)
    return <ElegirImagenes carrusel={carrusel} activo={acciones.elegir} alTrabajo={alTrabajo} alError={alError} alAmpliar={alAmpliar} />;

  if (imagenes.length === 0)
    return (
      <div className="vacio flex flex-col items-center gap-2 !p-6">
        <ImageOff aria-hidden="true" />
        <p>{t("car.slides_vacio")}</p>
      </div>
    );

  return (
    <div className="flex flex-col gap-3">
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(140px,1fr))] gap-3" data-car-slides>
        {imagenes.map((img) => {
          const src = urlConVersion(img.url, img.version);
          const elegido = corrigiendo === img.n;
          return (
            <li key={img.n} className={`flex flex-col gap-1.5 rounded-[14px] border p-1.5 ${elegido ? "border-[var(--primario)] shadow-[0_0_0_2px_var(--primario)]" : "border-[var(--borde)]"}`}>
              <button type="button" className="overflow-hidden rounded-[10px]" onClick={() => alAmpliar(src, t("car.slide_n", { n: img.n }))} aria-label={t("car.ampliar", { n: img.n })}>
                <img src={src} alt="" loading="lazy" className="aspect-[4/5] w-full object-cover" />
              </button>
              <span className="flex items-center gap-1.5 px-1 pb-0.5">
                <span className="text-[12.5px] font-semibold">{t("car.slide_n", { n: img.n })}</span>
                <span className="sp flex-1" />
                {acciones.corregir && (
                  <button
                    type="button"
                    className="btn btn-borde btn-peq !min-h-[28px] !px-2 !py-1"
                    data-car-corregir={img.n}
                    aria-pressed={elegido}
                    disabled={!marcaLista}
                    onClick={() => setCorrigiendo(elegido ? null : img.n)}
                  >
                    <WandSparkles className="i14" aria-hidden="true" />
                    {t("car.corregir")}
                  </button>
                )}
              </span>
            </li>
          );
        })}
      </ul>
      {corrigiendo !== null && acciones.corregir && (
        <Corregir
          key={corrigiendo}
          carrusel={carrusel}
          n={corrigiendo}
          alCerrar={() => setCorrigiendo(null)}
          alTrabajo={(id) => {
            setCorrigiendo(null);
            alTrabajo(id);
          }}
          alError={alError}
        />
      )}
    </div>
  );
}

export function Corregir({ carrusel, n, alCerrar, alTrabajo, alError }: { carrusel: Pick<CarruselPublico, "id" | "origen" | "originales">; n: number; alCerrar: () => void; alTrabajo: (id: string) => void; alError: PropsSlides["alError"] }) {
  const { t } = useIdioma();
  const carruselId = carrusel.id;
  // «Rediseñar» parte de la lámina original (el motor falla sin ella): sin original, solo se retoca.
  const conOriginal = carrusel.originales.some((o) => o.n === n);
  const [cambio, setCambio] = useState("");
  const [rediseno, setRediseno] = useState(false);
  const [fallo, setFallo] = useState<string | null>(null);
  const dos = useDosPasos<{ trabajo_id: string }>(
    `/api/carruseles/${encodeURIComponent(carruselId)}/slides/${n}/corregir`,
    (r) => alTrabajo(r.trabajo_id),
    (e, texto) => {
      // Lo que afecta a todo el carrusel (ocupado, marca…) lo trata el detalle; lo demás se dice aquí.
      if (e.codigo === "carrusel_ocupado" || e.codigo === "marca_incompleta") return alError(e, texto);
      setFallo(texto);
    },
  );
  const id = `car-corregir-${n}`;
  const largo = cambio.trim().length;
  return (
    <form
      className="flex flex-col rounded-[14px] border border-[var(--borde)] p-3"
      aria-labelledby={`${id}-titulo`}
      onSubmit={(e) => {
        e.preventDefault();
        setFallo(null);
        void dos.pedir({ cambio: cambio.trim(), rediseno: rediseno && conOriginal });
      }}
      data-car-corregir-panel={n}
    >
      <div className="fila">
        <h3 id={`${id}-titulo`} className="font-semibold">{t("car.corregir_titulo", { n })}</h3>
        <span className="sp" />
        <button type="button" className="btn btn-borde btn-peq" onClick={alCerrar} aria-label={t("car.cancelar")}>
          <X className="i14" aria-hidden="true" />
        </button>
      </div>
      <label className="et" htmlFor={id}>{t("car.cambio")}</label>
      <textarea id={id} rows={3} maxLength={500} value={cambio} onChange={(e) => setCambio(e.target.value)} disabled={!!dos.previa} aria-describedby={`${id}-ayuda`} />
      <p id={`${id}-ayuda`} className="sub mt-1 flex gap-2">
        <span className="flex-1">{t("car.cambio_ayuda")}</span>
        <span className="tabular-nums" aria-hidden="true">{largo}/500</span>
      </p>
      <label className="mt-2 flex items-start gap-2 text-[13.5px]">
        <input type="checkbox" className="mt-1" checked={rediseno && conOriginal} onChange={(e) => setRediseno(e.target.checked)} disabled={!!dos.previa || !conOriginal} aria-describedby={conOriginal ? undefined : `${id}-sin-original`} />
        <span>{t("car.rediseno")}</span>
      </label>
      {!conOriginal && <p id={`${id}-sin-original`} className="sub mt-1">{t(carrusel.origen === "guion" ? "car.rediseno_sin_guion" : "car.rediseno_sin_original")}</p>}
      {!dos.previa && (
        <div className="fila mt-3">
          <span className="sp" />
          <button className="btn btn-primario" data-car-corregir-coste disabled={dos.preparando || largo === 0 || largo > 500}>
            <Search aria-hidden="true" />
            {dos.preparando ? t("car.preparando") : t("car.ver_coste")}
          </button>
        </div>
      )}
      {dos.previa && (
        <div className="mt-3">
          <CajaGasto previa={dos.previa} enviando={dos.enviando} alConfirmar={() => void dos.confirmar()} alCancelar={dos.cancelar} />
        </div>
      )}
      {fallo && <p role="alert" className="aviso-caja mt-3 [overflow-wrap:anywhere]">{fallo}</p>}
    </form>
  );
}

function ElegirImagenes({
  carrusel,
  activo,
  alTrabajo,
  alError,
  alAmpliar,
}: {
  carrusel: CarruselPublico;
  activo: boolean;
  alTrabajo: (id: string) => void;
  alError: PropsSlides["alError"];
  alAmpliar: PropsSlides["alAmpliar"];
}) {
  const { t, idioma } = useIdioma();
  const [orden, setOrden] = useState<number[]>([]);
  const [enviando, setEnviando] = useState(false);
  const total = carrusel.slides;

  async function usar() {
    setEnviando(true);
    const r = await llamar<{ trabajo_id: string }>(`/api/carruseles/${encodeURIComponent(carrusel.id)}/elegir`, { metodo: "POST", cuerpo: { orden } });
    setEnviando(false);
    if (r.error) return alError(r.error as ErrorCarrusel, mensajeErrorCarrusel(r.error, idioma));
    setOrden([]);
    alTrabajo(r.datos.trabajo_id);
  }

  return (
    <div className="flex flex-col gap-3" data-car-elegir>
      <div>
        <h3 className="font-semibold">{t("car.elegir_titulo")}</h3>
        <p className="sub mt-1">{t("car.elegir_sub")}</p>
      </div>
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(130px,1fr))] gap-3">
        {carrusel.para_elegir.map((img) => {
          const pos = orden.indexOf(img.k);
          const nombre = pos >= 0 ? t("car.imagen_slide", { k: img.k, n: pos + 1 }) : t("car.imagen_n", { k: img.k });
          return (
            <li key={img.k} className="flex flex-col gap-1">
              <button
                type="button"
                className={`relative overflow-hidden rounded-[12px] border text-left transition-transform hover:-translate-y-0.5 motion-reduce:transition-none ${pos >= 0 ? "border-[var(--primario)] shadow-[0_0_0_2px_var(--primario)]" : "border-[var(--borde)]"}`}
                aria-pressed={pos >= 0}
                aria-label={nombre}
                disabled={!activo || enviando}
                onClick={() => setOrden((o) => alternarEleccion(o, img.k, total))}
                data-car-para-elegir={img.k}
              >
                <img src={img.url} alt="" loading="lazy" className="aspect-[4/5] w-full object-cover" />
                {pos >= 0 && <span className="chip absolute left-1.5 top-1.5 !bg-[var(--primario)] !text-white">{t("car.slide_n", { n: pos + 1 })}</span>}
              </button>
              <button type="button" className="self-start text-[12px] font-semibold text-[var(--texto-2)] underline-offset-2 hover:underline" onClick={() => alAmpliar(img.url, t("car.imagen_n", { k: img.k }))}>
                {t("car.imagen_n", { k: img.k })}
              </button>
            </li>
          );
        })}
      </ul>
      <div className="fila">
        <button type="button" className="btn btn-borde" disabled={orden.length === 0 || enviando} onClick={() => setOrden([])}>
          <RotateCcw aria-hidden="true" />
          {t("car.empezar_de_nuevo")}
        </button>
        <span className="sp" />
        {/* El kit pide exactamente una imagen por slide (sin CTA por plantilla, que la app no usa: diseño §1). */}
        <button type="button" className="btn btn-primario" data-car-usar disabled={!activo || enviando || orden.length !== total} onClick={() => void usar()}>
          <Check aria-hidden="true" />
          {enviando ? t("car.colocando") : t("car.usar", { n: orden.length, total })}
        </button>
      </div>
    </div>
  );
}
