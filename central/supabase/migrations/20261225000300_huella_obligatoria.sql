-- Auditoría del plan v2 (18-dic), punto 9: en la cuenta compartida de OTRO clipper, la app del dueño baja el vídeo del
-- enlace de Drive y lo compara con la huella aprobada; sin huella no comparaba nada. Ahora el envío a esa cuenta exige
-- en huellas_version la huella de cada versión. Los vídeos de menos de 8 s (el motor huella no la saca) no pueden ir a
-- la cuenta compartida de otro clipper: se publican en la propia.
-- Diseño: docs/superpowers/specs/2026-12-18-tanda1-dinero-seguridad-design.md §4.
-- Fuente de verdad: central/pruebas/revision-endurecida.test.ts.
-- Para deshacerla: drop trigger envio_revision_huella_obligatoria on public.envio_revision;
--   drop function public.envio_revision_huella_obligatoria().

create or replace function public.envio_revision_huella_obligatoria() returns trigger
language plpgsql security definer
set search_path = public
as $$
begin
  if exists (select 1 from public.cuenta_social c
              where c.id = new.cuenta_social_id and c.compartida
                and c.clipper_id is not null and c.clipper_id <> new.clipper_id)
     and exists (select 1 from unnest(new.version_ids) v(id)
                  where coalesce(new.huellas_version ->> v.id, '') = '') then
    raise exception 'Para la cuenta compartida de otro clipper cada versión necesita su huella (los vídeos de menos de 8 s no la tienen: publícalos en tu cuenta)'
      using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke execute on function public.envio_revision_huella_obligatoria() from public, anon, authenticated;

create trigger envio_revision_huella_obligatoria
  before insert or update of cuenta_social_id, version_ids, huellas_version, clipper_id on public.envio_revision
  for each row execute function public.envio_revision_huella_obligatoria();
