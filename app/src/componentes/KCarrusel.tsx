"use client";
// Detalle de un carrusel (C5; diseño 2026-12-14 carruseles §5, regla 56): ficha por casillas a la izquierda; a la derecha
// los pasos, «Generar con Codex» (vista previa con imágenes y cupo → confirmar → seguir el trabajo), la rejilla de slides
// (corregir / elegir), la descripción y el cierre (cerrar, descargar ZIP y publicar en /publicar?carrusel=<id>).
// Todo trabajo se sigue con SeguirTrabajo y, al terminar, el carrusel se vuelve a leer (GET /api/carruseles/:id).
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Check, Download, ExternalLink, Lock, RotateCcw, Send, Sparkles, Trash2, TriangleAlert } from "lucide-react";
import type { CarruselPublico } from "@/contratos/tipos";
import { llamar } from "@/lib/llamar";
import type { TrabajoVisto } from "@/lib/seguir-trabajo";
import {
  accionesFase,
  claseFase,
  claveFase,
  errorDeFin,
  mensajeErrorCarrusel,
  pasosCarrusel,
  textoFalta,
  trabajoVivo,
} from "@/lib/carruseles-ui";
import { AvisoFallo, type Fallo } from "./Estados";
import { CajaGasto, useDosPasos, type ErrorCarrusel } from "./KConfirmarGasto";
import { KDescripcionCarrusel } from "./KDescripcionCarrusel";
import { KFichaCarrusel } from "./KFichaCarrusel";
import { ANCLA_MARCA_CARRUSEL, useMarcaCarrusel } from "./KMarcaCarrusel";
import { KSlidesCarrusel } from "./KSlidesCarrusel";
import { KVisorImagen } from "./KVisorImagen";
import { Esqueleto } from "./Logs";
import { Pantalla } from "./Pantalla";
import { SeguirTrabajo } from "./SeguirTrabajo";
import { useIdioma } from "./Idioma";

type Aviso = { ok: boolean; texto: string };

export function KCarrusel({ id }: { id: string }) {
  const { t } = useIdioma();
  const [c, setC] = useState<CarruselPublico | null>(null);
  const [fallo, setFallo] = useState<Fallo | "no_encontrado" | null>(null);
  const cargar = useCallback(async () => {
    const r = await llamar<{ carrusel: CarruselPublico }>(`/api/carruseles/${encodeURIComponent(id)}`);
    if (r.error) return setFallo(r.estado === 401 ? "sin_sesion" : r.estado === 404 ? "no_encontrado" : "red");
    setFallo(null);
    setC(r.datos.carrusel);
  }, [id]);
  useEffect(() => {
    void cargar();
  }, [cargar]);

  return (
    <Pantalla titulo="car.titulo">
      <div className="fila">
        <Link href="/carruseles" className="btn btn-borde btn-peq" data-car-volver>
          <ArrowLeft className="i14" aria-hidden="true" />
          {t("car.volver")}
        </Link>
      </div>
      {fallo === "no_encontrado" ? (
        <p role="alert" className="aviso-caja">{t("car.no_encontrado")}</p>
      ) : fallo ? (
        <AvisoFallo tipo={fallo} reintentar={() => void cargar()} />
      ) : !c ? (
        <Esqueleto filas={4} alto="h-24" />
      ) : (
        <DetalleCarrusel carrusel={c} poner={setC} recargar={cargar} />
      )}
    </Pantalla>
  );
}

