# Aviso de licencia · cadencia de lectura de métricas (B5)

`cadencia.ts` está portado de **coollabsio/shoutrrr** (commit 35eb614), `app/Services/Metrics/MetricsCaptureCadence.php`
y `config/metrics.php` (bandas por edad y retroceso por lecturas sin cambios). Licencia Apache-2.0. shoutrrr no tiene
archivo `NOTICE`; la línea de copyright de su `LICENSE`, tal cual:

   Copyright 2026 coolLabs Solutions Kft

Texto de la licencia: `motores/reelkit/kit/assets/hyperframes/LICENSE-APACHE-2.0.txt` (también
http://www.apache.org/licenses/LICENSE-2.0).

**Modificado** (Apache-2.0 §4b):
- Reescrito en TypeScript, sin dependencias.
- No deja de medir pasadas 168 h: sigue cada 1440 min con el mismo retroceso (los pagos cobran lo ganado en el mes).
- Hitos nuevos: una lectura a las 23 h de publicar y otra en las 2 últimas horas del mes UTC.
- La racha sin cambios se calcula a partir de las 4 últimas lecturas (no se guarda); la retención no cuenta.
- No se portan sus reintentos (`MAX_ATTEMPTS`).
