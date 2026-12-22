"use client";
// Marco de la app (F1, como docs/maqueta-v1.html): con sesión, barra lateral de vidrio + cabecera azul marino; por debajo de
// 900 px la barra va en un cajón que abre ☰. Sin sesión, solo una barra con el logo, el idioma y el tema.
import { Suspense, useEffect, useRef, useState, type CSSProperties } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { LogOut, Menu, PanelLeftClose, PanelLeftOpen, Settings, X } from "lucide-react";
import { llamar } from "@/lib/llamar";
import { ZONA_APP } from "@/lib/fechas";
import type { ClaveTexto, IdiomaInterfaz } from "@/i18n/textos";
import { SelectorIdioma, useIdioma } from "./Idioma";
import { BotonTema } from "./Tema";
import { Campana } from "./Campana";
import { GRUPOS_NAVEGACION, NAVEGACION, SUELTOS, claveTitulo, enlaceActivo, tituloDocumento, type EnlaceNav } from "./navegacion";
import { enlacesDe, menuDe, sinMontar, type ItemMenu } from "./navegacion-v2";
import { OnboardingV2 } from "./OnboardingV2";
import { Buscador } from "./Buscador";
import { SelectorCliente } from "./EqClientes";
import { ROLES, type Rol } from "@/lib/central/tipos";
import { puede } from "@/lib/permisos";
import { CLASE_PLEGADO, aplicarPlegado, guardarPlegado } from "@/lib/lateral";

/** Aviso de Mi marca a la cabecera para que vuelva a pedir el logo al subirlo o quitarlo (regla 23) y el nombre al guardarlo (FR-006). */
export const EVENTO_LOGO = "mclips:logo";
const LOGO_MAESTRIA = "/maestria-m.png";
/** Aviso del onboarding a la cabecera al entrar o recuperar el acceso: vuelve a leer la sesión y el nombre sin cambiar de pantalla. */
export const EVENTO_SESION = "mclips:sesion";
/** H21 (FR-038): aviso de Logs al marcar un error como arreglado, para que el contador de «Errores» baje sin cambiar de pantalla. */
export const EVENTO_ERRORES = "mclips:errores";
export function avisarSesion(): void {
  window.dispatchEvent(new Event(EVENTO_SESION));
}

/**
 * U1 (V2-FR-006): marca «has entrado sin red» (POST /api/sesion con `sin_red: true`). Va en sessionStorage, como el aviso
 * de la meta: dura lo que la sesión del navegador; entrar con red o «Salir» la quitan.
 */
export const CLAVE_ENTRADA_SIN_RED = "mclips.entrada_sin_red";
interface AlmacenSesion {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
  removeItem(k: string): void;
}
export function anotarEntradaSinRed(almacen: AlmacenSesion, sinRed: boolean): void {
  try {
    if (sinRed) almacen.setItem(CLAVE_ENTRADA_SIN_RED, "1");
    else almacen.removeItem(CLAVE_ENTRADA_SIN_RED);
  } catch {
    /* sin sessionStorage (modo privado estricto): no hay aviso */
  }
}
function leerEntradaSinRed(): boolean {
  try {
    return window.sessionStorage.getItem(CLAVE_ENTRADA_SIN_RED) === "1";
  } catch {
    return false;
  }
}

/** U1: aviso discreto bajo la cabecera tras entrar sin red. Se vuelve a leer cuando el formulario avisa de la sesión. */
function AvisoEntradaSinRed() {
  const { t } = useIdioma();
  const [sinRed, setSinRed] = useState(false);
  useEffect(() => {
    const leer = () => setSinRed(leerEntradaSinRed());
    leer();
    window.addEventListener(EVENTO_SESION, leer);
    return () => window.removeEventListener(EVENTO_SESION, leer);
  }, []);
  if (!sinRed) return null;
  return (
    <p role="status" data-entrada-sin-red className="aviso-caja info">
      {t("v2.e1.entrada_sin_red")}
    </p>
  );
}

/**
 * URL del logo propio, o null si la marca no tiene (o no se sabe): se pregunta antes a GET /api/marca/publica (regla 39, sin sesión)
 * para no pedir /api/marca/logo a ciegas, que sin logo da 404 y deja dos errores en la consola en cada pantalla (A3).
 */
export async function urlLogoCabecera(): Promise<string | null> {
  const r = await llamar<{ tiene_logo?: unknown }>("/api/marca/publica");
  return !r.error && r.datos.tiene_logo === true ? `/api/marca/logo?v=${Date.now()}` : null;
}

