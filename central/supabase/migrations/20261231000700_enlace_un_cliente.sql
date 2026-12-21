-- Opción a del dueño (21-dic): el enlace de invitación copiado (función invitar, modo enlace, sin SMTP) solo da el
-- cliente para el que se sacó. Abrir ese enlace confirma el email, y membresias_invitadas (20261224000200) daba TODAS
-- las invitaciones vivas de ese email: si otro cliente invitaba entre sacar el enlace y abrirlo, quien lo abriera entraba
-- también ahí (revisión del 21-dic). La función ya no da enlace si hay invitaciones de otros clientes al sacarlo; esto
-- cierra el hueco de después.
-- · enlace_invitacion: el cliente del último enlace sacado para ese email. Lo escribe solo la función invitar (clave de
--   servicio) antes de pedir el enlace a Auth; nadie más lo lee ni lo escribe.
-- · membresias_invitadas: si hay apunte, solo convierte las invitaciones de ese cliente y gasta el apunte. Las de otros
--   clientes se quedan guardadas: si de verdad es esa persona, ese cliente la vuelve a invitar y entra al momento.
-- Fuente de verdad: central/pruebas/enlace-un-cliente.test.ts.
-- Para deshacerla: membresias_invitadas como en 20261224000200 y drop table public.enlace_invitacion.

create table public.enlace_invitacion (
  email text primary key check (email = lower(email)),
  cliente_id text not null references public.cliente (id) on delete cascade,
  creado_en timestamptz not null default now()
);
alter table public.enlace_invitacion enable row level security;
revoke all on table public.enlace_invitacion from public, anon, authenticated;
grant select, insert, update, delete on table public.enlace_invitacion to service_role;

create or replace function public.membresias_invitadas(persona uuid, email text) returns void
language plpgsql security definer
set search_path = public
as $$
declare
  s record;
  solo text;
begin
  delete from public.enlace_invitacion e where e.email = lower(membresias_invitadas.email) returning e.cliente_id into solo;
  for s in
    select * from public.solicitud_acceso x
     where lower(x.email) = lower(membresias_invitadas.email) and x.estado = 'aprobada'
       and x.cliente_id is not null and x.rol is not null and x.eliminado_en is null
       and x.creado_en > now() - interval '14 days'
       and (solo is null or x.cliente_id = solo)
  loop
    perform public.dar_membresia(membresias_invitadas.persona, s.cliente_id, s.rol, s.responsable_id);
  end loop;
end;
$$;
revoke execute on function public.membresias_invitadas(uuid, text) from public, anon, authenticated;
