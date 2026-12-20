-- Metas por cuenta en el central (decisión del dueño 19-dic, opción A: el «Inicio nuevo» también en modo central).
-- Como la app local (migraciones/0037_metas_cuenta.sql): Reels normales y Trial Reels al día por cuenta, enteros 0–50 o
-- null (sin meta). Las leen los que ven la cuenta (cuenta_social_leer, sin cambios). Las cambian solo el superadmin y el
-- admin o director del cliente: el admin de clippers y el clipper siguen editando la cuenta (cuenta_social_editar), pero
-- cuenta_social_proteger les rechaza tocar las metas (42501). Lo demás del trigger, como en 20261227000200.
-- publicaciones_hoy_cuentas: lo publicado HOY (zona de quien mira) por TODO el equipo en las cuentas que quien llama
-- ve, sin carruseles ni fijados, para el cumplimiento de las metas.
-- Fuente de verdad: central/pruebas/meta-cuenta.test.ts.
-- Para deshacerla: quitar las dos columnas y la función, y cuenta_social_proteger como en 20261227000200.

alter table public.cuenta_social
  add column meta_reels_dia int null constraint cuenta_social_meta_reels_ok check (meta_reels_dia between 0 and 50),
  add column meta_trials_dia int null constraint cuenta_social_meta_trials_ok check (meta_trials_dia between 0 and 50);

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
  if current_user = 'authenticated'
     and coalesce(public.rol_en(new.cliente_id), '') not in ('superadmin', 'admin', 'director')
     and (new.meta_reels_dia is distinct from (case when tg_op = 'UPDATE' then old.meta_reels_dia end)
          or new.meta_trials_dia is distinct from (case when tg_op = 'UPDATE' then old.meta_trials_dia end)) then
    raise exception 'Las metas de la cuenta las pone el admin o el director' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke execute on function public.cuenta_social_proteger() from public, anon, authenticated;

create or replace function public.publicaciones_hoy_cuentas(cliente text, zona text default 'UTC')
returns table (id text, cuenta_social_id text, tipo text, publicada_en timestamptz)
language plpgsql stable security definer
set search_path = public
as $$
declare
  z text := coalesce(nullif(zona, ''), 'UTC');
begin
  if not exists (select 1 from pg_timezone_names where name = z) then
    z := 'UTC';
  end if;
  return query
  select p.id, p.cuenta_social_id, p.tipo, coalesce(p.publicada_en, p.creado_en)
    from public.publicacion p
    join public.cuenta_social c on c.id = p.cuenta_social_id
   where p.cliente_id = publicaciones_hoy_cuentas.cliente and c.cliente_id = publicaciones_hoy_cuentas.cliente
     and p.eliminado_en is null and c.eliminado_en is null
     and p.estado = 'publicada' and p.tipo in ('trial', 'feed')
     and (coalesce(p.publicada_en, p.creado_en) at time zone z)::date = (now() at time zone z)::date
     -- Solo las cuentas que quien llama ve (como cuenta_social_leer).
     and (public.ve_todo_el_cliente(c.cliente_id)
          or (public.rol_en(c.cliente_id) = 'clipper' and (c.clipper_id = auth.uid() or c.compartida)))
   order by 4;
end;
$$;
revoke all on function public.publicaciones_hoy_cuentas(text, text) from public, anon;
grant execute on function public.publicaciones_hoy_cuentas(text, text) to authenticated;
