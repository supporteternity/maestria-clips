-- T6 · 6 (auditoría 16-dic, sección 2, FR-012): un director o admin de clippers solo ve y rechaza las solicitudes de
-- SUS clientes. Una fila con cliente_id (invitación a un email sin cuenta, o solicitud ya aprobada o rechazada en un
-- cliente) la ven y la rechazan solo el superadmin y quien gestiona ese cliente (admin, director, admin de clippers).
-- Una «Pide acceso» pendiente no lleva cliente (anon solo da email y nombre): sigue como antes, la ve y la rechaza
-- quien gestiona algún cliente. A qué cliente pertenece una solicitud sin cliente es una decisión de producto
-- pendiente (ver el informe de T6).
-- Fuente de verdad: central/pruebas/seguridad.test.ts (bloque 6) y equipo.test.ts.

-- ¿Gestiona quien llama algún cliente (admin, director o admin de clippers, persona activa)?
create or replace function public.gestiona_algun_cliente() returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (
    select 1 from public.membresia m join public.persona p on p.id = m.persona_id
     where m.persona_id = auth.uid() and m.eliminado_en is null and p.estado = 'activa' and p.eliminado_en is null
       and m.rol in ('admin', 'director', 'admin_clippers'));
$$;
revoke execute on function public.gestiona_algun_cliente() from public, anon;
grant execute on function public.gestiona_algun_cliente() to authenticated;

-- ¿Puede quien llama ver y rechazar esa solicitud (por su cliente)?
create or replace function public.gestiona_solicitud(cliente text) returns boolean
language sql stable security definer
set search_path = public
as $$
  select public.es_superadmin()
      or case when cliente is null then public.gestiona_algun_cliente()
              else coalesce(public.rol_en(cliente) in ('admin', 'director', 'admin_clippers'), false) end;
$$;
revoke execute on function public.gestiona_solicitud(text) from public, anon;
grant execute on function public.gestiona_solicitud(text) to authenticated;

drop policy if exists solicitud_acceso_leer on public.solicitud_acceso;
create policy solicitud_acceso_leer on public.solicitud_acceso for select to authenticated
using (public.gestiona_solicitud(cliente_id));

create or replace function public.rechazar_solicitud(solicitud text) returns void
language plpgsql security definer
set search_path = public
as $$
declare
  fila public.solicitud_acceso;
begin
  if not (public.es_superadmin() or public.gestiona_algun_cliente()) then
    raise exception 'No puedes rechazar solicitudes' using errcode = '42501';
  end if;
  select * into fila from public.solicitud_acceso s where s.id = solicitud and s.eliminado_en is null for update;
  if not found then
    raise exception 'Solicitud no encontrada' using errcode = 'P0002';
  end if;
  if not public.gestiona_solicitud(fila.cliente_id) then
    raise exception 'Esta solicitud es de un cliente que no gestionas' using errcode = '42501';
  end if;
  if fila.estado <> 'pendiente' then
    raise exception 'La solicitud ya está %', fila.estado using errcode = '22023';
  end if;
  update public.solicitud_acceso set estado = 'rechazada' where id = solicitud;
end;
$$;
revoke execute on function public.rechazar_solicitud(text) from public, anon;
grant execute on function public.rechazar_solicitud(text) to authenticated;
