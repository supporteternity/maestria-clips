-- T6 · 1 (auditoría 16-dic, hallazgo 1): las métricas solo las escribe el servicio.
-- Antes, metrica_crear y metrica_editar (20261215000200_rls.sql) dejaban al dueño de la publicación escribir sus
-- métricas: un clipper podía inflar su pago (calcular_pagos paga vistas ganadas). Ahora:
--   · service_role (la función metricas-hora) escribe como siempre (se salta la RLS);
--   · el superadmin, y solo para SUS publicaciones (persona_id = él), puede subirlas: es el paso de la v1 a la v2
--     (app/src/lib/central/migrar-v1.ts sube por la bandeja las métricas de la v1 con upsert por id, a su nombre);
--   · nadie más inserta ni cambia una métrica.
-- Fuente de verdad: central/pruebas/seguridad.test.ts (bloque 1).

drop policy if exists metrica_crear on public.metrica;
drop policy if exists metrica_editar on public.metrica;

create policy metrica_migrar_v1 on public.metrica for insert to authenticated
with check (
  public.es_superadmin()
  and exists (select 1 from public.publicacion p where p.id = metrica.publicacion_id and p.persona_id = auth.uid())
);
-- El upsert de la bandeja (reintentos) necesita también update, con la misma regla.
create policy metrica_migrar_v1_editar on public.metrica for update to authenticated
using (
  public.es_superadmin()
  and exists (select 1 from public.publicacion p where p.id = metrica.publicacion_id and p.persona_id = auth.uid())
)
with check (
  public.es_superadmin()
  and exists (select 1 from public.publicacion p where p.id = metrica.publicacion_id and p.persona_id = auth.uid())
);
