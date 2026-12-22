-- Auditoría de la app 21-dic, tanda A (docs/AUDITORIA-app-2026-12-21.md): permisos del central.
-- · M1 quitar_de_cliente: el admin de clippers solo quita a SUS clippers (responsable_id = él). Antes quitaba al de
--   otro admin de clippers y, al reinvitarlo, pasaba a ser suyo.
-- · M2 cuenta_social_proteger: el clipper tampoco cambia el «usuario» de una cuenta ya creada (como el cliente y la red).
--   publicaciones_de_cuenta(_con_feed): el cruce por red + usuario solo con cuentas del MISMO cliente; con otro
--   cliente, solo por el mismo zernio_cuenta_id (que pone dirección). aprobar_envio sigue espaciando por usuario
--   (solo mueve la hora de lo que se programa, no devuelve datos): con el usuario fijo ya no se aprovecha un renombre.
-- · M3 cliente_proteger (nuevo disparador): con authenticated, eliminado_en e id del cliente solo los cambia el
--   superadmin (la política cliente_editar deja al admin editar lo demás).
-- · L7 metas_hoy: solo cuenta los clips y trials de los clientes donde quien llama ve a esa persona (ve_de_persona).
--   invitar sigue dando la membresía al momento a quien ya está confirmado (el alta de la app depende de eso), y
--   ultimo_acceso sigue la regla de la RLS de persona: el último inicio de sesión es uno solo para toda la cuenta.
-- Fuente de verdad: central/pruebas/permisos-auditoria-21-dic.test.ts.
-- Para deshacerla: quitar_de_cliente como en 20261216006100, cuenta_social_proteger como en 20261229000100,
-- publicaciones_de_cuenta(_con_feed) como en 20261230000100, metas_hoy como en 20261228000100 y
-- drop trigger cliente_proteger on public.cliente; drop function public.cliente_proteger().

-- M1
create or replace function public.quitar_de_cliente(persona uuid, cliente text) returns void
language plpgsql security definer
set search_path = public
as $$
declare
  actual text;
  responsable uuid;
begin
  if persona = auth.uid() then
    raise exception 'No puedes quitarte a ti mismo' using errcode = '22023';
  end if;
  select m.rol, m.responsable_id into actual, responsable from public.membresia m
   where m.persona_id = quitar_de_cliente.persona and m.cliente_id = quitar_de_cliente.cliente and m.eliminado_en is null;
  if actual is null then
    raise exception 'Esta persona no está en este cliente' using errcode = 'P0002';
  end if;
  if not public.puede_dar_rol(cliente, actual)
     or (public.rol_en(cliente) = 'admin_clippers' and responsable is distinct from auth.uid()) then
    raise exception 'No puedes quitar a esta persona (%)', actual using errcode = '42501';
  end if;
  update public.membresia m set eliminado_en = now()
   where m.persona_id = quitar_de_cliente.persona and m.cliente_id = quitar_de_cliente.cliente and m.eliminado_en is null;
end;
$$;

-- M2
create or replace function public.cuenta_social_proteger() returns trigger
language plpgsql
set search_path = public
as $$
begin
  if current_user = 'authenticated'
     and public.rol_en(new.cliente_id) = 'clipper'
     and new.zernio_cuenta_id is distinct from (case when tg_op = 'UPDATE' then old.zernio_cuenta_id end) then
    raise exception 'La cuenta de Zernio de esta cuenta la pone dirección' using errcode = '42501';
  end if;
  if current_user = 'authenticated'
     and tg_op = 'UPDATE'
     and (new.cliente_id is distinct from old.cliente_id or new.red is distinct from old.red
          or new.usuario is distinct from old.usuario)
     and 'clipper' in (public.rol_en(old.cliente_id), public.rol_en(new.cliente_id)) then
    raise exception 'El cliente, la red y el usuario de esta cuenta los cambia dirección' using errcode = '42501';
  end if;
  if current_user = 'authenticated'
     and coalesce(public.rol_en(new.cliente_id), '') not in ('superadmin', 'admin', 'director')
     and (new.meta_reels_dia is distinct from (case when tg_op = 'UPDATE' then old.meta_reels_dia end)
          or new.meta_trials_dia is distinct from (case when tg_op = 'UPDATE' then old.meta_trials_dia end)) then
    raise exception 'Las metas de la cuenta las pone el admin o el director' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke execute on function public.cuenta_social_proteger() from public, anon, authenticated;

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
            or (c.zernio_cuenta_id is not null and o.cliente_id = c.cliente_id
                and o.red = c.red and lower(o.usuario) = lower(c.usuario))
            or (c.zernio_cuenta_id is not null and o.zernio_cuenta_id = c.zernio_cuenta_id))
     order by p.publicada_en desc;
end;
$$;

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
            or (c.zernio_cuenta_id is not null and o.cliente_id = c.cliente_id
                and o.red = c.red and lower(o.usuario) = lower(c.usuario))
            or (c.zernio_cuenta_id is not null and o.zernio_cuenta_id = c.zernio_cuenta_id))
     order by p.publicada_en desc;
end;
$$;

-- M3
create or replace function public.cliente_proteger() returns trigger
language plpgsql
set search_path = public
as $$
begin
  if current_user = 'authenticated'
     and (new.id is distinct from old.id or new.eliminado_en is distinct from old.eliminado_en)
     and not public.es_superadmin() then
    raise exception 'Borrar un cliente o cambiar su id lo hace el superadmin' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke execute on function public.cliente_proteger() from public, anon, authenticated;
create trigger cliente_proteger before update on public.cliente
  for each row execute function public.cliente_proteger();

-- L7
create or replace function public.metas_hoy(persona uuid, zona text default 'UTC')
returns table (clips int, trials int, meta_clips int, meta_trials int)
language plpgsql stable security definer
set search_path = public
as $$
declare
  z text := coalesce(nullif(zona, ''), 'UTC');
  dia date;
  todo boolean := public.llama_servicio() or public.es_superadmin() or persona = auth.uid();
begin
  if not exists (select 1 from pg_timezone_names where name = z) then
    z := 'UTC';
  end if;
  if not (
    todo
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
        and (e.ocurrido_en at time zone z)::date = dia
        and (todo or public.ve_de_persona(e.cliente_id, metas_hoy.persona))),
    (select count(*)::int from public.publicacion p
      where p.persona_id = metas_hoy.persona and p.tipo = 'trial' and p.eliminado_en is null
        and p.estado = 'publicada'
        and (coalesce(p.publicada_en, p.creado_en) at time zone z)::date = dia
        and (todo or public.ve_de_persona(p.cliente_id, metas_hoy.persona))),
    coalesce(mp.meta_clips_dia, a.meta_clips_dia), coalesce(mp.meta_trials_dia, a.meta_trials_dia)
  from public.ajuste_global a
  left join public.meta_persona mp on mp.persona_id = metas_hoy.persona
  where a.id = 'global';
end;
$$;
