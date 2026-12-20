"use client";
// F9 · pantalla Formación (V.formacion de la maqueta v2): lecciones a la izquierda; a la derecha, la elegida con su vídeo
// de Bunny (enlace pegado, la app nunca llama a Bunny), Resumen / Paso a paso / Mapa y «Marcar como vista».
// «Nueva lección» para superadmin, admin y admin de clippers. Datos: /api/central/formacion (la RLS del central manda).
// V2-FR-070 (R4): los mismos roles editan y borran (borrado lógico) cada lección; las de todos, solo el superadmin.
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronRight, Circle, CircleCheck, CirclePlay, ExternalLink, GraduationCap, Pencil, Plus, RotateCcw, Trash2, X } from "lucide-react";
import type { ClaveTexto } from "@/i18n/textos";
import { llamar } from "@/lib/llamar";
import { AvisoFallo, falloAvisable, type Fallo } from "./Estados";
import type { ErrorApi } from "@/lib/errores-ui";
import { PASOS_ONBOARDING, type DatosFormacion, type Leccion, type ProgresoOnboarding } from "@/app/api/central/formacion/tipos";
import { Pantalla } from "./Pantalla";
import { Esqueleto } from "./Logs";
import { BotonReintentar } from "./Conexion";
import { OnboardingV2 } from "./OnboardingV2";
import { useIdioma } from "./Idioma";
import { useVentanaModal } from "./useVentanaModal";

export const PESTANAS = ["resumen", "pasos", "mapa"] as const;
export type PestanaLeccion = (typeof PESTANAS)[number];

export const lineas = (texto: string): string[] => texto.split("\n").map((l) => l.trim()).filter(Boolean);

export interface FormLeccion {
  titulo: string;
  duracion: string;
  video_url: string;
  resumen: string;
  pasos: string;
  mapa: string;
  para_todos: boolean;
}

export function cuerpoLeccion(f: FormLeccion) {
  return {
    titulo: f.titulo.trim(),
    duracion: f.duracion.trim(),
    video_url: f.video_url.trim(),
    resumen: f.resumen.trim(),
    pasos: lineas(f.pasos),
    mapa: lineas(f.mapa),
    para_todos: f.para_todos,
  };
}

/** El formulario relleno con una lección (para «Editar»). */
export function formDeLeccion(l: Leccion): FormLeccion {
  return { titulo: l.titulo, duracion: l.duracion, video_url: l.video_url ?? "", resumen: l.resumen, pasos: l.pasos.join("\n"), mapa: l.mapa.join("\n"), para_todos: false };
}

/** ¿Puede este rol editar o borrar esta lección? Como la RLS (crea_lecciones): las de todos, solo el superadmin. */
const tocable = (d: DatosFormacion, l: Leccion) => d.puede_crear && (l.cliente_id !== null || d.rol === "superadmin");

const BOTON_LECCION = "flex w-full items-center gap-[9px] rounded-[10px] px-[10px] py-2 text-left text-[13.5px] text-[var(--texto-2)] hover:bg-[rgb(43_89_209/.07)]";
const BOTON_LECCION_ON = "!bg-[var(--primario-suave)] !text-[var(--primario)] font-semibold";

function Video({ leccion }: { leccion: Leccion }) {
  const { t } = useIdioma();
  const marco = "my-[14px] aspect-video overflow-hidden rounded-[18px]";
  if (leccion.video_embebido) {
    return (
      <div className={marco}>
        <iframe
          src={leccion.video_embebido}
          title={t("v2.f9.video_titulo", { titulo: leccion.titulo })}
          className="h-full w-full border-0"
          loading="lazy"
          referrerPolicy="strict-origin-when-cross-origin"
          sandbox="allow-scripts allow-same-origin allow-presentation"
          allow="accelerometer; gyroscope; encrypted-media; picture-in-picture; fullscreen"
          allowFullScreen
        />
      </div>
    );
  }
  return (
    <div className={`${marco} grid place-items-center text-white`} style={{ background: "linear-gradient(135deg,#0d1b46,#2b59d1)" }}>
      <div className="text-center">
        <CirclePlay aria-hidden="true" className="mx-auto" />
        {leccion.video_url ? (
          <a href={leccion.video_url} target="_blank" rel="noopener noreferrer" className="mt-[6px] inline-flex items-center gap-1 font-semibold underline underline-offset-2">
            {t("v2.f9.video_abrir")}
            <ExternalLink aria-hidden="true" className="i14" />
          </a>
        ) : (
          <p className="mt-[6px] opacity-85">{t("v2.f9.video_pendiente")}</p>
        )}
      </div>
    </div>
  );
}

