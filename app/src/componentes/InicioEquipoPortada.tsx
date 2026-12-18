"use client";
// Piezas de la portada por rol en modo central (C1), como V.inicio de docs/maqueta-v2.html: la tarjeta de filtros
// (pestañas, periodos, fechas, búsqueda e interruptor «Solo Trial Reels»), «Vistas por día», el podio «Top clippers»
// y la tabla «Clippers hoy». Las gráficas siguen el estilo de las de Métricas (recharts, CajaTooltip, EJE).
import { useId, useState, type ReactNode } from "react";
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { CalendarDays, Check, CircleAlert, Search } from "lucide-react";
import type { ClaveTexto } from "@/i18n/textos";
import type { FilaClipperHoy, Periodo, VistasDia } from "@/lib/central/panel";
import { diaCorto, EJE, numero, porcentaje } from "@/lib/formato-graficos";
import { CajaTooltip } from "./CGraficosMetricas";
import { useIdioma } from "./Idioma";

type Traducir = ReturnType<typeof useIdioma>["t"];

/** Lo que el usuario elige arriba: periodo (con sus fechas) e interruptor «Solo Trial Reels». */
export interface Consulta {
  periodo: Periodo;
  desde?: string;
  hasta?: string;
  soloTrial: boolean;
  /** Fase 9: «Todos los clientes» (?cliente=todos; la ruta solo lo deja a superadmin y admin). */
  todos?: boolean;
}

/** ?periodo=…&desde=…&hasta=…&trial=1&cliente=todos de GET /api/central/panel («hoy» y sin más: sin consulta). */
export function consultaUrl(c: Consulta): string {
  const q = new URLSearchParams();
  if (c.periodo !== "hoy") q.set("periodo", c.periodo);
  if (c.periodo === "fechas" && c.desde && c.hasta) {
    q.set("desde", c.desde);
    q.set("hasta", c.hasta);
  }
  if (c.soloTrial) q.set("trial", "1");
  if (c.todos) q.set("cliente", "todos");
  const s = q.toString();
  return s ? `?${s}` : "";
}

const PERIODOS: { id: Exclude<Periodo, "fechas">; clave: ClaveTexto }[] = [
  { id: "hoy", clave: "v2.c1.periodo_hoy" },
  { id: "ayer", clave: "v2.c1.periodo_ayer" },
  { id: "semana", clave: "v2.c1.periodo_semana" },
  { id: "mes", clave: "v2.c1.periodo_mes" },
  { id: "todo", clave: "v2.c1.periodo_todo" },
];

/** Para buscar sin tildes ni mayúsculas. */
export const normalizar = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();

/** «actualizadas hace 12 min» (o «aún sin lecturas»). */
export function textoFuente(actualizado: string | null, ahora: Date, t: Traducir): string {
  const ms = actualizado ? ahora.getTime() - Date.parse(actualizado) : NaN;
  if (!Number.isFinite(ms)) return t("v2.c1.fuente_sin_lectura");
  const min = Math.max(0, Math.floor(ms / 60_000));
  const hace =
    min < 1 ? t("v2.c1.hace_ahora") : min < 60 ? t("v2.c1.hace_min", { n: min }) : min < 1440 ? t("v2.c1.hace_h", { n: Math.floor(min / 60) }) : t("v2.c1.hace_d", { n: Math.floor(min / 1440) });
  return t("v2.c1.fuente", { hace });
}

/**
 * Nota de un KPI frente al periodo anterior, como la maqueta: «+12 % vs ayer» (verde), «−4 % vs ayer» (rojo),
 * «igual vs ayer»; con `enNumero` (o si antes era 0), la diferencia en número: «+3 vs ayer».
 */
export function notaCambio(actual: number, antes: number, vs: string, idioma: string, t: Traducir, enNumero = false): { texto: string; tono?: "ok" | "mal" } {
  if (actual === antes) return { texto: t("v2.c1.igual", { vs }) };
  const tono = actual > antes ? "ok" : "mal";
  const signo = actual > antes ? "+" : "−";
  if (enNumero || antes === 0) return { texto: `${signo}${numero(Math.abs(actual - antes), idioma)} ${vs}`, tono };
  const c = Math.abs(actual - antes) / antes;
  if (c < 0.005) return { texto: t("v2.c1.igual", { vs }) };
  return { texto: `${signo}${porcentaje(c, idioma, 0)} ${vs}`, tono };
}

