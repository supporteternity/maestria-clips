-- B3 (auditoría 20-dic, §6): ganadores(cliente) devolvía en 'publicaciones' TODO el historial del cliente en un solo
-- JSON, que crece sin fin. Ahora solo las de los últimos 90 días (por publicada_en o, sin publicar, creado_en) y,
-- aunque sean más antiguas, las que tienen un ganador manual vigente.
-- Por qué 90 y no los 30 del P80 (ganadores_p80): el P80 solo mira 48 h – 30 días, pero la app usa esta lista para
-- más cosas: reunir en la fila de un ganador las otras publicaciones del mismo vídeo (huella parecida, que pueden ser
-- más antiguas que la ganadora), encontrar la publicación de un manual y, al marcar a mano (marcarGanadorCentral),
-- comprobar que la publicación existe. 90 días deja margen a todo eso sin el historial entero; las de un manual
-- siempre entran para que su fila no se quede sin publicación. Límite conocido: marcar a mano un Trial de hace más
-- de 90 días da «no existe» en la app (lib/central/ganadores.ts lo busca en esta lista).
-- 'manuales' no cambia (la tabla ganador es pequeña). Redefine ganadores de 20261225000600_ganadores_ventana_red.sql;
-- para deshacerla, esa versión. Fuente de verdad: central/pruebas/ganadores.test.ts.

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
           where p.cliente_id = ganadores.cliente and p.eliminado_en is null
             -- B3: 90 días (sin publicar, por la fecha de creación) y las que tienen un ganador manual vigente.
             and (coalesce(p.publicada_en, p.creado_en) > ganadores.ahora - interval '90 days'
                  or exists (select 1 from public.ganador g
                              where g.publicacion_id = p.id and g.eliminado_en is null))) x), '[]'::jsonb),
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
