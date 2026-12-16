-- T6 · 8 (auditoría 16-dic, sección 5, FR-041): «pegando» = publicaciones que ganan MÁS (>) de umbral_pegando vistas en
-- las 24 h que acaban en `hasta`, sea cual sea el periodo pedido (hoy, semana, mes o todo). Antes se medía en la
-- ventana del periodo y con >=. Lo demás de kpis no cambia (20261216006600_metricas.sql); sigue siendo security
-- invoker: la RLS del rol pone el alcance.
-- Fuente de verdad: central/pruebas/seguridad.test.ts (bloque 8) y metricas.test.ts.

create or replace function public.kpis(cliente text, desde timestamptz, hasta timestamptz)
returns table (subidos int, editados int, pegando int, vistas bigint, likes bigint, comentarios bigint,
               compartidos bigint, cuentas_activas int)
language sql stable security invoker
set search_path = public
as $$
  with g as (select * from public.ganado_en(kpis.cliente, kpis.desde, kpis.hasta)),
  g24 as (select * from public.ganado_en(kpis.cliente, kpis.hasta - interval '24 hours', kpis.hasta)),
  ev as (
    select e.tipo from public.evento_clip e
     where e.eliminado_en is null and (kpis.cliente is null or e.cliente_id = kpis.cliente)
       and e.ocurrido_en >= kpis.desde and e.ocurrido_en < kpis.hasta),
  umbral as (select coalesce((select a.umbral_pegando from public.ajuste_global a where a.id = 'global'), 10000) as u)
  select
    (select count(*) from ev where ev.tipo = 'subido')::int,
    (select count(*) from ev where ev.tipo = 'editado')::int,
    (select count(*) from g24, umbral where g24.vistas > umbral.u)::int,
    (select coalesce(sum(g.vistas), 0) from g)::bigint,
    (select coalesce(sum(g.likes), 0) from g)::bigint,
    (select coalesce(sum(g.comentarios), 0) from g)::bigint,
    (select coalesce(sum(g.compartidos), 0) from g)::bigint,
    (select count(*) from public.cuenta_social c
      where c.eliminado_en is null and (kpis.cliente is null or c.cliente_id = kpis.cliente))::int;
$$;
revoke execute on function public.kpis(text, timestamptz, timestamptz) from public, anon;
grant execute on function public.kpis(text, timestamptz, timestamptz) to authenticated, service_role;
