-- Auditoría del plan v2 (18-dic), S2-2: un clipper podía crear una cuenta_social del cliente con el id de Zernio de su
-- cuenta personal (o rellenar uno vacío) y cobrar lo que publicara allí. Ahora el clipper no pone ni cambia
-- zernio_cuenta_id, ni al crear ni al modificar: lo pone dirección (y admin de clippers, como hasta ahora).
-- Diseño: docs/superpowers/specs/2026-12-18-tanda1-dinero-seguridad-design.md §1.
-- Fuente de verdad: central/pruebas/publicacion-verificada.test.ts.
-- Para deshacerla: cuenta_social_proteger y su disparador (solo before update) como en 20261224000100.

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
  return new;
end;
$$;
revoke execute on function public.cuenta_social_proteger() from public, anon, authenticated;

drop trigger cuenta_social_proteger on public.cuenta_social;
create trigger cuenta_social_proteger
  before insert or update on public.cuenta_social
  for each row execute function public.cuenta_social_proteger();
