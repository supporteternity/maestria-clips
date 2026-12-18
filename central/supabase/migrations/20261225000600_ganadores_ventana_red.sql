-- Auditoría del plan v2 (18-dic), punto 14, decisión del dueño: el P80 de los ganadores va POR RED (la de la cuenta
-- social) y solo con lo publicado hace entre 48 h y 30 días. Antes mezclaba redes y todo el historial: con meses de
-- datos, lo nuevo casi nunca salía ganador.
-- · ganadores_p80(cliente, ahora): una fila por red con al menos una publicación medida: (red, p80, medidas); p80 es
--   null con menos de 5. Sigue siendo security definer: el P80 del clipper es el de todo el cliente.
-- · ganadores(cliente, ahora): 'p80' y 'medidas' pasan a ser objetos {red: n} ('p80' solo con las redes que lo tienen),
--   'dias' = 30, y cada publicación es ganadora_p80 si es elegible (con lectura, publicada, 48 h – 30 días) y llega
--   al P80 de su red.
-- Diseño: docs/superpowers/specs/2026-12-18-tanda2-app-design.md §11. Fuente de verdad: central/pruebas/ganadores.test.ts.
-- La app hace lo mismo en local: calcularGanadores (app/src/lib/metricas.ts).
-- Para deshacerla: ganadores_p80 y ganadores como en 20261220000100 (drop function ganadores_p80 antes).

drop function public.ganadores_p80(text, timestamptz);

create function public.ganadores_p80(cliente text, ahora timestamptz default now())
returns table (red text, p80 int, medidas int)
language plpgsql stable security definer
set search_path = public
as $$
begin
  if public.rol_en(ganadores_p80.cliente) is null and not public.llama_servicio() then
    raise exception 'No tienes acceso a ese cliente' using errcode = '42501';
  end if;
  return query
  with medidas as (
    select c.red::text as red, u.vistas
      from public.publicacion p
      join public.cuenta_social c on c.id = p.cuenta_social_id
      cross join lateral (
        select m.vistas from public.metrica m
         where m.publicacion_id = p.id and m.eliminado_en is null
         order by m.leida_en desc, m.id desc limit 1) u
     where p.cliente_id = ganadores_p80.cliente and p.eliminado_en is null and p.estado = 'publicada'
       and p.publicada_en is not null
       and p.publicada_en <= ganadores_p80.ahora - interval '48 hours'
       and p.publicada_en > ganadores_p80.ahora - interval '30 days')
  -- percentile_disc(0.8) es el percentil por rango más cercano: el mismo que percentil() de la app.
  select medidas.red,
         case when count(*) >= 5 then (percentile_disc(0.8) within group (order by medidas.vistas))::int end,
         count(*)::int
    from medidas
   group by medidas.red;
end;
$$;
revoke execute on function public.ganadores_p80(text, timestamptz) from public, anon;
grant execute on function public.ganadores_p80(text, timestamptz) to authenticated, service_role;

create or replace function public.ganadores(cliente text, ahora timestamptz default now())
returns jsonb
language plpgsql stable security invoker
set search_path = public
as $$
declare
  cortes jsonb;
  medidas jsonb;
  umbral int;
begin
  select coalesce(jsonb_object_agg(g.red, g.p80) filter (where g.p80 is not null), '{}'::jsonb),
         coalesce(jsonb_object_agg(g.red, g.medidas), '{}'::jsonb)
    into cortes, medidas
    from public.ganadores_p80(ganadores.cliente, ganadores.ahora) g;
  umbral := coalesce((select a.umbral_pegando from public.ajuste_global a where a.id = 'global'), 10000);
  return jsonb_build_object(
    'p80', cortes,
    'medidas', medidas,
    'minimo', 5,
    'horas', 48,
    'dias', 30,
    'umbral_pegando', umbral,
    -- Las publicaciones que quien llama ve, con su última lectura: primero las publicadas y, entre ellas, la más
    -- reciente (el orden de publicacionesConHuella en la app).
    'publicaciones', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', x.id, 'persona_id', x.persona_id, 'huella_dhash', x.huella_dhash, 'estado', x.estado,
               'publicada_en', x.publicada_en, 'vistas', x.vistas, 'elegible', x.elegible, 'red', x.red,
               'ganadora_p80', coalesce(x.elegible and cortes ? x.red and x.vistas >= (cortes ->> x.red)::int and x.vistas > 0, false),
               'pegando', x.pegando)
             order by (x.estado = 'publicada') desc, x.publicada_en desc nulls last, x.id desc)
        from (
          select p.id, p.persona_id, p.huella_dhash, p.estado, p.publicada_en, u.vistas, c.red::text as red,
                 (u.vistas is not null and p.estado = 'publicada' and p.publicada_en is not null
                   and p.publicada_en <= ganadores.ahora - interval '48 hours'
                   and p.publicada_en > ganadores.ahora - interval '30 days') as elegible,
                 (p.publicada_en is not null and exists (
                   select 1 from public.metrica m
                    where m.publicacion_id = p.id and m.eliminado_en is null and m.vistas > umbral
                      and m.leida_en <= p.publicada_en + interval '24 hours')) as pegando
            from public.publicacion p
            left join public.cuenta_social c on c.id = p.cuenta_social_id
            left join lateral (
              select m.vistas from public.metrica m
               where m.publicacion_id = p.id and m.eliminado_en is null
               order by m.leida_en desc, m.id desc limit 1) u on true
           where p.cliente_id = ganadores.cliente and p.eliminado_en is null) x), '[]'::jsonb),
    'manuales', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', g.id, 'publicacion_id', g.publicacion_id, 'huella_dhash', g.huella_dhash,
               'persona_id', g.persona_id, 'marcado_en', g.marcado_en)
             order by g.marcado_en, g.id)
        from public.ganador g
       where g.cliente_id = ganadores.cliente and g.eliminado_en is null), '[]'::jsonb));
end;
$$;
revoke execute on function public.ganadores(text, timestamptz) from public, anon;
grant execute on function public.ganadores(text, timestamptz) to authenticated, service_role;
