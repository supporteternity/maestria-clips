// Regla 50 (elegido por el dueño el 2026-12-11, «Dibujo del estilo»): lo que se ve de un estilo, sacado de su spec, para dibujar
// su ficha en Estilos. Así dos estilos parecidos se distinguen aunque no tengan vídeo de prueba (el de serie nunca lo tiene).
import fs from "node:fs";
import path from "node:path";

/** Tipos de escena que conoce el motor reelkit (kit/engine/layers.py, LAYERS). */
export const TIPOS_ESCENA = ["window", "invoice", "counter", "logos", "signup", "terminal", "checklist", "compare"] as const;
export type TipoEscena = (typeof TIPOS_ESCENA)[number];

export interface Apariencia {
  /** Color de la marca del estilo (#rrggbb) o null. */
  acento: string | null;
  /** Una entrada por escena: el tipo de su primera capa conocida (las escenas sin capa conocida no cuentan). */
  escenas: TipoEscena[];
  musica: boolean;
  subtitulos: { palabras: number | null; resaltadas: string[] };
  /** El cierre «Comenta: PALABRA…»; `palabra` null = se elige al editar (el relleno «PALABRA», regla 48). */
  cierre: { texto: string; palabra: string | null } | null;
}

const objeto = (v: unknown): Record<string, unknown> | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
const texto = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);

export function aparienciaDeSpec(spec: unknown): Apariencia {
  const s = objeto(spec) ?? {};
  const acento = objeto(s.brand)?.accent;
  const escenas: TipoEscena[] = [];
  for (const e of Array.isArray(s.scenes) ? s.scenes : []) {
    const capas = objeto(e)?.layers;
    const tipo = (Array.isArray(capas) ? capas : []).map((c) => objeto(c)?.type).find((t): t is TipoEscena => TIPOS_ESCENA.includes(t as TipoEscena));
    if (tipo) escenas.push(tipo);
  }
  const subs = objeto(s.captions);
  const palabras = subs?.max_words;
  const cta = objeto(s.cta);
  const palabra = texto(cta?.keyword);
  return {
    acento: typeof acento === "string" && /^#[0-9a-fA-F]{6}$/.test(acento) ? acento : null,
    escenas,
    musica: !!texto(objeto(s.music)?.src),
    subtitulos: {
      palabras: typeof palabras === "number" && Number.isInteger(palabras) && palabras > 0 ? palabras : null,
      resaltadas: (Array.isArray(subs?.highlight) ? subs.highlight : []).filter((w): w is string => typeof w === "string" && !!w.trim()).slice(0, 3),
    },
    cierre: cta && palabra && cta.activo !== false ? { texto: texto(cta.label) ?? "", palabra: palabra === "PALABRA" ? null : palabra } : null,
  };
}

/** La apariencia del spec.json de la carpeta de un estilo; la vacía si no hay spec o no se lee. */
export function aparienciaDeEstilo(carpetaEstilo: string | null): Apariencia {
  if (!carpetaEstilo) return aparienciaDeSpec(null);
  try {
    return aparienciaDeSpec(JSON.parse(fs.readFileSync(path.join(carpetaEstilo, "spec.json"), "utf8")));
  } catch {
    return aparienciaDeSpec(null);
  }
}
