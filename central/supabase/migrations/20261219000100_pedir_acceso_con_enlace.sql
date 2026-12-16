-- «Pide acceso» con enlace (DECISIONES 3.8) e invitación por email pendiente (DECISIONES 2.3, opción c).
-- Fuente de verdad: central/pruebas/pedir-acceso-enlace.test.ts.
--
-- 1. Nadie pide acceso a ciegas. Quien gestiona un cliente (superadmin, admin, director, admin de clippers) saca un
--    enlace con un código al azar (enlace_pedir_acceso); la solicitud solo entra con ese código (pedir_acceso) y se
--    guarda con SU cliente, así la ven quienes llevan ese cliente. anon deja de poder insertar en solicitud_acceso.
-- 2. estado_pedir_acceso(email, codigo): lo que la app mira ANTES de crear la cuenta en Auth. Con una invitación por
--    email sin abrir (cuenta de Auth creada por la invitación y sin contraseña) responde invitacion_pendiente: la app
--    dice «abre el enlace del email» y no llama a signUp (que, con confirmaciones apagadas, abriría sesión en esa cuenta
--    sin poner contraseña). Solo dice si ese email tiene una invitación pendiente, lo mismo que ya deja ver Auth al
--    registrarse (el email ya existe).
-- 3. aprobar_solicitud no cambia el cliente de una solicitud que ya lo trae.
-- Encaja con 20261218001400_solicitudes_por_cliente.sql (rama v2-paquete-central): su RLS (gestiona_solicitud) ya filtra
-- por cliente_id, que aquí se rellena; no se redefine nada de esa migración.

create table public.enlace_acceso (
  codigo text primary key default encode(extensions.gen_random_bytes(18), 'hex'),
  cliente_id text not null references public.cliente (id) on delete cascade,
  creado_por uuid null references public.persona (id) on delete set null,
  creado_en timestamptz not null default now(),
  eliminado_en timestamptz null
);
create unique index enlace_acceso_uno_por_cliente on public.enlace_acceso (cliente_id) where eliminado_en is null;
alter table public.enlace_acceso enable row level security;
-- Sin políticas: solo las funciones de abajo (security definer) la leen o escriben.
revoke all on public.enlace_acceso from anon, authenticated;

-- El código del enlace para pedir acceso a `cliente` (el mismo mientras no se borre). Solo quien gestiona el cliente.
create or replace function public.enlace_pedir_acceso(cliente text) returns text
language plpgsql security definer
set search_path = public
as $$
declare
  c text;
begin
  if coalesce(public.rol_en(cliente), '') not in ('superadmin', 'admin', 'director', 'admin_clippers') then
    raise exception 'No gestionas este cliente' using errcode = '42501';
  end if;
  select e.codigo into c from public.enlace_acceso e where e.cliente_id = enlace_pedir_acceso.cliente and e.eliminado_en is null;
  if c is null then
    insert into public.enlace_acceso (cliente_id, creado_por) values (enlace_pedir_acceso.cliente, auth.uid())
    returning codigo into c;
  end if;
  return c;
end;
$$;
revoke execute on function public.enlace_pedir_acceso(text) from public, anon;
grant execute on function public.enlace_pedir_acceso(text) to authenticated;

-- El cliente de un código vigente, o null.
create or replace function public.cliente_de_enlace(codigo text) returns text
language sql stable security definer
set search_path = public
as $$
  select e.cliente_id from public.enlace_acceso e
    join public.cliente c on c.id = e.cliente_id and c.eliminado_en is null
   where e.codigo = cliente_de_enlace.codigo and e.eliminado_en is null;
$$;
revoke execute on function public.cliente_de_enlace(text) from public, anon, authenticated;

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
    when exists (
      select 1 from public.solicitud_acceso s
       where lower(s.email) = lower(estado_pedir_acceso.email) and s.estado = 'aprobada'
         and s.cliente_id is not null and s.rol is not null and s.eliminado_en is null)
      then 'invitado'
    else 'sin_enlace'
  end;
$$;
revoke execute on function public.estado_pedir_acceso(text, text) from public;
grant execute on function public.estado_pedir_acceso(text, text) to anon, authenticated;

-- La solicitud de «Pide acceso»: pendiente, sin rol y con el cliente del enlace.
create or replace function public.pedir_acceso(codigo text, email text, nombre text) returns void
language plpgsql security definer
set search_path = public
as $$
declare
  cliente text := public.cliente_de_enlace(codigo);
  e text := lower(trim(coalesce(pedir_acceso.email, '')));
  n text := left(trim(coalesce(pedir_acceso.nombre, '')), 120);
begin
  if cliente is null then
    raise exception 'El enlace para pedir acceso no vale' using errcode = '22023';
  end if;
  if e !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' or n = '' then
    raise exception 'Faltan el email o el nombre' using errcode = '22023';
  end if;
  insert into public.solicitud_acceso (email, nombre, estado, cliente_id) values (e, n, 'pendiente', cliente);
end;
$$;
revoke execute on function public.pedir_acceso(text, text, text) from public;
grant execute on function public.pedir_acceso(text, text, text) to anon, authenticated;

-- anon y authenticated ya no insertan a mano: solo con pedir_acceso.
drop policy if exists solicitud_acceso_pedir on public.solicitud_acceso;
revoke insert on public.solicitud_acceso from anon, authenticated;

-- aprobar_solicitud (de 20261215000300_funciones.sql) + no cambiar el cliente que trae la solicitud.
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
  update public.solicitud_acceso
     set estado = 'aprobada', cliente_id = cliente, rol = aprobar_solicitud.rol, responsable_id = responsable
   where id = solicitud;
  select p.id into persona_existente from public.persona p where lower(p.email) = lower(fila.email);
  if persona_existente is not null then
    perform public.dar_membresia(persona_existente, cliente, rol, responsable);
  end if;
end;
$$;
