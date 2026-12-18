-- Revisión de la tanda 1 (18-dic), S2-2 por otra vía: un clipper que lo es en dos clientes movía su cuenta (con el id
-- de Zernio que puso la dirección del primero) al segundo, o le cambiaba la red, y el segundo pagaba publicaciones en
-- una cuenta que su dirección nunca dio de alta. Ahora, si es clipper en el cliente de antes o en el nuevo, no cambia
-- cliente_id ni red. Lo de zernio_cuenta_id (20261225000100) sigue igual; dirección, el servicio y las funciones
-- security definer, también.
-- Diseño: docs/superpowers/specs/2026-12-18-arreglos-tanda1-cuenta-design.md.
-- Fuente de verdad: central/pruebas/publicacion-verificada.test.ts.
-- Para deshacerla: cuenta_social_proteger como en 20261225000100.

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
     and (new.cliente_id is distinct from old.cliente_id or new.red is distinct from old.red)
     and 'clipper' in (public.rol_en(old.cliente_id), public.rol_en(new.cliente_id)) then
    raise exception 'El cliente y la red de esta cuenta los cambia dirección' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke execute on function public.cuenta_social_proteger() from public, anon, authenticated;
