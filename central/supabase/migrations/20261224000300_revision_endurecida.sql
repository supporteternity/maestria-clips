-- Auditoría 17-dic · parte central de S1-1 y D3-3. Diseño: docs/superpowers/specs/2026-12-17-arreglos-carril-a-design.md.
-- Fuente de verdad: central/pruebas/revision-endurecida.test.ts.
--
-- S1-1 · En una cuenta compartida, la app del dueño baja el vídeo del enlace que escribió otro clipper:
-- · enlace_drive (la carpeta que ve el director): solo https de drive.google.com o docs.google.com.
-- · cada valor de enlaces_version: un enlace de ARCHIVO de Drive, lo mismo que acepta la app (app/src/lib/drive.ts,
--   esArchivoDeDrive: /file/d/<id> o /open|/uc?id=<id>, sin puerto ni usuario). Nada de http ni de la red local.
-- · huellas_version {version_id: huella (texto tal cual de version.huella_dhash)}: la escribe el clipper al enviar;
--   aprobar_envio la copia a datos.huella_dhash de cada encargo (el dueño de la cuenta no lee el envío de otro clipper)
--   y la app rechaza lo bajado si no se parece.
-- D3-3 · tomar_encargos da uno cada vez (el más antiguo): la app atiende uno por pasada y, si se cierra a mitad, como
--   mucho queda en_curso el que estaba haciendo (no se reintenta solo: podría publicarse dos veces).
-- S2-7 no hacía falta: la política envio_revision_crear ya mira cuenta_social con la RLS de quien inserta, y un clipper
--   no ve la cuenta privada de otro (lo prueba revision-endurecida.test.ts).
-- Para deshacerla: enlaces_version_validos y aprobar_envio como en 20261221000200; tomar_encargos como en
--   20261215000300; alter table envio_revision drop constraint envio_revision_enlace_drive_google, drop column
--   huellas_version; drop function huellas_version_validas.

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
               or (x.value #>> '{}') !~ '^https://(drive|docs)\.google\.com/(file/d/[A-Za-z0-9_-]{2,200}([/?#][^[:space:]]*)?|(open|uc)\?([^[:space:]#]*&)?id=[A-Za-z0-9_-]{2,200}([&#][^[:space:]]*)?)$'
               or length(x.value #>> '{}') > 2048)
     and (select count(distinct x.value #>> '{}') = count(*) from jsonb_each(enlaces) x)
  end;
$$;

alter table public.envio_revision
  add constraint envio_revision_enlace_drive_google check (enlace_drive ~ '^https://(drive|docs)\.google\.com/[^[:space:]]*$');

-- Válido: objeto; cada clave, una de las versiones del envío; cada valor, texto de ≤ 4000.
create or replace function public.huellas_version_validas(huellas jsonb, versiones text[]) returns boolean
language sql immutable
set search_path = public
as $$
  select jsonb_typeof(huellas) = 'object'
     and not exists (
           select 1 from jsonb_each(huellas) x
            where not (x.key = any (versiones))
               or jsonb_typeof(x.value) <> 'string'
               or length(x.value #>> '{}') not between 1 and 4000);
$$;
revoke execute on function public.huellas_version_validas(jsonb, text[]) from public, anon;
grant execute on function public.huellas_version_validas(jsonb, text[]) to authenticated, service_role;

alter table public.envio_revision
  add column huellas_version jsonb not null default '{}'::jsonb,
  add constraint envio_revision_huellas_version_validas check (public.huellas_version_validas(huellas_version, version_ids));

-- Copia exacta de 20261221000200_enlaces_por_version.sql más datos.huella_dhash (si el envío la trae).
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
  select c.clipper_id into quien
    from public.cuenta_social c
   where c.id = e.cuenta_social_id and c.compartida and c.clipper_id is not null and c.clipper_id <> e.clipper_id;
  if quien is null then
    quien := e.clipper_id;
  else
    compartida_de_otro := true;
  end if;
  for n in 1 .. cardinality(e.version_ids) loop
    extra := '{}'::jsonb;
    if compartida_de_otro then
      extra := jsonb_build_object('enlace_drive', coalesce(e.enlaces_version ->> e.version_ids[n], e.enlace_drive), 'enviado_por', e.clipper_id);
    end if;
    if e.huellas_version ? e.version_ids[n] then
      extra := extra || jsonb_build_object('huella_dhash', e.huellas_version ->> e.version_ids[n]);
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

create or replace function public.tomar_encargos() returns setof public.encargo
language sql security definer
set search_path = public
as $$
  update public.encargo e
     set estado = 'en_curso'
   where e.id in (
     select x.id from public.encargo x
      where x.ejecuta = auth.uid() and x.estado = 'pendiente' and x.eliminado_en is null
      order by x.creado_en, x.id
      limit 1
      for update skip locked)
  returning e.*;
$$;
revoke execute on function public.tomar_encargos() from public, anon;
grant execute on function public.tomar_encargos() to authenticated;
