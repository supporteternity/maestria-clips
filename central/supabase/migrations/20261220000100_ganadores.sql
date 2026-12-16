-- C3 (auditoría 16-dic tarde, §9): los ganadores de MaesTrials en el central, para que el director vea los de sus
-- clippers. Antes solo existían en la base local de cada equipo (calcularGanadores en app/src/lib/metricas.ts).
-- · Tabla ganador: los marcados a mano (por cliente, con la huella y la publicación, y quién lo marcó).
-- · ganadores(cliente, ahora): el mismo cálculo que calcularGanadores (P80 de la última lectura de las publicaciones
--   publicadas con 48 h, si hay al menos 5) y los manuales. security invoker, como kpis: la RLS de publicacion, metrica
--   y ganador pone el alcance (el clipper, lo suyo; director, admin, superadmin y usuario, todo el cliente).
-- · ganadores_p80(cliente, ahora): el P80 con TODO el cliente (security definer), para que el del clipper sea el mismo
--   que el del director y sus ganadores, un trozo de los del director.
-- La «una por vídeo» (huellas dHash parecidas) la agrupa la app (agruparGanadores): la regla vive allí.
-- Fuente de verdad: central/pruebas/ganadores.test.ts.

create table public.ganador (
  id text primary key default public.nuevo_ulid(),
  cliente_id text not null references public.cliente (id) on delete cascade,
  publicacion_id text not null references public.publicacion (id) on delete cascade,
  huella_dhash text not null,
  persona_id uuid not null references public.persona (id) on delete cascade, -- quién lo marcó
  marcado_en timestamptz not null default now(),
  creado_en timestamptz not null default now(),
  eliminado_en timestamptz null
);
create index ganador_cliente on public.ganador (cliente_id);
-- El mismo vídeo exacto no se marca dos veces en un cliente (los parecidos los evita la app antes de insertar).
create unique index ganador_huella_viva on public.ganador (cliente_id, huella_dhash) where eliminado_en is null;

alter table public.ganador enable row level security;
revoke all on public.ganador from anon;

-- Se ve si se ve su publicación: la subconsulta lleva la RLS de publicacion (publicacion_leer), así que el alcance es
-- siempre el de esa tabla.
create policy ganador_leer on public.ganador for select to authenticated
using (exists (select 1 from public.publicacion p where p.id = ganador.publicacion_id));
-- Marca quien ve la publicación (no el usuario), en su nombre, del mismo cliente y con la huella de la publicación.
create policy ganador_crear on public.ganador for insert to authenticated
with check (
  persona_id = auth.uid()
  and public.rol_en(cliente_id) is not null
  and public.rol_en(cliente_id) <> 'usuario'
  and exists (
    select 1 from public.publicacion p
     where p.id = ganador.publicacion_id and p.cliente_id = ganador.cliente_id
       and p.huella_dhash = ganador.huella_dhash and p.eliminado_en is null)
);
revoke update, delete on public.ganador from authenticated;

create or replace function public.ganadores_p80(cliente text, ahora timestamptz default now())
returns table (p80 int, medidas int)
language plpgsql stable security definer
set search_path = public
as $$
begin
  if public.rol_en(ganadores_p80.cliente) is null and not public.llama_servicio() then
    raise exception 'No tienes acceso a ese cliente' using errcode = '42501';
  end if;
  return query
  with medidas as (
    select u.vistas
      from public.publicacion p
      cross join lateral (
        select m.vistas from public.metrica m
         where m.publicacion_id = p.id and m.eliminado_en is null
         order by m.leida_en desc, m.id desc limit 1) u
     where p.cliente_id = ganadores_p80.cliente and p.eliminado_en is null and p.estado = 'publicada'
       and p.publicada_en is not null and p.publicada_en <= ganadores_p80.ahora - interval '48 hours')
  -- percentile_disc(0.8) es el percentil por rango más cercano: el mismo que percentil() de la app.
  select case when count(*) >= 5 then (percentile_disc(0.8) within group (order by medidas.vistas))::int end,
         count(*)::int
    from medidas;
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
  corte record;
  umbral int;
begin
  select * into corte from public.ganadores_p80(ganadores.cliente, ganadores.ahora);
  umbral := coalesce((select a.umbral_pegando from public.ajuste_global a where a.id = 'global'), 10000);
  return jsonb_build_object(
    'p80', corte.p80,
    'medidas', corte.medidas,
    'minimo', 5,
    'horas', 48,
    'umbral_pegando', umbral,
    -- Las publicaciones que quien llama ve, con su última lectura: primero las publicadas y, entre ellas, la más
    -- reciente (el orden de publicacionesConHuella en la app).
    'publicaciones', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', x.id, 'persona_id', x.persona_id, 'huella_dhash', x.huella_dhash, 'estado', x.estado,
               'publicada_en', x.publicada_en, 'vistas', x.vistas, 'elegible', x.elegible,
               'ganadora_p80', x.elegible and corte.p80 is not null and x.vistas >= corte.p80 and x.vistas > 0,
               'pegando', x.pegando)
             order by (x.estado = 'publicada') desc, x.publicada_en desc nulls last, x.id desc)
        from (
          select p.id, p.persona_id, p.huella_dhash, p.estado, p.publicada_en, u.vistas,
                 (u.vistas is not null and p.estado = 'publicada' and p.publicada_en is not null
                   and p.publicada_en <= ganadores.ahora - interval '48 hours') as elegible,
                 (p.publicada_en is not null and exists (
                   select 1 from public.metrica m
                    where m.publicacion_id = p.id and m.eliminado_en is null and m.vistas > umbral
                      and m.leida_en <= p.publicada_en + interval '24 hours')) as pegando
            from public.publicacion p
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
