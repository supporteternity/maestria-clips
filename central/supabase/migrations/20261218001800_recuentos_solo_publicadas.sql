-- R5 · recuentos solo de lo publicado. Con T4, la app sube al central lo programado (estado 'pendiente' con su hora
-- en publicada_en) y, si falla, lo deja 'fallida': las reglas de los otros equipos lo ven. Pero una programada o una
-- fallida no es una publicación hecha, así que estas funciones cuentan solo estado = 'publicada':
-- · resumen_clippers (20261216006300_clippers.sql): trials y vistas.
-- · metas_hoy (20261218001300_admin_clippers_sus_clippers.sql): trials del día; sin programadas, en curso ni fallidas.
-- · calcular_pagos (20261218001700_tarifa_mes.sql): ni vistas ni número de publicaciones de lo no publicado.
-- · ganado_en (20261216006600_metricas.sql): solo publicadas; con ella, «publicados» de metricas_por y kpis.
-- Cada una es su última definición con ese filtro y nada más. publicaciones_de_cuenta(_con_feed) no cambian: las
-- reglas (4 días, 30–45 min, 10 al día) sí deben ver las programadas.
-- Fuente de verdad: central/pruebas/recuentos-solo-publicadas.test.ts.

create or replace function public.resumen_clippers(cliente text, desde timestamptz, hasta timestamptz)
returns table (persona_id uuid, nombre text, cuentas int, clips int, trials int, vistas bigint, en_prueba boolean)
language sql stable security definer
set search_path = public
as $$
  with yo as (select auth.uid() as id, public.rol_en(resumen_clippers.cliente) as rol),
  elegidos as (
    select m.persona_id, m.en_prueba
      from public.membresia m, yo
     where m.cliente_id = resumen_clippers.cliente
       and m.rol = 'clipper'
       and m.eliminado_en is null
       and (
         yo.rol in ('superadmin', 'admin', 'director')
         or (yo.rol = 'admin_clippers' and m.responsable_id = yo.id)
         or (yo.rol = 'clipper' and m.persona_id = yo.id)
       )
  )
  select
    e.persona_id,
    p.nombre,
    (select count(*)::int from public.cuenta_social c
      where c.cliente_id = resumen_clippers.cliente and c.clipper_id = e.persona_id and c.eliminado_en is null),
    (select count(*)::int from public.evento_clip ev
      where ev.cliente_id = resumen_clippers.cliente and ev.persona_id = e.persona_id and ev.eliminado_en is null
        and ev.tipo = 'editado' and ev.ocurrido_en >= resumen_clippers.desde and ev.ocurrido_en < resumen_clippers.hasta),
    (select count(*)::int from public.publicacion pu
      where pu.cliente_id = resumen_clippers.cliente and pu.persona_id = e.persona_id and pu.eliminado_en is null
        and pu.tipo = 'trial' and pu.estado = 'publicada'
        and pu.publicada_en >= resumen_clippers.desde and pu.publicada_en < resumen_clippers.hasta),
    coalesce((
      select sum(ultima.vistas)::bigint
        from public.publicacion pu
        cross join lateral (
          select me.vistas from public.metrica me
           where me.publicacion_id = pu.id and me.eliminado_en is null and me.leida_en <= resumen_clippers.hasta
           order by me.leida_en desc, me.id desc
           limit 1
        ) ultima
       where pu.cliente_id = resumen_clippers.cliente and pu.persona_id = e.persona_id and pu.eliminado_en is null
         and pu.estado = 'publicada'
         and pu.publicada_en >= resumen_clippers.desde and pu.publicada_en < resumen_clippers.hasta
    ), 0::bigint),
    e.en_prueba
  from elegidos e
  join public.persona p on p.id = e.persona_id
  order by p.nombre, e.persona_id;
$$;

revoke execute on function public.resumen_clippers(text, timestamptz, timestamptz) from public, anon;
grant execute on function public.resumen_clippers(text, timestamptz, timestamptz) to authenticated;

create or replace function public.metas_hoy(persona uuid, zona text default 'UTC')
returns table (clips int, trials int, meta_clips int, meta_trials int)
language plpgsql stable security definer
set search_path = public
as $$
declare
  z text := coalesce(nullif(zona, ''), 'UTC');
  dia date;
