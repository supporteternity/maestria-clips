// Lógica de la pantalla «Carruseles» (C5; diseño 2026-12-14 carruseles §5, api-local.md regla 56). Sin React ni Node,
// para probarla sola (pruebas/lib/carruseles-ui.test.ts).
import type { CarruselPublico, FaseCarrusel, FichaCarrusel, GastoCarrusel, MarcaCarrusel } from "@/contratos/tipos";
import { traducir, TEXTOS, type ClaveTexto, type IdiomaInterfaz } from "@/i18n/textos";
import { traducirError, type ErrorApi } from "./errores-ui";

/** Enlace de un post de Instagram (los carruseles van en /p/, con o sin el usuario delante). La de verdad la hace la API. */
export function pareceCarruselInstagram(texto: string): boolean {
  try {
    const u = new URL(texto.trim());
    const h = u.hostname.toLowerCase();
    return (u.protocol === "https:" || u.protocol === "http:") && (h === "instagram.com" || h.endsWith(".instagram.com")) && /^\/(?:[A-Za-z0-9._]+\/)?p\/[A-Za-z0-9_-]+\/?$/.test(u.pathname);
  } catch {
    return false;
  }
}

/** Bloques «SLIDE n» al principio de línea (como la orden `guion` del motor). Sin ninguno, la API da `guion_sin_slides`. */
/** Láminas de una ficha o un guion (Instagram; la API y el motor dan 400 con más). */
export const MAX_LAMINAS = 20;

export function bloquesGuion(guion: string): number {
  return guion.split(/\r?\n/).filter((l) => /^\s*slide\s+\d+\b/i.test(l)).length;
}

export const claveFase = (f: FaseCarrusel) => `car.fase.${f}` as ClaveTexto;

export function claseFase(f: FaseCarrusel): "ok" | "mal" | "aviso" | "gris" | "" {
  if (f === "cerrado") return "ok";
  if (f === "fallido") return "mal";
  if (f === "elegir") return "aviso";
  if (f === "generando" || f === "revision") return "";
  return "gris";
}

export const trabajoVivo = (c: Pick<CarruselPublico, "trabajo">) => c.trabajo?.estado === "en_cola" || c.trabajo?.estado === "en_curso";

export type EstadoPaso = "hecho" | "va" | "pendiente";

/** Los cinco pasos del flujo (la pieza `.pasos` de la maqueta): ficha → imágenes → revisar → descripción → cerrar. */
export function pasosCarrusel(c: Pick<CarruselPublico, "fase" | "descripcion">): { clave: ClaveTexto; estado: EstadoPaso }[] {
  const claves: ClaveTexto[] = ["car.paso.ficha", "car.paso.generar", "car.paso.revisar", "car.paso.descripcion", "car.paso.cerrar"];
  let actual: number;
  if (c.fase === "cerrado") actual = 5;
  else if (c.fase === "ficha" || c.fase === "fallido") actual = 0;
  else if (c.fase === "generando") actual = 1;
  else actual = c.descripcion ? 4 : 2;
  return claves.map((clave, i) => ({ clave, estado: i < actual ? "hecho" : i === actual ? "va" : "pendiente" }));
}

export interface Acciones {
  editar: boolean;
  generar: boolean;
  corregir: boolean;
  elegir: boolean;
  descripcion: boolean;
  cerrar: boolean;
  zip: boolean;
  publicar: boolean;
  /** Rehacer la ficha con el original ya bajado (POST …/ficha-ia): 1 llamada a Claude y ningún crédito. */
  rehacerFicha: boolean;
}

/** Qué se puede hacer en cada fase. Con un trabajo en cola o en curso, nada que lance otro (la API daría `carrusel_ocupado`). */
export function accionesFase(c: Pick<CarruselPublico, "fase" | "imagenes" | "trabajo" | "origen" | "originales" | "ficha">): Acciones {
  const libre = !trabajoVivo(c);
  const f = c.fase;
  const conImagenes = c.imagenes.length > 0;
  const conFicha = c.ficha.slides.length > 0;
  return {
    editar: libre && (f === "ficha" || f === "fallido" || f === "revision" || f === "elegir"),
    generar: libre && conFicha && (f === "ficha" || f === "fallido" || f === "revision"),
    corregir: libre && f === "revision" && conImagenes,
    elegir: libre && f === "elegir",
    descripcion: libre && ((f === "revision" && conImagenes) || f === "cerrado"),
    cerrar: libre && f === "revision" && conImagenes,
    zip: f === "cerrado",
    publicar: f === "cerrado",
    rehacerFicha: libre && c.origen === "instagram" && c.originales.length > 0 && (f === "fallido" || (f === "ficha" && !conFicha)),
  };
}

// --- Ficha por casillas (las del motor de Carrusel Creator Pro) ---

/** Casillas de la cabecera que son del kit y no se tocan a mano (se guardan igual). */
const CABECERA_INTERNA = ["carrusel", "slides", "viral"];