function ParteLeccion({ leccion, pestana }: { leccion: Leccion; pestana: PestanaLeccion }) {
  const { t } = useIdioma();
  if (pestana === "resumen") {
    return leccion.resumen ? (
      <p className="my-[14px] whitespace-pre-line"><b>{t("v2.f9.resumen_rotulo")}</b> {leccion.resumen}</p>
    ) : (
      <p className="sub my-[14px]">{t("v2.f9.sin_resumen")}</p>
    );
  }
  if (pestana === "pasos") {
    return leccion.pasos.length ? (
      <ol className="my-[14px] flex list-decimal flex-col gap-2 pl-5">
        {leccion.pasos.map((p, i) => <li key={i}>{p}</li>)}
      </ol>
    ) : (
      <p className="sub my-[14px]">{t("v2.f9.sin_pasos")}</p>
    );
  }
  return leccion.mapa.length ? (
    <ol className="my-[14px] flex flex-wrap items-center gap-2 text-[12.5px]">
      {leccion.mapa.map((m, i) => (
        <li key={i} className="inline-flex items-center gap-2">
          {i > 0 && <ChevronRight aria-hidden="true" className="i14" />}
          <span className="inline-flex items-center gap-[6px] rounded-full border border-[var(--borde)] bg-[var(--solido)] px-3 py-[7px]">{m}</span>
        </li>
      ))}
    </ol>
  ) : (
    <p className="sub my-[14px]">{t("v2.f9.sin_mapa")}</p>
  );
}

