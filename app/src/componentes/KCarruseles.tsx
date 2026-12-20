"use client";
// Pantalla «Carruseles» (C5; diseño 2026-12-14 carruseles §5, maqueta-v2 V.carruseles): a la izquierda «Nuevo carrusel» y el
// kit de marca del carrusel; a la derecha la lista (GET /api/carruseles) con la miniatura del slide 1, título, fase y fecha.
import Link from "next/link";
import { FilePlus2, GalleryHorizontal, ImageOff } from "lucide-react";
import type { CarruselPublico } from "@/contratos/tipos";
import { claseFase, claveFase, miniatura } from "@/lib/carruseles-ui";
import type { IdiomaInterfaz } from "@/i18n/textos";
import { AvisoFallo } from "./Estados";
import { KMarcaCarrusel } from "./KMarcaCarrusel";
import { ANCLA_NUEVO_CARRUSEL, KNuevoCarrusel, rutaCarrusel } from "./KNuevoCarrusel";
import { Pantalla } from "./Pantalla";
import { useCarga } from "./useCarga";
import { useIdioma } from "./Idioma";

export function fechaCorta(iso: string, idioma: IdiomaInterfaz): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString(idioma === "en" ? "en-GB" : "es-ES", { dateStyle: "medium" });
}

export function KCarruseles() {
  const { t } = useIdioma();
  const { carga, recargar } = useCarga<{ carruseles: CarruselPublico[] }>("/api/carruseles");
  return (
    <Pantalla titulo="car.titulo">
      <p className="sub">{t("car.sub")}</p>
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(300px,380px)_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col gap-4">
          <KNuevoCarrusel />
          <KMarcaCarrusel />
        </div>
        <section className="flex min-w-0 flex-col gap-3.5" aria-labelledby="car-lista">
          <h2 id="car-lista" className="text-lg font-semibold">{t("car.lista")}</h2>
          {carga.cargando ? (
            <div role="status" className="grid grid-cols-[repeat(auto-fill,minmax(190px,1fr))] gap-4">
              <span className="sr-only">{t("app.cargando")}</span>
              <div aria-hidden="true" className="esqueleto h-72" />
              <div aria-hidden="true" className="esqueleto h-72" />
              <div aria-hidden="true" className="esqueleto h-72" />
            </div>
          ) : carga.fallo ? (
            <AvisoFallo tipo={carga.fallo} reintentar={recargar} />
          ) : (
            <ListaCarruseles carruseles={carga.datos.carruseles} />
          )}
        </section>
      </div>
    </Pantalla>
  );
}

export function ListaCarruseles({ carruseles }: { carruseles: CarruselPublico[] }) {
  const { t, idioma } = useIdioma();
  if (carruseles.length === 0)
    return (
      <div className="vidrio tarjeta vacio flex flex-col items-center gap-2">
        <GalleryHorizontal aria-hidden="true" />
        <p>{t("car.vacio")}</p>
        {/* El flujo está en la columna de la izquierda (arriba en móvil): el botón lleva a él. */}
        <a href={`#${ANCLA_NUEVO_CARRUSEL}`} className="btn btn-primario" data-car-vacio-nuevo>
          <FilePlus2 aria-hidden="true" />
          {t("car.nuevo")}
        </a>
      </div>
    );
  return (
    <ul className="grid grid-cols-[repeat(auto-fill,minmax(190px,1fr))] gap-4" data-car-lista>
      {carruseles.map((c) => {
        const img = miniatura(c);
        const titulo = c.titulo.trim() || t("car.sin_titulo");
        return (
          <li key={c.id}>
            <Link href={rutaCarrusel(c.id)} className="vidrio tarjeta flex h-full flex-col gap-2 !p-3 transition-transform hover:-translate-y-0.5 motion-reduce:transition-none" data-car-item={c.id}>
              <span className="relative block aspect-[4/5] overflow-hidden rounded-[12px] border border-[var(--borde)] bg-[var(--panel-2)]">
                {img ? (
                  <img src={img} alt="" loading="lazy" className="h-full w-full object-cover" />
                ) : (
                  <span className="flex h-full flex-col items-center justify-center gap-1.5 text-[12px] text-[var(--texto-3)]">
                    <ImageOff aria-hidden="true" />
                    {t("car.sin_miniatura")}
                  </span>
                )}
              </span>
              <b className="[overflow-wrap:anywhere]">{titulo}</b>
              <span className="fila !gap-1.5">
                <span className={`chip ${claseFase(c.fase)}`}>{t(claveFase(c.fase))}</span>
                <span className="chip gris tabular-nums">{t("car.slides_n", { n: c.slides })}</span>
              </span>
              <span className="sub">{t("car.creado", { fecha: fechaCorta(c.creado_en, idioma) })}</span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
