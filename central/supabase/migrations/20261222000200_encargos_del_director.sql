-- Decisión 3.3 del dueño (DECISIONES-dueño-2026-12-16, sí): el director ve TODOS los encargos de su cliente, no solo
-- los que pidió él (la lista de encargos de Revisión). Solo leer: cambiar el estado sigue siendo de quien lo ejecuta
-- (encargo_estado) y crear no cambia (encargo_crear). Los demás roles, como en 20261215000200_rls.sql.
-- Fuente de verdad: central/pruebas/encargos-director.test.ts y rls-roles.test.ts.

drop policy if exists encargo_leer on public.encargo;
create policy encargo_leer on public.encargo for select to authenticated
using (pedido_por = auth.uid() or ejecuta = auth.uid() or public.rol_en(cliente_id) in ('superadmin', 'admin', 'director'));
