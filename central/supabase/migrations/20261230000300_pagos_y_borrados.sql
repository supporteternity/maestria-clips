-- Auditoría del modo central (20-dic), hallazgos 7 y 11: pagos que dejan de contar y borrados en Auth.
-- Fuente de verdad: central/pruebas/pagos-y-borrados.test.ts (y pagos.test.ts, pagos-solo-clippers.test.ts, cierre-mes.test.ts).
--
-- 7) calcular_pagos solo actualizaba a quien salía en los totales: si un clipper dejaba de contar a mitad de mes (ya no
--    es clipper o se borran sus publicaciones), su fila «abierto» se quedaba con el importe viejo y cerrar_mes la cerraba
--    así. Ahora, tras el upsert, pone a 0 (vistas, publicaciones e importe) las filas abiertas del mes que ya no salen.
--    Decisión del dueño (18-dic, «pagos solo clippers»): quien ya no es clipper deja de cobrar ese mes abierto.
--    Redefine calcular_pagos de 20261225000200_pagos_solo_clippers.sql; el cálculo no cambia.
--
-- 11) Borrar a alguien en el panel de Supabase (Auth) borraba en cascada auth.users → persona → pago_mes y publicacion
--    (y sus métricas). Basta con pasar esas dos claves a «on delete restrict»: persona.id → auth.users sigue en cascada,
--    así que borrar a alguien sin pagos ni publicaciones sigue funcionando, y con ellos el borrado en cascada llega a
--    persona, choca con la restricción y falla entero (no se borra nada, tampoco en Auth). Para echar a alguien ya están
--    «bloquear» y «quitar». Borrar un cliente sigue arrastrando sus pagos y publicaciones (cliente_id no cambia).
--
-- Para deshacerla: calcular_pagos como en 20261225000200 y las dos claves otra vez con «on delete cascade».

alter table public.pago_mes
  drop constraint pago_mes_clipper_id_fkey,
  add constraint pago_mes_clipper_id_fkey foreign key (clipper_id) references public.persona (id) on delete restrict;

alter table public.publicacion
  drop constraint publicacion_persona_id_fkey,
  add constraint publicacion_persona_id_fkey foreign key (persona_id) references public.persona (id) on delete restrict;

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
       -- 18-dic (dueño): solo cobran los clippers. Vale la membresía de clipper aunque ya esté borrada (lo que publicó
       -- siendo clipper se le paga); director, admin y admin de clippers no generan pago.
       and exists (select 1 from public.membresia mb
                    where mb.persona_id = p.persona_id and mb.cliente_id = p.cliente_id and mb.rol = 'clipper')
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