/**
 * Logo de la marca (reglas 23 y 39): pide /api/marca/logo (también sin sesión) y, si responde con error (sin logo), deja el de Maestria.
 * Se precarga aparte para no pintar nunca una imagen rota; se vuelve a pedir al cambiar de pantalla o al avisar Mi marca.
 */
function LogoMarca({ ruta }: { ruta: string }) {
  const [src, setSrc] = useState(LOGO_MAESTRIA);
  const [aviso, setAviso] = useState(0);
  useEffect(() => {
    const f = () => setAviso((n) => n + 1);
    window.addEventListener(EVENTO_LOGO, f);
    return () => window.removeEventListener(EVENTO_LOGO, f);
  }, []);
  useEffect(() => {
    let vivo = true;
    void urlLogoCabecera().then((url) => {
      if (!vivo) return;
      if (!url) return setSrc(LOGO_MAESTRIA);
      const img = new window.Image();
      img.onload = () => vivo && setSrc(url);
      img.onerror = () => vivo && setSrc(LOGO_MAESTRIA);
      img.src = url;
    });
    return () => {
      vivo = false;
    };
  }, [ruta, aviso]);
  // El de Maestria (F0): la M blanca sobre el cuadro azul de la maqueta (clase logo-maestria en globals.css).
  if (src === LOGO_MAESTRIA) return <LogoMaestria className="h-10 w-10" />;
  return <LogoPropio src={src} className="h-10 w-10" onError={() => setSrc(LOGO_MAESTRIA)} />;
}

/** Logo por defecto de Maestria (F0): la M blanca sobre el cuadro azul degradado de docs/maqueta-v1.html (clase logo-maestria). */
export function LogoMaestria({ className = "", etiqueta }: { className?: string; etiqueta?: string }) {
  return (
    <span className={`logo-maestria ${className}`}>
      <img src={LOGO_MAESTRIA} alt={etiqueta ?? ""} width={255} height={185} />
    </span>
  );
}

/**
 * Tono del recuadro del logo propio (diseño 2026-12-18-logo-sin-placa-blanca): «fondo» si el logo trae su propio fondo (el recuadro
 * toma el color de su borde y el logo lo llena), «claro» si es claro sobre transparente (recuadro marino) y «oscuro» en el resto
 * (recuadro teñido de su color). Nunca una placa blanca.
 */
export type TonoLogo = "fondo" | "oscuro" | "claro";

/** Canal sRGB (0-255) a lineal, como la luminancia relativa de WCAG. */
const lineal = (c: number) => (c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4);
const luminancia = ([r, g, b]: number[]) => 0.2126 * lineal(r) + 0.7152 * lineal(g) + 0.0722 * lineal(b);
const contraste = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
const hexDe = (r: number, g: number, b: number) => "#" + [r, g, b].map((x) => Math.round(x).toString(16).padStart(2, "0")).join("").toUpperCase();

/**
 * Tono y color de un logo a partir de sus píxeles RGBA de `lado`×`lado`: cuentan solo los visibles (alfa ≥ 50 %); si casi no hay
 * transparencia (≥ 90 %), «fondo» con el color medio del borde visible; si no, el tono cuyo recuadro contrasta más con la
 * luminancia media («oscuro»: tinte de su color; «claro»: marino), con el color medio de lo visible. Sin nada visible: «oscuro» sin color (el recuadro usa el primario).
 */
