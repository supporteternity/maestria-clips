-- Auditoría del modo central 20-dic (docs/AUDITORIA-modo-central-2026-12-20.md), hallazgos 1 y 20.
-- · 1: publicacion_crear pedía al clipper con check solo que la cuenta fuera del cliente; podía llenar de pendientes
--   falsas la cuenta privada de un compañero y bloquearle las reglas. Ahora, en la rama del clipper, la cuenta tiene que
--   ser suya o compartida (como cuenta_social_leer y publicaciones_hoy_cuentas). Y publicacion_proteger (la de
--   20261224000100, más esto) rechaza con authenticated un publicada_en a más de 60 días (22023); el servicio pasa.
-- · 20: publicaciones_de_cuenta y publicaciones_de_cuenta_con_feed cruzaban con cuentas de otros clientes por red +
--   usuario aunque la propia no tuviera zernio_cuenta_id: cualquiera daba de alta el usuario de otra marca y veía su
--   historial. Ahora ese cruce solo vale si la cuenta propia tiene zernio_cuenta_id (la verifica dirección).
-- Fuente de verdad: central/pruebas/publicacion-cuenta-propia.test.ts (y reglas.test.ts).
-- Para deshacerla: la política publicacion_crear y publicacion_proteger como en 20261224000100_publicacion_verificada.sql,
--   publicaciones_de_cuenta como en 20261216006500_reglas.sql y publicaciones_de_cuenta_con_feed como en
--   20261218001100_pasar_al_feed.sql.

drop policy if exists publicacion_crear on public.publicacion;
create policy publicacion_crear on public.publicacion for insert to authenticated
with check (
  persona_id = auth.uid()
  and (
    public.rol_en(cliente_id) in ('superadmin', 'admin', 'director')
    or (public.rol_en(cliente_id) = 'clipper'
        and exists (select 1 from public.cuenta_social c
                     where c.id = publicacion.cuenta_social_id
                       and c.cliente_id = publicacion.cliente_id
                       and (c.clipper_id = auth.uid() or c.compartida))
        and (not public.en_prueba_en(cliente_id)
             or public.publicar_aprobado(cliente_id, cuenta_social_id, version_id, tipo, id)))
  )
);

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
  -- Hallazgo 1: una fecha lejana bloquearía las reglas de la cuenta (10 al día, 30–45 min) y retrasaría lo aprobado.
  if new.publicada_en > now() + interval '60 days' then
    raise exception 'La fecha de publicación no puede pasar de 60 días desde hoy' using errcode = '22023';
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

create or replace function public.publicaciones_de_cuenta(cuenta text, desde timestamptz)
returns table (id text, huella_dhash text, tipo text, publicada_en timestamptz)
language plpgsql stable security definer
set search_path = public
as $$
declare
  c public.cuenta_social;
  rol text;
begin
  select * into c from public.cuenta_social cs where cs.id = cuenta and cs.eliminado_en is null;
  if not found then
    raise exception 'No existe esa cuenta' using errcode = 'P0002';
  end if;
  rol := public.rol_en(c.cliente_id);
  if rol is null or (rol = 'clipper' and c.clipper_id is distinct from auth.uid() and not c.compartida) then
    raise exception 'No puedes ver esa cuenta' using errcode = '42501';
  end if;
  return query
    select p.id, p.huella_dhash, p.tipo, p.publicada_en
      from public.publicacion p
      join public.cuenta_social o on o.id = p.cuenta_social_id
     where p.eliminado_en is null
       and p.estado <> 'fallida'
       and p.publicada_en is not null
       and p.publicada_en >= desde
       and (o.id = c.id
            or (c.zernio_cuenta_id is not null and o.red = c.red and lower(o.usuario) = lower(c.usuario))
            or (c.zernio_cuenta_id is not null and o.zernio_cuenta_id = c.zernio_cuenta_id))
     order by p.publicada_en desc;
end;
$$;

revoke all on function public.publicaciones_de_cuenta(text, timestamptz) from public, anon;
grant execute on function public.publicaciones_de_cuenta(text, timestamptz) to authenticated;

create or replace function public.publicaciones_de_cuenta_con_feed(cuenta text, desde timestamptz)
returns table (id text, huella_dhash text, tipo text, publicada_en timestamptz, al_feed_en timestamptz)
language plpgsql stable security definer
set search_path = public
as $$
declare
  c public.cuenta_social;
  rol text;
begin
  select * into c from public.cuenta_social cs where cs.id = cuenta and cs.eliminado_en is null;
  if not found then
    raise exception 'No existe esa cuenta' using errcode = 'P0002';
  end if;
  rol := public.rol_en(c.cliente_id);
  if rol is null or (rol = 'clipper' and c.clipper_id is distinct from auth.uid() and not c.compartida) then
    raise exception 'No puedes ver esa cuenta' using errcode = '42501';
  end if;
  return query
    select p.id, p.huella_dhash, p.tipo, p.publicada_en, p.al_feed_en
      from public.publicacion p
      join public.cuenta_social o on o.id = p.cuenta_social_id
     where p.eliminado_en is null
       and p.estado <> 'fallida'
       and p.publicada_en is not null
       and p.publicada_en >= desde
       and (o.id = c.id
            or (c.zernio_cuenta_id is not null and o.red = c.red and lower(o.usuario) = lower(c.usuario))
            or (c.zernio_cuenta_id is not null and o.zernio_cuenta_id = c.zernio_cuenta_id))
     order by p.publicada_en desc;
end;
$$;
revoke all on function public.publicaciones_de_cuenta_con_feed(text, timestamptz) from public, anon;
grant execute on function public.publicaciones_de_cuenta_con_feed(text, timestamptz) to authenticated;
