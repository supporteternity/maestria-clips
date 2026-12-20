"use client";
// Pantalla Estilos (A3): lista de GET /api/estilos y «Validar» con POST /api/estilos/:id/validar (regla 15, FR-020).
// «Añadir estilo» (B6, regla 26) va en EAnadirEstilo; al crear o terminar su transcripción, la lista se vuelve a leer.
// C5 (v2): en modo central, como V.estilos de la maqueta v2, las carpetas van arriba y copiar desde un enlace y añadir
// estilo quedan tras un solo botón «Añadir nuevo estilo de edición». En local (o si no se sabe) los dos bloques siguen
// a la vista como en la v1.
// P8 (regla 29): «Borrar» con confirmación en la propia tarjeta (DELETE /api/estilos/:id) y, en los estilos en borrador,
// «Transcribir la muestra» (POST /api/estilos/:id/transcribir) con SeguirTrabajo. GET /api/estilos no dice si falta la
// transcripción: el botón sale en todo borrador y el 409 estilo_completo se explica con un texto claro.
import { useCallback, useEffect, useRef, useState } from "react";
import { llamar } from "@/lib/llamar";
import type { TrabajoVisto } from "@/lib/seguir-trabajo";
import { errorDeResultado } from "@/lib/pantallas-b";
import { claveEstadoEstilo, claseEstadoEstilo, faltanDeIncompleto, lineaValidacion, type EstiloLista } from "@/lib/edicion-ui";
import { AvisoFallo, type Fallo } from "./Estados";
import { SeguirTrabajo } from "./SeguirTrabajo";
import { EAnadirEstilo } from "./EAnadirEstilo";
import { EEstilosCarpetas } from "./EEstilosCarpetas";
import { EFichaEstilo } from "./EFichaEstilo";
import { EEstiloEnlace } from "./EEstiloEnlace";
import { EElegirMuestra, EOrigenEstilo } from "./EOrigenEstilo";
import { EAjustesEstilo } from "./EAjustesEstilo";
import { EMusicaEstilo } from "./EMusicaEstilo";
import { Pantalla } from "./Pantalla";
import { useIdioma } from "./Idioma";
import { Check, CircleDot, Cog, Palette, Plus, Trash2 } from "lucide-react";

/** H34 (FR-020): sin muestra.mp4 validarlo de nuevo falla siempre, así que no se ofrece. Lo dice GET /api/estilos
 *  (`tiene_muestra`); si no lo dice (API antigua), el botón sigue como antes. */
export function sinMuestra(e: object): boolean {
  return (e as { tiene_muestra?: unknown }).tiene_muestra === false;
}

/** Lo que pasa con la validación de un estilo en esta pantalla. */
interface Prueba {
  enviando?: boolean;
  fallo?: string;
  trabajo?: string;
  fin?: TrabajoVisto;
}

/** Borrar y transcribir un estilo (regla 29). */
interface Accion {
  confirmar?: boolean;
  borrando?: boolean;
  transcribiendo?: boolean;
  trabajo?: string;
  fin?: TrabajoVisto;
  fallo?: string;
}

