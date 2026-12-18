// Errores de la API en el idioma de la interfaz (regla 32, FR-009). La API responde en español y, a veces, también en inglés
// (`mensaje_en`, regla 41). Con la interfaz en inglés: `mensaje_en` si lo trae; si no, el texto de su `codigo`; si el código
// no está aquí, el mensaje del servidor. Es el único sitio que elige el mensaje del error según el idioma.
import { TEXTOS, traducir, type ClaveTexto, type IdiomaInterfaz } from "@/i18n/textos";
import { traducirErrorZernio } from "./errores-zernio";

export interface ErrorApi {
  codigo: string;
  mensaje: string;
  /** Regla 41: el mismo mensaje en inglés, si el servidor lo da. */
  mensaje_en?: string;
  /** Regla 41: en `datos_invalidos`, el campo que falla, si se sabe. */
  campo?: string;
}

const CLAVES: Record<string, ClaveTexto> = {
  datos_invalidos: "err6.datos_invalidos",
  no_encontrado: "err6.no_encontrado",
  sin_transcripcion: "err6.sin_transcripcion",
  claude_no_conectado: "err6.claude_no_conectado",
  respuesta_invalida: "err6.respuesta_invalida",
  sin_conexion: "err6.sin_conexion",
  sin_respuesta: "err6.sin_respuesta",
  token_invalido: "err6.token_invalido",
  token_caducado: "err6.token_caducado",
  nombre_repetido: "err6.nombre_repetido",
  muestra_larga: "err6.muestra_larga",
  sin_versiones: "err6.sin_versiones",
  estilo_incompleto: "err6.estilo_incompleto",
  estilo_no_validado: "err6.estilo_no_validado",
  archivo_falta: "err6.archivo_falta",
  archivo_grande: "err6.archivo_grande",
  sin_espacio: "err6.sin_espacio",
  cancelado: "err6.cancelado",
  no_en_curso: "err6.no_en_curso",
  // Entrar (POST /api/sesion) y recuperar el acceso (POST /api/sesion/recuperar) comparten el código «credenciales».
  credenciales: "err6.credenciales",
  sin_sesion: "err6.sin_sesion",
  error_interno: "err6.error_interno",
  // N9: créditos de ScrapeCreators y los códigos nuevos de la regla 34.
  sin_creditos: "n9.sin_creditos",
  clave_invalida: "n9.clave_invalida",
  codex_no_conectado: "n9.codex_no_conectado",
  // M1 · regla 40: límite de intentos al entrar y al recuperar (respaldo si no llega `mensaje_en`).
  demasiados_intentos: "m1.demasiados_intentos",
  // H9 · Publicar (y sin_clave, que comparten Zernio, ScrapeCreators y «Probar» conexión).
  cuenta_inactiva: "h9.cuenta_inactiva",
  cuenta_sin_zernio: "h9.cuenta_sin_zernio",
  version_sin_limpiar: "h9.version_sin_limpiar",
  no_reintentable: "h9.no_reintentable",
  en_envio: "h9.en_envio",
  sin_clave: "h9.sin_clave",
  no_se_pudo_comprobar: "h9.no_se_pudo_comprobar",
  publicacion_fallida: "h9.publicacion_fallida",
  publicacion_incierta: "h9.publicacion_incierta",
  ubicacion_fallida: "h9.ubicacion_fallida",
  // P13 · regla 41: códigos que la API da sin `mensaje_en`.
  demasiadas_peticiones: "err6.demasiadas_peticiones",
  estilo_completo: "err6.estilo_completo",
  estilo_del_central: "err6.estilo_del_central",
  no_disponible: "err6.no_disponible",
  sin_confirmacion: "err6.sin_confirmacion",
  sin_huella: "err6.sin_huella",
  sin_logo: "err6.sin_logo",
  solo_persona: "err6.solo_persona",
  ya_existe: "err6.ya_existe",
};

/** Datos del mensaje en español que el texto en inglés necesita: «@ana ya está añadida.» → { usuario: "@ana" }. */
function datosDelMensaje(error: ErrorApi): Record<string, string> {
  if (error.codigo !== "ya_existe") return {};
  const usuario = /@[\w.]+/.exec(error.mensaje)?.[0];
  return { usuario: usuario ?? traducir("en", "err6.ya_existe_cuenta") };
}

export const CODIGOS_TRADUCIDOS: readonly string[] = Object.keys(CLAVES);

/** Mensaje del error en el idioma de la interfaz. `ruta` distingue las credenciales de recuperar el acceso de las de entrar. */
export function traducirError(error: ErrorApi, idioma: IdiomaInterfaz, ruta = ""): ErrorApi {
  if (idioma !== "en") return error;
  if (typeof error.mensaje_en === "string" && error.mensaje_en.trim()) return { ...error, mensaje: error.mensaje_en };
  let clave = CLAVES[error.codigo];
  if (!clave) return error;
  if (error.codigo === "credenciales" && ruta.split("?")[0].startsWith("/api/sesion/recuperar")) clave = "err6.credenciales_recuperar";
  return { ...error, mensaje: traducir("en", clave, datosDelMensaje(error)) };
}

/** Regla 41: el texto en inglés (`detalle_en`, `error_en`…) si la interfaz va en inglés y lo hay; si no, el español. */
export function enIdioma(es: string, en: string | null | undefined, idioma: IdiomaInterfaz | string): string {
  return idioma === "en" && typeof en === "string" && en.trim() ? en : es;
}

/** Idioma guardado por el selector (localStorage «mclips_idioma»); en el servidor o sin preferencia, español. */
export function idiomaGuardado(): IdiomaInterfaz {
  try {
    return globalThis.localStorage?.getItem("mclips_idioma") === "en" ? "en" : "es";
  } catch {
    return "es";
  }
}

/** Texto de un error de Errores (hallazgo 7 del recorrido del 12-dic): en inglés, el de su código (`trab_err.<codigo>`) si
 *  lo hay; si no, el texto tal cual (regla 45, como errorDeResultado). */
export function textoErrorRegistrado(e: { texto: string; codigo: string | null }, idioma: IdiomaInterfaz): string {
  const zernio = traducirErrorZernio(e.texto); // R3-11: motivos de Zernio conocidos, en el idioma de la interfaz
  if (zernio) return zernio[idioma === "en" ? "en" : "es"];
  if (idioma === "en" && e.codigo) {
    const clave = `trab_err.${e.codigo}`;
    if (clave in TEXTOS.en) return traducir("en", clave as ClaveTexto);
  }
  return e.texto;
}
