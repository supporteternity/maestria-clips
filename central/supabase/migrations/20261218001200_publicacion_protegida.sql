-- T6 · 2 y 4 (auditoría 16-dic, hallazgo 1 y sección 3): qué puede escribir cada uno en `publicacion`.
--
-- 2) Columnas protegidas. La app sube cada publicación con un upsert por id de la fila entera (bandeja.ts,
--    filaPublicacion: id, cliente_id, cuenta_social_id, persona_id, version_id, huella_dhash, tipo, estado,
--    zernio_post_id, publicada_en, eliminado_en). Con permisos por columna ese upsert fallaría siempre (Postgres pide
--    permiso de update de todas las columnas del SET aunque no choque), así que la barrera es un disparador que solo
--    actúa con el rol `authenticated` (service_role y las funciones security definer, como pasar_al_feed, pasan):
--    · estado solo 'pendiente', 'publicada' o 'fallida' (los de la SQLite);
--    · al crearla: sin al_feed_en / al_feed_por, y en una cuenta del mismo cliente;
--    · al cambiarla: tipo, cliente_id, cuenta_social_id, version_id, al_feed_en y al_feed_por no cambian nunca;
--      una vez 'publicada', sigue 'publicada' y su publicada_en y zernio_post_id no cambian (sí el borrado suave).
--    Repetir el mismo upsert (reintento) no cambia nada y pasa.
-- 4) Crear: superadmin, admin, director y el clipper con check. El admin de clippers, nunca (plan §5). El clipper en
--    prueba (membresia.en_prueba), solo lo que le aprobó otra persona: un encargo «publicar» suyo (aprobar_envio o un
--    encargo de superadmin/admin/director) con esa versión, esa cuenta y ese tipo. Un encargo que se crea él mismo no
--    vale. El usuario sigue sin poder.
-- Fuente de verdad: central/pruebas/seguridad.test.ts (bloques 2 y 4).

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

drop trigger if exists publicacion_proteger on public.publicacion;
create trigger publicacion_proteger
  before insert or update on public.publicacion
  for each row execute function public.publicacion_proteger();

-- ¿Está quien llama en prueba como clipper de ese cliente?
create or replace function public.en_prueba_en(cliente text) returns boolean
language sql stable security definer
set search_path = public
as $$
  select coalesce((
    select m.en_prueba from public.membresia m
     where m.persona_id = auth.uid() and m.cliente_id = en_prueba_en.cliente
       and m.rol = 'clipper' and m.eliminado_en is null), false);
$$;
revoke execute on function public.en_prueba_en(text) from public, anon;
grant execute on function public.en_prueba_en(text) to authenticated;

-- ¿Tiene quien llama un encargo «publicar» de otra persona para esa versión, cuenta y tipo? (Lo crean aprobar_envio o
-- superadmin/admin/director con encargo_crear: el clipper solo puede encargarse cosas a sí mismo.) Vale en cualquier
-- estado del encargo: si falló a medias, reintentar la misma publicación sigue siendo lo aprobado. Si el encargo no dice
-- el tipo (o no es 'trial'/'feed'), vale cualquiera.
create or replace function public.publicar_aprobado(cliente text, cuenta text, version text, tipo text) returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (
    select 1 from public.encargo e
     where e.ejecuta = auth.uid()
       and e.pedido_por <> auth.uid()
       and e.cliente_id = publicar_aprobado.cliente
       and e.tipo = 'publicar'
       and e.eliminado_en is null
       and e.datos ->> 'version_id' = publicar_aprobado.version
       and e.datos ->> 'cuenta_social_id' = publicar_aprobado.cuenta
       and (coalesce(e.datos ->> 'tipo', '') not in ('trial', 'feed') or e.datos ->> 'tipo' = publicar_aprobado.tipo));
$$;
revoke execute on function public.publicar_aprobado(text, text, text, text) from public, anon;
grant execute on function public.publicar_aprobado(text, text, text, text) to authenticated;

drop policy if exists publicacion_crear on public.publicacion;
create policy publicacion_crear on public.publicacion for insert to authenticated
with check (
  persona_id = auth.uid()
  and (
    public.rol_en(cliente_id) in ('superadmin', 'admin', 'director')
    or (public.rol_en(cliente_id) = 'clipper'
        and (not public.en_prueba_en(cliente_id)
             or public.publicar_aprobado(cliente_id, cuenta_social_id, version_id, tipo)))
  )
);

-- Cambiar: las propias, con un rol que publica (el admin de clippers ya no tiene publicaciones que cambiar).
drop policy if exists publicacion_editar on public.publicacion;
create policy publicacion_editar on public.publicacion for update to authenticated
using (persona_id = auth.uid() and public.rol_en(cliente_id) in ('superadmin', 'admin', 'director', 'clipper'))
with check (persona_id = auth.uid() and public.rol_en(cliente_id) in ('superadmin', 'admin', 'director', 'clipper'));
