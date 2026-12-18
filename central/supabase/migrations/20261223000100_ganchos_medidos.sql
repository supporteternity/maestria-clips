-- Decisión 3.6 · Ganchos que aprenden (diseño docs/superpowers/specs/2026-12-16-ganchos-que-aprenden-design.md §3 y §7).
-- · publicacion.gancho, gancho_origen y gancho_tipo: el gancho que el motor QUEMÓ en el vídeo publicado (version.
--   gancho_pantalla de la SQLite), de dónde salió y su etiqueta. Los manda la app con la publicación (bandeja.ts,
--   filaPublicacion). Se escriben al crear; con el rol authenticated, una vez puestos no cambian (sí se pueden rellenar
--   si la fila subió sin ellos, p. ej. programada antes de esta migración).
-- · ganchos_medidos(cliente, ahora): las vistas a 24 h de los ganchos de TODO el cliente (la última lectura entre
--   publicada_en + 20 h y + 30 h; reels trial o feed publicados, no borrados, de los últimos 90 días), sin persona ni
--   cuenta. security definer: el clipper aprende de todo su cliente sin abrir la RLS de publicacion. Exige ser del
--   cliente (rol_en) o el servicio. La elección (el mismo gancho una vez, 6 mejores y 4 peores, mínimo 5) la hace la
--   app (elegirMedidos en app/src/lib/ganchos-aprenden.ts), como la «una por vídeo» de los ganadores.
-- Fuente de verdad: central/pruebas/ganchos-medidos.test.ts.
-- Para deshacerla: drop function public.ganchos_medidos(text, timestamptz); volver a crear publicacion_proteger como en
--   20261218001200_publicacion_protegida.sql; alter table public.publicacion drop column gancho, drop column
--   gancho_origen, drop column gancho_tipo.

alter table public.publicacion
  add column gancho text null check (gancho is null or char_length(gancho) between 1 and 120),
  add column gancho_origen text null check (gancho_origen is null or gancho_origen in ('plantilla', 'primera_frase', 'ia', 'manual')),
  add column gancho_tipo text null check (gancho_tipo is null or char_length(gancho_tipo) between 1 and 40);

-- La misma barrera de 20261218001200_publicacion_protegida.sql, más: el gancho, su origen y su tipo no cambian una vez
-- puestos.
create or replace function public.publicacion_proteger() returns trigger
language plpgsql
set search_path = public
as $$
begin
  if current_user <> 'authenticated' then
    return new;
  end if;
  if new.estado is null or new.estado not in ('pendiente', 'publicada', 'fallida') then
    raise exception 'Estado de publicación no válido: %', new.estado using errcode = '22023';
  end if;
  if tg_op = 'INSERT' then
    if new.al_feed_en is not null or new.al_feed_por is not null then
      raise exception 'El paso al feed solo se marca con pasar_al_feed' using errcode = '42501';
    end if;
    if not exists (select 1 from public.cuenta_social c where c.id = new.cuenta_social_id and c.cliente_id = new.cliente_id) then
      raise exception 'Esa cuenta no es de este cliente' using errcode = '42501';
    end if;
    return new;
  end if;
  if new.tipo is distinct from old.tipo
     or new.cliente_id is distinct from old.cliente_id
     or new.cuenta_social_id is distinct from old.cuenta_social_id
     or new.version_id is distinct from old.version_id
     or new.al_feed_en is distinct from old.al_feed_en
     or new.al_feed_por is distinct from old.al_feed_por then
    raise exception 'No se puede cambiar el tipo, la cuenta, la versión ni el paso al feed de una publicación' using errcode = '42501';
  end if;
  if (old.gancho is not null and new.gancho is distinct from old.gancho)
     or (old.gancho_origen is not null and new.gancho_origen is distinct from old.gancho_origen)
     or (old.gancho_tipo is not null and new.gancho_tipo is distinct from old.gancho_tipo) then
    raise exception 'El gancho de una publicación no cambia' using errcode = '42501';
  end if;
  if old.estado = 'publicada'
     and (new.estado <> 'publicada'
          or new.publicada_en is distinct from old.publicada_en
          or new.zernio_post_id is distinct from old.zernio_post_id) then
    raise exception 'Una publicación ya publicada no cambia de estado, hora ni post' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke execute on function public.publicacion_proteger() from public, anon, authenticated;

create or replace function public.ganchos_medidos(cliente text, ahora timestamptz default now())
returns jsonb
language plpgsql stable security definer
set search_path = public
as $$
begin
  if public.rol_en(ganchos_medidos.cliente) is null and not public.llama_servicio() then
    raise exception 'No tienes acceso a ese cliente' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('gancho', x.gancho, 'tipo', x.gancho_tipo, 'origen', x.gancho_origen, 'publicada_en', x.publicada_en, 'vistas_24h', x.vistas)
                     order by x.publicada_en, x.id)
      from (
        select p.id, p.gancho, p.gancho_tipo, p.gancho_origen, p.publicada_en, u.vistas
          from public.publicacion p
          cross join lateral (
            select m.vistas from public.metrica m
             where m.publicacion_id = p.id and m.eliminado_en is null
               and m.leida_en between p.publicada_en + interval '20 hours' and p.publicada_en + interval '30 hours'
             order by m.leida_en desc, m.id desc limit 1) u
         where p.cliente_id = ganchos_medidos.cliente and p.eliminado_en is null and p.estado = 'publicada'
           and p.tipo in ('trial', 'feed') and p.gancho is not null and p.publicada_en is not null
           and p.publicada_en >= ganchos_medidos.ahora - interval '90 days'
           and p.publicada_en <= ganchos_medidos.ahora) x), '[]'::jsonb);
end;
$$;
revoke execute on function public.ganchos_medidos(text, timestamptz) from public, anon;
grant execute on function public.ganchos_medidos(text, timestamptz) to authenticated, service_role;
