-- Migración 0035 · índice de jugo por clip (revisión de la tanda 3, JD9): GET /api/jugo?clip_id= y «Usar los textos del
-- jugo» en Publicar filtran por clip_id. Para deshacerla: DROP INDEX jugo_clip.

CREATE INDEX jugo_clip ON jugo (marca_id, clip_id, creado_en);