/** cta y fondo siempre (forma pública del contrato), luego las demás que traiga la ficha. */
export function camposCabecera(cabecera: Record<string, string>): string[] {
  const resto = Object.keys(cabecera).filter((k) => k !== "cta" && k !== "fondo" && !CABECERA_INTERNA.includes(k));
  return ["cta", "fondo", ...resto];
}

export const CASILLAS_SLIDE: { k: string; etiqueta: ClaveTexto; ayuda?: ClaveTexto; larga?: boolean }[] = [
  { k: "titular", etiqueta: "car.cas.titular", ayuda: "car.cas.titular_ayuda" },
  { k: "azul", etiqueta: "car.cas.azul", ayuda: "car.cas.azul_ayuda" },
  { k: "arriba", etiqueta: "car.cas.arriba" },
  { k: "debajo", etiqueta: "car.cas.debajo", ayuda: "car.cas.debajo_ayuda", larga: true },
  { k: "cta_grande", etiqueta: "car.cas.cta_grande" },
  { k: "idea", etiqueta: "car.cas.idea", ayuda: "car.cas.idea_ayuda", larga: true },
  { k: "texto_escena", etiqueta: "car.cas.texto_escena", ayuda: "car.cas.texto_escena_ayuda", larga: true },
  { k: "personaje", etiqueta: "car.cas.personaje", ayuda: "car.cas.personaje_ayuda" },
  { k: "manos", etiqueta: "car.cas.manos", ayuda: "car.cas.manos_ayuda" },
  { k: "expresion", etiqueta: "car.cas.expresion" },
  { k: "texto", etiqueta: "car.cas.texto", ayuda: "car.cas.texto_ayuda", larga: true },
];
const CONOCIDAS = CASILLAS_SLIDE.map((c) => c.k);

/** Las casillas conocidas en su orden y luego las que el slide traiga de más (no se pierde nada al guardar). */
export function camposSlide(slide: Record<string, string>): string[] {
  return [...CONOCIDAS, ...Object.keys(slide).filter((k) => !CONOCIDAS.includes(k))];
}

const PRINCIPALES = ["titular", "azul", "debajo", "personaje"];

/** Para no llenar la pantalla: las cuatro principales siempre, más las que tengan algo; las demás, plegadas. */
export function casillasVisibles(slide: Record<string, string>): { principales: string[]; mas: string[] } {
  const todas = camposSlide(slide);
  const ver = (k: string) => PRINCIPALES.includes(k) || !!slide[k]?.trim();
  return { principales: todas.filter(ver), mas: todas.filter((k) => !ver(k)) };
}

/** Etiqueta de una casilla de la cabecera o de un slide; una desconocida, con su propio nombre. */
export function etiquetaCasilla(k: string, idioma: IdiomaInterfaz): string {
  const c = CASILLAS_SLIDE.find((x) => x.k === k)?.etiqueta ?? (`car.cab.${k}` as ClaveTexto);
  return c in TEXTOS[idioma] ? traducir(idioma, c) : k;
}

export const cambiarCabecera = (f: FichaCarrusel, k: string, v: string): FichaCarrusel => ({ ...f, cabecera: { ...f.cabecera, [k]: v } });

export const cambiarSlide = (f: FichaCarrusel, i: number, k: string, v: string): FichaCarrusel => ({
  ...f,
  slides: f.slides.map((s, j) => (j === i ? { ...s, [k]: v } : s)),
});

const conCuenta = (f: FichaCarrusel, slides: Record<string, string>[]): FichaCarrusel => ({
  cabecera: "slides" in f.cabecera ? { ...f.cabecera, slides: String(slides.length) } : f.cabecera,
  slides,
});

export const anadirSlide = (f: FichaCarrusel): FichaCarrusel => conCuenta(f, [...f.slides, { titular: "" }]);

export const quitarSlide = (f: FichaCarrusel, i: number): FichaCarrusel => (f.slides.length <= 1 ? f : conCuenta(f, f.slides.filter((_, j) => j !== i)));

// --- Elegir (fase `elegir`: Codex rehízo imágenes y hay más que slides) ---

/** Pulsar una imagen la pone la siguiente (hasta `max`); pulsar una elegida la quita. */
export function alternarEleccion(orden: number[], k: number, max: number): number[] {
  if (orden.includes(k)) return orden.filter((x) => x !== k);
  return orden.length < max ? [...orden, k] : orden;
}

// --- Imágenes ---

export const urlConVersion = (url: string, version: number) => `${url}${url.includes("?") ? "&" : "?"}v=${version}`;

/** Miniatura de la lista: el slide 1 generado; si no hay, el primer original de Instagram. */
export function miniatura(c: Pick<CarruselPublico, "imagenes" | "originales">): string | null {
  const s1 = c.imagenes.find((i) => i.n === 1);
  if (s1) return urlConVersion(s1.url, s1.version);
  return c.originales[0]?.url ?? null;
}

// --- Gasto de la vista previa (regla 56) ---

