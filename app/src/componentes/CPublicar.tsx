"use client";
// Pantalla Publicar (zona C): cuenta + versión → vista previa → confirmar con el token → resultado y recientes.
// C7: con ?carrusel=<id> se publica ese carrusel cerrado en lugar de una versión (siempre publicación normal).
// Nunca publica sin que la persona pulse «Confirmar y publicar», y ese botón solo existe tras una vista previa vigente del mismo pedido.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import type { VistaPrevia } from "@/contratos/tipos";
import { llamar } from "@/lib/llamar";
import { enIdioma } from "@/lib/errores-ui";
import { cuentaElegida, clavePedido, cuerpoVistaPrevia, estadoVisible, puedeConfirmar, seleccionInicial, etiquetaVersion, etiquetaClip, urlVideoVersion, buscarClipDeVersion, etiquetaVersionReserva, textoIdioma, claveReintento, ofreceReintento, ofreceMarcarBorrada, enlaceVersionRoto, primeraHoraValida, valorFechaLocal, avisosIdioma, tipoInicial, contarHashtags, MAX_HASHTAGS, programadaPara } from "@/lib/publicar-ui";
import { indicesDeClips, numerosDeEdicion } from "@/lib/pantallas-b";
import { CalendarClock, ExternalLink, Eye, RotateCw, ScrollText, Send, Trash2 } from "lucide-react";
import { PosterReel } from "./PosterReel";
import { AvisoFallo, Vacio, falloAvisable, type Fallo } from "./Estados";
import { Esqueleto } from "./Logs";
import { useCarga } from "./useCarga";
import { useIdioma } from "./Idioma";
import { BotonReintentar, useFalloRed } from "./Conexion";

