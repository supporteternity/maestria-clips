// F9 · tipos y constantes de Formación y onboarding sin nada de servidor: los usan las rutas y las pantallas (cliente).
import type { Rol } from "@/lib/central/tipos";

export const PASOS_ONBOARDING = ["ffmpeg", "claude", "codex", "zernio", "drive", "cuentas"] as const;
export type PasoOnboarding = (typeof PASOS_ONBOARDING)[number];
export type Plataforma = "mac" | "windows";

/**
 * U2 · pasos que la app comprueba sola, desde las filas de GET /api/conexiones/estado (lib/conexiones-estado.ts): solo
 * lecturas locales (--version de ffmpeg y Python, conexiones guardadas de Claude, Codex y Zernio, carpeta de Drive del
 * perfil). En verde → hecho. «cuentas» no se comprueba aquí: se marca a mano.
 */
const PASO_DE_FILA: Record<string, PasoOnboarding> = { sistema: "ffmpeg", claude: "claude", codex: "codex", zernio: "zernio", drive: "drive" };

export function pasosComprobados(filas: readonly { id: string; semaforo: string }[]): PasoOnboarding[] {
  const verdes = filas.filter((f) => f.semaforo === "ok" && PASO_DE_FILA[f.id]).map((f) => PASO_DE_FILA[f.id]);
  return PASOS_ONBOARDING.filter((p) => verdes.includes(p));
}

/** Los hechos más los comprobados, en el orden de los pasos. Nunca quita uno marcado a mano. */
export function unirComprobados(hechos: readonly PasoOnboarding[], comprobados: readonly PasoOnboarding[]): PasoOnboarding[] {
  return PASOS_ONBOARDING.filter((p) => hechos.includes(p) || comprobados.includes(p));
}

export interface Leccion {
  id: string;
  cliente_id: string | null;
  titulo: string;
  duracion: string;
  video_url: string | null;
  /** Enlace del reproductor de Bunny para el iframe (solo iframe.mediadelivery.net); null si no hay o no se puede embeber. */
  video_embebido: string | null;
  resumen: string;
  pasos: string[];
  mapa: string[];
  orden: number;
  vista: boolean;
}

export interface DatosFormacion {
  cliente: { id: string; nombre: string };
  rol: Rol | null;
  puede_crear: boolean;
  lecciones: Leccion[];
}

export interface ProgresoOnboarding {
  plataforma: Plataforma;
  hechos: PasoOnboarding[];
  pospuesto: boolean;
}
