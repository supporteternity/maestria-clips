# Maestria Clips en Windows 10/11

**Sin probar en un PC real (decisión del dueño).** Los scripts están escritos para Windows PowerShell 5.1 (el que trae
Windows de serie) y tienen pruebas estáticas en `windows/pruebas/` (se ejecutan en el Mac del equipo con `cd cli && npm test`).

## Uso (doble clic en la carpeta `windows`)

- **Instalar Maestria Clips.cmd** → `instalar.ps1`: mira qué hay y qué falta. Los programas del sistema (ffmpeg, Python,
  Node, whisper-cli, yt-dlp, git, exiftool) no se instalan solos: dice cómo instalarlos. Prepara, preguntando antes,
  Claude Code (instalador oficial), el entorno `.venv\` de los motores, los modelos, HyperFrames y las dependencias de npm.
  Opciones: `-Simular`, `-Comprobar`, `-SinPreguntas`.
- **Abrir Maestria Clips.cmd** → `lanzar.ps1`: compila la app si hace falta, la arranca en `http://127.0.0.1:4317`
  (o `MCLIPS_PUERTO`) con `next start` y abre el navegador. Opción: `-Simular`.
- **Actualizar Maestria Clips.cmd** → `actualizar.ps1`: copia la base (`copia-base.cjs`, con el better-sqlite3 de la app)
  y lo instalado antes de nada; baja la versión nueva (del `.bundle` más nuevo de `windows\` o del repositorio, solo avance
  rápido) y vuelve a la versión de antes si algo falla. Opción: `-Simular`.

## Dónde queda cada cosa

- Código: la carpeta donde se descomprime el .zip (recomendado `%USERPROFILE%\Maestria Clips`).
- Datos: `%LOCALAPPDATA%\MaestriaClips\datos` (o `MCLIPS_DATOS`, o la ruta de `.mclips-datos`). Copias de la base en `datos\copias`.
- Registros: `%LOCALAPPDATA%\MaestriaClips\registros`.

Ningún script pide ni guarda claves, contraseñas ni tokens.
