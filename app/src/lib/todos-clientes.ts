// Fase 9 del plan v2 (V2-FR-013): «Todos los clientes» del selector abre Inicio con la vista agregada de todos los
// clientes que ve la persona (GET /api/central/panel?cliente=todos, solo superadmin y admin) y la pestaña «Por cliente».

/** Adónde lleva «Todos los clientes» del selector. */
export const DESTINO_TODOS = "/?cliente=todos";

/** ¿Pide la dirección «Todos los clientes» (?cliente=todos)? */
export function conTodosEnUrl(busqueda: string = typeof window === "undefined" ? "" : window.location.search): boolean {
  return new URLSearchParams(busqueda).get("cliente") === "todos";
}
