// Front fácil, Fase 1 (docs/superpowers/plans/2026-12-20-front-facil.md): barra lateral contraíble a solo iconos, recordada en
// este navegador. Como el tema (lib/tema.ts), la clase va en <html> y la pone un script del <head> antes de pintar: sin parpadeo.

export const CLAVE_LATERAL = "mclips_lateral";
/** Clase en <html> con la barra plegada (globals.css, bloque front-facil:L). Por debajo de 900 px no hace nada: allí va el cajón. */
export const CLASE_PLEGADO = "lateral-plegado";

/** ¿Plegada? Solo si se guardó «plegado»; sin nada, con otro valor o sin almacén, abierta. */
export function leerPlegado(almacen: Pick<Storage, "getItem"> | null | undefined): boolean {
  try {
    return almacen?.getItem(CLAVE_LATERAL) === "plegado";
  } catch {
    return false;
  }
}

export function guardarPlegado(almacen: Pick<Storage, "setItem">, plegado: boolean): void {
  try {
    almacen.setItem(CLAVE_LATERAL, plegado ? "plegado" : "abierto");
  } catch {
    // Sin almacén (modo privado estricto): vale para esta visita.
  }
}

export function aplicarPlegado(raiz: { classList: { toggle(clase: string, forzar: boolean): unknown } }, plegado: boolean): void {
  raiz.classList.toggle(CLASE_PLEGADO, plegado);
}

/** Va en el <head> (layout.tsx), junto a SCRIPT_TEMA. Hace lo mismo que leerPlegado + aplicarPlegado (pruebas/lib/lateral-contraer.test.ts). */
export const SCRIPT_LATERAL = `(function(){try{document.documentElement.classList.toggle(${JSON.stringify(CLASE_PLEGADO)},localStorage.getItem(${JSON.stringify(CLAVE_LATERAL)})==="plegado")}catch(e){}})()`;
