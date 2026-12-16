-- C8 (auditoría 16-dic tarde, §9): «Cuentas activas» real.
-- Diseño: docs/superpowers/specs/2026-12-16-cierre-mes-y-cuentas-activas-design.md.
-- Fuente de verdad: central/pruebas/metricas.test.ts.
--
-- cuenta_social gana el mismo estado que la app local (migraciones/0001_inicial.sql): activa, pausada o desconectada,
-- activa por defecto (las que ya hay quedan activas). La editan los mismos que ya editan la cuenta
-- (cuenta_social_editar). kpis().cuentas_activas cuenta solo las activas y no borradas. Lo demás de kpis, como en su última
-- definición (20261218001600_pegando_24h.sql: «pegando» en las 24 h que acaban en hasta).

alter table public.cuenta_social
  add column estado text not null default 'activa'
  constraint cuenta_social_estado_ok check (estado in ('activa', 'pausada', 'desconectada'));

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
      -- C8: solo las activas (no las pausadas ni las desconectadas).
      where c.eliminado_en is null and c.estado = 'activa'
        and (kpis.cliente is null or c.cliente_id = kpis.cliente))::int;
$$;
revoke execute on function public.kpis(text, timestamptz, timestamptz) from public, anon;
grant execute on function public.kpis(text, timestamptz, timestamptz) to authenticated, service_role;
