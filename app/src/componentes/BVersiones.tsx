"use client";
// Pantalla Editar (Front fácil 4a, docs/maqueta-v3.html V.editar; antes «Versiones»): tres pasos que van en la dirección
// (lib/galeria-vista.ts):
//   1 · /versiones                → «Tu vídeo»: soltar o enlazar (VSubir: se transcribe y se recorta solo) y la galería
//                                   de clips (VGaleria). ?grabar=<guion>&tema= (de Guiones) une lo subido a ese guion.
//   2 · /versiones?clip=<id>      → «Elige el estilo»: tarjetas de estilos validados (A2, regla 14), palabra del cierre y
//                                   páginas oficiales en «Más opciones»; también crear sus 5 versiones (FR-021, FR-022)
//   3 · clip editado, o &estudio=1 → «Resultado y cambios»: el estudio (vídeo y chat con Claude, VEstudio) y debajo
//                                   Publicar, 5 versiones y Sacar el jugo; historial, versiones y descripciones
// Mientras GET /api/galeria no exista (404), la galería se arma con GET /api/clips + GET /api/brutos.
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { llamar } from "@/lib/llamar";
import type { TrabajoVisto } from "@/lib/seguir-trabajo";
import { validarTitulo, indicesDeClips, numerosDeEdicion, versionesDeResultado, errorDeResultado, unirVersiones, type VersionClip } from "@/lib/pantallas-b";
import { Pantalla } from "./Pantalla";
import { AvisoFallo, Vacio } from "./Estados";
import { SeguirTrabajo } from "./SeguirTrabajo";
import { PDescripciones } from "./PDescripciones";
import { BotonJugo } from "./JJugo";
import { ConfirmarMontaje, PPaginas } from "./PPaginas";
import { contradicciones, cuerpoEditar, type EleccionHuecos, type PaginaVista } from "@/lib/paginas-ui";
import type { Carga } from "./useCarga";
import { useIdioma } from "./Idioma";
import { AvisoGanchosVersiones } from "./AjGanchos";
import { useCarga } from "./useCarga";
import { ArrowLeft, ChevronRight, Copy, Film, Link2, Palette, Send, Sparkles } from "lucide-react";
import { estilosParaEditar, estilosPorDefecto, idsDelMenu, claveErrorEditar, clipDeEdicion, type EstiloLista } from "@/lib/edicion-ui";
import { VGaleria } from "./VGaleria";
import { VClipCabecera, VMigas, VVersiones, type DistintasDeVerdad } from "./VClip";
import { VEstudio } from "./VEstudio";
import { VEdiciones } from "./VEdiciones";
import { VSubir } from "./VSubir";
import { VMarco } from "./VTarjetaVideo";
import { guionDeGrabar } from "@/lib/guiones-ui";
import type { GuionDeSubida } from "@/lib/pantallas-b";
import {
  buscarClip,
  debeSaltarAlClipNuevo,
  galeriaDesdeClips,
  leerEdiciones,
  leerGaleria,
  leerVista,
  nombreBruto,
  textoClip,
  tramo,
  urlVista,
  type BrutoApi,
  type BrutoGaleria,
  type ClipGaleria,
  type EdicionVista,
  type EstadoGaleria,
  type VistaVersiones,
} from "@/lib/galeria-vista";

interface ClipLista { id: string; inicio_s: number; fin_s: number; puntuacion: number | null; bruto_id: string; creado_en?: string; estado?: string; edicion_numero?: number | null }
interface VersionLeida extends VersionClip { gancho?: string | null; descripcion?: string | null; gancho_pantalla?: string | null; gancho_origen?: string | null }
const FORMATOS_CONOCIDOS = ["base", "vertical_completo", "franjas_titulo", "titulo_subrayado", "titulo_desaparece"];

/** Todos los clips de la marca en una sola petición (GET /api/clips, regla 42). */
function useTodosLosClips(): { carga: Carga<ClipLista[]>; recargar: () => void } {
  const [carga, setCarga] = useState<Carga<ClipLista[]>>({ cargando: true });
  const [n, setN] = useState(0);
  useEffect(() => {
    let vivo = true;
    (async () => {
      const r = await llamar<{ clips: ClipLista[] }>("/api/clips");
      if (!vivo) return;
      if (r.error) return setCarga({ cargando: false, fallo: r.estado === 401 ? "sin_sesion" : "red" });
      setCarga({ cargando: false, datos: r.datos.clips });
    })();
    return () => {
      vivo = false;
    };
  }, [n]);
  // Con datos ya pintados se recarga sin volver a «cargando»: si no, se desmontaba el seguimiento de la edición, que al
  // volver veía el trabajo «hecho», recargaba otra vez y así en bucle (ensayo R3-11, 11-dic).
  return { carga, recargar: () => { setCarga((c) => (!c.cargando && !c.fallo ? c : { cargando: true })); setN((x) => x + 1); } };
}

/**
 * La galería: GET /api/galeria (contrato §9) y, si no existe o falla, la que se arma con los clips ya leídos y los nombres
 * de GET /api/brutos. null mientras no se sabe.
 */
function useGaleria(clips: Carga<ClipLista[]>, vuelta: number): BrutoGaleria[] | null {
  const [api, setApi] = useState<{ lista: BrutoGaleria[] | null } | null>(null);
  const [brutos, setBrutos] = useState<BrutoApi[]>([]);
  useEffect(() => {
    let vivo = true;
    void (async () => {
      const r = await llamar<unknown>("/api/galeria");
      if (!vivo) return;
      const lista = r.error ? null : leerGaleria(r.datos);
      setApi({ lista });
      if (lista !== null) return;
      const b = await llamar<{ brutos: BrutoApi[] }>("/api/brutos");
      if (vivo && !b.error && Array.isArray(b.datos?.brutos)) setBrutos(b.datos.brutos);
    })();
    return () => {
      vivo = false;
    };
  }, [vuelta]);
  return useMemo(() => {
    if (api?.lista) return api.lista;
    if (api && !clips.cargando && !clips.fallo) return galeriaDesdeClips(clips.datos, brutos);
    return null;
  }, [api, clips, brutos]);
}

