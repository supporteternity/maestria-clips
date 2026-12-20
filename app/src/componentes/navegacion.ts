// Enlaces de la barra lateral (F1, como docs/maqueta-v1.html). Cada ruta tiene su carpeta en src/app/<ruta>/page.tsx
// (lo comprueba pruebas/lib/navegacion.test.ts). Fuera de v1 no hay entrada aunque la maqueta la tenga (roles, clientes, pagos…).
import {
  BadgeCheck,
  ChartLine,
  Clapperboard,
  FileText,
  Film,
  FlaskConical,
  GalleryHorizontal,
  Citrus,
  KeyRound,
  LayoutDashboard,
  Link2,
  Palette,
  Radar,
  ScrollText,
  Send,
  Settings,
  TriangleAlert,
  Video,
  type LucideIcon,
} from "lucide-react";
import type { ClaveTexto } from "@/i18n/textos";

/** `contador`: la barra lateral enseña al lado un número (solo «Errores», P4). */
export type EnlaceNav = { href: string; clave: ClaveTexto; icono: LucideIcon; contador?: "errores" };
export type IdGrupoNav = "ideas" | "crear" | "publicar" | "sistema";

export const INICIO: EnlaceNav = { href: "/", clave: "nav.bienvenida", icono: LayoutDashboard };

/** Arriba, sin grupo: Inicio (Mi marca va al fondo, en Sistema: diseño 2026-12-19-mejoras-plataforma). */
export const SUELTOS: EnlaceNav[] = [INICIO];

export const GRUPOS_NAVEGACION: { id: IdGrupoNav; clave: ClaveTexto; enlaces: EnlaceNav[] }[] = [
  {
    id: "ideas",
    clave: "f1.grupo_ideas",
    enlaces: [
      { href: "/competencia", clave: "nav.competencia", icono: Radar },
      // Los guiones (biblioteca y teleprompter) viven hoy dentro de Vídeos: el enlace baja a su sección.
      { href: "/videos#guiones", clave: "f1.guiones", icono: FileText },
    ],
  },
  {
    id: "crear",
    clave: "nav.grupo_crear",
    enlaces: [
      { href: "/videos", clave: "f1.videos", icono: Video },
      { href: "/versiones", clave: "nav.versiones", icono: Clapperboard },
      { href: "/estilos", clave: "f1.estilos", icono: Palette },
      // C5 (decisión del dueño del 14-dic): los carruseles vuelven a la v1; icono de la maqueta v2.
      { href: "/carruseles", clave: "nav.carruseles", icono: GalleryHorizontal },
      // Tanda 3 §16: «Sacar todo el jugo», la lista de paquetes.
      { href: "/jugo", clave: "nav.jugo", icono: Citrus },
    ],
  },
  {
    id: "publicar",
    clave: "nav.grupo_publicar",
    enlaces: [
      // Diseño 2026-12-19: «Publicar» (publicar y programar), «Trial Reels» (los activos y pasarlos al feed) y «Reels» (análisis).
      { href: "/publicar", clave: "nav.publicar", icono: Send },
      { href: "/trials", clave: "f1.trial_reels", icono: FlaskConical },
      { href: "/cuentas", clave: "nav.cuentas", icono: Link2 },
      { href: "/metricas", clave: "nav.metricas", icono: ChartLine },
      // Diseño 2026-12-14-pantalla-reels: análisis de los reels publicados (inspirado en Arko).
      { href: "/reels", clave: "nav.reels", icono: Film },
    ],
  },
  {
    id: "sistema",
    clave: "f1.grupo_sistema",
    enlaces: [
      { href: "/sistema", clave: "f1.claude_mcp", icono: KeyRound },
      { href: "/logs", clave: "nav.logs", icono: ScrollText },
      { href: "/logs?pestana=errores", clave: "f1.errores", icono: TriangleAlert, contador: "errores" },
      { href: "/ajustes", clave: "nav.ajustes", icono: Settings },
      { href: "/marca", clave: "nav.marca", icono: BadgeCheck },
    ],
  },
];

/** Todas las entradas, en el orden en que se ven. */
export const NAVEGACION: EnlaceNav[] = [...SUELTOS, ...GRUPOS_NAVEGACION.flatMap((g) => g.enlaces)];

/** La ruta de la página de un enlace, sin `?pestana=` ni `#ancla`. */
export function rutaDe(href: string): string {
  return href.split(/[?#]/)[0];
}

/**
 * El enlace que se marca con aria-current: el de la ruta, salvo Logs con la pestaña Errores (P4), que marca «Errores».
 * Los enlaces con ancla (Guiones) nunca se marcan: son una sección de otra pantalla. `enlaces`: el menú en uso (v2: el del rol).
 */
export function enlaceActivo(ruta: string, pestana: string | null, enlaces: EnlaceNav[] = NAVEGACION): string | null {
  if (ruta === "/logs" && pestana === "errores") return "/logs?pestana=errores";
  // Un guion abierto (?guion=) o #guiones están en la sección Guiones de /videos: se marca «Guiones», no «Vídeos».
  if (ruta === "/videos" && pestana === "guiones" && enlaces.some((e) => e.href === "/videos#guiones")) return "/videos#guiones";
  const exacto = enlaces.find((e) => e.href === ruta)?.href;
  if (exacto) return exacto;
  // El detalle de una pantalla del menú (/carruseles/<id>) marca su entrada. Inicio («/») no cuenta.
  return enlaces.find((e) => e.href !== "/" && !/[?#]/.test(e.href) && ruta.startsWith(`${e.href}/`))?.href ?? null;
}

/**
 * La clave del nombre de la pantalla (título de la pestaña y de la cabecera). Primero el menú en uso; si la pantalla no está en
 * él (C3: /sistema con un admin, cuyo menú v2 no la trae), la lista completa de la v1, que nombra todas las rutas de la app.
 * Solo nombra: no marca ningún enlace del menú como activo.
 */
export function claveTitulo(ruta: string, pestana: string | null, enlaces: EnlaceNav[] = NAVEGACION): ClaveTexto | null {
  for (const lista of enlaces === NAVEGACION ? [enlaces] : [enlaces, NAVEGACION]) {
    const activo = enlaceActivo(ruta, pestana, lista);
    const clave = lista.find((e) => e.href === activo)?.clave;
    if (clave) return clave;
  }
  return null;
}

/**
 * Título de la pestaña del navegador (opción d): «<pantalla> · Maestria Clips», así VoiceOver dice en qué pantalla estás.
 * Inicio usa «Inicio» (no el saludo de la cabecera); una ruta sin entrada en el menú, solo «Maestria Clips».
 */
export function tituloDocumento(ruta: string, pestana: string | null, t: (clave: ClaveTexto) => string, enlaces: EnlaceNav[] = NAVEGACION): string {
  const app = t("app.nombre");
  const clave = ruta === "/bienvenida" ? "f6.titulo_bienvenida" : claveTitulo(ruta, pestana, enlaces);
  return clave ? `${t(clave)} · ${app}` : app;
}
