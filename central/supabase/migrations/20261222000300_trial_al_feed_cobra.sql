-- Decisión 3.9 del dueño (DECISIONES-dueño-2026-12-16, sí): un Trial Reel pasado al feed (pasar_al_feed, al_feed_en,
-- 20261218001100_pasar_al_feed.sql) cobra como feed desde que pasa al feed, aunque los Trial no cuenten para el pago.
-- Diseño: docs/superpowers/specs/2026-12-17-trial-al-feed-cobra-design.md. En corto, con trials_cuentan_pago = false:
-- · entra en el pago si al_feed_en no es null, y solo en los meses desde el de al_feed_en;
-- · cuenta lo ganado desde al_feed_en: la base es la mayor entre la de siempre (última lectura con mes_pago < M) y la
--   última lectura con leida_en <= al_feed_en (lo de antes eran vistas de Trial). Sin lecturas antes, cuenta todo;
-- · cuenta como publicación del mes en que pasa al feed (no del mes en que se publicó como Trial).
-- Con trials_cuentan_pago = true no cambia nada: el Trial ya cuenta entero.
-- Redefine calcular_pagos de 20261220000200_cierre_mes.sql; solo cambian los CTE «pubs» y «ganadas».
-- Fuente de verdad: central/pruebas/trial-al-feed-pago.test.ts y pagos.test.ts.

create or replace function public.calcular_pagos(mes date) returns void
language plpgsql volatile security definer
set search_path = public
as $$
#variable_conflict use_column
declare
  m date := public.primer_dia(mes);
  inicio timestamptz := (public.primer_dia(mes)::timestamp at time zone 'UTC');
  fin timestamptz := ((public.primer_dia(mes) + interval '1 month')::timestamp at time zone 'UTC');
  tarifa numeric;
  con_trials boolean;
  servicio boolean := public.llama_servicio();
  yo uuid := auth.uid();
begin
  if mes is null then
    raise exception 'Falta el mes' using errcode = '22023';
  end if;
  if not servicio and yo is null then
    raise exception 'Sin sesión' using errcode = '42501';
  end if;
  select t.tarifa_por_mil, t.trials_cuentan_pago into tarifa, con_trials from public.tarifa_del_mes(m) t;
  con_trials := coalesce(con_trials, false);

  with alcance as (
    select c.id as cliente_id, public.rol_en(c.id) as rol
      from public.cliente c
     where c.eliminado_en is null
       and (servicio or public.rol_en(c.id) in ('superadmin', 'admin', 'director', 'admin_clippers', 'clipper'))
       and not exists (select 1 from public.pago_mes x
                        where x.cliente_id = c.id and x.mes = m and x.estado <> 'abierto')
       -- Un mes cerrado no se toca, aunque el cliente no tuviera pagos al cerrarlo.
       and not exists (select 1 from public.mes_cerrado mc where mc.cliente_id = c.id and mc.mes = m)
  ),
  base as (
    select p.id, p.cliente_id, p.persona_id,
           -- 3.9: un Trial que no cuenta como Trial cuenta como feed desde al_feed_en.
           (p.tipo = 'trial' and not con_trials) as por_feed,
           p.al_feed_en, p.publicada_en
      from public.publicacion p
      join alcance a on a.cliente_id = p.cliente_id
     where p.eliminado_en is null
       -- Solo lo publicado: una programada (pendiente con su hora) o una fallida no se paga ni se cuenta.
       and p.estado = 'publicada'
       -- Solo feed, trial si el ajuste DEL MES lo dice, y trial pasado al feed. Fijados y carruseles, nunca.
       and (p.tipo = 'feed' or (p.tipo = 'trial' and (con_trials or p.al_feed_en is not null)))
       -- El clipper, lo suyo; el admin de clippers, lo de sus clippers.
       and (servicio or a.rol not in ('clipper', 'admin_clippers') or public.ve_de_persona(p.cliente_id, p.persona_id))
  ),
  pubs as (
    select b.id, b.cliente_id, b.persona_id,
           case when b.por_feed then b.al_feed_en end as al_feed,
           -- Desde cuándo cuenta: la publicación o, si cobra por haber pasado al feed, el paso al feed.
           case when b.por_feed then b.al_feed_en else b.publicada_en end as cuenta_desde
      from base b
  ),
  ganadas as (
    select pb.cliente_id, pb.persona_id, pb.id,
           greatest(0,
             coalesce((select mt.vistas from public.metrica mt
                        where mt.publicacion_id = pb.id and mt.eliminado_en is null
                          and mt.mes_pago <= m
                        order by mt.leida_en desc limit 1), null)
             - greatest(
                 coalesce((select mt.vistas from public.metrica mt
                            where mt.publicacion_id = pb.id and mt.eliminado_en is null
                              and mt.mes_pago < m
                            order by mt.leida_en desc limit 1), 0),
                 -- Lo visto como Trial antes de pasar al feed no se paga.
                 case when pb.al_feed is null then 0
                      else coalesce((select mt.vistas from public.metrica mt
                                      where mt.publicacion_id = pb.id and mt.eliminado_en is null
                                        and mt.leida_en <= pb.al_feed
                                      order by mt.leida_en desc limit 1), 0) end)) as vistas,
           (pb.cuenta_desde >= inicio and pb.cuenta_desde < fin) as del_mes
      from pubs pb
     where pb.cuenta_desde is null or pb.cuenta_desde < fin
  ),
  totales as (
    select cliente_id, persona_id,
           coalesce(sum(vistas), 0)::bigint as vistas,
           count(*) filter (where del_mes)::int as publicaciones
      from ganadas
     group by cliente_id, persona_id
  )
  insert into public.pago_mes as pm (cliente_id, clipper_id, mes, vistas, publicaciones, tarifa_por_mil, importe, estado)
  select t.cliente_id, t.persona_id, m, t.vistas, t.publicaciones, tarifa,
         round(t.vistas * tarifa / 1000.0, 2), 'abierto'
    from totales t
  on conflict (cliente_id, clipper_id, mes) do update
     set vistas = excluded.vistas,
         publicaciones = excluded.publicaciones,
         tarifa_por_mil = excluded.tarifa_por_mil,
         importe = excluded.importe
   where pm.estado = 'abierto';
end;
$$;
revoke all on function public.calcular_pagos(date) from public, anon;
grant execute on function public.calcular_pagos(date) to authenticated, service_role;
