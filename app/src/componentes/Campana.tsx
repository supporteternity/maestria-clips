"use client";
// E2 · campana de avisos de la cabecera (docs/maqueta-v2.html: botón redondo con `bell` y el punto con el número). Solo en
// modo central (con rol): en modo local no se pinta, porque los errores ya tienen su contador en «Errores» de la barra.
// Lee GET /api/central/avisos al montarse, al cambiar de ruta, al marcar un error como arreglado y cada CADA_MS (solo con
// la pestaña a la vista). Al pulsar abre un panel desplegable con un enlace por aviso; Esc y un clic fuera lo cierran.
// El panel va `fixed` (la cabecera recorta lo que sobresale con overflow: hidden) y en el DOM justo tras el botón, para
// que el Tab entre en él al abrirlo.
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Bell, CircleCheckBig, KeyRound, Link2, MessageSquareWarning, Scissors, Target, TriangleAlert, type LucideIcon } from "lucide-react";
import { llamar } from "@/lib/llamar";
import type { Aviso, Avisos, TipoAviso } from "@/lib/central/avisos";
import type { Rol } from "@/lib/central/tipos";
import type { ClaveTexto } from "@/i18n/textos";
import { useIdioma } from "./Idioma";

/** Cada cuánto se vuelve a preguntar con la pantalla quieta (sin martillear al central). */
export const CADA_MS = 3 * 60_000;
/** El mismo aviso que manda Logs al marcar un error como arreglado (EVENTO_ERRORES de Cabecera.tsx; aquí literal para no importar en círculo). */
const EVENTO_ERRORES = "mclips:errores";

const ICONO: Record<TipoAviso, LucideIcon> = {
  mi_meta: Target,
  cambios: MessageSquareWarning,
  meta_clippers: Scissors,
  revision: CircleCheckBig,
  errores: TriangleAlert,
  cuentas_sin_conectar: Link2,
  clave_zernio: KeyRound,
};
const TIPOS = Object.keys(ICONO) as TipoAviso[];

/** Solo los avisos que se entienden: una respuesta sin forma cuenta como ninguno. */
function normalizar(d: unknown): Avisos {
  const o = (d ?? {}) as Partial<Avisos>;
  const avisos = (Array.isArray(o.avisos) ? o.avisos : []).filter(
    (a): a is Aviso => !!a && TIPOS.includes(a.tipo) && typeof a.href === "string" && a.href.startsWith("/") && Number.isFinite(a.n),
  );
  return { avisos, total: avisos.reduce((s, a) => s + a.n, 0), incompleto: !!o.incompleto };
}

type T = (clave: ClaveTexto, vars?: Record<string, string | number>) => string;

function textoAviso(a: Aviso, t: T): string {
  if (a.tipo === "clave_zernio") return t("v2.e2.clave_zernio");
  if (a.tipo === "mi_meta") {
    const partes = [
      a.faltan_clips ? t("v2.e2.n_clips", { n: a.faltan_clips }) : null,
      a.faltan_trials ? t("v2.e2.n_trials", { n: a.faltan_trials }) : null,
    ].filter((x): x is string => !!x);
    const que = partes.length === 2 ? t("v2.e2.y", { a: partes[0], b: partes[1] }) : (partes[0] ?? "");
    return t("v2.e2.mi_meta", { que });
  }
  return t(`v2.e2.${a.tipo}` as ClaveTexto, { n: a.n });
}

function detalle(a: Aviso, t: T): string {
  const ir = t(`v2.e2.det_${a.tipo}` as ClaveTexto);
  if (a.tipo !== "meta_clippers" || !a.nombres?.length) return ir;
  return `${a.nombres.join(", ")}${a.n > a.nombres.length ? "…" : ""} · ${ir}`;
}

