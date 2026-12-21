# comparison-split

Pieza `comparison-split` de hyperframes-registry (`npx hyperframes@0.10.10 add comparison-split`, HyperFrames 0.10.10, 21-dic-2026), del repositorio
heygen-com/hyperframes (carpeta `registry/`). Licencia Apache-2.0 (https://www.apache.org/licenses/LICENSE-2.0; texto completo en `../LICENSE-APACHE-2.0.txt`).
`fuente.html` es la pieza tal cual se instaló, sin cambios. reelkit no la carga: `kit/engine/graficos.py` (versus con `graficos.versus: "partida"`) copia su movimiento (tiempos y
curvas), modificado para el reel vertical, al GSAP que ya va en línea, con los colores y la letra del estilo o de `brand`,
así que el render no abre red (sin el CDN de GSAP ni las fuentes de Google que trae la pieza).
