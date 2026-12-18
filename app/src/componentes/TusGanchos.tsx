"use client";
// «Tus ganchos» (decisión 3.6; diseño 2026-12-16-ganchos-que-aprenden §6): lo que verá Claude según GET
// /api/ganchos/aprenden, cuántos ganchos hay medidos a 24 h, los mejores (hasta 6), los peores (hasta 4) y la media de
// vistas por origen.
// Un solo bloque para Ajustes (debajo del interruptor) y para la tarjeta de Métricas. Solo lee: 0 llamadas a Claude.
import Link from "next/link";
import { Sparkles } from "lucide-react";
import type { ClaveTexto } from "@/i18n/textos";
import { AvisoFallo } from "./Estados";
import { Esqueleto } from "./Logs";
import { useCargaConPermiso } from "./useCarga";
import { useIdioma } from "./Idioma";

const ET = "text-[12px] font-semibold text-[var(--texto-2)]";

export interface Medido {
  gancho: string;
  vistas_24h: number;
  tipo: string | null;
}
/** La respuesta de GET /api/ganchos/aprenden. */
export interface DatosGanchos {
  ganchos_ia: boolean;
  claude_tope_dia: number;
  gancho_aspecto: "maestria" | "classic";
  llamadas_hoy: number;
  quedan_hoy: number;
  medidos: number;
  minimo: number;
  mejores: Medido[];
  peores: Medido[];
  por_origen: { origen: string; medidos: number; media_vistas_24h: number }[];
}

/** U6-4: las cifras reales de mejores y peores (con 5 medidos son 5 y 0, no «6 y 4»). */
export function textoMedidos(t: (c: ClaveTexto, v?: Record<string, string | number>) => string, d: Pick<DatosGanchos, "medidos" | "mejores" | "peores">): string {
  const vars = { n: d.medidos, mejores: d.mejores.length, peores: d.peores.length };
  return t(d.peores.length ? "v2.gan.medidos" : "v2.gan.medidos_sin_peores", vars);
}

/** Los medidos, los mejores, los peores y la media por origen. */
export function TusGanchos({ datos }: { datos: DatosGanchos }) {
  const { t, idioma } = useIdioma();
  const miles = (n: number) => n.toLocaleString(idioma === "en" ? "en-US" : "es-ES");
  const lista = (titulo: ClaveTexto, filas: Medido[]) =>
    filas.length > 0 && (
      <div className="min-w-0">
        <h3 className={ET}>{t(titulo)}</h3>
        <ul className="mt-1 flex flex-col gap-1 text-sm">
          {filas.map((m) => (
            <li key={m.gancho} className="flex gap-2">
              <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{m.gancho}</span>
              <span className="sub shrink-0">{t("v2.gan.vistas", { n: miles(m.vistas_24h) })}</span>
            </li>
          ))}
        </ul>
      </div>
    );

  return (
    <div className="flex flex-col gap-3" data-tus-ganchos="">
      <p className="text-sm">
        {/* Apagados, Claude no escribe ni aprende: solo los medidos, sin hablar de Claude. */}
        {datos.ganchos_ia
          ? datos.mejores.length ? textoMedidos(t, datos) : t("v2.gan.sin_medidos", { minimo: datos.minimo })
          : datos.mejores.length ? t("v2.gan.medidos_apagado", { n: datos.medidos }) : t("v2.gan.sin_medidos_apagado")}
      </p>
      <div className="rejilla g2 !gap-3">
        {lista("v2.gan.mejores", datos.mejores)}
        {lista("v2.gan.peores", datos.peores)}
      </div>
      {datos.por_origen.length > 0 && (
        <div>
          <h3 className={ET}>{t("v2.gan.por_origen")}</h3>
          <ul className="mt-1 flex flex-col gap-1 text-sm">
            {datos.por_origen.map((o) => (
              <li key={o.origen} className="flex gap-2">
                <span className="chip">{t(`v2.gan.origen_${o.origen}` as ClaveTexto)}</span>
                <span className="sub">{t("v2.gan.media", { media: miles(o.media_vistas_24h), n: o.medidos })}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

/**
 * Métricas → tarjeta «Tus ganchos». Con los ganchos apagados lo dice en una línea y enlaza a Ajustes (donde está el
 * interruptor). Sigue a la ruta: si no deja verlo (403), la tarjeta no sale.
 */
export function TarjetaTusGanchos() {
  const { t } = useIdioma();
  const { carga, recargar } = useCargaConPermiso<DatosGanchos>("/api/ganchos/aprenden");
  if (carga.cargando === false && carga.fallo === "sin_permiso") return null;
  return (
    <div className="vidrio tarjeta" role="region" aria-labelledby="titulo-tus-ganchos">
      <h2 id="titulo-tus-ganchos" className="flex items-center gap-2 text-base font-bold"><Sparkles />{t("v2.gan.tus_titulo")}</h2>
      <p className="sub mt-1">{t("v2.gan.tus_sub")}</p>
      <div className="mt-3">
        {carga.cargando ? (
          <Esqueleto filas={2} />
        ) : carga.fallo && carga.fallo !== "sin_permiso" ? (
          <AvisoFallo tipo={carga.fallo} reintentar={recargar} />
        ) : carga.datos && (
          <>
            {!carga.datos.ganchos_ia && (
              <div className="fila mb-3 text-sm">
                <span className="min-w-0 flex-1">{t("v2.gan.apagado")}</span>
                <Link className="btn btn-borde btn-peq" href="/ajustes">{t("v2.gan.ir_ajustes")}</Link>
              </div>
            )}
            <TusGanchos datos={carga.datos} />
          </>
        )}
      </div>
    </div>
  );
}
