-- C4 (auditoría del plan v2, 16-dic tarde): con `ubicacion_modo = 'global'` todas las cuentas publican con la MISMA
-- ubicación, pero el central no guardaba cuál. Ahora la guarda `ajuste_global.ubicacion_global`, con el mismo formato
-- que `cuenta_social.ubicacion`: { id, ciudad, estado, pais, codigo, latitud, longitud } (null = sin elegir: cada
-- cliente usa la de su marca, como antes).
-- Permisos: los de la fila (RLS de 20261215000200_rls.sql): la lee cualquiera con sesión y la cambia solo el superadmin.
-- Fuente de verdad: central/pruebas/ubicacion-global.test.ts.
alter table public.ajuste_global
  add column ubicacion_global jsonb null;

alter table public.ajuste_global
  add constraint ajuste_global_ubicacion_global_ok check (
    ubicacion_global is null
    -- coalesce: una clave que falta da NULL, y un check que da NULL deja pasar la fila.
    or coalesce((
      jsonb_typeof(ubicacion_global) = 'object'
      and jsonb_typeof(ubicacion_global -> 'ciudad') = 'string'
      and length(btrim(ubicacion_global ->> 'ciudad')) between 1 and 80
      and jsonb_typeof(ubicacion_global -> 'pais') = 'string'
      and length(btrim(ubicacion_global ->> 'pais')) between 1 and 80
      and jsonb_typeof(ubicacion_global -> 'latitud') = 'number'
      and (ubicacion_global ->> 'latitud')::numeric between -90 and 90
      and jsonb_typeof(ubicacion_global -> 'longitud') = 'number'
      and (ubicacion_global ->> 'longitud')::numeric between -180 and 180
    ), false)
  );

comment on column public.ajuste_global.ubicacion_global is
  'Ubicación de todas las cuentas cuando ubicacion_modo = ''global'' (mismo formato que cuenta_social.ubicacion). Null: la de la marca de cada cliente.';
