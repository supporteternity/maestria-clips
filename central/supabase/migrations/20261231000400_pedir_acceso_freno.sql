-- B4 (auditoría 20-dic, §6): pedir_acceso se puede llamar sin sesión (anon) y no tenía freno: con un enlace se
-- llenaba solicitud_acceso sin límite. Ahora:
-- · Tope: 20 solicitudes por cliente en las últimas 24 h (de cualquier estado). Pasado el tope, error 22023 con un
--   mensaje claro, el mismo para cualquier email: se mira ANTES que la repetida, para no decir si un email ya pidió.
-- · Repetida: si ya hay una pendiente con el mismo email en el mismo cliente, no inserta otra y responde igual que
--   si la hubiera creado (no es un oráculo de qué emails han pedido acceso).
-- · Un candado por cliente (pg_advisory_xact_lock) para que dos llamadas a la vez no se salten el tope.
-- Redefine pedir_acceso de 20261219000100_pedir_acceso_con_enlace.sql (el resto, igual); para deshacerla, esa versión.
-- Fuente de verdad: central/pruebas/pedir-acceso-enlace.test.ts.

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
  perform pg_advisory_xact_lock(hashtext('pedir_acceso:' || cliente));
  if (select count(*) from public.solicitud_acceso s
       where s.cliente_id = cliente and s.creado_en > now() - interval '24 hours') >= 20 then
    raise exception 'Hoy ya hay demasiadas solicitudes con este enlace. Prueba mañana o pide a quien te lo dio que te invite.'
      using errcode = '22023';
  end if;
  if exists (select 1 from public.solicitud_acceso s
              where s.cliente_id = cliente and lower(s.email) = e and s.estado = 'pendiente' and s.eliminado_en is null) then
    return;
  end if;
  insert into public.solicitud_acceso (email, nombre, estado, cliente_id) values (e, n, 'pendiente', cliente);
end;
$$;
revoke execute on function public.pedir_acceso(text, text, text) from public;
grant execute on function public.pedir_acceso(text, text, text) to anon, authenticated;
