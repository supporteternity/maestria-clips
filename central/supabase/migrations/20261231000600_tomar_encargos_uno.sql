-- tomar_encargos da UNO cada vez (D3-3), también cuando Postgres vuelve a ejecutar la subconsulta.
-- Fuente de verdad: central/pruebas/revision-endurecida.test.ts («con dos pendientes, cada llamada toma uno»), que
-- fallaba a veces en la suite completa.
--
-- Con «update … where id in (select … limit 1 for update skip locked)», el planificador puede ejecutar la subconsulta
-- más de una vez durante el UPDATE: en la segunda pasada el primer encargo ya está bloqueado por este mismo UPDATE, el
-- SKIP LOCKED lo salta y entra el siguiente. Resultado: una llamada toma dos encargos. Un CTE «materialized» elige el
-- encargo una sola vez. El resto queda igual que en 20261230000200.
--
-- Para deshacerla: tomar_encargos como en 20261230000200.

create or replace function public.tomar_encargos() returns setof public.encargo
language sql security definer
set search_path = public
as $$
  with elegido as materialized (
    select x.id from public.encargo x
     where x.ejecuta = auth.uid() and x.estado = 'pendiente' and x.eliminado_en is null
       and (exists (select 1 from public.membresia m
                     where m.persona_id = x.ejecuta and m.cliente_id = x.cliente_id and m.eliminado_en is null)
            or exists (select 1 from public.persona p
                        where p.id = x.ejecuta and p.es_superadmin and p.eliminado_en is null))
     order by x.creado_en, x.id
     limit 1
     for update skip locked
  )
  update public.encargo e
     set estado = 'en_curso'
    from elegido
   where e.id = elegido.id
  returning e.*;
$$;
revoke execute on function public.tomar_encargos() from public, anon;
grant execute on function public.tomar_encargos() to authenticated;
