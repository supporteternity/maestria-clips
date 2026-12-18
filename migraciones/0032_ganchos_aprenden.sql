-- Migración 0032 · Ganchos que aprenden y aspecto «Classic» (decisión 3.6 del dueño; diseño
-- docs/superpowers/specs/2026-12-16-ganchos-que-aprenden-design.md §7).
-- · version.gancho_pantalla: el gancho que el motor QUEMA en el vídeo (datos.versiones[].gancho). Hasta ahora no se
--   guardaba (version.gancho es el gancho del TEXTO que escribe «Descripciones»). Las versiones viejas quedan NULL.
-- · version.gancho_origen: de dónde salió (plantilla, primera frase, IA que aprende o a mano). version.gancho_aspecto: cómo
--   se dibujó.
-- · marca.ganchos_ia: interruptor (apagado por defecto). marca.claude_tope_dia: tope diario de llamadas a Claude, común con
--   «Sacar todo el jugo» (3.7, aún sin construir). marca.gancho_aspecto: el aspecto del gancho quemado.
-- Para deshacerla: ALTER TABLE version DROP COLUMN gancho_pantalla; … DROP COLUMN gancho_origen; … DROP COLUMN
--   gancho_aspecto; ALTER TABLE marca DROP COLUMN ganchos_ia; … DROP COLUMN claude_tope_dia; … DROP COLUMN gancho_aspecto.
ALTER TABLE version ADD COLUMN gancho_pantalla TEXT CHECK (gancho_pantalla IS NULL OR length(gancho_pantalla) BETWEEN 1 AND 120);
ALTER TABLE version ADD COLUMN gancho_origen TEXT
  CHECK (gancho_origen IS NULL OR gancho_origen IN ('plantilla','primera_frase','ia','manual'));
ALTER TABLE version ADD COLUMN gancho_aspecto TEXT CHECK (gancho_aspecto IS NULL OR gancho_aspecto IN ('maestria','classic'));
ALTER TABLE marca ADD COLUMN ganchos_ia INTEGER NOT NULL DEFAULT 0 CHECK (ganchos_ia IN (0,1));
ALTER TABLE marca ADD COLUMN claude_tope_dia INTEGER NOT NULL DEFAULT 20 CHECK (claude_tope_dia BETWEEN 0 AND 200);
ALTER TABLE marca ADD COLUMN gancho_aspecto TEXT NOT NULL DEFAULT 'maestria' CHECK (gancho_aspecto IN ('maestria','classic'));
