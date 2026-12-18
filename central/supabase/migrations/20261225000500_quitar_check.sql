-- Auditoría del plan v2 (18-dic), punto 13: «Quitar el check». Devuelve a un clipper a «en prueba» (sus publicaciones
-- vuelven a pasar por revisión). Lo puede hacer quien puede dar el check (puede_revisar), como dar_check.
-- Diseño: docs/superpowers/specs/2026-12-18-tanda2-app-design.md §10. Fuente de verdad: central/pruebas/revision.test.ts.
-- Para deshacerla: drop function public.quitar_check(uuid, text).

create or replace function public.quitar_check(persona uuid, cliente text) returns void
language plpgsql security definer
set search_path = public
as $$
begin
  if not public.puede_revisar(cliente) then
    raise exception 'No puedes quitar el check en este cliente' using errcode = '42501';
  end if;
  update public.membresia m
     set en_prueba = true
   where m.persona_id = quitar_check.persona and m.cliente_id = quitar_check.cliente
     and m.rol = 'clipper' and m.eliminado_en is null;
  if not found then
    raise exception 'Esa persona no es clipper de este cliente' using errcode = 'P0002';
  end if;
end;
$$;
revoke execute on function public.quitar_check(uuid, text) from public, anon;
grant execute on function public.quitar_check(uuid, text) to authenticated;