begin
  if not exists (select 1 from pg_timezone_names where name = z) then
    z := 'UTC';
  end if;
  if not (
    public.llama_servicio()
    or persona = auth.uid()
    or public.es_superadmin()
    or exists (select 1 from public.membresia m
                where m.persona_id = metas_hoy.persona and m.eliminado_en is null
                  and (public.rol_en(m.cliente_id) in ('admin', 'director')
                       or (public.rol_en(m.cliente_id) = 'admin_clippers' and m.rol = 'clipper'
                           and m.responsable_id = auth.uid())))
  ) then
    raise exception 'No puedes ver las metas de esa persona' using errcode = '42501';
  end if;
  dia := (now() at time zone z)::date;
  return query
  select
    (select count(distinct e.clip_id)::int from public.evento_clip e
      where e.persona_id = metas_hoy.persona and e.tipo = 'editado' and e.eliminado_en is null
        and (e.ocurrido_en at time zone z)::date = dia),
    (select count(*)::int from public.publicacion p
      where p.persona_id = metas_hoy.persona and p.tipo = 'trial' and p.eliminado_en is null
        and p.estado = 'publicada'
        and (coalesce(p.publicada_en, p.creado_en) at time zone z)::date = dia),
    a.meta_clips_dia, a.meta_trials_dia
  from public.ajuste_global a where a.id = 'global';
end;
$$;
revoke all on function public.metas_hoy(uuid, text) from public, anon;
grant execute on function public.metas_hoy(uuid, text) to authenticated, service_role;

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

  with alcance as (
    select c.id as cliente_id, public.rol_en(c.id) as rol
      from public.cliente c
     where c.eliminado_en is null
       and (servicio or public.rol_en(c.id) in ('superadmin', 'admin', 'director', 'admin_clippers', 'clipper'))
       and not exists (select 1 from public.pago_mes x
                        where x.cliente_id = c.id and x.mes = m and x.estado <> 'abierto')
  ),
  pubs as (
    select p.id, p.cliente_id, p.persona_id
      from public.publicacion p
      join alcance a on a.cliente_id = p.cliente_id
     where p.eliminado_en is null
       -- Solo lo publicado: una programada (pendiente con su hora) o una fallida no se paga ni se cuenta.
       and p.estado = 'publicada'
       -- Solo feed, y trial si el ajuste DEL MES lo dice. Fijados y carruseles, nunca.
       and (p.tipo = 'feed' or (p.tipo = 'trial' and coalesce(con_trials, false)))
       -- El clipper, lo suyo; el admin de clippers, lo de sus clippers.
       and (servicio or a.rol not in ('clipper', 'admin_clippers') or public.ve_de_persona(p.cliente_id, p.persona_id))
       and (p.publicada_en is null or p.publicada_en < fin)
  ),
  ganadas as (
    select pb.cliente_id, pb.persona_id, pb.id,
           greatest(0,
             coalesce((select mt.vistas from public.metrica mt
                        where mt.publicacion_id = pb.id and mt.eliminado_en is null
                          and mt.leida_en >= inicio and mt.leida_en < fin
                        order by mt.leida_en desc limit 1), null)
             - coalesce((select mt.vistas from public.metrica mt
                          where mt.publicacion_id = pb.id and mt.eliminado_en is null
                            and mt.leida_en < inicio
                          order by mt.leida_en desc limit 1), 0)) as vistas,
           exists (select 1 from public.publicacion q where q.id = pb.id
                    and q.publicada_en >= inicio and q.publicada_en < fin) as del_mes
      from pubs pb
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

create or replace function public.ganado_en(cliente text, desde timestamptz, hasta timestamptz)
returns table (publicacion_id text, cliente_id text, persona_id uuid, cuenta_social_id text, tipo text,
               publicada_en timestamptz, vistas bigint, likes bigint, comentarios bigint, compartidos bigint)
language sql stable security invoker
set search_path = public
as $$
  select p.id, p.cliente_id, p.persona_id, p.cuenta_social_id, p.tipo, p.publicada_en,
         greatest(coalesce(d.vistas, 0) - coalesce(a.vistas, 0), 0)::bigint,
         greatest(coalesce(d.likes, 0) - coalesce(a.likes, 0), 0)::bigint,
         greatest(coalesce(d.comentarios, 0) - coalesce(a.comentarios, 0), 0)::bigint,
         greatest(coalesce(d.compartidos, 0) - coalesce(a.compartidos, 0), 0)::bigint
    from public.publicacion p
    left join lateral (
      select m.vistas, m.likes, m.comentarios, m.compartidos from public.metrica m
       where m.publicacion_id = p.id and m.eliminado_en is null and m.leida_en < ganado_en.desde
       order by m.leida_en desc limit 1) a on true
    left join lateral (
      select m.vistas, m.likes, m.comentarios, m.compartidos from public.metrica m
       where m.publicacion_id = p.id and m.eliminado_en is null and m.leida_en < ganado_en.hasta
       order by m.leida_en desc limit 1) d on true
   where p.eliminado_en is null
     and p.estado = 'publicada'
     and (ganado_en.cliente is null or p.cliente_id = ganado_en.cliente);
$$;
revoke execute on function public.ganado_en(text, timestamptz, timestamptz) from public, anon;
grant execute on function public.ganado_en(text, timestamptz, timestamptz) to authenticated, service_role;
