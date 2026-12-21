# Archivos de terceros

- `gsap.min.js`: GSAP 3.15.0, la misma versión que antes se pedía a cdn.jsdelivr.net. Licencia estándar «no charge» de GreenSock (https://gsap.com/standard-license); el aviso va dentro del archivo.
  Se mete en línea en las páginas que renderiza HyperFrames (`comun/titulo.py` y `reelkit/kit/engine/build.py`), para que los motores no abran red (regla 2).
  SHA-256: 92bb9a96476f983d212a2bc4f54c889039c1696dd4461d40a736860938570fbb

- `hyperframes-player/`: `@hyperframes/player` 0.10.10, la misma versión que HyperFrames del kit (`reelkit.py`). Sacado con
  `npm pack @hyperframes/player@0.10.10` (tgz SHA-256 d729743c442234c1e6f1262d182e1ff3b816f071c039ea3d383fe0fa55f536fe);
  de su `dist/` solo `hyperframes-player.global.js` (el `<hyperframes-player>` para una etiqueta `<script>`) y
  `hyperframe.runtime.iife.js` (el runtime con el que se construyó, el que si no pediría a cdn.jsdelivr.net). Licencia
  Apache-2.0 (`hyperframes-player/LICENSE`, la del paquete). Lo usa la vista previa en vivo del estilo (D9): la app lo
  sirve desde aquí y `reelkit/vista_previa.py` mete el runtime como `<script>` local en la composición.
  SHA-256:
  - `hyperframes-player.global.js`: 73fd6b7fe5fc0833ab125e9d92509a95af975d05851909a007d1ed45b5b4a595
  - `hyperframe.runtime.iife.js`: 1a34659b6bfc4214ae4e79d0f82f72439c6dd44b52d8bf64fee9182cce241013
  - `LICENSE`: 4259155fb06f127687ee7b0a8a3682d45132db0f2da26cbc0b7a2d1e796436b8