export type LineaGasto = { clave: ClaveTexto; n: number; tope?: number; quedan?: number };

export function lineasGasto(g: GastoCarrusel): LineaGasto[] {
  const l: LineaGasto[] = [];
  if (g.creditos_scrapecreators > 0) l.push({ clave: "car.gasto.scrapecreators", n: g.creditos_scrapecreators });
  if (g.imagenes_codex > 0) l.push({ clave: "car.gasto.codex", n: g.imagenes_codex });
  if (g.llamadas_claude > 0) l.push({ clave: "car.gasto.claude", n: g.llamadas_claude });
  if (g.cupo) l.push({ clave: "car.gasto.cupo", n: g.cupo.gastadas_24h, tope: g.cupo.tope, quedan: Math.max(0, g.cupo.tope - g.cupo.gastadas_24h) });
  return l;
}

// --- Errores (de la API y del trabajo) en el idioma de la interfaz ---

const CODIGOS_CARRUSEL = [
  "codex_limite",
  "codex_sin_imagenes",
  "codex_sin_cupo",
  "marca_incompleta",
  "no_es_carrusel",
  "codex_ocupado",
  "orden_dudoso",
  "claude_sin_sesion",
  "ficha_con_fallos",
  "fallo_carrusel",
  "carrusel_ocupado",
  "carrusel_cerrado",
  "no_cerrado",
  "guion_sin_slides",
  "limite_fotos",
  "sin_confirmacion",
];

/** Texto del error: los códigos del carrusel con el nuestro; los demás, como el resto de la app (regla 41). */
export function mensajeErrorCarrusel(e: ErrorApi | { codigo: string; mensaje: string } | null | undefined, idioma: IdiomaInterfaz): string {
  if (!e) return traducir(idioma, "trabajo.fallido");
  if (e.codigo === "error_red") return traducir(idioma, "app.error_red");
  if (CODIGOS_CARRUSEL.includes(e.codigo)) return traducir(idioma, `car.err.${e.codigo}` as ClaveTexto);
  return traducirError(e, idioma).mensaje || traducir(idioma, "trabajo.fallido");
}

// --- Kit de marca del carrusel (GET/PUT /api/carruseles/marca, regla 56) ---

export const handleValido = (h: string) => /^@[A-Za-z0-9._]{1,30}$/.test(h.trim());

export const MAX_BYTES_FOTO = 15 * 1024 * 1024;

/** Máximo 2 fotos del personaje y 3 referencias de estilo (más: 409 `limite_fotos`). */
export const caben = (tipo: "foto" | "estilo", tiene: number) => tiene < (tipo === "foto" ? 2 : 3);

type CamposMarca = Pick<MarcaCarrusel, "handle" | "azul" | "angulo" | "ropa" | "tope_imagenes_dia">;

/** Cuerpo del PUT: solo lo que cambió (texto recortado, color en mayúsculas). */
export function cuerpoMarca(antes: CamposMarca, ahora: CamposMarca): Partial<CamposMarca> {
  const c: Partial<CamposMarca> = {};
  for (const k of ["handle", "angulo", "ropa"] as const) if (ahora[k].trim() !== antes[k]) c[k] = ahora[k].trim();
  if (ahora.azul.toUpperCase() !== antes.azul.toUpperCase()) c.azul = ahora.azul.toUpperCase();
  if (ahora.tope_imagenes_dia !== antes.tope_imagenes_dia) c.tope_imagenes_dia = ahora.tope_imagenes_dia;
  return c;
}

/** El error del resultado de un trabajo fallido (GET /api/trabajos/:id): `{ error: { codigo, mensaje } }` o `{ error, codigo }`. */
export function errorDeFin(resultado: unknown): { codigo: string; mensaje: string } | null {
  const r = resultado as { error?: unknown; codigo?: unknown } | null;
  const e = r?.error;
  if (e && typeof e === "object") {
    const x = e as { codigo?: unknown; mensaje?: unknown };
    return { codigo: typeof x.codigo === "string" ? x.codigo : "", mensaje: typeof x.mensaje === "string" ? x.mensaje : "" };
  }
  if (typeof e === "string") return { codigo: typeof r?.codigo === "string" ? r.codigo : "", mensaje: e };
  return null;
}

/** `falta` de GET /api/carruseles/marca o del 409 `marca_incompleta`, legible. */
export function textoFalta(falta: string[], idioma: IdiomaInterfaz): string {
  const NOMBRES: Record<string, ClaveTexto> = {
    handle: "car.marca.falta_handle",
    angulo: "car.marca.falta_angulo",
    azul: "car.marca.falta_azul",
    ropa: "car.marca.falta_ropa",
    foto: "car.marca.falta_fotos",
    fotos: "car.marca.falta_fotos",
    estilo: "car.marca.falta_estilos",
    estilos: "car.marca.falta_estilos",
  };
  return falta.map((f) => (NOMBRES[f] ? traducir(idioma, NOMBRES[f]) : f)).join(", ");
}
