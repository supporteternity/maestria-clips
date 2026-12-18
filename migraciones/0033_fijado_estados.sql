-- Migración 0033 · auditoría del 17-dic, P4-3/U6-1 (carril C): estados propios de un fijado enviado a Zernio.
-- `en_zernio`: Zernio lo aceptó y aún no ha salido (tiene zernio_post_id; programado o en cola). `dudoso`: se envió y no
-- hubo respuesta (o fue un 5xx): no se sabe si llegó; antes de reenviarlo se busca en Zernio. SQLite no cambia un CHECK
-- en su sitio: se reconstruye `fijado` con las mismas columnas y filas, y se vuelve a crear su índice.
-- Para deshacerla: la misma reconstrucción con el CHECK de la 0028 (pasando antes en_zernio y dudoso a 'generado').
-- mclips: sin-claves-foraneas

CREATE TABLE fijado_0033 (
  id TEXT PRIMARY KEY,
  marca_id TEXT NOT NULL REFERENCES marca(id),
  persona_id TEXT NOT NULL REFERENCES persona(id),
  trabajo_id TEXT NOT NULL,
  n INTEGER NOT NULL CHECK (n BETWEEN 1 AND 100),
  frase TEXT NOT NULL,
  ruta TEXT NOT NULL,
  estado TEXT NOT NULL DEFAULT 'generado' CHECK (estado IN ('generado','en_zernio','dudoso','publicada','fallida')),
  cuenta_social_id TEXT REFERENCES cuenta_social(id),
  zernio_post_id TEXT,
  publicada_en TEXT,
  error TEXT,
  creado_en TEXT NOT NULL,
  actualizado_en TEXT NOT NULL,
  eliminado_en TEXT
);

-- Un «generado» con id de Zernio era un pendiente en Zernio (fijados.ts guardaba así el `pending`): pasa a en_zernio.
INSERT INTO fijado_0033 (id, marca_id, persona_id, trabajo_id, n, frase, ruta, estado, cuenta_social_id, zernio_post_id, publicada_en, error, creado_en, actualizado_en, eliminado_en)
  SELECT id, marca_id, persona_id, trabajo_id, n, frase, ruta,
         CASE WHEN estado = 'generado' AND zernio_post_id IS NOT NULL THEN 'en_zernio' ELSE estado END,
         cuenta_social_id, zernio_post_id, publicada_en, error, creado_en, actualizado_en, eliminado_en
    FROM fijado;

DROP TABLE fijado;
ALTER TABLE fijado_0033 RENAME TO fijado;
CREATE INDEX fijado_marca ON fijado (marca_id, eliminado_en, creado_en);
