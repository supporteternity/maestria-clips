-- Migración 0039 · mejoras de la plataforma (diseño 2026-12-19 §Publicar): Publicar recuerda el último tipo de cada
-- cuenta (Trial Reel o normal) para proponerlo la próxima vez, y guarda el enlace del post cuando Zernio lo da
-- (platformPostUrl) para enseñarlo en «Publicaciones recientes».
-- Para deshacerla: ALTER TABLE cuenta_social DROP COLUMN ultimo_tipo; ALTER TABLE publicacion DROP COLUMN url;
ALTER TABLE cuenta_social ADD COLUMN ultimo_tipo TEXT CHECK (ultimo_tipo IN ('trial', 'normal'));
ALTER TABLE publicacion ADD COLUMN url TEXT;
