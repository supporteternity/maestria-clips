"use client";
// Competencia visual (diseño 2026-12-18 §1.6–1.7, T10): ficha de un reel de la competencia con tres botones.
// «Gancho para mí» y «Guion completo» usan POST /api/videos-competencia/:id/contenido(/vista-previa) y «Clonar edición»
// …/clonar(/vista-previa). La caja de gasto (CConfirmarGasto) solo sale si la vista previa trae coste > 0.
// Pantalla completa en móvil, panel lateral en escritorio; Esc cierra y devuelve el foco (useVentanaModal).
// Front fácil (plan 2026-12-20 §2b): tres opciones grandes con el nombre de lo que sale (guion, estilo, gancho); el guion
// hecho abre /guiones?guion=<id> solo.
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Copy, ExternalLink, FileText, Palette, X, Zap } from "lucide-react";
import { llamar } from "@/lib/llamar";
import type { ErrorApi } from "@/lib/errores-ui";
import type { VideoCompetencia } from "@/lib/competencia";
import type { EstiloLista } from "@/lib/edicion-ui";
import type { TrabajoVisto } from "@/lib/seguir-trabajo";
import { errorDeResultado, etiquetaViralidad, urlIncrustada, vecesCorto } from "@/lib/pantallas-b";
import { duracionPista } from "@/lib/musica-ui";
import { numero } from "@/lib/formato-graficos";
import type { ClaveTexto } from "@/i18n/textos";
import { CConfirmarGasto } from "./CConfirmarGasto";
import { EOrigenEstilo } from "./EOrigenEstilo";
import { sinMuestra } from "./EEstilos";
import { SeguirTrabajo } from "./SeguirTrabajo";
import { useIdioma } from "./Idioma";
import { useVentanaModal } from "./useVentanaModal";
import { primeraFrase } from "./CTarjetaReel";

type Accion = "gancho" | "guion" | "clonar";

interface VistaPrevia {
  coste_creditos: number;
  que_pasara?: string;
  que_pasara_en?: string;
  avisos?: string[];
  avisos_en?: string[];
  token_confirmacion?: string;
  requiere_confirmacion_extra?: boolean;
  quedan?: number | null;
  nombre?: string;
  carpeta?: string;
  ya_clonado?: { estilo_id: string };
}

interface Pendiente {
  accion: Accion;
  vp: VistaPrevia;
  gancho?: string;
}

const CHIP = { viral: "morado", bueno: "ok", normal: "gris" } as const;
const RED = { instagram: ["ig", "IG"], tiktok: ["tt", "TT"] } as const;
/** Cada cuánto se vuelve a leer el estilo clonado mientras su prueba con tu vídeo está en marcha. */
const ESPERA_PRUEBA_MS = 3000;