/** Estado de un clip suelto de GET /api/clips (sin_versiones | con_versiones | publicado), sin inventar «editado» (M1). */
function estadoDeLista(c: ClipLista | undefined, esEdicion: boolean): EstadoGaleria {
  if (c?.estado === "publicado") return "publicado";
  if (c?.estado === "con_versiones") return "versiones";
  return esEdicion ? "editado" : "sin_editar";
}

export function BVersiones() {
  const { t, idioma } = useIdioma();
  const { carga, recargar } = useTodosLosClips();
  const [vuelta, setVuelta] = useState(0);
  const galeria = useGaleria(carga, vuelta);
  const recargarTodo = () => {
    recargar();
    setVuelta((v) => v + 1);
  };

  // La vista sale de la dirección (?clip= y &estudio=1); «atrás» del navegador también la cambia.
  const [vista, setVista] = useState<VistaVersiones>({ clip: null, estudio: false });
  const [vistaLeida, setVistaLeida] = useState(false);
  const vistaActual = useRef<VistaVersiones>(vista);
  useEffect(() => {
    const leer = () => {
      const v = leerVista(window.location.search);
      vistaActual.current = v;
      setVista(v);
      setVistaLeida(true);
    };
    leer();
    window.addEventListener("popstate", leer);
    return () => window.removeEventListener("popstate", leer);
  }, []);
  const clipId = vista.clip ?? "";
  /** FR-016: «Grabar y editar» de Guiones llega con ?grabar=<guion>&tema=: lo que se suba sale de ese guion. */
  const [guion, setGuion] = useState<GuionDeSubida | null>(null);
  useEffect(() => setGuion(guionDeGrabar(window.location.search)), []);
  /** Estilo con el vídeo de prueba en marcha (pasar el ratón por su tarjeta). */
  const [estiloVivo, setEstiloVivo] = useState<string | null>(null);

  const [titulo, setTitulo] = useState("");
  /** Mejoras 19-dic: con menos de 3 tramos de frase, las 5 versiones se parecen más (lo dice la API). */
  const [pocosTramos, setPocosTramos] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [fallo, setFallo] = useState<string | null>(null);
  const [trabajo, setTrabajo] = useState<string | null>(null);
  const [fin, setFin] = useState<TrabajoVisto | null>(null);
  // M7: sube cada vez que terminan unas versiones nuevas; PDescripciones vuelve a leer las suyas.
  const [recargaDesc, setRecargaDesc] = useState(0);

  // Editor (A2): editar el clip elegido con un estilo validado; el clip nuevo queda elegido.
  const estilos = useCarga<{ estilos: EstiloLista[] }>("/api/estilos");
  // V2-FR-060: solo los del menú de Estilos (GET /api/estilos/carpetas, los que pasan el validador). Se pide tras leer los
  // estilos (GET /api/estilos crea el de serie la primera vez). 404 = servidor sin el menú: los validados; otro fallo: ninguno.
  const claveEstilos = estilos.carga.cargando || estilos.carga.fallo ? "" : estilos.carga.datos.estilos.map((e) => `${e.id}:${e.estado}`).join(",");
  const [menu, setMenu] = useState<{ clave: string; ids: Set<string> | null } | null>(null);
  useEffect(() => {
    if (!claveEstilos) return;
    let vivo = true;
    void llamar<{ carpetas: { estilos: { id: string }[]; subcarpetas: unknown[] }[] }>("/api/estilos/carpetas").then((r) => {
      if (vivo) setMenu({ clave: claveEstilos, ids: r.error ? (r.estado === 404 ? null : new Set()) : idsDelMenu(r.datos.carpetas) });
    });
    return () => {
      vivo = false;
    };
  }, [claveEstilos]);
  const menuListo = menu !== null && menu.clave === claveEstilos;
  const validados = estilos.carga.cargando || estilos.carga.fallo || !menuListo ? [] : estilosParaEditar(estilos.carga.datos.estilos, menu.ids);
  // Mejoras 19-dic: varios estilos a la vez (una edición por estilo). null = los de por defecto (los 5 más recientes, o todos).
  const [marcados, setMarcados] = useState<string[] | null>(null);
  // Regla 48: la palabra del cierre («Comenta: PALABRA…»); vacía, el estilo usa la suya.
  const [palabra, setPalabra] = useState("");
  const [enviandoEd, setEnviandoEd] = useState(false);
  const [falloEd, setFalloEd] = useState<string | null>(null);
  const [trabajoEd, setTrabajoEd] = useState<string | null>(null);
  const [finEd, setFinEd] = useState<TrabajoVisto | null>(null);
  const porDefecto = estilosPorDefecto(validados);
  // «Usarlo en un vídeo» de Estilos llega con ?estilo=<id>: ese estilo sale elegido (si es de los que se pueden usar).
  const estiloPedido = useRef<string | null | undefined>(undefined);
  const idsValidados = validados.map((e) => e.id).join(",");
  useEffect(() => {
    if (estiloPedido.current === undefined) estiloPedido.current = new URLSearchParams(window.location.search).get("estilo");
    const id = estiloPedido.current;
    if (id && idsValidados.split(",").includes(id)) {
      estiloPedido.current = null;
      setMarcados([id]);
    }
  }, [idsValidados]);
  // De vuelta de «Copiar el estilo de un reel» (?estilo=&clip=): el paso 2 con ese estilo, aunque el clip ya esté editado.
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const clip = q.get("clip");
    if (clip && q.get("estilo")) setOtroEstiloDe({ clip, vez: 1 });
  }, []);
  // En el orden de la lista (el de la cola de ediciones); solo cambia cuáles salen marcados.
  const elegidos = marcados === null ? validados.filter((e) => porDefecto.includes(e.id)).map((e) => e.id) : marcados.filter((id) => validados.some((e) => e.id === id));
  const estilosElegidos = validados.filter((e) => elegidos.includes(e.id));
  /** Mejoras 19-dic: el lote de ediciones (una por estilo) que se sigue, y las que ya terminaron. */
  const [lote, setLote] = useState<{ trabajo_id: string; estilo: string }[]>([]);
  const [loteFin, setLoteFin] = useState<Set<string>>(new Set());
  const [avisoLote, setAvisoLote] = useState<string | null>(null);
  const loteVivo = lote.some((l) => !loteFin.has(l.trabajo_id));
  const ocupadoEd = enviandoEd || (trabajoEd !== null && finEd === null) || loteVivo;
  // M6: el clip donde empezó la edición en curso, y las ediciones ya cerradas (el seguimiento se puede volver a montar al
  // cambiar de vista y avisar otra vez de un trabajo ya visto: no se recarga ni se salta dos veces).
  const clipAlEditar = useRef("");
  const edicionesCerradas = useRef(new Set<string>());
  // Al cerrar la confirmación su botón desaparece: el foco va al trabajo (si se monta) o vuelve al botón de editar.
  const [focoTras, setFocoTras] = useState<"trabajo" | "boton" | null>(null);
  const botonEditar = useRef<HTMLButtonElement>(null);
  const tituloTrabajoEd = useRef<HTMLHeadingElement>(null);
  // FR-043: páginas oficiales del clip, qué página va en cada hueco del estilo y la confirmación si alguna contradice lo dicho.
  const [paginasClip, setPaginasClip] = useState<PaginaVista[]>([]);
  const [eleccion, setEleccion] = useState<EleccionHuecos>({});
  const [confirmando, setConfirmando] = useState(false);
  const huecos = [...new Set(estilosElegidos.flatMap((e) => e.huecos ?? []))];
  // H39 (reglas 48 y 50): algún estilo deja la palabra del cierre por elegir; sin ella la API rechazaría la edición.
  const exigePalabra = estilosElegidos.some((e) => e.apariencia?.cierre?.palabra === null);
  const faltaPalabra = exigePalabra && !palabra.trim();

  const [guardadas, setGuardadas] = useState<VersionLeida[]>([]);
  const [distintas, setDistintas] = useState<DistintasDeVerdad | null>(null); // D10
  // U6-3: si la lectura de las versiones guardadas falla se dice, con Reintentar (antes salía «sin versiones»).
  const [falloGuardadas, setFalloGuardadas] = useState(false);
  const [vueltaGuardadas, setVueltaGuardadas] = useState(0);
  const valido = validarTitulo(titulo);
  const clipExiste = !carga.cargando && !carga.fallo && carga.datos.some((c) => c.id === clipId);
  const indices = carga.cargando || carga.fallo ? new Map<string, number>() : indicesDeClips(carga.datos);
  const ediciones = carga.cargando || carga.fallo ? new Map<string, number>() : numerosDeEdicion(carga.datos);
  const ocupado = enviando || (trabajo !== null && fin === null);
  // M6: mientras se edita o se crean versiones no se cambia de clip.
  const bloqueado = ocupado || ocupadoEd;

  /** Cambia de vista y lo apunta en la dirección (para «atrás» y para recargar la página). */
  function navegar(v: VistaVersiones) {
    window.history.pushState(null, "", urlVista(v));
    vistaActual.current = v;
    setVista(v);
  }
  function ir(v: VistaVersiones) {
    if (bloqueado && v.clip !== vista.clip) return;
    navegar(v);
    window.scrollTo?.({ top: 0 });
  }

  // Versiones ya creadas del clip elegido (y se vuelven a leer al terminar un trabajo).
  useEffect(() => {
    setFalloGuardadas(false);
    setDistintas(null);
    if (!clipExiste) return setGuardadas([]);
    let vivo = true;
    void llamar<{ versiones: VersionLeida[]; distintas_de_verdad?: DistintasDeVerdad }>(`/api/clips/${encodeURIComponent(clipId)}/versiones`).then((r) => {
      if (!vivo) return;
      setFalloGuardadas(!!r.error);
      setGuardadas(r.error ? [] : r.datos.versiones);
      setDistintas(r.error ? null : (r.datos.distintas_de_verdad ?? null));
    });
    return () => {
      vivo = false;
    };
  }, [clipExiste, clipId, fin, vueltaGuardadas]);

  // Historial de ediciones del clip (GET /api/clips/:id/ediciones). Sin esa ruta (404) no se enseña.
  const [historial, setHistorial] = useState<EdicionVista[] | null>(null);
  /** De qué clip se leyó ya el historial (aunque fallara): hasta entonces no se sabe si va al paso 2 o al 3. */
  const [historialDe, setHistorialDe] = useState<string | null>(null);
  // Clip editado: «Editar con un estilo» sale solo tras pulsar «Editar con otro estilo» (menor de la auditoría 43 §6).
  const [otroEstiloDe, setOtroEstiloDe] = useState<{ clip: string; vez: number } | null>(null);
  useEffect(() => {
    // En el estudio, VEstudio lee las ediciones y el chat él mismo.
    if (!clipExiste || vista.estudio) return setHistorial(null);
    let vivo = true;
    void llamar<unknown>(`/api/clips/${encodeURIComponent(clipId)}/ediciones`).then((r) => {
      if (!vivo) return;
      setHistorial(r.error ? null : leerEdiciones(r.datos));
      setHistorialDe(clipId);
    });
    return () => {
      vivo = false;
    };
  }, [clipExiste, clipId, vuelta, vista.estudio]);

  // F8: al terminar un render del estudio, el clip nuevo se elige cuando ya está en la lista (si no, «no existe»).
  const saltoEstudio = useRef<{ id: string; carga: Carga<ClipLista[]> } | null>(null);
  function clipNuevoDelEstudio(id: string) {
    saltoEstudio.current = { id, carga };
    recargarTodo();
  }
  useEffect(() => {
    const s = saltoEstudio.current;
    if (!s || carga === s.carga || carga.cargando) return;
    saltoEstudio.current = null;
    // El estudio va en el paso 3 (clip editado) o con &estudio=1: se salta al clip nuevo en la misma vista.
    if (vistaActual.current.clip) navegar({ clip: s.id, estudio: vistaActual.current.estudio });
  }, [carga]);

  // R3-11: sin título se pide confirmar (las versiones que llevan título saldrían sin él).
  const [sinTitulo, setSinTitulo] = useState(false);
  const campoTitulo = useRef<HTMLInputElement>(null);

  function crear(ev: React.FormEvent) {
    ev.preventDefault();
    if (!valido.ok || !clipExiste) return;
    if (!valido.titulo) return setSinTitulo(true);
    void crearVersiones();
  }

  async function crearVersiones(deClip = clipId) {
    if (!valido.ok) return;
    setSinTitulo(false);
    setFallo(null);
    setFin(null);
    setTrabajo(null);
    setPocosTramos(false);
    setEnviando(true);
    const r = await llamar<{ trabajo_id: string; pocos_tramos?: boolean }>(`/api/clips/${encodeURIComponent(deClip)}/versiones`, { metodo: "POST", cuerpo: valido.titulo ? { titulo: valido.titulo } : {} });
    setEnviando(false);
    if (r.error) return setFallo(r.error.codigo === "error_red" ? t("app.error_red") : r.error.mensaje);
    setPocosTramos(r.datos.pocos_tramos === true);
    setTrabajo(r.datos.trabajo_id);
  }

  /** Mejoras 19-dic: «Elegir esta» en una edición: se abre su clip editado y se crean sus 5 versiones. */
  function elegirEdicion(clipEditado: string) {
    if (bloqueado) return;
    navegar({ clip: clipEditado, estudio: false });
    window.scrollTo?.({ top: 0 });
    void crearVersiones(clipEditado);
  }

  function versionesTerminadas(f: TrabajoVisto) {
    setFin(f);
    if (f.estado !== "hecho") return;
    setRecargaDesc((n) => n + 1); // M7
    setVuelta((v) => v + 1); // el estado del clip en la galería pasa a «5 versiones»
  }

  // Otro clip: su elección de páginas no vale para el nuevo.
  useEffect(() => {
    setEleccion({});
    setConfirmando(false);
  }, [clipId]);

  function editar(ev: React.FormEvent) {
    ev.preventDefault();
    if (!clipExiste || !elegidos.length || faltaPalabra) return;
    // Avisa, no bloquea: con alguna página que contradice lo dicho, se pide confirmar antes de montar.
    if (contradicciones(paginasClip).length > 0) return setConfirmando(true);
    void enviarEdicion();
  }

  async function enviarEdicion() {
    setConfirmando(false);
    setFalloEd(null);
    setFinEd(null);
    setTrabajoEd(null);
    setEnviandoEd(true);
    setAvisoLote(null);
    clipAlEditar.current = clipId;
    const conPalabra = palabra.trim() ? { palabra: palabra.trim() } : {};
    if (elegidos.length > 1) {
      // Mejoras 19-dic: una edición por estilo marcado, en cola; al terminar se eligen abajo («Elige una edición»).
      const { estilo_id: _uno, ...paginas } = cuerpoEditar(elegidos[0], eleccion, huecos, paginasClip);
      const r = await llamar<{ ediciones: { trabajo_id: string; estilo_id: string }[]; aviso?: string }>(`/api/clips/${encodeURIComponent(clipId)}/editar`, { metodo: "POST", cuerpo: { estilos: elegidos, ...paginas, ...conPalabra } });
      setEnviandoEd(false);
      if (r.error) {
        const clave = claveErrorEditar(r.error.codigo);
        setFocoTras((f) => (f ? "boton" : f));
        return setFalloEd(clave ? t(clave) : r.error.mensaje);
      }
      setLoteFin(new Set());
      setLote(r.datos.ediciones.map((e) => ({ trabajo_id: e.trabajo_id, estilo: validados.find((v) => v.id === e.estilo_id)?.nombre ?? "" })));
      if (r.datos.aviso) setAvisoLote(r.datos.aviso);
      setVuelta((v) => v + 1); // el historial ya enseña las ediciones en cola
      return;
    }
    const r = await llamar<{ trabajo_id: string }>(`/api/clips/${encodeURIComponent(clipId)}/editar`, { metodo: "POST", cuerpo: { ...cuerpoEditar(elegidos[0], eleccion, huecos, paginasClip), ...conPalabra } });
    setEnviandoEd(false);
    if (r.error) {
      const clave = claveErrorEditar(r.error.codigo);
      // H45: el clip ya se está editando. Se avisa y se sigue esa edición (su trabajo_id) en la tarjeta de siempre.
      const enCurso = r.error.codigo === "edicion_en_curso" ? (r.error as { trabajo_id?: unknown }).trabajo_id : undefined;
      if (typeof enCurso === "string" && enCurso) {
        setTrabajoEd(enCurso);
        setFocoTras((f) => (f ? "trabajo" : f));
      } else setFocoTras((f) => (f ? "boton" : f));
      return setFalloEd(clave ? t(clave) : r.error.mensaje);
    }
    setTrabajoEd(r.datos.trabajo_id);
  }

  // Se mueve el foco cuando ya está pintado su destino (el botón habilitado o el título del trabajo).
  useEffect(() => {
    if (focoTras === "boton" && botonEditar.current && !botonEditar.current.disabled) {
      botonEditar.current.focus();
      setFocoTras(null);
    } else if (focoTras === "trabajo" && trabajoEd && tituloTrabajoEd.current) {
      tituloTrabajoEd.current.focus();
      setFocoTras(null);
    }
  }, [focoTras, trabajoEd, confirmando, enviandoEd]);

  function edicionTerminada(f: TrabajoVisto) {
    setFinEd(f);
    setFalloEd(null); // H45: el aviso «ya se está editando» deja de valer cuando esa edición acaba
    if (edicionesCerradas.current.has(f.id)) return;
    edicionesCerradas.current.add(f.id);
    const nuevo = f.estado === "hecho" ? clipDeEdicion(f.resultado) : null;
    if (!nuevo) return;
    // El clip editado es un clip nuevo: se vuelve a leer la lista. Queda elegido para crear sus versiones solo si la
    // persona sigue en el clip donde empezó la edición (M6); si se fue a otro, no se le cambia la pantalla.
    setFin(null);
    setTrabajo(null);
    recargarTodo();
    if (debeSaltarAlClipNuevo(clipAlEditar.current, vistaActual.current.clip)) navegar({ clip: nuevo, estudio: false });
  }

  const delTrabajo = fin?.estado === "hecho" && trabajo ? versionesDeResultado(fin.resultado) : [];
  const versiones = unirVersiones(guardadas, delTrabajo).map((v, i) => ({
    ...v,
    gancho: guardadas[i]?.gancho ?? null,
    descripcion: guardadas[i]?.descripcion ?? null,
    gancho_pantalla: guardadas[i]?.gancho_pantalla ?? null,
    gancho_origen: guardadas[i]?.gancho_origen ?? null,
  }));
  const etiquetaFormato = (f: string) => (FORMATOS_CONOCIDOS.includes(f) ? t(`b.ver.formato_${f}` as "b.ver.formato_base") : f || "—");

  const hayClips = !carga.cargando && !carga.fallo && carga.datos.length > 0;

  // M1: lo que se sabe del clip abierto, sin inventar «editado»: la tarjeta de la galería si es él mismo; si no, lo de la lista.
  const clipLista = !carga.cargando && !carga.fallo ? carga.datos.find((c) => c.id === clipId) : undefined;
  const encontrado = galeria && clipId ? buscarClip(galeria, clipId) : null;
  const numeroEdicion = ediciones.get(clipId) ?? null;
  const tarjeta: ClipGaleria | null = encontrado
    ? encontrado.tarjeta.id === clipId
      ? encontrado.tarjeta
      : { ...encontrado.tarjeta, id: clipId, estado: estadoDeLista(clipLista, clipLista?.edicion_numero != null), primera_frase: null, estilo: clipLista?.edicion_numero != null ? encontrado.tarjeta.estilo : null }
    : null;
  const brutoDelClip = encontrado?.bruto ?? galeria?.find((b) => b.id === clipLista?.bruto_id) ?? null;
  const nombreDelBruto = nombreBruto(brutoDelClip ?? { nombre: null, creado_en: "" }, idioma, t("v2.bruto_sin_nombre"));
  const ganchoClip = tarjeta?.gancho_pt ?? (clipLista && clipLista.puntuacion !== null ? Math.round(clipLista.puntuacion * 100) : null);
  const textoDelClip = clipLista
    ? textoClip(
        { indice: indices.get(clipId) ?? 0, inicio_s: clipLista.inicio_s, fin_s: clipLista.fin_s, gancho_pt: ganchoClip, estado: tarjeta?.estado ?? "sin_editar", numeroEdicion },
        nombreDelBruto,
        { clip: t("b.ver.clip"), gancho: t("v2.gancho"), edicion: t("v2.edicion_n") },
      )
    : "";
  const tramoMigas = textoDelClip.slice(nombreDelBruto.length + 3);
  // Sin frase, el título es «Clip n · tramo» (el bruto y el gancho ya van en las migas y en su chip).
  const tituloDelClip = tarjeta?.primera_frase ? `«${tarjeta.primera_frase}»` : clipLista ? t("v2.clip_sin_frase", { n: (indices.get(clipId) ?? 0) + 1, tramo: tramo(clipLista.inicio_s, clipLista.fin_s) }) : "";

  // Un clip editado sale de una edición y no tiene puntuación propia (M1). Mejoras 19-dic: el clip de «Vídeo completo» tampoco
  // la tiene y es un original: con el historial leído, solo es editado si alguna edición lo dejó a él.
  const clipEditado = clipLista?.puntuacion === null && (historial === null || historial.some((e) => e.clip_id === clipId));
  const mostrarEditar = !clipEditado || otroEstiloDe?.clip === clipId;
  // Paso 3 con el historial ya leído: sin la ruta de ediciones (404) el estudio no tendría qué enseñar y se queda la vista
  // del clip de siempre (vídeo y botones).
  const paso: 1 | 2 | 3 = !vista.clip ? 1 : vista.estudio || (clipExiste && !mostrarEditar && historial !== null) ? 3 : 2;

  /** El recorrido de arriba: 1 vuelve a la galería; 2 abre los estilos del clip; 3 vuelve al resultado (clip editado). */
  function irAPaso(n: 1 | 2 | 3) {
    if (n === 1) return ir({ clip: null, estudio: false });
    if (n === 2) {
      if (vista.estudio) navegar({ clip: clipId, estudio: false });
      return editarConOtroEstilo();
    }
    setOtroEstiloDe(null);
  }
  // Un clip sin puntuación puede ser una edición (paso 3) o un original: se espera a su historial para no saltar de paso.
  const pasoPorSaber = clipExiste && !vista.estudio && clipLista?.puntuacion === null && historialDe !== clipId;
  const pasoDisponible = { 1: !bloqueado || !vista.clip, 2: !!vista.clip && clipExiste, 3: !!vista.clip && clipEditado && historial !== null };

  /** «5 versiones»: al formulario de las versiones, con el foco en su título. */
  function irACinco() {
    document.getElementById("ver-form-titulo")?.scrollIntoView?.({ block: "start" });
    campoTitulo.current?.focus();
  }

  function editarConOtroEstilo() {
    setOtroEstiloDe((o) => ({ clip: clipId, vez: (o?.vez ?? 0) + 1 }));
  }

  // Tras abrir el formulario (o volver a pulsar), se va a él y se lleva el foco.
  useEffect(() => {
    if (!otroEstiloDe) return;
    document.getElementById("edi-titulo")?.scrollIntoView?.({ block: "start" });
    (document.getElementById("edi-estilo") ?? botonEditar.current)?.focus();
  }, [otroEstiloDe]);

  function edicionDelLoteTerminada(f: TrabajoVisto) {
    setLoteFin((s) => (s.has(f.id) ? s : new Set(s).add(f.id)));
    recargarTodo(); // su clip editado entra en la lista y en «Elige una edición»
  }

  const seguimientoLote = lote.length > 0 && (
    <div className="vidrio tarjeta">
      <h2 className="titulo-seccion">{t("e.edi_lote")}</h2>
      <ul className="mt-3 flex flex-col gap-2">
        {lote.map((l) => (
          <li key={l.trabajo_id} className="flex flex-wrap items-center gap-2">
            <span className="chip"><Palette aria-hidden="true" className="!h-3.5 !w-3.5" />{l.estilo}</span>
            <SeguirTrabajo id={l.trabajo_id} alTerminar={edicionDelLoteTerminada} />
          </li>
        ))}
      </ul>
      {avisoLote && <p role="alert" className="aviso-caja mt-3 [overflow-wrap:anywhere]">{avisoLote}</p>}
      {!loteVivo && <p role="status" className="aviso-caja info mt-3">{t("e.edi_lote_hecho")}</p>}
    </div>
  );

  const seguimientoEdicion = trabajoEd && (
    <div className="vidrio tarjeta">
      <h2 ref={tituloTrabajoEd} tabIndex={-1} className="titulo-seccion">{t("e.edi_trabajo")}</h2>
      {!vista.clip && ocupadoEd && <p className="sub mt-2">{t("v2.en_curso_galeria")}</p>}
      <div className="mt-3">
        <SeguirTrabajo id={trabajoEd} alTerminar={edicionTerminada} />
      </div>
      {finEd?.estado === "fallido" && <p role="alert" className="aviso-caja mt-3 [overflow-wrap:anywhere]">{errorDeResultado(finEd.resultado, idioma) ?? t("trabajo.fallido")}</p>}
      {finEd?.estado === "hecho" && clipDeEdicion(finEd.resultado) && <p role="status" className="aviso-caja info mt-3">{t("e.edi_hecho")}</p>}
    </div>
  );

  const formVersiones = (
    <>
      <form onSubmit={crear} className="vidrio tarjeta" aria-labelledby="ver-form-titulo">
        <h2 id="ver-form-titulo" className="titulo-seccion">{t("f4.ver.form_titulo")}</h2>
        <label className="et" htmlFor="ver-titulo">{t("b.ver.titulo")}</label>
        <input ref={campoTitulo} id="ver-titulo" value={titulo} onChange={(e) => { setTitulo(e.target.value); setSinTitulo(false); }} disabled={ocupado} aria-describedby="ver-titulo-ayuda" aria-invalid={!valido.ok} />
        <p id="ver-titulo-ayuda" className="sub mt-2">
          {t("b.ver.titulo_ayuda")} · <span className={valido.ok ? "" : "text-[var(--mal)]"}>{t("b.ver.contador", { n: titulo.trim().length })}</span>
        </p>
        {!valido.ok && <p role="alert" className="aviso-caja mt-2">{t("b.ver.titulo_largo")}</p>}

        <button className="btn btn-borde mt-4 w-full !min-h-[46px]" disabled={ocupado || sinTitulo || !valido.ok || !clipExiste}>
          <Sparkles aria-hidden="true" />
          {enviando ? t("b.ver.creando") : t("b.ver.crear")}
        </button>
        {/* Decisión 3.6: con «Ganchos que aprenden» encendido, qué hará Claude y cuántas llamadas quedan hoy. */}
        <AvisoGanchosVersiones />
        {sinTitulo && (
          <ConfirmarSinTitulo
            alSeguir={() => void crearVersiones()}
            alVolver={() => {
              setSinTitulo(false);
              campoTitulo.current?.focus();
            }}
          />
        )}
      </form>
      {fallo && <p role="alert" className="aviso-caja">{fallo}</p>}
    </>
  );

  return (
    <Pantalla titulo="edi3.titulo">
      {vistaLeida && !pasoPorSaber && !(vista.clip && carga.cargando) && (
        <nav aria-label={t("edi3.pasos")}>
          <ol className="gui3-recorrido">
            {([1, 2, 3] as const).map((n) => (
              <li key={n} className="contents">
                {n > 1 && <ChevronRight className="flecha i14" aria-hidden="true" />}
                <button type="button" className={paso > n ? "hecho" : ""} aria-current={paso === n ? "step" : undefined} disabled={paso === n || !pasoDisponible[n]} onClick={() => irAPaso(n)}>
                  <i aria-hidden="true">{n}</i>
                  {t(`edi3.paso${n}`)}
                </button>
              </li>
            ))}
          </ol>
        </nav>
      )}
      {carga.cargando || !vistaLeida ? (
        <div role="status" className="grid gap-4 lg:grid-cols-[minmax(260px,320px)_minmax(0,1fr)]">
          <span className="sr-only">{t("app.cargando")}</span>
          <div aria-hidden="true" className="esqueleto h-72" />
          <div aria-hidden="true" className="esqueleto h-72" />
        </div>
      ) : carga.fallo ? (
        <AvisoFallo tipo={carga.fallo} reintentar={recargarTodo} />
      ) : null}

      {/* Paso 1 · Tu vídeo: subir (o enlazar) y, debajo, la galería. VSubir no se desmonta mientras sigue su subida. */}
      {vistaLeida && !vista.clip && !carga.cargando && !carga.fallo && <VSubir guion={guion} alQuitarGuion={() => setGuion(null)} alAvance={recargarTodo} />}
      {vistaLeida && !vista.clip && !carga.cargando && !carga.fallo && carga.datos.length === 0 && (
        <Vacio
          className="vidrio tarjeta"
          icono={<Film aria-hidden="true" />}
          texto={t("edi3.sin_clips")}
          boton={t("edi3.sin_clips_subir")}
          onClick={() => {
            const zona = document.querySelector<HTMLButtonElement>(".edi3-soltar");
            zona?.scrollIntoView?.({ block: "center" });
            zona?.focus();
          }}
        />
      )}

      {/* Un solo sitio para el seguimiento de la edición en todas las vistas: si se moviera de sitio al cambiar de vista,
          React lo volvería a montar y leería otra vez el trabajo (ensayo R3-11). */}
      {hayClips && vistaLeida && seguimientoEdicion}
      {hayClips && vistaLeida && seguimientoLote}

      {hayClips && vistaLeida && !vista.clip && (
        <>
          {galeria ? (
            <VGaleria galeria={galeria} alAbrir={(id) => ir({ clip: id, estudio: false })} />
          ) : (
            <div role="status" className="esqueleto h-72">
              <span className="sr-only">{t("app.cargando")}</span>
            </div>
          )}
        </>
      )}

      {hayClips && vistaLeida && vista.clip && !clipExiste && (
        <div className="vidrio tarjeta vacio flex flex-col items-center gap-3">
          <Film aria-hidden="true" />
          <p role="status">{t("v2.no_existe")}</p>
          <button type="button" className="btn btn-borde" onClick={() => ir({ clip: null, estudio: false })} disabled={bloqueado}>
            <ArrowLeft aria-hidden="true" />
            {t("v2.volver")}
          </button>
        </div>
      )}

      {hayClips && vistaLeida && clipExiste && pasoPorSaber && (
        <div role="status" className="esqueleto h-72">
          <span className="sr-only">{t("app.cargando")}</span>
        </div>
      )}
      {hayClips && vistaLeida && clipExiste && !pasoPorSaber && (
        <>
          <VMigas
            bruto={nombreDelBruto}
            tramo={tramoMigas}
            extra={vista.estudio ? t("v2.cambiar_claude") : undefined}
            bloqueado={bloqueado}
            alVolver={() => ir({ clip: null, estudio: false })}
            alClip={() => ir({ clip: clipId, estudio: false })}
          />
          {paso === 3 ? (
            // Paso 3 · Resultado: el vídeo grande con el chat al lado (VEstudio) y debajo lo que se hace con él.
            <>
              <VEstudio
                clipId={clipId}
                // En el paso 3 sin &estudio=1, ir a otra edición la abre en el mismo paso 3 (sin cambiar de vista).
                alIrA={(id, estudio) => ir({ clip: id, estudio: estudio && vista.estudio })}
                alClipNuevo={clipNuevoDelEstudio}
                alVolverClip={() => ir({ clip: clipId, estudio: false })}
                acciones={
                  <div className="fila edi3-acciones">
                    <Link className="btn btn-primario" href={`/publicar?clip=${encodeURIComponent(clipId)}`}>
                      <Send aria-hidden="true" />
                      {t("edi3.publicar")}
                    </Link>
                    <button type="button" className="btn btn-borde" onClick={irACinco}>
                      <Copy aria-hidden="true" />
                      {t("edi3.cinco")}
                    </button>
                    <BotonJugo clipId={clipId} />
                    <button type="button" className="btn btn-borde" onClick={() => irAPaso(2)} disabled={bloqueado}>
                      <Palette aria-hidden="true" />
                      {t("v2.editar_otro")}
                    </button>
                  </div>
                }
              />
              {formVersiones}
            </>
          ) : (
            // Paso 2 · Elige el estilo: el vídeo a la izquierda; a la derecha, en el orden del flujo (M5): editar → versiones.
            <div className="grid items-start gap-4 lg:grid-cols-[minmax(240px,300px)_minmax(0,1fr)]">
              <VClipCabecera
                clipId={clipId}
                titulo={tituloDelClip}
                tarjeta={tarjeta}
                gancho={ganchoClip}
                ediciones={historial}
                bloqueado={bloqueado}
                alIrAClip={(id) => ir({ clip: id, estudio: false })}
                alEstudio={() => ir({ clip: clipId, estudio: true })}
                alEditarOtro={editarConOtroEstilo}
              />

              <div className="flex min-w-0 flex-col gap-4">
                {mostrarEditar && (
                  <form onSubmit={editar} className="vidrio tarjeta" aria-labelledby="edi-titulo">
                    <div className="fila !gap-1.5">
                      <h2 id="edi-titulo" className="titulo-seccion">{t("edi3.estilo_titulo")}</h2>
                      <span className="sub">{t("edi3.estilo_sub")}</span>
                    </div>
                    {estilos.carga.cargando || (!estilos.carga.fallo && !menuListo) ? (
                      <div role="status" className="mt-3">
                        <span className="sr-only">{t("app.cargando")}</span>
                        <div aria-hidden="true" className="esqueleto h-40 !rounded-xl" />
                      </div>
                    ) : estilos.carga.fallo ? (
                      <div className="mt-3">
                        <AvisoFallo tipo={estilos.carga.fallo} reintentar={estilos.recargar} />
                      </div>
                    ) : (
                      <>
                        <fieldset className="mt-3 min-w-0" aria-describedby="edi-estilos-ayuda">
                          <legend className="sr-only">{t("e.edi_estilos")}</legend>
                          <div className="edi3-estilos">
                            {/* La primera, fija: copiar el estilo de un reel (el flujo vive en Estilos). */}
                            <Link className="edi3-estilo replicar" href={`/estilos?clip=${encodeURIComponent(clipId)}`}>
                              <span className="edi3-foto">
                                <Link2 aria-hidden="true" />
                                <b>{t("edi3.copiar")}</b>
                              </span>
                              <span className="edi3-pie"><small>{t("edi3.copiar_sub")}</small></span>
                            </Link>
                            {validados.map((e, i) => {
                              const on = elegidos.includes(e.id);
                              return (
                                <label
                                  key={e.id}
                                  className={`edi3-estilo${on ? " on" : ""}`}
                                  onPointerEnter={(x) => x.pointerType === "mouse" && setEstiloVivo(e.id)}
                                  onPointerLeave={() => setEstiloVivo((v) => (v === e.id ? null : v))}
                                >
                                  <input
                                    id={i === 0 ? "edi-estilo" : undefined}
                                    type="checkbox"
                                    className="sr-only"
                                    value={e.id}
                                    checked={on}
                                    disabled={ocupadoEd}
                                    onChange={(x) => setMarcados(x.target.checked ? [...elegidos, e.id] : elegidos.filter((id) => id !== e.id))}
                                  />
                                  {/* La foto de su prueba (o muestra) y, al pasar el ratón, su vídeo de prueba; si la foto falla, su
                                      nombre sobre color. */}
                                  <VMarco poster={e.tiene_poster ? `/api/estilos/${encodeURIComponent(e.id)}/poster` : null} video={e.tiene_poster ? `/api/estilos/${encodeURIComponent(e.id)}/video` : null} vivo={estiloVivo === e.id} play={false} respaldo={e.nombre} />
                                  <span className="edi3-pie">
                                    <b>{e.nombre}</b>
                                    <small>{t("edi3.estilo_listo")}</small>
                                  </span>
                                </label>
                              );
                            })}
                          </div>
                          {validados.length === 0 ? (
                            <p className="aviso-caja info mt-3">{t("e.edi_sin_estilos")}</p>
                          ) : (
                            <p id="edi-estilos-ayuda" className="sub mt-2">{t("e.edi_estilos_ayuda")}</p>
                          )}
                        </fieldset>
                        {validados.length > 0 && (
                          <>
                            <details className="mt-3" open={exigePalabra || undefined}>
                              <summary className="sub cursor-pointer">{t("edi3.mas_opciones")}</summary>
                              <label className="et" htmlFor="edi-palabra">
                                {t("e.edi_palabra")}
                                {exigePalabra && <span className="chip aviso ml-2" aria-hidden="true">{t("onb.con_obligatorio")}</span>}
                              </label>
                              <input id="edi-palabra" required={exigePalabra} value={palabra} onChange={(e) => setPalabra(e.target.value)} maxLength={30} autoComplete="off" disabled={ocupadoEd} aria-describedby="edi-palabra-ayuda" />
                              <p id="edi-palabra-ayuda" className="sub mt-2">{t("e.edi_palabra_ayuda")}</p>
                              <div className="mt-3">
                                <PPaginas
                                  clipId={clipId}
                                  huecos={huecos}
                                  eleccion={eleccion}
                                  alElegir={(hueco, pid) => setEleccion((e) => ({ ...e, [hueco]: pid }))}
                                  alCambiarPaginas={setPaginasClip}
                                  desactivado={ocupadoEd}
                                />
                              </div>
                            </details>
                            <div className="fila mt-4">
                              <span className="sp" />
                              <button ref={botonEditar} className="btn btn-primario btn-grande" disabled={ocupadoEd || confirmando || !clipExiste || !elegidos.length || faltaPalabra}>
                                <Sparkles aria-hidden="true" />
                                {enviandoEd
                                  ? t("e.edi_enviando")
                                  : elegidos.length > 1
                                    ? t("e.edi_boton_n", { n: elegidos.length })
                                    : estilosElegidos[0]
                                      ? t("edi3.editar_con", { estilo: estilosElegidos[0].nombre })
                                      : t("e.edi_boton")}
                              </button>
                            </div>
                            {confirmando && <ConfirmarMontaje paginas={contradicciones(paginasClip)} alMontar={() => { setFocoTras("trabajo"); void enviarEdicion(); }} alCancelar={() => { setFocoTras("boton"); setConfirmando(false); }} />}
                          </>
                        )}
                      </>
                    )}
                  </form>
                )}
                {falloEd && <p role="alert" className="aviso-caja [overflow-wrap:anywhere]">{falloEd}</p>}
                {formVersiones}
              </div>
            </div>
          )}
          <div className="flex min-w-0 flex-col gap-4">
            {/* Lo que sale, a todo el ancho: el progreso de las versiones, las 5 versiones y sus descripciones. */}

            {trabajo && (
              <div className="vidrio tarjeta">
                <h2 className="titulo-seccion">{t("b.ver.trabajo")}</h2>
                <div className="mt-3">
                  <SeguirTrabajo id={trabajo} alTerminar={versionesTerminadas} />
                </div>
                {fin?.estado === "fallido" && <p role="alert" className="aviso-caja mt-3">{errorDeResultado(fin.resultado, idioma) ?? t("trabajo.fallido")}</p>}
                {pocosTramos && <p role="status" className="aviso-caja info mt-3">{t("b.ver.pocos_tramos")}</p>}
              </div>
            )}

            {historial && <VEdiciones ediciones={historial} bloqueado={bloqueado} alElegir={elegirEdicion} />}

            {versiones.length > 0 ? (
              <VVersiones clipId={clipId} versiones={versiones} etiquetaFormato={etiquetaFormato} distintas={distintas} />
            ) : falloGuardadas ? (
              <AvisoFallo tipo="red" reintentar={() => setVueltaGuardadas((n) => n + 1)} />
            ) : (
              !trabajo && (
                <Vacio className="vidrio tarjeta" icono={<Film aria-hidden="true" />} texto={t("f4.ver.vacio_versiones")} boton={t("vacio.crear_versiones")} onClick={() => campoTitulo.current?.focus()} />
              )
            )}

            <PDescripciones clipId={clipId} recarga={recargaDesc} />
            {paso === 2 && <BotonJugo clipId={clipId} />}
          </div>
        </>
      )}
    </Pantalla>
  );
}
/** R3-11: confirmar antes de crear las versiones sin título. El foco va a «Crear sin título»; Escape vuelve al campo. */
function ConfirmarSinTitulo({ alSeguir, alVolver }: { alSeguir: () => void; alVolver: () => void }) {
  const { t } = useIdioma();
  const si = useRef<HTMLButtonElement>(null);
  useEffect(() => si.current?.focus(), []);
  return (
    <div role="alertdialog" aria-labelledby="ver-sin-titulo" className="aviso-caja info mt-3 flex flex-col gap-2" onKeyDown={(e) => e.key === "Escape" && alVolver()}>
      <p id="ver-sin-titulo">{t("b.ver.sin_titulo_aviso")}</p>
      <div className="flex flex-wrap gap-2">
        <button ref={si} type="button" className="btn btn-primario btn-peq" onClick={alSeguir}>{t("b.ver.sin_titulo_seguir")}</button>
        <button type="button" className="btn btn-borde btn-peq" onClick={alVolver}>{t("b.ver.sin_titulo_volver")}</button>
      </div>
    </div>
  );
}
