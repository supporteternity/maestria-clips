-- Meta por persona (diseño 2026-12-19, decisión del dueño): una meta diaria propia (clips y Trial Reels) que pisa a la
-- global de ajuste_global en metas_hoy; un campo null usa el de la global. Es de la persona, en todos sus clientes.
-- La fijan el superadmin, el admin o director de un cliente donde la persona es clipper y el admin de clippers para los
-- clippers que tiene a su cargo (responsable_id). Nadie la suya. Solo se escribe con fijar_meta_persona.
-- Fuente de verdad: central/pruebas/meta-persona.test.ts.

create table public.meta_persona (
  persona_id uuid primary key references public.persona (id) on delete cascade,
  meta_clips_dia int null check (meta_clips_dia between 0 and 1000),
  meta_trials_dia int null check (meta_trials_dia between 0 and 1000),
  actualizado_por uuid null references public.persona (id) on delete set null,
  actualizado_en timestamptz not null default now()
);

-- ¿Quien llama puede fijar la meta de esta persona? (nunca la suya)
create or replace function public.puede_fijar_meta(persona uuid) returns boolean
language sql stable security definer
set search_path = public
as $$
  select persona is distinct from auth.uid() and (
    public.es_superadmin()
    or exists (select 1 from public.membresia m
                where m.persona_id = puede_fijar_meta.persona and m.rol = 'clipper' and m.eliminado_en is null
                  and (public.rol_en(m.cliente_id) in ('admin', 'director')
                       or (public.rol_en(m.cliente_id) = 'admin_clippers' and m.responsable_id = auth.uid())))
  );
$$;
revoke execute on function public.puede_fijar_meta(uuid) from public, anon;
grant execute on function public.puede_fijar_meta(uuid) to authenticated;

alter table public.meta_persona enable row level security;
revoke all on public.meta_persona from anon;
revoke insert, update, delete on public.meta_persona from authenticated;
-- La lee la propia persona y quien puede fijarla.
create policy meta_persona_leer on public.meta_persona for select to authenticated
using (persona_id = auth.uid() or public.puede_fijar_meta(persona_id));

create or replace function public.fijar_meta_persona(persona uuid, clips int, trials int) returns void
language plpgsql volatile security definer
set search_path = public
as $$
begin
  if not public.puede_fijar_meta(persona) then
    raise exception 'No puedes fijar la meta de esa persona' using errcode = '42501';
  end if;
  if (clips is not null and clips not between 0 and 1000) or (trials is not null and trials not between 0 and 1000) then
    raise exception 'La meta va de 0 a 1000 al día' using errcode = '22023';
  end if;
  if clips is null and trials is null then
    delete from public.meta_persona where persona_id = fijar_meta_persona.persona;
    return;
  end if;
  insert into public.meta_persona (persona_id, meta_clips_dia, meta_trials_dia, actualizado_por, actualizado_en)
  values (persona, clips, trials, auth.uid(), now())
  on conflict (persona_id) do update
    set meta_clips_dia = excluded.meta_clips_dia, meta_trials_dia = excluded.meta_trials_dia,
        actualizado_por = excluded.actualizado_por, actualizado_en = excluded.actualizado_en;
end;
$$;
revoke all on function public.fijar_meta_persona(uuid, int, int) from public, anon;
grant execute on function public.fijar_meta_persona(uuid, int, int) to authenticated;

-- metas_hoy: la de 20261218001800_recuentos_solo_publicadas.sql; la meta propia pisa a la global campo a campo.
create or replace function public.metas_hoy(persona uuid, zona text default 'UTC')
returns table (clips int, trials int, meta_clips int, meta_trials int)
language plpgsql stable security definer
set search_path = public
as $$
declare
  z text := coalesce(nullif(zona, ''), 'UTC');
  dia date;
begin
  if not exists (select 1 from pg_timezone_names where name = z) then
    z := 'UTC';
  end if;
  if not (
    public.llama_servicio()
    or persona = auth.uid()
    or public.es_superadmin()
    or exists (select 1 from public.membresia m
                where m.persona_id = metas_hoy.persona and m.eliminado_en is null
                  and (public.rol_en(m.cliente_id) in ('admin', 'director')
                       or (public.rol_en(m.cliente_id) = 'admin_clippers' and m.rol = 'clipper'
                           and m.responsable_id = auth.uid())))
  ) then
    raise exception 'No puedes ver las metas de esa persona' using errcode = '42501';
  end if;
  dia := (now() at time zone z)::date;
  return query
  select
    (select count(distinct e.clip_id)::int from public.evento_clip e
      where e.persona_id = metas_hoy.persona and e.tipo = 'editado' and e.eliminado_en is null
        and (e.ocurrido_en at time zone z)::date = dia),
    (select count(*)::int from public.publicacion p
      where p.persona_id = metas_hoy.persona and p.tipo = 'trial' and p.eliminado_en is null
        and p.estado = 'publicada'
        and (coalesce(p.publicada_en, p.creado_en) at time zone z)::date = dia),
    coalesce(mp.meta_clips_dia, a.meta_clips_dia), coalesce(mp.meta_trials_dia, a.meta_trials_dia)
  from public.ajuste_global a
  left join public.meta_persona mp on mp.persona_id = metas_hoy.persona
  where a.id = 'global';
end;
$$;
revoke all on function public.metas_hoy(uuid, text) from public, anon;
grant execute on function public.metas_hoy(uuid, text) to authenticated, service_role;