export function Campana({ ruta, rol }: { ruta: string; rol?: Rol }) {
  const { t } = useIdioma();
  const [datos, setDatos] = useState<Avisos | null>(null);
  const [fallo, setFallo] = useState(false);
  const [abierto, setAbierto] = useState(false);
  const [vuelta, setVuelta] = useState(0);
  const [pos, setPos] = useState<{ top: number; right: number } | null>(null);
  const caja = useRef<HTMLSpanElement>(null);
  const boton = useRef<HTMLButtonElement>(null);

  // Cada CADA_MS (si la pestaña se ve) y al marcar un error como arreglado.
  useEffect(() => {
    if (!rol) return;
    const otra = () => setVuelta((n) => n + 1);
    const id = window.setInterval(() => document.visibilityState !== "hidden" && otra(), CADA_MS);
    window.addEventListener(EVENTO_ERRORES, otra);
    return () => {
      window.clearInterval(id);
      window.removeEventListener(EVENTO_ERRORES, otra);
    };
  }, [rol]);

  useEffect(() => {
    if (!rol) return;
    let vivo = true;
    const zona = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
    void llamar<unknown>(`/api/central/avisos?zona=${encodeURIComponent(zona)}`).then((r) => {
      if (!vivo) return;
      setFallo(!!r.error);
      setDatos(r.error ? null : normalizar(r.datos));
    });
    return () => {
      vivo = false;
    };
  }, [rol, ruta, vuelta]);

  useEffect(() => setAbierto(false), [ruta, rol]);

  useEffect(() => {
    if (!abierto) return;
    const colocar = () => {
      const r = boton.current?.getBoundingClientRect();
      if (r) setPos({ top: r.bottom + 8, right: Math.max(10, window.innerWidth - r.right) });
    };
    colocar();
    const tecla = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setAbierto(false);
      boton.current?.focus();
    };
    const fuera = (e: MouseEvent) => {
      if (caja.current && !caja.current.contains(e.target as Node)) setAbierto(false);
    };
    document.addEventListener("keydown", tecla);
    document.addEventListener("mousedown", fuera);
    window.addEventListener("resize", colocar);
    window.addEventListener("scroll", colocar, { passive: true });
    return () => {
      document.removeEventListener("keydown", tecla);
      document.removeEventListener("mousedown", fuera);
      window.removeEventListener("resize", colocar);
      window.removeEventListener("scroll", colocar);
    };
  }, [abierto]);

  if (!rol) return null;
  const total = datos?.total ?? 0;
  const etiqueta = t("v2.e2.boton", { n: total });

  return (
    <span ref={caja} className="contents">
      <button
        ref={boton}
        type="button"
        className="redondo relative"
        aria-label={etiqueta}
        title={etiqueta}
        aria-expanded={abierto}
        aria-controls="campana-panel"
        onClick={() => setAbierto((a) => !a)}
      >
        <Bell aria-hidden="true" />
        {total > 0 && (
          <span
            aria-hidden="true"
            className="absolute -right-1 -top-1 grid h-[18px] min-w-[18px] place-items-center rounded-[9px] border-2 border-[#16307a] bg-[#e0364a] px-[3px] text-[10px] font-bold leading-none"
          >
            {total > 99 ? "99+" : total}
          </span>
        )}
      </button>
      {abierto && (
        <section
          id="campana-panel"
          aria-labelledby="campana-titulo"
          className="vidrio tarjeta fixed z-50 flex max-h-[min(70dvh,520px)] w-[min(360px,calc(100vw-20px))] flex-col gap-2 overflow-y-auto !p-3"
          style={{ top: pos?.top ?? 0, right: pos?.right ?? 10, maxWidth: `calc(100vw - ${(pos?.right ?? 10) + 10}px)`, background: "var(--solido)", color: "var(--texto)", visibility: pos ? undefined : "hidden" }}
        >
          <h2 id="campana-titulo" className="titulo-seccion flex items-center gap-2 px-1.5 pt-1">
            <Bell className="i14" aria-hidden="true" />
            {t("v2.e2.titulo")}
          </h2>
          {fallo ? (
            <p role="status" className="sub px-1.5 pb-1">{t("v2.e2.fallo")}</p>
          ) : !datos ? (
            <p role="status" className="sub px-1.5 pb-1">{t("v2.e2.cargando")}</p>
          ) : datos.avisos.length === 0 ? (
            <p className="sub px-1.5 pb-1">{t("v2.e2.vacio")}</p>
          ) : (
            <ul className="flex flex-col gap-1">
              {datos.avisos.map((a) => {
                const Icono = ICONO[a.tipo];
                return (
                  <li key={a.tipo}>
                    <Link
                      href={a.href}
                      onClick={() => setAbierto(false)}
                      className="flex items-start gap-2.5 rounded-xl px-2 py-2 hover:bg-[rgb(43_89_209/.1)]"
                    >
                      <Icono className="i14 mt-[3px] flex-none text-[var(--primario)]" aria-hidden="true" />
                      <span className="min-w-0 flex-1">
                        <b className="block font-semibold [overflow-wrap:anywhere]">{textoAviso(a, t)}</b>
                        <small className="sub block [overflow-wrap:anywhere]">{detalle(a, t)}</small>
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
          {datos?.incompleto && <p className="sub px-1.5 pb-1">{t("v2.e2.incompleto")}</p>}
        </section>
      )}
    </span>
  );
}
