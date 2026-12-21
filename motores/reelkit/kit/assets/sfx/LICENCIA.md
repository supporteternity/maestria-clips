# Biblioteca de sonidos de Maestria Clips (Fase 7 · R3, 2026-12-20)

Los whoosh, risers y los `*-01`…`*-03` son **propios**: se sintetizan con numpy en `motores/reelkit/sfx.py`
(`construir_biblioteca`, ruido con semilla fija, barridos de seno y envolventes), sin muestras ni grabaciones de nadie.
`python3 -m reelkit.sfx biblioteca` (desde `motores/`) los vuelve a crear iguales.

Se dedican al dominio público con **CC0 1.0 Universal** (https://creativecommons.org/publicdomain/zero/1.0/):
se pueden usar, cambiar y distribuir sin pedir permiso ni citar.

`manifest.json` lista cada sonido con su tipo, duración, instante del golpe, licencia, origen y sha256. El motor solo
copia al proyecto los que tienen licencia CC0 y cuyo sha256 coincide. Nunca se añaden sonidos sacados de vídeos de otros
creadores ni de repositorios sin una licencia clara.

## Sonidos de Kenney (añadidos el 20-dic-2026, con el sí del dueño)
`click-04`…`click-06`, `pop-04`…`pop-06` e `impact-04`…`impact-06` vienen de los packs **Interface Sounds** e
**Impact Sounds** de Kenney (www.kenney.nl), con licencia **CC0 1.0** (dominio público; citar a Kenney no es obligatorio,
pero lo hacemos). Se convirtieron a wav mono 44,1 kHz con el pico a −3 dBFS; el archivo de origen de cada uno está en
`origen` del manifiesto. `construir_biblioteca` los conserva al rehacer la biblioteca.
