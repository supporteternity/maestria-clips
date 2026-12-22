// Pantalla Reels (diseño 2026-12-14-pantalla-reels): los reels publicados con su versión y su última lectura de métricas.
// Los carruseles (sin versión) no cuentan. `vistas_hace_24h` (diseño 2026-12-14-crecimiento-diario): las vistas de la
// lectura más reciente de al menos 24 h (y como mucho 48 h) antes de la última, para el «tirón de 24 h»: una de hace días
// no es «24 h». La tarjeta usa la última lectura con vistas (si ninguna las tiene, la última). Los cálculos están en
// reels-calculos.ts (se hacen en el navegador).
import type Database from "better-sqlite3";
import type { ReelLista } from "./reels-calculos";

export function listarReels(db: Database.Database, marca_id: string): ReelLista[] {
  return db
    .prepare(
      `SELECT p.id, p.version_id, p.tipo, p.publicada_en, p.retirada_en,
              v.gancho, v.formato, e.nombre AS estilo, (c.fin_s - c.inicio_s) AS duracion_s, cs.usuario AS cuenta, p.cuenta_social_id,
              m.leida_en, m.vistas, m.likes, m.comentarios, m.compartidos, m.guardados,
              (SELECT m3.vistas FROM metrica m3
                WHERE m3.publicacion_id = p.id AND m3.eliminado_en IS NULL AND m3.vistas IS NOT NULL
                  AND m3.leida_en <= strftime('%Y-%m-%dT%H:%M:%SZ', m.leida_en, '-24 hours')
                  AND m3.leida_en >= strftime('%Y-%m-%dT%H:%M:%SZ', m.leida_en, '-48 hours')
                ORDER BY m3.leida_en DESC, m3.id DESC LIMIT 1) AS vistas_hace_24h
         FROM publicacion p
         JOIN version v ON v.id = p.version_id
         JOIN clip c ON c.id = v.clip_id
         LEFT JOIN estilo e ON e.id = v.estilo_id
         LEFT JOIN cuenta_social cs ON cs.id = p.cuenta_social_id
         LEFT JOIN metrica m ON m.id = (
           SELECT m2.id FROM metrica m2
            WHERE m2.publicacion_id = p.id AND m2.eliminado_en IS NULL
            ORDER BY (m2.vistas IS NULL), m2.leida_en DESC, m2.id DESC LIMIT 1)
        WHERE p.marca_id = ? AND p.estado = 'publicada' AND p.eliminado_en IS NULL
        ORDER BY p.publicada_en DESC, p.id DESC`,
    )
    .all(marca_id) as ReelLista[];
}
