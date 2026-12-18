-- Fase 9 del plan v2 (auditoría 16-dic tarde, §9 punto 5; V2-FR-013): panel por cliente. metricas_por admite
-- por = 'cliente': una fila por cliente (clave = cliente.id, nombre = cliente.nombre) con lo que ganó en la ventana.
-- Con cliente = null («Todos los clientes») sale la vista agregada de todos los clientes que ve quien llama. El alcance
-- es el de siempre (ve_de_persona): el superadmin, todos; el admin, director y usuario, sus clientes enteros; el admin
-- de clippers, lo de sus clippers; el clipper, lo suyo. red, tipo y publicada_en van a null (no son de una publicación).
-- Redefine la de 20261218001300_admin_clippers_sus_clippers.sql; los otros desgloses no cambian.
-- Fuente de verdad: central/pruebas/metricas-por-cliente.test.ts y metricas.test.ts.

create or replace function public.metricas_por(cliente text, desde timestamptz, hasta timestamptz, por text)
returns table (clave text, nombre text, red text, tipo text, publicada_en timestamptz, publicados int,
               vistas bigint, likes bigint, comentarios bigint, compartidos bigint)
language plpgsql stable security definer
set search_path = public
as $$
begin
  if por is null or por not in ('red', 'clipper', 'cuenta', 'publicacion', 'cliente') then
    raise exception 'Desglose desconocido: %', por using errcode = '22023';
  end if;
  return query
  with g as (
    select x.*, c.red as c_red, c.usuario as c_usuario, pe.nombre as p_nombre, cl.nombre as cl_nombre
      from public.ganado_en(metricas_por.cliente, metricas_por.desde, metricas_por.hasta) x
      join public.cuenta_social c on c.id = x.cuenta_social_id
      join public.persona pe on pe.id = x.persona_id
      join public.cliente cl on cl.id = x.cliente_id
     where public.ve_de_persona(x.cliente_id, x.persona_id)
       and (x.vistas > 0 or x.likes > 0 or x.comentarios > 0 or x.compartidos > 0
            or (x.publicada_en >= metricas_por.desde and x.publicada_en < metricas_por.hasta))),
  k as (
    select case por when 'red' then g.c_red when 'clipper' then g.persona_id::text
                    when 'cuenta' then g.cuenta_social_id when 'cliente' then g.cliente_id
                    else g.publicacion_id end as k_clave,
           case por when 'red' then g.c_red when 'clipper' then g.p_nombre
                    when 'cliente' then g.cl_nombre else g.c_usuario end as k_nombre,
           g.*
      from g)
  select k.k_clave, min(k.k_nombre),
         case when por in ('cuenta', 'publicacion') then min(k.c_red) end,
         case when por = 'publicacion' then min(k.tipo) end,
         case when por = 'publicacion' then min(k.publicada_en) end,
         count(*)::int,
         sum(k.vistas)::bigint, sum(k.likes)::bigint, sum(k.comentarios)::bigint, sum(k.compartidos)::bigint
    from k
   group by k.k_clave
   order by sum(k.vistas) desc, k.k_clave;
end;
$$;
revoke execute on function public.metricas_por(text, timestamptz, timestamptz, text) from public, anon;
grant execute on function public.metricas_por(text, timestamptz, timestamptz, text) to authenticated, service_role;
