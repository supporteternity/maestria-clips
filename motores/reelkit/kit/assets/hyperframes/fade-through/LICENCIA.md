# fade-through

Pieza `fade-through` de hyperframes-registry (`npx hyperframes@0.10.10 add fade-through`, HyperFrames 0.10.10, 22-dic-2026), del repositorio
heygen-com/hyperframes (carpeta `registry/`). Licencia Apache-2.0 (https://www.apache.org/licenses/LICENSE-2.0; texto completo en `../LICENSE-APACHE-2.0.txt`).
`fuente.html` es la pieza tal cual se instaló (con la marca `hyperframes-registry-item` arriba, como las demás), sin cambios. reelkit no la carga:
`kit/engine/estilo.py` copia su movimiento (lavado que sube y baja con `power2.inOut`) al GSAP que ya va en línea, con el lavado
«ink» en negro puro, así que el render no abre red.

La pieza original funde una capa en otra a través del lavado; reelkit tiene un solo vídeo por corte, así que solo anima el
lavado (`#fx-negro`): baja a negro antes del corte (0,25 s) y sube al plano nuevo (0,3 s), más corto que la receta (0,35 + 0,45 s)
para que quepa en un corte (0,25–0,6 s, diseño 2026-12-22-replica-identica P2).
