"use client";
// F3b · pantalla Clippers (V.clippers de la maqueta v2): filtros, 4 KPIs y la tabla de clippers del cliente activo.
// Los datos vienen de GET /api/central/clippers; quién sale en la tabla lo decide el central (resumen_clippers, por rol).
import { useCallback, useEffect, useRef, useState } from "react";
import { Check, CircleAlert, Scissors, Target, Users, Wallet, type LucideIcon } from "lucide-react";
import type { ClaveTexto } from "@/i18n/textos";
import { llamar } from "@/lib/llamar";
import type { ErrorApi } from "@/lib/errores-ui";
import type { FilaClipper, ResumenClippers } from "@/app/api/central/clippers/datos";
import { Pantalla } from "./Pantalla";
import { Esqueleto } from "./Logs";
import { BotonReintentar } from "./Conexion";
import { ClipFicha } from "./ClipFicha";
import { useIdioma } from "./Idioma";

export const FILTROS = ["todos", "en_prueba", "con_check", "bajo_meta"] as const;
export type FiltroClippers = (typeof FILTROS)[number];

const cumple = (c: FilaClipper, metas: ResumenClippers["metas"]) => c.clips_hoy >= metas.clips && c.trials_hoy >= metas.trials;

export function filtrarClippers(lista: FilaClipper[], filtro: FiltroClippers, metas: ResumenClippers["metas"]): FilaClipper[] {
  if (filtro === "en_prueba") return lista.filter((c) => c.en_prueba);
  if (filtro === "con_check") return lista.filter((c) => !c.en_prueba);
  if (filtro === "bajo_meta") return lista.filter((c) => !cumple(c, metas));
  return lista;
}

/** Lo que se le paga por las vistas del mes: tarifa por cada 1.000 vistas (ajuste_global.tarifa_por_mil). */
export const aCobrar = (vistas: number, tarifa: number) => (vistas * tarifa) / 1000;

export function kpisClippers(d: ResumenClippers): { activos: number; cumplen: number; clipsHoy: number; aPagar: number } {
  return {
    activos: d.clippers.length,
    cumplen: d.clippers.filter((c) => cumple(c, d.metas)).length,
    clipsHoy: d.clippers.reduce((s, c) => s + c.clips_hoy, 0),
    aPagar: Math.round(d.clippers.reduce((s, c) => s + aCobrar(c.vistas_mes, d.tarifa_por_mil), 0) * 100) / 100,
  };
}

/** Nota bajo «Cumplen la meta hoy»: cuántos van por debajo o que todos la cumplen; sin clippers, ninguna. */
export function notaCumplen(activos: number, cumplen: number): { clave: ClaveTexto; n: number; mal: boolean } | null {
  if (!activos) return null;
  const debajo = activos - cumplen;
  return debajo > 0 ? { clave: "v2.f3b.kpi_por_debajo", n: debajo, mal: true } : { clave: "v2.f3b.kpi_todos_cumplen", n: 0, mal: false };
}

