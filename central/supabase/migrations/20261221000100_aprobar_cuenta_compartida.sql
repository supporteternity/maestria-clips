-- Central de Maestria Clips v2 · decisión 3.2 del dueño (DECISIONES-dueño-2026-12-16): «Cuentas compartidas: el vídeo
-- llega por Drive». Si la cuenta del envío es compartida y su dueño (cuenta_social.clipper_id, el que tiene la clave de
-- Zernio) es otro clipper, los encargos «publicar» los ejecuta el dueño de la cuenta y sus datos llevan enlace_drive (el
-- del envío; la app del dueño baja de ahí la versión) y enviado_por (el clipper del envío). En los demás casos, igual que
-- 20261217000300_aprobar_escalonado.sql. Misma firma, permisos, errores y escalonado.
-- Fuente de verdad: central/pruebas/revision.test.ts y docs/superpowers/specs/2026-12-16-cuentas-compartidas-drive-design.md.
create or replace function public.aprobar_envio(envio text) returns setof public.encargo
language plpgsql security definer
set search_path = public
as $$
declare
  e public.envio_revision;
  cuando timestamptz := now();
  ultima timestamptz;
  datos jsonb;
  n int;
  fila public.encargo;
  quien uuid;
  extra jsonb := '{}'::jsonb;
begin
  e := public.envio_para_revisar(envio);
  update public.envio_revision x
     set estado = 'aprobado', revisado_por = auth.uid(), revisado_en = now()
   where x.id = e.id;
  -- La última subida de la cuenta (de cualquiera, como publicaciones_de_cuenta) hace menos de 30 min o programada:
  -- si la hay, el 1.º tampoco va ya, sino 31–45 min después de ella.
  select max(p.publicada_en) into ultima
    from public.publicacion p
    join public.cuenta_social o on o.id = p.cuenta_social_id
    join public.cuenta_social c on c.id = e.cuenta_social_id
   where p.eliminado_en is null
     and p.estado <> 'fallida'
     and p.publicada_en > now() - interval '30 minutes'
     and (o.id = c.id
          or (o.red = c.red and lower(o.usuario) = lower(c.usuario))
          or (c.zernio_cuenta_id is not null and o.zernio_cuenta_id = c.zernio_cuenta_id));
  if ultima is not null then
    cuando := ultima;
  end if;
  -- Quién ejecuta: el dueño de la cuenta si es compartida y de otro clipper (con el enlace de Drive); si no, quien envió.
  select c.clipper_id into quien
    from public.cuenta_social c
   where c.id = e.cuenta_social_id and c.compartida and c.clipper_id is not null and c.clipper_id <> e.clipper_id;
  if quien is null then
    quien := e.clipper_id;
  else
    extra := jsonb_build_object('enlace_drive', e.enlace_drive, 'enviado_por', e.clipper_id);
  end if;
  for n in 1 .. cardinality(e.version_ids) loop
    datos := jsonb_build_object('version_id', e.version_ids[n], 'cuenta_social_id', e.cuenta_social_id, 'tipo', e.tipo, 'envio_id', e.id) || extra;
    if n > 1 or ultima is not null then
      cuando := cuando + make_interval(secs => (31 + random() * 14) * 60);
      datos := datos || jsonb_build_object('programada_para', to_char(cuando at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'));
    end if;
    insert into public.encargo (cliente_id, pedido_por, ejecuta, tipo, datos)
    values (e.cliente_id, auth.uid(), quien, 'publicar', datos)
    returning * into fila;
    return next fila;
  end loop;
end;
$$;
revoke execute on function public.aprobar_envio(text) from public, anon;
grant execute on function public.aprobar_envio(text) to authenticated;