export function tonoDeLogo(pixeles: Uint8ClampedArray, lado = 24): { tono: TonoLogo; color: string | null } {
  const total = Math.floor(pixeles.length / 4);
  let visibles = 0, lum = 0, r = 0, g = 0, b = 0;
  for (let i = 0; i < total; i++) {
    const o = i * 4;
    if (pixeles[o + 3] < 128) continue;
    visibles++;
    r += pixeles[o]; g += pixeles[o + 1]; b += pixeles[o + 2];
    lum += luminancia([pixeles[o], pixeles[o + 1], pixeles[o + 2]]);
  }
  if (visibles === 0) return { tono: "oscuro", color: null };
  if (visibles >= total * 0.9 && total === lado * lado) {
    let n = 0, br = 0, bg = 0, bb = 0;
    for (let i = 0; i < total; i++) {
      const x = i % lado, y = Math.floor(i / lado);
      // Las esquinas transparentes (canvas: 0,0,0,0) no cuentan: oscurecerían el color.
      if ((x !== 0 && y !== 0 && x !== lado - 1 && y !== lado - 1) || pixeles[i * 4 + 3] < 128) continue;
      n++; br += pixeles[i * 4]; bg += pixeles[i * 4 + 1]; bb += pixeles[i * 4 + 2];
    }
    return { tono: "fondo", color: n ? hexDe(br / n, bg / n, bb / n) : hexDe(r / visibles, g / visibles, b / visibles) };
  }
  const medio = [r / visibles, g / visibles, b / visibles];
  // El recuadro con más contraste en su peor extremo (globals.css): el tinte al 38 % con blanco («oscuro») o #1c2e6a («claro»).
  const l = lum / visibles;
  const tinte = luminancia(medio.map((c) => c * 0.38 + 255 * 0.62));
  const tono = contraste(l, tinte) >= contraste(l, luminancia([0x1c, 0x2e, 0x6a])) ? "oscuro" : "claro";
  return { tono, color: hexDe(medio[0], medio[1], medio[2]) };
}

type MedidaLogo = ReturnType<typeof tonoDeLogo>;
const SIN_MEDIDA: MedidaLogo = { tono: "oscuro", color: null };

/** Mide el logo ya cargado en un canvas de 24×24 (mismo origen: no queda contaminado); si algo falla, tono oscuro sin color. */
function medirLogo(img: HTMLImageElement): MedidaLogo {
  try {
    const lienzo = document.createElement("canvas");
    lienzo.width = lienzo.height = 24;
    const ctx = lienzo.getContext("2d", { willReadFrequently: true });
    if (!ctx || !img.naturalWidth) return SIN_MEDIDA;
    ctx.drawImage(img, 0, 0, 24, 24);
    return tonoDeLogo(ctx.getImageData(0, 0, 24, 24).data);
  } catch {
    return SIN_MEDIDA;
  }
}

/**
 * Logo propio de la marca: llena su recuadro redondeado (.logo-propio en globals.css), como el de Maestria, sin placa blanca, sin
 * deformarlo, recortarlo ni recolorearlo. Lo usan la barra lateral, Mi marca, la entrada y la bienvenida.
 */
export function LogoPropio({ src, className = "", alt = "", onError }: { src: string; className?: string; alt?: string; onError?: () => void }) {
  const [medida, setMedida] = useState<{ src: string } & MedidaLogo>();
  const ref = useRef<HTMLImageElement>(null);
  // Si la imagen ya venía cargada (caché) antes de enganchar onLoad, se mide igual.
  useEffect(() => {
    const img = ref.current;
    if (img?.complete && img.naturalWidth) setMedida({ src, ...medirLogo(img) });
  }, [src]);
  const { tono, color } = medida?.src === src ? medida : SIN_MEDIDA;
  return (
    <span className={`logo-propio ${className}`.trim()} data-tono={tono} style={color ? ({ "--logo-color": color } as CSSProperties) : undefined}>
      {/* lazy, como hacía next/image: sin él React 19 añade un <link rel="preload"> al pintarlo en el servidor. */}
      <img ref={ref} src={src} alt={alt} loading="lazy" onLoad={(e) => setMedida({ src, ...medirLogo(e.currentTarget) })} onError={onError} />
    </span>
  );
}

/** Lo que el marco necesita saber: si hay sesión (barra lateral y «Salir»), el nombre de la marca (FR-006), el email y los errores. */
export interface EstadoCabecera {
  sesion: boolean;
  /** `marca.nombre` de GET /api/marca (o de GET /api/marca/publica sin sesión, regla 39); null sin cuenta o si falla: se enseña «Maestria Clips». */
  nombre: string | null;
  /** `persona.email` de GET /api/sesion (tarjeta de abajo de la barra lateral); null sin sesión. */
  email: string | null;
  /** Errores sin arreglar (GET /api/errores?estado=pendientes), para el contador de «Errores» (P4); 0 si falla. */
  errores: number;
  /** Modo central (v2): el rol en el cliente elegido (GET /api/sesion); con él la barra pinta menuDe(rol). Sin él, la de la v1. */
  rol?: Rol;
  /** Modo central (GET /api/sesion `modo`), con o sin rol todavía: en modo local, las pantallas solo del central no se montan (L17). */
  central?: boolean;
  /** D1: nombre de la persona del central (`nombre` de GET /api/sesion), para «Buenas tardes, <nombre>» en Inicio. Sin él, solo el saludo. */
  quien?: string;
}

