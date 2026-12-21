"use client";
// Pantalla Publicar (zona C): cuenta + versión → vista previa → confirmar con el token → resultado y recientes.
// Front fácil (Fase 6, maqueta v3 V.publicar): tres pasos, uno cada vez: 1) el clip en miniaturas con la foto del gancho,
// 2) la cuenta en fichas, el texto y Trial/Normal en tarjetas, 3) «Publicar ahora» y «Programar» arriba y el resumen.
// «Siguiente» y «Revisar y publicar» avanzan; la barra de pasos vuelve a uno ya hecho. Con ?version= se empieza en el 2.
// C7: con ?carrusel=<id> se publica ese carrusel cerrado en lugar de una versión (siempre publicación normal).
// Nunca publica sin que la persona pulse «Confirmar y publicar», y ese botón solo existe tras una vista previa vigente del mismo pedido.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import type { VistaPrevia } from "@/contratos/tipos";
import { llamar } from "@/lib/llamar";
import { enIdioma } from "@/lib/errores-ui";
import { cuentaElegida, clavePedido, cuerpoVistaPrevia, estadoVisible, puedeConfirmar, seleccionInicial, etiquetaVersion, etiquetaClip, urlVideoVersion, buscarClipDeVersion, etiquetaVersionReserva, textoIdioma, claveReintento, ofreceReintento, ofreceMarcarBorrada, enlaceVersionRoto, primeraHoraValida, valorFechaLocal, avisosIdioma, tipoInicial, contarHashtags, MAX_HASHTAGS, programadaPara, pasoPublicar, clipsVisibles, destinoAccionZernio } from "@/lib/publicar-ui";
import { indicesDeClips, numerosDeEdicion, minutosSegundos } from "@/lib/pantallas-b";
import { ArrowRight, CalendarClock, ChevronRight, Citrus, ExternalLink, Eye, Film, FlaskConical, RotateCw, ScrollText, Send, Trash2 } from "lucide-react";
import { PosterReel } from "./PosterReel";
import { PubVideo } from "./PubVideo";
import { AvisoFallo, Vacio, falloAvisable, type Fallo } from "./Estados";
import { Esqueleto } from "./Logs";
import { useCarga } from "./useCarga";
import { useIdioma } from "./Idioma";
import { BotonReintentar, useFalloRed } from "./Conexion";

interface Cuenta { id: string; red?: string; usuario: string; estado: string; zernio_cuenta_id: string | null }
interface Reciente { id: string; estado: string; tipo: string; version_id: string | null; carrusel_id?: string | null; cuenta_social_id: string; publicada_en: string | null; retirada_en?: string | null; creado_en: string; error: string | null; error_en?: string | null; reintentable: boolean; url?: string | null; vistas?: number | null; gancho?: string | null }
interface ClipOpcion { id: string; bruto_id: string; inicio_s: number; fin_s: number; puntuacion?: number | null; estado?: string; gancho?: string | null; edicion_numero?: number | null }
interface VersionOpcion { id: string; formato: string; limpio: boolean; descripcion?: string | null }
interface Hecha { id: string; estado: "pendiente" | "publicada"; zernio_post_id: string | null; url: string | null; avisos?: string[] }

/** Etiqueta de campo como `label.et` de la maqueta (12 px, seminegrita, texto-2). */
const ET = "text-[12px] font-semibold text-[var(--texto-2)]";

function fecha(iso: string, idioma: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString(idioma === "en" ? "en-GB" : "es-ES", { dateStyle: "short", timeStyle: "short" });
}

/** Todos los clips (GET /api/clips, regla 42: una sola petición) y, del clip elegido, sus versiones (GET /api/clips/:id/versiones, regla 17). */
function useClipsYVersiones(clipId: string) {
  const [clips, setClips] = useState<ClipOpcion[] | "cargando" | "fallo">("cargando");
  const [versiones, setVersiones] = useState<VersionOpcion[] | "cargando" | "fallo" | null>(null);
  const cargarClips = useCallback(async () => {
    setClips("cargando");
    const r = await llamar<{ clips: ClipOpcion[] }>("/api/clips");
    setClips(r.error ? "fallo" : r.datos.clips);
  }, []);
  useEffect(() => { void cargarClips(); }, [cargarClips]);
  useEffect(() => {
    if (!clipId) return setVersiones(null);
    let vigente = true;
    setVersiones("cargando");
    void llamar<{ versiones: VersionOpcion[] }>(`/api/clips/${encodeURIComponent(clipId)}/versiones`).then((r) => {
      if (vigente) setVersiones(r.error ? "fallo" : r.datos.versiones);
    });
    return () => { vigente = false; };
  }, [clipId]);
  return { clips, versiones, recargarClips: cargarClips };
}