export function EEstilos() {
  const { t, idioma } = useIdioma();
  // Lista propia (no useCarga): al volver a leerla tras una prueba no se vacía la pantalla.
  const [lista, setLista] = useState<EstiloLista[] | null>(null);
  const [falloLista, setFalloLista] = useState<Fallo | null>(null);
  const [pistas, setPistas] = useState<{ id: string; nombre: string }[]>([]);
  const cargar = useCallback(async () => {
    const r = await llamar<{ estilos: EstiloLista[] }>("/api/estilos");
    if (r.error) return setFalloLista(r.estado === 401 ? "sin_sesion" : "red");
    setFalloLista(null);
    setLista(r.datos.estilos);
    // Las pistas de Mi marca → Música, para el selector de música de cada estilo (sin ellas, solo «Sin música»).
    const p = await llamar<{ pistas: { id: string; nombre: string }[] }>("/api/marca/musica");
    if (!p.error && Array.isArray(p.datos.pistas)) setPistas(p.datos.pistas);
  }, []);
  useEffect(() => {
    void cargar();
  }, [cargar]);
  // T10: /estilos?estilo=<id> (Competencia → «Usarlo en mis vídeos») abre la ficha de ese estilo, una vez leída la lista.
  // Un id que no está en la lista (desconocido o de otra marca) deja la lista normal.
  const [estiloUrl, setEstiloUrl] = useState<string | null>(null);
  const estiloUrlVisto = useRef(false);
  useEffect(() => {
    if (estiloUrlVisto.current || !lista) return;
    estiloUrlVisto.current = true;
    const id = new URLSearchParams(window.location.search).get("estilo");
    if (id && lista.some((e) => e.id === id)) setEstiloUrl(id);
  }, [lista]);
  const alAbrirFicha = useCallback((el: HTMLLIElement | null) => {
    el?.scrollIntoView({ block: "center" });
    el?.focus({ preventScroll: true });
  }, []);
  // C5: null hasta que /api/estilos/carpetas conteste; un fallo cuenta como local.
  const [central, setCentral] = useState<boolean | null>(null);
  const [abierto, setAbierto] = useState(false);
  const [pruebas, setPruebas] = useState<Record<string, Prueba>>({});
  const poner = (id: string, p: Prueba) => setPruebas((x) => ({ ...x, [id]: p }));

  async function validar(e: EstiloLista) {
    poner(e.id, { enviando: true });
    const r = await llamar<{ trabajo_id: string }>(`/api/estilos/${encodeURIComponent(e.id)}/validar`, { metodo: "POST" });
    if (!r.error) return poner(e.id, { trabajo: r.datos.trabajo_id });
    if (r.error.codigo === "estilo_incompleto") {
      const faltan = faltanDeIncompleto(r.error.mensaje);
      return poner(e.id, { fallo: faltan.length ? t("e.est_faltan", { nombre: e.nombre, faltan: faltan.join(", ") }) : r.error.mensaje });
    }
    poner(e.id, { fallo: r.error.codigo === "error_red" ? t("app.error_red") : r.error.mensaje });
  }

  function terminada(id: string, trabajo: string, fin: TrabajoVisto) {
    poner(id, { trabajo, fin });
    void cargar();
  }

  const [acciones, setAcciones] = useState<Record<string, Accion>>({});
  const accion = (id: string, a: Accion) => setAcciones((x) => ({ ...x, [id]: a }));
  const [borrados, setBorrados] = useState<string[]>([]);
  const textoFallo = (r: { codigo: string; mensaje: string }) => (r.codigo === "error_red" ? t("app.error_red") : r.mensaje);

  async function borrar(e: EstiloLista) {
    accion(e.id, { confirmar: true, borrando: true });
    const r = await llamar<{ estilo: EstiloLista }>(`/api/estilos/${encodeURIComponent(e.id)}`, { metodo: "DELETE" });
    if (r.error && r.estado !== 404) return accion(e.id, { fallo: textoFallo(r.error) });
    // 404: ya no estaba (borrado en otra pestaña o por Claude): la lista se pone al día igual.
    setBorrados((b) => [...b, e.nombre]);
    accion(e.id, {});
    await cargar();
  }

  async function transcribir(e: EstiloLista) {
    accion(e.id, { transcribiendo: true });
    const r = await llamar<{ trabajo_id: string }>(`/api/estilos/${encodeURIComponent(e.id)}/transcribir`, { metodo: "POST" });
    if (!r.error) return accion(e.id, { trabajo: r.datos.trabajo_id });
    if (r.error.codigo === "estilo_completo") return accion(e.id, { fallo: t("est8.ya_transcrita") });
    if (r.error.codigo === "estilo_incompleto") return accion(e.id, { fallo: t("est8.sin_muestra") });
    accion(e.id, { fallo: textoFallo(r.error) });
  }

  // Resumen de la columna izquierda (en el código va después de la lista: en móvil sale debajo y el lector lo lee al final) (como «Carpetas» y «Motores» de la maqueta), solo con lo que trae la lista: cuántos hay
  // en cada estado y con cada motor. No filtra: es un resumen.
  const conLista = !falloLista && lista !== null && lista.length > 0;
  const contar = (clave: (e: EstiloLista) => string) => {
    const m = new Map<string, number>();
    for (const e of lista ?? []) m.set(clave(e), (m.get(clave(e)) ?? 0) + 1);
    return [...m.entries()];
  };

  return (
    <Pantalla titulo="e.est_titulo">
      <p className="sub">{t("e.est_sub")}</p>

      {/* F7 (v2): carpetas, publicar y bajar estilos del central. En modo local no pinta nada. C5: van arriba. */}
      <EEstilosCarpetas
        alSaberCentral={setCentral}
        accion={
          central ? (
            <button type="button" className="btn btn-primario btn-peq" aria-expanded={abierto} aria-controls="c5-anadir" onClick={() => setAbierto((x) => !x)}>
              <Plus className="i14" aria-hidden="true" />
              {t("v2.c5.anadir")}
            </button>
          ) : undefined
        }
        panel={
          central && abierto ? (
            <div id="c5-anadir" role="region" aria-label={t("v2.c5.panel")} className="flex min-w-0 flex-col gap-4">
              <EEstiloEnlace alCambiar={() => void cargar()} />
              <EAnadirEstilo alCambiar={() => void cargar()} />
            </div>
          ) : undefined
        }
      />

      <div className={`grid items-start gap-4 ${conLista ? "lg:grid-cols-[260px_minmax(0,1fr)]" : ""}`}>
        <div className={`flex min-w-0 flex-col gap-4 ${conLista ? "lg:col-start-2 lg:row-start-1" : ""}`}>
          {central === false && (
            <>
              <EEstiloEnlace alCambiar={() => void cargar()} />
              <EAnadirEstilo alCambiar={() => void cargar()} />
            </>
          )}

          <section className="flex min-w-0 flex-col gap-3.5" aria-labelledby="est-lista">
            <h2 id="est-lista" className="text-lg font-semibold">{t("e.est_lista")}</h2>
            {borrados.length > 0 && (
              <p role="status" className="aviso-caja info [overflow-wrap:anywhere]">{t("est8.borrado", { nombre: borrados[borrados.length - 1] })}</p>
            )}
            {falloLista ? (
              <AvisoFallo tipo={falloLista} reintentar={() => void cargar()} />
            ) : lista === null ? (
              // C5: la carga se dice con texto visible; en móvil, una sola tarjeta de espera (no tres vacías apiladas).
              <div role="status" className="flex flex-col gap-3">
                <p className="sub">{t("v2.c5.cargando")}</p>
                <div className="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-4">
                  <div aria-hidden="true" className="esqueleto h-64" />
                  <div aria-hidden="true" className="esqueleto hidden h-64 sm:block" />
                  <div aria-hidden="true" className="esqueleto hidden h-64 sm:block" />
                </div>
              </div>
            ) : lista.length === 0 ? (
              <div className="vidrio tarjeta vacio flex flex-col items-center gap-2">
                <Palette aria-hidden="true" />
                <p>{t("e.est_vacio")}</p>
              </div>
            ) : (
              <ul className="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-4">
                {lista.map((e) => {
                  const p = pruebas[e.id] ?? {};
                  const a = acciones[e.id] ?? {};
                  const transcribiendo = !!a.transcribiendo || (!!a.trabajo && !a.fin);
                  const ocupado = !!p.enviando || (!!p.trabajo && !p.fin) || transcribiendo || !!a.borrando;
                  const linea = lineaValidacion(e.estado, e.validado_en, idioma);
                  return (
                    <li
                      key={e.id}
                      ref={estiloUrl === e.id ? alAbrirFicha : undefined}
                      tabIndex={estiloUrl === e.id ? -1 : undefined}
                      aria-current={estiloUrl === e.id ? "true" : undefined}
                      className={`vidrio tarjeta flex flex-col gap-2 !p-3.5 ${estiloUrl === e.id ? "ring-2 ring-[var(--primario)]" : ""}`}
                    >
                      {/* Ficha del estilo (16:10, como la .vid .foto de la maqueta) dibujada con lo que lleva (regla 50). */}
                      <EFichaEstilo apariencia={e.apariencia} />
                      <b className="[overflow-wrap:anywhere]">{e.nombre}</b>
                      <div className="fila !gap-1.5">
                        <span className={`chip ${claseEstadoEstilo(e.estado)}`}>
                          {e.estado === "validado" && <Check className="i14" aria-hidden="true" />}
                          {t(claveEstadoEstilo(e.estado))}
                        </span>
                        <span className="chip gris">{t("e.est_motor", { motor: e.motor })}</span>
                      </div>
                      <span className="sub">{t(linea.clave, { fecha: linea.fecha })}</span>
                      {e.estado === "roto" && !p.trabajo && <span className="sub">{t("e.est_roto_ayuda")}</span>}
                      {e.origen && <EOrigenEstilo origen={e.origen} />}
                      {e.origen && <EAjustesEstilo estiloId={e.id} />}
                      <EMusicaEstilo key={`${e.id}:${e.pista_id ?? ""}`} estiloId={e.id} pistaId={e.pista_id ?? null} cancion={e.cancion_original ?? null} pistas={pistas} />
                      {e.origen && e.estado !== "validado" && sinMuestra(e) && <EElegirMuestra estiloId={e.id} alPoner={() => void cargar()} />}
                      <div className="fila mt-1 !gap-2">
                        {e.estado === "borrador" && !(a.fin?.estado === "hecho") && !e.origen && (
                          <button type="button" data-transcribir={e.id} className="btn btn-borde btn-peq" disabled={ocupado} onClick={() => void transcribir(e)}>
                            {a.transcribiendo ? t("est8.transcribiendo") : t("est8.transcribir")}
                          </button>
                        )}
                        {!sinMuestra(e) && (
                        <button
                          type="button"
                          data-validar={e.id}
                          className={`btn btn-peq ${e.estado === "validado" ? "btn-borde" : "btn-primario"}`}
                          disabled={ocupado}
                          onClick={() => void validar(e)}
                        >
                          {p.enviando ? t("e.est_enviando") : e.estado === "validado" ? t("e.est_revalidar") : t("e.est_validar")}
                        </button>
                        )}
                        {!a.confirmar && (
                          <button type="button" data-borrar={e.id} className="btn btn-borde btn-peq" disabled={ocupado} onClick={() => accion(e.id, { confirmar: true })}>
                            <Trash2 className="i14" aria-hidden="true" />
                            {t("est8.borrar")}
                          </button>
                        )}
                      </div>
                      {a.confirmar && (
                        <div role="group" aria-label={t("est8.borrar")} className="aviso-caja flex flex-col gap-2">
                          <span className="[overflow-wrap:anywhere]">{t("est8.borrar_pregunta", { nombre: e.nombre })}</span>
                          <div className="flex flex-wrap gap-2">
                            <button type="button" data-borrar-si={e.id} className="btn btn-peligro" disabled={a.borrando} onClick={() => void borrar(e)}>
                              {a.borrando ? t("est8.borrando") : t("est8.borrar_si")}
                            </button>
                            <button type="button" className="btn btn-borde text-[var(--texto)] enabled:hover:text-[var(--primario)]" disabled={a.borrando} onClick={() => accion(e.id, {})}>
                              {t("est8.borrar_no")}
                            </button>
                          </div>
                        </div>
                      )}
                      {a.trabajo && !a.fin && <SeguirTrabajo id={a.trabajo} alTerminar={(fin) => accion(e.id, { trabajo: a.trabajo, fin })} />}
                      {a.fin?.estado === "hecho" && <p role="status" className="aviso-caja info [overflow-wrap:anywhere]">{t("est8.transcrita", { nombre: e.nombre })}</p>}
                      {a.fin?.estado === "fallido" && (
                        <p role="alert" className="aviso-caja [overflow-wrap:anywhere]">
                          {t("est8.transcribir_fallida", { nombre: e.nombre, error: errorDeResultado(a.fin.resultado, idioma) ?? t("trabajo.fallido") })}
                        </p>
                      )}
                      {a.fallo && <p role="alert" className="aviso-caja [overflow-wrap:anywhere]">{a.fallo}</p>}
                      {p.trabajo && !p.fin && <SeguirTrabajo id={p.trabajo} alTerminar={(fin) => terminada(e.id, p.trabajo as string, fin)} />}
                      {p.fin?.estado === "hecho" && <p role="status" className="aviso-caja info">{t("e.est_hecho", { nombre: e.nombre })}</p>}
                      {p.fin?.estado === "fallido" && (
                        <p role="alert" className="aviso-caja [overflow-wrap:anywhere]">{t("e.est_fallido", { nombre: e.nombre, error: errorDeResultado(p.fin.resultado, idioma) ?? t("trabajo.fallido") })}</p>
                      )}
                      {p.fallo && <p role="alert" className="aviso-caja [overflow-wrap:anywhere]">{p.fallo}</p>}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>
        {conLista && (
          <aside className="vidrio tarjeta lg:col-start-1 lg:row-start-1" aria-labelledby="est-resumen">
            <h2 id="est-resumen" className="titulo-seccion">{t("f4.est.estados")}</h2>
            <ul className="mt-2 flex flex-col gap-0.5">
              {contar((e) => e.estado).map(([estado, n]) => (
                <li key={estado} className="flex items-center gap-2.5 rounded-[10px] px-2.5 py-2 text-[13.5px] text-[var(--texto-2)]">
                  <CircleDot aria-hidden="true" />
                  <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{t(claveEstadoEstilo(estado))}</span>
                  <span className={`chip ${claseEstadoEstilo(estado)}`}>{n}</span>
                </li>
              ))}
            </ul>
            <h2 className="titulo-seccion mt-4">{t("f4.est.motores")}</h2>
            <ul className="mt-1.5 flex flex-col gap-0.5">
              {contar((e) => e.motor).map(([motor, n]) => (
                <li key={motor} className="flex items-center gap-2 rounded-[10px] py-1.5 pl-[30px] pr-2.5 text-[12.5px] text-[var(--texto-3)]">
                  <Cog className="i14" aria-hidden="true" />
                  <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{motor}</span>
                  <span className="tabular-nums">{n}</span>
                </li>
              ))}
            </ul>
          </aside>
        )}

      </div>
    </Pantalla>
  );
}