export async function cargarEstadoCabecera(): Promise<EstadoCabecera> {
  const s = await llamar<{ hay_cuenta: boolean; sesion_abierta: boolean; persona?: { email?: unknown } | null; modo?: unknown; rol?: unknown; nombre?: unknown }>(
    "/api/sesion",
  );
  if (s.error || (!s.datos.sesion_abierta && !s.datos.hay_cuenta)) return { sesion: false, nombre: null, email: null, errores: 0 };
  // Sin sesión, el nombre sale de GET /api/marca/publica (regla 39), que no pide sesión.
  const sesion = s.datos.sesion_abierta;
  const central = s.datos.modo === "central";
  const rol = sesion && central && ROLES.includes(s.datos.rol as Rol) ? (s.datos.rol as Rol) : undefined;
  // En modo central, /api/errores solo responde a quien tiene `ver_logs`: sin él daría 403 en cada carga.
  const pideErrores = sesion && (!central || puede(rol ?? null, "ver_logs"));
  const [m, e] = await Promise.all([
    llamar<{ nombre?: string | null }>(sesion ? "/api/marca" : "/api/marca/publica"),
    pideErrores ? llamar<{ errores?: unknown }>("/api/errores?estado=pendientes") : null,
  ]);
  const nombre = !m.error && typeof m.datos.nombre === "string" && m.datos.nombre.trim() ? m.datos.nombre.trim() : null;
  const email = sesion && typeof s.datos.persona?.email === "string" ? s.datos.persona.email : null;
  const errores = e && !e.error && Array.isArray(e.datos.errores) ? e.datos.errores.length : 0;
  const quien = sesion && s.datos.modo === "central" && typeof s.datos.nombre === "string" && s.datos.nombre.trim() ? s.datos.nombre.trim() : undefined;
  return { sesion, nombre, email, errores, ...(central ? { central } : {}), ...(rol ? { rol } : {}), ...(quien ? { quien } : {}) };
}

/** Repaso visual A5: el enlace activo del menú lateral se ve entero (el menú se desplaza lo justo; la página no se mueve). */
export function verEnlaceActivo(nav: HTMLElement | null): void {
  const a = nav?.querySelector<HTMLElement>("a.on");
  if (!nav || !a) return;
  const n = nav.getBoundingClientRect();
  const r = a.getBoundingClientRect();
  if (r.bottom > n.bottom) nav.scrollTop += r.bottom - n.bottom;
  else if (r.top < n.top) nav.scrollTop -= n.top - r.top;
}

/**
 * Dónde se queda el menú lateral al cambiar de pantalla. C3: el menú del rol (v2, modo central) se queda arriba como en
 * docs/maqueta-v2.html, para que «Inicio» se vea siempre (aunque el activo, p. ej. «Ajustes», quede por debajo); como el <nav>
 * no se vuelve a montar entre pantallas, hay que devolverlo arriba. El de la v1 (modo local) enseña el activo (A5).
 */
export function colocarMenu(nav: HTMLElement | null, menuDelRol: boolean): void {
  if (!nav) return;
  if (menuDelRol) nav.scrollTop = 0;
  else verEnlaceActivo(nav);
}

/** Botón «Salir» (A4): DELETE /api/sesion y a /bienvenida. Solo se pinta con la sesión abierta. */
function BotonSalir() {
  const { t } = useIdioma();
  const [saliendo, setSaliendo] = useState(false);
  const [fallo, setFallo] = useState(false);

  return (
    <>
      <button
        type="button"
        className="ic"
        aria-label={t("app.salir")}
        title={t("app.salir")}
        disabled={saliendo}
        onClick={async () => {
          setSaliendo(true);
          setFallo(false);
          const r = await llamar("/api/sesion", { metodo: "DELETE" });
          if (r.error) {
            setSaliendo(false);
            return setFallo(true);
          }
          anotarEntradaSinRed(window.sessionStorage, false);
          // Recarga completa: ninguna pantalla se queda con datos de la sesión cerrada.
          window.location.assign("/bienvenida");
        }}
      >
        <LogOut />
      </button>
      {fallo && <span role="alert" className="chip mal basis-full !whitespace-normal">{t("g.salir_fallo")}</span>}
    </>
  );
}

