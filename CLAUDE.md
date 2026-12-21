# Maestria Clips · instrucciones del proyecto

## Vídeo: siempre HyperFrames
- Todo lo que sea vídeo (motores de `motores/`, render, subtítulos, gráficos animados, transiciones, B-roll, títulos)
  se hace con HyperFrames. Antes de tocarlo, invoca la skill `hyperframes` con la herramienta Skill; para piezas ya
  hechas (gráficos, rótulos, transiciones, textos animados), `hyperframes-registry`; para comprobar o renderizar,
  `hyperframes-cli`. Decisión del dueño (2026-12-14).
- Antes de dibujar un efecto a mano, busca en el catálogo (`npx hyperframes catalog --query "…" --json`). Las piezas
  que use la app se guardan dentro del repo: el render no abre red (regla 2).
- 3D (iconos, objetos, escenas): Blender. La app usa el motor `motores/objeto3d` (Blender sin ventana, objetos hechos
  por código, WebM con alfa) y prueba la conexión MCP en Ajustes → Conexiones (complemento «MCP for Blender», puerto
  9876). En Claude Code, `.mcp.json` del proyecto trae el servidor `blender` (`mac/blender-mcp.sh`, que arranca Blender
  sin ventana si hace falta y luego `uvx mcp-for-blender` 2.4.0, sin datos de uso): no hace falta tener Blender abierto. Lo que haga Blender entra en el vídeo dentro de HyperFrames.

## Forma de trabajar
- Actúa como programador senior. Diseño en `docs/superpowers/specs/`, TDD, commits pequeños en `main`, en español.
- Suites: en `app/` `npx vitest run`, `npx tsc --noEmit`, `npx eslint .`; en `cli/` `npm test`; motores con
  `python3 -m pytest -q -n 6 motores` (en paralelo con pytest-xdist, `motores/requirements-dev.txt`: ~5 min; un archivo
  suelto, `python3 -m pytest -q motores/…`). Nunca vitest en la raíz.
- Archivos por nombre al hacer commit (nunca `git add -A`); nunca push, rebase, reset --hard ni stash.
- Nada que gaste créditos (ScrapeCreators, Higgsfield, HeyGen…) ni que publique sin el sí del dueño.
- B-roll: solo material con derechos: brutos y vídeos publicados de la propia persona, stock con licencia libre y
  capturas de páginas oficiales. Nunca vídeos de otros creadores.
