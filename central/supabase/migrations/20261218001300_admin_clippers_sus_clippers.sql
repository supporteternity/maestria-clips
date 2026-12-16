-- T6 · 3 (auditoría 16-dic, sección 3, «Ver métricas» y «Metas, avisos, pagos»): el admin de clippers solo ve lo de
-- SUS clippers (membresia.responsable_id = él), no todo el cliente. Superadmin, admin, director y usuario siguen viendo
-- todo el cliente; el clipper, lo suyo. Cuentas, brutos y personas no cambian (las gestiona en todo el cliente).
-- Cambia: publicacion_leer y evento_clip_leer (y con ellas metrica_leer, ganado_en y kpis, que van con la RLS),
-- metricas_por y vistas_por_dia (security definer: filtran ellas), pago_mes_leer y metas_hoy. calcular_pagos se
-- redefine en 20261218001700_tarifa_mes.sql con este mismo alcance.
-- Fuente de verdad: central/pruebas/seguridad.test.ts (bloque 3).

-- ¿Ve quien llama lo de esa persona en ese cliente?
create or replace function public.ve_de_persona(cliente text, persona uuid) returns boolean
language sql stable security definer
set search_path = public
as $$
  select case public.rol_en(ve_de_persona.cliente)
    when 'superadmin' then true
    when 'admin' then true
    when 'director' then true
    when 'usuario' then true
    when 'admin_clippers' then ve_de_persona.persona = auth.uid() or exists (
      select 1 from public.membresia m
       where m.cliente_id = ve_de_persona.cliente and m.persona_id = ve_de_persona.persona
         and m.rol = 'clipper' and m.responsable_id = auth.uid() and m.eliminado_en is null)
    when 'clipper' then ve_de_persona.persona = auth.uid()
    else false
  end;
$$;
revoke execute on function public.ve_de_persona(text, uuid) from public, anon;
grant execute on function public.ve_de_persona(text, uuid) to authenticated;

drop policy if exists publicacion_leer on public.publicacion;
create policy publicacion_leer on public.publicacion for select to authenticated
using (public.ve_de_persona(cliente_id, persona_id));

drop policy if exists evento_clip_leer on public.evento_clip;
create policy evento_clip_leer on public.evento_clip for select to authenticated
using (public.ve_de_persona(cliente_id, persona_id));

drop policy if exists pago_mes_leer on public.pago_mes;
create policy pago_mes_leer on public.pago_mes for select to authenticated
using (public.rol_en(cliente_id) <> 'usuario' and public.ve_de_persona(cliente_id, clipper_id));

-- metricas_por: la de 20261216006600_metricas.sql con el filtro de ve_de_persona.
create or replace function public.metricas_por(cliente text, desde timestamptz, hasta timestamptz, por text)
returns table (clave text, nombre text, red text, tipo text, publicada_en timestamptz, publicados int,
               vistas bigint, likes bigint, comentarios bigint, compartidos bigint)
language plpgsql stable security definer
set search_path = public
as $$
begin
  if por is null or por not in ('red', 'clipper', 'cuenta', 'publicacion') then
    raise exception 'Desglose desconocido: %', por using errcode = '22023';
  end if;
  return query
  with g as (
    select x.*, c.red as c_red, c.usuario as c_usuario, pe.nombre as p_nombre
      from public.ganado_en(metricas_por.cliente, metricas_por.desde, metricas_por.hasta) x
      join public.cuenta_social c on c.id = x.cuenta_social_id
      join public.persona pe on pe.id = x.persona_id
     where public.ve_de_persona(x.cliente_id, x.persona_id)
       and (x.vistas > 0 or x.likes > 0 or x.comentarios > 0 or x.compartidos > 0
            or (x.publicada_en >= metricas_por.desde and x.publicada_en < metricas_por.hasta))),
  k as (
    select case por when 'red' then g.c_red when 'clipper' then g.persona_id::text
                    when 'cuenta' then g.cuenta_social_id else g.publicacion_id end as k_clave,
           case por when 'red' then g.c_red when 'clipper' then g.p_nombre else g.c_usuario end as k_nombre,
           g.*
      from g)
  select k.k_clave, min(k.k_nombre),
         case when por in ('cuenta', 'publicacion') then min(k.c_red) end,
         case when por = 'publicacion' then min(k.tipo) end,
         case when por = 'publicacion' then min(k.publicada_en) end,
         count(*)::int,
         sum(k.vistas)::bigint, sum(k.likes)::bigint, sum(k.comentarios)::bigint, sum(k.compartidos)::bigint
    from k
   group by k.k_clave
   order by sum(k.vistas) desc, k.k_clave;
end;
$$;
revoke execute on function public.metricas_por(text, timestamptz, timestamptz, text) from public, anon;
grant execute on function public.metricas_por(text, timestamptz, timestamptz, text) to authenticated, service_role;

-- vistas_por_dia: la de 20261218000500_vistas_por_dia.sql con el filtro de ve_de_persona.
create or replace function public.vistas_por_dia(cliente text, cortes timestamptz[], solo_trial boolean default false)
returns table (n int, desde timestamptz, hasta timestamptz, vistas bigint)
language plpgsql stable security definer
set search_path = public
as $$
declare
  i int;
begin
  if cortes is null or cardinality(cortes) < 2 or cardinality(cortes) > 63 then
    raise exception 'vistas_por_dia necesita entre 2 y 63 cortes' using errcode = '22023';
  end if;
  for i in 1 .. cardinality(cortes) - 1 loop
    if cortes[i] is null or cortes[i + 1] is null or cortes[i] >= cortes[i + 1] then
      raise exception 'Los cortes de vistas_por_dia van en orden' using errcode = '22023';
    end if;
  end loop;
  return query
  with c as (
    select u.t, u.i::int as i from unnest(cortes) with ordinality as u(t, i)),
  p as (
    select x.id from public.publicacion x
     where x.eliminado_en is null
       and (vistas_por_dia.cliente is null or x.cliente_id = vistas_por_dia.cliente)
       and public.ve_de_persona(x.cliente_id, x.persona_id)
       and (not coalesce(vistas_por_dia.solo_trial, false) or x.tipo = 'trial')),
  l as (
    select p.id, c.i, coalesce(m.vistas, 0)::bigint as v
      from p cross join c
      left join lateral (
        select me.vistas from public.metrica me
         where me.publicacion_id = p.id and me.eliminado_en is null and me.leida_en < c.t
         order by me.leida_en desc limit 1) m on true),
  g as (
    select l.i, greatest(lead(l.v) over (partition by l.id order by l.i) - l.v, 0) as ganado from l)
  select c.i, c.t, cortes[c.i + 1], coalesce(sum(g.ganado), 0)::bigint
    from c left join g on g.i = c.i and g.ganado is not null
   where c.i < cardinality(cortes)
   group by c.i, c.t
   order by c.i;
end;
$$;
revoke execute on function public.vistas_por_dia(text, timestamptz[], boolean) from public, anon;
grant execute on function public.vistas_por_dia(text, timestamptz[], boolean) to authenticated, service_role;

-- metas_hoy: la de 20261216006700_pagos.sql; el admin de clippers, solo las de sus clippers (y las suyas).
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
        and (coalesce(p.publicada_en, p.creado_en) at time zone z)::date = dia),
    a.meta_clips_dia, a.meta_trials_dia
  from public.ajuste_global a where a.id = 'global';
end;
$$;
revoke all on function public.metas_hoy(uuid, text) from public, anon;
grant execute on function public.metas_hoy(uuid, text) to authenticated, service_role;