export function CPublicar() {
  const { t, idioma } = useIdioma();
  const params = useSearchParams();
  const cuentas = useCarga<{ cuentas: Cuenta[] }>("/api/cuentas");
  const recientes = useCarga<{ publicaciones: Reciente[]; ultimos_tipos?: Record<string, string> }>("/api/publicaciones");

  // Mejoras 19-dic: ?cuenta= (y ?tipo=, más abajo) preseleccionan; el Inicio enlaza así.
  const [cuentaId, setCuentaId] = useState(() => params.get("cuenta") ?? "");
  const [inicial] = useState(() => seleccionInicial(params));
  const [versionId, setVersionId] = useState(inicial.versionId);
  const [clipId, setClipId] = useState(inicial.clipId);
  // C7: el carrusel que llega por ?carrusel= (vacío = se publica una versión). Su título, si GET /api/carruseles/:id responde.
  const [carruselId, setCarruselId] = useState(inicial.carruselId);
  const [tituloCarrusel, setTituloCarrusel] = useState("");
  // Si no se puede leer el carrusel, se dice con Reintentar (antes solo faltaba el título, sin aviso).
  const [falloCarrusel, setFalloCarrusel] = useState(false);
  const [vueltaCarrusel, setVueltaCarrusel] = useState(0);
  useEffect(() => {
    if (!inicial.carruselId) return;
    let vigente = true;
    setFalloCarrusel(false);
    void llamar<{ carrusel: { titulo?: string } }>(`/api/carruseles/${encodeURIComponent(inicial.carruselId)}`).then((r) => {
      if (!vigente) return;
      if (r.error) return setFalloCarrusel(true);
      if (r.datos.carrusel?.titulo) setTituloCarrusel(r.datos.carrusel.titulo);
    });
    return () => { vigente = false; };
  }, [inicial.carruselId, vueltaCarrusel]);
  const { clips, versiones, recargarClips } = useClipsYVersiones(clipId);
  const indicesClips = Array.isArray(clips) ? indicesDeClips(clips) : new Map<string, number>();
  const edicionesClips = Array.isArray(clips) ? numerosDeEdicion(clips) : new Map<string, number>();
  // Enlace antiguo con solo ?version=: al cargar los clips se busca el de esa versión (una sola vez, solo al entrar).
  const [buscandoClip, setBuscandoClip] = useState(!!inicial.versionId && !inicial.clipId);
  useEffect(() => {
    if (!buscandoClip || clips === "cargando") return;
    if (clips === "fallo") return setBuscandoClip(false);
    let vigente = true;
    void buscarClipDeVersion(inicial.versionId, clips, async (id) => {
      const r = await llamar<{ versiones: VersionOpcion[] }>(`/api/clips/${encodeURIComponent(id)}/versiones`);
      return r.error ? null : r.datos.versiones.map((v) => v.id);
    }).then((encontrado) => {
      if (!vigente) return;
      setBuscandoClip(false);
      if (encontrado) setClipId((actual) => actual || encontrado); // si la persona ya eligió otro clip, se respeta
    });
    return () => { vigente = false; };
  }, [buscandoClip, clips, inicial.versionId]);
  const [texto, setTexto] = useState("");
  // Tanda 3 §16: si algún jugo del clip tiene texto para una red, se ofrece usarlo (las redes con texto, de la lista).
  // JF4 (decisión del dueño, 18-dic): marcada solo si la versión no tiene descripción; si la tiene, manda la descripción.
  const [redesJugo, setRedesJugo] = useState<string[]>([]);
  const [usarJugo, setUsarJugo] = useState(true);
  // Si la lista de jugos falla, se dice con Reintentar: antes la casilla «usar el texto del jugo» desaparecía sin más.
  const [falloJugo, setFalloJugo] = useState<Fallo | null>(null);
  const [vueltaJugo, setVueltaJugo] = useState(0);
  useEffect(() => {
    setRedesJugo([]);
    setFalloJugo(null);
    if (!clipId) return;
    let vigente = true;
    // F5: la lista del clip ya trae las redes con texto de cada paquete (sin pedir cada ficha).
    void llamar<{ jugos: { partes: { textos: { estado: string } }; redes_con_texto: string[] }[] }>(`/api/jugo?clip_id=${encodeURIComponent(clipId)}`).then((r) => {
      if (!vigente) return;
      // 404/403: no hay jugos para este clip o no van contigo (como antes, sin casilla); lo demás se avisa.
      if (r.error) return setFalloJugo(falloAvisable(r.estado));
      setRedesJugo(r.datos.jugos.filter((j) => j.partes.textos.estado === "hecha").flatMap((j) => j.redes_con_texto));
    });
    return () => {
      vigente = false;
    };
  }, [clipId, vueltaJugo]);
  // Marcada solo si se sabe que no hay descripción (versiones cargadas y la elegida está en la lista).
  const versionElegida = Array.isArray(versiones) ? versiones.find((x) => x.id === versionId) : undefined;
  const sinDescripcion = !!versionElegida && !versionElegida.descripcion?.trim();
  // F1: si la persona la tocó en esta versión (p. ej. antes de que carguen las versiones), se respeta; al cambiar de versión, se recalcula.
  const jugoAMano = useRef<string | null>(null);
  useEffect(() => {
    if (jugoAMano.current === versionId) return;
    jugoAMano.current = null;
    setUsarJugo(sinDescripcion);
  }, [versionId, sinDescripcion]);
  // null = sin tocar: se usa el tipo por defecto de la cuenta elegida (tipoInicial). Al tocarlo, manda lo elegido.
  const [tipoAMano, setTipo] = useState<"trial" | "normal" | null>(null);
  const [programada, setProgramada] = useState("");
  // «Programar» enseña el selector de fecha; «Publicar ahora» lo quita y pide la vista previa sin hora.
  const [conFecha, setConFecha] = useState(false);
  const [verRecientes, setVerRecientes] = useState(20);
  // Front fácil P: el paso que se enseña. Con ?version= o ?carrusel= ya hay vídeo: se empieza en «Cuenta y texto».
  const [pasoVisto, setPasoVisto] = useState(() => (inicial.versionId || inicial.carruselId ? 2 : 1));
  const focoPaso = useRef(false);
  // Front fácil: la rejilla del paso 1 enseña primero los clips listos para publicar.
  const [filtro, setFiltro] = useState<"listos" | "todos">("listos");
  const [vista, setVista] = useState<VistaPrevia | null>(null);
  const [pedidoVista, setPedidoVista] = useState<string | null>(null);
  const [versionVista, setVersionVista] = useState("");
  const [pidiendo, setPidiendo] = useState(false);
  const [publicando, setPublicando] = useState(false);
  const [fallo, setFallo] = useState<string | null>(null);
  // A2: adónde lleva el error de Zernio al confirmar (reconectar la cuenta → Cuentas; la clave → Ajustes).
  const [destinoFallo, setDestinoFallo] = useState<string | null>(null);
  // Regla 22 (FR-045): sin conexión, «Reintentar» repite una vez, al pulsarlo, la petición de vista previa. Tras un «Confirmar»
  // fallido también pide otra vista previa (el token es de un solo uso): nunca publica sin volver a confirmar.
  const [repetir, setRepetir] = useState<(() => void) | null>(null);
  const falloRed = useFalloRed();
  const [hecha, setHecha] = useState<Hecha | null>(null);
  // N6 (FR-031): tras un 409 regla_30_minutos, la primera hora libre de la cuenta (valor del campo «Programar para»).
  const [hueco, setHueco] = useState<string | null>(null);
  // R3-11, mejora 1: tras un 422 trial_sin_seguidores se ofrece «Publicar como Reel normal».
  const [sinSeguidores, setSinSeguidores] = useState(false);
  // FR-028b: reintento a mano de una fallida o dudosa. Pasa por su propia vista previa (que avisa de que antes se comprueba en Zernio).
  const [reintento, setReintento] = useState<string | null>(null);
  const [pidiendoReintento, setPidiendoReintento] = useState<string | null>(null);
  // La publicación del reintento en curso, guardada con la propia acción: Reintentar tras un «Confirmar» sin red la repite
  // aunque la lista de recientes se esté recargando (antes se buscaba en ella y, si no estaba, se pedía otra vista del formulario).
  const reintentoDe = useRef<Reciente | null>(null);
  // R3-11, hallazgo 4: «Marcar como borrada» (Zernio no deja despublicar en Instagram). Pide un segundo paso antes de enviar.
  const [preguntaBorrada, setPreguntaBorrada] = useState<string | null>(null);
  const [marcandoBorrada, setMarcandoBorrada] = useState<string | null>(null);
  const [falloBorrada, setFalloBorrada] = useState<string | null>(null);
  // Adónde va el foco del teclado en el siguiente pintado (spec 2026-12-14-marcar-borrada-foco): al abrir la confirmación,
  // a «Cancelar»; al cancelar o si falla, a «Marcar como borrada»; tras marcarla, a su estado nuevo.
  const focoBorrada = useRef<{ id: string; a: "cancelar" | "marcar" | "estado" } | null>(null);
  /** Ref de un elemento de la tarjeta: si es el destino pendiente, recibe el foco (una sola vez). */
  const enfocarSi = (id: string, a: "cancelar" | "marcar" | "estado") => (el: HTMLElement | null) => {
    const f = focoBorrada.current;
    if (el && f && f.id === id && f.a === a) {
      focoBorrada.current = null;
      el.focus();
    }
  };
  // ?version= que no existe (o ya no está): se avisa y se quita del selector.
  const [enlaceRoto, setEnlaceRoto] = useState(false);
  const roto = enlaceVersionRoto({ versionEnlace: inicial.versionId, versionId, buscando: buscandoClip, clips, clipId, versiones });
  useEffect(() => {
    if (!roto) return;
    setEnlaceRoto(true);
    setVersionId("");
  }, [roto]);
  // La vista del reintento sale debajo del formulario: se lleva la vista hasta ella.
  useEffect(() => {
    // FR-042: con «reducir movimiento», sin desplazamiento suave (como en Vídeos).
    if (reintento && vista) document.getElementById("titulo-vista")?.scrollIntoView({ block: "start", behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }, [reintento, vista]);

  const todas: Cuenta[] = cuentas.carga.cargando ? [] : (cuentas.carga.datos?.cuentas ?? []);
  const activas = todas.filter((c) => c.estado === "activa");
  const cuenta = cuentaElegida(cuentaId, activas);
  const redCuenta = activas.find((c) => c.id === cuenta)?.red;
  const hayJugo = !!redCuenta && redesJugo.includes(redCuenta);
  const ultimos = recientes.carga.cargando ? undefined : recientes.carga.datos?.ultimos_tipos;
  // Seguidores en Zernio, solo si no hay tipo en la URL ni último tipo de la cuenta: con menos de 200, Post normal.
  const faltaTipo = !tipoAMano && !params.get("tipo") && ultimos !== undefined && !ultimos[cuenta] && !!cuenta && !carruselId;
  const [seguidores, setSeguidores] = useState<{ cuenta: string; n: number | null } | null>(null);
  useEffect(() => {
    if (!faltaTipo || seguidores?.cuenta === cuenta) return;
    let vale = true;
    void llamar<{ seguidores: number | null }>(`/api/cuentas/${encodeURIComponent(cuenta)}/seguidores`).then((r) => {
      if (vale) setSeguidores({ cuenta, n: r.error ? null : r.datos.seguidores }); // sin dato, se queda en Trial como antes
    });
    return () => {
      vale = false;
    };
  }, [faltaTipo, cuenta, seguidores?.cuenta]);
  const tipo = tipoAMano ?? tipoInicial({ url: params.get("tipo"), ultimo: ultimos?.[cuenta], seguidores: seguidores?.cuenta === cuenta ? seguidores.n : null });
  const hashtags = contarHashtags(texto);
  const pedido = useMemo(
    () => ({ version_id: carruselId ? "" : versionId, carrusel_id: carruselId, cuenta_social_id: cuenta, tipo: carruselId ? "normal" : tipo, texto, programada_para: programada ? new Date(programada).toISOString() : "", usar_jugo: hayJugo && usarJugo }),
    [versionId, carruselId, cuenta, tipo, texto, programada, hayJugo, usarJugo],
  );
  const clave = reintento ? claveReintento(reintento) : clavePedido(pedido);
  const nombres = new Map(todas.map((c) => [c.id, `@${c.usuario}`]));
  const ocupado = pidiendo || publicando || pidiendoReintento !== null;
  const listo = (!!pedido.version_id.trim() || !!pedido.carrusel_id.trim()) && !!pedido.cuenta_social_id && !ocupado;
  const vigente = puedeConfirmar(vista, pedidoVista, clave);
  const cambiada = !!vista && pedidoVista !== clave;

  function mensaje(e: { codigo: string; mensaje: string }): string {
    return e.codigo === "error_red" ? t("app.error_red") : e.mensaje;
  }

  /** Enseña el fallo; si es «sin conexión», guarda qué repetir con Reintentar. */
  function fallar(e: { codigo: string; mensaje: string; accion?: string }, otraVez: () => void) {
    const { texto, sinRed } = falloRed(e, mensaje(e));
    setFallo(texto);
    setDestinoFallo(destinoAccionZernio(e.accion));
    setRepetir(() => (sinRed ? otraVez : null));
  }

  /** `programadaLocal`: la hora de «Programar a esa hora», que aún no ha llegado al estado del campo. */
  async function pedirVista(programadaLocal: string = programada, tipoLocal: "trial" | "normal" | null = null) {
    setPidiendo(true);
    setSinSeguidores(false);
    setFallo(null);
    setRepetir(null);
    setHecha(null);
    setVista(null);
    setReintento(null);
    setHueco(null);
    const actual = { ...pedido, ...(tipoLocal && !carruselId ? { tipo: tipoLocal } : {}), programada_para: programadaLocal ? new Date(programadaLocal).toISOString() : "" };
    const cuerpo = cuerpoVistaPrevia(actual);
    const r = await llamar<VistaPrevia>("/api/publicaciones/vista-previa", { metodo: "POST", cuerpo });
    if (r.error) {
      // FR-031: por debajo de 30 min se ofrece la primera hora libre (la subida más reciente de esa cuenta + 30 min).
      if (r.error.codigo === "regla_30_minutos") {
        const l = await llamar<{ publicaciones: Reciente[] }>("/api/publicaciones");
        const h = l.error ? null : primeraHoraValida(l.datos.publicaciones, actual.cuenta_social_id, actual.programada_para ? new Date(actual.programada_para) : new Date());
        if (h) setHueco(valorFechaLocal(h));
      }
      if (r.error.codigo === "trial_sin_seguidores") setSinSeguidores(true);
      setPidiendo(false);
      return fallar(r.error, () => void pedirVista(programadaLocal, tipoLocal));
    }
    setPidiendo(false);
    setVista(r.datos);
    setPedidoVista(clavePedido(actual));
    setVersionVista(cuerpo.version_id ?? "");
  }

  /** «Programar a esa hora»: rellena «Programar para» y vuelve a pedir la vista previa (regla 1: nada se publica sin confirmar). */
  function programarEnHueco() {
    if (!hueco) return;
    setConFecha(true);
    setProgramada(hueco);
    void pedirVista(hueco);
  }

  /** R3-11, mejora 1: pasa el tipo a normal y vuelve a pedir la vista previa (regla 1: nada se publica sin confirmar). */
  function publicarComoNormal() {
    setTipo("normal");
    void pedirVista(programada, "normal");
  }

  /** Abre o cierra la confirmación de «Marcar como borrada» llevando el foco a «Cancelar» o de vuelta al botón. */
  function preguntarBorrada(p: Reciente, abrir: boolean) {
    if (abrir) setFalloBorrada(null);
    focoBorrada.current = { id: p.id, a: abrir ? "cancelar" : "marcar" };
    setPreguntaBorrada(abrir ? p.id : null);
  }

  /**
   * R3-11, hallazgo 4: POST /api/publicaciones/:id/borrada tras confirmar; luego relee la lista sin pasar por el esqueleto
   * (así la fila sigue ahí y el foco va a su estado nuevo; si falla, vuelve al botón y el aviso se anuncia solo).
   */
  async function marcarBorrada(p: Reciente) {
    setMarcandoBorrada(p.id);
    setFalloBorrada(null);
    const r = await llamar<{ publicacion: Reciente }>(`/api/publicaciones/${encodeURIComponent(p.id)}/borrada`, { metodo: "POST" });
    focoBorrada.current = { id: p.id, a: r.error ? "marcar" : "estado" };
    setMarcandoBorrada(null);
    setPreguntaBorrada(null);
    if (r.error) setFalloBorrada(mensaje(r.error));
    recientes.refrescar();
  }

  /** Vista previa de un reintento (POST /api/publicaciones/vista-previa { reintentar_id }); se confirma con el mismo botón. */
  async function pedirReintento(p: Reciente) {
    setPidiendoReintento(p.id);
    setFallo(null);
    setRepetir(null);
    setHueco(null);
    setSinSeguidores(false);
    setHecha(null);
    setVista(null);
    const r = await llamar<VistaPrevia>("/api/publicaciones/vista-previa", { metodo: "POST", cuerpo: { reintentar_id: p.id } });
    setPidiendoReintento(null);
    if (r.error) {
      recientes.recargar();
      return fallar(r.error, () => void pedirReintento(p));
    }
    reintentoDe.current = p;
    setReintento(p.id);
    setVista(r.datos);
    setPedidoVista(claveReintento(p.id));
    setVersionVista(p.version_id ?? "");
  }

  async function confirmar() {
    if (!vista || !vigente) return;
    const deReintento = reintento && reintentoDe.current?.id === reintento ? reintentoDe.current : null;
    setPublicando(true);
    setFallo(null);
    setRepetir(null);
    const r = await llamar<{ publicacion: Hecha; avisos?: string[]; avisos_en?: string[] }>("/api/publicaciones", { metodo: "POST", cuerpo: { confirmar: true, token_confirmacion: vista.token_confirmacion } });
    setPublicando(false);
    setVista(null); // el token es de un solo uso: pase lo que pase, hay que pedir otra vista previa
    setPedidoVista(null);
    setReintento(null);
    if (r.error) {
      recientes.recargar();
      return fallar(r.error, () => void (deReintento ? pedirReintento(deReintento) : pedirVista()));
    }
    setHecha({ ...r.datos.publicacion, avisos: avisosIdioma(r.datos.avisos ?? [], r.datos.avisos_en, idioma) });
    recientes.recargar();
  }

  // Publicaciones recientes: tarjetas con la foto del gancho y el estado en color (maqueta v3).
  const tipoDe = (p: Reciente) => (p.carrusel_id ? t("c7.pub_tipo_carrusel") : p.tipo === "trial" ? t("c.pub_tipo_trial_corto") : t("c.pub_tipo_normal"));
  const cuandoDe = (p: Reciente) => p.publicada_en ?? p.creado_en;
  /** Estado de la fila: una programada dice para cuándo (antes salía «Pendiente» sin más). */
  const estadoDe = (p: Reciente) => {
    const prog = p.retirada_en ? null : programadaPara(p);
    return prog ? t("c.pub_programada_para", { fecha: fecha(prog, idioma) }) : t(estadoVisible(p).clave as "c.pub_estado_pendiente");
  };
  /** Enlace al post y vistas, si los hay (mejoras 19-dic). */
  const extrasDe = (p: Reciente) =>
    (p.url || p.vistas != null) && (
      <span className="sub inline-flex flex-wrap items-center gap-2">
        {p.vistas != null && <span className="tabular-nums">{t("c.pub_vistas", { n: p.vistas.toLocaleString(idioma === "en" ? "en-US" : "es-ES") })}</span>}
        {p.url && /^https?:\/\//.test(p.url) && (
          <a href={p.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 underline" aria-label={deFila(p, t("c.pub_ver_post"))}>
            <ExternalLink className="i14" />{t("c.pub_ver_post")}
          </a>
        )}
      </span>
    );
  /** Nombre accesible de una acción de la fila: empieza por el texto visible y dice de qué publicación es. */
  const deFila = (p: Reciente, accion: string) => t("c.pub_accion_de", { accion, cuenta: nombres.get(p.cuenta_social_id) ?? "—", fecha: fecha(cuandoDe(p), idioma) });
  /** Botones de una publicación reciente (reintentar; marcar como borrada y su confirmación), con 40 px de alto. */
  function accionesDe(p: Reciente) {
    const btn = "btn btn-borde btn-peq !min-h-10";
    const textoReintento = pidiendoReintento === p.id ? t("pub3.reintentando") : t("pub3.reintentar");
    return (
      <>
        {ofreceReintento(p) && (
          <button type="button" className={btn} aria-label={deFila(p, textoReintento)} disabled={ocupado} onClick={() => void pedirReintento(p)}>
            <RotateCw className="i14" />
            {textoReintento}
          </button>
        )}
        {ofreceMarcarBorrada(p) && preguntaBorrada !== p.id && (
          <button type="button" className={btn} aria-label={deFila(p, t("c.pub_marcar_borrada"))} disabled={ocupado || marcandoBorrada !== null} ref={enfocarSi(p.id, "marcar")} onClick={() => preguntarBorrada(p, true)}>
            <Trash2 className="i14" />
            {t("c.pub_marcar_borrada")}
          </button>
        )}
        {ofreceMarcarBorrada(p) && preguntaBorrada === p.id && (
          <div
            role="group"
            aria-label={deFila(p, t("c.pub_marcar_borrada"))}
            onKeyDown={(e) => {
              if (e.key === "Escape" && marcandoBorrada === null) {
                e.preventDefault();
                preguntarBorrada(p, false);
              }
            }}
            className="flex w-full flex-col items-stretch gap-2 text-left">
            <p className="sub">{t("c.pub_marcar_borrada_pregunta")}</p>
            <span className="inline-flex flex-wrap gap-2">
              <button type="button" className={btn} disabled={marcandoBorrada !== null} ref={enfocarSi(p.id, "cancelar")} onClick={() => preguntarBorrada(p, false)}>{t("c.pub_marcar_borrada_no")}</button>
              <button type="button" className="btn btn-peligro btn-peq !min-h-10" disabled={marcandoBorrada !== null} onClick={() => void marcarBorrada(p)}>{t("c.pub_marcar_borrada_si")}</button>
            </span>
          </div>
        )}
      </>
    );
  }

  /** Cualquier cambio del pedido quita la ayuda de hueco o de seguidores y la vista de un reintento (como antes el formulario). */
  function tocado() {
    setHueco(null);
    setSinSeguidores(false);
    if (reintento) {
      setReintento(null);
      setVista(null);
      setPedidoVista(null);
    }
  }

  function elegirClip(id: string) {
    tocado();
    setBuscandoClip(false);
    setEnlaceRoto(false);
    setClipId(id);
    setVersionId("");
  }

  /** Lleva a otro paso y, en el siguiente pintado, el foco a su tarjeta (el botón pulsado se oculta). */
  function irAPaso(n: number) {
    focoPaso.current = true;
    setPasoVisto(n);
  }

  // `paso`: hasta dónde se puede llegar con lo elegido; `visible`: el que se enseña (nunca más allá de `paso`).
  const paso = pasoPublicar({ versionId, carruselId, cuenta });
  const visible = Math.min(pasoVisto, paso);
  const etiquetaDe = (c: ClipOpcion) => etiquetaClip(c, indicesClips.get(c.id) ?? 0, t("b.ver.editado"), edicionesClips.get(c.id));
  const clipElegido = Array.isArray(clips) ? clips.find((c) => c.id === clipId) : undefined;
  const listos = Array.isArray(clips) ? clips.filter((c) => c.estado === "con_versiones").length : 0;
  const filtroVisto = filtro === "listos" && listos === 0 ? "todos" : filtro;
  const enRejilla = Array.isArray(clips) ? clipsVisibles(clips, filtroVisto, clipId) : [];
  /** La miniatura de lo que se va a publicar (pasos 2 y 3): el carrusel, la versión elegida o un hueco que dice qué falta. */
  const miniatura = carruselId ? (
    <PubVideo id={carruselId} poster={null} frase={tituloCarrusel || t("c7.pub_carrusel")} />
  ) : (
    <PubVideo id={versionId || "nada"} poster={versionId ? `/api/versiones/${encodeURIComponent(versionId)}/poster` : null} frase={clipElegido ? clipElegido.gancho?.trim() || etiquetaDe(clipElegido) : t("pub3.falta_clip")} />
  );
  // Si se pierde lo elegido (otro clip, enlace roto, sin carrusel), el paso vuelve al que toca: «Siguiente» decide de nuevo.
  useEffect(() => {
    if (pasoVisto > paso) setPasoVisto(paso);
  }, [pasoVisto, paso]);
  useEffect(() => {
    if (!focoPaso.current) return;
    focoPaso.current = false;
    document.getElementById(`pub3-paso-${visible}`)?.focus();
  }, [visible]);
  const textoResumen = texto.trim() ? texto.trim() : hayJugo && usarJugo && !carruselId ? t("pub3.texto_del_jugo") : t("pub3.texto_de_version");

  return (
    <section className="entra flex flex-col gap-4" aria-labelledby="titulo-pantalla">
      <div>
        {/* El título se ve en la cabecera azul: aquí solo para lectores de pantalla. */}
        <h1 id="titulo-pantalla" className="sr-only">{t("c.titulo_publicar")}</h1>
        <p className="sub">{t("c.pub_sub")}</p>
      </div>

      <nav aria-label={t("pub3.pasos")} className="pub3-recorrido">
        {([[1, "pub3.paso_clip"], [2, "pub3.paso_cuenta"], [3, "pub3.paso_publicar"]] as const).map(([n, clave]) => (
          <span key={n} className="contents">
            {n > 1 && <ChevronRight className="flecha i14" aria-hidden="true" />}
            <button type="button" aria-current={visible === n ? "step" : undefined} className={n < visible ? "hecho" : undefined} disabled={n > paso} onClick={() => irAPaso(n)}>
              <i aria-hidden="true">{n}</i>
              {t(clave)}
            </button>
          </span>
        ))}
      </nav>

      {enlaceRoto && <p role="alert" className="aviso-caja [overflow-wrap:anywhere]">{t("pub3.enlace_roto")}</p>}

      {/* Los cambios de texto y fecha quitan las ayudas de la vista anterior (antes lo hacía el formulario). */}
      <div className="flex flex-col gap-4" onChange={tocado}>
        <div id="pub3-paso-1" className="vidrio tarjeta scroll-mt-4" tabIndex={-1} hidden={visible !== 1}>
          {carruselId ? (
            <div className="flex min-w-0 flex-col gap-1.5">
              <h2 className="text-base font-bold">{t("c7.pub_carrusel")}</h2>
              <p className="[overflow-wrap:anywhere]"><b>{tituloCarrusel || t("c7.pub_carrusel")}</b></p>
              {falloCarrusel && <AvisoFallo tipo="red" reintentar={() => setVueltaCarrusel((n) => n + 1)} />}
              <span className="sub">{t("c7.pub_carrusel_ayuda")}</span>
              <button type="button" className="btn btn-borde btn-peq self-start" onClick={() => { setCarruselId(""); setVista(null); setPedidoVista(null); }}>{t("c7.pub_quitar_carrusel")}</button>
            </div>
          ) : (
            <>
              <div className="fila mb-3 flex-wrap">
                <h2 className="text-base font-bold">{t("pub3.que_publicamos")}</h2>
                <span className="sp" />
                {Array.isArray(clips) && clips.length > 0 && (
                  <div className="periodos" role="group" aria-label={t("pub3.filtros")}>
                    <button type="button" aria-pressed={filtroVisto === "listos"} disabled={listos === 0} onClick={() => setFiltro("listos")}>{t("pub3.filtro_listos", { n: listos })}</button>
                    <button type="button" aria-pressed={filtroVisto === "todos"} onClick={() => setFiltro("todos")}>{t("pub3.filtro_todos", { n: clips.length })}</button>
                  </div>
                )}
              </div>
              {clips === "cargando" ? (
                <Esqueleto filas={3} />
              ) : clips === "fallo" ? (
                <p role="alert" className="sub">{t("app.error_red")} <button type="button" className="underline" onClick={recargarClips}>{t("app.reintentar")}</button></p>
              ) : clips.length === 0 ? (
                <Vacio texto={t("c.pub_sin_clips")} boton={t("vacio.ir_versiones")} href="/versiones" />
              ) : (
                <ul className="pub3-galeria">
                  {enRejilla.map((c) => {
                    const etiqueta = etiquetaDe(c);
                    const elegido = c.id === clipId;
                    return (
                      <li key={c.id} data-clip={c.id}>
                        <PubVideo
                          id={c.id}
                          poster={`/api/clips/${encodeURIComponent(c.id)}/poster`}
                          video={`/api/clips/${encodeURIComponent(c.id)}/video`}
                          frase={c.gancho?.trim() || etiqueta}
                          etiqueta={elegido ? `${etiqueta} · ${t("pub3.elegido")}` : t("pub3.elegir_clip", { clip: etiqueta })}
                          elegido={elegido}
                          insignia={minutosSegundos(c.fin_s - c.inicio_s)}
                          pie={<b>{etiqueta}</b>}
                          alPulsar={() => elegirClip(c.id)}
                        />
                      </li>
                    );
                  })}
                </ul>
              )}
              {(clipId || versionId) && (
                <div className="mt-4 flex flex-col gap-2">
                  <h3 id="titulo-version">{t("pub3.elige_version")}</h3>
                  <div className="pub3-versiones" role="group" aria-labelledby="titulo-version" aria-describedby="ayuda-version">
                    {/* Una versión que llega por ?version= se mantiene aunque aún no se haya elegido su clip. */}
                    {versionId && !(Array.isArray(versiones) && versiones.some((v) => v.id === versionId)) && (
                      <button type="button" className="pub3-version" data-version={versionId} aria-pressed="true">
                        <PosterReel versionId={versionId} className="h-[32px] w-[18px] rounded" />
                        {etiquetaVersionReserva(buscandoClip, (k) => t(k as "p.pub_version_enlace"))}
                      </button>
                    )}
                    {Array.isArray(versiones) &&
                      versiones.map((v, i) => (
                        <button key={v.id} type="button" className="pub3-version" data-version={v.id} aria-pressed={v.id === versionId} disabled={!v.limpio} onClick={() => { tocado(); setEnlaceRoto(false); setVersionId(v.id); }}>
                          <PosterReel versionId={v.id} className="h-[32px] w-[18px] rounded" />
                          {etiquetaVersion(v.formato, i, (k) => t(k as "b.ver.formato_base"))}
                          {!v.limpio && <span className="sub">({t("pub3.version_sucia")})</span>}
                        </button>
                      ))}
                  </div>
                  <span id="ayuda-version" className="sub">{versiones === "cargando" ? t("app.cargando") : versiones === "fallo" ? t("app.error_red") : Array.isArray(versiones) && versiones.length === 0 ? t("c.pub_sin_versiones") : t("c.pub_version_ayuda")}</span>
                </div>
              )}
            </>
          )}
          <div className="fila mt-4">
            <span className="sp" />
            <button type="button" className="btn btn-primario" disabled={paso < 2} onClick={() => irAPaso(2)}>{t("pub3.siguiente")}<ArrowRight className="i14" /></button>
          </div>
        </div>

        <div id="pub3-paso-2" className="vidrio tarjeta scroll-mt-4" tabIndex={-1} hidden={visible !== 2}>
          <div className="pub3-estudio">
            {miniatura}
            <div className="flex min-w-0 flex-col gap-5">
              <div className="flex flex-col gap-2.5">
                <h2 className="text-base font-bold">{t("pub3.en_que_cuenta")}</h2>
                {cuentas.carga.cargando ? (
                  <Esqueleto filas={2} />
                ) : cuentas.carga.fallo ? (
                  <AvisoFallo tipo={cuentas.carga.fallo} reintentar={cuentas.recargar} />
                ) : activas.length === 0 ? (
                  <div className="vacio flex flex-col items-center gap-3">
                    <p>{t("c.pub_sin_cuentas")}</p>
                    <Link href="/cuentas" className="btn btn-borde">{t("c.pub_ir_cuentas")}</Link>
                  </div>
                ) : (
                  <div className="pub3-cuentas" role="group" aria-label={t("pub3.en_que_cuenta")}>
                    {activas.map((c) => (
                      <button key={c.id} type="button" className="pub3-cuenta" data-cuenta={c.id} aria-pressed={c.id === cuenta} onClick={() => { tocado(); setCuentaId(c.id); }}>
                        <span className={`pub3-avatar ${c.red ?? "instagram"}`} aria-hidden="true">{(c.usuario[0] ?? "?").toUpperCase()}</span>
                        <span className="min-w-0">@{c.usuario}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex flex-col gap-1.5">
                <div className="fila flex-wrap">
                  <label htmlFor="pub3-texto" className="text-base font-bold">{t("c.pub_texto")}</label>
                  <span className="sp" />
                  {hayJugo && !carruselId && (
                    <button type="button" className="btn btn-borde btn-peq" aria-pressed={usarJugo} onClick={() => { tocado(); jugoAMano.current = versionId; setUsarJugo(!usarJugo); }}>
                      <Citrus className="i14" />
                      {t("pub3.usar_jugo")}
                    </button>
                  )}
                </div>
                {falloJugo && !carruselId && <AvisoFallo tipo={falloJugo} reintentar={() => setVueltaJugo((n) => n + 1)} />}
                <textarea id="pub3-texto" rows={3} maxLength={2200} value={texto} onChange={(e) => setTexto(e.target.value)} placeholder={hayJugo && usarJugo && !carruselId ? t("jugo.usar_en_publicar") : undefined} aria-describedby="ayuda-texto contador-texto" />
                <span className="flex flex-wrap gap-2">
                  <span id="ayuda-texto" className="sub min-w-0 flex-1">{t(carruselId ? "c7.pub_texto_ayuda" : "c.pub_texto_ayuda")}</span>
                  <span id="contador-texto" className="sub tabular-nums">{texto.length}/2200</span>
                </span>
                {hashtags > MAX_HASHTAGS && <span role="status" className="aviso-caja">{t("c.pub_hashtags_muchos", { n: hashtags })}</span>}
              </div>

              <div className="flex flex-col gap-2.5">
                <h2 id="etiqueta-tipo" className="text-base font-bold">{t("pub3.como_subimos")}</h2>
                {/* Dos tarjetas con aria-pressed (Tab y Enter/Espacio). Un carrusel va siempre como post normal. */}
                <div className="pub3-tipo" role="group" aria-labelledby="etiqueta-tipo">
                  {(["trial", "normal"] as const).map((v) => (
                    <button key={v} type="button" className="pub3-opcion" aria-pressed={pedido.tipo === v} disabled={!!carruselId && v === "trial"} onClick={() => { tocado(); setTipo(v); }}>
                      <span className="icono" aria-hidden="true">{v === "trial" ? <FlaskConical /> : <Film />}</span>
                      <span className="min-w-0">
                        <b>{t(v === "trial" ? "c.pub_tipo_trial_corto" : "c.pub_tipo_post_normal")}</b>
                        <small>{t(v === "trial" ? "pub3.trial_linea" : "pub3.normal_linea")}</small>
                      </span>
                    </button>
                  ))}
                </div>
                {carruselId && <span className="sub">{t("c7.pub_tipo_solo_normal")}</span>}
              </div>
              <div className="fila">
                <span className="sp" />
                <button type="button" className="btn btn-primario pub3-btn" disabled={paso < 3} onClick={() => irAPaso(3)}>{t("pub3.revisar")}<ArrowRight className="i14" /></button>
              </div>
            </div>
          </div>
        </div>

        <div id="pub3-paso-3" className="vidrio tarjeta scroll-mt-4" tabIndex={-1} hidden={visible !== 3}>
          <div className="pub3-resumen">
            {miniatura}
            <div className="flex min-w-0 flex-col gap-3">
              <h2 className="text-xl font-bold">{t("pub3.todo_listo")}</h2>
              {/* Los dos piden la vista previa: nada se publica sin «Confirmar y publicar» (regla 1). Arriba, a la vista. */}
              <div className="fila flex-wrap">
                <button type="button" className="btn btn-primario pub3-btn" disabled={!listo} onClick={() => { setConFecha(false); setProgramada(""); void pedirVista(""); }}><Send />{t("c.pub_publicar_ahora")}</button>
                <button type="button" className="btn btn-borde pub3-btn" disabled={!listo || (conFecha && !programada)} aria-expanded={conFecha} onClick={() => (conFecha ? void pedirVista() : setConFecha(true))}><CalendarClock />{t("c.pub_programar_boton")}</button>
                {pidiendo && <span className="sub" role="status">{t("c.pub_pidiendo")}</span>}
              </div>
              {conFecha && (
                <label className="flex min-w-0 flex-col gap-1.5">
                  <span className={ET}>{t("c.pub_programar")}</span>
                  <input type="datetime-local" value={programada} onChange={(e) => setProgramada(e.target.value)} aria-describedby="ayuda-prog" required autoFocus className="self-start" />
                  <span id="ayuda-prog" className="sub">{t("c.pub_programar_ayuda")}</span>
                </label>
              )}
              <dl>
                <dt>{t("pub3.dt_cuenta")}</dt>
                <dd>{cuenta ? (nombres.get(cuenta) ?? "—") : t("pub3.falta_cuenta")}</dd>
                <dt>{t("pub3.dt_tipo")}</dt>
                <dd>{t(pedido.tipo === "trial" ? "c.pub_tipo_trial_corto" : "c.pub_tipo_post_normal")}</dd>
                <dt>{t("pub3.dt_cuando")}</dt>
                <dd>{conFecha && programada && !Number.isNaN(new Date(programada).getTime()) ? fecha(new Date(programada).toISOString(), idioma) : t("pub3.ahora")}</dd>
                <dt>{t("pub3.dt_texto")}</dt>
                <dd className="line-clamp-2">{textoResumen}</dd>
              </dl>
            </div>
          </div>
        </div>
      </div>
      {fallo && (
        <div role="alert" className="aviso-caja flex flex-wrap items-center gap-3">
          <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{fallo}</span>
          {repetir && <BotonReintentar alPulsar={repetir} desactivado={ocupado} />}
          {destinoFallo && <Link href={destinoFallo} className="btn btn-borde">{t(destinoFallo === "/cuentas" ? "c.pub_ir_cuentas" : "p.ia_ir_ajustes")}</Link>}
        </div>
      )}
      {fallo && sinSeguidores && (
        <div className="alerta flex-wrap">
          <button type="button" className="btn btn-primario" disabled={ocupado} onClick={publicarComoNormal}>{t("r311.publicar_como_normal")}</button>
        </div>
      )}
      {fallo && hueco && (
        <div className="alerta flex-wrap">
          <CalendarClock />
          <p className="min-w-0 flex-1 [overflow-wrap:anywhere]">{t("n6.hueco", { hora: new Date(hueco).toLocaleString(idioma === "en" ? "en-US" : "es-ES", { dateStyle: "medium", timeStyle: "short" }) })}</p>
          <button type="button" className="btn btn-primario" disabled={ocupado} onClick={programarEnHueco}><CalendarClock />{t("n6.programar_a_esa_hora")}</button>
        </div>
      )}

      {vista && (
        <div className="vidrio tarjeta flex flex-col gap-3" role="region" aria-labelledby="titulo-vista">
          <h2 id="titulo-vista" className="flex items-center gap-2 text-base font-bold"><Eye />{t(reintento ? "pub3.reintento_titulo" : "c.pub_vista_titulo")}</h2>
          {versionVista && <video key={versionVista} src={urlVideoVersion(versionVista)} controls playsInline preload="metadata" aria-label={t("c.pub_vista_video")} className="max-h-[60vh] w-auto max-w-full self-start rounded-xl bg-black" />}
          <p className="[overflow-wrap:anywhere]">{textoIdioma(vista.que_pasara, (vista as VistaPrevia & { que_pasara_en?: string }).que_pasara_en, idioma)}</p>
          {reintento && <p className="aviso-caja info" role="note">{t("pub3.reintento_ayuda")}</p>}
          {!reintento && programada && !Number.isNaN(new Date(programada).getTime()) && (
            <p className="sub">{t("c.pub_hora_local", { fecha: new Date(programada).toLocaleString(idioma === "en" ? "en-US" : "es-ES", { dateStyle: "full", timeStyle: "short" }) })}</p>
          )}
          <p className="sub">{t("c.pub_coste")}: {vista.coste_creditos === null || vista.coste_creditos === 0 ? t("c.pub_coste_ninguno") : vista.coste_creditos}</p>
          {vista.avisos.length > 0 && (
            <div className="aviso-caja info" role="note">
              <p className="font-semibold">{t("c.pub_avisos")}</p>
              <ul className="ml-4 list-disc">{avisosIdioma(vista.avisos, (vista as VistaPrevia & { avisos_en?: string[] }).avisos_en, idioma).map((a, i) => <li key={i} className="[overflow-wrap:anywhere]">{a}</li>)}</ul>
            </div>
          )}
          <div className="aviso-caja info" role="note">
            <p className="font-semibold">{t("c.pub_antes_titulo")}</p>
            <p>{t("c.pub_antes_texto")}</p>
          </div>
          {cambiada ? (
            <p className="aviso-caja info" role="status">{t("c.pub_cambiada")}</p>
          ) : vigente ? (
            <>
              <p className="sub">{t("c.pub_caduca", { hora: fecha(vista.caduca_en, idioma) })}</p>
              <div>
                <button className="btn btn-primario" disabled={publicando} onClick={() => void confirmar()}><Send />{publicando ? t("c.pub_publicando") : t("c.pub_confirmar")}</button>
              </div>
            </>
          ) : (
            <p className="aviso-caja info" role="status">{t("c.pub_caducada")}</p>
          )}
        </div>
      )}

      {hecha && (
        <div className="vidrio tarjeta flex flex-col gap-2" role="status">
          <h2 className="text-base font-bold">{t("c.pub_resultado")}</h2>
          <p>
            <span className={`chip ${hecha.estado === "publicada" ? "ok" : "aviso"}`}>{t(`c.pub_estado_${hecha.estado}`)}</span>{" "}
            {hecha.estado === "publicada" ? t("c.pub_ok_publicada") : t("c.pub_ok_pendiente")}
          </p>
          {!!hecha.avisos?.length && (
            <div className="aviso-caja info" role="note">
              <p className="font-semibold">{t("c.pub_avisos")}</p>
              <ul className="ml-4 list-disc">{hecha.avisos.map((a, i) => <li key={i} className="[overflow-wrap:anywhere]">{a}</li>)}</ul>
            </div>
          )}
          {hecha.zernio_post_id && <p className="sub [overflow-wrap:anywhere]">Zernio: {hecha.zernio_post_id}</p>}
          {hecha.url && <p className="sub [overflow-wrap:anywhere]">{hecha.url}</p>}
          <p><Link href="/logs" className="btn btn-borde"><ScrollText />{t("c.pub_ver_logs")}</Link></p>
        </div>
      )}

      <div className="vidrio tarjeta">
        <h2 className="mb-3 text-base font-bold">{t("c.pub_recientes")}</h2>
        {recientes.carga.cargando ? (
          <Esqueleto filas={3} />
        ) : recientes.carga.fallo ? (
          <AvisoFallo tipo={recientes.carga.fallo} reintentar={recientes.recargar} />
        ) : recientes.carga.datos.publicaciones.length === 0 ? (
          <Vacio texto={t("c.pub_recientes_vacio")} boton={t("vacio.ir_versiones")} href="/versiones" />
        ) : (
          <>
            {falloBorrada && <p role="alert" className="sub mb-2">{falloBorrada}</p>}
            {/* Tarjetas con la foto del gancho y el estado en color; todo a la vista también en móvil. */}
            <ul className="pub3-galeria pub3-recientes">
              {recientes.carga.datos.publicaciones.slice(0, verRecientes).map((p) => {
                const cuentaP = nombres.get(p.cuenta_social_id) ?? "—";
                return (
                  <li key={p.id}>
                    <PubVideo
                      id={p.id}
                      poster={p.version_id ? `/api/versiones/${encodeURIComponent(p.version_id)}/poster` : null}
                      frase={p.gancho?.trim() || cuentaP}
                      esquina={<span className={`chip ${estadoVisible(p).chip}`} tabIndex={-1} ref={p.retirada_en ? enfocarSi(p.id, "estado") : undefined}>{estadoDe(p)}</span>}
                      pie={
                        <>
                          <b>{cuentaP}</b>
                          <span className="flex flex-wrap items-center gap-1.5">
                            <span className="chip gris">{tipoDe(p)}</span>
                            <time className="tabular-nums" dateTime={cuandoDe(p)}>{fecha(cuandoDe(p), idioma)}</time>
                          </span>
                        </>
                      }
                    />
                    {p.error && <p className="sub [overflow-wrap:anywhere]">{enIdioma(p.error, p.error_en, idioma)}</p>}
                    {p.reintentable && p.estado === "pendiente" && <p className="sub">{t("c.pub_dudosa")}</p>}
                    {extrasDe(p)}
                    {(ofreceReintento(p) || ofreceMarcarBorrada(p)) && <div className="flex flex-wrap gap-2">{accionesDe(p)}</div>}
                  </li>
                );
              })}
            </ul>
            {recientes.carga.datos.publicaciones.length > verRecientes && (
              <div className="mt-3 flex justify-center">
                <button type="button" className="btn btn-borde btn-peq" onClick={() => setVerRecientes((n) => n + 20)}>{t("c.pub_ver_mas")}</button>
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
}
