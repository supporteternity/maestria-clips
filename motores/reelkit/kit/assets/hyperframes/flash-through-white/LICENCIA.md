# flash-through-white

Pieza `flash-through-white` de hyperframes-registry (`npx hyperframes@0.10.10 add flash-through-white`, HyperFrames 0.10.10, 20-dic-2026), del repositorio
heygen-com/hyperframes (carpeta `registry/`). Licencia Apache-2.0 (https://www.apache.org/licenses/LICENSE-2.0; texto completo en `../LICENSE-APACHE-2.0.txt`).
`fuente.html` es la pieza tal cual se instaló, sin cambios. reelkit no la carga: `kit/engine/estilo.py` (y `kit/engine/build.py`
para los subtítulos) copian su movimiento (tiempos y curvas) al GSAP que ya va en línea, con los colores y la letra del
estilo o de `brand`, así que el render no abre red (sin el CDN de GSAP ni las fuentes de Google que trae la pieza).

La pieza original es un shader WebGL entre dos escenas; reelkit tiene un solo vídeo por corte, así que adapta su efecto
(curva y tiempos) con filtros CSS y una capa de color animados con GSAP.
