"use client";
// C2 · «Hoy» del clipper en modo central, como hoyClipper() de docs/maqueta-v2.html: aviso de lo que falta para la meta,
// clips y Trial Reels de hoy, vistas y lo que cobra este mes, su estado (en prueba o con check) y sus últimos clips.
// Los datos, de GET /api/central/hoy. Los demás roles siguen en InicioEquipo; el modo local, en Inicio.
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, Clapperboard, Eye, TriangleAlert, Wallet } from "lucide-react";
import type { DatosHoyClipper, EstadoClip } from "@/app/api/central/hoy/datos";
import type { ClaveTexto } from "@/i18n/textos";
import { llamar } from "@/lib/llamar";
import type { ErrorApi } from "@/lib/errores-ui";
import { dinero, numero } from "@/lib/pagos-ui";
import { Kpi } from "./CMetricas";
import { BotonReintentar, useFalloRed } from "./Conexion";
import { useIdioma } from "./Idioma";
import { InicioHoyCentral } from "./Inicio";

const RED: Record<string, [string, string]> = { instagram: ["ig", "IG"], tiktok: ["tt", "TT"], youtube: ["yt", "YT"], facebook: ["fb", "FB"] };
const NOMBRE_RED: Record<string, string> = { instagram: "Instagram", tiktok: "TikTok", youtube: "YouTube", facebook: "Facebook" };

const ESTADO: Record<EstadoClip, { clave: ClaveTexto; chip: string }> = {
  trial: { clave: "v2.c2.estado_trial", chip: "chip" },
  publicado: { clave: "v2.c2.estado_publicado", chip: "chip ok" },
  revision: { clave: "v2.c2.estado_revision", chip: "chip aviso" },
  cambios: { clave: "v2.c2.estado_cambios", chip: "chip mal" },
};

function Red({ red }: { red: string | null }) {
  if (!red) return <span className="sub">—</span>;
  const [clase, corto] = RED[red] ?? ["ig", red.slice(0, 2).toUpperCase()];
  const nombre = NOMBRE_RED[red] ?? red;
  return <span className={`red ${clase} flex-none`} role="img" aria-label={nombre} title={nombre}>{corto}</span>;
}

/** Frase con los números en negrita, como la maqueta («Te faltan <b>2 clips</b> y <b>6 Trial Reels</b>…»). */
function ConNegritas({ plantilla, partes }: { plantilla: string; partes: Record<string, string> }) {
  return (
    <>
      {plantilla.split(/(\{\w+\})/).map((trozo, i) => {
        const m = /^\{(\w+)\}$/.exec(trozo);
        return m && m[1] in partes ? <b key={i}>{partes[m[1]]}</b> : trozo;
      })}
    </>
  );
}

