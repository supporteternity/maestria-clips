"use client";
// P7 · Biblioteca en Vídeos y clips (contrato, regla 27; FR-014): las estructuras y los guiones guardados,
// para volver a abrirlos. Abrir una estructura enseña sus pasos y sus guiones y deja escribir otro;
// abrir un guion enseña el texto con «Rehacer» (B5) y el teleprompter. Todo vive aquí: BVideos solo la inserta.
// N10 · Se vuelve a leer sola cuando Vídeos crea una estructura o un guion (evento `mclips:biblioteca`).
// F3 · Aspecto de la pantalla «guiones» de docs/maqueta-v1.html: árbol de estructuras a la izquierda y, a la derecha,
// los pasos y los guiones de la elegida.
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Camera, ChevronDown, ChevronUp, FileText, Layers, PenLine, RefreshCw, Upload } from "lucide-react";
import { llamar } from "@/lib/llamar";
import { claveErrorClaude } from "@/lib/contenido-ui";
import type { EstructuraGuardada, GuionGuardado } from "@/lib/biblioteca";
import { pedirSubirBruto, type GuionDeSubida } from "@/lib/pantallas-b";
import { AvisoFallo, Vacio, type Fallo } from "./Estados";
import { PRehacerGuion, type GuionVisto } from "./PRehacerGuion";
import { PTeleprompter } from "./PTeleprompter";
import { useIdioma } from "./Idioma";

const TIPOS_PASO_UI = ["gancho", "desarrollo", "prueba", "cta"];

/** Evento del navegador que pide volver a leer la biblioteca (lo emite BVideos al crear una estructura o un guion). */
export const EVENTO_BIBLIOTECA = "mclips:biblioteca";

/** Llama a `alCambiar` con cada EVENTO_BIBLIOTECA de `objetivo`; devuelve la función que deja de escuchar. */
export function escucharBiblioteca(objetivo: EventTarget, alCambiar: () => void): () => void {
  const oyente = () => alCambiar();
  objetivo.addEventListener(EVENTO_BIBLIOTECA, oyente);
  return () => objetivo.removeEventListener(EVENTO_BIBLIOTECA, oyente);
}

/** Lo último leído de cada lista y el fallo de su última lectura. */
export interface EstadoBiblioteca { estructuras?: EstructuraGuardada[]; guiones?: GuionGuardado[]; fallos: { estructuras?: Fallo; guiones?: Fallo } }

/** Apunta el resultado de leer una lista. Una lectura fallida no borra lo último leído (así no se cierra lo abierto). */
export function conLectura<Q extends "estructuras" | "guiones">(s: EstadoBiblioteca, que: Q, r: { lista: NonNullable<EstadoBiblioteca[Q]> } | { fallo: Fallo }): EstadoBiblioteca {
  const fallos = { ...s.fallos };
  if ("fallo" in r) return { ...s, fallos: { ...fallos, [que]: r.fallo } };
  delete fallos[que];
  return { ...s, [que]: r.lista, fallos };
}

/** Reparte los guiones (ya ordenados) por estructura; los que no tienen una estructura de la lista van a `sueltos`. */
export function agruparGuiones(estructuras: EstructuraGuardada[], guiones: GuionGuardado[]): { porEstructura: Record<string, GuionGuardado[]>; sueltos: GuionGuardado[] } {
  const porEstructura: Record<string, GuionGuardado[]> = {};
  for (const e of estructuras) porEstructura[e.id] = [];
  const sueltos: GuionGuardado[] = [];
  for (const g of guiones) {
    if (g.estructura_id !== null && porEstructura[g.estructura_id]) porEstructura[g.estructura_id].push(g);
    else sueltos.push(g);
  }
  return { porEstructura, sueltos };
}

/** Lo elegido en el árbol: lo pedido si sigue en la lista; si no, lo primero (o null si no hay nada). */
export function elegidoEnArbol(ids: string[], pedido: string | null): string | null {
  return pedido !== null && ids.includes(pedido) ? pedido : (ids[0] ?? null);
}

/** Lleva al formulario «Subir un vídeo en bruto» de la misma pantalla (Vídeos y clips). FR-016: con el guion del que
 *  sale la grabación, que el formulario enseña y manda como `guion_id` (lo escucha BVideos). */