/**
 * E1: tarjeta «yo» del pie de la barra lateral (docs/maqueta-v2.html): avatar con la inicial, el nombre de la persona y, debajo,
 * su rol; con Ajustes y Salir. En modo central sin nombre, el email con el rol; en modo local, el email, como antes.
 * El selector de idioma sigue debajo (no hay otro sitio con él cuando hay sesión).
 */
function TarjetaYo({ estado, nombreMarca }: { estado: EstadoCabecera; nombreMarca: string }) {
  const { t } = useIdioma();
  const quien = estado.quien ?? estado.email;
  return (
    <div className="yo">
      <div className="ava" aria-hidden="true">{(quien ?? nombreMarca).charAt(0).toUpperCase()}</div>
      <span className="txt min-w-0 flex-1 leading-tight">
        {quien && (
          <b className={`block ${estado.quien ? "truncate" : "break-all"}`} title={estado.email ?? quien}>
            {quien}
          </b>
        )}
        {estado.rol && <small className="block">{t(`v2.f2.rol.${estado.rol}`)}</small>}
      </span>
      <Link href="/ajustes" className="ic" aria-label={t("nav.ajustes")} title={t("nav.ajustes")}>
        <Settings />
      </Link>
      <BotonSalir />
      <span className="basis-full" aria-hidden="true" />
      <span className="idioma-yo">
        <SelectorIdioma compacto />
      </span>
    </div>
  );
}

/** Menú de la v2 por rol: enlaces sueltos arriba y, tras cada cabecera, su grupo (role="group", como el de la v1). */
function MenuPorRol({ menu, activo, errores }: { menu: ItemMenu[]; activo: string | null; errores: number }) {
  const { t } = useIdioma();
  const bloques: { grupo: ClaveTexto | null; enlaces: EnlaceNav[] }[] = [{ grupo: null, enlaces: [] }];
  for (const i of menu) {
    if ("grupo" in i) bloques.push({ grupo: i.grupo, enlaces: [] });
    else bloques[bloques.length - 1].enlaces.push(i);
  }
  return bloques.map((b, n) => {
    const enlaces = b.enlaces.map((e) => <EnlaceLateral key={e.href} e={e} activo={activo === e.href} errores={errores} />);
    if (!b.grupo) return enlaces;
    return (
      <div key={b.grupo} role="group" aria-labelledby={`grupo-v2-${n}`}>
        <p id={`grupo-v2-${n}`} className="grupo">{t(b.grupo)}</p>
        {enlaces}
      </div>
    );
  });
}

/**
 * Un enlace de la barra lateral, con su icono y, en «Errores», el contador (P4). Front fácil: con la barra plegada solo queda el
 * icono, el nombre sale al pasar el ratón o con el foco (data-tip) y el contador es un punto; aria-label lleva nombre y contador.
 */
function EnlaceLateral({ e, activo, errores }: { e: EnlaceNav; activo: boolean; errores: number }) {
  const { t } = useIdioma();
  const Icono = e.icono;
  const n = e.contador === "errores" ? errores : 0;
  const nombre = t(e.clave);
  return (
    <Link
      href={e.href}
      aria-current={activo ? "page" : undefined}
      className={activo ? "on" : undefined}
      aria-label={n > 0 ? `${nombre} · ${t("f1.errores_contador", { n })}` : nombre}
      data-tip={nombre}
    >
      <Icono />
      <span className="txt">{nombre}</span>
      {n > 0 && <span className="num" aria-hidden="true">{n}</span>}
    </Link>
  );
}

/**
 * Selector de cliente de la barra lateral (V2-FR-013). Solo en el navegador: sus datos llegan por fetch y usa el router de
 * Next, que no existe al pintar fuera de la app (pruebas con renderToStaticMarkup).
 */
function SelectorLateral({ rol }: { rol: Rol }) {
  const [enNavegador, setEnNavegador] = useState(false);
  useEffect(() => setEnNavegador(true), []);
  return enNavegador ? <SelectorCliente rol={rol} /> : null;
}

/** Fecha de la cabecera en la hora de Mazatlán: «miércoles, 10 de diciembre» / «Wednesday, December 10». */
export function fechaCabecera(fecha: Date, idioma: IdiomaInterfaz): string {
  return new Intl.DateTimeFormat(idioma === "en" ? "en-US" : "es-ES", { weekday: "long", day: "numeric", month: "long", timeZone: ZONA_APP }).format(fecha);
}

