"use client";
// U6-2 (auditoría 17-dic): lo de KVisorImagen para todas las ventanas modales. Tab y Mayús+Tab dan la vuelta dentro,
// Escape cierra aunque el foco esté fuera (se escucha en document) y, al cerrar, el foco vuelve a donde estaba.
// El foco inicial lo sigue poniendo cada ventana (✕, el primer campo…).
import { useEffect, useRef } from "react";

const ENFOCABLES = 'a[href], summary, button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** `activa`: para ventanas que viven montadas y se abren y cierran (OnboardingV2); por defecto, abierta al montarse.
 *  `volverA`: a dónde va el foco al cerrar si «donde estaba» ya no existe (una caja que enfoca su título al montarse). */
export function useVentanaModal<T extends HTMLElement>(alCerrar?: () => void, activa = true, volverA?: () => HTMLElement | null | undefined) {
  const ref = useRef<T>(null);
  const cerrar = useRef(alCerrar);
  const volver = useRef(volverA);
  useEffect(() => {
    cerrar.current = alCerrar;
    volver.current = volverA;
  });
  useEffect(() => {
    if (!activa) return;
    const antes = document.activeElement as HTMLElement | null;
    const tecla = (e: KeyboardEvent) => {
      const caja = ref.current;
      if (!caja) return;
      if (e.key === "Escape" && cerrar.current) {
        e.preventDefault();
        cerrar.current();
        return;
      }
      if (e.key !== "Tab") return;
      const lista = [...caja.querySelectorAll<HTMLElement>(ENFOCABLES)];
      if (!lista.length) return;
      const primero = lista[0];
      const ultimo = lista[lista.length - 1];
      const activo = document.activeElement;
      const dentro = !!activo && caja.contains(activo);
      if (e.shiftKey && (!dentro || activo === primero)) {
        e.preventDefault();
        ultimo.focus();
      } else if (!e.shiftKey && (!dentro || activo === ultimo)) {
        e.preventDefault();
        primero.focus();
      }
    };
    document.addEventListener("keydown", tecla);
    return () => {
      document.removeEventListener("keydown", tecla);
      if (antes?.isConnected) antes.focus();
      else volver.current?.()?.focus();
    };
  }, [activa]);
  return ref;
}

/** Ref para el título de una caja de confirmar gasto (con tabIndex={-1}): le da el foco al aparecer, y el lector de
 *  pantalla dice el coste. Es una función fija (no un hook) para usarla en cajas que se pintan con condición; al ser
 *  siempre la misma, React no la vuelve a llamar en cada render (no roba el foco al marcar una casilla). */
export const enfocarAlMontar = (el: HTMLElement | null) => el?.focus();
