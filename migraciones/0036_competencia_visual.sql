-- Competencia visual (diseño 2026-12-18-competencia-visual-y-clonar-edicion).
-- Para deshacerla: quitar las columnas (SQLite ≥ 3.35 DROP COLUMN) y borrar datos/posteres/competencia-*.jpg.
ALTER TABLE video_competencia ADD COLUMN id_externo TEXT;          -- id/código del reel (IG) o aweme_id (TikTok)
ALTER TABLE video_competencia ADD COLUMN texto TEXT;               -- pie del reel (caption), recortado a 2000
ALTER TABLE video_competencia ADD COLUMN publicado_en TEXT;        -- ISO, si la red lo da
ALTER TABLE video_competencia ADD COLUMN likes INTEGER;
ALTER TABLE video_competencia ADD COLUMN comentarios INTEGER;
ALTER TABLE video_competencia ADD COLUMN fotograma_origen TEXT CHECK (fotograma_origen IN ('video','imagen'));  -- NULL = sin foto
ALTER TABLE cuenta_competencia ADD COLUMN ultima_busqueda_en TEXT;  -- ISO; la escribe solo buscarReels
ALTER TABLE estilo ADD COLUMN video_competencia_id TEXT;           -- de qué reel se clonó (NULL si no)
CREATE INDEX ix_estilo_video_competencia ON estilo(marca_id, video_competencia_id) WHERE video_competencia_id IS NOT NULL;
