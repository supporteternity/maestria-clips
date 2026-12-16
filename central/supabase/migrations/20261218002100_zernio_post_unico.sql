-- Un post de Zernio, una sola publicación viva (auditoría del 16-dic, hallazgo nuevo). publicacion.zernio_post_id no
-- era único (20261215000100_base.sql) y la lectura horaria (functions/metricas-hora/leer.ts) busca las analíticas de
-- cada publicación por ese id: si dos filas vivas llevaban el mismo post, las dos recibían la misma métrica y el mismo
-- post se cobraba dos veces en calcular_pagos (y contaba doble en metas y panel).
--
-- 1) Antes del índice, los duplicados que ya hubiera se resuelven SIN BORRAR NADA: de cada grupo de filas vivas
--    (eliminado_en is null) con el mismo zernio_post_id se queda viva la más antigua (creado_en y, a igualdad, el id,
--    que es un ULID y crece con el tiempo); las demás se marcan como borradas (borrado suave, eliminado_en = now()).
--    Sus métricas, eventos y demás siguen en la base: solo dejan de contar, porque todo lo que cuenta o paga mira
--    eliminado_en is null. Se hace como el dueño de la base (no como authenticated), así que publicacion_proteger deja.
-- 2) Índice único parcial: solo las filas vivas con post. Una borrada puede repetir el id (reintentos, migración de la
--    v1); sin post (null: en curso o fallida) no se compara. Un segundo insert vivo con el mismo post da 23505.
-- Ya se probó como 20261218001900 y se deshizo porque en simulación todos los posts salían con el mismo id; ahora el
-- Zernio simulado (app: integraciones/zernio/cliente.ts; central: functions/metricas-hora/manejador.ts) da a cada post
-- el suyo («<id de la grabada>~<sufijo>»). El número 001900 no se reutiliza.
-- Fuente de verdad: central/pruebas/zernio-post-unico.test.ts.

with ordenadas as (
  select id,
         row_number() over (partition by zernio_post_id order by creado_en, id) as n
    from public.publicacion
   where zernio_post_id is not null and eliminado_en is null
)
update public.publicacion p
   set eliminado_en = now()
  from ordenadas o
 where p.id = o.id and o.n > 1;

create unique index publicacion_zernio_post_unico
  on public.publicacion (zernio_post_id)
  where zernio_post_id is not null and eliminado_en is null;