export function FiltrosPortada({
  pestanas,
  consulta,
  alCambiar,
  busqueda,
  alBuscar,
}: {
  pestanas: ReactNode;
  consulta: Consulta;
  alCambiar: (c: Consulta) => void;
  busqueda: string;
  alBuscar: (q: string) => void;
}) {
  const { t } = useIdioma();
  const [fechasAbiertas, setFechasAbiertas] = useState(false);
  const [desde, setDesde] = useState(consulta.desde ?? "");
  const [hasta, setHasta] = useState(consulta.hasta ?? "");
  const idBuscar = useId();
  return (
    <div className="tarjeta vidrio !pt-1 !pb-3.5">
      <div className="fila items-end">
        {pestanas}
        <span className="sp" />
        <div className="periodos pb-1.5" role="group" aria-label={t("v2.c1.periodos")}>
          {PERIODOS.map((p) => (
            <button key={p.id} type="button" aria-pressed={consulta.periodo === p.id} onClick={() => alCambiar({ ...consulta, periodo: p.id, desde: undefined, hasta: undefined })}>
              {t(p.clave)}
            </button>
          ))}
          <button type="button" aria-pressed={consulta.periodo === "fechas"} aria-expanded={fechasAbiertas} onClick={() => setFechasAbiertas((x) => !x)}>
            <CalendarDays aria-hidden="true" className="size-3.5" />
            {t("v2.c1.periodo_fechas")}
          </button>
        </div>
      </div>
      {fechasAbiertas && (
        <form
          className="fila mt-2 justify-end"
          onSubmit={(e) => {
            e.preventDefault();
            if (desde && hasta) alCambiar({ ...consulta, periodo: "fechas", desde: desde <= hasta ? desde : hasta, hasta: desde <= hasta ? hasta : desde });
          }}
        >
          <label className="flex items-center gap-2 text-[13px] text-[var(--texto-2)]">
            {t("v2.c1.fechas_desde")}
            <input type="date" required value={desde} onChange={(e) => setDesde(e.target.value)} className="!w-auto" />
          </label>
          <label className="flex items-center gap-2 text-[13px] text-[var(--texto-2)]">
            {t("v2.c1.fechas_hasta")}
            <input type="date" required value={hasta} onChange={(e) => setHasta(e.target.value)} className="!w-auto" />
          </label>
          <button type="submit" className="btn btn-borde btn-peq">{t("v2.c1.fechas_ver")}</button>
        </form>
      )}
      <div className="fila mt-2.5 border-t border-[var(--borde)] pt-3">
        <div className="relative min-w-[220px] flex-1">
          <input
            id={idBuscar}
            type="search"
            value={busqueda}
            onChange={(e) => alBuscar(e.target.value)}
            placeholder={t("v2.c1.buscar")}
            aria-label={t("v2.c1.buscar_aria")}
            className="!pl-9"
          />
          <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-[var(--texto-3)]" />
        </div>
        <label className="interruptor"><input type="checkbox" checked={consulta.soloTrial} onChange={(e) => alCambiar({ ...consulta, soloTrial: e.target.checked })} /><i></i>{t("v2.c1.solo_trial")}</label>
      </div>
    </div>
  );
}

/** Barras de las vistas ganadas cada día (14 días), con el degradado azul de la maqueta: sin eje Y ni rejilla, como
 *  ella; el número de cada día sale en el tooltip y el total en el resumen accesible. */
