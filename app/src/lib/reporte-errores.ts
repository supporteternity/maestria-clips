// Mejoras 19-dic (Logs → Errores): CSV para descargar y texto del reporte para el administrador. No se envía nada a
// ningún sitio: la persona descarga o copia. Todo pasa por sanearReporte (sin claves, tokens, rutas de usuario ni correos).
import type { Actividad, ErrorRegistrado } from "@/contratos/tipos";
import { limpiarSecretos } from "./registro";

const MAX_PENDIENTES = 50;
const MAX_LOGS = 20;

/** Lo de limpiarSecretos más las rutas con el nombre de la persona y los correos. */
export function sanearReporte(texto: string): string {
  return limpiarSecretos(texto)
    .replace(/\/(Users|home)\/[^/\s"'`]+/g, "/$1/[usuario]")
    .replace(/([A-Za-z]:\\Users\\)[^\\\s"'`]+/gi, "$1[usuario]")
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[correo]");
}

function celda(v: string | number): string {
  let s = String(v);
  // Una celda que empieza por = + - @ la abriría la hoja de cálculo como fórmula.
  if (/^[=+\-@]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** CSV con BOM (Excel lo abre en UTF-8): fecha, origen, mensaje, veces, estado. */
export function csvErrores(errores: ErrorRegistrado[]): string {
  const filas = errores.map((e) =>
    [e.ultimo_en, e.sitio, sanearReporte(e.texto), e.veces, e.arreglado_en ? "arreglado" : "pendiente"].map(celda).join(","),
  );
  return `\uFEFF${["fecha,origen,mensaje,veces,estado", ...filas].join("\r\n")}\r\n`;
}

export function textoReporte(d: { version: string; sistema: string; fecha: string; errores: ErrorRegistrado[]; actividad: Actividad[] }): string {
  const pendientes = d.errores.filter((e) => !e.arreglado_en).slice(0, MAX_PENDIENTES);
  const logs = d.actividad.slice(0, MAX_LOGS);
  const lineas = [
    "Reporte de Maestria Clips",
    `Versión: ${d.version}`,
    `Sistema: ${d.sistema}`,
    `Fecha: ${d.fecha}`,
    "",
    `Errores pendientes (${pendientes.length}):`,
    ...(pendientes.length ? pendientes.map((e) => `- ${e.ultimo_en} · ${e.sitio} · ${e.veces}× · ${e.texto}`) : ["- ninguno"]),
    "",
    `Últimos ${logs.length} registros:`,
    ...logs.map((a) => `- ${a.creado_en} · ${a.quien} · ${a.tipo}${a.donde ? ` · ${a.donde}` : ""}${a.resultado ? ` · ${a.resultado}` : ""}`),
  ];
  return sanearReporte(lineas.join("\n"));
}
