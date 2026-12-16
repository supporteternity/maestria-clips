// E3 · «Conexiones de tu equipo» (V.ajustes de docs/maqueta-v2.html): el chip de cada fila sale del estado real de este
// equipo. Sin imports de servidor: lo usan la ruta GET /api/conexiones/estado y la tarjeta (que lo recalcula al probar).
// Nunca lleva una clave: de Zernio solo se sabe si hay una guardada (regla 4).
import type { ConexionPublica } from "@/contratos/tipos";

/** ok = verde, aviso = ámbar (falta algo o está sin comprobar), mal = rojo (falló), neutro = no aplica aquí. */
export type Semaforo = "ok" | "aviso" | "mal" | "neutro";
export type IdFilaConexion = "claude" | "codex" | "zernio" | "drive" | "sistema";
/** Drive es la carpeta de revisiones del perfil en el central; en modo local no hay central y no aplica.
 *  «no_aplica»: quien no envía a revisión (todo rol salvo el clipper, y el modo local) no ve la fila (dueño, 15-dic). */
export type EstadoDrive = "con_carpeta" | "sin_carpeta" | "sin_red" | "sin_central" | "no_aplica";

export interface RequisitoEstado {
  id: string;
  ok: boolean;
  detalle: string;
  detalle_en?: string;
  como_arreglar: string | null;
}

export interface DatosConexiones {
  conexiones: ConexionPublica[];
  /** ffmpeg, ffprobe, Python y Claude Code (GET /api/sistema/requisitos, solo lectura). Vacío si no se pudo mirar. */
  requisitos: RequisitoEstado[];
  drive: EstadoDrive;
}

export interface FilaEstadoConexion {
  id: IdFilaConexion;
  semaforo: Semaforo;
  motivo: string;
  /** Solo en «sistema»: qué programas faltan. */
  faltan?: string[];
}

/** Los programas de la fila «ffmpeg y Python». */
export const REQUISITOS_SISTEMA = ["ffmpeg", "ffprobe", "python"] as const;

function sesion(c: ConexionPublica | undefined, claudeInstalado = true): Omit<FilaEstadoConexion, "id"> {
  if (c?.estado === "probada") return { semaforo: "ok", motivo: "conectado" };
  if (c?.estado === "error") return { semaforo: "mal", motivo: "fallo" };
  if (!claudeInstalado) return { semaforo: "mal", motivo: "no_instalado" };
  return { semaforo: "aviso", motivo: "sin_comprobar" };
}

export function filasConexiones(d: DatosConexiones): FilaEstadoConexion[] {
  const de = (s: string) => d.conexiones.find((c) => c.servicio === s);
  const reqClaude = d.requisitos.find((r) => r.id === "claude");
  const zernio = de("zernio");
  const drive: Record<Exclude<EstadoDrive, "no_aplica">, Omit<FilaEstadoConexion, "id">> = {
    con_carpeta: { semaforo: "ok", motivo: "carpeta" },
    sin_carpeta: { semaforo: "aviso", motivo: "sin_carpeta" },
    sin_red: { semaforo: "aviso", motivo: "sin_red" },
    sin_central: { semaforo: "neutro", motivo: "solo_central" },
  };
  const sistema = d.requisitos.filter((r) => (REQUISITOS_SISTEMA as readonly string[]).includes(r.id));
  const faltan = sistema.filter((r) => !r.ok).map((r) => r.id);
  return [
    { id: "claude", ...sesion(de("claude"), reqClaude ? reqClaude.ok : true) },
    { id: "codex", ...sesion(de("codex")) },
    {
      id: "zernio",
      ...(zernio?.estado === "error"
        ? { semaforo: "mal" as const, motivo: "clave_mala" }
        : zernio?.configurada
          ? { semaforo: "ok" as const, motivo: "clave_guardada" }
          : { semaforo: "aviso" as const, motivo: "sin_clave" }),
    },
    ...(d.drive === "no_aplica" ? [] : [{ id: "drive" as const, ...drive[d.drive] }]),
    !sistema.length
      ? { id: "sistema", semaforo: "aviso", motivo: "sin_comprobar" }
      : faltan.length
        ? { id: "sistema", semaforo: "mal", motivo: "faltan", faltan }
        : { id: "sistema", semaforo: "ok", motivo: "instalados" },
  ];
}