/** `empezarGuion` (mejoras 19-dic): se abre desde una sugerencia de «Tú contra ellos» y pide «Guion completo» al montar. */
export function CFichaReel({ video, alCerrar, empezarGuion = false }: { video: VideoCompetencia; alCerrar: () => void; empezarGuion?: boolean }) {
  const { t, idioma } = useIdioma();
  const router = useRouter();
  const [pendiente, setPendiente] = useState<Pendiente | null>(null);
  // Esc con la caja de gasto abierta solo cierra la caja (la caja escucha Esc por su cuenta).
  const modal = useVentanaModal<HTMLDivElement>(() => {
    if (!pendiente) alCerrar();
  });
  const cerrarRef = useRef<HTMLButtonElement>(null);
  const resultado = useRef<HTMLDivElement>(null);
  const aviso = useRef<HTMLDivElement>(null);
  useEffect(() => cerrarRef.current?.focus(), []);

  const [ocupado, setOcupado] = useState<Accion | null>(null);
  const [fallo, setFallo] = useState<{ texto: string; marca?: boolean; clave?: boolean } | null>(null);
  const [sinPermiso, setSinPermiso] = useState(false);
  const [gancho, setGancho] = useState<{ gancho: string; tipo: string } | null>(null);
  const [copiado, setCopiado] = useState<boolean | "fallo">(false);
  const [guion, setGuion] = useState<{ trabajo: string; fin?: TrabajoVisto } | null>(null);
  const [clon, setClon] = useState<{ estilo_id: string; trabajo?: string; fin?: TrabajoVisto; ya?: boolean } | null>(
    video.estilo_id ? { estilo_id: video.estilo_id, ya: true } : null,
  );
  const [estilo, setEstilo] = useState<EstiloLista | null>(null);
  const [fotoRota, setFotoRota] = useState(false);

  const idAviso = `aviso-ficha-${video.id}`;
  const raiz = `/api/videos-competencia/${encodeURIComponent(video.id)}`;
  const ruta = (accion: Accion) => (accion === "clonar" ? `${raiz}/clonar` : `${raiz}/contenido`);

  function mostrarError(accion: Accion, e: ErrorApi, estado: number) {
    setOcupado(null);
    if (accion === "clonar" && estado === 403) return setSinPermiso(true);
    if (e.codigo === "sin_branding") return setFallo({ texto: t("b.comp2.sin_marca"), marca: true });
    if (e.codigo === "sin_clave") return setFallo({ texto: e.mensaje, clave: true });
    setFallo({ texto: e.codigo === "error_red" ? t("app.error_red") : e.mensaje });
  }

  async function pedir(accion: Accion, conGancho?: string) {
    setFallo(null);
    setOcupado(accion);
    const vp = await llamar<VistaPrevia>(`${ruta(accion)}/vista-previa`, { metodo: "POST", cuerpo: accion === "clonar" ? {} : { accion } });
    if (vp.error) return mostrarError(accion, vp.error, vp.estado);
    if (vp.datos.ya_clonado) {
      setOcupado(null);
      return setClon({ estilo_id: vp.datos.ya_clonado.estilo_id, ya: true });
    }
    if (vp.datos.coste_creditos > 0) {
      setOcupado(null);
      return setPendiente({ accion, vp: vp.datos, gancho: conGancho });
    }
    await ejecutar(accion, {}, conGancho);
  }

  async function ejecutar(accion: Accion, confirmacion: Record<string, unknown>, conGancho?: string) {
    setOcupado(accion);
    const cuerpo = accion === "clonar" ? confirmacion : { accion, ...(conGancho ? { gancho: conGancho } : {}), ...confirmacion };
    const r = await llamar<{ gancho?: string; tipo?: string; trabajo_id?: string; estilo_id?: string }>(ruta(accion), { metodo: "POST", cuerpo });
    if (r.error) return mostrarError(accion, r.error, r.estado);
    setOcupado(null);
    if (accion === "gancho") {
      setCopiado(false);
      setGancho({ gancho: r.datos.gancho ?? "", tipo: r.datos.tipo ?? "otro" });
    } else if (accion === "guion") setGuion({ trabajo: r.datos.trabajo_id ?? "" });
    else setClon({ estilo_id: r.datos.estilo_id ?? "", trabajo: r.datos.trabajo_id });
  }

  function confirmar(tope: boolean) {
    if (!pendiente) return;
    setPendiente(null);
    modal.current?.focus(); // el «Sí» desaparece: el foco no puede salirse de la ficha
    const c = { confirmar: true, token_confirmacion: pendiente.vp.token_confirmacion, ...(tope ? { confirmar_tope: true } : {}) };
    void ejecutar(pendiente.accion, c, pendiente.gancho);
  }

  // Un resultado nuevo (guion hecho, clon en borrador o validado, fallo) queda debajo del borde: se trae a la vista.
  useEffect(() => {
    if (guion?.fin || clon?.fin || estilo) resultado.current?.scrollIntoView({ block: "nearest" });
  }, [guion?.fin, clon?.fin, estilo]);
  useEffect(() => {
    if (fallo) aviso.current?.scrollIntoView({ block: "nearest" });
  }, [fallo]);

  // Clon terminado: se lee su estilo hasta que la prueba con tu vídeo acabe (validado o roto) o se vea que no tiene muestra.
  const clonHecho = clon?.fin?.estado === "hecho";
  useEffect(() => {
    if (!clon || !clonHecho) return;
    let vivo = true;
    let reloj: ReturnType<typeof setTimeout> | undefined;
    const leer = async () => {
      const r = await llamar<{ estilos: EstiloLista[] }>("/api/estilos");
      if (!vivo) return;
      const e = r.datos?.estilos.find((x) => x.id === clon.estilo_id) ?? null;
      setEstilo(e);
      // shortcut: se sondea GET /api/estilos porque el trabajo de validación no devuelve su id; si lo diera, seguirlo.
      if (!e || (e.estado !== "validado" && e.estado !== "roto" && !sinMuestra(e))) reloj = setTimeout(() => void leer(), ESPERA_PRUEBA_MS);
    };
    void leer();
    return () => {
      vivo = false;
      clearTimeout(reloj);
    };
  }, [clon, clonHecho]);

  async function copiar() {
    if (!gancho) return;
    // «Copiado» solo si el portapapeles lo aceptó; sin permiso o sin portapapeles, se dice.
    try {
      if (!navigator.clipboard) throw new Error("sin portapapeles");
      await navigator.clipboard.writeText(gancho.gancho);
      setCopiado(true);
    } catch {
      setCopiado("fallo");
    }
  }

  const empezado = useRef(false);
  useEffect(() => {
    if (!empezarGuion || empezado.current) return;
    empezado.current = true;
    void pedir("guion");
    // Solo una vez al abrir: pedir cambia en cada render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [empezarGuion]);

  const etiqueta = etiquetaViralidad(video.veces_sobre_media);
  const incrustada = urlIncrustada(video.red, video.url);
  const [claseRed, letrasRed] = RED[video.red];
  const enEstilos = (id: string) => `/estilos?estilo=${encodeURIComponent(id)}`;
  const quedaGasto = pendiente ? (idioma === "en" ? pendiente.vp.avisos_en : pendiente.vp.avisos) ?? [] : [];
  const fecha = video.publicado_en ? new Date(video.publicado_en) : null;
  const cifras = [
    video.vistas !== null ? t("b.comp2.vistas", { n: numero(video.vistas, idioma) }) : null,
    video.veces_sobre_media !== null ? vecesCorto(video.veces_sobre_media, idioma) : null,
    video.duracion_s !== null ? duracionPista(video.duracion_s) : null,
    fecha && !Number.isNaN(fecha.getTime()) ? fecha.toLocaleDateString(idioma === "en" ? "en-GB" : "es-ES", { dateStyle: "medium" }) : null,
  ].filter(Boolean);

  const BOTONES: { accion: Accion; titulo: ClaveTexto; sub: ClaveTexto; icono: typeof FileText }[] = [
    { accion: "guion", titulo: "com.op_guion", sub: "com.op_guion_sub", icono: FileText },
    { accion: "clonar", titulo: "com.op_estilo", sub: "com.op_estilo_sub", icono: Palette },
    { accion: "gancho", titulo: "com.op_gancho", sub: "com.op_gancho_sub", icono: Zap },
  ];
  const aGuiones = (fin: TrabajoVisto) => `/guiones?guion=${encodeURIComponent(String((fin.resultado as { guion_id?: string } | null)?.guion_id ?? ""))}`;

  // En un portal: el vidrio (backdrop-filter) de la galería encerraría la capa «fixed» dentro de ella.
  return createPortal(
    <div className="capa !p-0 sm:!justify-end" onClick={(e) => e.target === e.currentTarget && !pendiente && alCerrar()}>
      <div
        ref={modal}
        tabIndex={-1}
        className="ventana flex !h-full !max-h-none !w-full flex-col gap-4 !rounded-none sm:!w-[440px] sm:!rounded-l-[24px]"
        role="dialog"
        aria-modal="true"
        aria-labelledby="ficha-reel-titulo"
      >
        <h2 id="ficha-reel-titulo">
          <span className={`red ${claseRed}`} aria-hidden="true">{letrasRed}</span>
          <span className="min-w-0 [overflow-wrap:anywhere]">{t("b.comp2.ficha", { usuario: video.usuario })}</span>
          <button ref={cerrarRef} type="button" className="ml-auto grid h-11 w-11 flex-none place-items-center rounded-full border border-[var(--borde-fuerte)]" aria-label={t("b.comp2.cerrar")} onClick={alCerrar}>
            <X aria-hidden="true" className="!h-3.5 !w-3.5" />
          </button>
        </h2>

        {/* El reproductor de Instagram pide al menos 326 px de ancho y lleva cabecera y pie: más ancho y más alto que la imagen. */}
        <div className={`relative mx-auto w-full flex-none overflow-hidden rounded-2xl vidrio ${incrustada ? "h-[620px] max-w-[340px]" : "aspect-[9/16] max-w-[200px]"}`}>
          {incrustada ? (
            // El reproductor de la red: si no carga (sin red, reel borrado), la propia red lo dice dentro; el enlace sigue debajo.
            <iframe src={incrustada} title={t("b.comp2.reproductor", { usuario: video.usuario })} loading="lazy" allow="encrypted-media; picture-in-picture; fullscreen" className="h-full w-full border-0 bg-black" />
          ) : video.fotograma_url && !fotoRota ? (
            <img src={video.fotograma_url} alt={t("b.comp2.alt_gancho", { usuario: video.usuario })} className="h-full w-full object-cover" onError={() => setFotoRota(true)} />
          ) : (
            <div data-sin-foto className="grid h-full place-content-center justify-items-center gap-2 p-4 text-center text-white" style={{ background: "linear-gradient(170deg, #c9d7fb, #7d9ff0 55%, #2b59d1)" }}>
              <span className={`red ${claseRed} !h-14 !w-14 !rounded-2xl !text-lg`} aria-hidden="true">{letrasRed}</span>
              {primeraFrase(video.texto) && <span className="font-bold [overflow-wrap:anywhere]">{primeraFrase(video.texto)}</span>}
              <span className="text-[12px] opacity-85">@{video.usuario}</span>
            </div>
          )}
          {etiqueta && !incrustada && <span className={`chip ${CHIP[etiqueta]} absolute left-2 top-2`}>{t(`b.comp2.${etiqueta}`)}</span>}
        </div>

        {cifras.length > 0 && <p className="sub text-center tabular-nums">{etiqueta && incrustada ? <span className={`chip ${CHIP[etiqueta]} mr-2`}>{t(`b.comp2.${etiqueta}`)}</span> : null}{cifras.join(" · ")}</p>}
        {video.veces_sobre_media !== null && <p className="sub text-center text-[12px]">{t("b.comp2.veces_ayuda")}</p>}
        {video.texto && <p className="line-clamp-2 flex-none [overflow-wrap:anywhere]">{video.texto}</p>}
        <a href={video.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 self-start underline">
          {t(video.red === "tiktok" ? "b.comp2.ver_tiktok" : "b.comp2.ver_instagram")}
          <ExternalLink className="i14" aria-hidden="true" />
        </a>

        <div className="flex flex-col gap-2">
          <h3 className="text-base font-bold">{t("com.que_hacer")}</h3>
          {BOTONES.map(({ accion, titulo, sub, icono: Icono }) => {
            if (accion === "clonar" && (sinPermiso || clon?.ya)) return null;
            return (
              <button
                key={accion}
                type="button"
                className="opcion whitespace-normal"
                disabled={ocupado !== null || !!pendiente || !!fallo?.clave}
                aria-describedby={fallo?.clave ? idAviso : undefined}
                data-accion-ficha={accion}
                onClick={() => void pedir(accion)}
              >
                <span className="icono"><Icono aria-hidden="true" /></span>
                <span className="min-w-0">
                  <b>{ocupado === accion ? t("b.comp2.pensando") : t(titulo)}</b>
                  <small>{t(sub)}</small>
                </span>
              </button>
            );
          })}
          {sinPermiso && <p className="sub">{t("b.comp2.pide_admin")}</p>}
        </div>

        {pendiente && (
          <CConfirmarGasto
            titulo={pendiente.vp.nombre ? t("b.comp2.clon_nombre", { nombre: pendiente.vp.nombre, carpeta: pendiente.vp.carpeta ?? "" }) : t(BOTONES.find((b) => b.accion === pendiente.accion)!.titulo)}
            coste={pendiente.vp.coste_creditos}
            avisos={quedaGasto}
            queHara={(idioma === "en" ? pendiente.vp.que_pasara_en : pendiente.vp.que_pasara) ?? undefined}
            requiereExtra={!!pendiente.vp.requiere_confirmacion_extra}
            quedan={pendiente.vp.quedan}
            alConfirmar={confirmar}
            alCancelar={() => setPendiente(null)}
            volverA={() => document.querySelector<HTMLElement>(`[data-accion-ficha="${pendiente.accion}"]`)}
          />
        )}

        {fallo && (
          <div ref={aviso} role="alert" id={idAviso} className="aviso-caja flex flex-wrap items-center gap-3">
            <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{fallo.texto}</span>
            {fallo.marca && <Link className="btn btn-borde" href="/marca">{t("b.comp2.ir_marca")}</Link>}
            {fallo.clave && <Link className="btn btn-borde" href="/ajustes">{t("b.comp2.sin_clave_enlace")}</Link>}
          </div>
        )}

        {gancho && (
          <div className="vidrio tarjeta flex flex-col gap-2">
            <span className="chip morado self-start">{t(`gch.tipo.${gancho.tipo}` as ClaveTexto)}</span>
            <p className="text-xl font-bold [overflow-wrap:anywhere]">{gancho.gancho}</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn btn-borde btn-peq min-h-11" onClick={() => void copiar()}>
                <Copy className="i14" aria-hidden="true" />
                {copiado === true ? t("b.comp2.copiado") : t("b.comp2.copiar")}
              </button>
              <button type="button" className="btn btn-borde btn-peq min-h-11" disabled={ocupado !== null} onClick={() => void pedir("gancho")}>{t("b.comp2.otro")}</button>
              <button type="button" className="btn btn-primario btn-peq min-h-11" disabled={ocupado !== null} onClick={() => void pedir("guion", gancho.gancho)}>{t("b.comp2.guion_con_gancho")}</button>
            </div>
            {copiado === "fallo" && <p role="alert" className="aviso-caja">{t("b.comp2.no_copiado")}</p>}
          </div>
        )}

        <div ref={resultado} aria-live="polite" className="flex flex-col gap-4 empty:hidden">
        {guion && !guion.fin && (
          <SeguirTrabajo
            id={guion.trabajo}
            alTerminar={(fin) => {
              setGuion({ trabajo: guion.trabajo, fin });
              if (fin.estado === "hecho") router.push(aGuiones(fin));
            }}
          />
        )}
        {guion?.fin?.estado === "hecho" && (
          <Link className="btn btn-primario self-start" href={aGuiones(guion.fin)}>
            {t("b.comp2.abrir_guiones")}
          </Link>
        )}
        {guion?.fin && guion.fin.estado !== "hecho" && (
          <p role="alert" className="aviso-caja [overflow-wrap:anywhere]">{t("b.comp2.fallo", { error: errorDeResultado(guion.fin.resultado, idioma) ?? t("trabajo.fallido") })}</p>
        )}

        {clon?.ya && (
          <div className="vidrio tarjeta flex flex-wrap items-center gap-2">
            <span className="flex-1 font-semibold">{t("b.comp2.ya_clonado")}</span>
            <Link className="btn btn-borde btn-peq min-h-11" href={enEstilos(clon.estilo_id)}>{t("b.comp2.ver_estilo")}</Link>
          </div>
        )}
        {clon?.trabajo && !clon.fin && <SeguirTrabajo id={clon.trabajo} alTerminar={(fin) => setClon({ ...clon, fin })} />}
        {clon?.fin && clon.fin.estado !== "hecho" && (
          <p role="alert" className="aviso-caja [overflow-wrap:anywhere]">{t("b.comp2.fallo", { error: errorDeResultado(clon.fin.resultado, idioma) ?? t("trabajo.fallido") })}</p>
        )}
        {clon && clonHecho && (
          estilo?.estado === "validado" ? (
            <div className="vidrio tarjeta flex flex-col gap-2">
              <video src={`/api/estilos/${encodeURIComponent(clon.estilo_id)}/video`} controls playsInline aria-label={t("b.comp2.prueba")} className="mx-auto aspect-[9/16] w-full max-w-[260px] rounded-xl bg-black" />
              {estilo.origen && <EOrigenEstilo origen={estilo.origen} />}
              <Link className="btn btn-primario self-start" href={enEstilos(clon.estilo_id)}>{t("b.comp2.usar_estilo")}</Link>
            </div>
          ) : estilo && (sinMuestra(estilo) || estilo.estado === "roto") ? (
            <div className="vidrio tarjeta flex flex-col gap-2">
              <p>{t("b.comp2.borrador")}</p>
              <Link className="btn btn-borde btn-peq min-h-11 self-start" href={enEstilos(clon.estilo_id)}>{t("b.comp2.ver_estilo")}</Link>
            </div>
          ) : (
            <p role="status" className="sub">{t("b.comp2.paso_probando")}…</p>
          )
        )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