export function irASubirBruto(guion: GuionDeSubida | null = null) {
  pedirSubirBruto(window, guion);
  const campo = document.getElementById("vid-ruta");
  campo?.scrollIntoView({ block: "center", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  campo?.focus({ preventScroll: true });
}

/** Lleva a `el` y lo vuelve a llevar mientras crece lo de arriba (listas que aún cargan), hasta que la persona se mueve o pasan 8 s. */
function llevarYSostener(el: HTMLElement) {
  const ir = () => el.scrollIntoView({ block: "start" });
  ir();
  if (typeof ResizeObserver === "undefined") return;
  const vigia = new ResizeObserver(ir);
  const eventos = ["wheel", "touchstart", "keydown", "pointerdown"];
  const parar = () => {
    vigia.disconnect();
    clearTimeout(reloj);
    for (const ev of eventos) window.removeEventListener(ev, parar);
  };
  const reloj = setTimeout(parar, 8000);
  for (const ev of eventos) window.addEventListener(ev, parar, { passive: true });
  vigia.observe(document.documentElement);
}

function useFecha() {
  const { idioma } = useIdioma();
  return (iso: string) => {
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString(idioma === "en" ? "en-GB" : "es-ES", { dateStyle: "medium" });
  };
}

/** F3 · Carga con la pieza «esqueleto» de la maqueta; el texto «Cargando…» queda para lectores de pantalla. */
export function EsqueletoFilas({ filas = 3 }: { filas?: number }) {
  const { t } = useIdioma();
  return (
    <div role="status" className="flex flex-col gap-2">
      <span className="sr-only">{t("app.cargando")}</span>
      {Array.from({ length: filas }, (_, i) => <div key={i} aria-hidden="true" className="esqueleto h-14" />)}
    </div>
  );
}

/** Número de cada paso (pieza «paso» de la maqueta) con contraste AA en claro y oscuro: azul sobre azul suave
 *  (el blanco sobre el verde de la maqueta no llega a 4,5:1 con letra de 11 px). Con «!»: `.paso i` no va en una capa. */
export const NUMERO_PASO = "!bg-[var(--primario-suave)] !text-[var(--primario)] [.dark_&]:!text-[#a9c1ff]";

/** Pasos de una estructura como la lista «pasos» de la maqueta. */
export function PasosEstructura({ pasos }: { pasos: { tipo: string; resumen: string }[] }) {
  const { t } = useIdioma();
  return (
    <ol className="pasos">
      {pasos.map((p, i) => (
        <li key={i} className="paso hecho !items-start">
          <i aria-hidden="true" className={NUMERO_PASO}>{i + 1}</i>
          <span className="min-w-0 pt-0.5 [overflow-wrap:anywhere]"><span className="chip gris mr-2">{TIPOS_PASO_UI.includes(p.tipo) ? t(`b.vid.paso_${p.tipo}` as "b.vid.paso_gancho") : p.tipo}</span>{p.resumen}</span>
        </li>
      ))}
    </ol>
  );
}

/** El texto de un guion en una caja como el «textarea» de la maqueta (solo lectura). */
export function TextoGuion({ texto }: { texto: string }) {
  return <p className="whitespace-pre-wrap rounded-xl border border-[var(--borde-fuerte)] bg-[var(--solido)] px-3 py-2.5 [overflow-wrap:anywhere]">{texto}</p>;
}

/** Un guion abierto: texto, «Rehacer» y teleprompter. */
function GuionAbierto({ guion, tema, alRehacer }: { guion: GuionVisto; tema: string; alRehacer: (g: GuionVisto) => void }) {
  const { t } = useIdioma();
  const [teleprompter, setTeleprompter] = useState(false);
  const subirBruto = () => irASubirBruto({ id: guion.id, tema: guion.tema ?? tema });
  return (
    <div className="mt-3">
      <TextoGuion texto={guion.texto} />
      <PRehacerGuion guion={guion} alRehacer={alRehacer} />
      <div className="mt-3 flex flex-wrap gap-2">
        <button className="btn btn-primario" onClick={() => setTeleprompter(true)}><Camera />{t("p.tel_abrir")}</button>
        <button className="btn btn-borde" onClick={subirBruto}><Upload />{t("p.tel_subir_bruto")}</button>
      </div>
      {teleprompter && <PTeleprompter texto={guion.texto} alCerrar={() => setTeleprompter(false)} alSubirBruto={() => { setTeleprompter(false); setTimeout(subirBruto, 0); }} />}
    </div>
  );
}

function ListaGuiones({ guiones, abierto, alAbrir, alRehacer, etiqueta }: { guiones: GuionGuardado[]; abierto: GuionVisto | null; alAbrir: (g: GuionGuardado | null) => void; alRehacer: (g: GuionVisto) => void; etiqueta: string }) {
  const { t } = useIdioma();
  const fecha = useFecha();
  return (
    <ul className="flex flex-col" aria-label={etiqueta}>
      {guiones.map((g) => {
        const esteAbierto = abierto?.id === g.id;
        return (
          <li key={g.id} className="border-t border-[var(--borde)] py-3 first:border-t-0 first:pt-0">
            <div className="flex flex-wrap items-center gap-2">
              <FileText className="text-[var(--texto-3)]" />
              <span className="min-w-0 font-medium [overflow-wrap:anywhere]">{g.tema}</span>
              <span className="chip gris">{t("p.reh_version", { n: g.version })}</span>
              <time className="sub" dateTime={g.creado_en}>{fecha(g.creado_en)}</time>
              <button className="btn btn-borde btn-peq ml-auto" aria-expanded={esteAbierto} onClick={() => alAbrir(esteAbierto ? null : g)}>
                {esteAbierto ? <ChevronUp className="i14" /> : <ChevronDown className="i14" />}
                {esteAbierto ? t("bib7.cerrar_guion") : t("bib7.abrir_guion")}
              </button>
            </div>
            {esteAbierto && abierto && <GuionAbierto guion={abierto} tema={g.tema} alRehacer={alRehacer} />}
          </li>
        );
      })}
    </ul>
  );
}

/** Lo que se ve a la derecha al elegir una estructura en el árbol: sus pasos, sus guiones y «escribir otro».
 *  Oculta (no desmontada) cuando no está elegida: así no se pierde el tema a medio escribir. */
function DetalleEstructura(props: { e: EstructuraGuardada; guiones: GuionGuardado[]; abierto: GuionVisto | null; alAbrir: (g: GuionGuardado | null) => void; alRehacer: (g: GuionVisto) => void; alEscribir: (g: GuionVisto) => void; visible: boolean }) {
  const { e, guiones } = props;
  const { t } = useIdioma();
  const fecha = useFecha();
  const [tema, setTema] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [fallo, setFallo] = useState<{ texto: string; claude: boolean } | null>(null);

  async function escribir(ev: React.FormEvent) {
    ev.preventDefault();
    if (!tema.trim()) return;
    setFallo(null);
    setOcupado(true);
    const r = await llamar<{ guion: GuionVisto }>("/api/guiones", { metodo: "POST", cuerpo: { estructura_id: e.id, tema: tema.trim() } });
    setOcupado(false);
    if (r.error) {
      const clave = claveErrorClaude(r.error.codigo);
      return setFallo({ texto: r.error.codigo === "error_red" ? t("app.error_red") : clave ? t(clave) : r.error.mensaje, claude: r.error.codigo === "claude_no_conectado" });
    }
    setTema("");
    props.alEscribir(r.datos.guion);
  }

  return (
    <div id={`bib7-e-${e.id}`} hidden={!props.visible} className="min-w-0">
      <div className="flex flex-col gap-4">
        <div className="vidrio tarjeta">
          <div className="fila">
            <h3 className="text-[16px] font-semibold [overflow-wrap:anywhere]">{t("b.vid.estructura", { nombre: e.nombre })}</h3>
            <span className="sp" />
            <time className="sub" dateTime={e.creado_en}>{fecha(e.creado_en)}</time>
          </div>
          <div className="mt-3.5"><PasosEstructura pasos={e.pasos} /></div>
        </div>
        <div className="vidrio tarjeta">
          <div className="fila mb-3">
            <h3 className="titulo-seccion">{t("bib7.guiones")}</h3>
            <span className="chip gris">{t("bib7.n_guiones", { n: guiones.length })}</span>
          </div>
          {guiones.length === 0 ? (
            <p className="sub">{t("bib7.sin_guiones")}</p>
          ) : (
            <ListaGuiones guiones={guiones} abierto={props.abierto} alAbrir={props.alAbrir} alRehacer={props.alRehacer} etiqueta={t("bib7.guiones_de", { nombre: e.nombre })} />
          )}
          <form onSubmit={escribir} className="mt-4 flex flex-wrap items-end gap-3 border-t border-[var(--borde)] pt-4">
            <div className="min-w-0 flex-1 basis-56">
              <label className="et !mt-0" htmlFor={`bib7-tema-${e.id}`}>{t("bib7.otro_tema")}</label>
              <input id={`bib7-tema-${e.id}`} value={tema} onChange={(ev) => setTema(ev.target.value)} disabled={ocupado} />
            </div>
            <button className="btn btn-primario" disabled={ocupado || !tema.trim()}><PenLine />{ocupado ? t("b.vid.escribiendo") : t("b.vid.escribir")}</button>
          </form>
          {fallo && (
            <div role="alert" className="aviso-caja mt-2 flex flex-wrap items-center gap-3">
              <span className="flex-1 [overflow-wrap:anywhere]">{fallo.texto}</span>
              {fallo.claude && <Link className="btn btn-borde" href="/ajustes">{t("p.ia_ir_ajustes")}</Link>}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/** Botón del árbol de la biblioteca (pieza «arbol» de la maqueta, que no está en globals.css). */
const BOTON_ARBOL =
  "flex w-full items-center gap-2.5 rounded-[10px] px-2.5 py-2 text-left text-[13.5px] text-[var(--texto-2)] transition-colors hover:bg-[rgb(43_89_209/.07)] aria-pressed:bg-[var(--primario-suave)] aria-pressed:font-semibold aria-pressed:text-[var(--primario)] [.dark_&]:aria-pressed:text-[#a9c1ff]";

export function PBiblioteca() {
  const { t } = useIdioma();
  // Al volver a leer se sigue enseñando lo último leído, para no cerrar lo que estaba abierto.
  const [estado, setEstado] = useState<EstadoBiblioteca>({ fallos: {} });
  // Un solo guion abierto a la vez en toda la biblioteca.
  const [abierto, setAbierto] = useState<GuionVisto | null>(null);
  // Lo elegido en el árbol: el id de una estructura o «sueltos».
  const [pedido, setPedido] = useState<string | null>(null);

  const leerEstructuras = useCallback(async () => {
    const r = await llamar<{ estructuras: EstructuraGuardada[] }>("/api/estructuras");
    setEstado((s) => conLectura(s, "estructuras", r.error ? { fallo: r.estado === 401 ? "sin_sesion" : "red" } : { lista: r.datos.estructuras }));
  }, []);
  const leerGuiones = useCallback(async () => {
    const r = await llamar<{ guiones: GuionGuardado[] }>("/api/guiones");
    setEstado((s) => conLectura(s, "guiones", r.error ? { fallo: r.estado === 401 ? "sin_sesion" : "red" } : { lista: r.datos.guiones }));
  }, []);
  const recargar = useCallback(() => {
    void leerEstructuras();
    void leerGuiones();
  }, [leerEstructuras, leerGuiones]);

  useEffect(() => {
    recargar();
    return escucharBiblioteca(window, recargar);
  }, [recargar]);

  // T10: /videos?guion=<id> («Abrir en Guiones» de Competencia) abre ese guion, una sola vez, al leer las dos listas.
  const [guionDeUrl, setGuionDeUrl] = useState<string | null>(null);
  useEffect(() => setGuionDeUrl(new URLSearchParams(window.location.search).get("guion")), []);
  useEffect(() => {
    if (!guionDeUrl || !estado.estructuras || !estado.guiones) return;
    setGuionDeUrl(null);
    const g = estado.guiones.find((x) => x.id === guionDeUrl);
    if (!g) return;
    setPedido(g.estructura_id !== null && estado.estructuras.some((e) => e.id === g.estructura_id) ? g.estructura_id : "sueltos");
    setAbierto({ id: g.id, texto: g.texto, version: g.version });
    const seccion = document.getElementById("guiones");
    if (seccion) llevarYSostener(seccion);
  }, [guionDeUrl, estado.estructuras, estado.guiones]);

  /** Un guion nuevo (rehecho o escrito): se abre y se vuelve a leer la lista para que salga en su sitio. */
  const abrirNuevo = (g: GuionVisto) => {
    setAbierto(g);
    void leerGuiones();
  };
  const alAbrir = (g: GuionGuardado | null) => setAbierto(g ? { id: g.id, texto: g.texto, version: g.version } : null);

  const titulo = (
    <>
      <h2 id="bib7-titulo" className="titulo-seccion">{t("bib7.titulo")}</h2>
      <p className="sub mt-1">{t("bib7.sub")}</p>
    </>
  );
  const actualizar = (ancho: boolean) => (
    <button className={`btn btn-borde ${ancho ? "mt-3 w-full" : ""}`} onClick={recargar}><RefreshCw />{t("bib7.actualizar")}</button>
  );

  const fallo = estado.fallos.estructuras ?? estado.fallos.guiones ?? null;
  const lista = estado.estructuras;
  const guionesLeidos = estado.guiones;
  const grupos = lista && guionesLeidos ? agruparGuiones(lista, guionesLeidos) : null;
  let cuerpo: React.ReactNode;
  if (fallo || !lista || !grupos || (lista.length === 0 && grupos.sueltos.length === 0)) {
    cuerpo = (
      <div className="vidrio tarjeta">
        <div className="flex flex-wrap items-start gap-2">
          <div className="min-w-0 flex-1">{titulo}</div>
          {actualizar(false)}
        </div>
        <div className="mt-3">
          {fallo ? (
            <AvisoFallo tipo={fallo} reintentar={recargar} />
          ) : !grupos ? (
            <EsqueletoFilas filas={2} />
          ) : (
            <Vacio icono={<Layers aria-hidden="true" />} texto={t("bib7.vacio")} boton={t("vacio.ir_competencia")} href="/competencia" />
          )}
        </div>
      </div>
    );
  } else {
    const { porEstructura, sueltos } = grupos;
    const activo = elegidoEnArbol([...lista.map((e) => e.id), ...(sueltos.length > 0 ? ["sueltos"] : [])], pedido);
    cuerpo = (
      <div className="grid items-start gap-4 lg:grid-cols-[280px_minmax(0,1fr)]">
        <div className="vidrio tarjeta">
          {titulo}
          <ul className="mt-3 flex flex-col gap-0.5" aria-label={t("bib7.estructuras")}>
            {lista.map((e) => (
              <li key={e.id}>
                <button className={BOTON_ARBOL} aria-pressed={activo === e.id} aria-controls={`bib7-e-${e.id}`} onClick={() => setPedido(e.id)}>
                  <Layers />
                  <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{e.nombre}</span>
                  <span className="chip gris" aria-hidden="true">{porEstructura[e.id].length}</span><span className="sr-only">{t("bib7.n_guiones", { n: porEstructura[e.id].length })}</span>
                </button>
              </li>
            ))}
            {sueltos.length > 0 && (
              <li>
                <button className={BOTON_ARBOL} aria-pressed={activo === "sueltos"} aria-controls="bib7-sueltos" onClick={() => setPedido("sueltos")}>
                  <FileText />
                  <span className="min-w-0 flex-1">{t("bib7.sueltos")}</span>
                  <span className="chip gris" aria-hidden="true">{sueltos.length}</span><span className="sr-only">{t("bib7.n_guiones", { n: sueltos.length })}</span>
                </button>
              </li>
            )}
          </ul>
          {actualizar(true)}
        </div>
        <div className="min-w-0">
          {lista.map((e) => (
            <DetalleEstructura key={e.id} e={e} guiones={porEstructura[e.id]} abierto={abierto} alAbrir={alAbrir} alRehacer={abrirNuevo} alEscribir={abrirNuevo} visible={activo === e.id} />
          ))}
          {sueltos.length > 0 && (
            <div id="bib7-sueltos" hidden={activo !== "sueltos"} className="vidrio tarjeta">
              <h3 className="titulo-seccion mb-3">{t("bib7.sueltos")}</h3>
              <ListaGuiones guiones={sueltos} abierto={abierto} alAbrir={alAbrir} alRehacer={abrirNuevo} etiqueta={t("bib7.sueltos")} />
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    // id="guiones": destino del enlace «Guiones» de la barra lateral (F1).
    <section id="guiones" className="scroll-mt-4" aria-labelledby="bib7-titulo">
      {cuerpo}
    </section>
  );
}
