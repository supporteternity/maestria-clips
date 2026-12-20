-- Migración 0038 · mejoras de la plataforma (diseño 2026-12-19 §Música del original, decisión 5 del dueño).
-- cancion_original: «Canción — Artista» del reel copiado si ScrapeCreators lo trae (solo el nombre: su audio no se copia).
-- pista_id: la pista de Mi marca → Música que usa este estilo al editar (NULL = sin música elegida).
-- Para deshacerla: ALTER TABLE estilo DROP COLUMN pista_id; ALTER TABLE estilo DROP COLUMN cancion_original;
ALTER TABLE estilo ADD COLUMN pista_id TEXT REFERENCES pista_musica(id);
ALTER TABLE estilo ADD COLUMN cancion_original TEXT;
