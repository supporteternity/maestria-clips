-- C6 (auditoría v2 de la tarde, §9): Errores con Rol y Quién, como Logs. `error_app` solo tenía persona_id: la pantalla
-- Errores del modo central no podía decir con qué rol ni por qué canal (persona, Claude por CLI o MCP, sistema) salió
-- el error. Se añaden las mismas columnas que `actividad` (rol, quien, clave_nombre) y se fijan en el servidor con el
-- mismo criterio que 20261218002000_logs_sin_falsear.sql (C1):
--   · con sesión (authenticated): rol = rol_en(cliente_id); sin cliente, 'superadmin' si lo es y si no null.
--     clave_nombre = null. quien se respeta si es un canal conocido (persona, claude_mcp, claude_cli, sistema) y si no
--     queda en 'persona'. La política error_app_crear (C1) ya obliga persona_id = auth.uid() y un cliente propio.
--   · service_role (el MCP, metricas-hora): se respeta lo que manda; sin quien, 'sistema'; sin rol, el que tiene
--     persona_id en ese cliente (superadmin, o su membresía viva), para que la lectura horaria también diga el rol.
-- Con sesión no se pueden cambiar después: authenticated solo tiene update (arreglado_en) (20261215000200_rls.sql).
-- Las filas que ya había: quien = 'sistema' si las escribió metricas-hora y si no 'persona'; rol, el de su persona.
-- Fuente de verdad: central/pruebas/errores-rol-quien.test.ts.

alter table public.error_app
  add column if not exists rol text null,
  add column if not exists quien text null,
  add column if not exists clave_nombre text null;

-- El rol que tiene una persona en un cliente (lo mismo que rol_en, pero de otra persona). Solo para el disparador y el
-- relleno de abajo: con sesión no se puede llamar (diría el rol de otros); service_role sí, porque el disparador corre
-- con su usuario cuando escriben el MCP o metricas-hora.
create or replace function public.rol_de_persona(persona uuid, cliente text) returns text
language sql stable security definer
set search_path = public
as $$
  select case
    when exists (select 1 from public.persona p
                  where p.id = rol_de_persona.persona and p.es_superadmin and p.estado = 'activa' and p.eliminado_en is null)
      then 'superadmin'
    when rol_de_persona.cliente is null then null
    else (
      select m.rol from public.membresia m
        join public.persona p on p.id = m.persona_id
       where m.persona_id = rol_de_persona.persona
         and m.cliente_id = rol_de_persona.cliente
         and m.eliminado_en is null
         and p.estado = 'activa'
         and p.eliminado_en is null
       limit 1)
  end;
$$;
revoke execute on function public.rol_de_persona(uuid, text) from public, anon, authenticated;
grant execute on function public.rol_de_persona(uuid, text) to service_role;

update public.error_app
   set quien = case when sitio = 'metricas-hora' then 'sistema' else 'persona' end,
       rol = case when persona_id is null then null else public.rol_de_persona(persona_id, cliente_id) end
 where quien is null;

alter table public.error_app alter column quien set not null;
alter table public.error_app
  add constraint error_app_quien_canal check (quien in ('persona', 'claude_mcp', 'claude_cli', 'sistema'));

create or replace function public.error_app_fijar_autor() returns trigger
language plpgsql
set search_path = public
as $$
begin
  if current_user = 'authenticated' then
    new.rol := case
      when new.cliente_id is not null then public.rol_en(new.cliente_id)
      when public.es_superadmin() then 'superadmin'
      else null
    end;
    new.clave_nombre := null;
    if new.quien is null or new.quien not in ('persona', 'claude_mcp', 'claude_cli', 'sistema') then
      new.quien := 'persona';
    end if;
    return new;
  end if;
  if new.quien is null then
    new.quien := 'sistema';
  end if;
  if new.rol is null and new.persona_id is not null then
    new.rol := public.rol_de_persona(new.persona_id, new.cliente_id);
  end if;
  return new;
end;
$$;
revoke execute on function public.error_app_fijar_autor() from public, anon, authenticated;

drop trigger if exists error_app_fijar_autor on public.error_app;
create trigger error_app_fijar_autor
  before insert on public.error_app
  for each row execute function public.error_app_fijar_autor();
