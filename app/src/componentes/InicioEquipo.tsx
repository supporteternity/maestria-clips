"use client";
// Inicio por rol en modo central (F5a, V2-FR-041), como V.inicio de docs/maqueta-v2.html: 8 KPIs y los filtros Resumen,
// Por plataforma, Por clipper, Por cuenta y Objetivos. Los números los da el central (GET /api/central/panel) con la RLS
// del rol: el clipper ve lo suyo y el usuario todo su cliente, en solo lectura. En modo local sigue Inicio.tsx (v1).
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Eye, FlaskConical, Flame, Heart, MessageCircle, Share2, Sparkles, Upload, Clapperboard, Users, type LucideIcon } from "lucide-react";
import { llamar } from "@/lib/llamar";
import type { ErrorApi } from "@/lib/errores-ui";
import type { ClaveTexto } from "@/i18n/textos";
import type { Rol } from "@/lib/central/tipos";
import type { Panel, FilaDesglose } from "@/lib/central/panel";
import { puede } from "@/lib/permisos";
import { numero } from "@/lib/formato-graficos";
import { useIdioma } from "./Idioma";
import { BotonReintentar, useFalloRed } from "./Conexion";

export type DatosPanel = Panel & { rol: Rol | null };
export type Filtro = "resumen" | "plataforma" | "clipper" | "cuenta" | "objetivos";

const FILTROS: { id: Filtro; clave: ClaveTexto }[] = [
  { id: "resumen", clave: "v2.f5a.filtro_resumen" },
  { id: "plataforma", clave: "v2.f5a.filtro_plataforma" },
  { id: "clipper", clave: "v2.f5a.filtro_clipper" },
  { id: "cuenta", clave: "v2.f5a.filtro_cuenta" },
  { id: "objetivos", clave: "v2.f5a.filtro_objetivos" },
];

const REDES: Record<string, ClaveTexto> = {
  instagram: "v2.f5a.red_instagram",
  tiktok: "v2.f5a.red_tiktok",
  youtube: "v2.f5a.red_youtube",
  facebook: "v2.f5a.red_facebook",
};
const TIPOS: Record<string, ClaveTexto> = {
  trial: "v2.f5a.tipo_trial",
  feed: "v2.f5a.tipo_feed",
  carrusel: "v2.f5a.tipo_carrusel",
  fijado: "v2.f5a.tipo_fijado",
};

/** Nombre visible de una red (o el texto tal cual si no se conoce). */
export function useNombres() {
  const { t } = useIdioma();
  return {
    red: (r: string | null) => (r ? (REDES[r] ? t(REDES[r]) : r) : "—"),
    tipo: (x: string | null) => (x ? (TIPOS[x] ? t(TIPOS[x]) : x) : "—"),
  };
}

function Kpi({ icono: Icono, rotulo, valor }: { icono: LucideIcon; rotulo: string; valor: string }) {
  return (
    <div className="tarjeta vidrio kpi">
      <div className="rotulo">
        <span className="ico"><Icono aria-hidden="true" /></span>
        {rotulo}
      </div>
      <b>{valor}</b>
    </div>
  );
}

