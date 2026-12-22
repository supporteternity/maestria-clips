# Aviso de licencia · cadencia de métricas (B5)

`cadencia-metricas.ts` está portado de **coollabsio/shoutrrr**, `app/Services/Metrics/MetricsCaptureCadence.php` y
`config/metrics.php`. Licencia Apache-2.0. shoutrrr no tiene archivo `NOTICE`; la línea de copyright de su `LICENSE`,
copiada tal cual:

    Copyright 2026 coolLabs Solutions Kft

Texto de la licencia: `motores/reelkit/kit/assets/hyperframes/LICENSE-APACHE-2.0.txt` (también
<http://www.apache.org/licenses/LICENSE-2.0>).

## Cambios (Modificado)

- Pasado de PHP a TypeScript, como funciones puras (sin fecha del sistema).
- Las bandas son las de `config/metrics.php` (`post_refresh`), pero pasadas las 168 h se sigue leyendo cada 1440 min con
  el mismo retroceso, en lugar de dejar de medir: los pagos cobran lo ganado en el mes aunque el post sea viejo.
- Hitos nuevos: una lectura a las 23 h de publicada y otra en las 2 últimas horas del mes UTC.
- La racha sin cambios se calcula a partir de las 4 últimas lecturas guardadas (no se guarda un contador), y el tope del
  retroceso es ×8 (`max_unchanged_backoff`).
- No se portan sus reintentos (`MAX_ATTEMPTS`).
