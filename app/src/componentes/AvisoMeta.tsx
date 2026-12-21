"use client";
// F5b · aviso emergente de la meta diaria (V2-FR-042, avisoMeta() de la maqueta). Se monta en toda la app (layout.tsx) y
// decide solo: modo central, rol clipper, por debajo de la meta, y una vez por sesión del navegador (sessionStorage).
// Solo en Inicio o justo tras entrar (QA 20-dic: antes salía en la primera pantalla de la sesión, fuera cual fuera).
// En modo local solo lee GET /api/sesion (como la cabecera) y no hace nada más.
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";
import { Clapperboard, Target, X } from "lucide-react";
import { useIdioma } from "./Idioma";
import { useVentanaModal } from "./useVentanaModal";
import { onboardingALaVista, oirOnboarding } from "./OnboardingV2";

export interface MetasAviso {
  mostrar: true;
  clips: number;
  trials: number;
  meta_clips: number;
  meta_trials: number;
  faltan_clips: number;
  faltan_trials: number;
  pct_clips: number;
  pct_trials: number;
}

interface Almacen {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
}

const CLAVE = "mclips.aviso_meta";
/** En modo local no vuelve a preguntar nada en lo que dura la página. */
let modoLocal = false;

async function leer<T>(url: string): Promise<T | null> {
  try {
    const r = await fetch(url, { credentials: "same-origin", cache: "no-store" });
    return r.ok ? ((await r.json()) as T) : null;
  } catch {
    return null;
  }
}

/**
 * ¿Toca enseñar el aviso? Devuelve las metas si sí. Anota la persona en `almacen` en cuanto se ha preguntado al central,
 * salga o no: así, una vez por sesión. Sin sesión, en modo local o con otro rol, null sin preguntar por las metas.
 */
export async function comprobarAvisoMeta(almacen: Almacen, zona: string): Promise<MetasAviso | null> {
  const s = await leer<{ modo?: string; sesion_abierta?: boolean; persona?: { id?: string } | null; rol?: string | null }>("/api/sesion");
  if (s && s.modo !== "central") modoLocal = true;
  if (!s || s.modo !== "central" || !s.sesion_abierta || s.rol !== "clipper" || !s.persona?.id) return null;
  const quien = s.persona.id;
  if (almacen.getItem(CLAVE) === quien) return null;
  const m = await leer<MetasAviso | { mostrar: false }>(`/api/central/metas?zona=${encodeURIComponent(zona)}`);
  if (!m) return null; // sin red: se intentará en la próxima pantalla
  almacen.setItem(CLAVE, quien);
  return m.mostrar ? m : null;
}

function Tarjeta({ titulo, hecho, meta, faltan, pct }: { titulo: string; hecho: number; meta: number; faltan: number; pct: number }) {
  const { t } = useIdioma();
  return (
    <div className="tarjeta kpi" style={{ background: "var(--panel-2)" }}>
      <div className="titulo-seccion">{titulo}</div>
      <b>{hecho} / {meta}</b>
      <div className={`prog ${faltan ? "aviso" : "ok"}`} role="progressbar" aria-label={titulo} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
        <i style={{ width: `${pct}%` }} />
      </div>
      <small>{faltan ? t("v2.f5b.meta_faltan", { n: faltan }) : t("v2.f5b.meta_hecho")}</small>
    </div>
  );
}

export function AvisoMetaVista({ metas, alCerrar }: { metas: MetasAviso; alCerrar: () => void }) {
  const { t } = useIdioma();
  const modal = useVentanaModal<HTMLDivElement>(alCerrar);
  const editar = useRef<HTMLAnchorElement>(null);
  useEffect(() => editar.current?.focus(), []);
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4" onClick={(e) => e.target === e.currentTarget && alCerrar()}>
      <div
        ref={modal}
        role="dialog"
        aria-modal="true"
        aria-labelledby="aviso-meta-titulo"
        aria-describedby="aviso-meta-sub"
        className="vidrio tarjeta w-full max-w-[520px]"
      >
        <h2 id="aviso-meta-titulo" className="flex items-center gap-2 text-lg font-bold">
          <Target aria-hidden="true" />
          <span className="flex-1">{t("v2.f5b.meta_titulo")}</span>
          <button type="button" className="btn btn-borde btn-peq" aria-label={t("v2.f5b.cerrar")} onClick={alCerrar}><X aria-hidden="true" className="i14" /></button>
        </h2>
        <p id="aviso-meta-sub" className="sub mb-3.5 mt-1.5">{t("v2.f5b.meta_sub", { clips: metas.meta_clips, trials: metas.meta_trials })}</p>
        <div className="rejilla g2">
          <Tarjeta titulo={t("v2.f5b.meta_clips")} hecho={metas.clips} meta={metas.meta_clips} faltan={metas.faltan_clips} pct={metas.pct_clips} />
          <Tarjeta titulo={t("v2.f5b.meta_trials")} hecho={metas.trials} meta={metas.meta_trials} faltan={metas.faltan_trials} pct={metas.pct_trials} />
        </div>
        <div className="fila mt-[18px]">
          <span className="sp" />
          <button type="button" className="btn btn-borde" onClick={alCerrar}>{t("v2.f5b.meta_luego")}</button>
          <a ref={editar} href="/versiones" className="btn btn-primario" onClick={alCerrar}><Clapperboard aria-hidden="true" />{t("v2.f5b.meta_editar")}</a>
        </div>
      </div>
    </div>
  );
}

/** Pantallas donde sale (maqueta): justo después de entrar (la bienvenida lleva a Inicio) o en Inicio. */
const DONDE = new Set(["/", "/bienvenida"]);

/** Montado una vez en layout.tsx. Vuelve a mirar al cambiar de pantalla (p. ej. justo después de entrar). */
export function AvisoMeta() {
  const ruta = usePathname();
  const aqui = DONDE.has(ruta);
  const [metas, setMetas] = useState<MetasAviso | null>(null);
  // Con la bienvenida a la vista, espera a que se cierre: no salen dos ventanas a la vez.
  const bienvenida = useSyncExternalStore(oirOnboarding, onboardingALaVista, () => false);
  useEffect(() => {
    if (metas || modoLocal || !aqui) return;
    let vivo = true;
    const zona = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
    void comprobarAvisoMeta(window.sessionStorage, zona).then((m) => {
      if (vivo && m) setMetas(m);
    });
    return () => {
      vivo = false;
    };
  }, [ruta, metas, aqui]);
  return metas && aqui && !bienvenida ? <AvisoMetaVista metas={metas} alCerrar={() => setMetas(null)} /> : null;
}