export function DetalleCarrusel({ carrusel: c, poner, recargar }: { carrusel: CarruselPublico; poner: (c: CarruselPublico) => void; recargar: () => Promise<void> }) {
  const { t, idioma } = useIdioma();
  const router = useRouter();
  const marca = useMarcaCarrusel();
  // Trabajo lanzado desde esta pantalla (aún sin reflejo en c.trabajo) o el que trae el carrusel si sigue vivo.
  const [lanzado, setLanzado] = useState<string | null>(null);
  const [falloFin, setFalloFin] = useState<{ id: string; texto: string } | null>(null);
  const [aviso, setAviso] = useState<Aviso | null>(null);
  const [fichaSucia, setFichaSucia] = useState(false);
  const [visor, setVisor] = useState<{ src: string; titulo: string } | null>(null);
  const [borrar, setBorrar] = useState<"pregunta" | "borrando" | null>(null);

  const seguido = lanzado ?? (trabajoVivo(c) ? c.trabajo!.id : null);
  const vista: CarruselPublico = lanzado ? { ...c, trabajo: { id: lanzado, estado: "en_cola", paso: null, error: null } } : c;
  const acciones = accionesFase(vista);
  const marcaLista = marca.estado ? marca.estado.completa : true;

  function trabajo(idTrabajo: string) {
    setAviso(null);
    setFalloFin(null);
    setLanzado(idTrabajo);
  }

  async function terminado(fin: TrabajoVisto) {
    setLanzado(null);
    if (fin.estado === "fallido") {
      const e = errorDeFin(fin.resultado);
      setFalloFin({ id: fin.id, texto: mensajeErrorCarrusel(e, idioma) });
    }
    await recargar();
  }

  /** Errores al lanzar algo: los del carrusel entero (ocupado, marca, ficha) con su arreglo; los demás, tal cual. */
  function alError(e: ErrorCarrusel, texto: string) {
    if (e.codigo === "carrusel_ocupado" && e.trabajo_id) {
      setLanzado(e.trabajo_id);
      return setAviso({ ok: true, texto: t("car.ocupado_sigue") });
    }
    if (e.codigo === "marca_incompleta") {
      void marca.cargar();
      if (e.falta?.length) return setAviso({ ok: false, texto: t("car.marca_incompleta", { falta: textoFalta(e.falta, idioma) }) });
    }
    if (e.codigo === "ficha_con_fallos" && e.avisos_ficha) poner({ ...c, avisos_ficha: e.avisos_ficha });
    setAviso({ ok: false, texto });
  }

  const generar = useDosPasos<{ trabajo_id: string }>(`/api/carruseles/${encodeURIComponent(c.id)}/generar`, (r) => trabajo(r.trabajo_id), alError);
  const rehacer = useDosPasos<{ trabajo_id: string }>(`/api/carruseles/${encodeURIComponent(c.id)}/ficha-ia`, (r) => trabajo(r.trabajo_id), alError);
  // Cerrar no gasta pero no tiene vuelta atrás: también con vista previa y confirmación (dueño 20-dic).
  const cerrar = useDosPasos<{ trabajo_id: string }>(`/api/carruseles/${encodeURIComponent(c.id)}/cerrar`, (r) => trabajo(r.trabajo_id), alError);

  async function borrarlo() {
    setBorrar("borrando");
    const r = await llamar<{ ok: true }>(`/api/carruseles/${encodeURIComponent(c.id)}`, { metodo: "DELETE" });
    if (r.error && r.estado !== 404) {
      setBorrar(null);
      return setAviso({ ok: false, texto: mensajeErrorCarrusel(r.error, idioma) });
    }
    router.push("/carruseles");
  }

  // Error del último trabajo: el que acabamos de seguir o el que guarda el carrusel.
  const errorTrabajo =
    falloFin?.texto ??
    (!seguido && c.trabajo?.estado === "fallido" ? mensajeErrorCarrusel(c.trabajo.error ?? null, idioma) : null);
  const titulo = c.titulo.trim() || t("car.sin_titulo");
  const ampliar = (src: string, tituloImg: string) => setVisor({ src, titulo: tituloImg });

  return (
    <>
      {/* Cabecera: título, fase, origen y borrar. */}
      <div className="vidrio tarjeta flex flex-col gap-2" data-car-detalle={c.id}>
        <div className="fila !items-start">
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <h2 className="text-xl font-semibold [overflow-wrap:anywhere]">{titulo}</h2>
            <span className="fila !gap-1.5">
              <span className={`chip ${claseFase(c.fase)}`} data-car-fase={c.fase}>{t(claveFase(c.fase))}</span>
              <span className="chip gris">{t(c.origen === "instagram" ? "car.origen_instagram" : "car.origen_guion")}</span>
              <span className="chip gris tabular-nums">{t("car.slides_n", { n: c.slides })}</span>
              {c.enlace_origen && (
                <a href={c.enlace_origen} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-[12.5px] font-semibold text-[var(--primario)] underline-offset-2 hover:underline">
                  <ExternalLink className="i14" aria-hidden="true" />
                  {t("car.ver_original")}
                </a>
              )}
            </span>
          </div>
          {borrar === null && (
            <button type="button" className="btn btn-borde btn-peq" data-car-borrar disabled={!!seguido} onClick={() => setBorrar("pregunta")}>
              <Trash2 className="i14" aria-hidden="true" />
              {t("car.borrar")}
            </button>
          )}
        </div>
        {borrar !== null && (
          <div role="group" aria-label={t("car.borrar")} className="aviso-caja flex flex-col gap-2">
            <span className="[overflow-wrap:anywhere]">{t("car.borrar_pregunta", { titulo })}</span>
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn btn-peligro" data-car-borrar-si disabled={borrar === "borrando"} onClick={() => void borrarlo()}>
                {borrar === "borrando" ? t("car.borrando") : t("car.borrar_si")}
              </button>
              <button type="button" className="btn btn-borde text-[var(--texto)] enabled:hover:text-[var(--primario)]" disabled={borrar === "borrando"} onClick={() => setBorrar(null)}>
                {t("car.borrar_no")}
              </button>
            </div>
          </div>
        )}
      </div>

      {marca.estado && !marca.estado.completa && c.fase !== "cerrado" && (
        <div role="status" className="aviso-caja flex flex-wrap items-center gap-3" data-car-aviso-marca>
          <TriangleAlert className="i14 flex-none" aria-hidden="true" />
          <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{t("car.marca_incompleta", { falta: textoFalta(marca.estado.falta, idioma) })}</span>
          <Link href={`/carruseles#${ANCLA_MARCA_CARRUSEL}`} className="btn btn-borde btn-peq text-[var(--texto)] enabled:hover:text-[var(--primario)]">{t("car.ir_marca")}</Link>
        </div>
      )}
      {seguido && (
        <div className="vidrio tarjeta flex flex-col gap-2" data-car-trabajo={seguido}>
          <span className="font-medium">{t("car.trabajo_en_marcha")}</span>
          <SeguirTrabajo key={seguido} id={seguido} alTerminar={(fin) => void terminado(fin)} />
        </div>
      )}
      {errorTrabajo && <p role="alert" className="aviso-caja [overflow-wrap:anywhere]" data-car-error-trabajo>{t("car.trabajo_fallo", { error: errorTrabajo })}</p>}
      {aviso && <p role={aviso.ok ? "status" : "alert"} className={`aviso-caja [overflow-wrap:anywhere] ${aviso.ok ? "info" : ""}`}>{aviso.texto}</p>}

      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
        <KFichaCarrusel carrusel={c} editable={acciones.editar} alGuardar={poner} alSucia={setFichaSucia} alAmpliar={ampliar} />

        <div className="flex min-w-0 flex-col gap-4">
          <section className="vidrio tarjeta flex min-w-0 flex-col gap-3" aria-labelledby="car-slides-titulo">
            <div className="fila">
              <h2 id="car-slides-titulo" className="text-lg font-semibold">{t("car.slides")}</h2>
              <span className="sp" />
              <span className="chip ok">1080×1350</span>
            </div>
            <ol className="pasos" aria-label={t("car.pasos")}>
              {pasosCarrusel(c).map((p, i) => (
                <li key={p.clave} className={`paso ${p.estado === "pendiente" ? "" : p.estado}`} aria-current={p.estado === "va" ? "step" : undefined}>
                  <i aria-hidden="true">{p.estado === "hecho" ? <Check className="i14" /> : i + 1}</i>
                  {t(p.clave)}
                </li>
              ))}
            </ol>

            {acciones.rehacerFicha && !rehacer.previa && (
              <div className="flex flex-col gap-1.5">
                <p className="sub">{t("car.rehacer_ficha_ayuda")}</p>
                <button
                  type="button"
                  className="btn btn-borde min-h-[46px] w-full"
                  data-car-rehacer-ficha
                  disabled={rehacer.preparando}
                  onClick={() => {
                    setAviso(null);
                    void rehacer.pedir({});
                  }}
                >
                  <RotateCcw aria-hidden="true" />
                  {rehacer.preparando ? t("car.preparando") : t("car.rehacer_ficha")}
                </button>
              </div>
            )}
            {rehacer.previa && <CajaGasto previa={rehacer.previa} enviando={rehacer.enviando} alConfirmar={() => void rehacer.confirmar()} alCancelar={rehacer.cancelar} />}

            {acciones.generar && !generar.previa && (
              <div className="flex flex-col gap-1.5">
                <button
                  type="button"
                  className="btn btn-primario min-h-[46px] w-full"
                  data-car-generar
                  disabled={generar.preparando || fichaSucia || !marcaLista}
                  onClick={() => {
                    setAviso(null);
                    void generar.pedir({});
                  }}
                >
                  <Sparkles aria-hidden="true" />
                  {generar.preparando ? t("car.preparando") : c.imagenes.length > 0 ? t("car.regenerar") : t("car.generar")}
                </button>
                {fichaSucia && <p className="sub">{t("car.guardar_antes")}</p>}
              </div>
            )}
            {generar.previa && <CajaGasto previa={generar.previa} enviando={generar.enviando} alConfirmar={() => void generar.confirmar()} alCancelar={generar.cancelar} />}

            <KSlidesCarrusel carrusel={c} acciones={acciones} marcaLista={marcaLista} alTrabajo={trabajo} alError={alError} alAmpliar={ampliar} />
          </section>

          {(acciones.descripcion || c.descripcion || c.variaciones.length > 0) && (
            <KDescripcionCarrusel carrusel={c} activo={acciones.descripcion} alTrabajo={trabajo} alError={alError} />
          )}

          {(acciones.cerrar || acciones.zip) && (
            <section className="vidrio tarjeta flex flex-col gap-2" aria-labelledby="car-cierre-titulo" data-car-cierre>
              <h2 id="car-cierre-titulo" className="flex items-center gap-2 text-lg font-semibold"><Lock className="text-[var(--primario)]" aria-hidden="true" />{t("car.paso.cerrar")}</h2>
              {acciones.cerrar && <p className="sub">{t("car.cerrar_ayuda")}</p>}
              {cerrar.previa && <CajaGasto previa={cerrar.previa} enviando={cerrar.enviando} etiqueta={t("car.cerrar")} alConfirmar={() => void cerrar.confirmar()} alCancelar={cerrar.cancelar} />}
              <div className="fila">
                <span className="sp" />
                {acciones.cerrar && !cerrar.previa && (
                  <button
                    type="button"
                    className="btn btn-primario"
                    data-car-cerrar
                    disabled={cerrar.preparando || fichaSucia}
                    onClick={() => {
                      setAviso(null);
                      void cerrar.pedir({});
                    }}
                  >
                    <Lock aria-hidden="true" />
                    {cerrar.preparando ? t("car.preparando") : t("car.cerrar")}
                  </button>
                )}
                {acciones.zip && (
                  <a className="btn btn-borde" href={`/api/carruseles/${encodeURIComponent(c.id)}/zip`} download data-car-zip>
                    <Download aria-hidden="true" />
                    {t("car.zip")}
                  </a>
                )}
                {acciones.publicar && (
                  <Link className="btn btn-primario" href={`/publicar?carrusel=${encodeURIComponent(c.id)}`} data-car-publicar>
                    <Send aria-hidden="true" />
                    {t("car.publicar")}
                  </Link>
                )}
              </div>
            </section>
          )}
        </div>
      </div>

      {visor && <KVisorImagen src={visor.src} titulo={visor.titulo} alCerrar={() => setVisor(null)} />}
    </>
  );
}