/** Saludo de Inicio según la hora de Mazatlán, con los cortes de la maqueta (13 h y 20 h). */
export function claveSaludo(fecha: Date): ClaveTexto {
  const h = Number(new Intl.DateTimeFormat("en-US", { hour: "numeric", hourCycle: "h23", timeZone: ZONA_APP }).format(fecha));
  return h < 13 ? "f6.saludo_manana" : h < 20 ? "f6.saludo_tarde" : "f6.saludo_noche";
}

/**
 * Marco ya con su estado. `estado` null = aún no se sabe si hay sesión: se pinta el hueco de la barra lateral (salvo en la
 * entrada) para que no salte. Los hijos van siempre en el mismo sitio del árbol, así la pantalla no se vuelve a montar al saberlo.
 */
export function CabeceraVista({
  ruta,
  pestana = null,
  estado,
  children,
}: {
  ruta: string;
  pestana?: string | null;
  estado: EstadoCabecera | null;
  children?: React.ReactNode;
}) {
  const { t, idioma } = useIdioma();
  const [abierto, setAbierto] = useState(false);
  // Front fácil: barra plegada (solo iconos). La clase de <html> ya la puso SCRIPT_LATERAL antes de pintar; aquí solo se lee.
  const [plegado, setPlegado] = useState(false);
  useEffect(() => setPlegado(document.documentElement.classList.contains(CLASE_PLEGADO)), []);
  function alternarPlegado() {
    const nuevo = !plegado;
    setPlegado(nuevo);
    aplicarPlegado(document.documentElement, nuevo);
    guardarPlegado(window.localStorage, nuevo);
  }
  // El bocadillo del nombre (::after, globals.css) se coloca respecto a .lateral para que el <nav> no lo recorte; su altura
  // se calcula aquí porque la posición estática no sigue al menú desplazado.
  function colocarTip(e: React.SyntheticEvent) {
    const a = (e.target as Element).closest("a");
    const l = lateral.current;
    if (!a || !l) return;
    const r = a.getBoundingClientRect();
    l.style.setProperty("--tip-y", `${r.top - l.getBoundingClientRect().top - l.clientTop + r.height / 2}px`);
  }
  const [fecha, setFecha] = useState("");
  const [saludo, setSaludo] = useState<ClaveTexto>("nav.bienvenida");
  const botonMenu = useRef<HTMLButtonElement>(null);
  const lateral = useRef<HTMLElement>(null);
  // Al cerrar el cajón con Escape, ✕ o el fondo, el foco vuelve a ☰ (después de quitar `inert`, si no, no se puede enfocar).
  const devolverFoco = useRef(false);
  const sesion = estado?.sesion ?? false;
  function cerrarCajon() {
    devolverFoco.current = true;
    setAbierto(false);
  }
  const conMarco = estado ? estado.sesion : ruta !== "/bienvenida";
  const nombre = estado?.nombre ?? t("app.nombre");
  // v2: con rol (modo central) el menú es el del rol; si no, el de la v1.
  const menuRol: ItemMenu[] | null = estado?.rol ? menuDe(estado.rol) : null;
  const enlaces = menuRol ? enlacesDe(menuRol) : NAVEGACION;
  const activo = enlaceActivo(ruta, pestana, enlaces);
  const menu = useRef<HTMLElement>(null);
  const hayMenu = !!(sesion && estado);
  const conMenuRol = !!menuRol;
  const bloqueo = sinMontar(estado, ruta);
  useEffect(() => colocarMenu(menu.current, conMenuRol), [ruta, activo, hayMenu, conMenuRol]);
  // Inicio: el saludo (F6, como la maqueta); la entrada: «Bienvenida»; el resto: el nombre de su entrada del menú.
  const titulo = t(ruta === "/" ? saludo : ruta === "/bienvenida" ? "f6.titulo_bienvenida" : (claveTitulo(ruta, pestana, enlaces) ?? "app.nombre"));
  // D1: en modo central, el saludo lleva el nombre de la persona, como la maqueta v2 (no antes de saber la hora).
  const conQuien = ruta === "/" && saludo !== "nav.bienvenida" && estado?.quien ? t("v2.d1.saludo_nombre", { saludo: titulo, nombre: estado.quien }) : titulo;

  // La fecha y el saludo solo en el navegador: en el servidor saldrían los del momento de compilar.
  useEffect(() => {
    const ahora = new Date();
    setFecha(fechaCabecera(ahora, idioma));
    setSaludo(claveSaludo(ahora));
  }, [idioma, ruta]);
  useEffect(() => setAbierto(false), [ruta, pestana]);
  useEffect(() => {
    if (!abierto) {
      if (devolverFoco.current) botonMenu.current?.focus();
      devolverFoco.current = false;
      return;
    }
    lateral.current?.querySelector<HTMLElement>("nav a")?.focus();
    const tecla = (e: KeyboardEvent) => e.key === "Escape" && cerrarCajon();
    // Si la ventana se ensancha con el cajón abierto, se cierra (si no, el contenido se quedaría inerte).
    const ancho = window.matchMedia("(min-width: 900px)");
    const alAnchar = () => ancho.matches && setAbierto(false);
    window.addEventListener("keydown", tecla);
    ancho.addEventListener("change", alAnchar);
    return () => {
      window.removeEventListener("keydown", tecla);
      ancho.removeEventListener("change", alAnchar);
    };
  }, [abierto]);


  return (
    <div className={conMarco ? "app" : "app app-sin-sesion"}>
      {/* Opción d: el título de la pestaña nombra la pantalla (VoiceOver lo anuncia al cambiar). React lo sube al <head>;
          por eso el layout no fija metadata.title (Next lo volvería a poner al hidratar). */}
      <title>{tituloDocumento(ruta, pestana, t, enlaces)}</title>
      {/* Opción d: con el menú lateral, el primer Tab salta directo a la pantalla (main#contenido). */}
      {conMarco && <a href="#contenido" className="saltar">{t("d.saltar")}</a>}
      {conMarco ? (
        <aside id="lateral" ref={lateral} className={`lateral vidrio${abierto ? " abierta" : ""}`}>
          <div className="marca">
            <Link href="/" className="flex min-w-0 flex-1 items-center gap-[11px]" aria-label={nombre}>
              <LogoMarca ruta={ruta} />
              <span className="txt min-w-0">
                <b className="block truncate">{nombre}</b>
                <small>{t("f1.subtitulo")}</small>
              </span>
            </Link>
            <button
              type="button"
              className="ic plegar"
              aria-expanded={!plegado}
              aria-controls="lateral"
              aria-label={t(plegado ? "lat.abrir" : "lat.contraer")}
              title={t(plegado ? "lat.abrir" : "lat.contraer")}
              onClick={alternarPlegado}
            >
              {plegado ? <PanelLeftOpen /> : <PanelLeftClose />}
            </button>
            <button type="button" className="ic cerrar-cajon" aria-label={t("f1.cerrar_menu")} onClick={cerrarCajon}>
              <X />
            </button>
          </div>
          {sesion && estado && (
            <>
              {/* v2 (pintar() de la maqueta): el selector de cliente encima del menú, solo en modo central. */}
              {estado.rol && (
                <div className="selector-lateral">
                  <SelectorLateral rol={estado.rol} />
                </div>
              )}
              <nav ref={menu} className="nav" aria-label={t("a3.nav_principal")} onMouseOver={colocarTip} onFocus={colocarTip}>
                {menuRol ? (
                  <MenuPorRol menu={menuRol} activo={activo} errores={estado.errores} />
                ) : (
                  SUELTOS.map((e) => <EnlaceLateral key={e.href} e={e} activo={activo === e.href} errores={estado.errores} />)
                )}
                {!menuRol && GRUPOS_NAVEGACION.map((g) => (
                  <div key={g.id} role="group" aria-labelledby={`grupo-${g.id}`}>
                    <p id={`grupo-${g.id}`} className="grupo">{t(g.clave)}</p>
                    {g.enlaces.map((e) => (
                      <EnlaceLateral key={e.href} e={e} activo={activo === e.href} errores={estado.errores} />
                    ))}
                  </div>
                ))}
              </nav>
              <TarjetaYo estado={estado} nombreMarca={nombre} />
              {/* F9: en modo central, el onboarding de la v2 se abre solo hasta acabarlo o pulsar «Luego» (A12). */}
              {menuRol && <OnboardingV2 automatico />}
            </>
          )}
        </aside>
      ) : null}
      {abierto ? <div className="fondo-cajon" aria-hidden="true" onClick={cerrarCajon} /> : null}
      <div className="principal" inert={abierto || undefined}>
        {conMarco ? (
          // D1: por debajo de 600 px los botones en una fila (☰ a la izquierda) y la fecha y el saludo debajo a todo el ancho;
          // en una sola fila el texto quedaba en ~100 px y la fecha y el saludo salían en 3 líneas cada uno.
          <header className="cabecera max-[599px]:flex-wrap">
            <button
              ref={botonMenu}
              type="button"
              className="redondo boton-menu max-[599px]:mr-auto"
              aria-label={t("f1.abrir_menu")}
              aria-expanded={abierto}
              aria-controls="lateral"
              onClick={() => setAbierto(true)}
            >
              <Menu />
            </button>
            <div className="min-w-0 flex-1 max-[599px]:order-last max-[599px]:basis-full">
              <p className="fecha truncate">{fecha}</p>
              {/* El título de la pantalla para lectores de pantalla es el <h1> de cada pantalla. */}
              <p className="titulo" aria-hidden="true">{conQuien}</p>
            </div>
            {/* E1: el buscador de la maqueta v2 (paleta de órdenes, ⌘K); luego el tema y, junto a él, la campana de avisos. */}
            {hayMenu && <Buscador rol={estado?.rol} enlaces={enlaces} />}
            <BotonTema />
            <Campana ruta={ruta} rol={estado?.rol} />
          </header>
        ) : (
          <header className="barra-entrada">
            <Link href="/bienvenida" className="flex min-w-0 items-center gap-3">
              <LogoMarca ruta={ruta} />
              <b className="min-w-0 break-words text-[15px]">{nombre}</b>
            </Link>
            <span className="sp" />
            <SelectorIdioma />
            <BotonTema className="btn btn-borde !px-2.5" />
          </header>
        )}
        {sesion && estado && <AvisoEntradaSinRed />}
        {/* §6.3 y L17: una pantalla de otro rol (o solo del central, en modo local) escrita a mano no se monta: su API daría
            403 o 404. Mientras no se sabe el rol, las de la tabla v2 esperan. */}
        {bloqueo ? (
          <main id="contenido" className="contenido" tabIndex={-1}>
            {bloqueo !== "esperar" && (
              <p role="alert" className="aviso-caja info">
                {t(bloqueo === "rol" ? "v2.sin_pantalla" : "v2.e3.solo_central")} <Link href="/">{t("v2.sin_pantalla_inicio")}</Link>
              </p>
            )}
          </main>
        ) : (
          children
        )}
      </div>
    </div>
  );
}

