-- T6 · 9 (V2-FR-043 y la aclaración del dueño: «la tarifa del mes, que queda fijada al cerrarlo; un cambio vale desde el
-- mes siguiente»). Antes, un cambio de tarifa_por_mil o de trials_cuentan_pago a mitad de mes valía para todo el mes
-- abierto.
--
-- tarifa_mes guarda lo que valía en un mes en el que se cambió algo: al primer cambio de un mes (UTC), un disparador de
-- ajuste_global apunta los valores de ANTES para ese mes; los nuevos valen desde el mes siguiente. Un segundo cambio
-- en el mismo mes no toca su fila. Solo cuenta el cambio de una persona (Ajustes globales, con sesión): uno sin sesión
-- (service_role o SQL directo, es decir, mantenimiento de quien administra el proyecto) vale al momento, como antes; así
-- se puede corregir un error del mes en curso. Lo que vale en el mes M (tarifa_del_mes):
--   la fila del primer mes >= M que tenga fila (desde M hasta ese cambio no hubo otro), o, si no hay, ajuste_global.
-- calcular_pagos usa la tarifa y trials_cuentan_pago del mes. También limita al admin de clippers a SUS clippers
-- (T6 · 3, ver 20261218001300_admin_clippers_sus_clippers.sql). Lo demás, como en 20261217000200_pagos_solo_feed.sql.
-- Fuente de verdad: central/pruebas/seguridad.test.ts (bloques 3 y 9) y pagos.test.ts.

create table public.tarifa_mes (
  mes date primary key check (extract(day from mes) = 1),
  tarifa_por_mil numeric not null check (tarifa_por_mil >= 0),
  trials_cuentan_pago boolean not null,
  creado_en timestamptz not null default now()
);
alter table public.tarifa_mes enable row level security;
revoke all on public.tarifa_mes from anon;
revoke insert, update, delete on public.tarifa_mes from authenticated;
create policy tarifa_mes_leer on public.tarifa_mes for select to authenticated using (true);

create or replace function public.apuntar_tarifa_mes() returns trigger
language plpgsql security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    return new;
  end if;
  if new.tarifa_por_mil is distinct from old.tarifa_por_mil
     or new.trials_cuentan_pago is distinct from old.trials_cuentan_pago then
    insert into public.tarifa_mes (mes, tarifa_por_mil, trials_cuentan_pago)
    values (date_trunc('month', now() at time zone 'UTC')::date, old.tarifa_por_mil, old.trials_cuentan_pago)
    on conflict (mes) do nothing;
  end if;
  return new;
end;
$$;
revoke execute on function public.apuntar_tarifa_mes() from public, anon, authenticated;

drop trigger if exists apuntar_tarifa_mes on public.ajuste_global;
create trigger apuntar_tarifa_mes
  after update on public.ajuste_global
  for each row execute function public.apuntar_tarifa_mes();

-- Lo que vale en un mes (cualquier día del mes vale).
create or replace function public.tarifa_del_mes(mes date)
returns table (tarifa_por_mil numeric, trials_cuentan_pago boolean)
language sql stable security definer
set search_path = public
as $$
  select coalesce(t.tarifa_por_mil, a.tarifa_por_mil), coalesce(t.trials_cuentan_pago, a.trials_cuentan_pago)
    from public.ajuste_global a
    left join lateral (
      select x.tarifa_por_mil, x.trials_cuentan_pago from public.tarifa_mes x
       where x.mes >= public.primer_dia(tarifa_del_mes.mes)
       order by x.mes limit 1) t on true
   where a.id = 'global';
$$;
revoke execute on function public.tarifa_del_mes(date) from public, anon;
grant execute on function public.tarifa_del_mes(date) to authenticated, service_role;

create or replace function public.calcular_pagos(mes date) returns void
language plpgsql volatile security definer
set search_path = public
as $$
#variable_conflict use_column
declare
  m date := public.primer_dia(mes);
  inicio timestamptz := (public.primer_dia(mes)::timestamp at time zone 'UTC');
  fin timestamptz := ((public.primer_dia(mes) + interval '1 month')::timestamp at time zone 'UTC');
  tarifa numeric;
  con_trials boolean;
  servicio boolean := public.llama_servicio();
  yo uuid := auth.uid();
begin
  if mes is null then
    raise exception 'Falta el mes' using errcode = '22023';
  end if;
  if not servicio and yo is null then
    raise exception 'Sin sesión' using errcode = '42501';
  end if;
  select t.tarifa_por_mil, t.trials_cuentan_pago into tarifa, con_trials from public.tarifa_del_mes(m) t;

  with alcance as (
    select c.id as cliente_id, public.rol_en(c.id) as rol
      from public.cliente c
     where c.eliminado_en is null
       and (servicio or public.rol_en(c.id) in ('superadmin', 'admin', 'director', 'admin_clippers', 'clipper'))
       and not exists (select 1 from public.pago_mes x
                        where x.cliente_id = c.id and x.mes = m and x.estado <> 'abierto')
  ),
  pubs as (
    select p.id, p.cliente_id, p.persona_id
      from public.publicacion p
      join alcance a on a.cliente_id = p.cliente_id
     where p.eliminado_en is null
       -- Solo feed, y trial si el ajuste DEL MES lo dice. Fijados y carruseles, nunca.
       and (p.tipo = 'feed' or (p.tipo = 'trial' and coalesce(con_trials, false)))
       -- El clipper, lo suyo; el admin de clippers, lo de sus clippers.
       and (servicio or a.rol not in ('clipper', 'admin_clippers') or public.ve_de_persona(p.cliente_id, p.persona_id))
       and (p.publicada_en is null or p.publicada_en < fin)
  ),
  ganadas as (
    select pb.cliente_id, pb.persona_id, pb.id,
           greatest(0,
             coalesce((select mt.vistas from public.metrica mt
                        where mt.publicacion_id = pb.id and mt.eliminado_en is null
                          and mt.leida_en >= inicio and mt.leida_en < fin
                        order by mt.leida_en desc limit 1), null)
             - coalesce((select mt.vistas from public.metrica mt
                          where mt.publicacion_id = pb.id and mt.eliminado_en is null
                            and mt.leida_en < inicio
                          order by mt.leida_en desc limit 1), 0)) as vistas,
           exists (select 1 from public.publicacion q where q.id = pb.id
                    and q.publicada_en >= inicio and q.publicada_en < fin) as del_mes
      from pubs pb
  ),
  totales as (
    select cliente_id, persona_id,
           coalesce(sum(vistas), 0)::bigint as vistas,
           count(*) filter (where del_mes)::int as publicaciones
      from ganadas
     group by cliente_id, persona_id
  )
  insert into public.pago_mes as pm (cliente_id, clipper_id, mes, vistas, publicaciones, tarifa_por_mil, importe, estado)
  select t.cliente_id, t.persona_id, m, t.vistas, t.publicaciones, tarifa,
         round(t.vistas * tarifa / 1000.0, 2), 'abierto'
    from totales t
  on conflict (cliente_id, clipper_id, mes) do update
     set vistas = excluded.vistas,
         publicaciones = excluded.publicaciones,
         tarifa_por_mil = excluded.tarifa_por_mil,
         importe = excluded.importe
   where pm.estado = 'abierto';
end;
$$;
revoke all on function public.calcular_pagos(date) from public, anon;
grant execute on function public.calcular_pagos(date) to authenticated, service_role;
