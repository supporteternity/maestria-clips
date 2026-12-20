-- Metas diarias por cuenta de Instagram (diseño 2026-12-19-mejoras-plataforma, decisión 1 del dueño): cuántos Reels normales y
-- cuántos Trial Reels quiere publicar al día en cada cuenta. NULL = sin meta. Las lee Inicio («Objetivos de hoy», «Toca publicar»).
-- (`cuenta_social.ultimo_tipo` va en otra migración, la de Publicar.)
-- Para deshacerla: ALTER TABLE cuenta_social DROP COLUMN meta_reels_dia; ALTER TABLE cuenta_social DROP COLUMN meta_trials_dia;
ALTER TABLE cuenta_social ADD COLUMN meta_reels_dia INTEGER CHECK (meta_reels_dia IS NULL OR meta_reels_dia BETWEEN 0 AND 50);
ALTER TABLE cuenta_social ADD COLUMN meta_trials_dia INTEGER CHECK (meta_trials_dia IS NULL OR meta_trials_dia BETWEEN 0 AND 50);