export function GraficoVistasDia({ dias }: { dias: VistasDia[] }) {
  const { t, idioma } = useIdioma();
  const id = `deg-${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const total = dias.reduce((s, d) => s + d.vistas, 0);
  if (total === 0) return <p className="vacio !py-10">{t("v2.c1.vistas_dia_vacio")}</p>;
  return (
    <div className="mt-2 h-[190px]" role="img" aria-label={t("v2.c1.vistas_dia_aria", { total: numero(total, idioma) })}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={dias} margin={{ top: 8, right: 4, left: 0, bottom: 0 }} barCategoryGap="14%">
          <defs>
            <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#5b85f0" />
              <stop offset="100%" stopColor="#2b59d1" />
            </linearGradient>
          </defs>
          <XAxis dataKey="dia" tickFormatter={(d: string) => String(Number(d.slice(8)))} axisLine={false} tickLine={false} tick={EJE} interval={0} />
          <YAxis hide domain={[0, "dataMax"]} />
          <Tooltip
            cursor={{ fill: "var(--panel-2)" }}
            content={({ active, payload }) => {
              const p = active ? (payload?.[0]?.payload as VistasDia | undefined) : undefined;
              return p ? <CajaTooltip titulo={diaCorto(p.dia, idioma)} filas={[[t("v2.c1.vistas_tooltip"), numero(p.vistas, idioma)]]} /> : null;
            }}
          />
          <Bar dataKey="vistas" fill={`url(#${id})`} radius={[9, 9, 4, 4]} maxBarSize={44} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

const ALTURA_PODIO = [130, 96, 72];

/** Podio de los 3 clippers con más vistas en 30 días: 2.º, 1.º y 3.º, como la maqueta. */
export function PodioClippers({ top }: { top: { clave: string; nombre: string; vistas: number }[] }) {
  const { t, idioma } = useIdioma();
  if (!top.length) return <p className="vacio !py-10">{t("v2.c1.top_vacio")}</p>;
  const orden = [1, 0, 2].filter((i) => i < top.length);
  return (
    <ol className="mt-4 flex items-end justify-center gap-2.5" aria-label={t("v2.c1.top_titulo")}>
      {orden.map((i) => {
        const p = top[i];
        const vistas = numero(p.vistas, idioma);
        return (
          <li key={p.clave} className="min-w-0 max-w-24 flex-1" aria-label={t("v2.c1.top_aria", { p: i + 1, nombre: p.nombre, n: vistas })}>
            <div className="podio-col text-center text-xs" aria-hidden="true"><b className="block truncate text-[13px]">{p.nombre}</b><span className="sub block truncate">{t("v2.c1.top_vistas", { n: vistas })}</span>
              <div
                className="mt-1.5 grid place-items-center rounded-[14px_14px_4px_4px] text-[22px] font-extrabold text-white"
                style={{ height: ALTURA_PODIO[i], background: "linear-gradient(180deg,#5b85f0,#2b59d1)" }}
              >
                {i + 1}
              </div>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

function Meta({ hecho, meta }: { hecho: number; meta: number }) {
  const { t } = useIdioma();
  const ok = hecho >= meta;
  return (
    <span className="whitespace-nowrap">
      {hecho} / {meta}{" "}
      <span className={`chip ${ok ? "ok" : "aviso"}`} role="img" aria-label={t(ok ? "v2.c1.meta_cumplida" : "v2.c1.meta_pendiente")}>
        {ok ? <Check aria-hidden="true" className="size-3.5" /> : <CircleAlert aria-hidden="true" className="size-3.5" />}
      </span>
    </span>
  );
}

/** «Clippers hoy» (la tabla corta de la maqueta): cuentas, clips y trials de hoy frente a la meta, y su estado. */
export function TablaClippersHoy({ filas, metas }: { filas: FilaClipperHoy[]; metas: { clips: number; trials: number } }) {
  const { t } = useIdioma();
  return (
    <div className="overflow-x-auto">
      <table>
        <thead>
          <tr>
            <th scope="col">{t("v2.f5a.col_clipper")}</th>
            <th scope="col">{t("v2.c1.col_cuentas")}</th>
            <th scope="col">{t("v2.c1.col_clips_hoy")}</th>
            <th scope="col">{t("v2.c1.col_trials_hoy")}</th>
            <th scope="col">{t("v2.c1.col_estado")}</th>
          </tr>
        </thead>
        <tbody>
          {filas.map((c) => (
            <tr key={c.persona_id}>
              <td>
                <div className="fila !flex-nowrap !gap-2">
                  <div className="ava !size-7 text-xs" aria-hidden="true">{c.nombre.slice(0, 1).toUpperCase()}</div>
                  <b>{c.nombre}</b>
                </div>
              </td>
              <td>{c.cuentas}</td>
              <td><Meta hecho={c.clips_hoy} meta={metas.clips} /></td>
              <td><Meta hecho={c.trials_hoy} meta={metas.trials} /></td>
              <td>{c.en_prueba ? <span className="chip aviso">{t("v2.c1.en_prueba")}</span> : <span className="chip ok">{t("v2.c1.con_check")}</span>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
