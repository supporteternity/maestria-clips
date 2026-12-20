"use client";
// F9 · onboarding de la v2 (onboarding() de la maqueta v2): 6 pasos con pestañas Mac y Windows, cada uno con su prompt
// para copiar. El progreso se guarda en el central por persona (GET/PUT /api/central/formacion/onboarding).
// Solo en modo central: el de la v1 (Onboarding.tsx, /bienvenida) sigue igual en modo local.
// U2: al abrirse mira GET /api/conexiones/estado (solo lecturas locales, nada que gaste créditos) y guarda como hechos
// los pasos en verde (pasosComprobados). Nunca quita uno; se siguen pudiendo marcar y desmarcar a mano.
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { Apple, Check, Copy, Monitor, Sparkles, X } from "lucide-react";
import type { ClaveTexto } from "@/i18n/textos";
import { llamar } from "@/lib/llamar";
import { PASOS_ONBOARDING, pasosComprobados, unirComprobados, type PasoOnboarding, type Plataforma, type ProgresoOnboarding } from "@/app/api/central/formacion/tipos";
import type { FilaEstadoConexion } from "@/lib/conexiones-estado";
import { useIdioma } from "./Idioma";
import { useVentanaModal } from "./useVentanaModal";

/** Dónde se hace cada paso en la app (ffmpeg y Python, solo con el prompt). */
const SITIO: Partial<Record<PasoOnboarding, { href: string; clave: ClaveTexto }>> = {
  claude: { href: "/ajustes", clave: "v2.f9.onb_sitio_ajustes" },
  codex: { href: "/ajustes", clave: "v2.f9.onb_sitio_ajustes" },
  zernio: { href: "/ajustes", clave: "v2.f9.onb_sitio_ajustes" },
  drive: { href: "/ajustes", clave: "v2.f9.onb_sitio_ajustes" },
  cuentas: { href: "/cuentas", clave: "v2.f9.onb_sitio_cuentas" },
};

export function siguientePaso(hechos: readonly PasoOnboarding[]): PasoOnboarding | null {
  return PASOS_ONBOARDING.find((p) => !hechos.includes(p)) ?? null;
}

export function alternarPaso(hechos: readonly PasoOnboarding[], paso: PasoOnboarding): PasoOnboarding[] {
  const nuevo = hechos.includes(paso) ? hechos.filter((p) => p !== paso) : [...hechos, paso];
  return PASOS_ONBOARDING.filter((p) => nuevo.includes(p));
}

const promptDe = (plataforma: Plataforma, paso: PasoOnboarding) => `v2.f9.onb_${plataforma === "mac" ? "mac" : "win"}_${paso}` as ClaveTexto;

function BotonCopiar({ texto }: { texto: string }) {
  const { t } = useIdioma();
  const [copiado, setCopiado] = useState<boolean | null>(null);
  useEffect(() => setCopiado(null), [texto]);
  return (
    <>
      <button
        type="button"
        className="btn btn-borde btn-peq"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(texto);
            setCopiado(true);
          } catch {
            setCopiado(false);
          }
        }}
      >
        {copiado ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
        {t(copiado ? "v2.f9.onb_copiado" : "v2.f9.onb_copiar")}
      </button>
      {copiado === false && <p role="alert" className="aviso-caja mt-2 basis-full">{t("v2.f9.onb_copiar_fallo")}</p>}
    </>
  );
}

