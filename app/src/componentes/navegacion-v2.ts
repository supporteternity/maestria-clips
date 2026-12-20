// Menú de la barra lateral en modo central (v2): copia de `MENU` de docs/maqueta-v2.html, por rol.
// En modo local (sin central) la barra sigue con NAVEGACION de la v1 (navegacion.ts).
import {
  Building2,
  ChartLine,
  CircleCheckBig,
  Clapperboard,
  FlaskConical,
  GalleryHorizontal,
  Citrus,
  GraduationCap,
  KeyRound,
  LayoutDashboard,
  Link2,
  Palette,
  Pin,
  Scissors,
  ScrollText,
  Settings,
  TriangleAlert,
  Users,
  Video,
  Wallet,
} from "lucide-react";
import type { ClaveTexto } from "@/i18n/textos";
import type { Rol } from "@/lib/central/tipos";
import type { EnlaceNav } from "./navegacion";

export type ItemMenu = EnlaceNav | { grupo: ClaveTexto };

type Pantalla =
  | "inicio" | "clientes" | "equipo" | "clippers" | "cuentas"
  | "editar" | "estilos" | "carruseles" | "jugo" | "fijados" | "brutos"
  | "revision" | "trials" | "publicado"
  | "pagos" | "formacion" | "logs" | "errores" | "claves" | "ajustes";
type Grupo = "|Crear" | "|Publicar" | "|Gestión" | "|Lo mío";

const PANTALLAS: Record<Pantalla, EnlaceNav> = {
  inicio: { href: "/", clave: "nav.bienvenida", icono: LayoutDashboard },
  clientes: { href: "/clientes", clave: "v2.nav.clientes", icono: Building2 },
  equipo: { href: "/equipo", clave: "v2.nav.equipo", icono: Users },
  clippers: { href: "/clippers", clave: "v2.nav.clippers", icono: Scissors },
  cuentas: { href: "/cuentas", clave: "nav.cuentas", icono: Link2 },
  editar: { href: "/versiones", clave: "v2.nav.editar", icono: Clapperboard },
  estilos: { href: "/estilos", clave: "f1.estilos", icono: Palette },
  carruseles: { href: "/carruseles", clave: "nav.carruseles", icono: GalleryHorizontal },
  jugo: { href: "/jugo", clave: "nav.jugo", icono: Citrus },
  fijados: { href: "/fijados", clave: "v2.nav.fijados", icono: Pin },
  brutos: { href: "/brutos", clave: "v2.nav.brutos", icono: Video },
  revision: { href: "/revision", clave: "v2.nav.revision", icono: CircleCheckBig },
  trials: { href: "/trials", clave: "v2.nav.trials", icono: FlaskConical },
  publicado: { href: "/publicado", clave: "v2.nav.publicado", icono: ChartLine },
  pagos: { href: "/pagos", clave: "v2.nav.pagos", icono: Wallet },
  formacion: { href: "/formacion", clave: "v2.nav.formacion", icono: GraduationCap },
  logs: { href: "/logs", clave: "nav.logs", icono: ScrollText },
  errores: { href: "/logs?pestana=errores", clave: "f1.errores", icono: TriangleAlert, contador: "errores" },
  claves: { href: "/sistema", clave: "f1.claude_mcp", icono: KeyRound },
  ajustes: { href: "/ajustes", clave: "nav.ajustes", icono: Settings },
};

const GRUPOS: Record<Grupo, ClaveTexto> = {
  "|Crear": "nav.grupo_crear",
  "|Publicar": "nav.grupo_publicar",
  "|Gestión": "v2.grupo_gestion",
  "|Lo mío": "v2.grupo_lo_mio",
};

const MENU: Record<Rol, (Pantalla | Grupo)[]> = {
  superadmin: ["inicio", "clientes", "equipo", "clippers", "cuentas", "|Crear", "editar", "estilos", "carruseles", "jugo", "fijados", "|Publicar", "revision", "trials", "|Gestión", "pagos", "formacion", "logs", "errores", "claves", "ajustes"],
  admin: ["inicio", "clientes", "equipo", "clippers", "cuentas", "|Crear", "editar", "estilos", "carruseles", "jugo", "fijados", "|Publicar", "revision", "trials", "|Gestión", "pagos", "formacion", "logs", "errores", "ajustes"],
  director: ["inicio", "equipo", "clippers", "cuentas", "|Crear", "editar", "estilos", "carruseles", "jugo", "fijados", "|Publicar", "revision", "trials", "|Gestión", "pagos", "ajustes"],
  admin_clippers: ["inicio", "equipo", "clippers", "cuentas", "|Gestión", "pagos", "formacion", "ajustes"],
  clipper: ["inicio", "|Crear", "editar", "carruseles", "jugo", "fijados", "|Lo mío", "revision", "cuentas", "pagos", "formacion", "ajustes"],
  usuario: ["inicio", "publicado", "brutos", "cuentas", "ajustes"],
};

/** Nombres propios por rol, como `nombre()` de la maqueta: el clipper ve «Hoy», «Mis cuentas», «Mis pagos»; el usuario, «Mi panel». */
const NOMBRE_PROPIO: Partial<Record<Rol, Partial<Record<Pantalla, ClaveTexto>>>> = {
  clipper: { inicio: "v2.nav.hoy", revision: "v2.f4a.mis_envios", cuentas: "v2.nav.mis_cuentas", pagos: "v2.nav.mis_pagos" },
  usuario: { inicio: "v2.nav.mi_panel" },
};

/** El menú de un rol: enlaces y cabeceras de grupo, en el orden de la maqueta. */
export function menuDe(rol: Rol): ItemMenu[] {
  return MENU[rol].map((k) => {
    if (k.startsWith("|")) return { grupo: GRUPOS[k as Grupo] };
    const p = k as Pantalla;
    const propio = NOMBRE_PROPIO[rol]?.[p];
    return propio ? { ...PANTALLAS[p], clave: propio } : PANTALLAS[p];
  });
}

/** Solo los enlaces de un menú (sin las cabeceras de grupo). */
export function enlacesDe(menu: ItemMenu[]): EnlaceNav[] {
  return menu.filter((i): i is EnlaceNav => !("grupo" in i));
}

/** ¿Está `ruta` (o su detalle) entre estos enlaces? Inicio («/») no cuenta; «?pestana=» y «#» se ignoran. */
function entre(ruta: string, enlaces: EnlaceNav[]): boolean {
  return enlaces.some(({ href }) => {
    const h = href.replace(/[?#].*$/, "");
    return h !== "/" && (ruta === h || ruta.startsWith(`${h}/`));
  });
}

/**
 * Auditoría 20-dic §6.3: ¿es `ruta` una pantalla del menú v2 que este rol no tiene? Su API daría 403 («fallo de red»).
 * Solo mira las pantallas de la tabla v2: las de la v1 (/publicar, /videos, /marca…) las enlazan otras pantallas.
 */
export function fueraDelRol(rol: Rol, ruta: string): boolean {
  return entre(ruta, Object.values(PANTALLAS)) && !entre(ruta, enlacesDe(menuDe(rol)));
}
