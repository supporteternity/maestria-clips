-- Auditoría 17-dic · S2-2, S2-1 y S2-6: que un clipper no cobre posts que no son del cliente ni cobre dos veces el mismo.
-- Diseño: docs/superpowers/specs/2026-12-17-arreglos-carril-a-design.md. Fuente de verdad:
-- central/pruebas/publicacion-verificada.test.ts (y seguridad.test.ts, bloques 2 y 4).
--
-- · Con authenticated y rol clipper, «publicada» no se escribe: la fila queda «pendiente» con su hora y su post, sin
--   error (la app sube lo mismo de siempre). metricas-hora (programadasVencidas) la marca publicada cuando Zernio la da
--   por publicada en la cuenta de la fila y después de crearla. creado_en lo pone el central y no cambia.
-- · Una publicada no cambia de estado ni de hora (si llega otra, se queda la que había, sin error: la app reenvía la fila
--   con su hora local), y ni su post ni su borrado (eliminado_en) los cambia authenticated (42501). La app nunca borra.
-- · El clipper en prueba gasta el encargo: encargo_usado ata el encargo a la publicación (solo funciones lo escriben) y
--   publicar_aprobado pide un encargo atado a ESA fila (el reintento del upsert pasa; otra fila, no).
-- · cuenta_social.zernio_cuenta_id: un clipper lo rellena si está vacío, no lo cambia.
-- Para deshacerla: volver a crear publicacion_proteger como en 20261223000100, publicar_aprobado(4 args) y la política
--   publicacion_crear como en 20261218001200; drop trigger cuenta_social_proteger; drop table encargo_usado.

create table public.encargo_usado (
  encargo_id text primary key references public.encargo (id) on delete cascade,
  publicacion_id text not null unique,
  usado_en timestamptz not null default now()
);
alter table public.encargo_usado enable row level security;
revoke all on public.encargo_usado from anon, authenticated;

-- Ata a la publicación `pub` el primer encargo «publicar» aprobado por otro para esa versión, cuenta y tipo que aún no
-- se haya usado (o no hace nada si ya está atada). La llama publicacion_proteger con el clipper en prueba.
create or replace function public.gastar_encargo_publicar(cliente text, cuenta text, version text, tipo text, pub text)
returns void
language sql security definer
set search_path = public
as $$
  insert into public.encargo_usado (encargo_id, publicacion_id)
  select e.id, pub from public.encargo e
   where e.ejecuta = auth.uid()
     and e.pedido_por <> auth.uid()
     and e.cliente_id = gastar_encargo_publicar.cliente
     and e.tipo = 'publicar'
     and e.eliminado_en is null
     and e.datos ->> 'version_id' = gastar_encargo_publicar.version
     and e.datos ->> 'cuenta_social_id' = gastar_encargo_publicar.cuenta
     and (coalesce(e.datos ->> 'tipo', '') not in ('trial', 'feed') or e.datos ->> 'tipo' = gastar_encargo_publicar.tipo)
     and not exists (select 1 from public.encargo_usado u where u.encargo_id = e.id)
     and not exists (select 1 from public.encargo_usado u where u.publicacion_id = gastar_encargo_publicar.pub)
   order by e.creado_en, e.id
   limit 1
  on conflict do nothing;
$$;
revoke execute on function public.gastar_encargo_publicar(text, text, text, text, text) from public, anon;
grant execute on function public.gastar_encargo_publicar(text, text, text, text, text) to authenticated;

-- Volátil (no stable): tiene que ver lo que el disparador acaba de escribir en la misma sentencia.
create or replace function public.publicar_aprobado(cliente text, cuenta text, version text, tipo text, pub text) returns boolean
language sql security definer
set search_path = public
as $$
  select exists (
    select 1 from public.encargo e
      join public.encargo_usado u on u.encargo_id = e.id and u.publicacion_id = publicar_aprobado.pub
     where e.ejecuta = auth.uid()
       and e.pedido_por <> auth.uid()
       and e.cliente_id = publicar_aprobado.cliente
       and e.tipo = 'publicar'
       and e.eliminado_en is null
       and e.datos ->> 'version_id' = publicar_aprobado.version
       and e.datos ->> 'cuenta_social_id' = publicar_aprobado.cuenta
       and (coalesce(e.datos ->> 'tipo', '') not in ('trial', 'feed') or e.datos ->> 'tipo' = publicar_aprobado.tipo));
$$;
revoke execute on function public.publicar_aprobado(text, text, text, text, text) from public, anon;
grant execute on function public.publicar_aprobado(text, text, text, text, text) to authenticated;

drop policy if exists publicacion_crear on public.publicacion;
create policy publicacion_crear on public.publicacion for insert to authenticated
with check (
  persona_id = auth.uid()
  and (
    public.rol_en(cliente_id) in ('superadmin', 'admin', 'director')
    or (public.rol_en(cliente_id) = 'clipper'
        and (not public.en_prueba_en(cliente_id)
             or public.publicar_aprobado(cliente_id, cuenta_social_id, version_id, tipo, id)))
  )
);
drop function public.publicar_aprobado(text, text, text, text);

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
    new.creado_en := now();
    if new.estado = 'publicada' and public.rol_en(new.cliente_id) = 'clipper' then
      new.estado := 'pendiente';
    end if;
    if public.en_prueba_en(new.cliente_id) then
      perform public.gastar_encargo_publicar(new.cliente_id, new.cuenta_social_id, new.version_id, new.tipo, new.id);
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
  new.creado_en := old.creado_en;
  if (old.gancho is not null and new.gancho is distinct from old.gancho)
     or (old.gancho_origen is not null and new.gancho_origen is distinct from old.gancho_origen)
     or (old.gancho_tipo is not null and new.gancho_tipo is distinct from old.gancho_tipo) then
    raise exception 'El gancho de una publicación no cambia' using errcode = '42501';
  end if;
  if old.estado = 'publicada' then
    if new.zernio_post_id is distinct from old.zernio_post_id or new.eliminado_en is distinct from old.eliminado_en then
      raise exception 'Una publicación ya publicada no cambia de post ni se borra' using errcode = '42501';
    end if;
    new.estado := 'publicada';
    new.publicada_en := old.publicada_en;
  elsif new.estado = 'publicada' and public.rol_en(new.cliente_id) = 'clipper' then
    new.estado := 'pendiente';
  end if;
  return new;
end;
$$;
revoke execute on function public.publicacion_proteger() from public, anon, authenticated;

create or replace function public.cuenta_social_proteger() returns trigger
language plpgsql
set search_path = public
as $$
begin
  if current_user = 'authenticated'
     and old.zernio_cuenta_id is not null
     and new.zernio_cuenta_id is distinct from old.zernio_cuenta_id
     and public.rol_en(old.cliente_id) = 'clipper' then
    raise exception 'La cuenta de Zernio de esta cuenta la cambia dirección' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke execute on function public.cuenta_social_proteger() from public, anon, authenticated;
create trigger cuenta_social_proteger
  before update on public.cuenta_social
  for each row execute function public.cuenta_social_proteger();
