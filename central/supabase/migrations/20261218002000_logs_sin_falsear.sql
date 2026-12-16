-- Logs que no se pueden falsear (auditoría del 16-dic, hallazgo nuevo). Antes, actividad_crear y error_app_crear
-- (20261215000200_rls.sql) solo pedían persona_id = auth.uid(): una persona con sesión podía escribir una línea en un
-- cliente donde no está, decir que tenía otro rol (superadmin, admin…) y firmarla con el nombre de una clave del MCP.
--
-- Quién escribe estas tablas hoy (git grep):
--   · la app, con la sesión de la persona: la bandeja sube actividad (registro.ts: cliente_id = la marca, persona_id,
--     rol, quien = persona | claude_mcp | claude_cli | sistema, tipo, donde, resultado, detalle) y error_app (cliente_id,
--     persona_id, sitio, texto, codigo, arreglado_en), con upsert «on conflict do nothing»;
--   · el MCP (functions/mcp/almacen.ts) y metricas-hora (central-rest.ts), con service_role: actividad con rol, quien y
--     clave_nombre; error_app de la lectura horaria.
--
-- Ahora, solo para el rol `authenticated` (service_role y las funciones security definer pasan igual que antes):
--   1) cliente_id, si no es null, es uno donde quien escribe tiene membresía viva o es superadmin (rol_en no es null).
--   2) actividad.rol lo pone el servidor: rol_en(cliente_id); sin cliente, 'superadmin' si lo es y si no null. Lo que
--      mande el cliente se ignora (la app mandaba su rol local, que en modo central es el mismo).
--   3) actividad.clave_nombre solo lo pone service_role (el MCP con la clave usada): con sesión se queda en null.
--   4) actividad.quien es el CANAL (persona, claude_mcp, claude_cli o sistema), no un nombre: el servidor no lo puede
--      deducir de auth.uid() (la app sabe si la llamada vino del CLI o de su MCP local), así que se respeta si es uno de
--      esos cuatro y si no queda en 'persona'. Quién es de verdad lo dice persona_id, que ya obliga la política.
--   error_app no tiene columnas de rol ni de autor (solo persona_id, que ya obliga la política): basta el punto 1.
-- Fuente de verdad: central/pruebas/logs-sin-falsear.test.ts.

drop policy if exists actividad_crear on public.actividad;
create policy actividad_crear on public.actividad for insert to authenticated
with check (persona_id = auth.uid() and (cliente_id is null or public.rol_en(cliente_id) is not null));

drop policy if exists error_app_crear on public.error_app;
create policy error_app_crear on public.error_app for insert to authenticated
with check (persona_id = auth.uid() and (cliente_id is null or public.rol_en(cliente_id) is not null));

create or replace function public.actividad_fijar_autor() returns trigger
language plpgsql
set search_path = public
as $$
begin
  if current_user <> 'authenticated' then
    return new;
  end if;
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
end;
$$;
revoke execute on function public.actividad_fijar_autor() from public, anon, authenticated;

drop trigger if exists actividad_fijar_autor on public.actividad;
create trigger actividad_fijar_autor
  before insert on public.actividad
  for each row execute function public.actividad_fijar_autor();
