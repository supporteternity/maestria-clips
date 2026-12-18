-- Central de Maestria Clips v2 · un enlace de archivo de Drive por versión en el envío a Revisión (sigue a la 3.2).
-- envio_revision.enlaces_version = { version_id: url }. Con una cuenta compartida de otro clipper, aprobar_envio pone en
-- datos.enlace_drive el enlace de ESA versión (si no lo hay, el enlace_drive del envío, como en 20261221000100).
-- Fuente de verdad: central/pruebas/revision.test.ts y docs/superpowers/specs/2026-12-16-enlace-por-version-design.md.

-- Un objeto (no un text[] alineado con version_ids): se lee por clave sin depender del orden y admite huecos.
-- Válido: objeto; cada clave, una de las versiones del envío; cada valor, texto http(s) de ≤ 2048; sin repetidos.
create or replace function public.enlaces_version_validos(enlaces jsonb, versiones text[]) returns boolean
language sql immutable
set search_path = public
as $$
  select case
    when jsonb_typeof(enlaces) is distinct from 'object' then false
    else not exists (
           select 1 from jsonb_each(enlaces) x
            where not (x.key = any (versiones))
               or jsonb_typeof(x.value) <> 'string'
               or (x.value #>> '{}') !~* '^https?://[^[:space:]]+$'
               or length(x.value #>> '{}') > 2048)
     and (select count(distinct x.value #>> '{}') = count(*) from jsonb_each(enlaces) x)
  end;
$$;
revoke execute on function public.enlaces_version_validos(jsonb, text[]) from public, anon;
-- La usa el check de envio_revision: la necesita quien inserta (la persona o el servicio).
grant execute on function public.enlaces_version_validos(jsonb, text[]) to authenticated, service_role;

alter table public.envio_revision
  add column enlaces_version jsonb not null default '{}'::jsonb,
  add constraint envio_revision_enlaces_version_validos check (public.enlaces_version_validos(enlaces_version, version_ids));

-- Copia exacta de 20261221000100_aprobar_cuenta_compartida.sql salvo el enlace: el de la versión, si lo hay.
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
  compartida_de_otro boolean := false;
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
    compartida_de_otro := true;
  end if;
  for n in 1 .. cardinality(e.version_ids) loop
    if compartida_de_otro then
      -- El enlace del archivo de ESTA versión; si el envío no lo trae, el del envío (como en 20261221000100).
      extra := jsonb_build_object('enlace_drive', coalesce(e.enlaces_version ->> e.version_ids[n], e.enlace_drive), 'enviado_por', e.clipper_id);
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
revoke execute on function public.aprobar_envio(text) from public, anon;
grant execute on function public.aprobar_envio(text) to authenticated;
