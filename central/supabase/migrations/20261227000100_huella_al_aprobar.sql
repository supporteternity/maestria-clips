-- Arreglos tanda 1 · S1-1: en la cuenta compartida de OTRO clipper, la huella del vídeo aprobado la fija quien aprueba.
-- Antes aprobar_envio copiaba a datos.huella_dhash la huella que escribía el propio clipper al enviar
-- (envio_revision.huellas_version): podía declarar la de otro vídeo o cambiar el archivo de Drive tras la aprobación.
-- Ahora la app de quien aprueba baja cada versión de su enlace de Drive, saca el SHA-256 de los bytes y lo pasa en
-- «huellas» {version_id: sha256}; cada encargo «publicar» lo lleva en datos.sha256 y la app del dueño de la cuenta
-- compara EXACTO lo que baja. Para la cuenta propia todo sigue igual (sin huellas).
-- huellas_version y el disparador de 20261225000300 se quedan (ya no protegen nada; quitarlos es otro cambio).
-- Diseño: docs/superpowers/specs/2026-12-18-arreglos-tanda1-huella-design.md.
-- Fuente de verdad: central/pruebas/revision-endurecida.test.ts y central/pruebas/revision.test.ts.
-- Para deshacerla: drop function public.aprobar_envio(text, jsonb); aprobar_envio(text) como en 20261224000300 con
--   sus grants.

drop function public.aprobar_envio(text);

-- Copia de 20261224000300 salvo «huellas»: exigidas y a datos.sha256 en la compartida de otro clipper; fuera huella_dhash.
create function public.aprobar_envio(envio text, huellas jsonb default null) returns setof public.encargo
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
  compartida_de_otro boolean := false;
  extra jsonb := '{}'::jsonb;
begin
  e := public.envio_para_revisar(envio);
  select c.clipper_id into quien
    from public.cuenta_social c
   where c.id = e.cuenta_social_id and c.compartida and c.clipper_id is not null and c.clipper_id <> e.clipper_id;
  if quien is null then
    quien := e.clipper_id;
  else
    compartida_de_otro := true;
    if jsonb_typeof(huellas) is distinct from 'object'
       or exists (select 1 from unnest(e.version_ids) v(id)
                   where jsonb_typeof(huellas -> v.id) is distinct from 'string'
                      or (huellas ->> v.id) !~ '^[0-9a-f]{64}$') then
      raise exception 'Para la cuenta compartida de otro clipper hace falta el SHA-256 de cada versión, sacado por quien aprueba'
        using errcode = '23514';
    end if;
  end if;
  update public.envio_revision x
     set estado = 'aprobado', revisado_por = auth.uid(), revisado_en = now()
   where x.id = e.id;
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
  for n in 1 .. cardinality(e.version_ids) loop
    extra := '{}'::jsonb;
    if compartida_de_otro then
      extra := jsonb_build_object('enlace_drive', coalesce(e.enlaces_version ->> e.version_ids[n], e.enlace_drive), 'enviado_por', e.clipper_id,
                                  'sha256', huellas ->> e.version_ids[n]);
    end if;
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
revoke execute on function public.aprobar_envio(text, jsonb) from public, anon;
grant execute on function public.aprobar_envio(text, jsonb) to authenticated;
