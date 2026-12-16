-- T6 · 5 (V2-FR-027 y 028; auditoría 16-dic, hallazgo 8): pasar un Trial Reel al feed en el central.
-- Como en la SQLite (migraciones/0026_trial_al_feed.sql): el tipo sigue 'trial'; al_feed_en y al_feed_por dicen cuándo
-- y quién lo marcó. Lo decide una persona con rol de dirección (plan §5: superadmin, admin y director), nunca el clipper.
-- Zernio no lo hace por API: la persona lo pasa en Instagram y lo marca aquí.
-- publicaciones_de_cuenta_con_feed: lo mismo que publicaciones_de_cuenta (20261216006500_reglas.sql) más al_feed_en,
-- para que el aviso 6:1 cuente esos trials como reels de feed. Es una función nueva y no un cambio de la vieja: la
-- forma de publicaciones_de_cuenta (sin persona ni cliente) está fijada en reglas.test.ts y la usa la app de hoy.
-- Fuente de verdad: central/pruebas/seguridad.test.ts (bloque 5).

alter table public.publicacion
  add column al_feed_en timestamptz null,
  add column al_feed_por uuid null references public.persona (id) on delete set null;

-- Devuelve la hora en que quedó en el feed. Repetirla no cambia nada (devuelve la primera).
create or replace function public.pasar_al_feed(publicacion text) returns timestamptz
language plpgsql volatile security definer
set search_path = public
as $$
declare
  p public.publicacion;
begin
  select * into p from public.publicacion x where x.id = pasar_al_feed.publicacion and x.eliminado_en is null for update;
  -- Sin acceso al cliente, como si no existiera (no se desvela que existe).
  if not found or public.rol_en(p.cliente_id) is null then
    raise exception 'No existe esa publicación' using errcode = 'P0002';
  end if;
  if public.rol_en(p.cliente_id) not in ('superadmin', 'admin', 'director') then
    raise exception 'Solo superadmin, admin o director pasan un Trial Reel al feed' using errcode = '42501';
  end if;
  if p.tipo <> 'trial' or p.estado <> 'publicada' then
    raise exception 'Solo se pasa al feed un Trial Reel publicado' using errcode = '22023';
  end if;
  if p.al_feed_en is not null then
    return p.al_feed_en;
  end if;
  update public.publicacion x set al_feed_en = now(), al_feed_por = auth.uid()
   where x.id = p.id
  returning x.al_feed_en into p.al_feed_en;
  return p.al_feed_en;
end;
$$;
revoke execute on function public.pasar_al_feed(text) from public, anon;
grant execute on function public.pasar_al_feed(text) to authenticated;

create or replace function public.publicaciones_de_cuenta_con_feed(cuenta text, desde timestamptz)
returns table (id text, huella_dhash text, tipo text, publicada_en timestamptz, al_feed_en timestamptz)
language plpgsql stable security definer
set search_path = public
as $$
declare
  c public.cuenta_social;
  rol text;
begin
  select * into c from public.cuenta_social cs where cs.id = cuenta and cs.eliminado_en is null;
  if not found then
    raise exception 'No existe esa cuenta' using errcode = 'P0002';
  end if;
  rol := public.rol_en(c.cliente_id);
  if rol is null or (rol = 'clipper' and c.clipper_id is distinct from auth.uid() and not c.compartida) then
    raise exception 'No puedes ver esa cuenta' using errcode = '42501';
  end if;
  return query
    select p.id, p.huella_dhash, p.tipo, p.publicada_en, p.al_feed_en
      from public.publicacion p
      join public.cuenta_social o on o.id = p.cuenta_social_id
     where p.eliminado_en is null
       and p.estado <> 'fallida'
       and p.publicada_en is not null
       and p.publicada_en >= desde
       and (o.id = c.id
            or (o.red = c.red and lower(o.usuario) = lower(c.usuario))
            or (c.zernio_cuenta_id is not null and o.zernio_cuenta_id = c.zernio_cuenta_id))
     order by p.publicada_en desc;
end;
$$;
revoke all on function public.publicaciones_de_cuenta_con_feed(text, timestamptz) from public, anon;
grant execute on function public.publicaciones_de_cuenta_con_feed(text, timestamptz) to authenticated;
