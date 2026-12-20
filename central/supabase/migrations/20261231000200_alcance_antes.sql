-- B2 (auditoría 20-dic, §6, rendimiento): metricas_por y vistas_por_dia con cliente = null («Todos los clientes»)
-- recorrían las publicaciones de TODOS los clientes (con dos lecturas laterales por fila en ganado_en) y llamaban a
-- ve_de_persona por cada una. Ahora primero sacan los clientes en los que quien llama tiene rol (rol_en no nulo; el
-- superadmin, todos) y solo leen esos: ganado_en por cliente y cliente_id = any(...) antes de ve_de_persona.
-- El resultado no cambia: ve_de_persona ya era false donde rol_en es null. Sin rol en ningún cliente (o service_role,
-- sin auth.uid()), vacío como antes.
-- Redefine metricas_por de 20261222000100_metricas_por_cliente.sql y vistas_por_dia de
-- 20261218001300_admin_clippers_sus_clippers.sql (el resto, igual). Para deshacerla: esas dos versiones.
-- Fuente de verdad: central/pruebas/alcance-rendimiento.test.ts (mismo resultado por rol y recuento de llamadas).

create or replace function public.metricas_por(cliente text, desde timestamptz, hasta timestamptz, por text)
returns table (clave text, nombre text, red text, tipo text, publicada_en timestamptz, publicados int,
               vistas bigint, likes bigint, comentarios bigint, compartidos bigint)
language plpgsql stable security definer
set search_path = public
as $$
declare
  -- Los clientes en los que quien llama tiene rol (el superadmin, todos): lo de los demás ni se lee.
  clientes text[] := array(select cl.id from public.cliente cl
                            where (metricas_por.cliente is null or cl.id = metricas_por.cliente)
                              and public.rol_en(cl.id) is not null);
begin
  if por is null or por not in ('red', 'clipper', 'cuenta', 'publicacion', 'cliente') then
    raise exception 'Desglose desconocido: %', por using errcode = '22023';
  end if;
  return query
  with g as (
    select x.*, c.red as c_red, c.usuario as c_usuario, pe.nombre as p_nombre, cl.nombre as cl_nombre
      from unnest(clientes) as u(id)
      cross join lateral public.ganado_en(u.id, metricas_por.desde, metricas_por.hasta) x
      join public.cuenta_social c on c.id = x.cuenta_social_id
      join public.persona pe on pe.id = x.persona_id
      join public.cliente cl on cl.id = x.cliente_id
     where public.ve_de_persona(x.cliente_id, x.persona_id)
       and (x.vistas > 0 or x.likes > 0 or x.comentarios > 0 or x.compartidos > 0
            or (x.publicada_en >= metricas_por.desde and x.publicada_en < metricas_por.hasta))),
  k as (
    select case por when 'red' then g.c_red when 'clipper' then g.persona_id::text
                    when 'cuenta' then g.cuenta_social_id when 'cliente' then g.cliente_id
                    else g.publicacion_id end as k_clave,
           case por when 'red' then g.c_red when 'clipper' then g.p_nombre
                    when 'cliente' then g.cl_nombre else g.c_usuario end as k_nombre,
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

create or replace function public.vistas_por_dia(cliente text, cortes timestamptz[], solo_trial boolean default false)
returns table (n int, desde timestamptz, hasta timestamptz, vistas bigint)
language plpgsql stable security definer
set search_path = public
as $$
declare
  i int;
  -- Como en metricas_por: solo los clientes en los que quien llama tiene rol.
  clientes text[] := array(select cl.id from public.cliente cl
                            where (vistas_por_dia.cliente is null or cl.id = vistas_por_dia.cliente)
                              and public.rol_en(cl.id) is not null);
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
       and x.cliente_id = any(clientes)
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