/** Lee ?pestana= aparte (pide Suspense) para que el marco y la pantalla no esperen por él. */
function LectorPestana({ alLeer }: { alLeer: (p: string | null) => void }) {
  const ruta = usePathname();
  const busqueda = useSearchParams();
  const p = busqueda?.get("pestana") ?? null;
  // Guiones vive en /guiones (marca su entrada por la ruta); /videos#guiones y ?guion= redirigen allí (destinoGuiones).
  useEffect(() => alLeer(p), [ruta, p, alLeer]);
  return null;
}

/** Se vuelve a leer al cambiar de pantalla, cuando Mi marca avisa (EVENTO_LOGO), al entrar en el onboarding (EVENTO_SESION) y al
 * marcar un error como arreglado (EVENTO_ERRORES). */
export function Cabecera({ children }: { children?: React.ReactNode }) {
  const ruta = usePathname();
  const [pestana, setPestana] = useState<string | null>(null);
  const [estado, setEstado] = useState<EstadoCabecera | null>(null);
  const [aviso, setAviso] = useState(0);
  useEffect(() => {
    const f = () => setAviso((n) => n + 1);
    window.addEventListener(EVENTO_LOGO, f);
    window.addEventListener(EVENTO_SESION, f);
    window.addEventListener(EVENTO_ERRORES, f);
    return () => {
      window.removeEventListener(EVENTO_LOGO, f);
      window.removeEventListener(EVENTO_SESION, f);
      window.removeEventListener(EVENTO_ERRORES, f);
    };
  }, []);
  useEffect(() => {
    let vivo = true;
    void cargarEstadoCabecera().then((e) => vivo && setEstado(e));
    return () => {
      vivo = false;
    };
  }, [ruta, pestana, aviso]);
  return (
    <>
      <Suspense fallback={null}>
        <LectorPestana alLeer={setPestana} />
      </Suspense>
      <CabeceraVista ruta={ruta} pestana={pestana} estado={estado}>
        {children}
      </CabeceraVista>
    </>
  );
}