export function FormacionCuerpo({
  datos,
  elegida,
  pestana,
  alElegir,
  alPestana,
  alMarcar,
  alNueva,
  marcando,
  alEditar,
  porBorrar = null,
  alPedirBorrar,
  alBorrar,
  borrando = false,
}: {
  datos: DatosFormacion;
  elegida: string | null;
  pestana: PestanaLeccion;
  alElegir: (id: string) => void;
  alPestana: (p: PestanaLeccion) => void;
  alMarcar: (id: string) => void;
  alNueva: () => void;
  marcando: boolean;
  alEditar?: (l: Leccion) => void;
  /** Lección que espera el «Sí, borrar». */
  porBorrar?: string | null;
  /** Pide borrar (con el id) o cancela (null). */
  alPedirBorrar?: (id: string | null) => void;
  alBorrar?: (id: string) => void;
  borrando?: boolean;
}) {
  const { t } = useIdioma();
  const leccion = datos.lecciones.find((l) => l.id === elegida) ?? datos.lecciones[0] ?? null;
  const vistas = datos.lecciones.filter((l) => l.vista).length;
  return (
    <div className="rejilla min-[900px]:grid-cols-[300px_minmax(0,1fr)]">
      <div className="tarjeta vidrio">
        <div className="fila" style={{ marginBottom: 8 }}>
          <h2 className="titulo-seccion" style={{ margin: 0 }}>{t("v2.f9.lecciones")}</h2>
          <span className="sp" />
          {datos.lecciones.length > 0 && <span className="sub text-[12px]">{t("v2.f9.progreso", { n: vistas, total: datos.lecciones.length })}</span>}
        </div>
        {datos.lecciones.length ? (
          <ul aria-label={t("v2.f9.lista")} className="flex flex-col gap-[2px]">
            {datos.lecciones.map((l) => {
              const on = leccion?.id === l.id;
              const Icono = on ? CirclePlay : l.vista ? CircleCheck : Circle;
              return (
                <li key={l.id}>
                  <button type="button" className={`${BOTON_LECCION} ${on ? BOTON_LECCION_ON : ""}`} aria-current={on ? "true" : undefined} onClick={() => alElegir(l.id)}>
                    <Icono aria-hidden="true" className={`i14 shrink-0 ${l.vista && !on ? "text-[var(--ok)]" : ""}`} />
                    <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{l.titulo}</span>
                    <span className="sr-only">({t(l.vista ? "v2.f9.estado_vista" : "v2.f9.estado_pendiente")})</span>
                    {l.duracion && <span className="sub shrink-0 text-[12px]">{l.duracion}</span>}
                  </button>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="vacio !py-6">{t(datos.puede_crear ? "v2.f9.vacio_crear" : "v2.f9.vacio")}</p>
        )}
        {datos.puede_crear && (
          <button type="button" className="btn btn-borde mt-3 w-full" onClick={alNueva}>
            <Plus aria-hidden="true" />
            {t("v2.f9.nueva")}
          </button>
        )}
      </div>
      {leccion && (
        <div className="tarjeta vidrio min-w-0">
          <h2 className="text-[19px] font-semibold [overflow-wrap:anywhere]">{leccion.titulo}</h2>
          <Video leccion={leccion} />
          <div className="pestanas" role="tablist" aria-label={t("v2.f9.pestanas")}>
            {PESTANAS.map((p) => (
              <button key={p} type="button" role="tab" aria-selected={pestana === p} className={pestana === p ? "on" : undefined} onClick={() => alPestana(p)}>
                {t(`v2.f9.pest_${p}` as ClaveTexto)}
              </button>
            ))}
          </div>
          <div role="tabpanel">
            <ParteLeccion leccion={leccion} pestana={pestana} />
          </div>
          {porBorrar === leccion.id && alBorrar && alPedirBorrar && (
            <div role="alertdialog" aria-labelledby="borrar-leccion-pregunta" className="aviso-caja mt-3 flex flex-wrap items-center gap-3">
              <span id="borrar-leccion-pregunta" className="flex-1">{t("v2.f9.borrar_pregunta", { titulo: leccion.titulo })}</span>
              <button type="button" className="btn btn-borde btn-peq" onClick={() => alPedirBorrar(null)}>{t("v2.f9.cancelar")}</button>
              <button type="button" className="btn btn-primario btn-peq" disabled={borrando} onClick={() => alBorrar(leccion.id)}>{t("v2.f9.borrar_si")}</button>
            </div>
          )}
          <div className="fila" style={{ marginTop: 18 }}>
            {tocable(datos, leccion) && alEditar && alPedirBorrar && (
              <>
                <button type="button" className="btn btn-borde btn-peq" onClick={() => alEditar(leccion)}>
                  <Pencil aria-hidden="true" />
                  {t("v2.f9.editar")}
                </button>
                <button type="button" className="btn btn-borde btn-peq" disabled={borrando} onClick={() => alPedirBorrar(leccion.id)}>
                  <Trash2 aria-hidden="true" />
                  {t("v2.f9.borrar")}
                </button>
              </>
            )}
            <span className="sp" />
            {leccion.vista ? (
              <span className="chip ok"><Check aria-hidden="true" className="i14" />{t("v2.f9.ya_vista")}</span>
            ) : (
              <button type="button" className="btn btn-primario" disabled={marcando} onClick={() => alMarcar(leccion.id)}>
                <Check aria-hidden="true" />
                {t("v2.f9.marcar_vista")}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

const FORM_VACIO: FormLeccion = { titulo: "", duracion: "", video_url: "", resumen: "", pasos: "", mapa: "", para_todos: false };

/** «Nueva lección» o, con `leccion`, «Editar lección» (PATCH; el cliente de la lección no cambia). */
function NuevaLeccion({ datos, leccion, alCerrar, alCrear }: { datos: DatosFormacion; leccion?: Leccion; alCerrar: () => void; alCrear: (l: Leccion) => void }) {
  const { t } = useIdioma();
  const [f, setF] = useState<FormLeccion>(leccion ? formDeLeccion(leccion) : FORM_VACIO);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<ErrorApi | null>(null);
  const modal = useVentanaModal<HTMLFormElement>(alCerrar);
  const primero = useRef<HTMLInputElement>(null);
  useEffect(() => primero.current?.focus(), []);
  const campo = (k: keyof FormLeccion) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF((x) => ({ ...x, [k]: e.target.value }));
  const conError = (c: string) => (error?.campo === c ? { "aria-invalid": true, "aria-describedby": "leccion-error" } : {});

  async function enviar(e: React.FormEvent) {
    e.preventDefault();
    setEnviando(true);
    setError(null);
    const { para_todos, ...cambios } = cuerpoLeccion(f);
    const r = leccion
      ? await llamar<{ leccion: Leccion }>(`/api/central/formacion/${encodeURIComponent(leccion.id)}`, { metodo: "PATCH", cuerpo: cambios })
      : await llamar<{ leccion: Leccion }>("/api/central/formacion", { metodo: "POST", cuerpo: { ...cambios, para_todos } });
    setEnviando(false);
    if (r.error) setError(r.error);
    else alCrear(r.datos.leccion);
  }

  return createPortal(
    <div className="capa" onClick={(e) => e.target === e.currentTarget && alCerrar()}>
      <form ref={modal} className="ventana" role="dialog" aria-modal="true" aria-labelledby="nueva-leccion-titulo" onSubmit={enviar}>
        <h2 id="nueva-leccion-titulo">
          <GraduationCap aria-hidden="true" />
          {t(leccion ? "v2.f9.editar_titulo" : "v2.f9.nueva")}
          <button type="button" className="ml-auto grid h-[34px] w-[34px] place-items-center rounded-full border border-[var(--borde-fuerte)]" aria-label={t("v2.f9.cerrar")} onClick={alCerrar}>
            <X aria-hidden="true" className="!h-3.5 !w-3.5" />
          </button>
        </h2>
        <label className="et" htmlFor="leccion-titulo">{t("v2.f9.form_titulo")}</label>
        <input id="leccion-titulo" ref={primero} required maxLength={200} value={f.titulo} onChange={campo("titulo")} {...conError("titulo")} />
        <label className="et" htmlFor="leccion-duracion">{t("v2.f9.form_duracion")}</label>
        <input id="leccion-duracion" maxLength={40} placeholder={t("v2.f9.form_duracion_ej")} value={f.duracion} onChange={campo("duracion")} />
        <label className="et" htmlFor="leccion-video">{t("v2.f9.form_video")}</label>
        <input id="leccion-video" type="url" inputMode="url" placeholder="https://iframe.mediadelivery.net/embed/…" value={f.video_url} onChange={campo("video_url")} aria-describedby="leccion-video-ayuda" {...conError("video_url")} />
        <p id="leccion-video-ayuda" className="sub mt-1 text-[12px]">{t("v2.f9.form_video_ayuda")}</p>
        <label className="et" htmlFor="leccion-resumen">{t("v2.f9.form_resumen")}</label>
        <textarea id="leccion-resumen" rows={3} value={f.resumen} onChange={campo("resumen")} />
        <label className="et" htmlFor="leccion-pasos">{t("v2.f9.form_pasos")}</label>
        <textarea id="leccion-pasos" rows={4} value={f.pasos} onChange={campo("pasos")} aria-describedby="leccion-pasos-ayuda" />
        <p id="leccion-pasos-ayuda" className="sub mt-1 text-[12px]">{t("v2.f9.form_pasos_ayuda")}</p>
        <label className="et" htmlFor="leccion-mapa">{t("v2.f9.form_mapa")}</label>
        <textarea id="leccion-mapa" rows={3} value={f.mapa} onChange={campo("mapa")} aria-describedby="leccion-mapa-ayuda" />
        <p id="leccion-mapa-ayuda" className="sub mt-1 text-[12px]">{t("v2.f9.form_mapa_ayuda")}</p>
        {leccion ? null : datos.rol === "superadmin" ? (
          <label className="mt-3 flex items-center gap-2">
            <input type="checkbox" style={{ width: "auto" }} checked={f.para_todos} onChange={(e) => setF((x) => ({ ...x, para_todos: e.target.checked }))} />
            {t("v2.f9.para_todos")}
          </label>
        ) : (
          <p className="sub mt-3">{t("v2.f9.para_cliente", { cliente: datos.cliente.nombre })}</p>
        )}
        {error && <p id="leccion-error" role="alert" className="aviso-caja mt-3">{error.codigo === "error_red" ? t("app.error_red") : error.mensaje}</p>}
        <div className="fila mt-[18px]">
          <span className="sp" />
          <button type="button" className="btn btn-borde" onClick={alCerrar}>{t("v2.f9.cancelar")}</button>
          <button type="submit" className="btn btn-primario" disabled={enviando}>{t(leccion ? (enviando ? "v2.f9.guardando" : "v2.f9.guardar") : enviando ? "v2.f9.creando" : "v2.f9.crear")}</button>
        </div>
      </form>
    </div>,
    document.body,
  );
}

function TarjetaOnboarding() {
  const { t } = useIdioma();
  const [abierto, setAbierto] = useState(false);
  const [hechos, setHechos] = useState<number | null>(null);
  // Si el progreso no se puede leer, se dice con Reintentar (antes la tarjeta salía sin progreso y sin aviso).
  const [fallo, setFallo] = useState<Fallo | null>(null);
  const [vuelta, setVuelta] = useState(0);
  useEffect(() => {
    let vigente = true;
    setFallo(null);
    void llamar<{ progreso: ProgresoOnboarding }>("/api/central/formacion/onboarding").then((r) => {
      if (!vigente) return;
      if (r.error) return setFallo(falloAvisable(r.estado));
      setHechos(r.datos.progreso.hechos.length);
    });
    return () => {
      vigente = false;
    };
  }, [vuelta]);
  return (
    <div className="tarjeta vidrio fila" style={{ padding: "12px 20px" }}>
      <b>{t("v2.f9.onb_tarjeta")}</b>
      {hechos !== null && <span className={`chip ${hechos === PASOS_ONBOARDING.length ? "ok" : "gris"}`}>{t("v2.f9.onb_progreso", { n: hechos, total: PASOS_ONBOARDING.length })}</span>}
      <span className="sp" />
      <button type="button" className="btn btn-borde btn-peq" onClick={() => setAbierto(true)}>
        <RotateCcw aria-hidden="true" />
        {t(hechos ? "v2.f9.onb_repetir" : "v2.f9.onb_abrir")}
      </button>
      {abierto && <OnboardingV2 alCerrar={() => setAbierto(false)} alCambiar={(p) => setHechos(p.hechos.length)} />}
      {fallo && <div className="basis-full"><AvisoFallo tipo={fallo} reintentar={() => setVuelta((n) => n + 1)} /></div>}
    </div>
  );
}

type Carga = { cargando: true } | { cargando: false; error: ErrorApi } | { cargando: false; datos: DatosFormacion };

export function Formacion() {
  const { t } = useIdioma();
  const [estado, setEstado] = useState<Carga>({ cargando: true });
  const [elegida, setElegida] = useState<string | null>(null);
  const [pestana, setPestana] = useState<PestanaLeccion>("resumen");
  const [nueva, setNueva] = useState(false);
  const [editando, setEditando] = useState<Leccion | null>(null);
  const [porBorrar, setPorBorrar] = useState<string | null>(null);
  const [borrando, setBorrando] = useState(false);
  const [marcando, setMarcando] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const turno = useRef(0);

  const cargar = useCallback(async () => {
    const mio = ++turno.current;
    setEstado({ cargando: true });
    const r = await llamar<DatosFormacion>("/api/central/formacion");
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

  async function marcar(id: string) {
    setMarcando(true);
    setAviso(null);
    const r = await llamar(`/api/central/formacion/${encodeURIComponent(id)}/vista`, { metodo: "POST" });
    setMarcando(false);
    if (r.error) return setAviso(r.error.codigo === "error_red" ? t("app.error_red") : r.error.mensaje);
    setEstado((e) => ("datos" in e ? { ...e, datos: { ...e.datos, lecciones: e.datos.lecciones.map((l) => (l.id === id ? { ...l, vista: true } : l)) } } : e));
    setAviso(t("v2.f9.marcada"));
  }

  async function borrar(id: string) {
    setBorrando(true);
    setAviso(null);
    const r = await llamar(`/api/central/formacion/${encodeURIComponent(id)}`, { metodo: "DELETE" });
    setBorrando(false);
    setPorBorrar(null);
    if (r.error) return setAviso(r.error.codigo === "error_red" ? t("app.error_red") : r.error.mensaje);
    setEstado((e) => ("datos" in e ? { ...e, datos: { ...e.datos, lecciones: e.datos.lecciones.filter((l) => l.id !== id) } } : e));
    setElegida(null);
    setAviso(t("v2.f9.borrada"));
  }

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
    cuerpo = (
      <>
        <TarjetaOnboarding />
        <FormacionCuerpo
          datos={d}
          elegida={elegida}
          pestana={pestana}
          marcando={marcando}
          alElegir={(id) => {
            setElegida(id);
            setPestana("resumen");
            setAviso(null);
            setPorBorrar(null);
          }}
          alPestana={setPestana}
          alMarcar={(id) => void marcar(id)}
          alNueva={() => setNueva(true)}
          alEditar={setEditando}
          porBorrar={porBorrar}
          alPedirBorrar={setPorBorrar}
          alBorrar={(id) => void borrar(id)}
          borrando={borrando}
        />
        {editando && (
          <NuevaLeccion
            datos={d}
            leccion={editando}
            alCerrar={() => setEditando(null)}
            alCrear={(l) => {
              setEditando(null);
              // La respuesta no sabe si quien edita ya la vio: se conserva lo que había.
              setEstado({ cargando: false, datos: { ...d, lecciones: d.lecciones.map((x) => (x.id === l.id ? { ...l, vista: x.vista } : x)) } });
              setAviso(t("v2.f9.editada"));
            }}
          />
        )}
        {nueva && (
          <NuevaLeccion
            datos={d}
            alCerrar={() => setNueva(false)}
            alCrear={(l) => {
              setNueva(false);
              setEstado({ cargando: false, datos: { ...d, lecciones: [...d.lecciones, l] } });
              setElegida(l.id);
              setPestana("resumen");
              setAviso(t("v2.f9.creada"));
            }}
          />
        )}
      </>
    );
  }

  return (
    <Pantalla titulo="v2.nav.formacion">
      <p className="sub">{t("v2.f9.sub")}</p>
      {aviso && <p role="status" className="sr-only">{aviso}</p>}
      {cuerpo}
    </Pantalla>
  );
}
