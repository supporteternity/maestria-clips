-- Auditoría del plan v2 (18-dic), punto 11, decisión del dueño (cambia DECISIONES 2.3): estado_pedir_acceso ya no dice
-- si un email tiene una invitación por email sin abrir. Solo devuelve con_enlace o sin_enlace. Con esa invitación da
-- sin_enlace (la app no debe crear la cuenta en Auth: sin confirmación de email abriría sesión en la invitada), y sin
-- código cualquier email da sin_enlace. Queda una diferencia para quien tiene un enlace válido de un cliente.
-- Diseño: docs/superpowers/specs/2026-12-18-tanda1-dinero-seguridad-design.md §5.
-- Fuente de verdad: central/pruebas/pedir-acceso-enlace.test.ts.
-- Para deshacerla: estado_pedir_acceso como en 20261224000200.

create or replace function public.estado_pedir_acceso(email text, codigo text) returns text
language sql stable security definer
set search_path = public
as $$
  select case
    when codigo is null or public.cliente_de_enlace(codigo) is null then 'sin_enlace'
    when exists (
      select 1 from auth.users u
       where lower(u.email) = lower(estado_pedir_acceso.email)
         and u.invited_at is not null and coalesce(u.encrypted_password, '') = '')
      then 'sin_enlace'
    else 'con_enlace'
  end;
$$;