const local = (idioma: string) => (idioma === "en" ? "en-US" : "es-ES");
export const numero = (v: number, idioma: string) => v.toLocaleString(local(idioma));
/** Como `dinero` de la maqueta: «$» y dos decimales. */
export const dinero = (v: number, idioma: string) => "$" + v.toLocaleString(local(idioma), { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function Kpi({ icono: Icono, rotulo, valor, nota, mal }: { icono: LucideIcon; rotulo: string; valor: string; nota?: string; mal?: boolean }) {
  return (
    <div className="tarjeta vidrio kpi">
      <div className="rotulo">
        <span className="ico"><Icono aria-hidden="true" /></span>
        {rotulo}
      </div>
      <b>{valor}</b>
      {nota && <small className={mal ? "mal" : "ok"}>{nota}</small>}
    </div>
  );
}

function Meta({ hechos, meta }: { hechos: number; meta: number }) {
  const { t } = useIdioma();
  const ok = hechos >= meta;
  return (
    <span className="whitespace-nowrap">
      {hechos} / {meta}{" "}
      <span className={`chip ${ok ? "ok" : "aviso"}`}>
        {ok ? <Check aria-hidden="true" className="i14" /> : <CircleAlert aria-hidden="true" className="i14" />}
        <span className="sr-only">{t(ok ? "v2.f3b.meta_ok" : "v2.f3b.meta_baja")}</span>
      </span>
    </span>
  );
}

export function Estado({ enPrueba }: { enPrueba: boolean }) {
  const { t } = useIdioma();
  return enPrueba ? <span className="chip aviso">{t("v2.f3b.en_prueba")}</span> : <span className="chip ok">{t("v2.f3b.con_check")}</span>;
}

export function ClipTabla({ datos, filas, alVer }: { datos: ResumenClippers; filas: FilaClipper[]; alVer: (c: FilaClipper) => void }) {
  const { t, idioma } = useIdioma();
  return (
    <div className="relative overflow-x-auto">
      <table className="min-w-[840px]">
        <caption className="sr-only">{t("v2.f3b.tabla")}</caption>
        <thead>
          <tr>
            <th scope="col">{t("v2.f3b.col_clipper")}</th>
            <th scope="col">{t("v2.f3b.col_cliente")}</th>
            <th scope="col">{t("v2.f3b.col_cuentas")}</th>
            <th scope="col">{t("v2.f3b.col_clips")}</th>
            <th scope="col">{t("v2.f3b.col_trials")}</th>
            <th scope="col">{t("v2.f3b.col_vistas")}</th>
            <th scope="col">{t("v2.f3b.col_cobrar")}</th>
            <th scope="col">{t("v2.f3b.col_estado")}</th>
            <th scope="col"><span className="sr-only">{t("v2.f3b.col_acciones")}</span></th>
          </tr>
        </thead>
        <tbody>
          {filas.map((c) => (
            <tr key={c.persona_id}>
              <td>
                <div className="fila" style={{ gap: 8, flexWrap: "nowrap" }}>
                  <div className="ava" aria-hidden="true" style={{ width: 28, height: 28, fontSize: 12 }}>{c.nombre.slice(0, 1).toUpperCase()}</div>
                  <b>{c.nombre}</b>
                </div>
              </td>
              <td>{datos.cliente.nombre}</td>
              <td>{c.cuentas}</td>
              <td><Meta hechos={c.clips_hoy} meta={datos.metas.clips} /></td>
              <td><Meta hechos={c.trials_hoy} meta={datos.metas.trials} /></td>
              <td>{numero(c.vistas_mes, idioma)}</td>
              <td><b>{dinero(aCobrar(c.vistas_mes, datos.tarifa_por_mil), idioma)}</b></td>
              <td><Estado enPrueba={c.en_prueba} /></td>
              <td>
                <button type="button" className="btn btn-borde btn-peq" aria-label={t("v2.f3b.ver_de", { nombre: c.nombre })} onClick={() => alVer(c)}>{t("v2.f3b.ver")}</button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * Pestañas de filtro (filtros() de la maqueta). En una línea: en móvil (375 px) «Bajo la meta» se iba sola a una
 * segunda; si no caben, se desplazan en horizontal dentro de la tarjeta (sin barra visible, como las pestañas nativas).
 */
export function FiltrosClippers({ filtro, alFiltro }: { filtro: FiltroClippers; alFiltro: (f: FiltroClippers) => void }) {
  const { t } = useIdioma();
  return (
    <div className="tarjeta vidrio !px-0" style={{ paddingTop: 4, paddingBottom: 14 }}>
      <div
        className="subrayadas !flex-nowrap overflow-x-auto !gap-[18px] px-4 [scrollbar-width:none] sm:!gap-[22px] sm:px-5 [&::-webkit-scrollbar]:hidden"
        style={{ borderBottom: 0 }}
        role="group"
        aria-label={t("v2.f3b.filtro")}
      >
        {FILTROS.map((f) => (
          <button key={f} type="button" aria-pressed={f === filtro} className={`shrink-0 whitespace-nowrap${f === filtro ? " on" : ""}`} onClick={() => alFiltro(f)}>
            {t(`v2.f3b.filtro_${f}` as ClaveTexto)}
          </button>
        ))}
      </div>
    </div>
  );
}

type CargaClippers = { cargando: true } | { cargando: false; error: ErrorApi } | { cargando: false; datos: ResumenClippers };

export function ClipLista() {
  const { t, idioma } = useIdioma();
  const [estado, setEstado] = useState<CargaClippers>({ cargando: true });
  const [filtro, setFiltro] = useState<FiltroClippers>("todos");
  const [abierto, setAbierto] = useState<FilaClipper | null>(null);
  const turno = useRef(0);

  const cargar = useCallback(async () => {
    const mio = ++turno.current;
    setEstado({ cargando: true });
    const r = await llamar<ResumenClippers>("/api/central/clippers");
    if (mio !== turno.current) return;
    setEstado(r.error ? { cargando: false, error: r.error } : { cargando: false, datos: r.datos });
  }, []);

  useEffect(() => {
    void cargar();
    const t0 = turno;
    return () => {
      t0.current++;
    };
  }, [cargar]);

  let cuerpo: React.ReactNode;
  if (estado.cargando) {
    cuerpo = <Esqueleto filas={4} />;
  } else if ("error" in estado) {
    cuerpo = (
      <div role="alert" className="aviso-caja flex flex-wrap items-center gap-3">
        <span className="flex-1">{estado.error.codigo === "error_red" ? t("app.error_red") : estado.error.mensaje}</span>
        <BotonReintentar alPulsar={() => void cargar()} />
      </div>
    );
  } else {
    const d = estado.datos;
    const k = kpisClippers(d);
    const nota = notaCumplen(k.activos, k.cumplen);
    const filas = filtrarClippers(d.clippers, filtro, d.metas);
    cuerpo = (
      <>
        <FiltrosClippers filtro={filtro} alFiltro={setFiltro} />
        <div className="rejilla g4">
          <Kpi icono={Users} rotulo={t("v2.f3b.kpi_activos")} valor={String(k.activos)} />
          <Kpi
            icono={Target}
            rotulo={t("v2.f3b.kpi_cumplen")}
            valor={`${k.cumplen} / ${k.activos}`}
            nota={nota ? t(nota.clave, { n: nota.n }) : undefined}
            mal={nota?.mal}
          />
          <Kpi icono={Scissors} rotulo={t("v2.f3b.kpi_clips")} valor={numero(k.clipsHoy, idioma)} nota={t("v2.f3b.kpi_clips_nota", { n: d.metas.clips })} />
          <Kpi icono={Wallet} rotulo={t("v2.f3b.kpi_pagar")} valor={dinero(k.aPagar, idioma)} nota={t("v2.f3b.kpi_pagar_nota", { dinero: dinero(d.tarifa_por_mil, idioma) })} />
        </div>
        <div className="tarjeta vidrio">
          {filas.length ? (
            <ClipTabla datos={d} filas={filas} alVer={setAbierto} />
          ) : (
            <p className="vacio !py-8">{t(d.clippers.length ? "v2.f3b.vacio_filtro" : "v2.f3b.vacio")}</p>
          )}
        </div>
        {abierto && <ClipFicha clipper={abierto} datos={d} alCerrar={() => setAbierto(null)} />}
      </>
    );
  }

  return (
    <Pantalla titulo="v2.nav.clippers">
      <p className="sub">{t("v2.f3b.sub")}</p>
      {cuerpo}
    </Pantalla>
  );
}
