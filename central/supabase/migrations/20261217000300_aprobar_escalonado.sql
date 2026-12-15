-- Central de Maestria Clips v2 · integración de la oleada 2 (agente B3): «Aprobar y publicar» escalonado.
-- Antes, aprobar_envio creaba los N encargos «publicar» a la vez: el clipper publicaba el 1.º y la regla FR-031 de
-- 30–45 min entre subidas a la misma cuenta paraba los demás (fallido, regla_30_minutos). Ahora el 1.º va sin hora
-- (se publica ya) y cada siguiente lleva datos.programada_para = el anterior + un hueco aleatorio de 31 a 45 min, en
-- UTC e ISO 8601 (lo que espera prepararPublicacion). El minuto de margen sobre 30 cubre lo que tarda la app del
-- clipper en tomar el 1.º. Si la cuenta ya tiene una subida de hace menos de 30 min (o programada), el 1.º también se
-- programa 31–45 min después de ella. La regla de la app ya compara contra la hora programada. Misma firma, permisos y errores.
-- Fuente de verdad: central/pruebas/revision.test.ts.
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
  for n in 1 .. cardinality(e.version_ids) loop
    datos := jsonb_build_object('version_id', e.version_ids[n], 'cuenta_social_id', e.cuenta_social_id, 'tipo', e.tipo, 'envio_id', e.id);
    if n > 1 or ultima is not null then
      cuando := cuando + make_interval(secs => (31 + random() * 14) * 60);
      datos := datos || jsonb_build_object('programada_para', to_char(cuando at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'));
    end if;
    insert into public.encargo (cliente_id, pedido_por, ejecuta, tipo, datos)
    values (e.cliente_id, auth.uid(), e.clipper_id, 'publicar', datos)
    returning * into fila;
    return next fila;
  end loop;
end;
$$;
revoke execute on function public.aprobar_envio(text) from public, anon;
grant execute on function public.aprobar_envio(text) to authenticated;
