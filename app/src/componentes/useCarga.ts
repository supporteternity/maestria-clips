"use client";
// Carga un GET de la API local y da el estado listo para pintar: { cargando } | { fallo } | { datos }. `recargar` repite la lectura.
import { useCallback, useEffect, useRef, useState } from "react";
import { llamar, type Resultado } from "@/lib/llamar";
import type { Fallo } from "./Estados";

export type Carga<T, F extends string = Fallo> = { cargando: true } | { cargando: false; fallo: F; datos?: undefined } | { cargando: false; datos: T; fallo?: undefined };

/** Con `permiso`, el 403 es «sin_permiso» (Logs → Errores en modo central); sin él, como siempre: 403 → «red». */
export interface OpcionesCarga {
  permiso?: boolean;
}

function falloDe(estado: number, o: OpcionesCarga): string {
  if (estado === 401) return "sin_sesion";
  return o.permiso && estado === 403 ? "sin_permiso" : "red";
}

/**
 * Una lectura con turno: solo escribe si sigue siendo la última pedida (A3). Así una respuesta vieja que llega tarde
 * (dos «recargar» seguidos, o la ruta cambió) no pisa a la nueva, y tras desmontar no se escribe nada.
 */
export async function leerCarga<T, F extends string = Fallo>(
  ruta: string,
  turnos: { actual: number },
  poner: (c: Carga<T, F>) => void,
  leer: <U>(ruta: string) => Promise<Resultado<U>> = llamar,
  opciones: OpcionesCarga = {},
): Promise<void> {
  const mio = ++turnos.actual;
  poner({ cargando: true });
  const r = await leer<T>(ruta);
  if (mio !== turnos.actual) return;
  if (r.error) return poner({ cargando: false, fallo: falloDe(r.estado, opciones) as F });
  poner({ cargando: false, datos: r.datos });
}

// Fijas (no un objeto nuevo en cada render): van en las dependencias de useCallback.
const COMUN: OpcionesCarga = {};
const PERMISO: OpcionesCarga = { permiso: true };

export function useCarga<T>(ruta: string): { carga: Carga<T>; recargar: () => void; refrescar: () => void } {
  return useCargaCon<T, Fallo>(ruta, COMUN);
}

/** Como useCarga, pero un 403 da «sin_permiso» (para enseñar el aviso de permiso en vez del de red). */
export function useCargaConPermiso<T>(ruta: string): { carga: Carga<T, Fallo | "sin_permiso">; recargar: () => void; refrescar: () => void } {
  return useCargaCon<T, Fallo | "sin_permiso">(ruta, PERMISO);
}

function useCargaCon<T, F extends string>(ruta: string, opciones: OpcionesCarga): { carga: Carga<T, F>; recargar: () => void; refrescar: () => void } {
  const [carga, setCarga] = useState<Carga<T, F>>({ cargando: true });
  const turnos = useRef({ actual: 0 });
  const cargar = useCallback(() => leerCarga<T, F>(ruta, turnos.current, setCarga, llamar, opciones), [ruta, opciones]);
  useEffect(() => {
    const t = turnos.current;
    void cargar();
    // Al cambiar de ruta o desmontar, la lectura en curso deja de valer.
    return () => {
      t.actual++;
    };
  }, [cargar]);
  // Vuelve a leer sin pasar por «cargando» si ya hay datos: la lista no se desmonta y sus filas conservan su estado
  // (un error a la vista, un guion a medias). Si la lectura falla, se enseña el fallo como siempre.
  const refrescar = useCallback(
    () => leerCarga<T, F>(ruta, turnos.current, (c) => setCarga((previa) => (c.cargando && !previa.cargando && !previa.fallo ? previa : c)), llamar, opciones),
    [ruta, opciones],
  );
  return { carga, recargar: cargar, refrescar };
}
