-- Auditoría 17-dic · S2-4 y S2-5: quien se registra con el email de otro no se queda con su invitación.
-- Diseño: docs/superpowers/specs/2026-12-17-arreglos-carril-a-design.md. Fuente de verdad:
-- central/pruebas/altas-confirmadas.test.ts y pedir-acceso-enlace.test.ts.
--
-- · Las invitaciones (solicitud_acceso aprobada) pasan a membresía solo con el email confirmado: al crear el usuario de
--   Auth si ya viene confirmado (en local, sin confirmaciones, GoTrue lo confirma al crear) o al confirmarlo después
--   (disparador nuevo sobre email_confirmed_at). invitar y aprobar_solicitud dan la membresía al momento solo a quien ya
--   confirmó; si no, queda la invitación y entra al confirmar.
-- · Una invitación de más de 14 días no da membresía. anular_invitacion(solicitud) la borra (suave): quien gestiona su
--   cliente y puede dar ese rol.
-- · estado_pedir_acceso ya no dice «invitado» (anon sabía qué emails tenían invitación): sin código, sin_enlace.
-- IMPORTANTE en la nube: encender la confirmación de email (y SMTP). Sin ella GoTrue confirma al registrarse.
-- Para deshacerla: persona_desde_auth, invitar, aprobar_solicitud y estado_pedir_acceso como en 20261215000300 y
--   20261219000100; drop trigger persona_confirmada on auth.users; drop function anular_invitacion, persona_confirmada,
--   membresias_invitadas, email_confirmado.

-- ¿Ha confirmado su email esa persona?
create or replace function public.email_confirmado(persona uuid) returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (select 1 from auth.users u where u.id = email_confirmado.persona and u.email_confirmed_at is not null);
$$;
revoke execute on function public.email_confirmado(uuid) from public, anon, authenticated;

-- Las invitaciones vigentes (aprobadas, no borradas, de menos de 14 días) de ese email pasan a membresía.
create or replace function public.membresias_invitadas(persona uuid, email text) returns void
language plpgsql security definer
set search_path = public
as $$
declare
  s record;
begin
  for s in
    select * from public.solicitud_acceso x
     where lower(x.email) = lower(membresias_invitadas.email) and x.estado = 'aprobada'
       and x.cliente_id is not null and x.rol is not null and x.eliminado_en is null
       and x.creado_en > now() - interval '14 days'
  loop
    perform public.dar_membresia(membresias_invitadas.persona, s.cliente_id, s.rol, s.responsable_id);
  end loop;
end;
$$;
revoke execute on function public.membresias_invitadas(uuid, text) from public, anon, authenticated;

create or replace function public.persona_desde_auth() returns trigger
language plpgsql security definer
set search_path = public
as $$
begin
  insert into public.persona (id, email, nombre)
  values (
    new.id,
    coalesce(new.email, ''),
    coalesce(nullif(new.raw_user_meta_data ->> 'nombre', ''), split_part(coalesce(new.email, ''), '@', 1)))
  on conflict (id) do nothing;
  if new.email_confirmed_at is not null then
    perform public.membresias_invitadas(new.id, new.email);
  end if;
  return new;
end;
$$;

create or replace function public.persona_confirmada() returns trigger
language plpgsql security definer
set search_path = public
as $$
begin
  if old.email_confirmed_at is null and new.email_confirmed_at is not null then
    perform public.membresias_invitadas(new.id, new.email);
  end if;
  return new;
end;
$$;
revoke execute on function public.persona_confirmada() from public, anon, authenticated;
create trigger persona_confirmada
  after update of email_confirmed_at on auth.users
  for each row execute function public.persona_confirmada();

-- invitar (de 20261215000300) con la membresía al momento solo si ya confirmó.
create or replace function public.invitar(email text, cliente text, rol text) returns void
language plpgsql security definer
set search_path = public
as $$
declare
  persona_existente uuid;
  responsable uuid := public.responsable_para(cliente, rol);
begin
  perform public.comprobar_rol_dado(cliente, rol);
  select p.id into persona_existente from public.persona p where lower(p.email) = lower(invitar.email);
  if persona_existente is not null and public.email_confirmado(persona_existente) then
    perform public.dar_membresia(persona_existente, cliente, rol, responsable);
  else
    insert into public.solicitud_acceso (email, nombre, estado, cliente_id, rol, responsable_id)
    values (lower(invitar.email), split_part(invitar.email, '@', 1), 'aprobada', cliente, rol, responsable);
  end if;
end;
$$;

-- aprobar_solicitud (de 20261219000100) con la membresía al momento solo si ya confirmó; si no, entra al confirmar.
create or replace function public.aprobar_solicitud(solicitud text, cliente text, rol text) returns void
language plpgsql security definer
set search_path = public
as $$
declare
  fila public.solicitud_acceso;
  persona_existente uuid;
  responsable uuid := public.responsable_para(cliente, rol);
begin
  perform public.comprobar_rol_dado(cliente, rol);
  select * into fila from public.solicitud_acceso s
   where s.id = solicitud and s.eliminado_en is null
   for update;
  if not found then
    raise exception 'Solicitud no encontrada' using errcode = 'P0002';
  end if;
  if fila.estado <> 'pendiente' then
    raise exception 'La solicitud ya está %', fila.estado using errcode = '22023';
  end if;
  if fila.cliente_id is not null and fila.cliente_id <> aprobar_solicitud.cliente then
    raise exception 'La solicitud es de otro cliente' using errcode = '22023';
  end if;
  -- La caducidad cuenta desde que se aprueba.
  update public.solicitud_acceso
     set estado = 'aprobada', cliente_id = cliente, rol = aprobar_solicitud.rol, responsable_id = responsable, creado_en = now()
   where id = solicitud;
  select p.id into persona_existente from public.persona p where lower(p.email) = lower(fila.email);
  if persona_existente is not null and public.email_confirmado(persona_existente) then
    perform public.dar_membresia(persona_existente, cliente, rol, responsable);
  end if;
end;
$$;

create or replace function public.anular_invitacion(solicitud text) returns void
language plpgsql security definer
set search_path = public
as $$
declare
  fila public.solicitud_acceso;
begin
  select * into fila from public.solicitud_acceso s where s.id = solicitud and s.eliminado_en is null for update;
  if not found then
    raise exception 'Invitación no encontrada' using errcode = 'P0002';
  end if;
  if fila.estado <> 'aprobada' or fila.cliente_id is null or fila.rol is null then
    raise exception 'Solo se anula una invitación aprobada' using errcode = '22023';
  end if;
  if not (public.gestiona_solicitud(fila.cliente_id) and public.puede_dar_rol(fila.cliente_id, fila.rol)) then
    raise exception 'No puedes anular esta invitación' using errcode = '42501';
  end if;
  update public.solicitud_acceso set eliminado_en = now() where id = solicitud;
end;
$$;
revoke execute on function public.anular_invitacion(text) from public, anon;
grant execute on function public.anular_invitacion(text) to authenticated;

create or replace function public.estado_pedir_acceso(email text, codigo text) returns text
language sql stable security definer
set search_path = public
as $$
  select case
    when exists (
      select 1 from auth.users u
       where lower(u.email) = lower(estado_pedir_acceso.email)
         and u.invited_at is not null and coalesce(u.encrypted_password, '') = '')
      then 'invitacion_pendiente'
    when codigo is not null and public.cliente_de_enlace(codigo) is not null then 'con_enlace'
    else 'sin_enlace'
  end;
$$;
