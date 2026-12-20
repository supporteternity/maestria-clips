-- Auditoría 20-dic (agente central), hallazgo nuevo A1. NECESITA EL SÍ DEL DUEÑO PARA APLICARSE AL CENTRAL REAL.
-- Fuente de verdad: central/pruebas/cuenta-con-publicaciones.test.ts.
--
-- Borrar una fila de cuenta_social en el panel de Supabase (Table editor → Delete row) se llevaba en cascada todas sus
-- publicaciones y, con ellas, sus métricas: lo ya publicado y cobrado desaparece y el mes abierto se recalcula a 0. Es el
-- mismo caso que el hallazgo 11 (20261230000300, persona) pero por la cuenta. La app solo borra en suave (eliminado_en).
--
-- publicacion.cuenta_social_id pasa de «on delete cascade» a «no action» (no a restrict): no action se comprueba al final
-- de la sentencia, así que borrar un CLIENTE sigue arrastrando sus cuentas y publicaciones en la misma sentencia (decisión
-- del hallazgo 11, no cambia); borrar solo una cuenta con publicaciones falla entero y no borra nada.
--
-- Para deshacerla: la misma clave otra vez con «on delete cascade».

alter table public.publicacion
  drop constraint publicacion_cuenta_social_id_fkey,
  add constraint publicacion_cuenta_social_id_fkey foreign key (cuenta_social_id) references public.cuenta_social (id) on delete no action;