export function OnboardingV2Cuerpo({
  progreso,
  abierto,
  alPlataforma,
  alAbrir,
  alAlternar,
  guardando,
  comprobados = [],
}: {
  progreso: ProgresoOnboarding;
  abierto: PasoOnboarding | null;
  alPlataforma: (p: Plataforma) => void;
  alAbrir: (p: PasoOnboarding) => void;
  alAlternar: (p: PasoOnboarding) => void;
  guardando: boolean;
  /** Pasos que la app ha comprobado en este equipo (U2). */
  comprobados?: readonly PasoOnboarding[];
}) {
  const { t } = useIdioma();
  const va = siguientePaso(progreso.hechos);
  const plataformas: [Plataforma, typeof Apple][] = [["mac", Apple], ["windows", Monitor]];
  return (
    <>
      <p className="sub" style={{ margin: "4px 0 12px" }}>{t("v2.f9.onb_sub")}</p>
      <div className="pestanas" role="tablist" aria-label={t("v2.f9.onb_sistema")}>
        {plataformas.map(([p, Icono]) => (
          <button key={p} type="button" role="tab" aria-selected={progreso.plataforma === p} className={progreso.plataforma === p ? "on" : undefined} onClick={() => alPlataforma(p)}>
            <Icono aria-hidden="true" className="i14" />
            {t(p === "mac" ? "v2.f9.onb_mac" : "v2.f9.onb_windows")}
          </button>
        ))}
      </div>
      {progreso.plataforma === "windows" && <p role="note" className="aviso-caja info mt-3">{t("v2.f9.onb_windows_aviso")}</p>}
      <ol className="pasos" style={{ margin: "16px 0" }}>
        {PASOS_ONBOARDING.map((p, i) => {
          const hecho = progreso.hechos.includes(p);
          const clase = hecho ? "paso hecho" : p === va ? "paso va" : "paso";
          const estado = t(hecho ? "v2.f9.onb_estado_hecho" : p === va ? "v2.f9.onb_estado_va" : "v2.f9.onb_estado_pendiente");
          const sitio = SITIO[p];
          const prompt = t(promptDe(progreso.plataforma, p));
          return (
            <li key={p} className="flex flex-col gap-2">
              <button type="button" className={`${clase} w-full text-left`} aria-expanded={abierto === p} onClick={() => alAbrir(p)}>
                <i aria-hidden="true">{hecho ? <Check className="i14" /> : i + 1}</i>
                <span className="flex-1">{t(`v2.f9.onb_paso_${p}` as ClaveTexto)}</span>
                {hecho && comprobados.includes(p) && <span className="chip ok">{t("v2.f9.onb_comprobado")}</span>}
                <span className="sr-only">({estado})</span>
              </button>
              {abierto === p && (
                <div className="ml-[35px] rounded-2xl border border-[var(--borde)] bg-[var(--panel-2)] p-3">
                  <p className="titulo-seccion" style={{ marginBottom: 6 }}>{t("v2.f9.onb_prompt")}</p>
                  <p className="text-[13px] [overflow-wrap:anywhere]">{prompt}</p>
                  <div className="fila mt-3" style={{ gap: 8 }}>
                    <BotonCopiar texto={prompt} />
                    {sitio && (
                      <Link href={sitio.href} className="btn btn-borde btn-peq">{t("v2.f9.onb_ir", { sitio: t(sitio.clave) })}</Link>
                    )}
                    <span className="sp" />
                    <button type="button" className={hecho ? "btn btn-borde btn-peq" : "btn btn-primario btn-peq"} disabled={guardando} onClick={() => alAlternar(p)}>
                      {!hecho && <Check aria-hidden="true" />}
                      {t(hecho ? "v2.f9.onb_deshacer" : "v2.f9.onb_hecho")}
                    </button>
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ol>
      {!va && <p role="status" className="chip ok">{t("v2.f9.onb_listo")}</p>}
    </>
  );
}

interface RespuestaOnboarding {
  progreso: ProgresoOnboarding;
  pasos: PasoOnboarding[];
  mostrar: boolean;
}

/** Si la ventana del onboarding está a la vista: el aviso de la meta (AvisoMeta) espera a que se cierre, para no salir las dos a la vez. */
let aLaVista = 0;
const oyentes = new Set<() => void>();
export function onboardingALaVista(): boolean {
  return aLaVista > 0;
}
export function oirOnboarding(f: () => void): () => void {
  oyentes.add(f);
  return () => void oyentes.delete(f);
}

/**
 * La ventana del onboarding. `automatico`: se abre sola si el central dice `mostrar` (no lo ha acabado ni ha dicho
 * «Luego»); si no, se abre al montarla (botón «Repetir onboarding»). `alCerrar` avisa al que la abrió.
 */
export function OnboardingV2({ automatico = false, alCerrar, alCambiar }: { automatico?: boolean; alCerrar?: () => void; alCambiar?: (p: ProgresoOnboarding) => void }) {
  const { t } = useIdioma();
  const [progreso, setProgreso] = useState<ProgresoOnboarding | null>(null);
  const [abierta, setAbierta] = useState(!automatico);
  const [abierto, setAbierto] = useState<PasoOnboarding | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [fallo, setFallo] = useState(false);
  const [comprobados, setComprobados] = useState<PasoOnboarding[]>([]);
  const mirado = useRef(false);
  const cerrarRef = useRef<HTMLButtonElement>(null);
  const cerrar = () => {
    mirado.current = false;
    setAbierta(false);
    alCerrar?.();
  };
  const modal = useVentanaModal<HTMLDivElement>(cerrar, abierta && !!progreso);

  useEffect(() => {
    let vigente = true;
    void llamar<RespuestaOnboarding>("/api/central/formacion/onboarding").then((r) => {
      if (!vigente) return;
      if (r.error) {
        // Sin central o sin conexión: el automático no molesta; el manual enseña el progreso vacío.
        if (automatico) return;
        setProgreso({ plataforma: "mac", hechos: [], pospuesto: false });
        setFallo(true);
        return;
      }
      setProgreso(r.datos.progreso);
      setAbierto(siguientePaso(r.datos.progreso.hechos));
      if (automatico && r.datos.mostrar) setAbierta(true);
    });
    return () => {
      vigente = false;
    };
  }, [automatico]);

  useEffect(() => {
    if (abierta && progreso) cerrarRef.current?.focus();
  }, [abierta, progreso]);

  const visible = abierta && !!progreso;
  useEffect(() => {
    if (!visible) return;
    aLaVista += 1;
    oyentes.forEach((f) => f());
    return () => {
      aLaVista -= 1;
      oyentes.forEach((f) => f());
    };
  }, [visible]);

  const guardar = useCallback(
    async (cambio: Partial<ProgresoOnboarding>) => {
      if (!progreso) return false;
      const antes = progreso;
      const nuevo = { ...progreso, ...cambio };
      setProgreso(nuevo);
      setGuardando(true);
      const r = await llamar<{ progreso: ProgresoOnboarding }>("/api/central/formacion/onboarding", { metodo: "PUT", cuerpo: cambio });
      setGuardando(false);
      if (r.error) {
        setProgreso(antes);
        setFallo(true);
        return false;
      }
      setFallo(false);
      setProgreso(r.datos.progreso);
      alCambiar?.(r.datos.progreso);
      return true;
    },
    [progreso, alCambiar],
  );

  // U2: una vez por apertura, los pasos que este equipo ya tiene en verde se guardan como hechos.
  useEffect(() => {
    if (!abierta || !progreso || mirado.current) return;
    mirado.current = true;
    void llamar<{ filas: FilaEstadoConexion[] }>("/api/conexiones/estado").then((r) => {
      if (r.error || !Array.isArray(r.datos.filas)) return;
      const vistos = pasosComprobados(r.datos.filas);
      setComprobados(vistos);
      const hechos = unirComprobados(progreso.hechos, vistos);
      if (hechos.length === progreso.hechos.length) return;
      void guardar({ hechos }).then((bien) => bien && setAbierto(siguientePaso(hechos)));
    });
  }, [abierta, progreso, guardar]);


  if (!abierta || !progreso) return null;
  const acabado = !siguientePaso(progreso.hechos);

  return createPortal(
    <div className="capa">
      <div ref={modal} className="ventana" role="dialog" aria-modal="true" aria-labelledby="onb-v2-titulo">
        <h2 id="onb-v2-titulo">
          <Sparkles aria-hidden="true" />
          {t("v2.f9.onb_titulo")}
          <button ref={cerrarRef} type="button" className="ml-auto grid h-[34px] w-[34px] place-items-center rounded-full border border-[var(--borde-fuerte)]" aria-label={t("v2.f9.cerrar")} onClick={cerrar}>
            <X aria-hidden="true" className="!h-3.5 !w-3.5" />
          </button>
        </h2>
        <OnboardingV2Cuerpo
          progreso={progreso}
          abierto={abierto}
          guardando={guardando}
          comprobados={comprobados}
          alPlataforma={(p) => void guardar({ plataforma: p })}
          alAbrir={(p) => setAbierto((a) => (a === p ? null : p))}
          alAlternar={(p) => {
            const hechos = alternarPaso(progreso.hechos, p);
            void guardar({ hechos }).then((bien) => bien && hechos.includes(p) && setAbierto(siguientePaso(hechos)));
          }}
        />
        {fallo && <p role="alert" className="aviso-caja mt-3">{t("v2.f9.onb_guardado_fallo")}</p>}
        <div className="fila mt-[18px]">
          <span className="sp" />
          {acabado ? (
            <button type="button" className="btn btn-primario" onClick={cerrar}>{t("v2.f9.cerrar")}</button>
          ) : (
            <button
              type="button"
              className="btn btn-borde"
              onClick={() => {
                void guardar({ pospuesto: true });
                cerrar();
              }}
            >
              {t("v2.f9.onb_luego")}
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