function Meta({ rotulo, hecho, meta }: { rotulo: string; hecho: number; meta: number }) {
  const pct = meta > 0 ? Math.min(100, Math.round((hecho / meta) * 100)) : 100;
  return (
    <div className="tarjeta vidrio kpi">
      <div className="titulo-seccion">{rotulo}</div>
      <b>
        {hecho} / {meta}
      </b>
      <div className={`prog ${pct < 100 ? "aviso" : "ok"}`} role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={rotulo}>
        <i style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

type Paso = { texto: string; hecho: boolean };

function Pasos({ pasos, etiqueta }: { pasos: Paso[]; etiqueta: string }) {
  const va = pasos.findIndex((p) => !p.hecho);
  return (
    <ol className="pasos" aria-label={etiqueta}>
      {pasos.map((p, i) => (
        <li key={p.texto} className={`paso${p.hecho ? " hecho" : i === va ? " va" : ""}`} aria-current={i === va ? "step" : undefined}>
          <i aria-hidden="true">{p.hecho ? <Check className="i14" /> : i + 1}</i>
          {p.texto}
        </li>
      ))}
    </ol>
  );
}

export function HoyClipperVista({ datos }: { datos: DatosHoyClipper }) {
  const { t, idioma } = useIdioma();
  const { metas, mes, estado } = datos;
  const faltanClips = Math.max(0, metas.meta_clips - metas.clips);
  const faltanTrials = Math.max(0, metas.meta_trials - metas.trials);
  const clips = t("v2.c2.n_clips", { n: faltanClips });
  const trials = t("v2.c2.n_trials", { n: faltanTrials });
  const variacion = mes.vistas_anterior > 0 ? Math.round(((mes.vistas - mes.vistas_anterior) / mes.vistas_anterior) * 100) : null;
  const conCheck = estado.en_prueba === false;
  const pasos: Paso[] = [
    { texto: t(estado.onboarding_hecho ? "v2.c2.paso_onboarding" : "v2.c2.paso_onboarding_falta"), hecho: estado.onboarding_hecho },
    { texto: estado.cuentas ? t("v2.c2.paso_cuentas", { n: estado.cuentas }) : t("v2.c2.paso_cuentas_0"), hecho: estado.cuentas > 0 },
    { texto: t("v2.c2.paso_aprobados", { n: numero(estado.aprobados, idioma) }), hecho: conCheck },
    { texto: t("v2.c2.paso_check"), hecho: conCheck },
  ];

  return (
    <>
      {(faltanClips > 0 || faltanTrials > 0) && (
        <div className="alerta flex-wrap" role="status">
          <TriangleAlert aria-hidden="true" className="size-5 flex-none" />
          <span className="min-w-0 flex-1">
            {faltanClips > 0 && faltanTrials > 0 ? (
              <ConNegritas plantilla={t("v2.c2.faltan_los_dos")} partes={{ clips, trials }} />
            ) : (
              <ConNegritas plantilla={t("v2.c2.faltan_solo")} partes={{ que: faltanClips > 0 ? clips : trials }} />
            )}
          </span>
          <Link href="/versiones" className="btn btn-primario btn-peq">
            <Clapperboard aria-hidden="true" />
            {t("v2.c2.editar_ahora")}
          </Link>
        </div>
      )}
      <div className="rejilla g4">
        <Meta rotulo={t("v2.c2.clips_hoy", { n: metas.meta_clips })} hecho={metas.clips} meta={metas.meta_clips} />
        <Meta rotulo={t("v2.c2.trials_hoy", { n: metas.meta_trials })} hecho={metas.trials} meta={metas.meta_trials} />
        <Kpi
          icono={Eye}
          rotulo={t("v2.c2.vistas_mes")}
          valor={numero(mes.vistas, idioma)}
          nota={variacion === null ? t("v2.c2.sin_mes_pasado") : t("v2.c2.vs_mes_pasado", { signo: variacion > 0 ? "+" : variacion < 0 ? "−" : "", n: Math.abs(variacion) })}
          tono={variacion === null ? undefined : variacion < 0 ? "mal" : "ok"}
        />
        <Kpi icono={Wallet} rotulo={t("v2.c2.cobrar_mes")} valor={dinero(mes.importe, idioma)} nota={t("v2.c2.tarifa", { dinero: dinero(mes.tarifa, idioma) })} />
      </div>
      <div className="rejilla g2">
        <section className="tarjeta vidrio" aria-labelledby="hoy-estado">
          <h3 id="hoy-estado">{t("v2.c2.tu_estado")}</h3>
          <p className="sub mb-3.5 mt-1">
            <span className={`chip ${conCheck ? "ok" : "aviso"}`}>{t(conCheck ? "v2.c2.con_check" : "v2.c2.en_prueba")}</span>{" "}
            {t(conCheck ? "v2.c2.con_check_sub" : "v2.c2.en_prueba_sub")}
          </p>
          <Pasos pasos={pasos} etiqueta={t("v2.c2.pasos")} />
        </section>
        <section className="tarjeta vidrio" aria-labelledby="hoy-ultimos">
          <h3 id="hoy-ultimos">{t("v2.c2.ultimos")}</h3>
          {datos.clips.length === 0 ? (
            <p className="sub mt-1.5">{t("v2.c2.ultimos_vacio")}</p>
          ) : (
            <div className="relative overflow-x-auto">
              <table>
                <thead className="sr-only">
                  <tr>
                    <th scope="col">{t("v2.c2.col_clip")}</th>
                    <th scope="col">{t("v2.c2.col_red")}</th>
                    <th scope="col">{t("v2.c2.col_estado")}</th>
                    <th scope="col">{t("v2.c2.col_vistas")}</th>
                  </tr>
                </thead>
                <tbody>
                  {datos.clips.map((c) => {
                    const nombre = c.titulo ?? (c.cuenta ? `@${c.cuenta}` : "—");
                    return (
                      <tr key={c.id}>
                        {/* D1: una línea con «…» (como la maqueta) que ocupa lo que sobra; partida letra a letra quedaba en 3 líneas en 375 px. */}
                        <td className="w-full max-w-0 truncate" title={nombre}>{nombre}</td>
                        <td><Red red={c.red} /></td>
                        <td><span className={ESTADO[c.estado].chip}>{t(ESTADO[c.estado].clave)}</span></td>
                        <td className="whitespace-nowrap text-right">{c.vistas === null ? "—" : numero(c.vistas, idioma)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </>
  );
}

/** Pantalla (19-dic, opción A): arriba los bloques de hoy del Inicio nuevo con sus cuentas asignadas; debajo, lo de siempre. */
export function HoyClipper() {
  return (
    <>
      <InicioHoyCentral />
      <HoyClipperDatos />
    </>
  );
}

/** Lee GET /api/central/hoy con la zona del navegador; sin sesión, a la entrada; si falla, aviso con Reintentar. */
function HoyClipperDatos() {
  const { t } = useIdioma();
  const router = useRouter();
  const falloRed = useFalloRed();
  const [datos, setDatos] = useState<DatosHoyClipper | null>(null);
  const [error, setError] = useState<ErrorApi | null>(null);
  const [vuelta, setVuelta] = useState(0);
  const reintentar = useCallback(() => {
    setError(null);
    setDatos(null);
    setVuelta((n) => n + 1);
  }, []);

  useEffect(() => {
    let vivo = true;
    const zona = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
    void (async () => {
      const r = await llamar<DatosHoyClipper>(`/api/central/hoy?zona=${encodeURIComponent(zona)}`);
      if (!vivo) return;
      if (r.error) {
        if (r.estado === 401) return router.replace("/bienvenida");
        return setError(r.error);
      }
      setDatos(r.datos);
    })();
    return () => {
      vivo = false;
    };
  }, [router, vuelta]);

  if (error)
    return (
      <div role="alert" className="aviso-caja flex flex-wrap items-center gap-3">
        <span className="flex-1">{falloRed(error, error.mensaje || t("v2.c2.error")).texto}</span>
        <BotonReintentar alPulsar={reintentar} />
      </div>
    );
  if (!datos)
    return (
      <div aria-busy="true" aria-label={t("app.cargando")} className="contents">
        <div className="esqueleto h-[50px]" />
        <div className="rejilla g4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="esqueleto h-[118px]" />
          ))}
        </div>
        <div className="esqueleto h-[260px]" />
      </div>
    );
  return <HoyClipperVista datos={datos} />;
}