/** Tabla de los que pegan (también la usa Contenido publicado). */
export function TablaPegando({ filas, umbral }: { filas: FilaDesglose[]; umbral: number }) {
  const { t, idioma } = useIdioma();
  const nombres = useNombres();
  if (!filas.length) return <p className="sub">{t("v2.f5a.pegando_vacio", { n: numero(umbral, idioma) })}</p>;
  return (
    <div className="overflow-x-auto">
      <table>
        <thead>
          <tr>
            <th scope="col">{t("v2.f5a.col_cuenta")}</th>
            <th scope="col">{t("v2.f5a.col_tipo")}</th>
            <th scope="col">{t("v2.f5a.col_vistas")}</th>
            <th scope="col">{t("v2.f5a.col_likes")}</th>
          </tr>
        </thead>
        <tbody>
          {filas.map((f) => (
            <tr key={f.clave}>
              <td>
                <b>@{f.nombre}</b> <span className="sub">{nombres.red(f.red)}</span>
              </td>
              <td><span className="chip">{nombres.tipo(f.tipo)}</span></td>
              <td>{numero(f.vistas, idioma)}</td>
              <td>{numero(f.likes, idioma)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function TablaDesglose({ filas, columna, nombre }: { filas: FilaDesglose[]; columna: ClaveTexto; nombre: (f: FilaDesglose) => string }) {
  const { t, idioma } = useIdioma();
  if (!filas.length) return <p className="sub">{t("v2.f5a.desglose_vacio")}</p>;
  return (
    <div className="overflow-x-auto">
      <table>
        <thead>
          <tr>
            <th scope="col">{t(columna)}</th>
            <th scope="col">{t("v2.f5a.col_publicados")}</th>
            <th scope="col">{t("v2.f5a.col_vistas")}</th>
            <th scope="col">{t("v2.f5a.col_likes")}</th>
            <th scope="col">{t("v2.f5a.col_comentarios")}</th>
            <th scope="col">{t("v2.f5a.col_compartidos")}</th>
          </tr>
        </thead>
        <tbody>
          {filas.map((f) => (
            <tr key={f.clave}>
              <td><b>{nombre(f)}</b></td>
              <td>{numero(f.publicados, idioma)}</td>
              <td>{numero(f.vistas, idioma)}</td>
              <td>{numero(f.likes, idioma)}</td>
              <td>{numero(f.comentarios, idioma)}</td>
              <td>{numero(f.compartidos, idioma)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Objetivo({ rotulo, hecho, meta }: { rotulo: string; hecho: number; meta: number }) {
  const pct = meta > 0 ? Math.min(100, Math.round((hecho / meta) * 100)) : 0;
  return (
    <div className="tarjeta vidrio kpi">
      <div className="titulo-seccion">{rotulo}</div>
      <b>
        {hecho} / {meta}
      </b>
      <div className={`prog${pct < 100 ? " aviso" : ""}`} role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={rotulo}>
        <i style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

export function InicioEquipoVista({ datos, filtroInicial = "resumen" }: { datos: DatosPanel; filtroInicial?: Filtro }) {
  const { t, idioma } = useIdioma();
  const nombres = useNombres();
  const [filtro, setFiltro] = useState<Filtro>(filtroInicial);
  const { kpis: k, rol } = datos;
  const soloLectura = !puede(rol, "editar");
  const num = (v: number) => numero(v, idioma);
  const tarjetas: { icono: LucideIcon; rotulo: string; valor: string }[] = [
    { icono: Upload, rotulo: t("v2.f5a.kpi_subidos"), valor: num(k.subidos) },
    { icono: Clapperboard, rotulo: t("v2.f5a.kpi_editados"), valor: num(k.editados) },
    { icono: Flame, rotulo: t("v2.f5a.kpi_pegando", { n: num(datos.umbral_pegando) }), valor: num(k.pegando) },
    { icono: Eye, rotulo: t("v2.f5a.kpi_vistas"), valor: num(k.vistas) },
    { icono: Heart, rotulo: t("v2.f5a.kpi_likes"), valor: num(k.likes) },
    { icono: MessageCircle, rotulo: t("v2.f5a.kpi_comentarios"), valor: num(k.comentarios) },
    { icono: Share2, rotulo: t("v2.f5a.kpi_compartidos"), valor: num(k.compartidos) },
    { icono: Users, rotulo: t("v2.f5a.kpi_cuentas"), valor: num(k.cuentas_activas) },
  ];

  return (
    <>
      {soloLectura && (
        <div className="aviso-ro" role="note">
          <Eye aria-hidden="true" className="size-4" />
          {t("v2.f5a.solo_lectura_inicio")}
        </div>
      )}
      <div className="tarjeta vidrio !pt-1 !pb-3.5">
        <div className="fila items-end">
          <div className="subrayadas !border-b-0" role="tablist" aria-label={t("v2.f5a.filtros")}>
            {FILTROS.map((f) => (
              <button
                key={f.id}
                type="button"
                role="tab"
                aria-selected={filtro === f.id}
                aria-controls="inicio-equipo-panel"
                id={`inicio-equipo-${f.id}`}
                onClick={() => setFiltro(f.id)}
              >
                {t(f.clave)}
              </button>
            ))}
          </div>
          <span className="sp" />
          <p className="sub">{t("v2.f5a.fuente")}</p>
        </div>
      </div>
      <div className="rejilla g4">
        {tarjetas.map((x) => (
          <Kpi key={x.rotulo} {...x} />
        ))}
      </div>
      <div id="inicio-equipo-panel" role="tabpanel" aria-labelledby={`inicio-equipo-${filtro}`} className="contents">
        {filtro === "resumen" && (
          <div className="rejilla g2">
            <section className="tarjeta vidrio" aria-labelledby="inicio-equipo-pegando">
              <h3 id="inicio-equipo-pegando" className="mb-1.5">{t("v2.f5a.pegando_titulo")}</h3>
              <TablaPegando filas={datos.pegando} umbral={datos.umbral_pegando} />
            </section>
            <section className="tarjeta vidrio" aria-labelledby="inicio-equipo-red">
              <h3 id="inicio-equipo-red" className="mb-1.5">{t("v2.f5a.por_red_titulo")}</h3>
              <TablaDesglose filas={datos.por_red} columna="v2.f5a.col_red" nombre={(f) => nombres.red(f.clave)} />
            </section>
          </div>
        )}
        {filtro === "plataforma" && (
          <section className="tarjeta vidrio">
            <h3 className="mb-1.5">{t("v2.f5a.por_red_titulo")}</h3>
            <TablaDesglose filas={datos.por_red} columna="v2.f5a.col_red" nombre={(f) => nombres.red(f.clave)} />
          </section>
        )}
        {filtro === "clipper" && (
          <section className="tarjeta vidrio">
            <h3 className="mb-1.5">{t("v2.f5a.por_clipper_titulo")}</h3>
            <TablaDesglose filas={datos.por_clipper} columna="v2.f5a.col_clipper" nombre={(f) => f.nombre} />
          </section>
        )}
        {filtro === "cuenta" && (
          <section className="tarjeta vidrio">
            <h3 className="mb-1.5">{t("v2.f5a.por_cuenta_titulo")}</h3>
            <TablaDesglose filas={datos.por_cuenta} columna="v2.f5a.col_cuenta" nombre={(f) => `@${f.nombre} · ${nombres.red(f.red)}`} />
          </section>
        )}
        {filtro === "objetivos" && (
          <section aria-label={t("v2.f5a.objetivos_titulo")} className="rejilla g2">
            <Objetivo rotulo={t("v2.f5a.objetivo_clips", { n: datos.objetivos.meta_clips_dia })} hecho={datos.objetivos.clips_hoy} meta={datos.objetivos.meta_clips_dia} />
            <Objetivo rotulo={t("v2.f5a.objetivo_trials", { n: datos.objetivos.meta_trials_dia })} hecho={datos.objetivos.trials_hoy} meta={datos.objetivos.meta_trials_dia} />
          </section>
        )}
      </div>
      <div className="fila">
        {!soloLectura && (
          <Link href="/versiones" className="btn btn-primario">
            <Sparkles aria-hidden="true" />
            {t("v2.f5a.crear_versiones")}
          </Link>
        )}
        <Link href={soloLectura ? "/publicado" : "/trials"} className="btn btn-borde">
          <FlaskConical aria-hidden="true" />
          {t("v2.f5a.ver_trials")}
        </Link>
      </div>
    </>
  );
}

/** Pantalla: lee GET /api/central/panel y la pinta; sin sesión, a la entrada; si falla, aviso con Reintentar. */
export function InicioEquipo() {
  const { t } = useIdioma();
  const router = useRouter();
  const falloRed = useFalloRed();
  const [datos, setDatos] = useState<DatosPanel | null>(null);
  const [error, setError] = useState<ErrorApi | null>(null);
  const [vuelta, setVuelta] = useState(0);
  const reintentar = useCallback(() => {
    setError(null);
    setDatos(null);
    setVuelta((n) => n + 1);
  }, []);

  useEffect(() => {
    let vivo = true;
    void (async () => {
      const r = await llamar<DatosPanel>("/api/central/panel");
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
        <span className="flex-1">{falloRed(error, error.mensaje || t("v2.f5a.error")).texto}</span>
        <BotonReintentar alPulsar={reintentar} />
      </div>
    );
  if (!datos)
    return (
      <div aria-busy="true" aria-label={t("app.cargando")} className="contents">
        <div className="esqueleto h-[70px]" />
        <div className="rejilla g4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="esqueleto h-[118px]" />
          ))}
        </div>
        <div className="esqueleto h-[260px]" />
      </div>
    );
  return <InicioEquipoVista datos={datos} />;
}
