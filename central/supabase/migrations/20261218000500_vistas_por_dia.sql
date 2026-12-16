-- Portada (mejora del 15-dic): las vistas de cada día del gráfico en una sola llamada (antes, una metricas_por por día:
-- 14 RPC por carga). `cortes` son los límites de los tramos (la app manda las medianoches locales de los 14 días y el
-- último sin pasar de ahora): una fila por tramo [cortes[n], cortes[n+1]).
-- Lo ganado por publicación es lo mismo que ganado_en: última lectura antes del fin − última antes del inicio (0 si no
-- hay), nunca < 0; y solo las publicaciones que el rol ve (el mismo filtro que metricas_por). Con solo_trial, solo las
-- de tipo «trial». security definer como metricas_por. Entre 2 y 63 cortes, en orden estricto; si no, 22023.
-- Fuente de verdad: central/pruebas/metricas.test.ts.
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
       and (public.ve_todo_el_cliente(x.cliente_id)
            or (public.rol_en(x.cliente_id) = 'clipper' and x.persona_id = auth.uid()))
       and (not coalesce(vistas_por_dia.solo_trial, false) or x.tipo = 'trial')),
  -- Las vistas de cada publicación en cada corte (la última lectura antes de él; 0 si no hay).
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
