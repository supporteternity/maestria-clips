// Motivos con los que Zernio (o Instagram, a través de Zernio) rechaza una publicación. Llegan en inglés y se guardan
// tal cual en Logs; al enseñarlos se traducen los que conocemos (ensayo real R3-11, hallazgo 4 del informe 32 §10).
// Lo que no está aquí se enseña como llega.

/** `definitivo`: reintentar el mismo pedido fallaría igual (p. ej. la cuenta no tiene los seguidores), así que no se ofrece. */
const CONOCIDOS: { patron: RegExp; es: string; en: string; definitivo: boolean }[] = [
  {
    // Texto real visto el 12-dic: «instagram: Trial Reels require an Instagram account with 200+ followers. Publish as a regular Reel instead.»
    patron: /Trial Reels require an Instagram account with 200\+ followers/i,
    es: "Instagram solo permite Trial Reels en cuentas con 200 seguidores o más. Publícalo como Reel normal.",
    en: "Instagram only allows Trial Reels on accounts with 200 or more followers. Publish it as a Regular Reel.",
    definitivo: true,
  },
];

/** La traducción de un motivo conocido de Zernio (aunque venga dentro de otro mensaje), o null. */
export function traducirErrorZernio(texto: string | null | undefined): { es: string; en: string; definitivo: boolean } | null {
  if (!texto) return null;
  const c = CONOCIDOS.find((x) => x.patron.test(texto));
  return c ? { es: c.es, en: c.en, definitivo: c.definitivo } : null;
}

// ── A2 · Errores de Zernio por código → mensaje y acción ──
// Idea de la clasificación de cogsend/cogsend@743dd91 (src/lib/server/zernio.ts, `zernioHttpError`, MIT, Copyright (c) 2026
// DeepakNess): versión propia, sin copiar código. Códigos de https://zernio.com/openapi.json (consultado el 21-dic-2026).
// Ninguna acción reintenta sola (FR-028b): solo le dicen a la persona qué hacer.

export type AccionZernio = "reconectar_cuenta" | "revisar_clave" | "esperar" | "cambiar_contenido" | "revisar_facturacion";

export interface ExplicacionZernio {
  codigo: string;
  es: string;
  en: string;
  accion: AccionZernio;
}

/** El código (minúsculas) que viene en el cuerpo de un error de Zernio, o "". */
const codigoDe = (cuerpo: unknown): string => {
  const c = (cuerpo as { code?: unknown } | null)?.code;
  return typeof c === "string" ? c.toLowerCase() : "";
};

/** Códigos con los que Zernio dice que la cuenta no puede publicar (403, 404 y 422 de POST /v1/posts): se arregla reconectándola. */
const CUENTA_SIN_PUBLICAR = new Set(["account_disconnected", "account_not_enabled_for_posting", "account_read_only", "account_not_found", "account_restricted"]);

const RECONECTAR = {
  es: "La cuenta se desconectó de Zernio o no puede publicar ahora (el permiso caducó o se revocó): reconéctala en Zernio y vuelve a intentarlo.",
  en: "The account was disconnected from Zernio or cannot publish right now (the permission expired or was revoked): reconnect it in Zernio and try again.",
};

/** Mensaje y acción de un error HTTP de Zernio; null si el código no lo conocemos (quien llama decide qué hacer). */
export function explicarErrorZernio(status: number, cuerpo: unknown): ExplicacionZernio | null {
  const code = codigoDe(cuerpo);
  if (CUENTA_SIN_PUBLICAR.has(code)) return { codigo: "cuenta_desconectada", ...RECONECTAR, accion: "reconectar_cuenta" };
  if (status === 401) return { codigo: "clave_invalida", es: "Zernio no acepta la clave guardada. Revísala en Ajustes → Conexiones.", en: "Zernio does not accept the saved key. Check it in Settings → Connections.", accion: "revisar_clave" };
  if (status === 403) return { codigo: "sin_permiso", es: "Zernio no deja publicar con esta clave (puede ser de solo lectura o no tener permiso de publicar). Revísala en Ajustes → Conexiones.", en: "Zernio does not allow publishing with this key (it may be read-only or lack the publishing permission). Check it in Settings → Connections.", accion: "revisar_clave" };
  if (status === 402) return { codigo: "sin_pago", es: "Zernio pide configurar o pagar la facturación de la cuenta antes de seguir.", en: "Zernio asks you to set up or pay the account's billing before continuing.", accion: "revisar_facturacion" };
  if (status === 409 && code === "idempotency_conflict") return { codigo: "en_proceso", es: "Zernio aún está procesando esta misma publicación. Espera un poco y mira Publicaciones recientes antes de volver a intentarlo.", en: "Zernio is still processing this same post. Wait a moment and check Recent posts before trying again.", accion: "esperar" };
  if (status === 409) return { codigo: "duplicado", es: "Zernio dice que ese mismo contenido ya se envió a esta cuenta en las últimas 24 h. Cambia el texto o el vídeo, o espera a que pasen las 24 h.", en: "Zernio says this same content was already sent to this account in the last 24 h. Change the text or the video, or wait until the 24 h have passed.", accion: "cambiar_contenido" };
  if (status === 429) return { codigo: "demasiadas_peticiones", es: "Zernio pide esperar (límite de peticiones o pausa de publicación de la cuenta). La publicación no se reintenta sola: vuelve a probar más tarde.", en: "Zernio asks you to wait (request limit or the account's publishing pause). The post is not retried automatically: try again later.", accion: "esperar" };
  return null;
}

/** La acción de un código ya traducido por explicarErrorZernio (lo que lleva ErrorIntegracion.codigo), o null. */
export function accionDeCodigoZernio(codigo: string): AccionZernio | null {
  const acciones: Record<string, AccionZernio> = { cuenta_desconectada: "reconectar_cuenta", clave_invalida: "revisar_clave", sin_permiso: "revisar_clave", sin_pago: "revisar_facturacion", en_proceso: "esperar", duplicado: "cambiar_contenido", demasiadas_peticiones: "esperar" };
  return acciones[codigo] ?? null;
}

/** Los problemas de una respuesta 200 de POST /v1/tools/validate/post ({ valid, errors: [{ platform, error }] }); [] si es válida. */
export function problemasDeValidacion(cuerpo: unknown): ExplicacionZernio[] {
  const c = cuerpo as { valid?: unknown; errors?: unknown } | null;
  if (c?.valid !== false) return [];
  const errores = Array.isArray(c.errors) ? (c.errors as { platform?: unknown; error?: unknown }[]) : [];
  const lista = errores.map((e) => {
    const texto = `${typeof e?.platform === "string" ? `${e.platform}: ` : ""}${typeof e?.error === "string" ? e.error : "sin motivo"}`;
    const conocido = traducirErrorZernio(texto);
    return { codigo: "validacion", es: conocido?.es ?? texto, en: conocido?.en ?? texto, accion: "cambiar_contenido" as const };
  });
  return lista.length ? lista : [{ codigo: "validacion", es: "Zernio dice que la publicación no es válida, sin decir por qué.", en: "Zernio says the post is not valid, without saying why.", accion: "cambiar_contenido" }];
}
