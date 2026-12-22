# caption-blend-difference

Pieza `caption-blend-difference` de hyperframes-registry (`npx hyperframes@0.10.10 add caption-blend-difference`, HyperFrames 0.10.10, 22-dic-2026), del repositorio
heygen-com/hyperframes (carpeta `registry/`). Licencia Apache-2.0 (https://www.apache.org/licenses/LICENSE-2.0; texto completo en `../LICENSE-APACHE-2.0.txt`).
`fuente.html` es la pieza tal cual se instaló (con la marca `hyperframes-registry-item` arriba, como las demás), sin cambios. reelkit no la carga:
`kit/engine/estilo.py` copia su receta (`look.caption.mezcla: "diferencia"`, diseño 2026-12-22-replica-identica P8): `isolation:isolate`
en la composición principal, `mix-blend-mode:difference` en la capa de los subtítulos (`#captions`, hermana del vídeo) y el texto
en blanco, así que el render no abre red.