interface Cuenta { id: string; red?: string; usuario: string; estado: string; zernio_cuenta_id: string | null }
interface Reciente { id: string; estado: string; tipo: string; version_id: string | null; carrusel_id?: string | null; cuenta_social_id: string; publicada_en: string | null; retirada_en?: string | null; creado_en: string; error: string | null; error_en?: string | null; reintentable: boolean; url?: string | null; vistas?: number | null }
interface ClipOpcion { id: string; bruto_id: string; inicio_s: number; fin_s: number; puntuacion?: number | null }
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
  const [vista, setVista] = useState<VistaPrevia | null>(null);
  const [pedidoVista, setPedidoVista] = useState<string | null>(null);
  const [versionVista, setVersionVista] = useState("");
  const [pidiendo, setPidiendo] = useState(false);
  const [publicando, setPublicando] = useState(false);
  const [fallo, setFallo] = useState<string | null>(null);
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
  // a «Cancelar»; al cancelar o si falla, a «Marcar como borrada»; tras marcarla, a su estado nuevo. `movil` dice si la
  // acción vino de la lista o de la tabla (las dos están en el DOM y una oculta): el foco se queda en la que se ve.
  const focoBorrada = useRef<{ id: string; movil: boolean; a: "cancelar" | "marcar" | "estado" } | null>(null);
  /** Ref de un elemento de la fila: si es el destino pendiente, recibe el foco (una sola vez). */
  const enfocarSi = (id: string, movil: boolean, a: "cancelar" | "marcar" | "estado") => (el: HTMLElement | null) => {
    const f = focoBorrada.current;
    if (el && f && f.id === id && f.movil === movil && f.a === a) {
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
  function fallar(e: { codigo: string; mensaje: string }, otraVez: () => void) {
    const { texto, sinRed } = falloRed(e, mensaje(e));
    setFallo(texto);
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
  function preguntarBorrada(p: Reciente, movil: boolean, abrir: boolean) {
    if (abrir) setFalloBorrada(null);
    focoBorrada.current = { id: p.id, movil, a: abrir ? "cancelar" : "marcar" };
    setPreguntaBorrada(abrir ? p.id : null);
  }

  /**
   * R3-11, hallazgo 4: POST /api/publicaciones/:id/borrada tras confirmar; luego relee la lista sin pasar por el esqueleto
   * (así la fila sigue ahí y el foco va a su estado nuevo; si falla, vuelve al botón y el aviso se anuncia solo).
   */
  async function marcarBorrada(p: Reciente, movil: boolean) {
    setMarcandoBorrada(p.id);
    setFalloBorrada(null);
    const r = await llamar<{ publicacion: Reciente }>(`/api/publicaciones/${encodeURIComponent(p.id)}/borrada`, { metodo: "POST" });
    focoBorrada.current = { id: p.id, movil, a: r.error ? "marcar" : "estado" };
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

  // Publicaciones recientes: los mismos datos y acciones en la tabla (caja ≥ 48rem) y en la lista de móvil.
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
  /** Botones de una publicación reciente (reintentar; marcar como borrada y su confirmación). En móvil, 40 px de alto. */
  function accionesDe(p: Reciente, movil: boolean) {
    const alto = movil ? " !min-h-10" : "";
    const btn = `btn btn-borde btn-peq${alto}`;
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
          <button type="button" className={btn} aria-label={deFila(p, t("c.pub_marcar_borrada"))} disabled={ocupado || marcandoBorrada !== null} ref={enfocarSi(p.id, movil, "marcar")} onClick={() => preguntarBorrada(p, movil, true)}>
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
                preguntarBorrada(p, movil, false);
              }
            }}
            className={movil ? "flex w-full flex-col items-end gap-2 text-left" : "inline-flex max-w-[260px] flex-col items-end gap-1 text-left"}>
            <p className={`sub${movil ? " self-stretch" : ""}`}>{t("c.pub_marcar_borrada_pregunta")}</p>
            <span className={`inline-flex ${movil ? "gap-2" : "gap-1"}`}>
              <button type="button" className={btn} disabled={marcandoBorrada !== null} ref={enfocarSi(p.id, movil, "cancelar")} onClick={() => preguntarBorrada(p, movil, false)}>{t("c.pub_marcar_borrada_no")}</button>
              <button type="button" className={`btn btn-peligro btn-peq${alto}`} disabled={marcandoBorrada !== null} onClick={() => void marcarBorrada(p, movil)}>{t("c.pub_marcar_borrada_si")}</button>
            </span>
          </div>
        )}
      </>
    );
  }

  return (
    <section className="entra flex flex-col gap-4" aria-labelledby="titulo-pantalla">
      <div>
        {/* El título se ve en la cabecera azul: aquí solo para lectores de pantalla. */}
        <h1 id="titulo-pantalla" className="sr-only">{t("c.titulo_publicar")}</h1>
        <p className="sub">{t("c.pub_sub")}</p>
      </div>

      {enlaceRoto && <p role="alert" className="aviso-caja [overflow-wrap:anywhere]">{t("pub3.enlace_roto")}</p>}

      <div className="vidrio tarjeta">
        {cuentas.carga.cargando ? (
          <Esqueleto filas={4} />
        ) : cuentas.carga.fallo ? (
          <AvisoFallo tipo={cuentas.carga.fallo} reintentar={cuentas.recargar} />
        ) : activas.length === 0 ? (
          <div className="vacio flex flex-col items-center gap-3">
            <p>{t("c.pub_sin_cuentas")}</p>
            <Link href="/cuentas" className="btn btn-borde">{t("c.pub_ir_cuentas")}</Link>
          </div>
        ) : (
          <form className="grid grid-cols-1 gap-4 md:grid-cols-2" onSubmit={(e) => { e.preventDefault(); if (listo) void pedirVista(); }} onChange={() => { setHueco(null); setSinSeguidores(false); if (reintento) { setReintento(null); setVista(null); setPedidoVista(null); } }}>
            <label className="flex min-w-0 flex-col gap-1.5">
              <span className={ET}>{t("c.pub_cuenta")}</span>
              <select value={cuenta} onChange={(e) => setCuentaId(e.target.value)} required>
                <option value="">{t("c.pub_cuenta_elegir")}</option>
                {activas.map((c) => <option key={c.id} value={c.id}>@{c.usuario}</option>)}
              </select>
            </label>
            {carruselId ? (
              <div className="flex min-w-0 flex-col gap-1.5 md:col-span-1">
                <span className={ET}>{t("c7.pub_carrusel")}</span>
                <p className="[overflow-wrap:anywhere]"><b>{tituloCarrusel || t("c7.pub_carrusel")}</b></p>
                {falloCarrusel && <AvisoFallo tipo="red" reintentar={() => setVueltaCarrusel((n) => n + 1)} />}
                <span className="sub">{t("c7.pub_carrusel_ayuda")}</span>
                <button type="button" className="btn btn-borde btn-peq self-start" onClick={() => { setCarruselId(""); setVista(null); setPedidoVista(null); }}>{t("c7.pub_quitar_carrusel")}</button>
              </div>
            ) : (<>
            <label className="flex min-w-0 flex-col gap-1.5">
              <span className={ET}>{t("c.pub_clip")}</span>
              <select value={clipId} onChange={(e) => { setBuscandoClip(false); setClipId(e.target.value); setVersionId(""); }} disabled={clips === "cargando" || clips === "fallo"}>
                <option value="">{clips === "cargando" ? t("app.cargando") : t("c.pub_clip_elegir")}</option>
                {Array.isArray(clips) && clips.map((c) => <option key={c.id} value={c.id}>{etiquetaClip(c, indicesClips.get(c.id) ?? 0, t("b.ver.editado"), edicionesClips.get(c.id))}</option>)}
              </select>
              {clips === "fallo" && <span role="alert" className="sub">{t("app.error_red")} <button type="button" className="underline" onClick={recargarClips}>{t("app.reintentar")}</button></span>}
              {Array.isArray(clips) && clips.length === 0 && <span className="sub">{t("c.pub_sin_clips")}</span>}
            </label>
            <label className="flex min-w-0 flex-col gap-1.5">
              <span className={ET}>{t("c.pub_version")}</span>
              <select value={versionId} onChange={(e) => { setEnlaceRoto(false); setVersionId(e.target.value); }} required aria-describedby="ayuda-version" disabled={versiones === "cargando"}>
                <option value="">{versiones === "cargando" ? t("app.cargando") : t("c.pub_version_elegir")}</option>
                {/* Una versión que llega por ?version= se mantiene aunque aún no se haya elegido su clip. */}
                {versionId && !(Array.isArray(versiones) && versiones.some((v) => v.id === versionId)) && <option value={versionId}>{etiquetaVersionReserva(buscandoClip, (k) => t(k as "p.pub_version_enlace"))}</option>}
                {Array.isArray(versiones) && versiones.map((v, i) => <option key={v.id} value={v.id} disabled={!v.limpio}>{`${etiquetaVersion(v.formato, i, (k) => t(k as "b.ver.formato_base"))}${v.limpio ? "" : ` (${t("c.pub_version_sucia")})`}`}</option>)}
              </select>
              <span id="ayuda-version" className="sub">{versiones === "fallo" ? t("app.error_red") : Array.isArray(versiones) && versiones.length === 0 ? t("c.pub_sin_versiones") : t("c.pub_version_ayuda")}</span>
            </label>
            </>)}
            <label className="flex min-w-0 flex-col gap-1.5 md:col-span-2">
              <span className={ET}>{t("c.pub_texto")}</span>
              <textarea rows={3} maxLength={2200} value={texto} onChange={(e) => setTexto(e.target.value)} aria-describedby="ayuda-texto contador-texto" />
              <span className="flex flex-wrap gap-2">
                <span id="ayuda-texto" className="sub min-w-0 flex-1">{t(carruselId ? "c7.pub_texto_ayuda" : "c.pub_texto_ayuda")}</span>
                <span id="contador-texto" className="sub tabular-nums">{texto.length}/2200</span>
              </span>
              {hashtags > MAX_HASHTAGS && <span role="status" className="aviso-caja">{t("c.pub_hashtags_muchos", { n: hashtags })}</span>}
            </label>
            {falloJugo && !carruselId && <div className="md:col-span-2"><AvisoFallo tipo={falloJugo} reintentar={() => setVueltaJugo((n) => n + 1)} /></div>}
            {hayJugo && !carruselId && (
              <label className="fila md:col-span-2">
                <input type="checkbox" checked={usarJugo} onChange={(e) => ((jugoAMano.current = versionId), setUsarJugo(e.target.checked))} />
                <span>{t("jugo.usar_en_publicar")}</span>
              </label>
            )}
            <div className="flex min-w-0 flex-col gap-1.5 md:col-span-2">
              <span id="etiqueta-tipo" className={ET}>{t("c.pub_tipo")}</span>
              {/* Control segmentado: dos botones con aria-pressed (Tab y Enter/Espacio). Un carrusel va siempre como post normal. */}
              <div className="pestanas self-start" role="group" aria-labelledby="etiqueta-tipo" aria-describedby="ayuda-tipo">
                {(["trial", "normal"] as const).map((v) => (
                  <button key={v} type="button" aria-pressed={pedido.tipo === v} className={pedido.tipo === v ? "on" : undefined} disabled={!!carruselId && v === "trial"} onClick={() => setTipo(v)}>
                    {t(v === "trial" ? "c.pub_tipo_trial_corto" : "c.pub_tipo_post_normal")}
                  </button>
                ))}
              </div>
              <span id="ayuda-tipo" className="sub">{t(carruselId ? "c7.pub_tipo_solo_normal" : "c.pub_tipo_ayuda")}</span>
            </div>
            {conFecha && (
              <label className="flex min-w-0 flex-col gap-1.5 md:col-span-2">
                <span className={ET}>{t("c.pub_programar")}</span>
                <input type="datetime-local" value={programada} onChange={(e) => setProgramada(e.target.value)} aria-describedby="ayuda-prog" required autoFocus className="self-start" />
                <span id="ayuda-prog" className="sub">{t("c.pub_programar_ayuda")}</span>
              </label>
            )}
            {/* Los dos piden la vista previa: nada se publica sin «Confirmar y publicar» (regla 1). */}
            <div className="fila flex-wrap md:col-span-2">
              <span className="sp" />
              {pidiendo && <span className="sub" role="status">{t("c.pub_pidiendo")}</span>}
              <button type="button" className="btn btn-borde" disabled={!listo || (conFecha && !programada)} aria-expanded={conFecha} onClick={() => (conFecha ? void pedirVista() : setConFecha(true))}><CalendarClock />{t("c.pub_programar_boton")}</button>
              <button type="button" className="btn btn-primario" disabled={!listo} onClick={() => { setConFecha(false); setProgramada(""); void pedirVista(""); }}><Send />{t("c.pub_publicar_ahora")}</button>
            </div>
          </form>
        )}
      </div>

      {fallo && (
        <div role="alert" className="aviso-caja flex flex-wrap items-center gap-3">
          <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{fallo}</span>
          {repetir && <BotonReintentar alPulsar={repetir} desactivado={ocupado} />}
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
        <h2 className="mb-2 text-base font-bold">{t("c.pub_recientes")}</h2>
        {recientes.carga.cargando ? (
          <Esqueleto filas={3} />
        ) : recientes.carga.fallo ? (
          <AvisoFallo tipo={recientes.carga.fallo} reintentar={recientes.recargar} />
        ) : recientes.carga.datos.publicaciones.length === 0 ? (
          <Vacio texto={t("c.pub_recientes_vacio")} boton={t("vacio.ir_versiones")} href="/versiones" />
        ) : (
          // Desde una caja de 48rem (@3xl), la tabla; por debajo, una lista con todo visible (spec 2026-12-14-publicar-recientes-movil).
          // Se mide la caja y no la ventana: con la barra lateral, a 1024 px la tarjeta es más estrecha que a 768 px.
          <div className="@container">
            {falloBorrada && <p role="alert" className="sub mb-2">{falloBorrada}</p>}
            {/* Red de seguridad: si una cuenta o un texto muy largos no caben, la tabla se desliza dentro de su caja. */}
            <div className="relative overflow-x-auto">
              <table className="hidden @3xl:table">
                <thead>
                  <tr>
                    <th scope="col">{t("f5.pub_col_cuenta")}</th>
                    <th scope="col">{t("c.pub_tipo")}</th>
                    <th scope="col">{t("f5.pub_col_fecha")}</th>
                    <th scope="col">{t("f5.pub_col_estado")}</th>
                    <th scope="col"><span className="sr-only">{t("f5.pub_col_accion")}</span></th>
                  </tr>
                </thead>
                <tbody>
                  {recientes.carga.datos.publicaciones.slice(0, verRecientes).map((p) => (
                    <tr key={p.id}>
                      <td className="min-w-[180px]">
                        <span className="inline-flex items-center gap-2">
                          <PosterReel versionId={p.version_id} className="h-12 w-[27px] rounded-md" />
                          <span className="red ig flex-none" aria-hidden="true">IG</span>
                          <b className="[overflow-wrap:anywhere]">{nombres.get(p.cuenta_social_id) ?? "—"}</b>
                        </span>
                        <div className="mt-1">{extrasDe(p)}</div>
                        {p.error && <p className="sub mt-1 [overflow-wrap:anywhere]">{enIdioma(p.error, p.error_en, idioma)}</p>}
                        {p.reintentable && p.estado === "pendiente" && <p className="sub mt-1">{t("c.pub_dudosa")}</p>}
                      </td>
                      <td><span className="chip gris">{tipoDe(p)}</span></td>
                      <td className="sub whitespace-nowrap"><time dateTime={cuandoDe(p)}>{fecha(cuandoDe(p), idioma)}</time></td>
                      <td><span className={`chip ${estadoVisible(p).chip}`} tabIndex={-1} ref={p.retirada_en ? enfocarSi(p.id, false, "estado") : undefined}>{estadoDe(p)}</span></td>
                      <td className="!text-right">{accionesDe(p, false)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <ul className="@3xl:hidden">
              {recientes.carga.datos.publicaciones.slice(0, verRecientes).map((p) => (
                <li key={p.id} className="flex flex-col gap-2 border-b border-[var(--borde)] py-3 last:border-b-0">
                  <div className="flex items-center gap-2">
                    <PosterReel versionId={p.version_id} className="h-12 w-[27px] rounded-md" />
                    <span className="red ig flex-none" aria-hidden="true">IG</span>
                    <b className="min-w-0 flex-1 [overflow-wrap:anywhere]">{nombres.get(p.cuenta_social_id) ?? "—"}</b>
                    <span className={`chip flex-none ${estadoVisible(p).chip}`} tabIndex={-1} ref={p.retirada_en ? enfocarSi(p.id, true, "estado") : undefined}>{estadoDe(p)}</span>
                  </div>
                  {/* Tipo y fecha a la izquierda; la acción a la derecha en la misma línea si cabe, o debajo (flex-wrap + ml-auto). */}
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="chip gris">{tipoDe(p)}</span>
                    <time className="sub tabular-nums" dateTime={cuandoDe(p)}>{fecha(cuandoDe(p), idioma)}</time>
                    {(ofreceReintento(p) || ofreceMarcarBorrada(p)) && <div className={`flex flex-wrap justify-end gap-2 ${preguntaBorrada === p.id ? "w-full" : "ml-auto"}`}>{accionesDe(p, true)}</div>}
                  </div>
                  {p.error && <p className="sub [overflow-wrap:anywhere]">{enIdioma(p.error, p.error_en, idioma)}</p>}
                  {p.reintentable && p.estado === "pendiente" && <p className="sub">{t("c.pub_dudosa")}</p>}
                  {extrasDe(p)}
                </li>
              ))}
            </ul>
            {recientes.carga.datos.publicaciones.length > verRecientes && (
              <div className="mt-2 flex justify-center">
                <button type="button" className="btn btn-borde btn-peq" onClick={() => setVerRecientes((n) => n + 20)}>{t("c.pub_ver_mas")}</button>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
