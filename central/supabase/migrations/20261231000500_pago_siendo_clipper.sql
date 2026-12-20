-- Decisión del dueño (20-dic, auditoría §5.1): se paga solo lo que se publicó SIENDO clipper.
-- Fuente de verdad: central/pruebas/pagos-siendo-clipper.test.ts.
--
-- Antes, calcular_pagos pagaba a quien tuviera (o hubiera tenido) membresía de clipper en el cliente, sin mirar cuándo:
-- un director o admin publica en su cuenta, nadie lo verifica con Zernio y, si después pasa a clipper, cobraba todo eso.
-- La membresía es UNA fila por persona y cliente que cambia de rol, así que el rol del momento se guarda en la
-- publicación: por_clipper, fijado al crearla (membresía viva con rol clipper) y que una sesión de la app no puede
-- cambiar después (solo la clave de servicio, para arreglos a mano).
--
-- Las publicaciones que ya existen se marcan con la regla anterior (membresía de clipper ahora), para que el mes
-- abierto no cambie al aplicar la migración.
--
-- Para deshacerla: calcular_pagos como en 20261230000300, quitar el disparador, su función y la columna.

alter table public.publicacion add column por_clipper boolean not null default false;

update public.publicacion p
   set por_clipper = true
 where exists (select 1 from public.membresia mb
                where mb.persona_id = p.persona_id and mb.cliente_id = p.cliente_id and mb.rol = 'clipper');

create or replace function public.publicacion_por_clipper() returns trigger
language plpgsql security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    -- Lo dice la membresía de ese momento, no quien inserta (también si inserta la clave de servicio).
    new.por_clipper := exists (select 1 from public.membresia mb
                                where mb.persona_id = new.persona_id and mb.cliente_id = new.cliente_id
                                  and mb.rol = 'clipper' and mb.eliminado_en is null);
  elsif not public.llama_servicio() then
    new.por_clipper := old.por_clipper;
  end if;
  return new;
end;
$$;
revoke all on function public.publicacion_por_clipper() from public, anon, authenticated;

create trigger publicacion_por_clipper
  before insert or update on public.publicacion
  for each row execute function public.publicacion_por_clipper();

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
       -- 20-dic (dueño): solo cobra lo que se publicó SIENDO clipper (por_clipper, fijado al crear la publicación).
       -- Un director que después pasa a clipper no cobra lo anterior; un clipper que cambia de rol sí cobra lo suyo.
       and p.por_clipper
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
  ),
  puestos as (
    insert into public.pago_mes as pm (cliente_id, clipper_id, mes, vistas, publicaciones, tarifa_por_mil, importe, estado)
    select t.cliente_id, t.persona_id, m, t.vistas, t.publicaciones, tarifa,
           round(t.vistas * tarifa / 1000.0, 2), 'abierto'
      from totales t
    on conflict (cliente_id, clipper_id, mes) do update
       set vistas = excluded.vistas,
           publicaciones = excluded.publicaciones,
           tarifa_por_mil = excluded.tarifa_por_mil,
           importe = excluded.importe
     where pm.estado = 'abierto'
    returning 1
  )
  -- Hallazgo 7: quien ya no sale en los totales (publicaciones borradas, ya no es clipper) queda a 0 en su fila abierta.
  -- Mismo alcance que el cálculo: un clipper o un admin de clippers que recalcula no pone a cero a quien no ve.
  -- Las filas cerradas o pagadas no se tocan (y alcance ya deja fuera el mes entero si hay alguna).
  update public.pago_mes pm
     set vistas = 0, publicaciones = 0, importe = 0, tarifa_por_mil = tarifa
    from alcance a
   where pm.cliente_id = a.cliente_id
     and pm.mes = m
     and pm.estado = 'abierto'
     and (servicio or a.rol not in ('clipper', 'admin_clippers') or public.ve_de_persona(pm.cliente_id, pm.clipper_id))
     and not exists (select 1 from totales t where t.cliente_id = pm.cliente_id and t.persona_id = pm.clipper_id);
end;
$$;
revoke all on function public.calcular_pagos(date) from public, anon;
grant execute on function public.calcular_pagos(date) to authenticated, service_role;
