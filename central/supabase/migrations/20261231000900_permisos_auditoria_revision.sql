-- Revisión de la tanda A (auditoría 21-dic, 20261231000800):
-- · L8 invitada_sin_robo (nuevo disparador en auth.users): confirmar el email de un usuario invitado (invited_at) que no
--   tiene contraseña falla. Es lo que hace GoTrue en /auth/v1/signup sobre una invitación sin abrir con la confirmación
--   de email apagada: confirma sin poner la contraseña, abre sesión y persona_confirmada le daba el rol invitado. Con la
--   clave anon se llama a Auth sin pasar por la app, así que el freno va aquí. Al abrir el enlace de la invitación
--   (/verify de tipo invite) GoTrue pone antes una contraseña temporal y luego confirma: no le afecta (visto en el local
--   el 21-dic). También frena confirmar a mano (admin, email_confirm) o por recuperación a una invitada sin abrir.
--   estado_pedir_acceso ya no distingue a esa invitada: con un código válido, con_enlace para cualquier email.
-- · M2 publicaciones_de_cuenta(_con_feed): tampoco cruza con otro cliente por el mismo zernio_cuenta_id (texto libre que
--   pone cualquier gestor de cualquier cliente): solo cuentas del mismo cliente.
-- · cuenta_social_proteger: el admin de clippers solo asigna cuentas a sus clippers (responsable_id = él) y solo
--   reasigna las de sus clippers (antes tomaba la del clipper de otro admin de clippers del cliente).
-- Fuente de verdad: central/pruebas/permisos-auditoria-21-dic.test.ts.
-- Para deshacerla: drop trigger invitada_sin_robo on auth.users; drop function public.invitada_sin_robo();
-- estado_pedir_acceso como en 20261225000400 y lo demás como en 20261231000800.

-- L8
create or replace function public.invitada_sin_robo() returns trigger
language plpgsql
set search_path = public
as $$
begin
  if old.invited_at is not null and old.email_confirmed_at is null and new.email_confirmed_at is not null
     and coalesce(new.encrypted_password, '') = '' then
    raise exception 'Esta invitación se acepta desde el enlace del email' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke execute on function public.invitada_sin_robo() from public, anon, authenticated;
create trigger invitada_sin_robo
  before update on auth.users
  for each row execute function public.invitada_sin_robo();

create or replace function public.estado_pedir_acceso(email text, codigo text) returns text
language sql stable security definer
set search_path = public
as $$
  select case when codigo is not null and public.cliente_de_enlace(codigo) is not null then 'con_enlace' else 'sin_enlace' end;
$$;

-- M2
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
                and ((o.red = c.red and lower(o.usuario) = lower(c.usuario)) or o.zernio_cuenta_id = c.zernio_cuenta_id)))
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
                and ((o.red = c.red and lower(o.usuario) = lower(c.usuario)) or o.zernio_cuenta_id = c.zernio_cuenta_id)))
     order by p.publicada_en desc;
end;
$$;

-- ¿Es este clipper de quien llama (admin de clippers) en ese cliente? Null (sin asignar) no lo es.
create or replace function public.clipper_mio(cliente text, clipper uuid) returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (select 1 from public.membresia m
                  where m.persona_id = clipper_mio.clipper and m.cliente_id = clipper_mio.cliente
                    and m.eliminado_en is null and m.responsable_id = auth.uid());
$$;
revoke execute on function public.clipper_mio(text, uuid) from public, anon;
grant execute on function public.clipper_mio(text, uuid) to authenticated; -- cuenta_social_proteger corre como authenticated

-- cuenta_social_proteger (de 20261231000800) + el admin de clippers solo asigna entre sus clippers.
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
  if current_user = 'authenticated'
     and public.rol_en(new.cliente_id) = 'admin_clippers'
     and new.clipper_id is distinct from (case when tg_op = 'UPDATE' then old.clipper_id end)
     and ((new.clipper_id is not null and not public.clipper_mio(new.cliente_id, new.clipper_id))
          or (tg_op = 'UPDATE' and old.clipper_id is not null and not public.clipper_mio(old.cliente_id, old.clipper_id))) then
    raise exception 'Solo asignas cuentas entre tus clippers' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke execute on function public.cuenta_social_proteger() from public, anon, authenticated;
