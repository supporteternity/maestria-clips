# per-word-crossfade

Pieza `per-word-crossfade` de hyperframes-registry (`npx hyperframes@0.10.10 add per-word-crossfade`, HyperFrames 0.10.10, 22-dic-2026), del repositorio
heygen-com/hyperframes (carpeta `registry/`). Licencia Apache-2.0 (https://www.apache.org/licenses/LICENSE-2.0; texto completo en `../LICENSE-APACHE-2.0.txt`).
`fuente.html` es la pieza tal cual se instaló (con la marca `hyperframes-registry-item` arriba, como las demás), sin cambios. reelkit no la carga:
`kit/engine/estilo.py` copia su fundido de cada palabra (`opacity` 0 → 1 con `power3.out`) para `look.caption.anim: "fundido"`
(diseño 2026-12-22-replica-identica P8), con la duración de `look.caption.fundido_s` (0,05–0,4 s; la pieza usa 0,3 s) y sin su
deriva, su escala ni su desenfoque (el reel copiado solo funde), así que el render no abre red.
