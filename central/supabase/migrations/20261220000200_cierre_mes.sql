-- C7 (auditoría 16-dic tarde, §9): cierre automático del mes y lecturas tardías.
-- Diseño: docs/superpowers/specs/2026-12-16-cierre-mes-y-cuentas-activas-design.md.
-- Fuente de verdad: central/pruebas/cierre-mes.test.ts y pagos.test.ts.
--
-- · mes_cerrado (cliente, mes): lo apunta cerrar_mes para cada cliente de su alcance, tenga pagos o no.
-- · metrica.mes_pago: el mes en el que se paga una lectura. Lo pone un disparador: el mes de leida_en, salvo que ese mes
--   ya esté cerrado para el cliente; entonces, el mes en curso (UTC) en el que llega. Así una lectura tardía cuenta en el
--   mes en que se lee: no se pierde (antes era la base del mes siguiente) ni se paga dos veces (el mes cerrado no cambia).
-- · calcular_pagos: ganado(M) = última lectura (por leida_en) con mes_pago <= M − última con mes_pago < M, nunca < 0.
--   Sin lecturas tardías da lo mismo que antes. Redefine su última definición (20261218001800_recuentos_solo_publicadas.sql,
--   con la tarifa del mes de 001700): solo cambian el CTE «ganadas» (mes_pago en vez de leida_en) y «alcance» (fuera
--   los clientes con el mes en mes_cerrado).
-- · cerrar_mes: además apunta mes_cerrado. Redefine la de 20261216006700_pagos.sql; lo demás no cambia.
-- · cerrar_mes_anterior(hoy): la llama pg_cron el día 1 a las 03:30 UTC («cerrar-mes») y cierra el mes anterior.
-- Lo que se ve en Inicio (ganado_en, kpis, metricas_por) sigue con leida_en: cuándo se vieron, no cuándo se pagan.

create table public.mes_cerrado (
  cliente_id text not null references public.cliente (id) on delete cascade,
  mes date not null check (extract(day from mes) = 1),
  cerrado_en timestamptz not null default now(),
  primary key (cliente_id, mes)
);
alter table public.mes_cerrado enable row level security;
-- Solo el servidor: funciones security definer y service_role.
revoke all on public.mes_cerrado from anon, authenticated;

-- Los meses que ya estaban cerrados (con alguna fila cerrada o pagada).
insert into public.mes_cerrado (cliente_id, mes, cerrado_en)
select pm.cliente_id, pm.mes, coalesce(min(pm.cerrado_en), now())
  from public.pago_mes pm
 where pm.estado <> 'abierto'
 group by pm.cliente_id, pm.mes
on conflict do nothing;

alter table public.metrica add column mes_pago date null;
update public.metrica set mes_pago = date_trunc('month', leida_en at time zone 'UTC')::date;
alter table public.metrica
  alter column mes_pago set not null,
  add constraint metrica_mes_pago_ok check (extract(day from mes_pago) = 1);
create index metrica_mes_pago on public.metrica (publicacion_id, mes_pago, leida_en);

-- El mes en el que se paga una lectura. Al insertar, y al cambiar leida_en; si no, conserva el que tenía (nadie lo
-- mueve a mano y un reintento con los mismos datos no la cambia de mes).
create or replace function public.poner_mes_pago() returns trigger
language plpgsql security definer
set search_path = public
as $$
declare
  m date;
begin
  if tg_op = 'UPDATE' and new.leida_en is not distinct from old.leida_en then
    new.mes_pago := old.mes_pago;
    return new;
  end if;
  m := date_trunc('month', new.leida_en at time zone 'UTC')::date;
  if exists (select 1 from public.mes_cerrado mc
               join public.publicacion p on p.cliente_id = mc.cliente_id
              where p.id = new.publicacion_id and mc.mes = m) then
    m := greatest(m, date_trunc('month', now() at time zone 'UTC')::date);
  end if;
  new.mes_pago := m;
  return new;
end;
$$;
revoke execute on function public.poner_mes_pago() from public, anon, authenticated;

drop trigger if exists poner_mes_pago on public.metrica;
create trigger poner_mes_pago
  before insert or update on public.metrica
  for each row execute function public.poner_mes_pago();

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
       -- Un mes cerrado no se toca, aunque el cliente no tuviera pagos al cerrarlo.
       and not exists (select 1 from public.mes_cerrado mc where mc.cliente_id = c.id and mc.mes = m)
  ),
  pubs as (
    select p.id, p.cliente_id, p.persona_id
      from public.publicacion p
      join alcance a on a.cliente_id = p.cliente_id
     where p.eliminado_en is null
       -- Solo lo publicado: una programada (pendiente con su hora) o una fallida no se paga ni se cuenta.
       and p.estado = 'publicada'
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
                          and mt.mes_pago <= m
                        order by mt.leida_en desc limit 1), null)
             - coalesce((select mt.vistas from public.metrica mt
                          where mt.publicacion_id = pb.id and mt.eliminado_en is null
                            and mt.mes_pago < m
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
create or replace function public.cerrar_mes(mes date) returns void
language plpgsql volatile security definer
set search_path = public
as $$
#variable_conflict use_column
declare
  m date := public.primer_dia(mes);
begin
  if mes is null or m >= date_trunc('month', now() at time zone 'UTC')::date then
    raise exception 'Solo se cierra un mes que ya ha acabado' using errcode = '22023';
  end if;
  if not public.llama_servicio() and not exists (
    select 1 from public.cliente c where c.eliminado_en is null and public.rol_en(c.id) in ('superadmin', 'admin')
  ) then
    raise exception 'Solo superadmin o admin cierran un mes' using errcode = '42501';
  end if;
  perform public.calcular_pagos(m);
  update public.pago_mes pm
     set estado = 'cerrado', cerrado_en = now()
   where pm.mes = m and pm.estado = 'abierto'
     and (public.llama_servicio() or public.rol_en(pm.cliente_id) in ('superadmin', 'admin'));
  -- C7: el cierre queda apuntado por cliente, también donde no había pagos.
  insert into public.mes_cerrado (cliente_id, mes)
  select c.id, m from public.cliente c
   where c.eliminado_en is null
     and (public.llama_servicio() or public.rol_en(c.id) in ('superadmin', 'admin'))
  on conflict do nothing;
end;
$$;

-- Lo que ejecuta pg_cron (como postgres, sin JWT): cierra el mes anterior al de `hoy` (UTC) en todos los clientes.
-- cerrar_mes y calcular_pagos piden el servicio: se fija el rol solo dentro de esta transacción.
create or replace function public.cerrar_mes_anterior(hoy timestamptz default now()) returns date
language plpgsql volatile security definer
set search_path = public
as $$
declare
  m date := (date_trunc('month', coalesce(hoy, now()) at time zone 'UTC') - interval '1 month')::date;
begin
  perform set_config('request.jwt.claim.role', 'service_role', true);
  perform public.cerrar_mes(m);
  return m;
end;
$$;
revoke execute on function public.cerrar_mes_anterior(timestamptz) from public, anon, authenticated;
grant execute on function public.cerrar_mes_anterior(timestamptz) to service_role;

revoke all on function public.calcular_pagos(date) from public, anon;
revoke all on function public.cerrar_mes(date) from public, anon;
grant execute on function public.calcular_pagos(date) to authenticated, service_role;
grant execute on function public.cerrar_mes(date) to authenticated, service_role;

-- El día 1 de cada mes a las 03:30 UTC (lejos de metricas-hora, que va en punto). Mismo nombre = actualiza, no duplica.
select cron.schedule('cerrar-mes', '30 3 1 * *', 'select public.cerrar_mes_anterior()');
