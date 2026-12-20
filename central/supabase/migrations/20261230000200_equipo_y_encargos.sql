-- Auditoría del modo central (docs/AUDITORIA-modo-central-2026-12-20.md), hallazgos 3, 4 y 10.
-- 3) dar_membresia: al reactivar a alguien quitado (o cambiarle el rol) vuelve con check (en_prueba = true). Si la fila
--    sigue viva y el rol no cambia, en_prueba se queda como estaba.
-- 4) dar_membresia: si la fila está viva, se queda su responsable (coalesce con el nuevo por si no tenía); si estaba
--    borrada, el de quien invita ahora. Lo demás, como en 20261216006100_equipo.sql.
-- 10a) encargo_ejecuta_vivo: no se crea un encargo para quien no tiene sitio vivo en el cliente (salvo el superadmin,
--    que no tiene membresías). Así aprobar_envio falla con error en vez de dejar un encargo que nadie publicará.
-- 10b) encargo_leer y encargo_estado exigen además tener rol en el cliente: un exmiembro no lee ni cambia sus encargos.
--    encargo_leer, como en 20261222000200_encargos_del_director.sql; encargo_estado, como en 20261215000200_rls.sql.
-- 10c) tomar_encargos (security definer, no pasa por la RLS) solo da los pendientes de clientes donde quien llama sigue
--    teniendo sitio, con el mismo criterio que 10a. Lo demás, como en 20261224000300_revision_endurecida.sql.
--    Los encargos que un exmiembro ya tenía en_curso se quedan como están: no los toca esta migración.
-- Fuente de verdad: central/pruebas/equipo-y-encargos.test.ts.
-- Para deshacerla: dar_membresia como en 20261216006100, las dos políticas como en esos archivos, tomar_encargos como en
--   20261224000300 y drop trigger encargo_ejecuta_vivo on public.encargo; drop function public.encargo_ejecuta_vivo().

create or replace function public.dar_membresia(persona uuid, cliente text, rol text, responsable uuid)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  actual text;
begin
  if auth.uid() is not null then
    select m.rol into actual from public.membresia m
     where m.persona_id = dar_membresia.persona and m.cliente_id = dar_membresia.cliente and m.eliminado_en is null;
    if actual is not null and actual <> dar_membresia.rol and not public.puede_dar_rol(dar_membresia.cliente, actual) then
      raise exception 'No puedes cambiar el rol de esta persona (%)', actual using errcode = '42501';
    end if;
  end if;
  insert into public.membresia (persona_id, cliente_id, rol, responsable_id)
  values (dar_membresia.persona, dar_membresia.cliente, dar_membresia.rol, dar_membresia.responsable)
  on conflict (persona_id, cliente_id) do update
    set rol = excluded.rol,
        en_prueba = case
          when public.membresia.eliminado_en is not null or public.membresia.rol <> excluded.rol then true
          else public.membresia.en_prueba
        end,
        responsable_id = case
          when public.membresia.eliminado_en is null then coalesce(public.membresia.responsable_id, excluded.responsable_id)
          else excluded.responsable_id
        end,
        eliminado_en = null;
  update public.persona p set estado = 'activa'
   where p.id = dar_membresia.persona and p.estado = 'pendiente';
end;
$$;
revoke execute on function public.dar_membresia(uuid, text, text, uuid) from public, anon, authenticated;

create or replace function public.encargo_ejecuta_vivo() returns trigger
language plpgsql security definer
set search_path = public
as $$
begin
  if not exists (
       select 1 from public.membresia m
        where m.persona_id = new.ejecuta and m.cliente_id = new.cliente_id and m.eliminado_en is null)
     and not exists (
       select 1 from public.persona p
        where p.id = new.ejecuta and p.es_superadmin and p.eliminado_en is null) then
    raise exception 'Quien ejecuta el encargo ya no está en este cliente' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke execute on function public.encargo_ejecuta_vivo() from public, anon, authenticated;
create trigger encargo_ejecuta_vivo before insert on public.encargo
  for each row execute function public.encargo_ejecuta_vivo();

drop policy if exists encargo_leer on public.encargo;
create policy encargo_leer on public.encargo for select to authenticated
using (
  public.rol_en(cliente_id) is not null
  and (pedido_por = auth.uid() or ejecuta = auth.uid() or public.rol_en(cliente_id) in ('superadmin', 'admin', 'director'))
);

drop policy if exists encargo_estado on public.encargo;
create policy encargo_estado on public.encargo for update to authenticated
using (ejecuta = auth.uid() and public.rol_en(cliente_id) is not null)
with check (ejecuta = auth.uid() and public.rol_en(cliente_id) is not null);

create or replace function public.tomar_encargos() returns setof public.encargo
language sql security definer
set search_path = public
as $$
  update public.encargo e
     set estado = 'en_curso'
   where e.id in (
     select x.id from public.encargo x
      where x.ejecuta = auth.uid() and x.estado = 'pendiente' and x.eliminado_en is null
        and (exists (select 1 from public.membresia m
                      where m.persona_id = x.ejecuta and m.cliente_id = x.cliente_id and m.eliminado_en is null)
             or exists (select 1 from public.persona p
                         where p.id = x.ejecuta and p.es_superadmin and p.eliminado_en is null))
      order by x.creado_en, x.id
      limit 1
      for update skip locked)
  returning e.*;
$$;
revoke execute on function public.tomar_encargos() from public, anon;
grant execute on function public.tomar_encargos() to authenticated;
