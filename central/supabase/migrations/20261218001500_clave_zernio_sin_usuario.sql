-- T6 · 7 (auditoría 16-dic, sección 3, «Conectar cuentas»): el usuario no conecta Zernio. guardar_clave_zernio solo
-- para el superadmin o quien tiene en algún cliente un rol que conecta cuentas (admin, director, admin de clippers o
-- clipper). Quien solo es «usuario» (o no tiene membresía activa) recibe 42501. Lo demás, como en
-- 20261215000300_funciones.sql.
-- Fuente de verdad: central/pruebas/seguridad.test.ts (bloque 7) y funciones.test.ts.

create or replace function public.guardar_clave_zernio(clave text) returns void
language plpgsql security definer
set search_path = public
as $$
declare
  yo uuid := auth.uid();
  secreto uuid;
begin
  if yo is null then
    raise exception 'Hace falta sesión' using errcode = '42501';
  end if;
  if not (public.es_superadmin() or exists (
    select 1 from public.membresia m join public.persona p on p.id = m.persona_id
     where m.persona_id = yo and m.eliminado_en is null and p.estado = 'activa' and p.eliminado_en is null
       and m.rol in ('admin', 'director', 'admin_clippers', 'clipper'))) then
    raise exception 'Tu rol no conecta cuentas de Zernio' using errcode = '42501';
  end if;
  if clave is null or length(trim(clave)) = 0 then
    raise exception 'La clave está vacía' using errcode = '22023';
  end if;
  select c.secreto_id into secreto from public.conexion_zernio c where c.persona_id = yo;
  if secreto is null then
    select s.id into secreto from vault.secrets s where s.name = 'zernio:' || yo::text;
  end if;
  if secreto is null then
    secreto := vault.create_secret(clave, 'zernio:' || yo::text, 'Clave de Zernio de la persona ' || yo::text);
  else
    perform vault.update_secret(secreto, clave);
  end if;
  insert into public.conexion_zernio (persona_id, secreto_id) values (yo, secreto)
  on conflict (persona_id) do update set secreto_id = excluded.secreto_id, eliminado_en = null;
end;
$$;
revoke execute on function public.guardar_clave_zernio(text) from public, anon;
grant execute on function public.guardar_clave_zernio(text) to authenticated;
