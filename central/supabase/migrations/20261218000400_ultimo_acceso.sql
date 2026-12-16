-- Central de Maestria Clips v2 · «Último acceso» de Equipo y roles (C4, pasada visual).
-- Fuente de verdad: central/pruebas/ultimo-acceso.test.ts.
--
-- ultimo_acceso(personas): el último inicio de sesión (auth.users.last_sign_in_at) de cada persona pedida que quien
-- llama puede leer, con la misma regla que la RLS de `persona` (persona_leer): ella misma, el superadmin a todas y
-- admin, director y admin de clippers a las personas de sus clientes. security definer porque auth.users no se lee
-- desde authenticated; no da nada más que la fecha.

create or replace function public.ultimo_acceso(personas uuid[])
returns table (persona_id uuid, ultimo_acceso timestamptz)
language sql stable security definer
set search_path = public
as $$
  select u.id, u.last_sign_in_at
    from auth.users u
   where u.id = any (ultimo_acceso.personas)
     and (
       u.id = auth.uid()
       or public.es_superadmin()
       or exists (
         select 1 from public.membresia m
          where m.persona_id = u.id
            and m.eliminado_en is null
            and public.rol_en(m.cliente_id) in ('admin', 'director', 'admin_clippers'))
     );
$$;

revoke execute on function public.ultimo_acceso(uuid[]) from public, anon;
grant execute on function public.ultimo_acceso(uuid[]) to authenticated;
